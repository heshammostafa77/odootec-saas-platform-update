import { backupStore, buildSnapshotPrefix } from './backup-s3.mjs';
import { metadataList, removeMetadata } from './kube-list.mjs';
import { growableVolume, localVolumeRecycler, scrubCommand } from './volume-recycling.mjs';
import { deleteProjectDns } from './project-dns.mjs';
import { jobDatabasePolicyName } from './job-database-policy.mjs';
import { databaseImportPolicyName, databasePolicyName } from './database-policy.mjs';
import { stagingStorage } from './staging-capacity.mjs';
import { databaseTarget, environmentTarget, objectStoreSnapshots, removeSharedDatabase, sharedAccessPolicyName } from './shared-database.mjs';

export async function deleteEnvironment(kubernetes, settings, token, pilot, expectedDatabaseUid, { store } = {}) {
  const stagingClass = pilot.parentStateName && stagingStorage(settings).storageClass;
  const storageClasses = [settings.storageClass, settings.legacyProjectStorageClass, stagingClass].filter(Boolean);
  const recycling = localVolumeRecycler(kubernetes, settings, pilot, storageClasses);
  const cleanupAction = pilot.parentStateName ? 'Delete Staging' : 'Delete Project';
  const { project: name, workloadNamespace: namespace, host } = pilot;
  const core = '/api/v1/namespaces/' + namespace;
  const group = (api, resource) => '/apis/' + api + '/namespaces/' + namespace + '/' + resource;
  const database = name + '-db';
  const clusterPath = group('postgresql.cnpg.io/v1', 'clusters') + '/' + database;
  const selector = '?labelSelector=' + encodeURIComponent('cnpg.io/cluster=' + database);
  const claimsPath = core + '/persistentvolumeclaims';
  const volumesPath = '/api/v1/persistentvolumes';
  const checked = async (path, body, method, allowed = [200, 404]) => {
    const result = await kubernetes(path, body, method);
    if (!allowed.includes(result.status)) throw new Error('Cleanup could not access ' + path.split('?')[0] + ' (' + result.status + ').');
    return result.data;
  };
  const remove = (path, object) => checked(path, {
    propagationPolicy: 'Foreground', preconditions: { uid: object.metadata.uid }
  }, 'DELETE', [200, 202, 404]);
  const owned = async path => {
    const object = await checked(path);
    if (object && object.metadata.labels?.['hmlab.io/project'] !== name) {
      throw new Error('Cleanup stopped because ' + object.metadata.name + ' is not owned by this environment.');
    }
    return object;
  };
  const wait = async (check, description) => {
    for (let attempt = 0; attempt < 25; attempt++) {
      const result = await check();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error('Still waiting for ' + description + '. Retry ' + cleanupAction + ' to continue.');
  };
  const cluster = await owned(clusterPath);
  if (cluster && expectedDatabaseUid && cluster.metadata.uid !== expectedDatabaseUid)
    throw new Error('The database identity no longer matches the verified final backup.');
  const projectClaims = async () => {
    const lists = await Promise.all([checked(claimsPath + selector), checked(claimsPath + '?labelSelector=' + encodeURIComponent('hmlab.io/project=' + name))]);
    return [...new Map(lists.flatMap(list => list.items).map(item => [item.metadata.uid, item])).values()];
  };
  const claims = await projectClaims();
  const claimUids = new Set(claims.map(claim => claim.metadata.uid));
  const volumes = (await checked(volumesPath)).items.filter(volume => {
    const claim = volume.spec.claimRef;
    return claim?.namespace === namespace && (claimUids.has(claim.uid) ||
      (!cluster && claim.name.startsWith(database + '-') && /^\d+(?:-(?:wal|tbs-.+))?$/.test(claim.name.slice(database.length + 1))));
  });
  const retained = volumes.filter(volume => volume.spec.persistentVolumeReclaimPolicy === 'Retain');
  const growable = volume => growableVolume(volume, settings);
  if (retained.some(volume => !growable(volume) && (!settings.checkLocalCapacity || !volume.spec.local ||
      !storageClasses.includes(volume.spec.storageClassName)))) {
    throw new Error('This project has retained storage that requires administrator cleanup.');
  }

  const workloadPaths = [
    // Check exact owned policy names even after an interrupted cleanup removed the Deployment.
    group('gateway.networking.k8s.io/v1', 'httproutes') + '/' + name + '-odoo-ws',
    group('gateway.envoyproxy.io/v1alpha1', 'backendtrafficpolicies') + '/' + name + '-odoo',
    group('gateway.envoyproxy.io/v1alpha1', 'backendtrafficpolicies') + '/' + name + '-odoo-ws',
    group('gateway.envoyproxy.io/v1alpha1', 'envoyextensionpolicies') + '/' + name + '-odoo',
    group('gateway.networking.k8s.io/v1', 'httproutes') + '/' + name + '-odoo',
    group('apps/v1', 'deployments') + '/' + pilot.workloadDeployment,
    core + '/services/' + name + '-odoo',
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + name + '-build-health',
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + name + '-odoo',
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + jobDatabasePolicyName(name),
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + databaseImportPolicyName(name),
    // A Staging copy on a shared SaaS Staging server: its import Job's egress (the Job goes with the project's Jobs).
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + name + '-db-import-egress',
    // A demo moved onto the shared demo database (shared-database-move.mjs).
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + name + '-shared-db-egress',
    group('networking.k8s.io/v1', 'networkpolicies') + '/' + name + '-db-move',
    core + '/secrets/' + name + '-connect',
    ...(settings.backups?.enabled ? [group('batch/v1', 'cronjobs') + '/' + name + '-daily'] : [])
  ];
  await Promise.all(workloadPaths.map(async path => {
    const object = await owned(path);
    if (object) await remove(path, object);
  }));
  await wait(async () => !await owned(group('apps/v1','deployments')+'/'+pilot.workloadDeployment), 'Odoo to stop');

  // Completed build Jobs can still hold the backup PVC through their retained pods.
  // Keep scrub Jobs as deletion evidence until their volumes are removed.
  const jobsPath = group('batch/v1', 'jobs');
  const buildJobs = (await metadataList(kubernetes,jobsPath + '?labelSelector=' + encodeURIComponent('hmlab.io/project=' + name)))
    .filter(job => !job.metadata.name.startsWith('scrub-'));
  const jobUids = new Set(buildJobs.map(job => job.metadata.uid));
  for (const job of buildJobs) await remove(jobsPath + '/' + job.metadata.name, job);
  await wait(async () => {
    const pods = await metadataList(kubernetes,core + '/pods?labelSelector=' + encodeURIComponent('hmlab.io/project=' + name));
    const ownedPods = pods.filter(pod => {
      const labels = pod.metadata.labels || {}, owners = pod.metadata.ownerReferences || [];
      const jobName = labels['batch.kubernetes.io/job-name'];
      const orphanedJob = !owners.length && labels['batch.kubernetes.io/controller-uid'] &&
        jobName && !jobName.startsWith('scrub-');
      return labels['hmlab.io/project'] === name && (orphanedJob || owners.some(owner =>
        jobUids.has(owner.uid) || (owner.kind === 'Job' && owner.name && !owner.name.startsWith('scrub-'))));
    });
    for (const pod of ownedPods) await remove(core + '/pods/' + pod.metadata.name, pod);
    return !ownedPods.length;
  }, 'build pods to release the backup volume');

  // A demo on the shared demo database has no cluster of its own, but its retained build-backups volume
  // still needs emptying (its scrub image then comes from the settings).
  if (retained.length) {
    if (cluster && cluster.metadata.annotations?.['cnpg.io/hibernation'] !== 'on') {
      await checked(clusterPath, { metadata: { resourceVersion: cluster.metadata.resourceVersion,
        annotations: { 'cnpg.io/hibernation': 'on' } } }, 'PATCH', [200]);
    }
    if (cluster) await wait(async () => {
      const current = await owned(clusterPath);
      return current?.status?.conditions?.some(condition =>
        condition.type === 'cnpg.io/hibernation' && condition.status === 'True') &&
        !(await checked(core + '/pods' + selector)).items.length;
    }, 'PostgreSQL to stop');

    const scrubImage = settings.postgresImage || cluster?.status?.image;
    await Promise.all(retained.map(async volume => {
      const claim = volume.spec.claimRef;
      const jobName = 'scrub-' + claim.uid;
      const jobs = group('batch/v1', 'jobs');
      const path = jobs + '/' + jobName;
      if (!await owned(path)) {
        if (!scrubImage) throw new Error('No PostgreSQL image is configured for the volume cleanup job.');
        await checked(jobs, {
          apiVersion: 'batch/v1', kind: 'Job',
          metadata: { name: jobName, labels: { 'hmlab.io/project': name } },
          spec: { backoffLimit: 0, activeDeadlineSeconds: 120, template: { spec: {
            restartPolicy: 'Never', automountServiceAccountToken: false,
            securityContext: { runAsUser: 26, runAsGroup: 26, runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
            containers: [{ name: 'scrub', image: scrubImage,
              resources:{requests:{cpu:'25m',memory:'16Mi','ephemeral-storage':'16Mi'},limits:{cpu:'250m',memory:'128Mi','ephemeral-storage':'64Mi'}},
              command: ['sh', '-ec', scrubCommand],
              securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
              volumeMounts: [{ name: 'database', mountPath: '/data' }] }],
            volumes: [{ name: 'database', persistentVolumeClaim: { claimName: claim.name } }]
          } } }
        }, 'POST', [201]);
      }
      await wait(async () => {
        const job = await owned(path);
        if (job?.status?.conditions?.some(condition => condition.type === 'Failed' && condition.status === 'True')) {
          await remove(path, job);
          throw new Error('The volume cleanup job failed. Retry ' + cleanupAction + ' to continue.');
        }
        return job?.status?.succeeded && job;
      }, 'the PostgreSQL volume to be emptied');
    }));
  }

  for (const volume of retained) {
    const jobName = 'scrub-' + volume.spec.claimRef.uid;
    const job = await owned(group('batch/v1', 'jobs') + '/' + jobName);
    if (!job?.status?.succeeded) throw new Error('A retained volume needs administrator cleanup before deletion can finish.');
    const pods = (await checked(core + '/pods?labelSelector=' +
      encodeURIComponent('batch.kubernetes.io/job-name=' + jobName))).items;
    for (const pod of pods) {
      if (pod.metadata.ownerReferences?.some(owner => owner.uid === job.metadata.uid)) {
        await remove(core + '/pods/' + pod.metadata.name, pod);
      }
    }
    if (!growable(volume)) await recycling.prepare(volume, job);
  }
  if (cluster) await remove(clusterPath, cluster);
  await wait(async () => !await checked(clusterPath), 'the PostgreSQL cluster to be removed');
  // A demo on the shared demo database: drop its database and login there; the shared cluster stays.
  const target = environmentTarget(pilot);
  if (target.shared) await wait(() => removeSharedDatabase(kubernetes, namespace, target, name), 'the shared database to be dropped');
  // A move onto the shared cluster that never switched may have left a login and database there.
  let move = null;
  try { move = JSON.parse(pilot.record?.data?.sharedDatabaseMove || 'null'); } catch {}
  if (!target.shared && !pilot.parentStateName && move?.cluster && move.phase !== 'failed') {
    const leftover = databaseTarget(name, { sharedDatabase: move.cluster });
    await wait(() => removeSharedDatabase(kubernetes, namespace, leftover, name), 'the unused demo database to be dropped');
  }
  // Keep PostgreSQL ingress closed until its pods are gone.
  // A shared SaaS server's per-client access policy goes once the client's database there is dropped.
  for (const path of [databasePolicyName(name), sharedAccessPolicyName(name)].map(item => group('networking.k8s.io/v1', 'networkpolicies') + '/' + item)) {
    const policy = await owned(path);
    if (policy) await remove(path, policy);
  }
  for (const claim of (await projectClaims())) {
    if (claimUids.has(claim.metadata.uid)) await remove(claimsPath + '/' + claim.metadata.name, claim);
  }
  await wait(async () => !(await projectClaims()).length, 'the database claims to be removed');
  await Promise.all(volumes.map(async volume => {
    const path = volumesPath + '/' + volume.metadata.name;
    if (retained.includes(volume)) {
      const job = await owned(group('batch/v1', 'jobs') + '/scrub-' + volume.spec.claimRef.uid);
      if (!job?.status?.succeeded) throw new Error('A retained volume needs administrator cleanup before deletion can finish.');
      // Growable volumes: switch the released volume to Delete so the CSI driver removes the logical
      // volume and the PV together. Pool volumes are removed here and recycled below.
      if (growable(volume)) await checked(path, { metadata: { resourceVersion: (await checked(path))?.metadata.resourceVersion },
        spec: { persistentVolumeReclaimPolicy: 'Delete' } }, 'PATCH', [200, 404]);
      else await remove(path, volume);
    }
    await wait(async () => !await checked(path), 'the persistent volume to be removed');
  }));
  await recycling.restore();
  for (const resource of [group('batch/v1', 'jobs'), core + '/configmaps']) {
    await removeMetadata(kubernetes,resource,'hmlab.io/project='+name);
  }
  // Object-stored rollback snapshots and Staging copies go with their environment (phase 5); its
  // off-site project backups are kept by their own retention.
  if (objectStoreSnapshots(settings, target)) {
    const snapshots = store || backupStore(settings.backups);
    for (const key of await snapshots.keys(buildSnapshotPrefix(settings.backups, name))) await snapshots.remove(key);
  }
  // Uploaded import archives and their validated copies go too (audit run 4): only the per-import record, which this
  // cleanup removes above, drove their removal, so they would otherwise stay in storage indefinitely.
  if (settings.backups?.enabled && settings.backups.prefix) {
    const imports = store || backupStore(settings.backups);
    for (const key of await imports.keys(settings.backups.prefix.replace(/^\/+|\/+$/g, '') + '-imports/' + name + '/')) await imports.remove(key);
  }
  await deleteProjectDns(settings.cloudflareDns, token, host);
}
