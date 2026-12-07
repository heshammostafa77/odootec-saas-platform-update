import { envoyResources, proxyModeKey } from './project-envoy.mjs';
import { clearSchema } from './builds.mjs';
import { projectProxyRules } from './project-proxy.mjs';
import { databaseInstances, resourceProfile, stagingResources, stagingStorage, productionResources, postgresParametersFor, tenantSmartShutdownSeconds, quantity, withGrowableStorage } from './staging-capacity.mjs';
import { newTenantCredential, tenantSecretName } from './tenant-secrets.mjs';
import { hardenOdooPod } from './pod-hardening.mjs';
import { productionRuntime, smtpEgressPolicyName, smtpEgressPolicySpec } from './production-runtime.mjs';
import {saasProvisioningOverrides,saasWorkloadResources} from './saas-sizing.mjs';
import { selectedRelease } from './odoo-releases.mjs';
import { developmentResources } from './development-instances.mjs';
import { odooRuntime } from './odoo-runtime.mjs';
import { databaseImportPolicyName, databaseImportPolicySpec, databasePolicyName, databasePolicySpec } from './database-policy.mjs';
import { databaseTarget, deploymentDatabase, ensureSharedDatabase, saasSharedServer, saasStagingServer, sharedAccessPolicyName, sharedAccessPolicySpec,
  objectStoreSnapshots, sharedDatabaseSettings, sharedDatabaseSupports } from './shared-database.mjs';
import { saasSharedDatabaseSettings, stagingImportEgressName, stagingImportEgressSpec, stagingImportJob, stagingImportName, stagingImportSourceSpec } from './saas-shared-database.mjs';

const projectLabel = 'hmlab.io/project';

// Native Odoo scripts scrub supported integrations and enable web.neutralize_banner.
// Remove only Odoo's own dummy SMTP sink so repeated neutralization stays idempotent.
export const stagingNeutralization = `
from odoo.modules.neutralize import neutralize_database
env.cr.execute("DELETE FROM ir_mail_server WHERE name = 'neutralization - disable emails' AND smtp_host = 'invalid'")
neutralize_database(env.cr)
env.invalidate_all()
`;

// wkhtmltopdf fetches a report's CSS from Odoo itself at report.url. With HTTP workers every worker can be
// busy rendering a PDF, so a fetch on the HTTP port waits forever and Odoo stops serving (load test
// 2026-11-18). The evented port serves those requests without a free worker. Before each start, the
// Odoo container points the in-pod report.url at the port that matches its own arguments, then starts
// Odoo unchanged. Only the platform's 127.0.0.1 value is touched; one-off runs (--stop-after-init,
// --no-http) skip it; a failure only warns.
export const reportUrlStartFor = database => ['/bin/sh', '-c', [
  'w=0; g=8072; serve=1',
  'for a in "$@"; do case "$a" in --workers=*) w="${a#*=}";; --gevent-port=*) g="${a#*=}";; --stop-after-init|--no-http|--no-xmlrpc) serve=0;; esac; done',
  "case \"$w\" in ''|*[!0-9]*) w=0;; esac",
  "case \"$g\" in ''|*[!0-9]*) g=8072;; esac",
  'p=8069; [ "$w" -gt 0 ] && p="$g"',
  'if [ "$serve" = 1 ]; then',
  '  PGPASSWORD="$PASSWORD" PGCONNECT_TIMEOUT=5 psql -h "$HOST" -U "$USER" -d ' + database + ' -qAt -v ON_ERROR_STOP=1 -c ' +
    "\"UPDATE ir_config_parameter SET value='http://127.0.0.1:$p' WHERE key='report.url' " +
    "AND value ~ '^http://127[.]0[.]0[.]1:[0-9]+\\$' AND value <> 'http://127.0.0.1:$p'\" >/dev/null 2>&1 || " +
    "echo 'report.url was not synchronized; PDF reports can stall with HTTP workers' >&2",
  'fi',
  'exec /entrypoint.sh "$@"'
].join('\n'), 'hmlab-odoo'];
export const reportUrlStart = reportUrlStartFor('odoo');

// `_key` (PROJECT_CONNECT_KEY) no longer derives tenant credentials; kept for call compatibility.
// `development: true` (development-instances.mjs): a live Development instance of sourceProject's branch. Its
// PostgreSQL runs inside the Odoo pod on scratch space, so it has no database cluster, volume or database policy;
// the build fills in the pod template, and every push starts again on a new database.
export async function provisionProject(kubernetes, config, pilot, _key, sourceProject, capacityPlan, { development = false } = {}) {
  const namespace = pilot.workloadNamespace;
  const name = pilot.project;
  const sizing = !sourceProject && pilot.record?.data.saasSizing && JSON.parse(pilot.record.data.saasSizing);
  // A Staging copy of a large Production has its own disk sizes in its plan (stagingDisks).
  const { storageSize, buildBackupSize } = capacityPlan ?? {};
  const settings = withGrowableStorage(sourceProject && !development ? {...config.provisioning,...stagingStorage(config.provisioning),
    ...(storageSize && {storageSize, buildBackupSize})}
    : sizing ? {...config.provisioning,...saasProvisioningOverrides(sizing,config.provisioning)} : config.provisioning);
  // Validated before any resource exists. Staging forks and Development instances never run crons or send mail.
  const runtime = sourceProject ? { cronThreads: 0, smtpEgress: false } : productionRuntime(config.provisioning);
  const budgets = development ? developmentResources(settings) : sizing ? saasWorkloadResources(sizing, settings) : (sourceProject ? settings.stagingCapacity?.enabled : settings.projectCapacity?.enabled) ? resourceProfile(settings, !sourceProject) : null;
  const nodeSelector = !development && capacityPlan && {'kubernetes.io/hostname':capacityPlan.node};
  // Production uses databaseInstances (2+ = primary and standbys on distinct workers); Staging copies default to one.
  const instances = databaseInstances(settings, !sourceProject);
  const release = selectedRelease(settings, pilot.record?.data.odooRelease);
  let pullSecrets = release.imagePullSecret ? [{ name: release.imagePullSecret }] : [];
  // A Development branch with its own Odoo version (branch-releases.mjs) uses that catalog release's image, addons
  // path, shared-state module and pull secret instead of Production's.
  // Where Production's database is: its own cluster, or its login and database on a shared SaaS server. A Staging
  // copy imports from there with Production's login.
  let sourceDatabase = sourceProject && { host: sourceProject + '-db-rw', user: 'odoo', name: 'odoo', secret: sourceProject + '-db-app',
    cluster: sourceProject + '-db', shared: false };
  if (sourceProject && settings.buildsEnabled && !(development && pilot.developmentRelease) && !pilot.stagingRehearsal) {
    const source = await kubernetes('/apis/apps/v1/namespaces/' + namespace + '/deployments/' + sourceProject + '-odoo');
    const pod = source.data?.spec?.template?.spec;
    const app = pod?.containers.find(container => container.name === 'odoo');
    const live = deploymentDatabase(app?.env);
    if (live.shared) {
      if (!live.host?.endsWith('-rw') || !live.secret) throw new Error('Could not determine the Production database for this Staging fork.');
      sourceDatabase = { ...live, cluster: live.host.slice(0, -3) };
    }
    const paths = app?.args?.find(arg => arg.startsWith('--addons-path='))?.slice('--addons-path='.length).split(',');
    const module = pod?.volumes?.find(volume => volume.name === 'module')?.configMap?.name;
    if (source.status !== 200 || !app?.image || !paths?.length || (!module && !paths.includes('/opt/hmlab/addons'))) {
      throw new Error('Could not determine the Production Odoo runtime for this ' + (development ? 'Development instance.' : 'Staging fork.'));
    }
    // The platform image, without the source project's Python package layer: the first build adds its own.
    release.image = source.data.spec.template.metadata?.annotations?.['hmlab.io/base-image'] || app.image;
    release.addonsPath = paths.filter(path => path !== '/mnt/project-addons').join(',');
    release.platformModulesInImage = !module;
    release.sharedStateConfigMap = module;
    pullSecrets = pod.imagePullSecrets || [];
  }
  const addonsPath = release.addonsPath || '/mnt/extra-addons';
  // Odoo 10 (odoo-runtime.mjs) has its own command line and is initialized only by push builds.
  const odooCli = odooRuntime(release.version);
  if (odooCli.legacy && !settings.buildsEnabled) throw new Error('Odoo 10 projects need push builds (github.provisioning.buildsEnabled).');
  const mode=(pilot.record?.data ? pilot.record.data.proxyMode||'nginx' : settings.proxy?.mode||'nginx');
  if(!['nginx','envoy-only'].includes(mode))throw Error('Unknown project proxy mode');
  const direct=mode==='envoy-only';
  const labels = { [projectLabel]: name, [proxyModeKey]:mode };
  const core = '/api/v1/namespaces/' + namespace;
  const group = (api, resource) => '/apis/' + api + '/namespaces/' + namespace + '/' + resource;
  const add = async (path, apiVersion, kind, resourceName, fields) => {
    const {metadata:extra,...rest}=fields;
    const object={apiVersion,kind,metadata:{...extra,name:resourceName,labels},...rest};
    if(direct&&kind==='Deployment'){const pod=object.spec.template.spec,o=pod.containers.find(c=>c.name==='odoo');pod.containers=[o];pod.volumes=pod.volumes.filter(v=>v.name!=='gateway');o.args.push(odooCli.httpInterface+'=0.0.0.0');o.ports=[{name:'web',containerPort:8069},{name:'websocket',containerPort:8072}];o.startupProbe={httpGet:{path:'/web/login?db='+target.name,port:8069},periodSeconds:5,failureThreshold:90};o.readinessProbe={tcpSocket:{port:8069},periodSeconds:5};}
    if(kind==='Deployment')hardenOdooPod(object.spec.template.spec, release.version);
    const result = await kubernetes(path, object);
    if (result.status === 201) return;
    if (result.status === 409) {
      const existing = await kubernetes(path + '/' + resourceName);
      if (existing.data?.metadata.labels?.[projectLabel] === name && (!['Deployment','HTTPRoute'].includes(kind) || (existing.data.metadata.labels?.[proxyModeKey]||'nginx')===mode)) return;
    }
    console.error('Provisioning failed for', kind, resourceName, result.status, result.data?.reason);
    throw new Error('Could not provision ' + kind + '. Retry from Create Project.');
  };
  const secret = tenantSecretName(name);
  const database = name + '-db';
  // A demo created on the shared demo database (shared-database.mjs), or a SaaS client placed on a shared SaaS server
  // (saas-shared-database.mjs), has its own login and database in that cluster instead of a cluster of its own.
  // Everything else keeps <environment>-db with database and login odoo.
  // A Staging copy of a client on a shared SaaS server is on a shared Staging server when github.mjs placed it there
  // (its pilot's sharedDatabase); else it gets its own cluster with a CloudNativePG import, as before.
  const target = development ? databaseTarget(name, null) : sourceProject
    ? databaseTarget(name, saasStagingServer(pilot.record?.data?.sharedDatabase) ? pilot.record.data : null) : databaseTarget(name, pilot.record?.data);
  const saasServer = target.shared && saasSharedServer(target.cluster);
  const shared = target.shared && (saasServer ? saasSharedDatabaseSettings(config.saasSharedDatabase)
    : sharedDatabaseSettings(config.demos?.sharedDatabase ?? {enabled:true, cluster:target.cluster}));
  if (target.shared && !shared) throw new Error('The shared database is not configured.');
  if (target.shared && !settings.buildsEnabled) throw new Error('The shared database needs push builds.');
  if (target.shared && !sharedDatabaseSupports(release.version)) throw new Error('The shared database needs Odoo 20 or later.');
  const postgres = target.host;
  const service = name + '-odoo';
  const databaseSelector = { 'cnpg.io/cluster': target.cluster };
  const env = Object.entries({
    HOST: development ? '127.0.0.1' : postgres, USER: target.user,
    ...(target.shared && { HMLAB_DATABASE: target.name, PGDATABASE_SYSTEM: target.name }),
    HMLAB_ENVIRONMENT: development ? 'development' : sourceProject ? 'staging' : 'production',
    HMLAB_SESSION_DSN: development ? 'postgresql://odoo@127.0.0.1:5432/odoo' : 'postgresql://' + target.user + ':$(PASSWORD)@' + postgres + ':5432/' + target.name,
    HMLAB_CONNECT_ORIGIN: config.origin, HMLAB_CONNECT_HOST: pilot.host, HMLAB_CONNECT_USER: config.owner.toLowerCase()
  }).map(([name, value]) => ({ name, value }));
  const fromSecret = (name, secret, key) => ({ name, valueFrom: { secretKeyRef: { name: secret, key } } });
  // The in-pod PostgreSQL of a Development instance listens on 127.0.0.1 only and trusts local connections.
  env.unshift(development ? { name: 'PASSWORD', value: 'unused-local-trust' } : fromSecret('PASSWORD', target.secret, 'password'));
  env.push(fromSecret('HMLAB_CONNECT_KEY', secret, 'signing-key'),
    fromSecret('HMLAB_CONNECT_PASSWORD', secret, 'odoo-password'));
  const legacyBuild = !settings.buildsEnabled;
  const mounts = [
    ...(!release.platformModulesInImage ? [{ name: 'module', mountPath: '/mnt/extra-addons/hmlab_shared_state', readOnly: true }] : []),
    ...(legacyBuild ? [{ name: 'custom-addon', mountPath: '/mnt/extra-addons/hmlab_build_probe', readOnly: true }] : [])
  ];
  const odoo = { ...(budgets && {resources:budgets.odoo}), image: release.image, env, volumeMounts: mounts, securityContext: { allowPrivilegeEscalation: false } };

  await add(group('networking.k8s.io/v1', 'networkpolicies'), 'networking.k8s.io/v1', 'NetworkPolicy', service, {
    spec: {
      podSelector: { matchLabels: labels }, policyTypes: ['Ingress', 'Egress'],
      ingress: [{
        from: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': settings.gatewayDataPlaneNamespace || settings.gatewayNamespace } } }],
        ports: direct ? [{port:8069},{port:8072}] : [{ port: 8080 }]
      }],
      egress: [
        ...(development ? [] : [{ to: [{ podSelector: { matchLabels: databaseSelector } }], ports: [{ port: 5432 }] }]),
        { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } },
          podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }], ports: [{ port: 53, protocol: 'UDP' }, { port: 53 }] }
      ]
    }
  });
  // The shared demo database's own policy (providers/hmlab/manifests/demos/shared-database.yaml) admits demo pods.
  if (!development && !target.shared) await add(group('networking.k8s.io/v1', 'networkpolicies'), 'networking.k8s.io/v1', 'NetworkPolicy',
    databasePolicyName(name), { spec: databasePolicySpec(name, settings) });
  // A shared SaaS server admits this client's pods and Jobs only through this policy.
  if (saasServer) await add(group('networking.k8s.io/v1', 'networkpolicies'), 'networking.k8s.io/v1', 'NetworkPolicy',
    sharedAccessPolicyName(name), { spec: sharedAccessPolicySpec(name, target.cluster) });
  if (runtime.smtpEgress) await add(group('networking.k8s.io/v1', 'networkpolicies'), 'networking.k8s.io/v1', 'NetworkPolicy',
    smtpEgressPolicyName(name), { spec: smtpEgressPolicySpec(name) });
  // An upgrade rehearsal Staging starts on an empty database and never reaches Production's: no import, no policy.
  // On a shared Staging server the import Job (below) reads Production, not a CloudNativePG import pod.
  const sharedImport = sourceProject && !development && !pilot.stagingRehearsal && target.shared;
  if (sourceProject && !development && !pilot.stagingRehearsal) await add(group('networking.k8s.io/v1', 'networkpolicies'), 'networking.k8s.io/v1', 'NetworkPolicy',
    databaseImportPolicyName(name), { spec: sharedImport ? stagingImportSourceSpec(name, sourceDatabase.cluster)
      : databaseImportPolicySpec(name, sourceProject, sourceDatabase.cluster) });
  if (sharedImport) await add(group('networking.k8s.io/v1', 'networkpolicies'), 'networking.k8s.io/v1', 'NetworkPolicy',
    stagingImportEgressName(name), { spec: stagingImportEgressSpec(name, sourceDatabase.cluster, target.cluster) });
  await add(core + '/secrets', 'v1', 'Secret', secret, { stringData: {
    ...(!sourceProject && pilot.record?.data.saasOrderId && {
      'saas-login':pilot.record.data.saasEmail, 'saas-company':pilot.record.data.displayName,
      'saas-password':newTenantCredential()
    }),
    // Independent per project (M4): an existing Secret is kept as created.
    'signing-key': newTenantCredential(),
    'odoo-password': newTenantCredential()
  } });
  if (target.shared) await ensureSharedDatabase(kubernetes, namespace, target, shared);
  // Created once: a retried fork finds it and leaves it as it is (the Job waits for the new database to exist).
  if (sharedImport) {
    const image = settings.postgresImage || (await kubernetes(group('postgresql.cnpg.io/v1', 'clusters') + '/' + target.cluster)).data?.status?.image;
    if (!image) throw new Error('Could not determine the PostgreSQL image for the Staging copy.');
    await add(group('batch/v1', 'jobs'), 'batch/v1', 'Job', stagingImportName(name), stagingImportJob(name, sourceDatabase, target, image, clearSchema));
  }
  if (!development && !target.shared) await add(group('postgresql.cnpg.io/v1', 'clusters'), 'postgresql.cnpg.io/v1', 'Cluster', database, {
    spec: ownDatabaseClusterSpec({ settings, budgets, instances, nodeSelector, sourceProject, pilot, sourceDatabase }) });
  // With buildBackups.target objectStore, and for a SaaS client on a shared server, the rollback snapshots live in
  // the backup bucket (phase 5, objectStoreSnapshots).
  // A growable rollback volume is created on the database's worker at once (the annotation the scheduler
  // would set), so a build's snapshot stays local instead of landing wherever its first build pod runs.
  const backupNode = capacityPlan?.node && !capacityPlan.backupVolume && settings.storageClass === settings.growableStorageClass;
  if (!development && settings.buildsEnabled && !objectStoreSnapshots(settings, target)) await add(core + '/persistentvolumeclaims', 'v1', 'PersistentVolumeClaim', name + '-build-backups', {
    ...(backupNode && { metadata: { annotations: { 'volume.kubernetes.io/selected-node': capacityPlan.node } } }), spec: {
    ...(capacityPlan?.backupVolume && {volumeName:capacityPlan.backupVolume}),
    accessModes: ['ReadWriteOnce'], storageClassName: settings.storageClass,
    resources: { requests: { storage: settings.buildBackupSize || '10Gi' } }
  } });
  await add(core + '/services', 'v1', 'Service', service, { spec: {
    selector: labels, ports: [{ name:'http', port: 80, targetPort: 'web' }, ...(direct?[{name:'websocket',port:8072,targetPort:'websocket'}]:[])]
  } });
  if(direct){for(const resource of envoyResources(settings,pilot)){const {metadata,...fields}=resource;
    if(resource.kind==='HTTPRoute' && pilot.record?.data.saasRestore){
      for(const rule of fields.spec.rules) for(const ref of rule.backendRefs || []) {
        ref.name='build-maintenance';ref.port=80;
      }
    }
    await add(group(resource.apiVersion,resource.kind==='HTTPRoute'?'httproutes':resource.kind==='BackendTrafficPolicy'?'backendtrafficpolicies':'envoyextensionpolicies'),resource.apiVersion,resource.kind,metadata.name,{...fields,metadata});}}
  else await add(group('gateway.networking.k8s.io/v1', 'httproutes'), 'gateway.networking.k8s.io/v1', 'HTTPRoute', service, { spec: {
    hostnames: [pilot.host],
    parentRefs: [{ name: settings.gatewayName, namespace: settings.gatewayNamespace, sectionName: settings.httpsListener }],
    rules: projectProxyRules(pilot.record?.data.saasRestore?'build-maintenance':service)
  } });
  await add(group('apps/v1', 'deployments'), 'apps/v1', 'Deployment', pilot.workloadDeployment, { spec: {
    replicas: 0, strategy: { type: 'Recreate' }, selector: { matchLabels: labels },
    template: { metadata: { labels }, spec: {
      ...(nodeSelector && {nodeSelector}),
      automountServiceAccountToken: false,
      ...(pullSecrets.length && { imagePullSecrets: pullSecrets }),
      securityContext: { seccompProfile: { type: 'RuntimeDefault' } },
      ...(legacyBuild && { initContainers: [{
        ...odoo, name: 'build-addon', command: ['sh', '-ec'], args: [`
          python3 -c 'import ast,pathlib,xml.etree.ElementTree as xml; p=pathlib.Path("/mnt/extra-addons/hmlab_build_probe"); ast.literal_eval((p/"__manifest__.py").read_text()); xml.parse(p/"probe.xml")'
          /entrypoint.sh odoo -d odoo -i ${release.edition === 'Enterprise' ? 'web_enterprise' : 'web'},hmlab_shared_state,hmlab_build_probe -u hmlab_build_probe --without-demo=all --stop-after-init --no-http --addons-path=${addonsPath}
          /entrypoint.sh odoo shell -d odoo --no-http --addons-path=${addonsPath} <<'PY'
import os
admin = env.ref("base.user_admin")
password = os.environ["HMLAB_CONNECT_PASSWORD"]
params = env["ir.config_parameter"].sudo()
get_parameter = getattr(params, "get_str", None) or params.get_param
set_parameter = getattr(params, "set_str", None) or params.set_param
if not get_parameter("hmlab.connect_initialized"):
    set_parameter("hmlab.connect_initialized", "1")
    # A v2 Staging fork keeps the cloned human credentials; Connect is independent.
    if os.environ.get("HMLAB_ENVIRONMENT") != "staging" or getattr(admin, "_hmlab_connect_version", 1) < 2:
        admin.write({"password": password})
set_parameter("web.base.url", "https://" + os.environ["HMLAB_CONNECT_HOST"])
set_parameter("report.url", "http://127.0.0.1:8069")
set_parameter("ir_attachment.location", "db")
# Move bootstrap icons/assets while their files are still present in this init container.
env["ir.attachment"].sudo().force_storage()
env.cr.execute("""
    CREATE OR REPLACE VIEW public.hmlab_filestore_metrics AS
    SELECT COALESCE(sum(octet_length(db_datas)), 0) AS database_bytes
    FROM public.ir_attachment WHERE db_datas IS NOT NULL
""")
env.cr.execute("SELECT 1 FROM pg_roles WHERE rolname = 'cnpg_metrics_exporter'")
if env.cr.fetchone():
    env.cr.execute("GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter")
${sourceProject ? stagingNeutralization : ''}
env.cr.commit()
PY
        `]
      }] }),
      containers: [
        { ...odoo, name: 'odoo', command: target.shared ? reportUrlStartFor(target.name) : reportUrlStart, args: ['odoo', '-d', target.name, '--no-database-list', '--proxy-mode',
          // A shared-database login has a connection limit: keep Odoo's own pool below it.
          ...(target.shared ? ['--db_maxconn=' + Math.max(2, shared.connectionLimit - 6)] : []),
          '--max-cron-threads=' + runtime.cronThreads, '--addons-path=' + addonsPath, '--load=base,web,hmlab_shared_state'],
          readinessProbe: { tcpSocket: { port: 8069 }, periodSeconds: 5 } },
        { name: 'gateway', ...(budgets && {resources:budgets.gateway}), image: settings.nginxImage, ports: [{ name: 'web', containerPort: 8080 }],
          startupProbe: { httpGet: { path: '/healthz', port: 'web' }, periodSeconds: 5, failureThreshold: 60 },
          readinessProbe: { tcpSocket: { port: 'web' }, periodSeconds: 5 },
          volumeMounts: [{ name: 'gateway', mountPath: '/etc/nginx/conf.d', readOnly: true }] }
      ],
      volumes: [
        ...(!release.platformModulesInImage ? [{ name: 'module', configMap: { name: release.sharedStateConfigMap || 'project-shared-state' } }] : []),
        { name: 'gateway', configMap: { name: 'project-odoo-gateway' } },
        ...(legacyBuild ? [{ name: 'custom-addon', configMap: { name: 'pending-addon' } }] : [])
      ]
    } }
  } });
}

// The CloudNativePG Cluster spec of an environment's own database (<environment>-db, database and login odoo): Production,
// or a Staging fork that imports Production (sourceProject). Also used to move a client off a shared server.
export function ownDatabaseClusterSpec({ settings, budgets, instances, nodeSelector, sourceProject, pilot, sourceDatabase }) {
  return {
    ...(budgets && {resources:budgets.database}),
    instances,
    smartShutdownTimeout: tenantSmartShutdownSeconds,
    ...((!sourceProject && budgets || instances > 1) && {postgresql:{
      ...(!sourceProject && budgets && {parameters:{
        ...postgresParametersFor(budgets.database?.limits?.memory),
        // HMLAB 2 GiB volumes (legacy or growable): keep WAL well below the volume.
        ...(settings.storageSize==='2Gi' && (settings.legacyProjectStorageClass || settings.growableStorageClass) && {max_wal_size:'512MB'}),
        // A 1 GiB volume (demo sizing) holds data and WAL: keep WAL well below the volume.
        ...(settings.storageSize && quantity(settings.storageSize) <= 1024 ** 3 && {max_wal_size:'256MB', min_wal_size:'64MB'})
      }}),
      // HA (docs/PORTAL-PROVIDERS.md, phase 4): a commit waits for one standby, so a failover loses
      // no committed transaction; 'preferred' keeps writes going while no standby is available.
      ...(instances > 1 && {synchronous:{method:'any', number:1, dataDurability:'preferred'}})
    }}),
    ...(settings.postgresImage && { imageName: settings.postgresImage }),
    enableSuperuserAccess: false,
    monitoring: { customQueriesConfigMap: [{ name: 'project-odoo-storage-metrics', key: 'queries' }] },
    affinity: { ...(nodeSelector && {nodeSelector}), topologyKey: 'kubernetes.io/hostname', podAntiAffinityType: 'required' },
    bootstrap: { initdb: {
      database: 'odoo', owner: 'odoo',
      ...(sourceProject && !pilot.stagingRehearsal && {
        import: {
          type: 'microservice', databases: [sourceDatabase.name], source: { externalCluster: 'production' },
          postImportApplicationSQL: [
            'TRUNCATE hmlab_http_session, hmlab_connect_ticket',
            "DELETE FROM ir_config_parameter WHERE key IN ('hmlab.connect_initialized', 'web.base.url')"
          ]
        }
      })
    } },
    ...(sourceProject && !pilot.stagingRehearsal && { externalClusters: [{
      name: 'production',
      connectionParameters: { host: sourceDatabase.host, user: sourceDatabase.user, dbname: sourceDatabase.name },
      password: { name: sourceDatabase.secret, key: 'password' }
    }] }),
    storage: { storageClass: settings.storageClass, size: settings.storageSize }
  };
}

// What a Production SaaS client on a shared server needs to have its own database again (own-database-move.mjs): the
// Cluster as provisionProject renders it for its plan (saasSizing), its ingress policy, and the rollback-snapshot volume
// builds use when the snapshots are not in the bucket. No node is pinned: the scheduler places the new cluster.
export function ownProductionDatabase(config, pilot) {
  const name = pilot.project;
  const sizing = pilot.record?.data.saasSizing && JSON.parse(pilot.record.data.saasSizing);
  const settings = withGrowableStorage(sizing ? { ...config.provisioning, ...saasProvisioningOverrides(sizing, config.provisioning) } : config.provisioning);
  const budgets = sizing ? saasWorkloadResources(sizing, settings) : settings.projectCapacity?.enabled ? resourceProfile(settings, true) : null;
  const labels = { [projectLabel]: name };
  return {
    cluster: { apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster', metadata: { name: name + '-db', labels },
      spec: ownDatabaseClusterSpec({ settings, budgets, instances: databaseInstances(settings, true), nodeSelector: null, sourceProject: null, pilot }) },
    policy: { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: databasePolicyName(name), labels },
      spec: databasePolicySpec(name, settings) },
    backups: settings.buildsEnabled && !objectStoreSnapshots(settings, databaseTarget(name, null)) ? { apiVersion: 'v1', kind: 'PersistentVolumeClaim',
      metadata: { name: name + '-build-backups', labels }, spec: { accessModes: ['ReadWriteOnce'], storageClassName: settings.storageClass,
        resources: { requests: { storage: settings.buildBackupSize || '10Gi' } } } } : null
  };
}
