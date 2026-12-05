import {saasSizingDefaults,validSaasSizing,saasProvisioningOverrides,saasWorkloadResources,demoSaasSizing} from './saas-sizing.mjs';
import { databaseClusterPath, databaseTarget, objectStoreSnapshots, saasSharedServer, saasStagingServer, sharedDatabaseMemory, sharedDatabaseReady, sharedDatabaseSettings, sharedDatabaseSupports } from './shared-database.mjs';
import { moveCandidate, moveInProgress, sharedDatabaseMover, stageMoveRecord, stageMoveUpdate } from './shared-database-move.mjs';
import { nextMoveWindow, ownDatabaseMover, ownMoveActive, ownMoveCleanupDue, ownMoveKey, ownMoveState, scheduleOwnMove, sharedSeatLimit } from './own-database-move.mjs';
import { saasSharedDatabaseSettings, saasSharedDatabases } from './saas-shared-database.mjs';
import {prepareKitPromotion,saasUpdates} from './saas-updates.mjs';
import {saasRetirement} from './saas-retirement.mjs';
import {saasSteps} from './saas-steps.mjs';
import {buildFailureKind,retryFields,retryState} from './saas-retry.mjs';
import {adminUsagePanelTitles,monitorMarkers,projectMonitor,saasResourceSnapshot} from './project-monitor.mjs';
import {grants,projectRole,stagingAccess,developerRequest,publicProfile,developerCatalog} from './project-access.mjs';
import { proxyMode, environmentRoutes, setEnvironmentBackend, setEnvoyWorkerRoute, syncSignInLimits } from './project-envoy.mjs';
import { branchDeletion, branchDeletions, branchDeleted } from './branch-delete.mjs';
import { assertStorageSettings, growableProvisioning, podRequest, quantity, stagingAdmission, stagingStorage } from './staging-capacity.mjs';
import { projectShell } from './project-shell.mjs';
import { deploymentAvailability, projectStatus } from './project-status.mjs';
import {smallJson as readSmallJson} from './import-sftp.mjs';
import {auditAction,auditCsv,auditResult,auditScreenDays,auditRetentionDays,repeatFilter} from './project-audit.mjs';
// The parsed body is kept on the request so the audit log can record its safe fields (project-audit.mjs).
const smallJson=async(req,...rest)=>{const value=await readSmallJson(req,...rest);req.hmlabAuditInput=value;return value;};
import { selfServiceSettings, trialRemovalDate } from './project-creators.mjs';
import { RECONNECT_GITHUB, refreshCreatorToken, refusedTokens, customerRepositoryProblem, projectNameFromRepository, uniqueProjectName, customerRepositorySettings, customerScopes, customerSource, ensureRepositoryHook, initializeRepository, grantedScopes, removeRepositoryHook, repositoryById, repositoryHookSecret, sealToken, unsealToken } from './customer-github.mjs';
import { projectImports } from './project-imports.mjs';
import { projectBackups } from './project-backups.mjs';
import { mergeBranchCode } from './project-merge.mjs';
import { productionUpgradePreview, upgradeCommit, upgradeCommitMessage, upgradedRecordFields } from './production-upgrade.mjs';
import { changeBuildSalt, changeFields, changeOutcome, changeRunning, changeView, productionBranchPreview, productionChange, startProductionChange } from './production-branch.mjs';
import { productionRollback, rollbackCommit, rollbackMessage } from './project-rollback.mjs';
import { stagingMails } from './staging-mails.mjs';
import { storageBreakdown } from './storage-breakdown.mjs';
import { CAPACITY, LockBusy, activityFor, envScope, keyScope, lockManager, projectScope } from './project-locks.mjs';
import { historyCommits, mergeCache } from './project-history.mjs';
import { connectAsProbe, connectUsers } from './connect-users.mjs';
import { publicError, publicText } from './public-text.mjs';
import { logView } from './saas-subscriptions.mjs';
import { buildPipeline, buildLock, redactLog } from './builds.mjs';
import { releaseAllowed, releaseCatalog, restrictedRelease, selectedRelease } from './odoo-releases.mjs';
import { request as httpsRequest } from 'node:https';
import { SESSION_MS, sessionRevocations as revocationCache } from './session-revocations.mjs';
import { deleteEnvironment } from './project-delete.mjs';
import { expired, extendMonth, pausedAnnotation, projectLimits, stagingEnvironments, subscriptionPaused } from './subscriptions.mjs';
import { deleteProjectDns, ensureProjectDns, projectDnsAvailable } from './project-dns.mjs';
import { provisionProject, reportUrlStart } from './project-workload.mjs';
import { readTenantSecret } from './tenant-secrets.mjs';
import { idleStatus, stagingIdle } from './staging-idle.mjs';
import { projectRuntime } from './project-runtime.mjs';
import { withCronThreads } from './production-runtime.mjs';
import { currentSize, diskProblem, expandableVolume, gib, growthRoom, sizePresets, sizeProblem, volumeNode, withSize } from './production-size.mjs';
import { WorkerLimitError, cronThreadsOf, memoryLimitMiB, parseWorkerLimits, readWorkerLimits, suggestedWorkerLimits, workerArgs, workerLimitProblem } from './worker-limits.mjs';
import { tenantUsers } from './tenant-users.mjs';
import { tenantPassword } from './tenant-password.mjs';
import { rehearsalGate, upgradeCandidates, upgradeReadiness } from './project-upgrade.mjs';
import { contractStatus, upgradeTransfer } from './upgrade-transfer.mjs';
import { backupStore } from './backup-s3.mjs';
import { BranchReleaseError, stageRelease, branchReleases, branchVersion, choosableReleases, developmentRelease, mergeVersionCheck, withBranchRelease } from './branch-releases.mjs';
import { SettingsError, branchDevelopmentSettings, effectiveDevelopmentSettings, projectDevelopmentDefaults, validateDevelopmentSettings, withBranchSettings } from './development-settings.mjs';
import { DEVELOPMENT_OF, developmentAdmission, developmentEligible, developmentName, developmentPilot, developmentRemoval, developmentResourceName, developmentResources, developmentSettings, developmentView, listAllDevelopmentInstances, listDevelopmentInstances } from './development-instances.mjs';
import { createHash, createHmac, randomBytes, sign, timingSafeEqual } from 'node:crypto';

const github = 'https://github.com';
const api = 'https://api.github.com';
const cookie = (name, value, age) => name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
// __Host- names (pentest finding CR2): the browser accepts them only from this exact host, Secure,
// with Path=/ and no Domain, so a sibling subdomain cannot set a cookie that shadows them.
const SESSION_COOKIE = '__Host-hmlab_session', OAUTH_COOKIE = '__Host-hmlab_oauth';
const LEGACY_COOKIES = ['hmlab_session', 'hmlab_oauth'];
const token = () => randomBytes(32).toString('base64url');

import { managedOrderFingerprint, managedProjectSlug, seedManagedRepository, validSaasSubdomain } from './managed-saas.mjs';

// Managed status answers include the host (docs/demos-portal/ENGINE-API.md): a demo that failed before Ready can still be removed.
// A failed answer may carry `error`: one redacted line saying why (for example the Odoo module error).
export const managedResult = (id, status, host, error) => ({id:'managed-' + id, status, ...(host && {host}),
  ...(status === 'ready' && {url:'https://' + host + '/web/login'}),
  ...(status === 'failed' && error && {error})});
export const failureLine = text => redactLog(text).split('\n').map(line => line.trim()).find(Boolean)?.slice(0, 600) || '';

let ownerIdWarned = false;
export function githubRoutes({ config, credentials, kubernetes, catalogRequest = kubernetes, html, projectSubscriptions, saasRuntimeEnabled, managedSaasEnabled, resolveSaasShell, readKitRelease, canViewSaas = async () => false, projectCreators = null, githubAccounts = null, auditLog = null, sessionRevocations = null, runtimeFacts, connectProbe = connectAsProbe(), backupObjectStore = undefined }) {
  const ownerId = config.ownerId === undefined || config.ownerId === null || config.ownerId === '' ? null : Number(config.ownerId);
  if (ownerId !== null && (!Number.isSafeInteger(ownerId) || ownerId <= 0)) throw Error('github.ownerId must be the owner\'s numeric GitHub account id.');
  if (config.enabled && ownerId === null && !ownerIdWarned) { ownerIdWarned = true; console.warn('github.ownerId is not set; the platform owner is matched by GitHub login, which can be renamed.'); }
  const configured = Boolean(config.enabled && credentials.clientId && credentials.clientSecret &&
    credentials.appId && credentials.privateKey && credentials.webhookSecret &&
    config.owner && config.installationId && config.allowedUsers.length);
  assertStorageSettings(config.provisioning);
  // Demo engine (docs/demos-portal/PLAN.md): managed instances build read-only from the template
  // repository at its pinned commit, take no backups, and are removed without touching GitHub.
  const demoMode = config.demos?.enabled === true;
  const demoCap = Number(config.demos?.maxRunning ?? 20);
  if (demoMode && (!Number.isInteger(demoCap) || demoCap < 1 || demoCap > 500)) throw Error('github.demos.maxRunning must be between 1 and 500.');
  // Every new demo gets this sizing instead of the managed SaaS defaults (github.demos.sizing).
  const demoSizing = demoMode ? demoSaasSizing(config.demos?.sizing) : null;
  if (demoMode && config.demos?.sizing !== undefined && config.demos?.sizing !== null && !demoSizing)
    throw Error('github.demos.sizing has an unknown key or a value out of range.');
  // New demos get a database and login in the shared demo cluster instead of a cluster each (shared-database.mjs).
  const sharedDemoDatabase = sharedDatabaseSettings(config.demos?.sharedDatabase);
  if (sharedDemoDatabase && !demoMode) throw Error('github.demos.sharedDatabase needs the demo engine (github.demos.enabled).');
  // New managed SaaS clients on a shared PostgreSQL server (github.saasSharedDatabase.provisionNew,
  // docs/SAAS-SHARED-DATABASE.md): placement() names the server with room, or fails while a new one starts.
  const saasShared = managedSaasEnabled && !demoMode ? saasSharedDatabaseSettings(config.saasSharedDatabase) : null;
  const saasPlacement = saasShared?.provisionNew ? saasSharedDatabases({ kubernetes, settings: saasShared,
    namespace: config.provisioning?.namespace || 'hmlab-projects', prometheusUrl: config.prometheusUrl }).placement : null;
  // GitHub accounts (users or organizations) whose installations of the App may supply demo templates.
  const demoAccounts = demoMode ? (Array.isArray(config.demos?.accounts) && config.demos.accounts.length ? config.demos.accounts : [config.owner])
    .map(login => String(login).toLowerCase()) : [];
  if (demoAccounts.some(login => !/^[a-z0-9](?:[a-z0-9-]{0,38})$/.test(login))) throw Error('github.demos.accounts must be GitHub logins.');
  // GitHub accounts (users or organizations) the owner works in (github.packageAccounts): their
  // installations of the App may hold the owner's projects and SaaS Kit repositories. The owner always
  // counts; managed SaaS tenant repositories stay on the owner.
  const packageAccounts = [...new Set([config.owner, ...(!demoMode && Array.isArray(config.packageAccounts) ? config.packageAccounts : [])]
    .filter(Boolean).map(login => String(login).toLowerCase()))];
  if (packageAccounts.some(login => !/^[a-z0-9](?:[a-z0-9-]{0,38})$/.test(login))) throw Error('github.packageAccounts must be GitHub logins.');
  const packageAccount = repository => packageAccounts.includes(String(repository || '').split('/')[0].toLowerCase());
  const ownerAccount = login => packageAccounts.includes(String(login || '').toLowerCase());
  if (config.provisioning?.storage?.mode === 'csi' && (config.workloadNamespace || config.workloadDeployment || config.addonPilot))
    throw Error('storage.mode csi cannot use the legacy HMLAB pilot settings (workloadNamespace, workloadDeployment, addonPilot).');
  const namespace = process.env.NAMESPACE;
  const configMaps = '/api/v1/namespaces/' + namespace + '/configmaps';
  const pilots = [...(config.project && config.workloadNamespace && config.workloadDeployment ? [config] : []), ...(config.addonPilot ? [{
    ...config, ...config.addonPilot, stateName: config.stateName + '-addon', linkExistingRepository: true, addon: true
  }] : [])];
  const callback = config.origin + '/github/callback';
  // Cookies are signed with a dedicated session key (M4); the purpose prefix keeps them
  // distinct from any other use of the same key, and a new key signs everyone out.
  const signature = value => createHmac('sha256', credentials.sessionKey).update('portal-session-v2:' + value).digest('base64url');
  const pack = data => {
    const value = Buffer.from(JSON.stringify(data)).toString('base64url');
    return value + '.' + signature(value);
  };
  // Sign-out revokes every older session of that person on the server (CR1).
  const revocations = revocationCache({ store: sessionRevocations });
  revocations.start();
  const unpack = (req, name) => {
    const raw = req.headers.cookie?.split('; ').find(value => value.startsWith(name + '='))?.slice(name.length + 1);
    if (!raw) return null;
    const [value, mac, extra] = raw.split('.');
    if (!value || !mac || extra) return null;
    const expected = signature(value);
    if (!/^[a-zA-Z0-9_-]{43}$/.test(mac) || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
    try {
      const data = JSON.parse(Buffer.from(value, 'base64url'));
      return data.exp > Date.now() ? data : null;
    } catch { return null; }
  };

  const refusedGithubTokens = githubAccounts && credentials.projectKey ? refusedTokens({ accounts: githubAccounts,
    unseal: (id, sealed) => unsealToken(credentials.projectKey, id, sealed) }) : null;
  async function request(url, options) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(12000) });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok || data?.error) {
      const error = new Error('GitHub request failed (' + response.status + ').');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function apiRequest(path, bearer, method = 'GET', body) {
    const sent = request(api + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + bearer, Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json'
      },
      body: body && JSON.stringify(body)
    });
    // A creator's saved token that GitHub refuses is forgotten; the creator is asked to reconnect.
    return refusedGithubTokens ? sent.catch(async error => {
      if (error.status !== 401 || !refusedGithubTokens.has(bearer)) throw error;
      await refusedGithubTokens.refused(bearer);
      throw Object.assign(Error(RECONNECT_GITHUB), { status: 409, reconnect: true });
    }) : sent;
  }

  function appJwt() {
    const now = Math.floor(Date.now() / 1000);
    const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
    const unsigned = encode({ alg: 'RS256', typ: 'JWT' }) + '.' +
      encode({ iat: now - 30, exp: now + 540, iss: credentials.appId });
    return unsigned + '.' + sign('RSA-SHA256', Buffer.from(unsigned), credentials.privateKey).toString('base64url');
  }

  // `repository` (owner/name) selects the installation: a repository of another allowed account (a demo
  // template account, github.demos.accounts, or a SaaS Kit account, github.packageAccounts) uses that
  // account's installation of the same GitHub App; another account's repository is a customer's.
  async function installationToken(repository) {
    const jwt = appJwt();
    const owner = typeof repository === 'string' ? repository.split('/')[0].toLowerCase() : '';
    const foreign = owner && owner !== config.owner.toLowerCase();
    const kitAccount = foreign && !demoMode && packageAccounts.includes(owner);
    if (!demoMode && customerRepos && foreign && !kitAccount) return customerToken(repository);
    if (kitAccount) {
      const installation = await accountInstallation(owner, jwt);
      if (!installation) throw Object.assign(Error('The GitHub App is not installed on ' + owner + '.'), { status: 422 });
      return (await apiRequest('/app/installations/' + installation.id + '/access_tokens', jwt, 'POST')).token;
    }
    if (demoMode && foreign) {
      if (!demoAccounts.includes(owner)) throw Object.assign(Error('This GitHub account is not allowed for demo templates.'), { status: 422 });
      const installation = await apiRequest('/repos/' + repository + '/installation', jwt);
      if (installation.account?.login?.toLowerCase() !== owner) throw new Error('GitHub App installation belongs to a different account.');
      return (await apiRequest('/app/installations/' + installation.id + '/access_tokens', jwt, 'POST')).token;
    }
    const installation = await apiRequest('/app/installations/' + config.installationId, jwt);
    if (installation.account.login.toLowerCase() !== config.owner.toLowerCase()) {
      throw new Error('GitHub App installation belongs to a different account.');
    }
    const result = await apiRequest('/app/installations/' + config.installationId + '/access_tokens', jwt, 'POST');
    return result.token;
  }

  // The App's active installation on an account (case-insensitive login), or null.
  async function accountInstallation(login, jwt = appJwt()) {
    for (let page = 1; page <= 5; page++) {
      const batch = await apiRequest('/app/installations?per_page=100&page=' + page, jwt);
      const found = batch.find(item => item.account?.login?.toLowerCase() === login.toLowerCase() && !item.suspended_at);
      if (found) return found;
      if (batch.length < 100) return null;
    }
    return null;
  }

  // A Git session that reads a SaaS Kit and writes a tenant repository: one token per account
  // (managed-saas.mjs managedGitConfig), so a Kit on another account never sees the owner's token.
  async function gitAccess(...repositories) {
    const accounts = {};
    for (const repository of repositories) {
      const login = String(repository).split('/')[0];
      if (!accounts[login]) accounts[login] = await installationToken(login.toLowerCase() === config.owner.toLowerCase() ? undefined : repository);
    }
    return { accounts };
  }

  // Customer-owned repository: the token of the creator who linked it, for that project only.
  async function customerToken(repository) {
    // previousFullName: builds started before a rename still name the repository the old way.
    const pilot = (await dynamicProjects()).find(p => p.record.data.githubAccount === 'user' &&
      [p.record.data.fullName, p.record.data.previousFullName].some(name => name?.toLowerCase() === repository.toLowerCase()));
    const token = pilot && await userToken(Number(pilot.record.data.githubUserId));
    if (!token) throw Object.assign(Error(RECONNECT_GITHUB), { status: 409, reconnect: true });
    return token;
  }
  async function userToken(id) {
    if (!githubAccounts || !Number.isSafeInteger(id)) return null;
    const row = await githubAccounts.get(id);
    const token = row ? unsealToken(credentials.projectKey, id, row.sealedToken) : null;
    refusedGithubTokens?.remember(token, id);
    return token;
  }

  async function project(pilot = config) {
    if (pilot.dynamic) return pilot.record;
    const projectName = pilot.stateName;
    const result = await kubernetes(configMaps + '/' + projectName);
    if (result.status === 404) return null;
    if (result.status !== 200) throw new Error('Could not load the pilot project.');
    return result.data;
  }

  async function createProject(pilot) {
    const projectName = pilot.stateName;
    let state = await project(pilot);
    if (!state) {
      const result = await kubernetes(configMaps, {
        apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: projectName },
        data: { marker: 'HMLAB project ' + token(), repository: '' }
      });
      if (result.status === 201) state = result.data;
      else if (result.status === 409) state = await project(pilot);
      else throw new Error('Could not reserve the pilot project.');
    }
    if (state.data.repository) return state.data.repository;
    const access = await installationToken();
    const path = '/repos/' + config.owner + '/' + pilot.project;
    let repo;
    if (pilot.linkExistingRepository) {
      repo = await apiRequest(path, access);
      if (!repo.private || repo.full_name.toLowerCase() !== (config.owner + '/' + pilot.project).toLowerCase()) {
        throw new Error('The selected repository must be the private pilot repository.');
      }
    } else {
      try {
        const endpoint = config.personal ? '/user/repos' : '/orgs/' + config.owner + '/repos';
        repo = await apiRequest(endpoint, access, 'POST', {
          name: pilot.project, private: true, description: state.data.marker, auto_init: true
        });
      } catch (error) {
        try { repo = await apiRequest(path, access); }
        catch { throw error; }
      }
      if (!repo.private || repo.description !== state.data.marker) {
        throw new Error('A different repository already uses the pilot name.');
      }
    }
    state.data.repository = repo.html_url;
    state.data.repositoryId = String(repo.id);
    state.data.branch = repo.default_branch;
    const updated = await kubernetes(configMaps + '/' + projectName, state, 'PUT');
    if (updated.status === 409 && (await project(pilot))?.data.repository === repo.html_url) return repo.html_url;
    if (updated.status !== 200) throw new Error('Repository created. Retry to save its project record.');
    return repo.html_url;
  }

  const projectMaps = config.provisioning &&
    '/api/v1/namespaces/' + config.provisioning.namespace + '/configmaps';
  const projectSelector = '?labelSelector=hmlab.io%2Fproject-record%3Dtrue';
  const slug = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
  const stagingResourceName = /-stg-[a-f0-9]{12}$/;
  const reservedNames = new Set(['hmlab-odoo-modules', ...pilots.map(pilot => pilot.project), new URL(config.origin).hostname.split('.')[0],
    ...(config.provisioning?.reservedNames || [])]);
  const eligible = repo => repo.private && !repo.archived && !repo.disabled && repo.default_branch &&
    ownerAccount(repo.owner?.login) &&
    slug.test(repo.name.toLowerCase()) && !stagingResourceName.test(repo.name.toLowerCase()) && !developmentResourceName.test(repo.name.toLowerCase()) &&
    !reservedNames.has(repo.name.toLowerCase());

  function dynamicPilot(record) {
    const name = record.data.name;
    return {
      project: name, stateName: record.metadata.name, host: record.data.host,
      workloadNamespace: config.provisioning.namespace, workloadDeployment: name + '-odoo',
      addon: true, dynamic: true, record
    };
  }

  function stagingPilot(pilot, stage) {
    // An upgrade rehearsal Staging runs its own newer release on an empty database (project-upgrade.mjs).
    const rehearsal = stageRelease(config.provisioning, pilot.record.data, stage);
    return {
      ...pilot, ...(rehearsal && { stagingRehearsal: rehearsal.id }), project: stage.name,
      stateName: pilot.stateName + (stage.legacy ? '-staging' : '-' + stage.name),
      parentStateName: pilot.stateName, stagingPending: !stage.configured, host: stage.host, workloadDeployment: stage.name + '-odoo',
      record: { ...pilot.record, data: { ...pilot.record.data, ...(rehearsal && { odooRelease: rehearsal.id, odooVersion: rehearsal.version }), branch: stage.branch, proxyMode:stage.proxyMode||'nginx', deleting: stage.deleting || pilot.record.data.deleting, provisioned: stage.configured ? 'true' : '',
        // Where this Staging copy's database is: a shared SaaS Staging server, or '' (its own cluster), never Production's.
        sharedDatabase: saasStagingServer(stage.sharedDatabase) ? stage.sharedDatabase : '' } }
    };
  }

  // Live Development instances (development-instances.mjs) of a portal project; none when the feature is off.
  async function developmentInstances(pilot) {
    if (!config.provisioning || !developmentSettings(config.provisioning).enabled || !pilot.dynamic || pilot.parentStateName) return [];
    return listDevelopmentInstances(kubernetes, pilot.workloadNamespace, pilot.project);
  }
  // The deployed environment behind a branch of a portal project: Production, a configured Staging or a running
  // Development instance; null when the branch has none.
  async function branchPilot(parent, branch) {
    if (!parent?.dynamic || !branch) return null;
    if (branch === parent.record.data.branch) return parent;
    const stage = stagingEnvironments(parent.record.data).find(item => item.configured && !item.deleting && item.branch === branch);
    if (stage) return stagingPilot(parent, stage);
    const instance = (await developmentInstances(parent)).find(item => item.branch === branch);
    return instance ? developmentPilot(parent, branch, config.provisioning) : null;
  }
  // Removes a branch's Development instance, if it has one (branch deletion, Delete Project).
  async function removeDevelopment(parent, branch) {
    const live = await kubernetes(workload(developmentPilot(parent, branch, config.provisioning)));
    if (live.status === 404) return false;
    if (live.status !== 200) throw new Error('Could not check the Development instance.');
    await deleteEnvironment(kubernetes, config.provisioning, credentials.cloudflareDnsToken, developmentPilot(parent, branch, config.provisioning));
    return true;
  }

  const admitStaging = config.provisioning && stagingAdmission(kubernetes, config);
  const selfService = selfServiceSettings(config.selfService);
  const customerRepos = Boolean(customerRepositorySettings(config.customerRepositories) && githubAccounts && credentials.projectKey && projectMaps);
  // Scoped locks (project-locks.mjs): operations lock only the project, environments or shared
  // capacity they change, wait their turn, and time out with a message naming what is running.
  const locks = lockManager();
  // Waits: 60 s for browser actions (their route allows 30 min), less where the caller gives up sooner.
  const STORE_WAIT = 8000, CREATE_WAIT = 30000;
  async function locked(scopes, info, operation, timeoutMs) {
    try { return await locks.run(scopes, operation, info, timeoutMs ? { timeoutMs } : undefined); }
    catch (error) {
      if (error instanceof LockBusy) return [409, { error: error.message, busy: { label: error.holder.label || '', by: error.holder.by || null } }];
      throw error;
    }
  }
  const managedScope = id => projectScope(managedProjectSlug(id));
  // Running operations on one project, for its Projects card and branch list: who, what and where.
  const projectActivity = (name, branches) => activityFor(locks.activity(), name, branches);

  async function storageAvailable(project, overrides) {
    const settings = {...config.provisioning,...overrides};
    // Growable environments: placement checks free space in the class instead of counting pool volumes.
    if (!settings.checkLocalCapacity || growableProvisioning(settings)) return true;
    const clusterPath = '/apis/postgresql.cnpg.io/v1/namespaces/' + settings.namespace + '/clusters';
    const [clusters, volumes, claims] = await Promise.all([
      kubernetes(clusterPath), kubernetes('/api/v1/persistentvolumes'),
      kubernetes('/api/v1/namespaces/' + settings.namespace + '/persistentvolumeclaims')
    ]);
    if (clusters.status !== 200 || volumes.status !== 200 || claims.status !== 200) throw new Error('Could not check PostgreSQL storage capacity.');
    const clusterName = project + '-db';
    if (clusters.data.items.some(cluster => cluster.metadata.name === clusterName)) return true;
    const storageBytes = quantity => {
      const match = /^(\d+)(Ki|Mi|Gi|Ti)?$/.exec(quantity);
      return match ? Number(match[1]) * 1024 ** ['', 'Ki', 'Mi', 'Gi', 'Ti'].indexOf(match[2] || '') : 0;
    };
    const pool = volumes.data.items.filter(volume => volume.spec.storageClassName === settings.storageClass &&
      !volume.metadata.deletionTimestamp);
    const free = pool.filter(volume => volume.status.phase === 'Available' && !volume.spec.claimRef &&
      volume.spec.accessModes.includes('ReadWriteOnce') &&
      storageBytes(volume.spec.capacity.storage) >= storageBytes(settings.storageSize)).length;
    const pending = clusters.data.items.filter(cluster => cluster.spec.storage.storageClass === settings.storageClass)
      .reduce((count, cluster) => {
        const claims = pool.filter(volume => volume.status.phase === 'Bound' &&
          volume.spec.claimRef?.namespace === settings.namespace &&
          volume.spec.claimRef.name.startsWith(cluster.metadata.name + '-') &&
          /^\d+$/.test(volume.spec.claimRef.name.slice(cluster.metadata.name.length + 1)));
        return count + Math.max(0, cluster.spec.instances - claims.length);
      }, 0);
    const pendingBackups = claims.data.items.filter(claim => claim.spec.storageClassName === settings.storageClass &&
      claim.metadata.name.endsWith('-build-backups') && claim.status.phase !== 'Bound').length;
    return free - pending - pendingBackups >= settings.databaseInstances + (settings.buildsEnabled ? 1 : 0);
  }

  const noStorage = { error: 'No free PostgreSQL volume is available. Ask the platform administrator to add storage, then retry.' };

  // A push to a new Development branch is refused once the project already has its limit of
  // Development branches: branches that still exist on GitHub and have Development builds.
  // Production and Staging branches never count; a branch already counted keeps building.
  // Development builds older than this stop counting toward the limit (Odoo.sh keeps development builds about 3 days).
  const developmentRetentionMs = () => (config.provisioning?.developmentRetentionDays ?? 3) * 86400000;
  async function developmentLimitReached(pilot, event) {
    if (pilot.parentStateName || /^0+$/.test(event.after || '')) return null;
    return developmentLimitMessage(pilot, event.ref.slice('refs/heads/'.length));
  }
  async function developmentLimitMessage(pilot, branch) {
    const data = pilot.record.data;
    const limit = projectLimits(data).development;
    const staging = new Set(stagingEnvironments(data).map(stage => stage.branch));
    // A branch whose live instance still runs counts too, so instances never outnumber the limit.
    const built = new Set([...await builds.builtDevelopmentBranches(data.name, developmentRetentionMs()),
      ...(await developmentInstances(pilot)).map(instance => instance.branch)]);
    if (built.has(branch)) return null;
    const candidates = [...built].filter(name => name !== data.branch && !staging.has(name));
    if (candidates.length < limit) return null;
    const existing = new Set();
    const access = await installationToken(data.fullName);
    for (let page = 1; page <= 10; page++) {
      const names = (await apiRequest('/repos/' + data.fullName + '/branches?per_page=100&page=' + page, access)).map(item => item.name);
      names.forEach(name => existing.add(name));
      if (names.length < 100) break;
    }
    const active = candidates.filter(name => existing.has(name));
    if (active.length < limit) return null;
    return limit
      ? 'Development branch limit reached (' + limit + '). Delete a Development branch on GitHub (' + active.slice(0, 5).join(', ') + ') or ask the administrator for a higher limit, then push again.'
      : 'This project has no Development branches in its subscription.';
  }

  // "+" on Development (Odoo.sh style): create the GitHub branch from any branch of the project and build it at once.
  async function createDevelopmentBranch(pilot, source, branch, release = 'inherit') {
    const { data } = pilot.record;
    if (pilot.parentStateName || !pilot.dynamic || !config.provisioning.buildsEnabled) return [409, { error: 'Development branches can only be created from a portal project.' }];
    if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,59}$/.test(branch) || branch.includes('..') || branch.endsWith('/') || branch.endsWith('.lock')) return [422, { error: 'Enter a branch name of up to 60 letters, numbers, dots, slashes or hyphens.' }];
    if (!source || !/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(source)) return [422, { error: 'Choose the branch to create it from.' }];
    if (!data.repositoryId) return [409, { error: 'This project has no connected repository.' }];
    const stages = stagingEnvironments(data);
    if (branch.toLowerCase() === data.branch.toLowerCase() || stages.some(stage => stage.branch.toLowerCase() === branch.toLowerCase()))
      return [409, { error: 'A Production or Staging branch already uses this name. Choose another name.' }];
    const refused = await developmentLimitMessage(pilot, branch);
    if (refused) return [409, { error: refused }];
    const access = await installationToken(data.fullName);
    const repo = '/repos/' + data.fullName;
    try { await apiRequest(repo + '/git/ref/heads/' + encodeURIComponent(branch), access); return [409, { error: 'A branch named ' + branch + ' already exists. Choose another name.' }]; }
    catch (error) { if (error.status !== 404) throw error; }
    let head;
    try { head = await apiRequest(repo + '/branches/' + encodeURIComponent(source), access); }
    catch (error) { if (error.status === 404) return [404, { error: 'The source branch ' + source + ' was not found on GitHub.' }]; throw error; }
    // The Odoo version of the new branch (branch-releases.mjs) is saved before the branch exists, so its first build
    // already uses it; 'inherit' follows Production. A failure below puts the record back.
    const recordPath = projectMaps + '/' + pilot.record.metadata.name;
    const setRelease = async value => {
      const latest = await catalogRequest(recordPath);
      if (latest.status !== 200) throw new Error('Could not read the project settings.');
      const next = withBranchRelease(config.provisioning, latest.data.data, branch, value === 'inherit' ? null : value);
      if (next === (latest.data.data.branchReleases || '{}') ) return false;
      const saved = await catalogRequest(recordPath, { metadata: { resourceVersion: latest.data.metadata.resourceVersion }, data: { branchReleases: next } }, 'PATCH');
      if (saved.status !== 200) throw Object.assign(new Error('Project settings changed. Retry.'), { conflict: true });
      return true;
    };
    if (release !== 'inherit' && !developmentEligible(data)) return [409, { error: 'This project keeps one Odoo version.' }];
    let releaseSaved = false;
    if (release !== 'inherit' || branchReleases(data)[branch]) {
      try { releaseSaved = await setRelease(release); }
      catch (error) {
        if (error instanceof BranchReleaseError) return [422, { error: error.message }];
        if (error.conflict) return [409, { error: error.message }];
        throw error;
      }
    }
    const undoRelease = async () => { if (releaseSaved) await setRelease('inherit').catch(() => {}); };
    try { await apiRequest(repo + '/git/refs', access, 'POST', { ref: 'refs/heads/' + branch, sha: head.commit.sha }); }
    catch (error) {
      await undoRelease();
      if (error.status === 403) return [403, { error: 'GitHub requires Contents write access to create the branch. Create it on GitHub and push, or enable that permission for the app.' }];
      if (error.status === 422) return [409, { error: 'A branch named ' + branch + ' already exists. Choose another name.' }];
      throw error;
    }
    let status, body;
    await deployPush({ repository: { id: data.repositoryId, full_name: data.fullName }, ref: 'refs/heads/' + branch, after: head.commit.sha, created: true,
      head_commit: { message: 'Development branch from ' + source } }, (code, result) => { status = code; body = result; });
    return [200, 201, 202].includes(status) ? [201, { branch }] : [status, body];
  }

  async function forkStaging(pilot, source, branch, { rehearsal } = {}) {
    const { data, metadata } = pilot.record;
    if (data.saasRestore && data.saasPhase!=='ready') return [409,{error:'Finish activating the restored instance before creating Staging.'}];
    // An upgrade rehearsal (project-upgrade.mjs) forks from a Development branch and copies no Production data.
    if (!data.provisioned || data.deleting || subscriptionPaused(data) || (rehearsal ? !/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(source || '') || source === data.branch : source !== data.branch) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,47}$/.test(branch || '') || branch === source) {
      return [400, { error: 'Choose Production as the source and enter a different branch name with up to 48 letters, numbers, or hyphens.' }];
    }
    const stages = stagingEnvironments(data);
    let stage = stages.find(item => item.branch === branch);
    if (stage?.deleting) return [409, {error:'This Staging environment is being deleted. Finish cleanup before reusing its name.'}];
    const stagingLimit = projectLimits(data).staging;
    if (!stage && stages.length >= stagingLimit) return [409, {error: stagingLimit
      ? 'This project has reached its limit of ' + stagingLimit + ' Staging environment' + (stagingLimit === 1 ? '' : 's') + '. Delete an unused environment before creating another.'
      : 'This project has no Staging environments in its subscription.'}];
    if (stage?.legacy) return [409, { error: 'This branch is already configured for Staging.' }];
    if (!stage && stages.some(item => item.branch.toLowerCase() === branch.toLowerCase()))
      return [409, { error: 'A Staging branch differs from ' + branch + ' only in upper or lower case. Choose another name.' }];
    const access = await installationToken(data.fullName);
    const repo = '/repos/' + data.fullName;
    const path = projectMaps + '/' + metadata.name;
    if (!stage) {
      // An existing GitHub branch (Development or any other) is never turned into Staging, and nothing is
      // reserved for it. A reserved, unfinished Staging environment (stage set) resumes below as before.
      try {
        await apiRequest(repo + '/git/ref/heads/' + encodeURIComponent(branch), access);
        return [409, { error: 'A branch named ' + branch + ' already exists. Choose another name.' }];
      } catch (error) { if (error.status !== 404) throw error; }
      const head = await apiRequest(repo + '/branches/' + encodeURIComponent(source), access);
      const deployment = await kubernetes(workload(pilot));
      if (!rehearsal && (deployment.data?.metadata.annotations?.[buildLock] || deployment.data?.spec.template.metadata.annotations?.['hmlab.io/git-revision'] !== head.commit.sha ||
          !deployment.data?.status?.availableReplicas)) {
        return [409, { error: 'Wait for the current Production commit to finish deploying before copying its database.' }];
      }
      let capacityPlan;
      try { capacityPlan = await admitStaging({project:pilot.project,stages,limit:stagingLimit,projects:await dynamicProjects()}); }
      catch(error) { return [409,{error:error.message}]; }
      const suffix = createHash('sha256').update(branch).digest('hex').slice(0, 12);
      const name = pilot.project + '-stg-' + suffix;
      // A client on a shared SaaS server gets its Staging copy on a shared Staging server (an upgrade rehearsal, on a
      // newer Odoo with an empty database, keeps its own cluster). The disk check stays: the copy still has a
      // rollback volume.
      let stagingServer;
      if (saasPlacement && !rehearsal && saasSharedServer(pilot.record.data.sharedDatabase) && !saasStagingServer(pilot.record.data.sharedDatabase)) {
        try { stagingServer = await saasPlacement('staging'); }
        catch (error) { return [503, { error: String(error?.message || error) }]; }
      }
      if (!await storageAvailable(name, stagingStorage(config.provisioning))) return [409, noStorage];
      stage = { name, branch, proxyMode:config.provisioning.proxy?.mode||'nginx', capacityPlan, createdAt: new Date().toISOString(), host: name + '.' + config.provisioning.baseDomain, source, revision: head.commit.sha,
        ...(rehearsal && { rehearsal: true, release: rehearsal.release }), ...(stagingServer && { sharedDatabase: stagingServer }) };
      const saved = await catalogRequest(path, {
        metadata: { resourceVersion: metadata.resourceVersion },
        data: { stagingEnvironments: JSON.stringify([...stages.filter(item => !item.legacy), stage]) }
      }, 'PATCH');
      if (saved.status === 409) return [409, { error: 'The project changed. Retry the fork.' }];
      if (saved.status !== 200) throw new Error('Could not reserve the staging environment.');
      pilot = dynamicPilot(saved.data);
    }
    if (stage.source !== source) return [409, { error: 'This staging branch is reserved for a different source.' }];
    if (!await storageAvailable(stage.name, stagingStorage(config.provisioning))) return [409, noStorage];
    // Persist the initial staging intent before GitHub can emit its branch-created push.
    // A retry/restart reuses the immutable environment/branch/SHA build identifier.
    if (!stage.configured && config.provisioning.buildsEnabled) {
      await builds.enqueue(stagingPilot(pilot, stage), {
        repository: {id: data.repositoryId, full_name: data.fullName},
        ref: 'refs/heads/' + branch, after: stage.revision,
        head_commit: {message: 'Staging fork from ' + source}
      });
    }
    const refPath = repo + '/git/ref/heads/' + encodeURIComponent(branch);
    let ref;
    try { ref = await apiRequest(refPath, access); }
    catch (error) { if (error.status !== 404) throw error; }
    if (!ref) {
      try { ref = await apiRequest(repo + '/git/refs', access, 'POST', { ref: 'refs/heads/' + branch, sha: stage.revision }); }
      catch (error) {
        if (error.status === 403) return [403, { error: 'GitHub requires Contents write access to create the branch. Create it from Production on GitHub and retry here, or enable that permission for the app.' }];
        if (error.status !== 422) throw error;
        ref = await apiRequest(refPath, access);
      }
    }
    if (!stage.configured && ref.object.sha !== stage.revision) {
      // A real push may advance a branch while provisioning is interrupted. Accept
      // descendants of the reserved Production snapshot, never unrelated history.
      const comparison = await apiRequest(repo + '/compare/' + stage.revision + '...' + ref.object.sha, access);
      if (comparison.status !== 'ahead' || comparison.merge_base_commit?.sha !== stage.revision) {
        return [409, { error: 'The GitHub branch does not descend from the reserved Production commit.' }];
      }
    }
    const target = stagingPilot(pilot, stage);
    await provisionProject(kubernetes, config, target, credentials.projectKey, pilot.project, stage.capacityPlan);
    await ensureProjectDns(config.provisioning.cloudflareDns, credentials.cloudflareDnsToken, target.host);
    const current = await catalogRequest(path);
    if (current.status !== 200) throw new Error('Could not confirm the staging reservation.');
    const updated = stagingEnvironments(current.data.data).filter(item => !item.legacy)
      .map(item => item.branch === branch ? { ...item, configured: true } : item);
    const saved = await catalogRequest(path, {
      metadata: { resourceVersion: current.data.metadata.resourceVersion },
      data: { stagingEnvironments: JSON.stringify(updated) }
    }, 'PATCH');
    if (saved.status === 409) return [409, { error: 'The project changed. Retry the fork.' }];
    if (saved.status !== 200) throw new Error('Could not register the staging environment.');
    // Provisioning can take time: enqueue the current head, not the earlier ref.
    const latestHead = await apiRequest(repo + '/branches/' + encodeURIComponent(branch), access);
    let status;
    let body;
    await deployPush({
      repository: { id: data.repositoryId, full_name: data.fullName }, ref: 'refs/heads/' + branch,
      after: latestHead.commit.sha, head_commit: { message: latestHead.commit.commit?.message || 'Staging fork from ' + source }
    }, (code, result) => { status = code; body = result; });
    return [200, 202].includes(status) ? [201, { branch }] : [status, body];
  }

  async function dynamicProjects() {
    if (!projectMaps) return [];
    const result = await catalogRequest(projectMaps + projectSelector);
    if (result.status !== 200) throw new Error('Could not list projects.');
    return result.data.items.map(dynamicPilot);
  }

  // The owner's repositories on every account it works in (github.packageAccounts), for Create Project.
  async function repositories() {
    const linked = new Set((await dynamicProjects()).filter(pilot => pilot.record.data.provisioned)
      .map(pilot => pilot.record.data.repositoryId));
    const results = [], accounts = [];
    for (const login of packageAccounts) {
      let access;
      try { access = await installationToken(login === config.owner.toLowerCase() ? undefined : login + '/-'); }
      catch (error) { if (error.status === 422) continue; throw error; }
      accounts.push(login);
    for (let page = 1; ; page++) {
      const { repositories, total_count: count } =
        await apiRequest('/installation/repositories?per_page=100&page=' + page, access);
      results.push(...repositories.map(repo => {
        const id = String(repo.id);
        const name = repo.name.toLowerCase();
        const pilot = pilots.find(candidate => candidate.project === name &&
          repo.owner.login.toLowerCase() === config.owner.toLowerCase());
        const reason = linked.has(id) || pilot ? 'Already assigned to a project' :
          eligible(repo) ? '' : 'Ineligible for deployment';
        return {
          id, name: repo.full_name, branch: repo.default_branch, reason,
          host: name + '.' + config.provisioning.baseDomain
        };
      }));
      if (page * 100 >= count || !repositories.length) break;
    }
    }
    const spelled = login => results.find(repo => repo.name.split('/')[0].toLowerCase() === login)?.name.split('/')[0] ||
      (login === config.owner.toLowerCase() ? config.owner : login);
    return { repositories: results.sort((left, right) => left.name.localeCompare(right.name)), accounts: accounts.map(spelled) };
  }

  const repositoryMarker = (name, code) => 'HMLAB project ' +
    createHmac('sha256', credentials.projectKey).update(name + ':' + code).digest('hex');
  // What customers see on a repository the portal creates; the short ref still proves it is ours on a
  // retry. Repositories created before this description carry the full marker, which is still accepted.
  const repositoryDescription = (name, code) => 'Odoo project hosted by OdooTec · ref ' + repositoryMarker(name, code).slice(-12);
  const portalCreated = (repo, name, code) => repo?.description === repositoryDescription(name, code) || repo?.description === repositoryMarker(name, code);

  async function seedStarterAddon(repo, access, release) {
    const path = '/repos/' + repo.full_name;
    const branch = repo.default_branch;
    const head = await apiRequest(path + '/branches/' + encodeURIComponent(branch), access);
    try {
      await apiRequest(path + '/contents/addons/hmlab_build_probe?ref=' + head.commit.sha, access);
      return;
    } catch (error) { if (error.status !== 404) throw error; }
    const files = {
      '__init__.py': '\n',
      '__manifest__.py': `{'name': 'OdooTec Starter Addon', 'version': '${release.version}.1.0.0', 'depends': ['base'], 'data': ['probe.xml'], 'license': 'LGPL-3'}\n`,
      'probe.xml': '<odoo/>\n'
    };
    const tree = await apiRequest(path + '/git/trees', access, 'POST', {
      base_tree: head.commit.commit.tree.sha,
      tree: Object.entries(files).map(([name, content]) => ({
        path: 'addons/hmlab_build_probe/' + name, mode: '100644', type: 'blob', content
      }))
    });
    const commit = await apiRequest(path + '/git/commits', access, 'POST', {
      message: 'Add the OdooTec starter addon', tree: tree.sha, parents: [head.commit.sha]
    });
    await apiRequest(path + '/git/refs/heads/' + encodeURIComponent(branch), access, 'PATCH', {
      sha: commit.sha, force: false
    });
  }

  // creator: {id, login} when a project creator (not the owner) creates the project.
  const deletedName = async name => Boolean(backups?.nameHasBackups && await backups.nameHasBackups(name));
  const deletedNameError = { error: 'This name belonged to a deleted project and is kept while its backups exist. Choose another name, or ask the platform owner to release it.' };
  async function createRepository(name, code, releaseId, creator = null, account = config.owner) {
    if (typeof account !== 'string' || !ownerAccount(account)) return { error: 'Choose one of the platform GitHub accounts.' };
    if (!slug.test(name) || name.startsWith('saas-') || stagingResourceName.test(name) || reservedNames.has(name)) {
      return { error: 'Use a repository name of up to 30 lowercase letters, numbers, and hyphens. Start and end with a letter or number.' };
    }
    const release = selectedRelease(config.provisioning, releaseId);
    if (!releaseAllowed(release, { account, creator: Boolean(creator) })) return { error: 'This Odoo version is not available for this account.' };
    const state = await catalogRequest(projectMaps + '/project-' + name);
    if (state.data && (state.data.data.odooRelease || '20-community') !== release.id) {
      return { error: 'Retry with the Odoo version originally selected for this project.' };
    }
    if ((await dynamicProjects()).some(pilot => pilot.project !== name && pilot.host?.split('.')[0] === name)) {
      return { error: 'This project name is already reserved.' };
    }
    if (![200, 404].includes(state.status)) throw new Error('Could not check the project reservation.');
    if (state.data?.data.deleting) return { error: 'This project is being deleted.' };
    if (!state.data && await deletedName(name)) return deletedNameError;
    if (creator && state.data && state.data.data.createdById !== String(creator.id)) return { error: 'This project name is already reserved.' };
    if (state.data?.data.provisioned && state.data.data.subscriptionCode !== code) {
      return { error: 'This project is already active.' };
    }
    if(!state.data && config.provisioning.projectCapacity?.enabled) await admitStaging({project:name,production:true,projects:await dynamicProjects()});
    if (!await storageAvailable(name)) return noStorage;
    const own = account.toLowerCase() === config.owner.toLowerCase();
    let fullName = (own ? config.owner : account) + '/' + name;
    const path = '/repos/' + fullName;
    const access = await installationToken(own ? undefined : fullName);
    const marker = repositoryDescription(name, code);
    let repo;
    try { repo = await apiRequest(path, access); }
    catch (error) { if (error.status !== 404) throw error; }
    if (repo && (!eligible(repo) || !portalCreated(repo, name, code))) {
      return { error: 'That repository already exists. Choose another name or use the existing repository tab.' };
    }
    if (!repo && state.data) return { error: 'This project name is already reserved.' };
    if (!repo) {
      if (!await projectSubscriptions.claim(code, name, 'new')) {
        return { error: 'This subscription code is invalid, already used, or reserved for another project.' };
      }
      const organization = own ? !config.personal : (await accountInstallation(account))?.account?.type === 'Organization';
      const endpoint = organization ? '/orgs/' + encodeURIComponent(own ? config.owner : account) + '/repos' : '/user/repos';
      try {
        repo = await apiRequest(endpoint, access, 'POST', { name, private: true, auto_init: true, description: marker });
      } catch (error) {
        try { repo = await apiRequest(path, await installationToken(own ? undefined : fullName)); }
        catch { throw error; }
      }
    }
    if (!eligible(repo) || !portalCreated(repo, name, code)) return { error: 'A different repository already uses that name.' };
    if (repo.full_name?.toLowerCase() !== fullName.toLowerCase()) return { error: 'A different repository already uses that name.' };
    fullName = repo.full_name;
    const repositoryAccess = await installationToken(own ? undefined : fullName);
    try { await apiRequest(path, repositoryAccess); }
    catch (error) {
      if (error.status !== 404) throw error;
      return { error: 'The repository was created. Grant the HMLAB GitHub App access to it, then retry with the same name and code.' };
    }
    if (!config.provisioning.buildsEnabled && !state.data?.data.provisioned) {
      await seedStarterAddon(repo, repositoryAccess, release);
    }
    const pilot = state.data?.data.provisioned ? dynamicPilot(state.data) :
      await createDynamicProject(String(repo.id), fullName, code, release.id, creator);
    if (!pilot || pilot.error) return pilot;
    if (creator) await inviteCreator(fullName, creator, repositoryAccess);
    return deployInitialBranch(repo, pilot.record.data.branch, repositoryAccess);
  }

  // The creator's own repositories they administer, and the accounts a new one can go to.
  async function customerRepositories(session) {
    const empty = { repositories: [], accounts: [], baseDomain: config.provisioning.baseDomain, installationUrl: null };
    const token = await userToken(session.id);
    if (!token) return { ...empty, connect: true };
    try {
      const user = await apiRequest('/user', token);
      if (user.id !== session.id) return { ...empty, connect: true };
      const taken = new Map((await dynamicProjects()).map(p => [p.project, p.record.data]));
      const repositories = [];
      for (let page = 1; page <= 3; page++) {
        const batch = await apiRequest('/user/repos?affiliation=owner,organization_member&sort=updated&per_page=100&page=' + page, token);
        for (const repo of batch) {
          // A project already linked to this repository keeps its name; otherwise derive a free one.
          const linked = [...taken].find(([, data]) => data.repositoryId === String(repo.id));
          const unusable = name => stagingResourceName.test(name) || reservedNames.has(name) || name.startsWith('saas-');
          const name = linked ? linked[0] : uniqueProjectName(repo.name, candidate => unusable(candidate) || taken.has(candidate));
          const reason = customerRepositoryProblem(repo, slug) || (linked ? 'Already a project' : '');
          repositories.push({ id: String(repo.id), name: repo.full_name, host: name + '.' + config.provisioning.baseDomain, branch: 'PRD', projectName: name, reason });
        }
        if (batch.length < 100) break;
      }
      const orgs = await apiRequest('/user/orgs?per_page=100', token);
      return { ...empty, repositories, accounts: [user.login, ...orgs.map(org => org.login)] };
    } catch (error) {
      if (error.status === 401) return { ...empty, connect: true };
      throw error;
    }
  }

  // A new private repository on the creator's own account or one of their organizations.
  async function createCustomerRepository(name, account, code, releaseId, creator, token) {
    if (!slug.test(name || '') || name.startsWith('saas-') || stagingResourceName.test(name) || reservedNames.has(name)) {
      return { error: 'Use a repository name of up to 30 lowercase letters, numbers, and hyphens. Start and end with a letter or number.' };
    }
    if (typeof account !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(account) || ownerAccount(account))
      return { error: 'Choose your GitHub account or one of your organizations.' };
    const release = selectedRelease(config.provisioning, releaseId);
    if (!releaseAllowed(release, { account, creator: true })) return { error: 'This Odoo version is not available for this account.' };
    const state = await catalogRequest(projectMaps + '/project-' + name);
    if (![200, 404].includes(state.status)) throw new Error('Could not check the project reservation.');
    if (state.data && (state.data.data.odooRelease || '20-community') !== release.id) return { error: 'Retry with the Odoo version originally selected for this project.' };
    if ((await dynamicProjects()).some(pilot => pilot.project !== name && pilot.host?.split('.')[0] === name)) return { error: 'This project name is already reserved.' };
    if (state.data?.data.deleting) return { error: 'This project is being deleted.' };
    if (!state.data && await deletedName(name)) return deletedNameError;
    if (state.data && state.data.data.createdById !== String(creator.id)) return { error: 'This project name is already reserved.' };
    if (state.data?.data.provisioned && state.data.data.subscriptionCode !== code) return { error: 'This project is already active.' };
    if (!state.data && config.provisioning.projectCapacity?.enabled) await admitStaging({project:name,production:true,projects:await dynamicProjects()});
    if (!await storageAvailable(name)) return noStorage;
    const user = await apiRequest('/user', token);
    if (String(user.id) !== String(creator.id)) return { error: 'Reconnect GitHub from Projects.' };
    const own = account.toLowerCase() === user.login.toLowerCase();
    let membership = null;
    if (!own) {
      try { membership = await apiRequest('/user/memberships/orgs/' + encodeURIComponent(account), token); }
      catch (error) { if (error.status !== 404 && error.status !== 403) throw error; }
      if (membership?.state !== 'active') return { error: 'You are not an active member of that GitHub organization.' };
    }
    const fullName = (own ? user.login : membership.organization?.login || account) + '/' + name;
    const marker = repositoryDescription(name, code);
    let repo;
    try { repo = await apiRequest('/repos/' + fullName, token); }
    catch (error) { if (error.status !== 404) throw error; }
    if (repo && !portalCreated(repo, name, code)) return { error: 'That repository already exists on GitHub. Choose it under Existing repository.' };
    if (!repo) {
      if (!state.data && !await projectSubscriptions.claim(code, name, 'new'))
        return { error: 'This subscription code is invalid, already used, or reserved for another project.' };
      repo = await apiRequest(own ? '/user/repos' : '/orgs/' + encodeURIComponent(account) + '/repos', token, 'POST',
        { name, private: true, auto_init: true, description: marker });
    }
    if (!config.provisioning.buildsEnabled && !state.data?.data.provisioned) await seedStarterAddon(repo, token, release);
    const pilot = state.data?.data.provisioned ? dynamicPilot(state.data) :
      await createDynamicProject(String(repo.id), repo.full_name, code, release.id, creator, { token });
    if (!pilot || pilot.error) return pilot;
    return deployInitialBranch(repo, pilot.record.data.branch, token);
  }

  // Best effort: share the new private repository with its creator so they can push. It needs the
  // GitHub App's Administration permission; without it the owner adds them on GitHub.
  async function inviteCreator(fullName, creator, access) {
    try { await apiRequest('/repos/' + fullName + '/collaborators/' + encodeURIComponent(creator.login), access, 'PUT', { permission: 'push' }); }
    catch (error) { console.error('Project creator repository invitation:', fullName, error.status || error.message); }
  }

  async function deployInitialBranch(repo, branch, access, project = repo.name.toLowerCase()) {
    const path = '/repos/' + repo.full_name;
    const head = await apiRequest(path + '/branches/' + encodeURIComponent(branch), access);
    try { if (!config.provisioning.buildsEnabled) await apiRequest(path + '/contents/addons/hmlab_build_probe?ref=' + head.commit.sha, access); }
    catch (error) {
      if (error.status === 404) return { project };
      throw error;
    }
    let failure;
    await deployPush({
      repository: { id: repo.id, full_name: repo.full_name }, ref: 'refs/heads/' + branch,
      after: head.commit.sha, head_commit: { message: head.commit.commit.message }
    }, (status, body) => { if (![200, 202].includes(status)) failure = body; });
    return failure || { project };
  }

  async function ensureBranch(repoPath, branch, sha, access) {
    const refPath = repoPath + '/git/ref/heads/' + branch;
    try { return await apiRequest(refPath, access); }
    catch (error) { if (error.status !== 404) throw error; }
    try {
      return await apiRequest(repoPath + '/git/refs', access, 'POST', { ref: 'refs/heads/' + branch, sha });
    } catch (error) {
      if (error.status !== 422) throw error;
      return apiRequest(refPath, access);
    }
  }

  // `customer` ({ token }): a repository on the creator's own GitHub account (customer-github.mjs).
  async function createDynamicProject(id, fullName, code, releaseId, creator = null, customer = null) {
    if (!/^[0-9]{1,20}$/.test(id || '') || typeof fullName !== 'string' ||
        !(customer ? /^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]{1,100}$/ : /^[a-zA-Z0-9-]+\/[a-zA-Z0-9-]{1,30}$/).test(fullName) || customer && !creator) return null;
    const release = selectedRelease(config.provisioning, releaseId);
    if (!releaseAllowed(release, { account: fullName.split('/')[0], creator: Boolean(creator || customer) })) return { error: 'This Odoo version is not available for this account.' };
    const access = customer ? customer.token : await installationToken(ownerAccount(fullName.split('/')[0]) ? fullName : undefined);
    const repoPath = '/repos/' + fullName;
    const repo = await apiRequest(repoPath, access);
    if (String(repo.id) !== id) return null;
    if (customer) {
      const problem = customerRepositoryProblem(repo, slug) || (ownerAccount(repo.owner?.login) ? 'This repository name is reserved.' : '');
      if (problem) return { error: problem };
    } else if (!eligible(repo)) return null;
    // A customer repository keeps its GitHub name; the project name is derived from it or chosen.
    const name = customer ? (customer.projectName || projectNameFromRepository(repo.name)) : repo.name.toLowerCase();
    if (customer && (!slug.test(name) || stagingResourceName.test(name) || reservedNames.has(name)))
      return { error: 'Use a project name of up to 30 lowercase letters, numbers or hyphens.' };
    if (name.startsWith('saas-')) return {error:'This repository name is reserved for managed SaaS projects.'};
    if ((await dynamicProjects()).some(pilot => pilot.project !== name && pilot.host?.split('.')[0] === name)) {
      return { error: 'This project name is already reserved.' };
    }
    const stateName = 'project-' + name;
    const path = projectMaps + '/' + stateName;
    const existing = await catalogRequest(path);
    if (![200, 404].includes(existing.status)) throw new Error('Could not check the project reservation.');
    if (existing.data && (existing.data.data.repositoryId !== id ||
        existing.data.metadata.labels?.['hmlab.io/project-record'] !== 'true')) {
      return { error: 'This project name is already reserved.' };
    }
    if (existing.data && (existing.data.data.odooRelease || '20-community') !== release.id) {
      return { error: 'Retry with the Odoo version originally selected for this project.' };
    }
    if (existing.data?.data.deleting) return { error: 'This project is being deleted.' };
    if (!existing.data && await deletedName(name)) return deletedNameError;
    if (existing.data?.data.provisioned) {
      if (existing.data.data.subscriptionCode !== code) return { error: 'This project is already active.' };
      return deployInitialBranch(repo, existing.data.data.branch, access, name);
    }
    const capacityPlan=existing.data?.data.capacityPlan ? JSON.parse(existing.data.data.capacityPlan) : await admitStaging({project:name,production:true,projects:await dynamicProjects()});
    if (!await storageAvailable(name)) return noStorage;
    const created = portalCreated(repo, name, code);
    let source, empty = false;
    if (!existing.data && customer) {
      ({ ref: source, empty = false } = await customerSource({ apiRequest, token: access, fullName: repo.full_name, defaultBranch: repo.default_branch }));
    } else if (!existing.data) {
      try { source = await apiRequest(repoPath + '/git/ref/heads/main', access); }
      catch (error) {
        if (error.status !== 404) throw error;
        if (!created) return { error: 'Create a main branch on GitHub before linking this repository.' };
        source = await apiRequest(repoPath + '/git/ref/heads/' + encodeURIComponent(repo.default_branch), access);
      }
    }
    if (!await projectSubscriptions.claim(code, name, id, created)) {
      return { error: 'This subscription code is invalid, already used, or reserved for another project.' };
    }
    // An empty customer repository gets its first commit only after the code is claimed.
    if (!existing.data && empty) source = await initializeRepository({ apiRequest, token: access, fullName: repo.full_name, project: name });
    if (!existing.data) {
      const main = await ensureBranch(repoPath, 'main', source.object.sha, access);
      await ensureBranch(repoPath, 'PRD', main.object.sha, access);
    }
    // Pushes reach the portal through a webhook on the customer's repository (its own secret).
    if (customer) await ensureRepositoryHook({ apiRequest, token: access, fullName: repo.full_name,
      url: config.origin + '/github/repo-webhook', secret: repositoryHookSecret(credentials.projectKey, repo.id) });
    const result = await catalogRequest(projectMaps, {
      apiVersion: 'v1', kind: 'ConfigMap',
      metadata: { name: stateName, labels: { 'hmlab.io/project-record': 'true' } },
      data: { name, proxyMode:config.provisioning.proxy?.mode||'nginx', ...(capacityPlan && {capacityPlan:JSON.stringify(capacityPlan)}), host: name + '.' + config.provisioning.baseDomain,
        repository: repo.html_url, repositoryId: id, fullName: repo.full_name, branch: 'PRD',
        odooRelease: release.id, odooVersion: release.version, odooEdition: release.edition,
        // The creator is the project's first Admin; the owner keeps full access as always.
        ...(creator?.trial && { trial: 'true' }),
        ...(customer && { githubAccount: 'user', githubUserId: String(creator.id) }),
        ...(creator && { createdBy: creator.login, createdById: String(creator.id), createdAt: new Date().toISOString(),
          collaborators: JSON.stringify([{ id: creator.id, login: creator.login, name: '', avatar: null, url: 'https://github.com/' + creator.login,
            role: 'admin', updatedAt: new Date().toISOString(), updatedBy: 'project creator' }]) }) }
    });
    const record = result.status === 409 ? (await catalogRequest(path)).data : result.data;
    if (![201, 409].includes(result.status) || record?.data?.repositoryId !== id ||
        record.metadata.labels?.['hmlab.io/project-record'] !== 'true') {
      throw new Error('This project name is already reserved or could not be created.');
    }
    const pilot = dynamicPilot(record);
    await provisionProject(kubernetes, config, pilot, credentials.projectKey, undefined, capacityPlan);
    await ensureProjectDns(config.provisioning.cloudflareDns, credentials.cloudflareDnsToken, pilot.host);
    if (record.data.provisioned) return pilot;
    const terms = await projectSubscriptions.terms(code);
    const update = await catalogRequest(path, {
      metadata: { resourceVersion: record.metadata.resourceVersion },
      data: { provisioned: 'true', subscriptionCode: code, expiresAt: terms.trialDays
        ? new Date(Date.now() + terms.trialDays * 86400000).toISOString() : extendMonth(undefined, Date.now(), terms.months),
        stagingLimit: String(terms.staging), developmentLimit: String(terms.development) }
    }, 'PATCH');
    if (update.status === 409 && (await catalogRequest(path)).data?.data.provisioned) return pilot;
    if (update.status !== 200) throw new Error('Could not save the project status. Retry from Create Project.');
    if (!created) {
      const deployment = await deployInitialBranch(repo, record.data.branch, access, name);
      if (deployment.error) return deployment;
    }
    return pilot;
  }

  async function managedRecord(id) {
    const result = await catalogRequest(projectMaps + '/project-' + managedProjectSlug(id));
    if (result.status === 404) return null;
    if (result.status !== 200) throw Error('Could not read managed project.');
    return result.data;
  }

  async function readSaasRepository(repository, access) {
    const repo = await apiRequest('/repos/' + repository, access);
    // Demo templates are only read, so any active repository of an allowed account will do.
    if (demoMode) {
      if (repo.archived || repo.disabled || !demoAccounts.includes(repo.owner?.login?.toLowerCase()) ||
          repo.full_name?.toLowerCase() !== repository.toLowerCase())
        throw Object.assign(Error('Choose an active repository of an allowed GitHub account.'), { status: 422 });
      return repo;
    }
    if (!repo.private || repo.archived || repo.disabled || !packageAccounts.includes(repo.owner?.login?.toLowerCase()) ||
        repo.full_name?.toLowerCase() !== repository.toLowerCase() || repo.name.startsWith('saas-'))
      throw Object.assign(Error('Choose an active private repository of an allowed GitHub account.'), { status: 422 });
    return repo;
  }

  async function listSaasRepositoryCommits({ repository, ref, page }) {
    try {
      const access = await installationToken(repository);
      const repo = await readSaasRepository(repository, access);
      const query = new URLSearchParams({sha:ref, page:String(page), per_page:'25'});
      const commits = await apiRequest('/repos/' + repo.full_name + '/commits?' + query, access);
      return {
        commits: commits.filter(item => /^[a-f0-9]{40}$/.test(item.sha)).map(item => ({
          sha:item.sha, message:String(item.commit?.message || '').slice(0,4000),
          date:item.commit?.committer?.date || null
        })),
        hasMore: commits.length === 25
      };
    } catch (error) {
      if ([404,409,422].includes(error.status))
        throw Object.assign(Error('Check the repository, branch or commit and the GitHub App access.'), { status: 422 });
      throw Object.assign(Error('Could not load commits from GitHub.'), { status: 503 });
    }
  }

  async function resolveSaasRepository({ repository, ref, odooRelease, commitSha }) {
    const runtime = releaseCatalog(config.provisioning).find(item => item.id === odooRelease);
    if (!runtime || restrictedRelease(runtime) || !/@sha256:[a-f0-9]{64}$/.test(runtime.image))
      throw Object.assign(Error('Choose an Odoo runtime with a pinned image.'), { status: 422 });
    try {
      const access = await installationToken(repository);
      const repo = await readSaasRepository(repository, access);
      const path = '/repos/' + repo.full_name;
      const commit = await apiRequest(path + '/commits/' + encodeURIComponent(commitSha || ref), access);
      if (commitSha && commit.sha !== commitSha) throw Object.assign(Error('GitHub did not return the selected commit.'), { status: 422 });
      if (!/^[a-f0-9]{40}$/.test(commit.sha)) throw Error('GitHub did not return a commit.');
      const manifests = await Promise.all(['initial_database', 'addons/initial_database'].map(async directory => {
        try {
          return await apiRequest(path + '/contents/' + directory + '/__manifest__.py?ref=' + commit.sha, access);
        } catch (error) {
          if (error.status === 404) return null;
          throw error;
        }
      }));
      const manifestCount = manifests.filter(manifest => manifest?.type === 'file').length;
      if (manifestCount !== 1)
        throw Object.assign(Error('The selected revision must include initial_database/__manifest__.py in exactly one location: the repository root or under addons/.'), { status: 422 });
      return { repository: repo.full_name, repositoryId: String(repo.id), ref, revision: commit.sha, odooRelease, image: runtime.image };
    } catch (error) {
      if (error.status === 404) throw Object.assign(Error('Check the GitHub App access and the selected repository revision.'), { status: 422 });
      if (error.status === 422) throw error;
      throw Object.assign(Error('Could not verify the package source with GitHub.'), { status: 503 });
    }
  }

  // Repositories the App can read on every allowed account: demo templates (github.demos.accounts) on the
  // demo engine, SaaS Kit sources (github.packageAccounts) on the portal, for the repository pickers.
  async function demoRepositories() {
    if (!demoMode) return { repositories: [] };
    return accountRepositories(demoAccounts, () => true);
  }
  async function packageRepositories() {
    if (demoMode || !configured) return { accounts: [], repositories: [] };
    return accountRepositories(packageAccounts, repo => repo.private && !repo.name.startsWith('saas-'));
  }
  async function accountRepositories(accounts, keep) {
    const jwt = appJwt();
    const installations = [];
    for (let page = 1; page <= 5; page++) {
      const batch = await apiRequest('/app/installations?per_page=100&page=' + page, jwt);
      installations.push(...batch);
      if (batch.length < 100) break;
    }
    const repositories = [];
    for (const installation of installations.filter(item => accounts.includes(item.account?.login?.toLowerCase()) && !item.suspended_at)) {
      const access = (await apiRequest('/app/installations/' + installation.id + '/access_tokens', jwt, 'POST')).token;
      for (let page = 1; page <= 10; page++) {
        const batch = await apiRequest('/installation/repositories?per_page=100&page=' + page, access);
        for (const repo of batch.repositories || []) {
          if (repo.archived || repo.disabled || !keep(repo)) continue;
          repositories.push({ account: installation.account.login, accountType: installation.account.type, repository: repo.full_name,
            private: Boolean(repo.private), defaultBranch: repo.default_branch });
        }
        if ((batch.repositories || []).length < 100) break;
      }
    }
    repositories.sort((a, b) => a.repository.localeCompare(b.repository));
    return { accounts, repositories };
  }

  async function demoBranches(repository) {
    try {
      const access = await installationToken(repository);
      const repo = await readSaasRepository(repository, access);
      const branches = [];
      for (let page = 1; page <= 5; page++) {
        const batch = await apiRequest('/repos/' + repo.full_name + '/branches?per_page=100&page=' + page, access);
        branches.push(...batch.map(item => item.name).filter(name => typeof name === 'string'));
        if (batch.length < 100) break;
      }
      return { repository: repo.full_name, defaultBranch: repo.default_branch,
        branches: [repo.default_branch, ...branches.filter(name => name !== repo.default_branch).sort()] };
    } catch (error) {
      if ([404,422].includes(error.status)) throw Object.assign(Error('Check the repository and the GitHub App access.'), { status: 422 });
      throw Object.assign(Error('Could not load branches from GitHub.'), { status: 503 });
    }
  }

  async function saasAddressAvailable(label) {
    if (!validSaasSubdomain(label) || reservedNames.has(label) || stagingResourceName.test(label) ||
        ['admin','api','app','mail','portal','registry','sftp','store','support','www'].includes(label)) return false;
    const host = label + '.' + config.provisioning.baseDomain;
    const projects = await dynamicProjects();
    if (projects.some(p => p.project === label || p.host === host ||
        stagingEnvironments(p.record.data).some(stage => stage.host === host))) return false;
    const routes = await kubernetes('/apis/gateway.networking.k8s.io/v1/namespaces/' + config.provisioning.namespace + '/httproutes');
    if (routes.status !== 200) throw Error('Could not verify hostname availability.');
    return !routes.data.items.some(route => route.spec.hostnames?.includes(host)) &&
      await projectDnsAvailable(config.provisioning.cloudflareDns, credentials.cloudflareDnsToken, host);
  }

  async function managedSizingDefaults(input) {
    const path = projectMaps + '/subscription-activation-codes';
    const current = await catalogRequest(path);
    if (current.status !== 200) throw Error('Could not read SaaS defaults.');
    const version = current.data.metadata.resourceVersion;
    if (!input) return {status:200,body:{values:validSaasSizing({...saasSizingDefaults,...current.data.data.saasSizingDefaults}) ?? saasSizingDefaults,version}};
    const values = validSaasSizing(input.values);
    if (!values) return {status:422,body:{error:'Enter valid storage, compute and retention values.'}};
    const saved = await catalogRequest(path,{metadata:{resourceVersion:input.version},data:{saasSizingDefaults:values}},'PATCH');
    if (saved.status !== 200) return {status:409,body:{error:'Defaults changed. Reload and try again.'}};
    return {status:200,body:{values,version:saved.data.metadata.resourceVersion}};
  }

  const sharedKeys = ['databaseGiB','postgresCpuMillis','postgresMemoryMiB'];
  async function managedSizing(id, input) {
    const [status,body] = await (input ? locked([managedScope(id), CAPACITY], {label:'changing the subscription size'}, read, STORE_WAIT) : read());
    return {status,body};

    async function read() {
      const record = await managedRecord(id);
      const unavailable = [404,{error:'Managed subscription unavailable.'}];
      if (record?.data.saasOrderId !== id || record.data.saasPhase !== 'ready' ||
          record.data.deleting || record.data.saasRetirement) return unavailable;
      const pilot = dynamicPilot(record);
      const ns = pilot.workloadNamespace;
      const dbPath = '/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters/'+pilot.project+'-db';
      const backupPath = '/api/v1/namespaces/'+ns+'/persistentvolumeclaims/'+pilot.project+'-build-backups';
      // A client on a shared SaaS server (docs/SAAS-SHARED-DATABASE.md) has no cluster of its own: its PostgreSQL
      // volume and limits belong to the server, so they show the saved subscription values and cannot change here.
      const target = databaseTarget(pilot.project, record.data);
      const sharedServer = target.shared && saasSharedServer(target.cluster) ? target.cluster : '';
      let saved = {};
      try { saved = JSON.parse(record.data.saasSizing || '{}') || {}; } catch {}
      saved = {...saasSizingDefaults, ...saved};
      // Object-stored build snapshots (phase 5, and every client on a shared server) have no claim: the build
      // scratch size saved on the record stands in for it.
      const objectSnapshots = objectStoreSnapshots(config.provisioning, target);
      const scratch = () => ({status:200,data:{spec:{resources:{requests:{storage:record.data.saasSizing ? saved.backupGiB+'Gi' :
        config.provisioning.buildBackupSize || '10Gi'}}},status:{}}});
      const sharedCluster = () => ({status:200,data:{metadata:{generation:0},spec:{storage:{size:saved.databaseGiB+'Gi'},
        resources:{limits:{cpu:saved.postgresCpuMillis+'m',memory:saved.postgresMemoryMiB+'Mi'}}}}});
      const [deployment,database,backup] = await Promise.all([workload(pilot),dbPath,backupPath].map(path=>
        path===backupPath && objectSnapshots ? scratch() : path===dbPath && sharedServer ? sharedCluster() : kubernetes(path)));
      if ([deployment,database,backup].some(item=>item.status!==200)) return unavailable;
      const app = deployment.data.spec.template.spec.containers.find(container=>container.name==='odoo');
      if (!app) return unavailable;
      const toGiB = value => quantity(value)/2**30;
      const values = {
        databaseGiB:toGiB(database.data.spec.storage.size),
        backupGiB:toGiB(backup.data.spec.resources.requests.storage),
        odooCpuMillis:Math.round(quantity(app.resources?.limits?.cpu)*1000),
        odooMemoryMiB:quantity(app.resources?.limits?.memory)/2**20,
        postgresCpuMillis:Math.round(quantity(database.data.spec.resources?.limits?.cpu)*1000),
        postgresMemoryMiB:quantity(database.data.spec.resources?.limits?.memory)/2**20
      };
      const revision = [record.metadata.resourceVersion,deployment.data.metadata.generation,database.data.metadata.generation].join('/');
      if (!input) {
        const claims = sharedServer ? {status:404} : await kubernetes('/api/v1/namespaces/'+ns+'/persistentvolumeclaims?'+
          new URLSearchParams({labelSelector:'cnpg.io/cluster='+pilot.project+'-db'}));
        const postgresCapacityGiB = claims.status===200 ? claims.data.items
          .filter(claim=>claim.status?.phase==='Bound').map(claim=>toGiB(claim.status.capacity.storage)) : [];
        return [200,{values,version:revision,postgresCapacityGiB,
          backupCapacityGiB:backup.data.status?.capacity?.storage ? toGiB(backup.data.status.capacity.storage) : null,
          ...(sharedServer && {sharedDatabase:sharedServer,fixed:sharedKeys})}];
      }
      if (input.version!==revision) return [409,{error:'Subscription settings changed. Reload and try again.'}];
      if (expired(record.data) || deployment.data.metadata.annotations?.[buildLock] ||
          await builds?.hasActive(pilot.project) || await imports?.hasActive(pilot.project) || await backups?.running(pilot.project))
        return [409,{error:'Wait for active operations to finish before changing subscription settings.'}];
      const desired = validSaasSizing({...values,...input.values});
      if (!desired) return [422,{error:'Enter valid compute limits.'}];
      if (sharedServer && sharedKeys.some(key=>desired[key]!==values[key]))
        return [422,{error:'This subscription\'s database is on the shared server '+sharedServer+
          ': its PostgreSQL volume and limits are set for the whole server. Change only the Odoo limits and the rollback size.'}];
      // Volumes only grow, on growable storage (hmlab-lvm), within the free space of the worker that holds them.
      if (desired.databaseGiB < values.databaseGiB || desired.backupGiB < values.backupGiB)
        return [422,{error:'Volumes can only grow. Keep or raise the PostgreSQL and rollback volume sizes.'}];
      const growing = desired.databaseGiB > values.databaseGiB || desired.backupGiB > values.backupGiB;
      const [classes, capacities] = growing ? await Promise.all(['/apis/storage.k8s.io/v1/storageclasses', '/apis/storage.k8s.io/v1/csistoragecapacities']
        .map(async path => { const r = await kubernetes(path); return r.status === 200 ? r.data.items : []; })) : [[], []];
      const volumeProblem = async (claim, targetGiB, label) => {
        const pv = claim?.spec?.volumeName && (await kubernetes('/api/v1/persistentvolumes/'+claim.spec.volumeName)).data;
        if (!expandableVolume(pv, classes)) return 'The '+label+' is on fixed storage and cannot grow. Move it to growable storage first.';
        return diskProblem({ growable:true, currentBytes:quantity(claim.status?.capacity?.storage || claim.spec.resources.requests.storage),
          targetGiB, freeBytes: growthRoom(pv, capacities), label });
      };
      const grow = [];
      if (desired.databaseGiB > values.databaseGiB) {
        const claims = await kubernetes('/api/v1/namespaces/'+ns+'/persistentvolumeclaims?'+
          new URLSearchParams({labelSelector:'cnpg.io/cluster='+pilot.project+'-db'}));
        const bound = claims.status===200 ? claims.data.items.filter(claim=>claim.status?.phase==='Bound') : [];
        if (!bound.length) return [409,{error:'Could not read the PostgreSQL volume. Reload and try again.'}];
        for (const claim of bound) { const problem = await volumeProblem(claim, desired.databaseGiB, 'PostgreSQL volume'); if (problem) return [409,{error:problem}]; }
        grow.push({path:dbPath, value:database.data, body:{spec:{storage:{size:desired.databaseGiB+'Gi'}}}});
      }
      if (desired.backupGiB > values.backupGiB && !objectSnapshots) {
        const problem = await volumeProblem(backup.data, desired.backupGiB, 'rollback backup volume');
        if (problem) return [409,{error:problem}];
        grow.push({path:backupPath, value:backup.data, body:{spec:{resources:{requests:{storage:desired.backupGiB+'Gi'}}}}});
      }
      // A lower Odoo memory limit must still fit the subscription's Odoo Workers limits (Project Settings → Odoo Workers).
      if (desired.odooMemoryMiB !== values.odooMemoryMiB) {
        const workers = Number(app.args?.find(arg=>arg.startsWith('--workers='))?.split('=')[1]) || 0;
        const problem = workers && workerLimitProblem(readWorkerLimits(app.args),
          {workers, cronThreads:cronThreadsOf(app.args), podMemoryMiB:desired.odooMemoryMiB});
        if (problem) return [409,{error:'The subscription\'s Odoo Workers limits do not fit '+desired.odooMemoryMiB+' MiB: '+problem+' Lower the worker limits in the portal first.'}];
      }
      const resources = saasWorkloadResources(desired, config.provisioning);
      const compute = [
        {path:workload(pilot), value:deployment.data, body:{spec:{template:{spec:{containers:
          deployment.data.spec.template.spec.containers.map(c=>c.name==='odoo'?{...c,resources:{...c.resources,limits:{...c.resources?.limits,...resources.odoo.limits}}}:c)
        }}}}, keys:['odooCpuMillis','odooMemoryMiB']},
        {path:dbPath, value:database.data, body:{spec:{resources:{...database.data.spec.resources,
          limits:{...database.data.spec.resources?.limits,...resources.database.limits}}}}, keys:['postgresCpuMillis','postgresMemoryMiB']}
      ].filter(target=>target.keys.some(key=>values[key]!==desired[key]));
      // One patch per object: a database resize joins the PostgreSQL compute patch when both change.
      for (const target of grow) {
        const same = compute.find(item=>item.path===target.path);
        if (same) same.body = {spec:{...same.body.spec,...target.body.spec}};
        else compute.push(target);
      }
      const patch = async (target, dryRun=false) => kubernetes(target.path+(dryRun?'?dryRun=All':''),
        {metadata:{resourceVersion:target.value.metadata.resourceVersion},...target.body},'PATCH');
      for (const target of compute) {
        if ((await patch(target,true)).status!==200) return [409,{error:'Kubernetes rejected the resource limits. Reload and review them.'}];
      }
      for (const target of compute) {
        if ((await patch(target)).status!==200) return [409,{error:'A workload changed while saving. Reload to see which settings took effect.'}];
      }
      // Builds size their rollback snapshots from the record (saasSizing), so keep it in step, also when only the
      // object-stored rollback size changed (no Kubernetes object to patch then).
      if (Object.keys(desired).some(key=>desired[key]!==values[key])) await saveManaged(record, {saasSizing:JSON.stringify(desired)});
      return [200,{values:desired}];
    }
  }

  async function reserveManaged(order, release) {
    const [status, body] = await locked([managedScope(order.id), CAPACITY], {label:'reserving a SaaS subscription'}, async () => {
      const result = await reserveManagedProject(order, release);
      return [result.status, result.body];
    }, STORE_WAIT);
    return { status, body };
  }

  async function reserveManagedProject(order, release) {
    if (!managedSaasEnabled || !configured || !projectMaps || !builds || !credentials.projectKey || !(backups || demoMode))
      return {status:503,body:{error:'Managed project provisioning is disabled.'}};
    const fingerprint = managedOrderFingerprint(order);
    const reply = record => record?.data.saasOrderId === order.id && record.data.saasFingerprint === fingerprint && !record.data.deleting
      ? {status:202,body:managedResult(order.id,record.data.saasPhase || 'queued',record.data.host)}
      : {status:409,body:{error:'The managed project reservation differs from the original order.'}};
    const existing = await managedRecord(order.id);
    if (existing) return reply(existing);
    if (!release || !releaseCatalog(config.provisioning).some(item => item.id === release.odooRelease && item.image === release.image && !restrictedRelease(item)))
      return {status:422,body:{error:'The approved SaaS template is unavailable.'}};
    if (demoMode && (await dynamicProjects()).filter(p => p.record.data.saasOrderId && !p.record.data.deleting).length >= demoCap)
      return {status:409,body:{error:'The demo capacity is full. Try again later.'}};
    if (order.odooSubdomain && !await saasAddressAvailable(order.odooSubdomain))
      return {status:409,body:{error:'This Odoo address is already in use.'}};
    const odoo = selectedRelease(config.provisioning,release.odooRelease);
    const name = managedProjectSlug(order.id);
    // Restores keep their own cluster (the restore path imports into <project>-db), and so do Odoo 18/19 and orders
    // above 15 included users (Hesham 2026-12-05).
    let saasServer;
    if (saasPlacement && !order.restore && sharedDatabaseSupports(odoo.version) && order.seats <= sharedSeatLimit) {
      try { saasServer = await saasPlacement('production'); }
      catch (error) { return {status:503,body:{error:String(error?.message || error)}}; }
    }
    const result = await catalogRequest(projectMaps, {
      metadata:{name:'project-' + name,labels:{'hmlab.io/project-record':'true'}},
      data:{ name, host:(order.odooSubdomain || name) + '.' + config.provisioning.baseDomain, branch:'PRD', proxyMode:config.provisioning.proxy?.mode || 'nginx',
        odooRelease:odoo.id, odooVersion:odoo.version, odooEdition:odoo.edition, displayName:order.restore ? order.company.trim()+' (restored)' : order.company.trim(),
        saasPackage:release.package, ...(release.bootstrapModule && {saasKitRepositoryId:release.repositoryId}),
        saasOrderId:order.id, saasFingerprint:fingerprint, saasEmail:order.customerEmail, saasTerm:String(order.term),
        ...(order.restore && {saasRestore:JSON.stringify(order.restore)}),
        saasSeed:JSON.stringify(release), saasSizing:JSON.stringify(demoSizing || (await managedSizingDefaults()).body.values), saasPhase:'queued', saasCreatedAt:new Date().toISOString(),
        ...(sharedDemoDatabase && !order.restore && sharedDatabaseSupports(odoo.version) && {sharedDatabase:sharedDemoDatabase.cluster}),
        ...(saasServer && {sharedDatabase:saasServer}) }
    });
    if (![201,409].includes(result.status)) throw Error('Could not reserve a managed project.');
    const saved = result.status === 201 ? result.data : await managedRecord(order.id);
    return !saved && order.odooSubdomain ? {status:409,body:{error:'This Odoo address is already in use.'}} : reply(saved);
  }

  // saasTimeline keeps the first time each provisioning step finished, for the Store's step log.
  // A failure is always stamped with its latest time.
  async function saveManaged(record, data, steps = []) {
    const marks = [...steps, ...(data.saasPhase==='ready' ? ['ready'] : []), ...(data.saasRestorePhase ? ['restore:'+data.saasRestorePhase] : [])];
    if (marks.length || data.saasPhase==='failed') {
      let timeline = {};
      try { timeline = JSON.parse(record.data.saasTimeline || '{}') || {}; } catch {}
      const at = new Date().toISOString();
      for (const mark of marks) timeline[mark] ??= at;
      if (data.saasPhase==='failed') timeline.failed = at;
      data = {...data, saasTimeline:JSON.stringify(timeline)};
    }
    const updated = await catalogRequest(projectMaps + '/' + record.metadata.name,
      {metadata:{resourceVersion:record.metadata.resourceVersion},data},'PATCH');
    if (updated.status !== 200) throw Error('The managed project reservation changed.');
    return updated.data;
  }

  async function reconcileManaged(record) {
    const data = record.data;
    const id = data.saasOrderId;
    // Each attempt (the order, then every retry) gets its own 15 minutes to reach a ready database.
    if (!data.provisioned && Date.now() - Date.parse(data.saasAttemptAt || data.saasCreatedAt) > 15 * 60000) {
      await saveManaged(record,{saasPhase:'failed',saasFailure:'retryable',saasError:'The instance and its database were not ready within 15 minutes.'});
      return;
    }
    if (data.provisioned) {
      const pilot = dynamicPilot(record);
      const jobs = await builds.list(pilot.project, data.branch);
      const build = jobs.find(item => item.sha === data.saasRevision && item.environment === pilot.project);
      if (!build) {
        await builds.enqueue(pilot,{ref:'refs/heads/PRD',after:data.saasRevision,head_commit:{message:'Seed the approved SaaS release'}});
      } else if (['failed','rolled_back','recovery_required','superseded'].includes(build.phase)) {
        await saveManaged(record,{saasPhase:'failed',saasFailure:buildFailureKind(build),
          saasError:failureLine(build.message) || 'The first build ended as ' + build.phase + '.'});
      } else if (build.phase === 'succeeded' && !data.saasRestore &&
          Date.now() - Math.max(Date.parse(build.updatedAt) || 0, Date.parse(data.saasAttemptAt || '') || 0) > 20 * 60000) {
        await saveManaged(record,{saasPhase:'failed',saasFailure:'retryable',
          saasError:'Odoo did not answer on its public address within 20 minutes of a successful build.'});
      } else if (build.phase === 'succeeded' &&
          (data.saasRestorePhase==='importing' || (await describePilot(pilot)).ready)) {
        if (data.saasRestore) {
          const source=JSON.parse(data.saasRestore);
          if (!data.saasRestorePhase) {
            await saveManaged(record,{saasRestorePhase:'importing'});
            return;
          }
          if (data.saasRestorePhase==='importing') {
            const {phase,report}=await imports.restoreManaged(pilot.project,data.branch,source);
            if (phase==='completed') await saveManaged(record,{saasRestorePhase:'review',
              saasRestoreReport:JSON.stringify({
                moduleCount:report.moduleCount,partnerCount:report.partnerCount,attachmentCount:report.attachmentCount
              })});
            else if (['failed','rolled_back','recovery_required'].includes(phase))
              await saveManaged(record,{saasRestorePhase:phase,saasPhase:'failed',saasFailure:'needs-admin',saasError:'The backup restore ended as '+phase.replaceAll('_',' ')+'.'});
            return;
          }
          if (data.saasRestorePhase!=='activating') return;
        }
        await ensureProjectDns(config.provisioning.cloudflareDns,credentials.cloudflareDnsToken,pilot.host);
        if (data.saasRestore) await setEnvironmentBackend(kubernetes,pilot.workloadNamespace,pilot.project,pilot.workloadDeployment);
        const verified = await new Promise(resolve => {
          const probe = httpsRequest({hostname:config.provisioning.cloudflareDns?.address || pilot.host,
            servername:pilot.host,path:'/web/login',headers:{Host:pilot.host},signal:AbortSignal.timeout(5000)}, response => {
            response.resume();
            resolve(response.statusCode === 200);
          });
          probe.on('error', () => resolve(false));
          probe.end();
        });
        if (!verified) return;
        await saveManaged(record,{saasPhase:'ready',saasSeed:null,expiresAt:managedExpiry(Number(data.saasTerm)),
          ...(data.saasRestore && {saasRestorePhase:'activated'})});
      }
      return;
    }
    const overrides = data.saasSizing ? saasProvisioningOverrides(JSON.parse(data.saasSizing),config.provisioning) : undefined;
    const capacityPlan = data.capacityPlan ? JSON.parse(data.capacityPlan) : await admitStaging({project:data.name,production:true,projects:await dynamicProjects(),overrides});
    if (!await storageAvailable(data.name,overrides)) return;
    if (!data.saasTimeline?.includes('"capacity"') || (!data.capacityPlan && capacityPlan))
      record = await saveManaged(record,{...(!data.capacityPlan && capacityPlan && {capacityPlan:JSON.stringify(capacityPlan)})},['capacity']);
    let access = await installationToken();
    const release = JSON.parse(data.saasSeed);
    if (selectedRelease(config.provisioning,release.odooRelease).image !== release.image) {
      await saveManaged(record,{saasPhase:'failed',saasFailure:'needs-admin',saasError:'The selected Odoo release is no longer offered.'});
      return;
    }
    if (demoMode) {
      // The template repository is only read: the exact pinned commit is built (builds.mjs `pinned`).
      if (!data.saasRevision) {
        access = await installationToken(release.repository);
        const source = await apiRequest('/repos/' + release.repository, access);
        if (!release.bootstrapModule || String(source.id) !== release.repositoryId ||
            source.full_name?.toLowerCase() !== release.repository.toLowerCase() || !/^[a-f0-9]{40}$/.test(release.revision || '')) {
          await saveManaged(record,{saasPhase:'failed',saasFailure:'needs-admin',saasError:'The template repository or its commit could not be verified.'});
          return;
        }
        record = await saveManaged(record,{repository:source.html_url,repositoryId:String(source.id),fullName:source.full_name,
          saasDemo:'true',saasRevision:release.revision,saasPhase:'provisioning',saasKitRevision:release.revision},['repository']);
      }
      // Without the repository step the build would start seconds after the database is created and
      // its snapshot would time out, so provision once and start the build only when PostgreSQL is ready.
      const pilot = dynamicPilot(record);
      if (!data.saasDemoWorkload) {
        await provisionProject(kubernetes,config,pilot,credentials.projectKey,undefined,capacityPlan);
        record = await saveManaged(record,{saasDemoWorkload:'true'},['workload']);
      }
      const target = databaseTarget(pilot.project, record.data);
      if (target.shared) {
        if (!await sharedDatabaseReady(kubernetes, pilot.workloadNamespace, target)) return;
      } else {
        const database = await kubernetes('/apis/postgresql.cnpg.io/v1/namespaces/' + pilot.workloadNamespace + '/clusters/' + pilot.project + '-db');
        if (database.status !== 200 || !(database.data.status?.readyInstances >= 1)) return;
      }
      await saveManaged(record,{provisioned:'true'},['database']);
      return;
    }
    const path = '/repos/' + config.owner + '/' + data.name;
    const marker = repositoryMarker(data.name, id);
    let repo;
    try { repo = await apiRequest(path,access); }
    catch (error) {
      if (error.status !== 404) throw error;
      repo = await apiRequest(config.personal ? '/user/repos' : '/orgs/' + config.owner + '/repos',access,'POST',
        {name:data.name,private:true,auto_init:true,description:marker});
    }
    if (!eligible(repo) || repo.description !== marker || (data.repositoryId && data.repositoryId !== String(repo.id))) {
      await saveManaged(record,{saasPhase:'failed',saasFailure:'needs-admin',saasError:'The private repository could not be verified.'});
      return;
    }
    if (!data.saasRevision) {
      access = await installationToken();
      if (release.bootstrapModule || data.saasRestore) {
        const source = await apiRequest('/repos/' + release.repository, await installationToken(release.repository));
        if (String(source.id) !== release.repositoryId || source.full_name?.toLowerCase() !== release.repository.toLowerCase() || !source.private) {
          await saveManaged(record,{saasPhase:'failed',saasFailure:'needs-admin',saasError:'The source repository could not be verified.'});
          return;
        }
      }
      const head = await apiRequest(path + '/git/ref/heads/' + encodeURIComponent(repo.default_branch),access);
      const revision = await seedManagedRepository({source:release.repository,revision:release.revision,
        target:repo.full_name,initialHead:head.object.sha,access:await gitAccess(release.repository,repo.full_name)});
      record = await saveManaged(record,{repository:repo.html_url,repositoryId:String(repo.id),fullName:repo.full_name,
        saasRevision:revision,saasPhase:'provisioning',...(release.bootstrapModule && {saasKitRevision:release.revision})},['repository']);
    }
    const pilot = dynamicPilot(record);
    // On a shared SaaS server, provision once and wait for the client's login and database before the first build.
    const target = databaseTarget(pilot.project, record.data);
    if (!target.shared || data.saasSharedWorkload !== 'true') {
      await provisionProject(kubernetes,config,pilot,credentials.projectKey,undefined,capacityPlan);
      if (target.shared) record = await saveManaged(record,{saasSharedWorkload:'true'});
    }
    if (target.shared && !await sharedDatabaseReady(kubernetes, pilot.workloadNamespace, target)) return;
    await saveManaged(record,{provisioned:'true'},['workload']);
  }

  async function managedRestore(id,input) {
    const operation=async()=>{
      if (!managedSaasEnabled || !projectMaps || !backups || !imports)
        return [503,{error:'Managed backup restore is unavailable.'}];
      const record=await managedRecord(id);
      if (record?.data.saasOrderId!==id) return [404,{error:'Managed subscription unavailable.'}];
      const data=record.data;
      if (!input || input.action==='activate') {
        if (!data.saasRestore || data.deleting) return [404,{error:'Restore unavailable.'}];
        if (input && !['review','activating','activated'].includes(data.saasRestorePhase))
          return [409,{error:'Wait for the restored database to pass its checks.'}];
        if (input && data.saasRestorePhase==='review') await saveManaged(record,{saasRestorePhase:'activating'});
        return [200,{phase:input && data.saasRestorePhase==='review'?'activating':
          data.saasRestorePhase || data.saasPhase,
          report:JSON.parse(data.saasRestoreReport || 'null')}];
      }
      const target=await managedRecord(input.id);
      if (target) {
        const restore=JSON.parse(target.data.saasRestore || 'null');
        if (target.data.saasOrderId!==input.id || restore?.sourceId!==id || restore.backupId!==input.backupId ||
            target.data.host!==input.odooSubdomain+'.'+config.provisioning.baseDomain ||
            target.data.saasEmail!==input.customerEmail)
          return [422,{error:'The restore reservation differs from the original request.'}];
        return [200,managedResult(input.id,target.data.saasPhase,target.data.host)];
      }
      if (input.id===id || data.saasPhase!=='ready' || data.saasEmail!==input.customerEmail)
        return [422,{error:'The backup must belong to the same customer account.'}];
      const retirement=JSON.parse(data.saasRetirement || 'null');
      if (data.deleting && retirement?.phase!=='retired') return [422,{error:'Wait for subscription retirement to finish.'}];
      const source=await backups.restoreSource(dynamicPilot(record),retirement,input.backupId);
      const runtime=releaseCatalog(config.provisioning).find(item=>item.id===data.odooRelease &&
        item.version===data.odooVersion && item.edition===data.odooEdition);
      if (!runtime || restrictedRelease(runtime) || data.fullName!==config.owner+'/'+managedProjectSlug(id) || !/^[1-9][0-9]*$/.test(data.repositoryId || ''))
        return [422,{error:'The original Odoo runtime or private repository is unavailable.'}];
      const access=await installationToken();
      const repoPath='/repos/'+data.fullName;
      const repo=await apiRequest(repoPath,access);
      if (!eligible(repo) || String(repo.id)!==data.repositoryId)
        return [422,{error:'The original private repository could not be verified.'}];
      const commit=await apiRequest(repoPath+'/commits/'+source.revision,access);
      if (commit.sha!==source.revision) return [422,{error:'The exact backup revision is unavailable.'}];
      const result=await reserveManagedProject({
        ...input,template:'restore:'+id,restore:{...source,sourceId:id,backupId:source.id}
      },{package:data.saasPackage,repository:repo.full_name,repositoryId:String(repo.id),
        revision:source.revision,odooRelease:runtime.id,image:runtime.image});
      return [result.status,result.body];
    };
    const scopes=[managedScope(id),...(input?.id && input.id!==id ? [managedScope(input.id)] : []),CAPACITY];
    const [status,body]=input ? await locked(scopes,{label:'restoring a SaaS backup'},operation,STORE_WAIT) : await operation();
    return {status,body};
  }

  // Read-only step log for the Store admin. Retired and retiring subscriptions stay readable.
  async function managedSteps(id) {
    const record = await managedRecord(id);
    if (!record || record.data.saasOrderId !== id) return {status:404,body:{error:'Managed project unavailable.'}};
    const data = record.data;
    const pilot = dynamicPilot(record);
    const update = (() => { try { return JSON.parse(data.saasUpdate || 'null'); } catch { return null; } })();
    const [list, cluster] = await Promise.all([
      builds && data.saasRevision ? builds.list(pilot.project,data.branch).catch(() => []) : [],
      data.provisioned || data.saasDemoWorkload ? kubernetes(databaseClusterPath(pilot.workloadNamespace, databaseTarget(pilot.project, data))).catch(() => null) : null
    ]);
    const attempts = list.filter(item => item.sha === data.saasRevision && item.environment === pilot.project)
      .sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    const build = attempts[0] || null;
    const condition = cluster?.status === 200 ? cluster.data.status?.conditions?.find(item => item.type === 'Ready') : null;
    const database = cluster?.status === 200 ? {ready:cluster.data.status?.readyInstances >= 1,
      readyAt:condition?.status === 'True' ? condition.lastTransitionTime : null} : null;
    const updateBuild = update?.build ? list.find(item => item.id === update.build) || null : null;
    const retry = retryState(data);
    const pin = retry && data.provisioned && !data.saasDemo && !data.saasRestore && build && build.phase !== 'recovery_required'
      ? await currentKitRelease(data).catch(() => null) : null;
    const canUseRelease = Boolean(pin && pin.revision !== data.saasKitRevision);
    return {status:200,body:{id:'managed-' + id,...saasSteps({data,build,database,update,updateBuild,buildAttempts:attempts.length}),
      ...(retry && {retry:{kind:retry.kind,retries:retry.retries,max:retry.max,nextAt:retry.nextAt,
        available:!data.saasRestore && build?.phase !== 'recovery_required',release:canUseRelease}})}};
  }

  const currentKitRelease = async data => {
    const pin = await readKitRelease?.(data.saasPackage || 'construction');
    if (data.saasKitRepositoryId && data.saasKitRepositoryId !== pin?.repositoryId) return null;
    return /^[a-f0-9]{40}$/.test(pin?.revision || '') && packageAccount(pin.repository) ? pin : null;
  };

  // Restart a failed subscription from the step that failed, without the customer. 'same' repeats
  // the step (a failed first build runs again for the same commit); 'release' first promotes the
  // current approved Kit release onto PRD, for a first build that failed on the Kit's own code.
  // Callers hold the subscription's project lock and CAPACITY.
  async function retryManagedNow(id, {mode = 'same', automatic = false} = {}) {
    if (!managedSaasEnabled || !projectMaps || !builds) return [503,{error:'Managed project provisioning is disabled.'}];
    if (!['same','release'].includes(mode)) return [422,{error:'Choose Retry or Retry with the current release.'}];
    const record = await managedRecord(id);
    if (!record || record.data.saasOrderId !== id || record.data.deleting || record.data.saasRetirement)
      return [404,{error:'Managed subscription unavailable.'}];
    const data = record.data;
    if (data.saasPhase !== 'failed') return [409,{error:'Only a failed subscription can be retried.'}];
    if (data.saasRestore) return [409,{error:'Start the restore again to retry a failed restore.'}];
    const pilot = dynamicPilot(record);
    if (await builds.hasActive(pilot.project)) return [409,{error:'Wait for the running build to finish.'}];
    const at = new Date().toISOString();
    let fields = retryFields(data,{automatic,mode,at});
    let failedBuild = null;
    if (data.provisioned) {
      const build = (await builds.list(pilot.project,data.branch))
        .find(item => item.sha === data.saasRevision && item.environment === pilot.project);
      if (build?.phase === 'recovery_required') return [409,{error:'The first build needs recovery in the portal before it can be retried.'}];
      if (mode === 'release') {
        if (data.saasDemo) return [409,{error:'Demo instances build their template commit as it is.'}];
        const release = await currentKitRelease(data);
        if (!release) return [409,{error:'No current Kit release is approved for this subscription.'}];
        if (release.revision === data.saasKitRevision) return [409,{error:'This subscription already has the current Kit release. Approve a fixed release first.'}];
        const input = {release,data,previous:data.saasRevision,access:await gitAccess(release.repository,data.fullName),requestedAt:at};
        const commit = await prepareKitPromotion(input);
        if (!commit) return [409,{error:'The current Kit release has no changes for this subscription.'}];
        await prepareKitPromotion({...input,expectedCommit:commit});
        fields = {...fields,saasRevision:commit,saasKitRevision:release.revision};
      } else if (build && build.phase !== 'succeeded') failedBuild = build;
    } else if (mode === 'release') return [409,{error:'Retry with the current release applies to a failed first build.'}];
    await saveManaged(record,fields);
    if (failedBuild) await builds.retry(failedBuild.id,{firstBuild:true});
    console.log('Managed SaaS: retry', automatic ? 'automatic' : 'requested', mode, managedProjectSlug(id));
    return [202,managedResult(id,'provisioning',data.host)];
  }
  async function retryManaged(id, input) {
    const [status,body] = await locked([managedScope(id), CAPACITY], {label:'retrying the subscription setup'}, () => retryManagedNow(id,{mode:input?.mode,automatic:false}), STORE_WAIT);
    return {status,body};
  }

  async function statusManaged(id, details = false) {
    const record = await managedRecord(id);
    // A demo whose deletion stopped partway still exists until the record is removed: answering 404 made the
    // Demos portal mark it deleted and never ask again (demotest-3, 2026-12-04). It now sees 'removing' and
    // sends the remove request again until the engine finishes and answers 404.
    if (demoMode && record?.data.saasOrderId === id && record.data.deleting)
      return {status:200,body:managedResult(id,'removing',record.data.host)};
    if (!record || record.data.saasOrderId !== id || record.data.deleting)
      return {status:404,body:{error:'Managed project unavailable.'}};
    const body = managedResult(id,record.data.saasPhase,record.data.host,record.data.saasError);
    // A failure that the portal will retry on its own is still in progress for the Store.
    const retry = retryState(record.data);
    if (retry) Object.assign(body,{failure:retry.kind,...(retry.nextAt && {retrying:true,nextRetryAt:retry.nextAt})});
    if (record.data.saasRestore) body.restorePhase=record.data.saasRestorePhase || record.data.saasPhase;
    if (details && body.status === 'ready') {
      const pilot = dynamicPilot(record);
      const [health,availability,metrics,entries] = await Promise.all([
        describePilot(pilot),
        deploymentAvailability(config.prometheusUrl,pilot.workloadNamespace,pilot.workloadDeployment),
        config.prometheusUrl && projectMonitor({prometheusUrl:config.prometheusUrl,environment:pilot.project,hours:24,
          panelTitles:['CPU usage','Memory working set','Odoo database size','Filestore','Request rate by response class']}).catch(() => null),
        backups ? backups.list(pilot.project,record.data.branch).catch(() => null) : null
      ]);
      body.monitoring = {status:subscriptionPaused(record.data) ? 'Suspended' : health.ready ? 'Operational' : 'Unavailable',
        availability:availability?.percent ?? null, readiness:availability, metrics};
      body.backup = {completedAt:entries?.backups.find(item => item.status === 'completed')?.createdAt || null};
    }
    return {status:200,body};
  }

  async function accessManaged(id) {
    const record = await managedRecord(id);
    if (record?.data.saasOrderId !== id || record.data.saasPhase !== 'ready' || record.data.deleting ||
        subscriptionPaused(record.data) || !(await describePilot(dynamicPilot(record))).ready)
      return {status:404,body:{error:'Managed project access unavailable.'}};
    const password = await readTenantSecret(kubernetes, config.provisioning.namespace, record.data.name, 'saas-password');
    if (!password) return {status:404,body:{error:'Managed project access unavailable.'}};
    return {status:200,body:{login:record.data.saasEmail,password}};
  }

  // Store administrator: give the customer's Odoo login a new random password (tenant-password.mjs).
  const resetTenantPassword = tenantPassword({kubernetes});
  // Under the subscription lock (security audit 2026-11-28), so a retirement, restore, resize or second reset cannot
  // start between these checks and the Secret and database writes.
  async function resetManagedPassword(id) {
    const [status, body] = await locked([managedScope(id)], {label:'resetting the Odoo password'}, async () => {
      const result = await resetManagedPasswordNow(id);
      return [result.status, result.body];
    }, STORE_WAIT);
    return {status, body};
  }
  async function resetManagedPasswordNow(id) {
    const record = await managedRecord(id);
    if (record?.data.saasOrderId !== id || record.data.saasPhase !== 'ready' || record.data.deleting || record.data.saasRetirement)
      return {status:404,body:{error:'Managed subscription unavailable.'}};
    const pilot = dynamicPilot(record);
    const live = await kubernetes(workload(pilot));
    if (live.status !== 200) return {status:409,body:{error:'The subscription workload is unavailable.'}};
    // A running build or restore applies the Secret's password itself; wait so the two cannot cross.
    if (await builds?.hasActive(pilot.project) || await imports?.hasActive(pilot.project) || live.data.metadata.annotations?.[buildLock])
      return {status:409,body:{error:'Wait for active builds or database operations to finish.'}};
    return resetTenantPassword(pilot, config.provisioning.namespace);
  }

  // Licence enforcement (Store): billable Odoo users of a ready tenant; works while suspended or expired.
  const countTenantUsers = tenantUsers({kubernetes});
  async function managedUsers(id) {
    const record = await managedRecord(id);
    if (record?.data.saasOrderId !== id || record.data.saasPhase !== 'ready' || record.data.deleting || record.data.saasRetirement)
      return {status:404,body:{error:'Managed subscription unavailable.'}};
    return countTenantUsers(dynamicPilot(record));
  }

  async function managedLifecycle(id, action) {
    const read = async () => {
      const record = await managedRecord(id);
      if (record?.data.saasOrderId !== id || record.data.saasPhase !== 'ready')
        return [404, {error:'Managed subscription unavailable.'}];
      if (record.data.saasRetirement) {
        if (action) return [409,{error:'Subscription retirement is in progress.'}];
        return [200,{suspended:true,expired:expired(record.data),ready:false}];
      }
      if (record.data.deleting) return [404,{error:'Managed subscription unavailable.'}];
      const pilot = dynamicPilot(record);
      const [live, database] = await Promise.all([
        kubernetes(workload(pilot)),
        kubernetes(databaseClusterPath(pilot.workloadNamespace, databaseTarget(pilot.project, record.data)))
      ]);
      if (live.status !== 200 || database.status !== 200) return [409, {error:'The subscription workload or database is unavailable.'}];
      const data = record.data;
      if (action) {
        const suspended = action === 'suspend';
        if ((data.saasSuspended === 'true') !== suspended) {
          if (await builds?.hasActive(pilot.project) || await imports?.hasActive(pilot.project) || live.data.metadata.annotations?.[buildLock])
            return [409, {error:'Wait for active builds or database operations to finish.'}];
          const saved = await catalogRequest(projectMaps + '/' + record.metadata.name, {
            metadata:{resourceVersion:record.metadata.resourceVersion}, data:{saasSuspended:suspended ? 'true' : null}
          }, 'PATCH');
          if (saved.status !== 200) return [409, {error:'The subscription changed. Refresh and retry.'}];
        }
        return [202, {suspended}];
      }
      const routes = await environmentRoutes(kubernetes,pilot.workloadNamespace,pilot.project);
      const pointsTo = name => routes.every(route => route.spec.rules.every(rule =>
        (rule.backendRefs || []).every(ref => ref.name === name)));
      return [200, {
        suspended:data.saasSuspended === 'true', expired:expired(data), expiresAt:data.expiresAt || null,
        paused:pointsTo('subscription-suspended') && !live.data.spec.replicas && !live.data.status?.replicas,
        ready:Boolean(!subscriptionPaused(data) && pointsTo(pilot.workloadDeployment) && live.data.spec.replicas && live.data.status?.availableReplicas === live.data.spec.replicas &&
          live.data.status?.updatedReplicas === live.data.spec.replicas && live.data.status?.observedGeneration === live.data.metadata.generation),
        databaseReady:Boolean(database.data.status?.readyInstances),
        revision:live.data.spec.template.metadata.annotations?.['hmlab.io/git-revision'] || null,
        project:pilot.project
      }];
    };
    const [status, body] = action ? await locked([managedScope(id)], {label:(action === 'stop' ? 'stopping' : action === 'start' ? 'starting' : 'changing') + ' the subscription'}, read, STORE_WAIT) : await read();
    return {status, body};
  }

  async function odooLogs(pilot, managed = false) {
    const pods = '/api/v1/namespaces/' + pilot.workloadNamespace + '/pods';
    const listing = await kubernetes(pods + '?' + new URLSearchParams({
      labelSelector: 'hmlab.io/project=' + pilot.project
    }));
    if (listing.status !== 200) throw new Error('Could not list Odoo pods.');
    const pod = listing.data.items.filter(item => !item.metadata.deletionTimestamp &&
      (!managed || (item.metadata.labels?.['hmlab.io/project']===pilot.project &&
        item.metadata.ownerReferences?.some(owner=>owner.controller && owner.kind==='ReplicaSet' &&
          owner.name.startsWith(pilot.workloadDeployment+'-')))) &&
      item.spec.containers.some(container=>container.name==='odoo'))
      .sort((a,b)=>b.metadata.creationTimestamp.localeCompare(a.metadata.creationTimestamp))[0];
    if (!pod) return {status:200,body:{logs:'',pod:null}};
    const result=await kubernetes(pods+'/'+encodeURIComponent(pod.metadata.name)+'/log?'+
      new URLSearchParams({container:'odoo',tailLines:'3000',limitBytes:'2000000'}),undefined,'GET',{plainText:true});
    if (result.status!==200) return {status:result.status===400 || result.status===404 ? 409 : 502,
      body:{error:'Odoo logs are temporarily unavailable. The pod may be starting.'}};
    return {status:200,body:{pod:pod.metadata.name,logs:logView(result.data)}};
  }

  let resourcesCache, resourcesPending;
  // Where a client's Production database lives, and its move to an own database (own-database-move.mjs). POST
  // schedules the move for the next nightly window: reason admin (Store button) or seats (included users raised above 15).
  async function managedDatabase(id, input) {
    const record = await managedRecord(id);
    if (record?.data.saasOrderId !== id) return {status:404,body:{error:'Managed subscription unavailable.'}};
    const view = data => ({server:data.sharedDatabase || null, shared:saasSharedServer(data.sharedDatabase), move:ownMoveState(data),
      seatLimit:sharedSeatLimit, nextWindow:nextMoveWindow(Date.now())});
    if (!input) return {status:200,body:view(record.data)};
    if (!saasShared) return {status:409,body:{error:'Shared SaaS databases are not enabled.'}};
    const scheduled = scheduleOwnMove(record.data, input);
    if (scheduled.error) return {status:scheduled.status,body:{error:scheduled.error}};
    if (!scheduled.changed) return {status:200,body:view(record.data)};
    const saved = await saveManaged(record, {[ownMoveKey]:JSON.stringify(scheduled.state)});
    console.log('Own database move: scheduled for', record.data.name, '(' + input.reason + ')', 'at', scheduled.state.windowAt);
    return {status:202,body:view(saved.data)};
  }

  async function managedResources() {
    if (resourcesCache && Date.now()-Date.parse(resourcesCache.checkedAt)<25_000) return resourcesCache;
    resourcesPending ??= (async()=>{
      const projects = (await dynamicProjects()).flatMap(({project,record:{data}})=>{
        const id = data.saasOrderId;
        return id && project===managedProjectSlug(id) && data.saasPhase==='ready' && data.provisioned &&
          !data.deleting && !data.saasRetirement && !subscriptionPaused(data) ? [{id,name:project}] : [];
      });
      return resourcesCache = await saasResourceSnapshot({projects,namespace:config.provisioning?.namespace,
        kubernetes,prometheusUrl:config.prometheusUrl});
    })().finally(()=>{resourcesPending=null;});
    return resourcesPending;
  }

  async function managedOperations(id,section,hours='24') {
    const record=await managedRecord(id);
    if (record?.data.saasOrderId!==id || record.data.saasPhase!=='ready')
      return {status:404,body:{error:'Managed subscription unavailable.'}};
    const pilot=dynamicPilot(record);
    const retirement=JSON.parse(record.data.saasRetirement || 'null');
    if (section==='backups') {
      if (!backups) return {status:503,body:{error:'Backup storage is unavailable.'}};
      return {status:200,body:await backups.subscriptionList(pilot,retirement)};
    }
    if (section==='usage') {
      if (!['1','6','12','24','48','168'].includes(hours))
        return {status:422,body:{error:'Choose a supported usage time range.'}};
      if (retirement?.phase==='retired') return {status:200,body:{metrics:null,state:'retired'}};
      if (!config.prometheusUrl) return {status:503,body:{error:'Usage monitoring is unavailable.'}};
      const metrics=await projectMonitor({prometheusUrl:config.prometheusUrl,environment:pilot.project,hours:Number(hours),
        adminUsage:true,panelTitles:adminUsagePanelTitles});
      if (!metrics.panels.length || metrics.panels.every(panel=>panel.error))
        return {status:503,body:{error:'Usage monitoring is temporarily unavailable.'}};
      return {status:200,body:{metrics,state:subscriptionPaused(record.data)?'stopped':'active'}};
    }
    if (retirement?.phase==='retired') return {status:200,body:{pod:null,logs:'',state:'retired'}};
    if (record.data.deleting || subscriptionPaused(record.data))
      return {status:200,body:{pod:null,logs:'',state:'stopped'}};
    return odooLogs(pilot,true);
  }

  function managedExpiry(months) {
    const date = new Date();
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    date.setUTCDate(Math.min(day,new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));
    return date.toISOString();
  }

  // Demo engine: delete a demo instance outright. No final backup, and the template repository it was
  // built from is never changed or archived (unlike managed SaaS retirement).
  async function removeDemo(id, confirmation) {
    const [status, body] = await locked([managedScope(id)], {label:'deleting the demo'}, async () => {
      const record = await managedRecord(id);
      if (!demoMode || record?.data.saasOrderId !== id) return [404, {error:'Demo unavailable.'}];
      if (confirmation !== record.data.host) return [409, {error:'Type the exact demo hostname to confirm.'}];
      const pilot = dynamicPilot(record);
      if (builds && await builds.hasActive(pilot.project)) return [409, {error:'Wait for the demo build to finish, then retry.'}];
      const live = await kubernetes(workload(pilot));
      if (live.data?.metadata.annotations?.[buildLock]) return [409, {error:'Wait for the demo rollout to finish, then retry.'}];
      const path = projectMaps + '/' + record.metadata.name;
      if (!record.data.deleting) {
        const marked = await catalogRequest(path, {metadata:{resourceVersion:record.metadata.resourceVersion},data:{deleting:'true'}}, 'PATCH');
        if (marked.status !== 200) return [409, {error:'The demo changed. Retry.'}];
      }
      try { await deleteEnvironment(kubernetes, config.provisioning, credentials.cloudflareDnsToken, pilot); }
      catch (error) { console.error('Demo removal', pilot.project + ':', String(error?.message || error).slice(0, 300)); throw error; }
      await projectSubscriptions?.retire(record.data.name);
      const removed = await catalogRequest(path, {preconditions:{uid:record.metadata.uid}}, 'DELETE');
      if (![200,202,404].includes(removed.status)) throw Error('Could not remove the demo record. Retry.');
      return [202, {phase:'removed'}];
    });
    return {status, body};
  }

  // A project creator's grant (never for the owner), or null. Errors fail closed.
  // With self-service sign-up on, every other GitHub account gets the default allowance.
  async function creatorGrant(session) {
    if (!session || ownerSession(session) || !Number.isSafeInteger(session.id)) return null;
    try { return (projectCreators && await projectCreators.get(session.id)) || (selfService && { maxProjects: selfService.maxProjects, selfService: true }); }
    catch (error) { console.error('Project creators:', error.message); return null; }
  }
  // Projects a creator has now (deleted ones free their place); `except` skips a retried name.
  async function creatorUsage(id, except, trialOnly = false) {
    return (await dynamicProjects()).filter(p => p.record.data.createdById === String(id) &&
      !p.record.data.deleting && p.project !== except && (!trialOnly || p.record.data.trial === 'true')).length;
  }
  // Trial → subscription: swap the trial's derived code for a SUB- code (atomic in the code registry, so
  // the trial can never be reopened), then give the project the code's terms. Safe to retry.
  async function upgradeTrial(pilot, input) {
    const record = pilot?.dynamic ? pilot.record : null, d = record?.data;
    if (!d || d.trial !== 'true' || !d.provisioned || d.deleting) return [409, { error: 'Only a free trial project can take a subscription code here.' }];
    const code = typeof input?.code === 'string' ? input.code.trim().toUpperCase() : '';
    if (!/^SUB-[A-F0-9]{24}$/.test(code)) return [400, { error: 'Enter a valid subscription code.' }];
    if (!await projectSubscriptions.upgradeTrial(d.name, d.subscriptionCode, code, d.repositoryId))
      return [400, { error: 'This subscription code is invalid, already used, or reserved for another project.' }];
    const terms = await projectSubscriptions.terms(code), path = projectMaps + '/' + record.metadata.name;
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = await catalogRequest(path);
      if (current.status !== 200) throw new Error('Could not read the project.');
      const expiresAt = extendMonth(current.data.data.expiresAt, Date.now(), terms.months);
      const update = await catalogRequest(path, { metadata: { resourceVersion: current.data.metadata.resourceVersion },
        data: { subscriptionCode: code, trial: null, expiresAt, stagingLimit: String(terms.staging), developmentLimit: String(terms.development) } }, 'PATCH');
      if (update.status === 200) return [200, { expiresAt, staging: terms.staging, development: terms.development }];
      if (update.status !== 409) break;
    }
    return [503, { error: 'The code is reserved for this project but the project could not be updated. Retry with the same code.' }];
  }
  // Free trials running on the platform now: expired trials wait for removal and no longer hold a place.
  async function trialsRunning(except) {
    return (await dynamicProjects()).filter(p => p.record.data.trial === 'true' && !p.record.data.deleting &&
      !expired(p.record.data) && p.project !== except).length;
  }
  // trialCleanup 'delete': remove expired trials whose grace period has passed, one at a time, through the
  // normal Delete Project path (the customer's repository is kept; only the portal webhook is removed).
  async function removeDueTrials(now = Date.now()) {
    if (!selfService || selfService.trialCleanup !== 'delete') return [];
    const removed = [];
    for (const p of await dynamicProjects()) {
      const due = trialRemovalDate(p.record.data, selfService, now);
      if (!due || Date.parse(due) > now || p.record.data.deleting) continue;
      try {
        const [status] = await deleteProject(p.project, p.project);
        if (status === 202) { removed.push(p.project); console.info('Expired trial removal started:', p.project); }
      } catch (error) { console.error('Expired trial removal:', p.project, error.message); }
    }
    return removed;
  }
  if (selfService?.trialCleanup === 'delete' && projectMaps) {
    const sweep = () => removeDueTrials().catch(error => console.error('Expired trial removal:', error.message))
      .finally(() => setTimeout(sweep, 3600000).unref());
    setTimeout(sweep, 600000).unref();
  }
  const trialReleases = () => selfService ? releaseCatalog(config.provisioning).filter(r => selfService.trialEditions.includes(r.edition) && !restrictedRelease(r)) : [];
  // The trial's code is derived, never shown: the same user and name always give the same code.
  const trialCode = (id, name) => 'SUB-' + createHmac('sha256', credentials.projectKey).update('trial:' + id + ':' + name).digest('hex').slice(0, 24).toUpperCase();

  // Owner notifications: projects made by project creators, newest first, each with whether the
  // creator can reach the repository on GitHub yet (an accepted collaborator; a pending invitation
  // does not count). A confirmed "granted" is cached for good, other answers for a minute.
  const creatorAccess = new Map();
  // `refresh` (the creator's "Check again") re-asks GitHub when the last answer is over 10 s old.
  async function creatorGithubAccess(d, refresh = false) {
    if (d.githubAccount === 'user') return { value: 'granted', at: Date.now() };
    const key = d.fullName + '#' + d.createdById;
    let known = creatorAccess.get(key);
    if (!known || known.value !== 'granted' && Date.now() - known.at > (refresh ? 10000 : 60000)) {
      let value = 'unknown';
      if (/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(d.fullName || '') && /^[a-z\d-]{1,39}$/i.test(d.createdBy || '')) {
        try {
          await apiRequest('/repos/' + d.fullName + '/collaborators/' + encodeURIComponent(d.createdBy), await installationToken(d.fullName));
          value = 'granted';
        } catch (error) { if (error.status === 404) value = 'missing'; }
      }
      known = { value, at: Date.now() };
      creatorAccess.set(key, known);
    }
    return known;
  }
  async function creatorNotifications() {
    const created = (await dynamicProjects()).map(p => p.record.data)
      .filter(d => /^[1-9][0-9]*$/.test(d.createdById || '') && typeof d.createdBy === 'string' && !d.retiredHost)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 50);
    const notifications = [];
    for (const d of created) {
      const known = await creatorGithubAccess(d);
      notifications.push({ id: 'project-created:' + d.name + ':' + (d.createdAt || ''), type: 'project-created',
        creator: d.createdBy, project: d.name, repository: d.fullName || null,
        repositoryUrl: d.repository || null, accessUrl: d.repository ? d.repository + '/settings/access' : null,
        createdAt: d.createdAt || null, deleting: Boolean(d.deleting), githubAccess: known.value });
    }
    return notifications;
  }

  // Delete Project, in two parts. The request checks, marks the record (deleting + projectDeletion) and
  // returns at once; the clean-up runs in the background, waits its turn for the provisioning lock instead
  // of failing, and is resumed after a portal restart by the sweep below (every step is safe to repeat).
  const deletionsRunning = new Map();
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms).unref?.());
  async function deleteProject(name, confirmation) {
    if (!slug.test(name) || confirmation !== name) {
      return [400, { error: 'Type the exact project name to confirm deletion.' }];
    }
    const record = (await dynamicProjects()).find(pilot => pilot.project === name)?.record;
    if (!record) return [404, { error: 'This project cannot be deleted from the portal.' }];
    if (record.data.saasOrderId || record.data.saasWorkspaceOrderId) {
      return [409, {error:'SaaS subscriptions are protected from project deletion. Manage the subscription in Store Admin.'}];
    }
    if (record.data.deleting === 'true' && record.data.projectDeletion === 'requested') {
      startDeletion(name);
      return [202, { deleting: name, message: 'This project is already being deleted. It disappears from Projects when it is removed.' }];
    }
    if (builds && await builds.hasActive(name) || imports && await imports.hasActive(name)) return [409, { error: 'Wait for active builds, imports and rollouts to finish before deleting the project.' }];
    const environments = [dynamicPilot(record), ...stagingEnvironments(record.data).map(stage => stagingPilot(dynamicPilot(record), stage))];
    for (const environment of environments) {
      const current = await kubernetes(workload(environment));
      if (current.data?.metadata.annotations?.[buildLock]) return [409, { error: 'Wait for the active rollout or database recovery to finish before deleting the project.' }];
    }
    const marked = await catalogRequest(projectMaps + '/' + record.metadata.name, {
      metadata: { resourceVersion: record.metadata.resourceVersion },
      data: { deleting: 'true', projectDeletion: 'requested' }
    }, 'PATCH');
    if (marked.status !== 200) throw new Error('Could not start deletion. Retry Delete Project.');
    startDeletion(name);
    return [202, { deleting: name, message: 'Deletion started. The project disappears from Projects when it is removed.' }];
  }
  function startDeletion(name) {
    if (deletionsRunning.has(name)) return deletionsRunning.get(name);
    const run = (async () => {
      for (let attempt = 0; attempt < 20; attempt++) {
        try {
          // Waits for this project's own operations only; other projects are never held up.
          const [status, body] = await locked([projectScope(name)], {label:'deleting the project'}, () => finishDeletion(name));
          if (status === 200 || status === 404) return status;
          console.error('Project deletion:', name, body?.error || status);
        } catch (error) { console.error('Project deletion:', name, error.message); }
        await pause(30000);
      }
      return 0;
    })().finally(() => deletionsRunning.delete(name));
    deletionsRunning.set(name, run);
    return run;
  }
  async function finishDeletion(name) {
    const record = (await dynamicProjects()).find(pilot => pilot.project === name)?.record;
    if (!record) return [404, { error: 'Already removed.' }];
    if (record.data.deleting !== 'true' || record.data.saasOrderId || record.data.saasWorkspaceOrderId) return [409, { error: 'This project is not marked for deletion.' }];
    if (builds && await builds.hasActive(name) || imports && await imports.hasActive(name)) return [409, { error: 'Waiting for active builds, imports and rollouts to finish.' }];
    const path = projectMaps + '/' + record.metadata.name;
    const pilot = dynamicPilot(record);
    const stages = stagingEnvironments(record.data).map(stage => stagingPilot(pilot, stage));
    for (const target of [pilot, ...stages]) {
      const live = await kubernetes(workload(target));
      if (live.data?.metadata.annotations?.[buildLock]) return [409, { error: 'Waiting for the active database rollout or recovery to finish.' }];
    }
    const cleanup = target => deleteEnvironment(kubernetes, config.provisioning, credentials.cloudflareDnsToken, target);
    // Serialize environment cleanup to bound API responses and scrub workloads.
    // Staging backups go with their Staging, as Delete Staging does (audit run 4); Production backups are kept.
    // Development instances have no data to keep; listed by label, so a feature switched off later still cleans up.
    for(const instance of await listDevelopmentInstances(kubernetes,pilot.workloadNamespace,pilot.project))await removeDevelopment(pilot,instance.branch);
    for(const stage of stages){await cleanup(stage);if(backups)await backups.removeExcept(stage.project,[]);}
    await cleanup(pilot);
    // The project's own Odoo subscription code goes with it (upgrade-transfer.mjs).
    if (transfers) await transfers.removeContract(pilot.project, { force: true });
    // A customer's repository stays theirs; only the portal's webhook is taken off it (best effort).
    if (record.data.githubAccount === 'user') {
      try { await removeRepositoryHook({ apiRequest, token: await userToken(Number(record.data.githubUserId)),
        repositoryId: record.data.repositoryId, url: config.origin + '/github/repo-webhook' }); }
      catch (error) { console.error('Customer webhook removal:', name, error.status || error.message); }
    }
    await projectSubscriptions.retire(name);
    if (auditLog?.removeProject) await auditLog.removeProject(name);
    const removed = await catalogRequest(path, { preconditions: { uid: record.metadata.uid } }, 'DELETE');
    if (![200, 202, 404].includes(removed.status)) throw new Error('Could not remove the project record.');
    console.info('Project deleted:', name);
    return [200, { deleted: name }];
  }
  // Resume deletions a restart interrupted: only records Delete Project marked (never SaaS retirement or demos).
  async function resumeDeletions() {
    const due = (await dynamicProjects()).filter(p => p.record.data.deleting === 'true' && p.record.data.projectDeletion === 'requested' &&
      !p.record.data.saasOrderId && !p.record.data.saasWorkspaceOrderId);
    return due.map(p => (startDeletion(p.project), p.project));
  }
  if (projectMaps) {
    const sweep = () => resumeDeletions().catch(error => console.error('Project deletion resume:', error.message))
      .finally(() => setTimeout(sweep, 120000).unref());
    setTimeout(sweep, 30000).unref();
  }
  // Existing Envoy-only environments get the current sign-in limit (project-envoy.mjs) shortly after start, then hourly.
  if (projectMaps && config.provisioning?.namespace) {
    const syncLimits = () => syncSignInLimits(kubernetes, config.provisioning.namespace, config.provisioning)
      .then(changed => { if (changed) console.info('Sign-in limit applied to', changed, 'environment(s).'); })
      .catch(error => console.error('Sign-in limit sync:', error.message))
      .finally(() => setTimeout(syncLimits, 3600000).unref());
    setTimeout(syncLimits, 20000).unref();
  }

  async function receivePush(req, send) {
    if (!configured || (!pilots.length && !projectMaps)) {
      return send(503, { error: 'GitHub deployments are unavailable.' });
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) return send(413, { error: 'Webhook payload too large.' });
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    const supplied = req.headers['x-hub-signature-256'];
    const expected = 'sha256=' + createHmac('sha256', credentials.webhookSecret).update(raw).digest('hex');
    if (typeof supplied !== 'string' || !/^sha256=[0-9a-f]{64}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
      return send(401, { error: 'Invalid webhook signature.' });
    }
    if (req.headers['x-github-event'] !== 'push' || demoMode) return send(200, { message: 'Event ignored.' });
    let event;
    try { event = JSON.parse(raw); }
    catch { return send(400, { error: 'Invalid webhook payload.' }); }
    // The owner's installation, or the App on another account the owner works in (github.packageAccounts).
    if ((String(event.installation?.id) !== String(config.installationId) && !ownerAccount(event.repository?.owner?.login)) ||
        typeof event.ref !== 'string' || !/^refs\/heads\/.{1,150}$/.test(event.ref) ||
        !/^[0-9a-f]{40}$/.test(event.after)) return send(200, { message: 'Push ignored.' });
    if(event.deleted){
      const pilot=(await dynamicProjects()).find(p=>p.record.data.repositoryId===String(event.repository?.id)&&!p.record.data.deleting);
      if(!pilot||event.ref==='refs/heads/'+pilot.record.data.branch)return send(200,{message:'Protected or unlinked branch deletion ignored.'});
      return send(202,await branchCleanup.request(pilot,event.ref.slice(11),{source:'github',delivery:req.headers['x-github-delivery']||event.before}));
    }
    return deployPush(event, send);
  }

  // Records a customer repository's current name and URL from GitHub (by ID). Returns the updated record.
  async function followRepository(pilot) {
    const d = pilot.record.data, token = await userToken(Number(d.githubUserId));
    const repo = token && await repositoryById({ apiRequest, token, repositoryId: d.repositoryId });
    if (!repo || String(repo.id) !== d.repositoryId || repo.full_name === d.fullName) return null;
    const path = projectMaps + '/' + pilot.record.metadata.name;
    const update = await catalogRequest(path, { metadata: { resourceVersion: pilot.record.metadata.resourceVersion },
      data: { fullName: repo.full_name, repository: repo.html_url, previousFullName: d.fullName } }, 'PATCH');
    if (update.status !== 200) return null;
    console.info('Customer repository renamed:', d.name, d.fullName, '->', repo.full_name);
    return update.data;
  }

  // Push webhook on a customer's repository. The secret is per repository, and a repository admin can
  // reset it, so only fields checked here reach deployPush and the project is fixed by repository ID.
  async function repositoryWebhook(req, send) {
    if (!customerRepos) return send(404, { error: 'Page unavailable.' });
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) return send(413, { error: 'Webhook payload too large.' });
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    let event;
    try { event = JSON.parse(raw); } catch { return send(400, { error: 'Invalid webhook payload.' }); }
    const id = String(event?.repository?.id ?? '');
    if (!/^[1-9][0-9]{0,19}$/.test(id)) return send(400, { error: 'Invalid webhook payload.' });
    const supplied = req.headers['x-hub-signature-256'];
    const expected = 'sha256=' + createHmac('sha256', repositoryHookSecret(credentials.projectKey, id)).update(raw).digest('hex');
    if (typeof supplied !== 'string' || !/^sha256=[0-9a-f]{64}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return send(401, { error: 'Invalid webhook signature.' });
    if (req.headers['x-github-event'] !== 'push') return send(200, { message: 'Event ignored.' });
    const pilot = (await dynamicProjects()).find(p => p.record.data.githubAccount === 'user' && p.record.data.repositoryId === id &&
      p.record.data.provisioned && !p.record.data.deleting);
    if (!pilot || typeof event.ref !== 'string' || !/^refs\/heads\/.{1,150}$/.test(event.ref) || !/^[0-9a-f]{40}$/.test(event.after))
      return send(200, { message: 'Push ignored.' });
    if (event.deleted === true) {
      if (event.ref === 'refs/heads/' + pilot.record.data.branch) return send(200, { message: 'Protected or unlinked branch deletion ignored.' });
      return send(202, await branchCleanup.request(pilot, event.ref.slice(11), { source: 'github', delivery: String(req.headers['x-github-delivery'] || event.before) }));
    }
    // A renamed or transferred repository keeps its ID: confirm the new name with GitHub (never from the
    // payload, whose secret the repository admin can reset) and record it before building.
    if (String(event.repository?.full_name || '').toLowerCase() !== String(pilot.record.data.fullName).toLowerCase()) {
      const moved = await followRepository(pilot);
      if (moved) pilot.record = moved;
    }
    const text = (value, max) => String(value ?? '').slice(0, max);
    const author = value => ({ username: text(value?.username, 100), name: text(value?.name, 100) });
    return deployPush({ repository: { id: Number(id), full_name: pilot.record.data.fullName }, ref: event.ref, after: event.after,
      before: /^[0-9a-f]{40}$/.test(event.before || '') ? event.before : undefined, forced: event.forced === true, created: event.created === true,
      head_commit: { message: text(event.head_commit?.message, 300), author: author(event.head_commit?.author) }, pusher: { name: text(event.pusher?.name, 100) },
      commits: (Array.isArray(event.commits) ? event.commits : []).slice(-100).map(c => ({ id: text(c?.id, 40), message: text(c?.message, 300),
        timestamp: text(c?.timestamp, 40), author: author(c?.author) })) }, send);
  }

  async function deployPush(event, send) {
    let pilot = pilots.find(candidate => event.repository?.full_name?.toLowerCase() ===
      (config.owner + '/' + candidate.project).toLowerCase()) ||
      (await dynamicProjects()).find(candidate => candidate.record.data.provisioned && !candidate.record.data.deleting && !candidate.record.data.saasRetirement &&
        candidate.record.data.repositoryId === String(event.repository?.id));
    if (!pilot) return send(200, { message: 'Push ignored.' });
    if (pilot.dynamic) {
      if (pilot.record.data.saasOrderId && pilot.record.data.saasPhase !== 'ready')
        return send(200, {message:'Initial managed release is pinned.'});
      const stage = stagingEnvironments(pilot.record.data)
        .find(item => event.ref === 'refs/heads/' + item.branch);
      if (stage?.deleting) return send(200, {message: 'Staging deletion in progress.'});
      if (stage) pilot = stagingPilot(pilot, stage);
    }
    const state = await project(pilot);
    if (!state?.data.repositoryId || String(event.repository.id) !== state.data.repositoryId ||
        (!pilot.dynamic && event.ref !== 'refs/heads/' + state.data.branch)) return send(200, { message: 'Push ignored.' });
    const sha = event.after;
    const deployment = workload(pilot);
    // Reserved Staging may not have a Deployment yet. Persist verified pushes
    // durably; the worker waits for configuration and never treats them as Dev.
    if (pilot.stagingPending) {
      if (!config.provisioning.buildsEnabled) return send(503, {error: 'Staging provisioning is incomplete. Retry after provisioning finishes.'});
      return send(202, await builds.enqueue(pilot, event));
    }
    const live = await kubernetes(deployment);
    if (live.status !== 200) throw new Error('Pilot workload is unavailable.');
    if (pilot.dynamic && config.provisioning.buildsEnabled) {
      const development = event.ref !== 'refs/heads/' + state.data.branch;
      // Branch Settings "Do nothing" (Odoo.sh): the push stays in History; Rebuild still builds it by hand.
      if (development && !pilot.parentStateName && !/^0+$/.test(event.after || '') &&
          effectiveDevelopmentSettings(state.data, event.ref.slice('refs/heads/'.length)).onCommit === 'none')
        return send(200, { message: 'Branch Settings: new commits on this branch do not start a build.' });
      const refused = development && await developmentLimitReached(pilot, event);
      if (refused) return send(202, await builds.refuse(pilot, event, refused));
      // A push to the new Production branch while its branch change runs carries the change (90-day backup, no live path).
      const change = !development && !pilot.parentStateName && changeRunning(state.data) && productionChange(state.data);
      return send(202, await builds.enqueue(pilot, event, live.data, development, change && 'refs/heads/' + change.to === event.ref ? {branchChange: change} : {}));
    }
    if (pilot.dynamic && (live.data.spec.template.metadata.annotations?.['hmlab.io/build-id'] ||
        !live.data.spec.template.spec.volumes.some(volume => volume.name === 'custom-addon'))) {
      return send(503, { error: 'The build worker is disabled. Re-enable it before deploying this project.' });
    }
    if (live.data.spec.template.metadata.annotations?.['hmlab.io/git-revision'] === sha) {
      return send(200, { message: 'Commit already deployed.' });
    }
    const access = await installationToken(state.data.fullName);
    const repo = '/repos/' + (state.data.fullName || config.owner + '/' + pilot.project);
    const head = await apiRequest(repo + '/branches/' + encodeURIComponent(state.data.branch), access);
    if (head.commit.sha !== sha) return send(200, { message: 'A newer branch head exists.' });
    if (pilot.addon) {
      const addon = '/contents/addons/hmlab_build_probe';
      const entries = await apiRequest(repo + addon + '?ref=' + sha, access);
      const names = ['__init__.py', '__manifest__.py', 'probe.xml'];
      if (!Array.isArray(entries) || entries.length !== names.length ||
          names.some(name => !entries.some(entry => entry.type === 'file' && entry.name === name && entry.size <= 16384))) {
        return send(422, { error: 'The pilot addon must have __init__.py, __manifest__.py and probe.xml, up to 16 KiB each.' });
      }
      const files = await Promise.all(names.map(async name => {
        const file = await apiRequest(repo + addon + '/' + name + '?ref=' + sha, access);
        if (file.encoding !== 'base64' || file.size > 16384) throw new Error('Unsupported addon file.');
        return [name, Buffer.from(file.content, 'base64').toString('utf8')];
      }));
      if (pilot.dynamic && files.find(([name]) => name === '__init__.py')[1].trim()) {
        return send(422, { error: 'The project build probe must use an empty __init__.py.' });
      }
      const name = 'odoo-addon-' + (pilot.dynamic ? pilot.project + '-' : '') + sha;
      const maps = '/api/v1/namespaces/' + pilot.workloadNamespace + '/configmaps';
      const artifact = await kubernetes(maps, {
        apiVersion: 'v1', kind: 'ConfigMap', metadata: { name, ...(pilot.dynamic && { labels: { 'hmlab.io/project': pilot.project } }) },
        immutable: true, data: Object.fromEntries(files)
      });
      if (![201, 409].includes(artifact.status)) throw new Error('Could not package the addon build.');
      const volumes = live.data.spec.template.spec.volumes.map(volume =>
        volume.name === 'custom-addon' ? { ...volume, configMap: { name } } : volume);
      let suspended = false;
      if (pilot.dynamic) {
        const latest = await catalogRequest(projectMaps + '/' + (pilot.parentStateName || pilot.stateName));
        if (latest.status !== 200) throw new Error('Could not confirm the project subscription.');
        if (latest.data.data.deleting) return send(200, { message: 'Project deletion in progress.' });
        suspended = subscriptionPaused(latest.data.data);
      }
      const result = await kubernetes(deployment, {
        metadata: { resourceVersion: live.data.metadata.resourceVersion,
          ...(pilot.dynamic && { annotations: { [pausedAnnotation]: suspended ? 'true' : null } }) },
        spec: { replicas: suspended ? 0 : 1, template: { metadata: { annotations: {
          'hmlab.io/git-revision': sha,
          'hmlab.io/git-message': (event.head_commit?.message || 'Addon build').slice(0, 300)
        } }, spec: { volumes } } }
      }, 'PATCH');
      if (result.status === 409) {
        const latest = await kubernetes(deployment);
        if (latest.data?.spec?.template.metadata.annotations?.['hmlab.io/git-revision'] === sha) {
          return send(200, { message: 'Commit already deployed.' });
        }
      }
      if (result.status !== 200) throw new Error('Could not deploy the addon build. Redeliver the push.');
      return send(200, { message: 'Addon build queued.', commit: sha });
    }
    const file = await apiRequest(repo + '/contents/odoo-image.txt?ref=' + sha, access);
    const image = file.encoding === 'base64' && Buffer.from(file.content, 'base64').toString('utf8').trim();
    if (!image || !/^docker\.io\/library\/odoo@sha256:[a-f0-9]{64}$/.test(image)) {
      return send(422, { error: 'odoo-image.txt must contain an official Odoo image pinned by digest.' });
    }
    const containers = live.data.spec.template.spec.containers;
    const odoo = containers.find(container => container.name === 'odoo');
    if (!odoo) throw new Error('Pilot workload is missing its Odoo container.');
    odoo.image = image;
    const initContainers = live.data.spec.template.spec.initContainers;
    const init = initContainers?.find(container => container.name === 'odoo-init');
    if (init) init.image = image;
    const result = await kubernetes(deployment, {
      metadata: { resourceVersion: live.data.metadata.resourceVersion },
      spec: { replicas: Math.max(1, live.data.spec.replicas ?? 1), template: {
        metadata: { annotations: { 'hmlab.io/git-revision': sha } },
        spec: { containers, ...(initContainers && { initContainers }) }
      } }
    }, 'PATCH');
    if (result.status !== 200) throw new Error('Could not update the pilot workload. Redeliver the push after checking rollout status.');
    return send(200, { message: 'Odoo deployment requested.', commit: sha });
  }

  const workload = pilot => '/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + pilot.workloadDeployment;

  async function renameProduction(projectName, name) {
    if (!slug.test(name || '') || name.startsWith('saas-') || stagingResourceName.test(name) || reservedNames.has(name)) {
      return [422, { error: 'Choose an available name of up to 30 lowercase letters, numbers, and hyphens.' }];
    }
    const projects = await dynamicProjects();
    const pilot = projects.find(item => item.project === projectName);
    if (!pilot || !(await describePilot(pilot)).ready) {
      return [409, { error: 'A ready production deployment is required.' }];
    }
    if (pilot.record.data.saasOrderId) return [409, {error:'The Store uses this project’s canonical hostname.'}];
    const host = name + pilot.host.slice(pilot.host.indexOf('.'));
    if (host === pilot.host) return [200, { host }];
    if (projects.some(item => item.project !== projectName && (item.project === name || item.host === host))) {
      return [409, { error: 'This project name is already reserved.' }];
    }
    const routesPath = '/apis/gateway.networking.k8s.io/v1/namespaces/' + pilot.workloadNamespace + '/httproutes';
    const [routes, live] = await Promise.all([kubernetes(routesPath), kubernetes(workload(pilot))]);
    if (live.data?.metadata.annotations?.[buildLock]) return [409, { error: 'Wait for the active rollout before changing the hostname.' }];
    if (routes.status !== 200 || live.status !== 200) throw new Error('Could not inspect the production route and deployment.');
    const route = routes.data.items.find(item => item.metadata.name === pilot.workloadDeployment);
    if (!route?.spec.hostnames?.includes(pilot.host) || routes.data.items.some(item =>
      item !== route && item.spec.hostnames?.includes(host))) {
      return [409, { error: 'The production route is unavailable or the hostname is already in use.' }];
    }
    const ownedRoutes=proxyMode(route)==='envoy-only' ? await environmentRoutes(kubernetes,pilot.workloadNamespace,pilot.project) : [route];
    if(ownedRoutes.some(r=>JSON.stringify(r.spec.hostnames)!==JSON.stringify(route.spec.hostnames)))return [409,{error:'Environment hostname routing needs repair before renaming.'}];
    const expectedByName=new Map(ownedRoutes.map(r=>[r.metadata.name,r.spec.hostnames]));
    const routePath = routesPath + '/' + route.metadata.name;
    const containers = live.data.spec.template.spec.containers;
    const connectHost = containers.find(item => item.name === 'odoo')?.env?.find(item => item.name === 'HMLAB_CONNECT_HOST');
    if (connectHost?.value !== pilot.host) return [409, { error: 'The production Connect hostname needs repair before renaming.' }];
    let expectedHosts = route.spec.hostnames;
    let changedRoute = false;
    let changedDeployment = false;
    const setHosts = async hostnames => {
      for(const owned of ownedRoutes){
        const path=routesPath+'/'+owned.metadata.name;
        const current=await kubernetes(path);
        if(current.status!==200||current.data.metadata.uid!==owned.metadata.uid||JSON.stringify(current.data.spec.hostnames)!==JSON.stringify(expectedByName.get(owned.metadata.name)))throw Error('The production route changed. Retry the rename.');
        const result=await kubernetes(path,{metadata:{resourceVersion:current.data.metadata.resourceVersion},spec:{hostnames}},'PATCH');
        if(result.status!==200)throw Error('The production route changed. Retry the rename.');
        expectedByName.set(owned.metadata.name,result.data.spec.hostnames);changedRoute=true;
      }
      expectedHosts=hostnames;
    };
    const dns = config.provisioning.cloudflareDns;
    try {
      await ensureProjectDns(dns, credentials.cloudflareDnsToken, host);
      await setHosts([...new Set([...route.spec.hostnames, host])]);
      let verified = false;
      for (let attempt = 0; attempt < 5 && !verified; attempt++) {
        // Cloudflare has confirmed the record, but the cluster resolver may still cache NXDOMAIN.
        // Keep the new hostname as both the TLS identity and the HTTP routing host.
        verified = await new Promise(resolve => {
          const probe = httpsRequest({
            hostname: dns?.address || host, servername: host, path: '/web/login',
            headers: { Host: host }, signal: AbortSignal.timeout(3000)
          }, response => {
            response.resume();
            resolve(response.statusCode === 200);
          });
          probe.on('error', () => resolve(false));
          probe.end();
        });
        if (!verified) await new Promise(resolve => setTimeout(resolve, 1000));
      }
      if (!verified) throw new Error('Could not verify the new HTTPS address. Check DNS, Gateway routing, and certificate coverage, then retry.');
      connectHost.value = host;
      const changed = await kubernetes(workload(pilot), {
        metadata: { resourceVersion: live.data.metadata.resourceVersion },
        spec: { template: { spec: { containers } } }
      }, 'PATCH');
      if (changed.status !== 200) throw new Error('The Odoo deployment changed. Retry the rename.');
      changedDeployment = true;
      await setHosts([host, ...route.spec.hostnames.filter(value => value !== pilot.host && value !== host)]);
      const saved = await catalogRequest(projectMaps + '/' + pilot.stateName, {
        metadata: { resourceVersion: pilot.record.metadata.resourceVersion }, data: { host }
      }, 'PATCH');
      if (saved.status !== 200) throw new Error('The project record changed. Retry the rename.');
    } catch (error) {
      if (changedDeployment) {
        const current = await kubernetes(workload(pilot));
        const rollback = current.data?.spec.template.spec.containers;
        const entry = rollback?.find(item => item.name === 'odoo')?.env?.find(item => item.name === 'HMLAB_CONNECT_HOST');
        if (entry?.value === host) {
          entry.value = pilot.host;
          const result = await kubernetes(workload(pilot), {
            metadata: { resourceVersion: current.data.metadata.resourceVersion },
            spec: { template: { spec: { containers: rollback } } }
          }, 'PATCH');
          if (result.status !== 200) console.error('Could not restore the previous Connect hostname for', projectName);
        }
      }
      if (changedRoute) await setHosts(route.spec.hostnames).catch(rollback => console.error(rollback.message));
      throw error;
    }
    try {
      await deleteProjectDns(dns, credentials.cloudflareDnsToken, pilot.host);
    } catch (error) {
      console.error(error.message);
      return [200, { host, warning: 'The new URL is saved. The old DNS record could not be removed.' }];
    }
    return [200, { host }];
  }

  // Dynamic projects sign with the key stored in their own Secret, which Odoo also reads.
  const odooConnectUsers = connectUsers({ kubernetes, probe: connectProbe });
  const readStagingMails = stagingMails({ kubernetes });
  const readStorage = storageBreakdown({ kubernetes });
  const connectAvailable = pilot => pilot.dynamic ? true : Boolean(pilot.addon ? credentials.connectKey : credentials.pilotConnectKey);
  const connectKey = async pilot => pilot.dynamic ?
    readTenantSecret(kubernetes, pilot.workloadNamespace, pilot.project, 'signing-key') :
    pilot.addon ? credentials.connectKey : credentials.pilotConnectKey;

  // Settings → Odoo Workers: the limits the Production deployment runs with (null = Odoo defaults)
  // and a starting point that fits its pod memory limit.
  function workerLimitView(deployment) {
    const odoo = deployment.spec.template.spec.containers.find(container => container.name === 'odoo');
    const args = odoo?.args || [];
    const sizing = { workers: Math.max(2, Number(args.find(arg => arg.startsWith('--workers='))?.split('=')[1]) || 0),
      cronThreads: cronThreadsOf(args), podMemoryMiB: memoryLimitMiB(odoo) };
    return { workerLimits: readWorkerLimits(args), workerLimitDefaults: suggestedWorkerLimits(sizing),
      podMemoryMiB: sizing.podMemoryMiB, cronThreads: sizing.cronThreads };
  }

  // Project Settings → Production size (production-size.mjs): what the Production Odoo container and its
  // two disks run with, the worker's free memory and growable space, and whether the plan owns the size.
  async function productionSize(pilot) {
    const ns = pilot.workloadNamespace, core = '/api/v1/namespaces/' + ns, settings = config.provisioning;
    const live = await kubernetes(workload(pilot));
    const deployment = live.data, odoo = deployment?.spec?.template?.spec?.containers?.find(c => c.name === 'odoo');
    if (live.status !== 200 || !odoo) return null;
    const node = deployment.spec.template.spec.nodeSelector?.['kubernetes.io/hostname'] || null;
    const [nodeInfo, pods, capacities, storageClasses, cluster] = await Promise.all([
      node ? kubernetes('/api/v1/nodes/' + node) : null,
      node ? kubernetes('/api/v1/pods?' + new URLSearchParams({ fieldSelector: 'spec.nodeName=' + node })) : null,
      kubernetes('/apis/storage.k8s.io/v1/csistoragecapacities'),
      kubernetes('/apis/storage.k8s.io/v1/storageclasses'),
      kubernetes('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' + pilot.project + '-db')]);
    // Recreate strategy: this deployment's own pod stops first, so its request is free for the new one.
    let freeMemoryBytes = null;
    if (nodeInfo?.status === 200 && pods?.status === 200) {
      const others = pods.data.items.filter(p => !['Succeeded', 'Failed'].includes(p.status?.phase) &&
        !(p.metadata.labels?.['hmlab.io/project'] === pilot.project && p.spec.containers.some(c => c.name === 'odoo')));
      freeMemoryBytes = quantity(nodeInfo.data.status.allocatable.memory) - others.reduce((sum, p) => sum + podRequest(p, 'memory'), 0);
    }
    const capacityItems = capacities.status === 200 ? capacities.data.items : [];
    const classItems = storageClasses.status === 200 ? storageClasses.data.items : [];
    const disks = [];
    for (const [id, label, claim] of [['database', 'database disk', cluster.data?.status?.currentPrimary], ['rollback', 'rollback disk', pilot.project + '-build-backups']]) {
      if (!claim) continue;
      const pvc = await kubernetes(core + '/persistentvolumeclaims/' + claim);
      if (pvc.status !== 200) continue;
      const pv = pvc.data.spec.volumeName ? (await kubernetes('/api/v1/persistentvolumes/' + pvc.data.spec.volumeName)).data : null;
      disks.push({ id, label, claim, node: volumeNode(pv), growable: expandableVolume(pv, classItems),
        sizeBytes: quantity(pvc.data.status?.capacity?.storage || pvc.data.spec.resources.requests.storage), freeBytes: pv ? growthRoom(pv, capacityItems) : null });
    }
    let used = new Map();
    if (config.prometheusUrl && disks.length) {
      try {
        const url = new URL('/api/v1/query', config.prometheusUrl);
        url.searchParams.set('query', 'max by (persistentvolumeclaim) (kubelet_volume_stats_used_bytes{namespace=' + JSON.stringify(ns) +
          ',persistentvolumeclaim=~' + JSON.stringify(disks.map(d => d.claim).join('|')) + '})');
        const body = await (await fetch(url, { signal: AbortSignal.timeout(4000) })).json();
        used = new Map(body.data.result.map(r => [r.metric.persistentvolumeclaim, Number(r.value[1])]));
      } catch { /* usage is optional */ }
    }
    return { deployment, odoo, cluster: cluster.data, node, freeMemoryBytes, disks,
      view: { size: currentSize(odoo), presets: sizePresets.map(({ id, label, cpu, memoryMiB }) => ({ id, label, cpu, memoryMiB })),
        node, freeMemoryMiB: freeMemoryBytes === null ? null : Math.floor(freeMemoryBytes / 2 ** 20),
        readOnly: Boolean(pilot.record.data.saasOrderId || pilot.record.data.saasWorkspaceOrderId),
        disks: disks.map(d => ({ id: d.id, label: d.label, sizeGiB: gib(d.sizeBytes), usedBytes: used.get(d.claim) ?? null,
          growable: d.growable, node: d.node, freeGiB: d.freeBytes === null || d.freeBytes === Infinity ? null : Math.floor(d.freeBytes / 2 ** 30),
          networkStorage: d.freeBytes === Infinity })) } };
  }

  async function describePilot(pilot, canMonitor) {
    const state = await project(pilot);
    const deployment = state?.data.repository ? (await kubernetes(workload(pilot))).data : null;
    const template = deployment?.spec?.template.metadata.annotations;
    const stages = pilot.dynamic && !pilot.parentStateName ? stagingEnvironments(pilot.record.data) : [];
    return {
      canShell: Boolean(canMonitor && config.provisioning?.shellEnabled && pilot.dynamic && state?.data.provisioned),
      canMonitor: Boolean(canMonitor && config.prometheusUrl && pilot.dynamic && state?.data.provisioned),
      canDelete: Boolean(pilot.dynamic && !pilot.parentStateName && !state?.data.saasOrderId && !state?.data.saasWorkspaceOrderId),
      // Staging and Development branches may be deleted on every portal project, SaaS subscriptions included (the
      // subscription itself, and Production, are removed only through the Store). The server checks each request.
      canDeleteBranches: Boolean(pilot.dynamic && !pilot.parentStateName && !demoMode),
      sftpAccessSettings: Boolean(pilot.dynamic && !pilot.parentStateName &&
        config.provisioning?.backups?.sftp?.enabled && config.provisioning.backups.sftp.projectAccess),
      httpWorkers: canMonitor && pilot.dynamic && !pilot.parentStateName && deployment?.spec
        ? Number(deployment.spec.template.spec.containers.find(container => container.name === 'odoo')
          ?.args?.find(arg => arg.startsWith('--workers='))?.split('=')[1] ?? 0) : null,
      ...(canMonitor && pilot.dynamic && !pilot.parentStateName && deployment?.spec && workerLimitView(deployment)),
      developmentModulePolicy: state?.data.developmentModulePolicy || 'all',
      developmentModules: JSON.parse(state?.data.developmentModules || '[]'),
      developmentDemoData: state?.data.developmentDemoData !== 'false',
      // Branch Settings (development-settings.mjs): the project defaults and the branches with their own copy.
      ...(() => { const d = projectDevelopmentDefaults(state?.data);
        return { developmentOnCommit: d.onCommit, developmentTests: d.tests, developmentTestTags: d.testTags,
          developmentBranchSettings: pilot.parentStateName ? {} : branchDevelopmentSettings(state?.data) }; })(),
      // Odoo version per Development branch (branch-releases.mjs): the versions a branch may choose, and the branches that did.
      ...(!pilot.parentStateName && pilot.dynamic && developmentEligible(state?.data) ? { releaseChoices: choosableReleases(config.provisioning, state.data).map(({ id, version }) => ({ id, version })),
        branchReleases: Object.fromEntries(Object.keys(branchReleases(state.data)).map(name => [name, developmentRelease(config.provisioning, state.data, name)])
          .filter(([, chosen]) => chosen.own).map(([name, chosen]) => [name, { id: chosen.release.id, version: chosen.release.version }])) } : {}),
      ...(pilot.parentStateName && !pilot.stagingPending ? idleStatus(deployment, (await latestBuilds()).get(pilot.project), idleDays) : {}),
      building: Boolean(deployment?.metadata.annotations?.[buildLock]),
      deleting: Boolean(pilot.record?.data.deleting),
      branchDeletions: pilot.parentStateName ? [] : branchDeletions(pilot.record.data),
      // Change Production branch (production-branch.mjs): the running or recently finished change, and whether it is offered.
      productionChange: pilot.dynamic && !pilot.parentStateName ? changeView(state?.data) : null,
      canChangeProduction: Boolean(pilot.dynamic && !pilot.parentStateName && state?.data.provisioned && !pilot.record?.data.deleting && !subscriptionPaused(state.data) &&
        !state.data.saasOrderId && !state.data.saasWorkspaceOrderId && state.data.saasDemo !== 'true' && config.provisioning?.buildsEnabled &&
        config.provisioning.backups?.enabled && config.provisioning.backups.preUpdateBackup !== false),
      canForkStaging: Boolean((!state?.data.saasRestore || state.data.saasPhase==='ready') && !pilot.record?.data.deleting && pilot.dynamic && !pilot.parentStateName && state.data.provisioned && !subscriptionPaused(state.data)),
      staging: await Promise.all(stages.map(stage => describePilot(stagingPilot(pilot, stage), canMonitor))),
      // Live Development instances by branch (Odoo.sh style): address, readiness and the commit they run.
      development: pilot.dynamic && !pilot.parentStateName && state?.data.provisioned ? (await developmentInstances(pilot).catch(error => {
        console.error('Development instances:', pilot.project, error.message); return []; }))
        .map(instance => ({ ...developmentView(instance, developmentPilot(pilot, instance.branch, config.provisioning).host,
          developmentSettings(config.provisioning).lifetimeDays),
          odooVersion: branchVersion(config.provisioning, state.data, instance.branch, 'development'),
          connect: true, canShell: Boolean(canMonitor && config.provisioning?.shellEnabled), canLogs: Boolean(canMonitor) })) : [],
      odooVersion: state?.data.odooVersion || '20.0', odooEdition: state?.data.odooEdition || 'Community',
      name: pilot.project, repository: state?.data.repository || null, branch: state?.data.branch || 'main',
      displayName: pilot.dynamic && !pilot.parentStateName ? (state.data.displayName || pilot.host?.split('.')[0] || pilot.project) : pilot.project,
      saasManaged: Boolean(state?.data.saasOrderId || state?.data.saasWorkspaceOrderId),
      host: pilot.host || pilot.project + '.' + config.origin.split('.').slice(1).join('.'),
      revision: template?.['hmlab.io/git-revision'] || null,
      message: template?.['hmlab.io/git-message'] || null,
      expiresAt: state?.data.expiresAt || null,
      expired: expired(state?.data),
      trial: state?.data.trial === 'true',
      trialRemovesAt: trialRemovalDate(state?.data, selfService),
      provisioning: Boolean(pilot.dynamic && !state.data.provisioned),
      connect: Boolean(pilot.host && connectAvailable(pilot)),
      ready: Boolean(!deployment?.metadata.annotations?.[buildLock] && !pilot.record?.data.deleting && !subscriptionPaused(state?.data) && deployment?.spec?.replicas && deployment.status?.availableReplicas === deployment.spec.replicas && deployment.status.updatedReplicas === deployment.spec.replicas &&
        deployment.status.observedGeneration === deployment.metadata.generation)
    };
  }

  const sessionFor = req => {
    const session = configured && unpack(req, SESSION_COOKIE);
    return session && typeof session.login==='string' && revocations.valid(session) && (Number.isSafeInteger(session.id) || config.allowedUsers.some(login=>login.toLowerCase()===session.login.toLowerCase())) ? session : null;
  };
  // The platform owner is matched by immutable GitHub account id when github.ownerId is set (finding M1):
  // GitHub logins can be renamed and re-registered by someone else. Without ownerId the login is used.
  const mergedCommits=mergeCache();
  const ownerSession=session=>Boolean(session && (ownerId ? session.id===ownerId : session.login?.toLowerCase()===config.owner.toLowerCase()));
  async function accessProject(session,name){
    if(!session||!name)return {role:null,pilot:null};
    const pilot=pilots.find(p=>p.project===name)||(await dynamicProjects()).find(p=>p.project===name);
    if(!pilot)return {role:null,pilot:null};
    const state=await project(pilot);
    return {pilot,role:projectRole(session,ownerSession,state?.data)};
  }
  const userSearchCache=new Map();
  let searchWindow=Date.now(),searchCount=0;
  async function collaborators(req,url,pilot,session){
    const state=await project(pilot),data=state?.data;
    if(!data||!pilot.dynamic||pilot.parentStateName){const e=Error('Collaborators require a project created through the portal.');e.status=404;throw e;}
    const list=grants(data);
    if(url.pathname==='/api/github-users'){
      if(req.method!=='GET')return [405,{error:'Read-only search endpoint.'}];
      const q=(url.searchParams.get('q')||'').trim();
      if(!/^[a-z\d-]{3,39}$/i.test(q))return [200,{users:[]}];
      const key=q.toLowerCase(),old=userSearchCache.get(key);
      if(old&&Date.now()-old.at<60000)return [200,old.result];
      if(Date.now()-searchWindow>=60000){searchWindow=Date.now();searchCount=0;}
      if(++searchCount>20)return [429,{error:'GitHub search is busy. Wait a minute and try again.'}];
      // Public account lookup requires no new repository permissions.
      const result=await apiRequest('/search/users?'+new URLSearchParams({q:q+' in:login type:user',per_page:'10'}),await installationToken());
      const users=(result.items||[]).filter(u=>u.type==='User').map(publicProfile);
      const body={users};userSearchCache.set(key,{at:Date.now(),result:body});if(userSearchCache.size>100)userSearchCache.delete(userSearchCache.keys().next().value);
      return [200,body];
    }
    const view=()=>({owner:config.owner,version:state.metadata.resourceVersion,collaborators:list});
    const isOwnerProfile=profile=>ownerSession(profile);
    if(req.method==='GET')return [200,view()];
    if(!['POST','PATCH','DELETE'].includes(req.method))return [405,{error:'Method not allowed.'}];
    if(req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1')return [403,{error:'Invalid collaborator request.'}];
    let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>4096)return [413,{error:'Request too large.'}];}
    let input;try{input=JSON.parse(raw);}catch{return [400,{error:'Invalid request.'}];}
    if(!input||typeof input!=='object'||Array.isArray(input))return [400,{error:'Invalid request.'}];
    req.hmlabAuditInput={login:typeof input.login==='string'?input.login:list.find(g=>g.id===input.id)?.login,role:input.role};
    if(input.version!==state.metadata.resourceVersion)return [409,{error:'Collaborators changed. Reload the list before saving.'}];
    if(!Number.isSafeInteger(input.id)||input.id<=0)return [400,{error:'Select a GitHub account.'}];
    const index=list.findIndex(g=>g.id===input.id);
    if(req.method==='DELETE'){
      if(index<0)return [404,{error:'Collaborator not found.'}];
      if(isOwnerProfile(list[index]))return [403,{error:'The platform owner cannot be removed.'}];
      list.splice(index,1);
    }else{
      if(!['admin','developer'].includes(input.role)||! /^[a-z\d-]{1,39}$/i.test(input.login||''))return [400,{error:'Select Admin or Developer and a GitHub account.'}];
      const profile=publicProfile(await apiRequest('/users/'+encodeURIComponent(input.login),await installationToken()));
      if(profile.id!==input.id)return [409,{error:'GitHub account identity changed. Search again.'}];
      if(isOwnerProfile(profile))return [403,{error:'The platform owner already has full access.'}];
      if(req.method==='POST'&&index>=0)return [409,{error:'This collaborator already has access.'}];
      if(req.method==='PATCH'&&index<0)return [404,{error:'Collaborator not found.'}];
      if(index<0&&list.length>=100)return [409,{error:'Project collaborator limit reached.'}];
      const grant={...profile,role:input.role,updatedAt:new Date().toISOString(),updatedBy:session.login};
      if(index<0)list.push(grant);else list[index]=grant;
    }
    const result=await catalogRequest(projectMaps+'/'+state.metadata.name,{metadata:{resourceVersion:state.metadata.resourceVersion},data:{collaborators:JSON.stringify(list)}},'PATCH');
    if(result.status===409)return [409,{error:'Collaborators changed. Reload the list before saving.'}];
    if(result.status!==200)throw Error('Could not save collaborator access. Reload to check the result.');
    return [200,{owner:config.owner,version:result.data.metadata.resourceVersion,collaborators:list}];
  }


  // `backups` is created below; the pre-update backup only runs after startup, once both exist.
  const builds = buildPipeline({ kubernetes, config, installationToken, apiRequest,
    // A build step waits while its own environment (or whole project) is being changed, then resumes.
    guard: async (state, step) => {
      const result = await locks.tryRun([envScope(state.project, state.branch)], step, {label:'running a build step', quiet:true});
      return result.ran ? result.value : { deferred: true };
    },
    backupTemplate: async (pilot, type, comment) => backups ? backups.template(pilot, type, comment) : null,
    // A Development build whose checks passed: provision its instance (Service, route, DNS name, Connect secret and
    // an empty Deployment the build fills in). SaaS subscriptions and demos keep check-only Development builds.
    startDevelopment: async (state, parent) => {
      if (!developmentEligible(parent.record.data) || parent.reservedStaging) return null;
      const target = developmentPilot(parent, state.branch, config.provisioning);
      // Capacity admission (CPU and memory; no volumes) and the platform ceiling, before anything is created.
      const list = async path => { const r = await kubernetes(path); if (r.status !== 200) throw Error('Could not check platform capacity.'); return r.data.items || []; };
      const [nodes, pods, instances] = await Promise.all([list('/api/v1/nodes'), list('/api/v1/pods'),
        listAllDevelopmentInstances(kubernetes, config.provisioning.namespace)]);
      developmentAdmission({ nodes, pods, instances, name: target.project, resources: developmentResources(config.provisioning),
        maxInstances: developmentSettings(config.provisioning).maxInstances });
      await provisionProject(kubernetes, config, target, credentials.projectKey, parent.project, null, { development: true });
      await ensureProjectDns(config.provisioning.cloudflareDns, credentials.cloudflareDnsToken, target.host);
      return { name: target.project, host: target.host };
    },
    resolveEnvironment: async state => {
    const parent = (await dynamicProjects()).find(p => p.stateName === state.parentStateName);
    if (!parent || parent.record.data.deleting) return null;
    const deleted=branchDeleted(parent.record.data,state.branch);
    if (state.development) return {...parent, branchDeleted:deleted, reservedStaging: stagingEnvironments(parent.record.data).some(s => s.branch === state.branch)};
    if (parent.project === state.environment) return parent;
    const stage = stagingEnvironments(parent.record.data).find(s => s.name === state.environment && s.branch === state.branch);
    return stage ? {...stagingPilot(parent, stage),branchDeleted:deleted} : null;
  } });
  let imports;
  const backups = projectBackups({kubernetes,config,store:backupObjectStore,projects:dynamicProjects,hasBuild:async project => Boolean(builds && await builds.hasActive(project) || imports && await imports.hasActive(project)),
    stages:async parent=>stagingEnvironments(parent.record.data).filter(s=>s.configured&&!s.deleting&&!s.legacy).map(s=>stagingPilot(parent,s))});
  // Odoo upgrade transfer (upgrade-transfer.mjs): off unless github.provisioning.upgradeService is enabled.
  const transfers = backups && config.provisioning?.upgradeService?.enabled ? upgradeTransfer({kubernetes,config,backups,
    store:backupObjectStore||backupStore(config.provisioning.backups)}) : null;
  // Code and data rollback: once Production is Ready on the restored data, add the rollback commit and queue its build
  // (the same files as what now runs, so it rolls out without module changes).
  const rollbackGitCommit = async s => {
    const {fullName, from, to, fromMessage, by} = s.rollback;
    const sha = await rollbackCommit({apiRequest, installationToken, fullName, branch: s.branch, from, to,
      message: rollbackMessage({branch: s.branch, from, to, fromMessage, by, data: true})});
    const pilot = (await dynamicProjects()).find(p => p.project === s.project);
    if (pilot) try {
      await deployPush({repository:{id:pilot.record.data.repositoryId,full_name:fullName},ref:'refs/heads/' + s.branch,after:sha,
        head_commit:{message:'Roll back ' + s.branch + ' to ' + to.slice(0,7) + ' via OdooTec'}}, () => {});
    } catch (error) { console.error('Rollback committed; build enqueue will rely on GitHub webhook:', error.message); }
    return sha;
  };
  // Production upgrade (production-upgrade.mjs): once Production is Ready on the new version, the record says so (a
  // failure throws without a status and is retried), then the upgrade commit puts the tested tree on the Production
  // branch and its build is queued (nothing to install: the files are what runs).
  const finishProductionUpgrade = async s => {
    const u = s.productionUpgrade;
    const pilot = (await dynamicProjects()).find(p => p.project === s.project);
    if (!pilot) throw Error('The project record is not readable; retrying.');
    if (pilot.record.data.odooRelease !== u.release || pilot.record.data.odooVersion !== u.target) {
      try { await patchProjectRecord(pilot, upgradedRecordFields(pilot.record.data, u)); }
      catch (error) { throw Error('Could not record the new Odoo version yet: ' + error.message); }
    }
    const fullName = pilot.record.data.fullName;
    const sha = await upgradeCommit({apiRequest, installationToken, fullName, branch: s.branch, from: s.revision, to: u.sha,
      message: upgradeCommitMessage({branch: s.branch, stage: u.stage, sha: u.sha, from: u.fromVersion, to: u.target, by: u.by})});
    try {
      const current = (await dynamicProjects()).find(p => p.project === s.project) || pilot;
      await deployPush({repository:{id:current.record.data.repositoryId,full_name:fullName},ref:'refs/heads/' + s.branch,after:sha,
        head_commit:{message:'Upgrade Production to Odoo ' + u.target + ' via OdooTec'}}, () => {});
    } catch (error) { console.error('Upgrade committed; build enqueue will rely on GitHub webhook:', error.message); }
    return sha;
  };
  imports = projectImports({kubernetes,catalogRequest,config,backups,transfers,finishUpgrade:finishProductionUpgrade,rollbackCommit:rollbackGitCommit,hasBuild:async project => Boolean(builds && await builds.hasActive(project)),resolve:async(project,branch,scope)=>{
    if(scope==='saas')return resolveSaasShell?.(project,branch);
    const parent=(await dynamicProjects()).find(p=>p.project===project);
    if(!parent)return null;
    if(scope==='production'||branch===parent.record.data.branch)return parent;
    const stage=stagingEnvironments(parent.record.data).find(s=>s.configured&&s.branch===branch);
    return stage?stagingPilot(parent,stage):null;
  }});
  if(imports){
    const reconcile=async()=>{try{await imports.reconcile();}catch(error){console.error('Import worker:',error.message);}finally{setTimeout(reconcile,3000).unref();}};
    void reconcile();
  }
  if (backups) {
    const reconcile = async () => {
      try { await backups.reconcile(); } catch(error) { console.error('Backup scheduler:',error.message); }
      finally { setTimeout(reconcile,60000).unref(); }
    };
    void reconcile();
  }
  if (builds && config.provisioning.buildsEnabled) {
    const reconcile = async () => {
      try { await builds.refresh(); } catch (error) { console.error('Build worker:', error.message); }
      finally { setTimeout(reconcile, 3000).unref(); }
    };
    void reconcile();
  }

  const runtime = config.provisioning?.namespace && projectRuntime({ kubernetes, namespace: config.provisioning.namespace,
    ...(runtimeFacts && { facts: runtimeFacts }),
    activeOperations: async project => [
      ...(builds && await builds.hasActive(project) ? ['a build'] : []),
      ...(imports && await imports.hasActive(project) ? ['an import'] : [])] });
  // Staging idle stop (Odoo.sh-style): see staging-idle.mjs. stagingIdleDays 0 turns it off.
  const idleDays = Number(config.provisioning?.stagingIdleDays ?? 90);
  let latestCache = { at: 0, value: null };
  const latestBuilds = async () => {
    if (!builds) return new Map();
    if (!latestCache.value || Date.now() - latestCache.at > 30000) latestCache = { at: Date.now(), value: await builds.latestByEnvironment() };
    return latestCache.value;
  };
  const stagingStops = config.provisioning?.namespace && stagingIdle({ kubernetes, catalogRequest,
    namespace: config.provisioning.namespace, days: idleDays, latestBuilds });
  if (stagingStops && builds && config.provisioning.buildsEnabled) {
    const reconcileIdle = async () => {
      try { await stagingStops.refresh(); } catch (error) { console.error('Staging idle stop:', error.message); }
      finally { setTimeout(reconcileIdle, 60000).unref(); }
    };
    void reconcileIdle();
  }

  // Live Development instances end lifetimeDays (3) after their last build, like Odoo.sh, and as soon as their
  // branch becomes the Production or a Staging branch. The branch and its history stay; a push or Rebuild starts a
  // new instance. Runs under the branch's environment lock, so it never races that branch's build step.
  if (config.provisioning?.namespace && builds && developmentSettings(config.provisioning).enabled) {
    const reapDevelopment = async () => {
      try {
        const { lifetimeDays } = developmentSettings(config.provisioning);
        const instances = await listAllDevelopmentInstances(kubernetes, config.provisioning.namespace);
        const projects = instances.length ? await dynamicProjects() : [];
        for (const instance of instances) {
          const parent = projects.find(p => p.project === instance.project && !p.parentStateName);
          if (!parent || parent.record.data.deleting) continue;
          const stagingBranches = stagingEnvironments(parent.record.data).filter(s => !s.deleting).map(s => s.branch);
          const reason = developmentRemoval(instance, parent, { lifetimeDays, stagingBranches });
          if (!reason) continue;
          await locks.tryRun([envScope(parent.project, instance.branch)], async () => {
            if (await removeDevelopment(parent, instance.branch))
              console.log('Development instance removed:', instance.name, '(' + instance.project + ', ' + instance.branch + '):', reason);
          }, { label: 'removing a Development instance', quiet: true });
        }
      } catch (error) { console.error('Development instance removal:', error.message); }
      finally { setTimeout(reapDevelopment, 60000).unref(); }
    };
    void reapDevelopment();
  }

  if (managedSaasEnabled && configured && projectMaps && builds && (backups || demoMode) && credentials.projectKey) {
    // A move already under way finishes even after moveExisting is turned off; only new moves need it.
    const databaseMover = demoMode && sharedDemoDatabase && sharedDatabaseMover({ kubernetes, settings: sharedDemoDatabase,
      save: (record, data) => saveManaged(record, data), postgresImage: config.provisioning?.postgresImage,
      busy: async project => Boolean(await builds.hasActive(project) || await imports?.hasActive(project)) });
    // Existing SaaS clients listed in github.saasSharedDatabase.moveClients move onto a shared SaaS server, one at a
    // time in that order (docs/SAAS-SHARED-DATABASE.md, PR 5). A move under way finishes even if its client is unlisted.
    const saasMover = saasShared && saasPlacement && sharedDatabaseMover({ kubernetes,
      settings: { connectionLimit: saasShared.connectionLimit }, placement: saasPlacement,
      save: (record, data) => saveManaged(record, data), postgresImage: config.provisioning?.postgresImage,
      busy: async project => Boolean(await builds.hasActive(project) || await imports?.hasActive(project)) });
    // A listed client's Staging copies on their own cluster follow once its Production has moved: each goes to a
    // shared Staging server. The move state lives on the Staging entry; the mover sees a record made from it.
    const stageRecord = stageMoveRecord;
    const saveStage = async (pseudo, data) => {
      const current = await managedRecord(pseudo.data.saasOrderId);
      if (!current || current.metadata.resourceVersion !== pseudo.metadata.resourceVersion) throw Error('The managed project changed during the Staging move.');
      const { stages, stage } = stageMoveUpdate(stagingEnvironments(current.data), pseudo.data.name, data);
      const saved = await saveManaged(current, { stagingEnvironments: JSON.stringify(stages) });
      return stageRecord(saved, stage);
    };
    const stagingMover = saasMover && sharedDatabaseMover({ kubernetes, settings: { connectionLimit: saasShared.connectionLimit },
      placement: saasPlacement, placementKind: 'staging', save: saveStage, postgresImage: config.provisioning?.postgresImage,
      // Builds and imports are tracked by the client (Production name): any of them holds its Staging move too.
      busy: async stage => { const project = stage.replace(/-stg-[0-9a-f]{12}$/, '');
        return Boolean(await builds.hasActive(project) || await imports?.hasActive(project)); } });
    // A client scheduled to leave its shared server (Store button or a seat raise above 15) moves to an own cluster in
    // the nightly window; 24 hours later its copy on the shared server is removed.
    const ownMover = saasShared && ownDatabaseMover({ kubernetes, config, save: (record, data) => saveManaged(record, data),
      postgresImage: config.provisioning?.postgresImage,
      busy: async project => Boolean(await builds.hasActive(project) || await imports?.hasActive(project)) });
    // Raises the shared demo database's memory when it is nearly full (sharedDatabase.maxMemoryMi).
    const databaseMemory = demoMode && sharedDemoDatabase?.maxMemoryMi && config.prometheusUrl && sharedDatabaseMemory({ kubernetes,
      settings: sharedDemoDatabase, namespace: config.provisioning.namespace, prometheusUrl: config.prometheusUrl });
    const tick = async () => {
      if (databaseMemory) await databaseMemory.check().catch(error =>
        console.error('Shared demo database: memory check will retry:', String(error?.message || error).slice(0, 300)));
      try {
        const active = record => record?.data.saasOrderId && !record.data.deleting && ['queued','provisioning'].includes(record.data.saasPhase);
        const pending = (await dynamicProjects()).map(p => p.record).filter(active);
        // Round-robin lets new orders progress while a build is waiting for readiness; a busy one waits a tick.
        if (pending.length) {
          const chosen = pending[cursor++ % pending.length];
          await locks.tryRun([projectScope(chosen.data.name), CAPACITY], async () => {
            const record = await managedRecord(chosen.data.saasOrderId);
            if (active(record)) await reconcileManaged(record);
          }, {label:'setting up the subscription'});
        }
        // Infrastructure failures retry on their own after 5, 15 and 30 minutes.
        const due = (await dynamicProjects()).map(p => p.record).find(record => record.data.saasOrderId &&
          !record.data.deleting && !record.data.saasRetirement && retryState(record.data)?.due);
        if (due) await locks.tryRun([projectScope(due.data.name), CAPACITY], async () => {
          const record = await managedRecord(due.data.saasOrderId);
          if (record && !record.data.deleting && !record.data.saasRetirement && retryState(record.data)?.due)
            await retryManagedNow(record.data.saasOrderId,{mode:'same',automatic:true});
        }, {label:'retrying the subscription setup'});
        // Demos that still have their own cluster move onto the shared demo database, one at a time.
        if (databaseMover) {
          const records = (await dynamicProjects()).map(p => p.record);
          const next = records.find(record => moveInProgress(record.data)) ||
            (sharedDemoDatabase.moveExisting && records.find(record => moveCandidate(record.data) && !expired(record.data)));
          if (next) await locks.tryRun([projectScope(next.data.name), CAPACITY], async () => {
            const record = await managedRecord(next.data.saasOrderId);
            if (record && (moveInProgress(record.data) || (sharedDemoDatabase.moveExisting && moveCandidate(record.data) && !expired(record.data))))
              await databaseMover.step(record, dynamicPilot(record));
          }, {label:'moving the demo database', quiet:true});
        }
        if (saasMover) {
          const records = (await dynamicProjects()).map(p => p.record).filter(record => record.data.saasOrderId);
          const listed = record => saasShared.moveClients.includes(record.data.name) && moveCandidate(record.data) && !expired(record.data);
          const next = records.find(record => moveInProgress(record.data)) ||
            saasShared.moveClients.map(name => records.find(record => record.data.name === name)).find(record => record && listed(record));
          if (next) await locks.tryRun([projectScope(next.data.name), CAPACITY], async () => {
            const record = await managedRecord(next.data.saasOrderId);
            if (record && (moveInProgress(record.data) || listed(record)))
              await saasMover.step(record, dynamicPilot(record));
          }, {label:'moving the client database', quiet:true});
          // Then the Staging copies of listed clients whose Production is on a shared server (one at a time as well).
          if (!next) {
            const stages = records.filter(record => saasShared.moveClients.includes(record.data.name) && saasSharedServer(record.data.sharedDatabase) &&
              !moveInProgress(record.data) && !expired(record.data))
              .flatMap(record => stagingEnvironments(record.data).filter(stage => !stage.legacy && stage.configured &&
                !stageRelease(config.provisioning, record.data, stage)).map(stage => ({ record, stage })));
            const pick = stages.find(({ record, stage }) => moveInProgress(stageRecord(record, stage).data)) ||
              stages.find(({ record, stage }) => moveCandidate(stageRecord(record, stage).data));
            if (pick) await locks.tryRun([projectScope(pick.record.data.name), CAPACITY], async () => {
              const record = await managedRecord(pick.record.data.saasOrderId);
              const stage = record && stagingEnvironments(record.data).find(item => item.name === pick.stage.name);
              if (!stage) return;
              const pseudo = stageRecord(record, stage);
              if (moveInProgress(pseudo.data) || moveCandidate(pseudo.data))
                await stagingMover.step(pseudo, stagingPilot(dynamicPilot(record), stage));
            }, {label:'moving the Staging database', quiet:true});
          }
        }
        if (ownMover) {
          const records = (await dynamicProjects()).map(p => p.record).filter(record => record.data.saasOrderId && !record.data.deleting);
          // One move at a time: one past scheduled first, then the oldest request; then any due clean-up.
          const moving = records.filter(record => ownMoveActive(record.data));
          const next = moving.find(record => ownMoveState(record.data).phase !== 'scheduled') ||
            moving.sort((a, b) => String(ownMoveState(a.data).requestedAt).localeCompare(String(ownMoveState(b.data).requestedAt)))[0] ||
            records.find(record => ownMoveCleanupDue(record.data, Date.now()));
          if (next) await locks.tryRun([projectScope(next.data.name), CAPACITY], async () => {
            const record = await managedRecord(next.data.saasOrderId);
            if (record && (ownMoveActive(record.data) || ownMoveCleanupDue(record.data, Date.now())))
              await ownMover.step(record, dynamicPilot(record));
          }, {label:'moving the client to its own database', quiet:true});
        }
      } catch (error) { console.error('Managed SaaS: provisioning will retry:', String(error?.message || error).slice(0, 300)); }
      finally { setTimeout(tick,5000).unref(); }
    };
    let cursor = 0;
    void tick();
  }
  const retirement=saasRetirement({
    kubernetes,catalogRequest,projectMaps,managedRecord,pilotFor:dynamicPilot,backups,
    provisionOne:(operation,id)=>locked([managedScope(id)],{label:'retiring the subscription'},operation,STORE_WAIT),
    hasWork:async pilot=>{
      if (await builds?.hasActive(pilot.project) || await imports?.hasActive(pilot.project)) return true;
      const live=await kubernetes(workload(pilot));
      if (![200,404].includes(live.status)) throw Error('Could not verify Odoo workload state.');
      return Boolean(live.data?.metadata?.annotations?.[buildLock]);
    },
    cleanup:(pilot,uid)=>deleteEnvironment(kubernetes,config.provisioning,credentials.cloudflareDnsToken,pilot,uid),
    // Deleting a retired subscription makes its repository read-only (reversible on GitHub).
    archiveRepository:async fullName=>{
      if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(fullName)) return false;
      // A customer's own repository is theirs: never archived by the platform.
      if (!ownerAccount(fullName.split('/')[0])) return true;
      const access=await installationToken(fullName);
      // Also confirms a repository an administrator archived by hand.
      if ((await apiRequest('/repos/'+fullName,access))?.archived===true) return true;
      const result=await apiRequest('/repos/'+fullName,access,'PATCH',{archived:true});
      return result?.archived===true;
    }
  });
  if(managedSaasEnabled && backups && projectMaps) {
    const tick=async()=>{
      try {
        const pending=(await dynamicProjects()).map(p=>p.record).filter(r=>r.data.saasRetirement);
        for (const candidate of pending) {
          try {
            await locks.tryRun([projectScope(candidate.data.name)],async()=>{
              const record=await managedRecord(candidate.data.saasOrderId);
              if (record?.data.saasRetirement) await retirement.reconcile(record);
            },{label:'retiring the subscription'});
          } catch (error) { console.error('SaaS retirement:',candidate.data.name,error.message); }
        }
      } catch(error) { console.error('SaaS retirement controller:',error.message); }
      finally { setTimeout(tick,5000).unref(); }
    };
    void tick();
  }
  const rolloutName=solution=>solution+'-kit-rollout';
  const updates=saasUpdates({
    projects:dynamicProjects,readRecord:managedRecord,pilotFor:dynamicPilot,
    readRelease:async (record,solution=record?.data.saasPackage || 'construction')=>{
      const pin=await readKitRelease?.(solution);
      if (record?.data.saasKitRepositoryId && record.data.saasKitRepositoryId!==pin?.repositoryId) return null;
      const canary=record?.data.saasKitCanary;
      const release=pin && (canary ? {...pin,revision:canary} : pin);
      return /^[a-f0-9]{40}$/.test(release?.revision || '') && packageAccount(release?.repository) ? release : null;
    },
    readLive:async record=>{
      const live=await kubernetes(workload(dynamicPilot(record)));
      return live.status===200 ? live.data : null;
    },
    head:async record=>{
      if (record.data.fullName!==config.owner+'/'+record.data.name || record.data.branch!=='PRD')
        throw Object.assign(Error('This tenant repository is not eligible.'),{status:409});
      const commit=(await apiRequest('/repos/'+record.data.fullName+'/branches/PRD',await installationToken())).commit;
      return {sha:commit.sha,tree:commit.commit.tree.sha};
    },
    compare:async(release,applied)=>{
      if (!/^[a-f0-9]{40}$/.test(applied)) return null;
      const access=await installationToken(release.repository);
      try {
        const comparison=await apiRequest('/repos/'+release.repository+'/compare/'+applied+'...'+release.revision,access);
        return comparison.status;
      } catch (error) {
        if (error.status===404) return null;
        throw error;
      }
    },
    tree:async(release,record,currentTree)=>{
      const [kitAccess,access]=await Promise.all([installationToken(release.repository),installationToken()]);
      const [kit,seed]=await Promise.all([
        apiRequest('/repos/'+release.repository+'/git/commits/'+release.revision,kitAccess),
        apiRequest('/repos/'+record.data.fullName+'/git/commits/'+record.data.saasRevision,access)
      ]);
      return kit.tree.sha===currentTree || (!record.data.saasKitRevision && kit.tree.sha===seed.tree.sha);
    },
    busy:async(record,live)=>{
      const data=record.data;
      const replicas=live?.spec.replicas;
      return !replicas || data.deleting || data.saasRetirement || subscriptionPaused(data) ||
        live.status?.availableReplicas!==replicas || live.status?.observedGeneration!==live.metadata.generation ||
        live.metadata.annotations?.[buildLock] || !backups || await builds.hasActive(data.name) ||
        await imports?.hasActive(data.name) || await backups.running(data.name);
    },
    prepare:async(record,release,update)=>prepareKitPromotion({release,data:record.data,previous:update.previous,
      access:await gitAccess(release.repository,record.data.fullName),requestedAt:update.requestedAt}),
    promote:async(record,release,update)=>prepareKitPromotion({release,data:record.data,previous:update.previous,
      access:await gitAccess(release.repository,record.data.fullName),requestedAt:update.requestedAt,expectedCommit:update.commit}),
    buildList:record=>builds.list(record.data.name,'PRD'),
    enqueue:async(pilot,update)=>(await builds.enqueue(pilot,{ref:'refs/heads/PRD',after:update.commit,
      head_commit:{message:'Promote SaaS Kit '+update.release}})).build,
    save:saveManaged,
    serialize:(operation,id,solution)=>id ? locked([managedScope(id)],{label:'updating the SaaS Kit'},operation,STORE_WAIT)
      : locked([keyScope('kit-rollout:'+solution)],{label:'scheduling a SaaS Kit rollout'},operation,STORE_WAIT),
    lockTarget:(id,operation)=>locks.run([managedScope(id)],operation,{label:'updating the SaaS Kit'}),
    readRollout:async solution=>{
      const response=await kubernetes(projectMaps+'/'+rolloutName(solution));
      if (response.status===404) return null;
      if (response.status!==200) throw Error('Could not read the Construction rollout.');
      return {version:response.data.metadata.resourceVersion,state:JSON.parse(response.data.data.state)};
    },
    saveRollout:async(saved,state,solution)=>{
      const name=rolloutName(solution);
      const data={state:JSON.stringify(state)};
      const response=saved
        ? await kubernetes(projectMaps+'/'+name,{metadata:{resourceVersion:saved.version},data},'PATCH')
        : await kubernetes(projectMaps,{apiVersion:'v1',kind:'ConfigMap',metadata:{name},data});
      if (response.status===409) throw Object.assign(Error('The rollout changed. Refresh and try again.'),{status:409});
      if (response.status!==(saved?200:201)) throw Error('Could not save the Construction rollout.');
    }
  });
  if (managedSaasEnabled && builds && readKitRelease) {
    const tick=async()=>{
      try {
        for (const pilot of await dynamicProjects()) {
          if (!pilot.record.data.saasUpdate) continue;
          try {
            await locks.tryRun([projectScope(pilot.project)],async()=>{
              const record=pilot.record.data.saasOrderId ? await managedRecord(pilot.record.data.saasOrderId) : pilot.record;
              if (record?.data.saasUpdate) await updates.reconcile(record);
            },{label:'updating the SaaS Kit'});
          } catch { console.error('SaaS Kit update will retry:',pilot.project); }
        }
        for (const solution of ['construction','property','fund'])
          await locks.tryRun([keyScope('kit-rollout:'+solution)],()=>updates.advanceRollout(solution),{label:'advancing a SaaS Kit rollout'});
      } catch { console.error('SaaS Kit update inventory is unavailable.'); }
      finally { setTimeout(tick,5000).unref(); }
    };
    void tick();
  }
  const branchCleanup=config.provisioning?.namespace && branchDeletion({kubernetes,catalogRequest,config,projects:dynamicProjects,installationToken,apiRequest,builds,imports,stagingPilot,
    provisionOne:async(operation,project)=>{const result=await locks.tryRun([projectScope(project)],operation,{label:'cleaning up a deleted branch'});return result.ran?result.value:[409,{error:'Project busy; cleanup waits.'}];},
    // A deleted Staging environment's stored backups (manual and import safety; Production-derived data) go with it.
    cleanup:async pilot=>{await deleteEnvironment(kubernetes,config.provisioning,credentials.cloudflareDnsToken,pilot);if(backups&&pilot.parentStateName)await backups.removeExcept(pilot.project,[]);},
    // A deleted Development branch loses its instance and its own Branch Settings.
    cleanupDevelopment:async(pilot,branch)=>{const removed=await removeDevelopment(pilot,branch);
      try {
        const latest=await catalogRequest(projectMaps+'/'+pilot.record.metadata.name);
        const cleaned=latest.status===200&&{...(branchDevelopmentSettings(latest.data.data)[branch]&&{developmentBranchSettings:withBranchSettings(latest.data.data,branch,null)}),
          ...(branchReleases(latest.data.data)[branch]&&{branchReleases:withBranchRelease(config.provisioning,latest.data.data,branch,null)})};
        if(cleaned&&Object.keys(cleaned).length)
          await catalogRequest(projectMaps+'/'+pilot.record.metadata.name,{metadata:{resourceVersion:latest.data.metadata.resourceVersion},data:cleaned},'PATCH');
      } catch(error){console.error('Branch Settings cleanup:',error.message);}
      return removed;}});
  if(branchCleanup && config.enabled){
    const reconcile=async()=>{try{await branchCleanup.reconcile();}catch(error){console.error('Branch cleanup:',error.message);}finally{setTimeout(reconcile,5000).unref();}};
    void reconcile();
  }

  // Change Production branch: follow the tagged build, then complete the change or put the old branch back.
  async function patchProjectRecord(pilot, fields, resourceVersion) {
    const path = projectMaps + '/' + pilot.record.metadata.name;
    let version = resourceVersion;
    if (!version) {
      const current = await catalogRequest(path);
      if (current.status !== 200) throw Error('Could not read the project record.');
      version = current.data.metadata.resourceVersion;
    }
    const saved = await catalogRequest(path, {metadata:{resourceVersion:version}, data:fields}, 'PATCH');
    if (saved.status === 409) { const error = Error('The project changed. Review the change again.'); error.status = 409; throw error; }
    if (saved.status !== 200) throw Error('Could not save the project record.');
    return saved.data;
  }
  async function reconcileProductionChange(name) {
    const pilot = (await dynamicProjects()).find(p => p.project === name);
    const change = pilot && productionChange(pilot.record.data);
    if (change?.phase !== 'building') return;
    const data = pilot.record.data;
    const listed = [...await builds.list(data.name, change.to), ...await builds.list(data.name, change.from)];
    const outcome = changeOutcome(change, listed);
    const fields = changeFields(data, change, outcome);
    if (!fields) return;
    const saved = await patchProjectRecord(pilot, fields, pilot.record.metadata.resourceVersion);
    if (!['complete', 'revert'].includes(outcome.action)) return;
    // Then build the old branch: Development checks after a completed change (it shows as Development and can be made
    // Production again), or Production again after a revert when it moved during the change.
    try {
      const after = dynamicPilot(saved);
      const head = (await apiRequest('/repos/' + data.fullName + '/branches/' + encodeURIComponent(change.from), await installationToken(data.fullName))).commit.sha;
      const development = outcome.action === 'complete';
      if (!development && head === change.fromSha) return;
      await builds.enqueue(after, {repository:{id:data.repositoryId,full_name:data.fullName}, ref:'refs/heads/' + change.from, after:head,
        head_commit:{message:development ? 'Development checks after ' + change.from + ' left Production' : 'Rebuild ' + change.from + ' after the Production branch change was undone'}},
        undefined, development, {idSalt:changeBuildSalt(change, development ? 'development' : 'revert')});
    } catch (error) { console.error('Production branch change: could not queue the build of ' + change.from + ':', error.message); }
  }
  if (builds && projectMaps && config.enabled) {
    const reconcile = async () => {
      try {
        for (const pilot of await dynamicProjects()) if (changeRunning(pilot.record.data))
          await locks.tryRun([projectScope(pilot.project)], () => reconcileProductionChange(pilot.project), {label:'finishing a Production branch change', quiet:true});
      } catch (error) { console.error('Production branch change:', error.message); }
      finally { setTimeout(reconcile, 5000).unref(); }
    };
    void reconcile();
  }

  const statusPage=projectStatus({config,kubernetes,projects:dynamicProjects,backups});
  const routeRequest = async (req, res, send) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    if (!['/api/admin/production-sftp', '/api/project-github-access', '/api/project-collaborators', '/api/github-users', '/api/project-status', '/api/project-imports', '/api/project-imports/confirm', '/api/project-imports/restore', '/api/project-imports/ssh', '/api/project-ssh-access', '/api/project-subscription', '/api/project-backups', '/api/project-backups/download', '/projects', '/api/project-merge', '/api/project-production-branch', '/api/project-upgrade', '/api/project-upgrade-rehearsal', '/api/project-upgrade-production', '/api/project-upgrade-test', '/api/project-upgrade-contract', '/api/project-upgrade-import', '/api/project-rollback', '/api/project-audit', '/api/project-audit/export', '/api/project-mails', '/api/staging-fork', '/api/development-branch', '/api/staging-environment', '/api/project-runtime', '/api/project-size', '/api/project-branch', '/api/projects', '/api/project-repositories', '/api/project-branches', '/api/project-commits', '/api/project-logs', '/api/project-monitor', '/api/project-storage', '/api/project-builds', '/github/login', '/github/logout', '/github/callback', '/github/webhook', '/github/connect', '/api/project-connect-users', '/github/repo-webhook', '/github/connect-repositories', '/github/disconnect-repositories'].includes(path)) return false;
    const session = sessionFor(req);
    const redirect = to => { res.writeHead(303, { Location: to }); res.end(); };
    try {
      if(path==='/api/admin/production-sftp'){
        res.setHeader('Cache-Control','no-store');
        const sftp=imports?.sftp;
        if(!ownerSession(session))send(403,{error:'Only the platform administrator can manage Production SFTP.'});
        else if(!sftp)send(404,{error:'SSH uploads are disabled.'});
        else if(req.method==='GET'){
          const projects=(await dynamicProjects()).filter(p=>p.record.data.provisioned&&!p.record.data.deleting);
          send(200,{projects:projects.map(sftp.productionSettings),keys:await sftp.accountKeys(session.id)});
        }else if(!['PATCH','POST'].includes(req.method))send(405,{error:'Method not allowed.'});
        else if(req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1')
          send(403,{error:'Invalid SSH settings request.'});
        else if(req.method==='POST')send(200,await sftp.registerAccountKey(session.id,(await smallJson(req)).publicKey));
        else{
          const pilot=(await dynamicProjects()).find(p=>p.project===url.searchParams.get('project')&&p.record.data.provisioned&&!p.record.data.deleting);
          if(!pilot)send(404,{error:'Project is unavailable.'});
          else send(200,await sftp.updateProduction(pilot,await smallJson(req)));
        }
        return true;
      }
      const scoped=path.startsWith('/api/project-')&&!['/api/project-repositories'].includes(path)||['/api/staging-fork','/api/development-branch','/api/staging-environment','/github/connect'].includes(path)||path==='/api/projects'&&['PATCH','DELETE'].includes(req.method)||path==='/api/github-users';
      let role=null,accessPilot=null;
      if(scoped){
        if(!session){send(403,{error:'Sign in with GitHub.'});return true;}
        let name=url.searchParams.get('project');
        // One build identifier per request (security audit 2026-11-28): the id authorized here is the
        // id the retry, rebuild or log action then uses, so a second id cannot select another project's build.
        if(path==='/api/project-builds'&&['build','retry','rebuild','cancel'].filter(p=>url.searchParams.has(p)).length>1){send(400,{error:'Send one build identifier per request.'});return true;}
        const buildId=url.searchParams.get('build')||url.searchParams.get('retry')||url.searchParams.get('rebuild')||url.searchParams.get('cancel');
        if(path==='/api/project-builds'&&buildId){
          const identity=await builds.identity(buildId);
          if(name&&identity.project!==name){send(403,{error:'Project access denied.'});return true;}
          name=identity.project;
          if(url.searchParams.has('branch')&&url.searchParams.get('branch')!==identity.branch){send(403,{error:'Branch access denied.'});return true;}
          url.searchParams.set('branch',identity.branch);
        }
        const access=await accessProject(session,name);role=access.role;accessPilot=access.pilot;
        if(req.hmlabAudit&&role)Object.assign(req.hmlabAudit,{session,pilot:accessPilot,role});
        if(!role){send(403,{error:'Project access denied.'});return true;}
        if(role==='developer'&&buildId){const identity=await builds.identity(buildId);if(identity.development||identity.environmentType!=='staging'||!stagingEnvironments(accessPilot.record.data).some(s=>s.configured&&s.name===identity.environment&&s.branch===identity.branch)){send(403,{error:'Build access denied.'});return true;}}
        const requestedBranch=url.searchParams.get(path==='/github/connect'?'environment':'branch');
        if(role==='developer'&&!developerRequest(path,req.method,requestedBranch,accessPilot.record.data,stagingEnvironments)){
          send(403,{error:'Developer access is limited to Staging. This action is unavailable.'});return true;
        }
      }
      const projectAdministrator=ownerSession(session)||role==='admin';
      // A managed SaaS subscription is the platform owner's alone (audit runs 3 and 6). A grant on it may read status,
      // logs and monitoring, but every change (including collaborator grants, workers and cron, rollback, merge, Staging
      // and builds), Connect (it signs in as the Odoo administrator) and the data routes below are refused.
      if(accessPilot?.record?.data.saasOrderId&&!ownerSession(session)&&(!['GET','HEAD'].includes(req.method)||path==='/github/connect'||['/api/project-imports','/api/project-imports/confirm','/api/project-imports/restore','/api/project-imports/ssh','/api/project-ssh-access','/api/project-size','/api/project-runtime'].includes(path))){send(403,{error:'Only the platform owner can manage a subscription.'});return true;}
      if(path==='/api/project-audit'||path==='/api/project-audit/export'){
        // Audit Logs: Admins (and the platform owner) see the whole project; Developers only their own actions.
        res.setHeader('Cache-Control','no-store');
        if(req.method!=='GET'){send(405,{error:'Method not allowed.'});return true;}
        if(!accessPilot?.dynamic){send(404,{error:'Audit Logs are available for projects created through the portal.'});return true;}
        if(!auditLog){send(503,{error:'Audit Logs are not set up yet.'});return true;}
        const own=projectAdministrator?null:session.id,exporting=path.endsWith('/export');
        const until=new Date(),since=new Date(until.getTime()-(exporting?auditRetentionDays:auditScreenDays)*86400000);
        const {ready,rows}=await auditLog.list({project:accessPilot.project,since,until,githubId:own,limit:exporting?50000:5000});
        if(!ready){send(503,{error:'Audit Logs are not set up yet.'});return true;}
        if(!exporting){send(200,{rows,days:auditScreenDays,retentionDays:auditRetentionDays,own:own!==null});return true;}
        res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
          'Content-Disposition':'attachment; filename="'+accessPilot.project+'-audit-log-'+until.toISOString().slice(0,10)+'.csv"'});
        res.end(auditCsv(rows));
        return true;
      }
      if(path==='/api/project-collaborators'||path==='/api/github-users'){
        const [code,body]=await collaborators(req,url,accessPilot,session);send(code,body);
      } else if(path==='/api/project-subscription'){
        // A trial project's Admin turns it into a subscription with a SUB- code (Odoo.sh-style upgrade).
        if(req.method!=='POST'){send(405,{error:'Method not allowed.'});return true;}
        if(!projectAdministrator||req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1'){send(403,{error:'Only a project Admin can apply a subscription code.'});return true;}
        const [code,body]=await upgradeTrial(accessPilot,await smallJson(req));send(code,body);
      } else if(path==='/api/project-github-access'){
        // The signed-in creator's own access to their project's repository (waiting banner).
        res.setHeader('Cache-Control','no-store');
        const d=accessPilot?.record?.data;
        if(req.method!=='GET')send(405,{error:'Method not allowed.'});
        else if(!d||d.createdById!==String(session.id)||d.githubAccount==='user')send(200,{required:false});
        else{const known=await creatorGithubAccess(d,url.searchParams.get('refresh')==='1');
          send(200,{required:true,repository:d.fullName||null,githubAccess:known.value,checkedAt:new Date(known.at).toISOString()});}
      } else if(path==='/api/project-ssh-access'){
        res.setHeader('Cache-Control','no-store');
        if(!projectAdministrator)send(403,{error:'Only project administrators can manage SSH access.'});
        else if(!imports?.sftp)send(404,{error:'SSH uploads are disabled.'});
        else if(req.method==='GET')send(200,imports.sftp.accessSettings(accessPilot));
        else if(req.method!=='PATCH')send(405,{error:'Method not allowed.'});
        else if(req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1')send(403,{error:'Invalid SSH settings request.'});
        else send(200,await imports.sftp.updateAccess(accessPilot,await smallJson(req)));
      } else if(path==='/api/project-status'){
        if(!session||!role && !projectAdministrator)send(403,{error:'Only the portal administrator can view service availability.'});
        else if(req.method!=='GET')send(405,{error:'Read-only availability endpoint.'});
        else send(200,await statusPage(url.searchParams.get('project'),role==='developer'?url.searchParams.get('branch'):null));
      } else if(path==='/api/project-imports'||path==='/api/project-imports/confirm'||path==='/api/project-imports/restore'||path==='/api/project-imports/ssh'){
        if(!session||!projectAdministrator)send(403,{error:'Sign in as the project owner to import databases.'});
        else if(!imports)send(503,{error:'Configure private backup storage before importing.'});
        else{
          const project=url.searchParams.get('project'),branch=url.searchParams.get('branch');
          if(path==='/api/project-imports/ssh'){
            res.setHeader('Cache-Control','no-store');
            if(!imports.sftp)send(404,{error:'SSH uploads are disabled.'});
            else if(req.method==='GET')send(200,await imports.sftp.catalog(project,branch,session.id));
            else if(req.method!=='POST')send(405,{error:'Method not allowed.'});
            else if(req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1')send(403,{error:'Invalid upload request.'});
            else send(200,await imports.sftp.action(project,branch,session.id,await smallJson(req)));
          } else if(req.method==='GET'&&path==='/api/project-imports')send(200,await imports.list(project,branch));
          else if(req.method==='POST'){
            if(req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1')send(403,{error:'Invalid import request.'});
            else if(path.endsWith('/confirm'))send(202,await imports.confirm(project,branch,url.searchParams.get('id'),url.searchParams.get('confirmation')));
            else if(path.endsWith('/restore'))send(202,await imports.restoreBackup(project,branch,url.searchParams.get('backup')));
            else send(202,await imports.start(project,branch,req));
          }else send(405,{error:'Method not allowed.'});
        }
      } else if (path === '/api/project-backups'  || path === '/api/project-backups/download') {
        if (!session || !projectAdministrator) send(403,{error:'Sign in as the project owner to access backups.'});
        // A managed SaaS subscription's backups (list, download, create) are the platform owner's only, like
        // Connect as and its runtime (security audit 2026-11-28); a project Admin grant does not extend to them.
        else if (accessPilot?.record?.data.saasOrderId && !ownerSession(session)) send(403,{error:'Only the platform owner can access subscription backups.'});
        else if (!backups) send(503,{error:'Configure private backup storage to enable project backups.'});
        else {
          const project=url.searchParams.get('project'),branch=url.searchParams.get('branch');
          if (path.endsWith('/download') && req.method==='GET') await backups.download(project,branch,url.searchParams.get('id'),res);
          else if (path.endsWith('/download')) send(405,{error:'Method not allowed.'});
          else if (req.method==='GET') send(200,await backups.list(project,branch));
          else if (req.method==='POST') {
            if(req.headers.origin!==config.origin || req.headers['x-hmlab-project']!=='1') send(403,{error:'Invalid backup request.'});
            else send(202,await backups.create(project,branch,url.searchParams.get('comment')||'',session.login||''));
          } else send(405,{error:'Method not allowed.'});
        }
      } else if (path === '/api/project-builds') {
        if (!session || !role && !projectAdministrator) send(403, { error: 'Sign in as the project owner to view builds.' });
        else if (req.method === 'POST' && url.searchParams.has('retry') && builds) {
          if (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') send(403, { error: 'Invalid build request.' });
          else if (accessPilot?.record.data.saasRetirement) send(409,{error:'Subscription retirement is in progress.'});
          else send(202, await builds.retry(url.searchParams.get('retry')));
        } else if (req.method === 'POST' && url.searchParams.has('rebuild') && builds) {
          if (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') send(403, { error: 'Invalid build request.' });
          else if (!projectAdministrator) send(403, { error: 'Only project administrators can rebuild branches.' });
          else if (accessPilot?.record.data.saasRetirement) send(409,{error:'Subscription retirement is in progress.'});
          else { try { send(202, await builds.rebuild(url.searchParams.get('rebuild'))); } catch (error) { if (!error.status) throw error; send(error.status, { error: error.message }); } }
        } else if (req.method === 'POST' && url.searchParams.has('cancel') && builds) {
          // Cancel a build that has not changed anything yet (queued, copying or checking); see builds.mjs cancel().
          if (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') send(403, { error: 'Invalid build request.' });
          else if (!projectAdministrator) send(403, { error: 'Only project administrators can cancel builds.' });
          else { try { send(200, await builds.cancel(url.searchParams.get('cancel'), session.login || '')); } catch (error) { if (!error.status) throw error; send(error.status, { error: error.message }); } }
        } else if (req.method !== 'GET') send(405, { error: 'Method not allowed.' });
        else if (url.searchParams.has('build') && builds) send(200, await builds.logs(url.searchParams.get('build')));
        else {const rows=builds?await builds.list(url.searchParams.get('project'),url.searchParams.get('branch')):[];send(200,{builds:role==='developer'?rows.filter(b=>b.environmentType==='staging'&&stagingAccess(accessPilot.record.data,b.branch,stagingEnvironments)).map(({backup,...b})=>b):rows});}
      } else if (path === '/api/project-mails' && req.method === 'GET') {
        // Mails (Staging only): what the neutralized Staging database would have sent, read from its own mail queue.
        res.setHeader('Cache-Control', 'no-store');
        const parent = accessPilot, branch = url.searchParams.get('branch') || '';
        const stage = parent?.dynamic && stagingEnvironments(parent.record.data).find(item => item.configured && !item.deleting && item.branch === branch);
        if (!stage) { send(404, { error: 'Mails are captured on Staging environments only.' }); return true; }
        const [status, body] = await readStagingMails(stagingPilot(parent, stage), url.searchParams.get('id') ?? undefined);
        send(status, body);
      } else if (path === '/api/project-connect-users' && req.method === 'GET') {
        // The Odoo users a project Admin may Connect as (the platform owner only, on a SaaS subscription).
        res.setHeader('Cache-Control', 'no-store');
        const parent = accessPilot;
        if (!parent?.dynamic || !(parent.record.data.saasOrderId ? ownerSession(session) : projectAdministrator)) {
          send(403, { error: 'Only project Admins can connect as another Odoo user.' }); return true;
        }
        const target = await branchPilot(parent, url.searchParams.get('branch') || parent.record.data.branch);
        if (!target) { send(404, { error: 'This environment has no Odoo instance.' }); return true; }
        const [status, body] = await odooConnectUsers(target, target.record?.data?.odooVersion || parent.record.data.odooVersion);
        send(status, body);
      } else if (path === '/github/connect' && req.method === 'GET') {
        if (!session || !role && !projectAdministrator) {
          redirect('/projects');
          return true;
        }
        const name = url.searchParams.get('project');
        let pilot = pilots.find(candidate => candidate.project === name) ||
          (await dynamicProjects()).find(candidate => candidate.project === name);
        // Connect as (Odoo.sh style): project Admins, and only the platform owner on a SaaS subscription.
        const connectAs = url.searchParams.has('as') ? Number(url.searchParams.get('as')) : null;
        if (connectAs !== null && (!Number.isSafeInteger(connectAs) || connectAs < 1 || connectAs >= 2 ** 31 ||
            !(pilot?.record?.data.saasOrderId ? ownerSession(session) : projectAdministrator))) {
          send(403, { error: 'Only project Admins can connect as another Odoo user.' });
          return true;
        }
        if (url.searchParams.has('environment')) {
          const branch = url.searchParams.get('environment');
          const stage = pilot?.dynamic && stagingEnvironments(pilot.record.data)
            .find(item => item.configured && (item.branch === branch || (branch === 'staging' && item.legacy)));
          // A Development branch's live instance (development-instances.mjs) opens like Staging.
          pilot = stage ? stagingPilot(pilot, stage) : pilot?.dynamic && branch !== pilot.record.data.branch ? await branchPilot(pilot, branch) : null;
        }
        const signingKey = pilot?.host && await connectKey(pilot);
        if (!signingKey || !(await describePilot(pilot)).ready) {
          send(409, { error: 'The test deployment is unavailable.' });
          return true;
        }
        // v3 names the Odoo user. The older v1 verifier ignores purpose and user and would open the
        // administrator instead (security audit 2026-11-28), so Connect as needs the module to answer the
        // version probe with 3; plain Connect (v2) is unchanged.
        if (connectAs !== null && !await connectProbe(pilot.host)) {
          send(409, { error: 'This environment runs an Odoo module without Connect as. Deploy it again and retry.' });
          return true;
        }
        const payload = Buffer.from(JSON.stringify({
          purpose: connectAs === null ? 'odoo-connect-v2' : 'odoo-connect-v3', db:'odoo', aud: pilot.host, sub: session.login.toLowerCase(),
          exp: Math.floor(Date.now() / 1000) + 30, nonce: token(), ...(connectAs !== null && { user: connectAs })
        })).toString('base64url');
        if (connectAs !== null) console.log('Connect as:', session.login, 'opened', pilot.project, 'as Odoo user', connectAs);
        const mac = createHmac('sha256', signingKey).update(payload).digest('base64url');
        const scriptNonce = token();
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'strict-origin',
          'Content-Security-Policy': "default-src 'none'; form-action https://" + pilot.host + "; script-src 'nonce-" + scriptNonce + "'; frame-ancestors 'none'"
        });
        res.end('<!doctype html><title>Connecting to Odoo</title><form method="post" action="https://' + pilot.host +
          '/hmlab/connect"><input type="hidden" name="ticket" value="' + payload + '.' + mac +
          '"><button>Continue to Odoo</button></form><script nonce="' + scriptNonce + '">document.forms[0].submit()</script>');
      } else if (path === '/github/webhook' && req.method === 'POST') {
        await receivePush(req, send);
      } else if (path === '/projects' && req.method === 'GET') {
        if (configured && !session) {
          // Fallback page only (the platform UI release normally serves /projects): go straight to GitHub.
          redirect('/github/login');
          return true;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
      } else if (path === '/api/projects' && req.method === 'GET') {
        const catalog = session ? [...pilots, ...(await dynamicProjects()).filter(p=>!p.record.data.retiredHost)] : [];
        const visible=[];
        for(const pilot of catalog){const state=await project(pilot),r=projectRole(session,ownerSession,state?.data);if(!r)continue;
          const item=await describePilot(pilot,true);item.role=r;
          // The owner sees which projects GitHub users (project creators) made; never sent to anyone else.
          if(ownerSession(session)&&typeof state?.data.createdBy==='string'&&/^[A-Za-z0-9-]{1,39}$/.test(state.data.createdBy)&&
            state.data.createdBy.toLowerCase()!==config.owner.toLowerCase())item.createdBy=state.data.createdBy;
          // A project in a creator's own GitHub account needs that creator's Connect GitHub token.
          if(state?.data.githubAccount==='user'&&githubAccounts&&(ownerSession(session)||state.data.githubUserId===String(session.id))&&
            !await githubAccounts.get(Number(state.data.githubUserId))){item.githubDisconnected=true;
            // Only the creator can reconnect: the button is theirs, the owner sees who must.
            if(customerRepos&&state.data.githubUserId===String(session.id)&&!ownerSession(session))item.githubReconnect=true;}
          if(r==='developer'){const stages=item.staging.map(stage=>({...stage,role:r,canDelete:false,canForkStaging:false}));visible.push(developerCatalog(item,stages));}
          else visible.push(item);
          const shown=visible.at(-1);
          shown.activity=projectActivity(shown.name,[shown.branch,...(shown.staging||[]).map(stage=>stage.branch)].filter(Boolean));
        }
        send(200, { configured, createEnabled: Boolean(projectMaps && credentials.projectKey &&
          ownerSession(session)),
        administrator: ownerSession(session),
        saasRuntime: Boolean(saasRuntimeEnabled && ownerSession(session)),
        saasShell: Boolean(resolveSaasShell && config.provisioning?.shellEnabled && ownerSession(session)),
        saasSubscriptions: ownerSession(session) || Boolean(session && await canViewSaas(session)),
        // Restricted releases (github.provisioning.odooReleases[].accounts) are listed for the owner only.
        odooReleases: session ? releaseCatalog(config.provisioning).filter(r => !restrictedRelease(r) || ownerSession(session))
          .map(({ id, version, edition, accounts }) => ({ id, version, edition, ...(accounts && { accounts }) })) : [],
        // Project creators may create new repositories only, up to their limit.
        creator: await (async () => { const grant = await creatorGrant(session);
          if (!grant) return null;
          const allowance = { maxProjects: grant.maxProjects, used: await creatorUsage(session.id) };
          // A free trial needs no code: one week at most, from the trial releases only.
          if (selfService && selfService.trialProjects > 0) allowance.trial = { days: selfService.trialDays,
            maxProjects: selfService.trialProjects, used: await creatorUsage(session.id, undefined, true),
            releases: trialReleases().map(r => r.id) };
          // Odoo.sh model: projects live in the creator's own GitHub account once they connect it.
          if (customerRepos) allowance.github = { connected: Boolean(await userToken(session.id)) };
          return allowance; })(),
        user: session?.login ?? null, projects: visible });
      } else if (path === '/api/projects' && req.method === 'PATCH') {
        if (!projectMaps || !session || !projectAdministrator ||
            req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only the project owner can change production settings.' });
          return true;
        }
        // Development build settings are copied into each build when it starts (builds.mjs), so they can change while
        // other branches build; on a busy project the branch settings would otherwise rarely be saveable.
        const developmentSettings = (url.searchParams.has('developmentModulePolicy') || url.searchParams.has('useDefaults')) &&
          !url.searchParams.has('rename') && !url.searchParams.has('branchRelease');
        if (!developmentSettings && builds && await builds.hasActive(url.searchParams.get('project'))) {
          send(409, { error: 'Wait for active builds and rollouts before changing production settings.' });
          return true;
        }
        if (url.searchParams.has('rename')) {
          const [status, body] = await locked([projectScope(url.searchParams.get('project'))],
            {by:session.login, label:'renaming the project'}, () =>
            renameProduction(url.searchParams.get('project'), url.searchParams.get('rename')));
          send(status, body);
          return true;
        }
        // The Odoo version of one Development branch (branch-releases.mjs): a release id from the catalog, or
        // `inherit` to follow Production again. Production and Staging change version only through an upgrade.
        if (url.searchParams.has('branchRelease')) {
          const q = url.searchParams, branch = q.get('branch'), value = q.get('branchRelease');
          const pilot = (await dynamicProjects()).find(candidate => candidate.project === q.get('project'));
          let invalid = null;
          if (!branch || !/^[A-Za-z0-9._/-]{1,200}$/.test(branch) || branch.startsWith('-') || branch.includes('..')) invalid = 'Invalid branch name.';
          else if (value !== 'inherit' && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) invalid = 'Choose an Odoo version.';
          if (invalid) send(422, { error: invalid });
          else if (!pilot || pilot.record.data.deleting) send(404, { error: 'Project unavailable.' });
          else if (branch === pilot.record.data.branch || stagingEnvironments(pilot.record.data).some(s => s.branch === branch))
            send(409, { error: 'Only Development branches can choose another Odoo version. Production and Staging keep the version of their database.' });
          else if (!developmentEligible(pilot.record.data)) send(409, { error: 'This project keeps one Odoo version.' });
          else {
            let data;
            try { data = { branchReleases: withBranchRelease(config.provisioning, pilot.record.data, branch, value === 'inherit' ? null : value) }; }
            catch (error) { if (!(error instanceof BranchReleaseError)) throw error; send(422, { error: error.message }); return true; }
            const [status, body] = await locked([projectScope(pilot.project)], { by: session.login, label: 'changing a branch Odoo version' }, async () => {
              const before = developmentRelease(config.provisioning, pilot.record.data, branch).release?.id;
              const result = await catalogRequest(projectMaps + '/' + pilot.record.metadata.name, {
                metadata: { resourceVersion: pilot.record.metadata.resourceVersion }, data }, 'PATCH');
              if (result.status !== 200) return [409, { error: 'Project settings changed. Refresh and retry.' }];
              const saved = { ...pilot.record.data, ...data };
              const after = developmentRelease(config.provisioning, saved, branch).release;
              // The running instance was built for the old version (image, shared-state module, database): remove it.
              // The next push or Rebuild creates it again on the new version.
              const removed = before !== after?.id && await removeDevelopment(pilot, branch).catch(() => false);
              return [200, { branch, odooRelease: after?.id || null, odooVersion: after?.version || null, inherit: !branchReleases(saved)[branch], instanceRemoved: Boolean(removed) }];
            });
            send(status, body);
          }
          return true;
        }
        // Development branch settings (development-settings.mjs): the project defaults, or with `branch` one
        // Development branch's own copy (useDefaults=true returns it to the defaults). Demo data stays project-wide.
        if (url.searchParams.has('developmentModulePolicy') || url.searchParams.has('useDefaults')) {
          const q = url.searchParams, branch = q.get('branch');
          const pilot = (await dynamicProjects()).find(candidate => candidate.project === q.get('project'));
          const demoData = q.get('developmentDemoData') ?? 'true';
          let settings = null, invalid = null;
          if (!(branch !== null && q.get('useDefaults') === 'true')) {
            try {
              settings = validateDevelopmentSettings({ onCommit: q.get('developmentOnCommit') ?? undefined,
                modulePolicy: q.get('developmentModulePolicy') ?? undefined, modules: q.get('developmentModules') || '',
                tests: q.get('developmentTests') ?? undefined, testTags: q.get('developmentTestTags') ?? '' });
            } catch (error) { if (!(error instanceof SettingsError)) throw error; invalid = error.message; }
          }
          if (!invalid && !['true', 'false'].includes(demoData)) invalid = 'Choose whether to load demo data.';
          if (!invalid && branch !== null && (!/^[A-Za-z0-9._/-]{1,200}$/.test(branch) || branch.startsWith('-') || branch.includes('..')))
            invalid = 'Invalid branch name.';
          if (invalid) {
            send(422, { error: invalid });
          } else if (!pilot || pilot.record.data.deleting) {
            send(404, { error: 'Project unavailable.' });
          } else if (branch !== null && (branch === pilot.record.data.branch || stagingEnvironments(pilot.record.data).some(s => s.branch === branch))) {
            send(409, { error: 'Branch Settings apply to Development branches only.' });
          } else {
            let data;
            try {
              data = branch !== null
                ? { developmentBranchSettings: withBranchSettings(pilot.record.data, branch, settings) }
                : { developmentOnCommit: settings.onCommit, developmentModulePolicy: settings.modulePolicy,
                    developmentModules: JSON.stringify(settings.modules), developmentTests: settings.tests,
                    developmentTestTags: settings.testTags, developmentDemoData: demoData };
            } catch (error) { if (!(error instanceof SettingsError)) throw error; send(422, { error: error.message }); return true; }
            const result = await catalogRequest(projectMaps + '/' + pilot.record.metadata.name, {
              metadata: { resourceVersion: pilot.record.metadata.resourceVersion }, data }, 'PATCH');
            const saved = { ...pilot.record.data, ...data };
            send(result.status === 200 ? 200 : 409, result.status !== 200 ? { error: 'Project settings changed. Refresh and retry.' }
              : branch !== null ? { branch, ...effectiveDevelopmentSettings(saved, branch) }
              : { developmentModulePolicy: settings.modulePolicy, developmentModules: settings.modules, developmentDemoData: demoData === 'true',
                  developmentOnCommit: settings.onCommit, developmentTests: settings.tests, developmentTestTags: settings.testTags });
          }
          return true;
        }
        const workers = url.searchParams.get('workers');
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        let limits, limitError;
        try { limits = parseWorkerLimits(url.searchParams); } catch (error) { if (!(error instanceof WorkerLimitError)) throw error; limitError = error.message; }
        // Cron workers (scheduled actions) are set here too, in the same single restart.
        const cronParam = url.searchParams.get('cronThreads');
        if (!['0', '2', '3', '4'].includes(workers)) {
          send(422, { error: 'Choose threaded mode or 2 to 4 HTTP workers.' });
        } else if (cronParam !== null && !['0', '1', '2'].includes(cronParam)) {
          send(422, { error: 'Choose 0 to 2 cron workers.' });
        } else if (limitError || (limits && workers === '0')) {
          send(422, { error: limitError || 'Worker limits apply only with 2 to 4 HTTP workers.' });
        } else if (!pilot?.record.data.provisioned || pilot.record.data.deleting || subscriptionPaused(pilot.record.data)) {
          send(409, { error: 'Worker settings require an active production deployment.' });
        } else {
          const path = workload(pilot);
          const live = await kubernetes(path);
          const deployment = live.data;
          if (live.status !== 200 || deployment.metadata.annotations?.[buildLock] || deployment.status?.observedGeneration !== deployment.metadata.generation ||
              deployment.status.availableReplicas !== deployment.spec.replicas) {
            send(409, { error: 'Wait until the production deployment is ready.' });
            return true;
          }
          const { containers, volumes } = deployment.spec.template.spec;
          const odoo = containers.find(container => container.name === 'odoo');
          const gateway = volumes.find(volume => volume.name === 'gateway');
          if (!odoo?.args || (proxyMode(deployment)!=='envoy-only' && !gateway?.configMap)) {
            send(409, { error: 'This deployment does not support worker settings.' });
            return true;
          }
          // Cron workers: the Production Runtime safety review (queued mail, active builds), one restart.
          let baseArgs = odoo.args;
          if (cronParam !== null && Number(cronParam) !== cronThreadsOf(odoo.args)) {
            if (!runtime) { send(404, { error: 'Cron workers are unavailable for this project.' }); return true; }
            // runtime.review answers { status, body } like the Production Runtime endpoint.
            let review;
            try {
              review = await runtime.review(pilot.project, { cronThreads: Number(cronParam),
                allowQueuedMail: url.searchParams.get('allowQueuedMail') === 'true', workerFit: false });
            } catch (error) { send(error.status || 503, { error: error.message }); return true; }
            const refusals = review.body?.refusals ?? [];
            if (review.status !== 200 || refusals.length) { send(409, { error: refusals.join('; ') || review.body?.error || 'Could not review the cron change.' }); return true; }
            baseArgs = withCronThreads(odoo.args, Number(cronParam));
          }
          // Odoo worker limits: all five together or none; checked against the pod memory limit.
          const nextArgs = workerArgs(baseArgs, Number(workers), limits);
          const problem = Number(workers) && workerLimitProblem(readWorkerLimits(nextArgs),
            { workers: Number(workers), cronThreads: cronThreadsOf(nextArgs), podMemoryMiB: memoryLimitMiB(odoo) });
          if (problem) { send(422, { error: problem }); return true; }
          odoo.args = nextArgs;
          const multiprocess = workers !== '0';
          // Deployments created before the report.url start step get it here, before workers can deadlock on PDFs.
          odoo.command = reportUrlStart;
          let rollbackRoute;
          if(proxyMode(deployment)==='envoy-only')rollbackRoute=await setEnvoyWorkerRoute(kubernetes,pilot.workloadNamespace,pilot.project,Number(workers));
          else gateway.configMap.name = multiprocess ? 'project-odoo-worker-gateway' : 'project-odoo-gateway';
          let result;
          try { result = await kubernetes(path, {
            metadata: { resourceVersion: deployment.metadata.resourceVersion },
            spec: { template: { spec: { containers, volumes } } }
          }, 'PATCH'); } catch(error) { if(rollbackRoute)await rollbackRoute(); throw error; }
          if(result.status!==200 && rollbackRoute)await rollbackRoute();
          send(result.status === 200 ? 200 : 409, result.status === 200
            ? { workers: Number(workers), cronThreads: cronThreadsOf(odoo.args), workerLimits: readWorkerLimits(odoo.args) } : { error: 'The deployment changed. Refresh and retry.' });
        }
      } else if (path === '/api/projects' && req.method === 'DELETE') {
        if (!projectMaps || !session || !projectAdministrator ||
            req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only the project owner can delete projects.' });
        } else {
          const [status, body] = await deleteProject(url.searchParams.get('project'), req.headers['x-hmlab-confirm-project']);
          send(status, body);
        }
      } else if (path === '/api/project-merge' && ['GET','POST'].includes(req.method)) {
        if (!session || !projectAdministrator ||
            (req.method === 'POST' && (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1'))) {
          send(403, {error:'Only project administrators can merge branches.'}); return true;
        }
        const pilot = (await dynamicProjects()).find(p => p.project === url.searchParams.get('project'));
        if (!pilot || !builds) { send(404, {error:'This project does not support automatic production builds.'}); return true; }
        const operation = async () => {
          try {
            const result = await mergeBranchCode({provisioning:config.provisioning,pilot, source:url.searchParams.get('source'), target:url.searchParams.get('target') || undefined,
              stages:stagingEnvironments(pilot.record.data),expired:subscriptionPaused,mergedBy:session.login,buildLock,kubernetes,apiRequest,installationToken,listBuilds:(project,branch)=>builds.list(project,branch),
              ...(req.method === 'POST' && {confirm:{project:req.headers['x-hmlab-confirm-project'],baseSha:url.searchParams.get('baseSha'),headSha:url.searchParams.get('headSha')}})});
            if (result.merged) {
              let queued = false;
              try {
                await deployPush({repository:{id:pilot.record.data.repositoryId,full_name:pilot.record.data.fullName},
                  ref:'refs/heads/' + result.target,after:result.sha,
                  head_commit:{message:'Merge ' + result.source + ' into ' + result.target + ' via OdooTec'}}, code => {queued=[200,202].includes(code);});
                // A Staging or Development target builds like a push to it (the GitHub webhook may also arrive; builds are de-duplicated).
              } catch (error) { console.error('Merge committed; build enqueue will rely on GitHub webhook:',error.message); }
              result.queued = queued;
            }
            return [200,result];
          } catch (error) { if (error.status) return [error.status,{error:error.message}]; throw error; }
        };
        const source = url.searchParams.get('source') || '', target = url.searchParams.get('target') || pilot.record.data.branch;
        const [status,body] = req.method === 'POST' && source && source.length <= 255 && target.length <= 255 && source !== target
          ? await locked([envScope(pilot.project, target), envScope(pilot.project, source)],
            {by:session.login, label:'merging ' + source + ' into ' + target}, operation)
          : await operation();
        send(status,body);
      } else if (path === '/api/project-upgrade' && req.method === 'GET') {
        // Upgrade tab (project-upgrade.mjs): read-only readiness for moving Production to a newer Odoo version.
        if (!session || !projectAdministrator) { send(403, {error:'Only project administrators can see the upgrade readiness.'}); return true; }
        const pilot = (await dynamicProjects()).find(p => p.project === url.searchParams.get('project'));
        if (!pilot || pilot.parentStateName) { send(404, {error:'Project unavailable.'}); return true; }
        const data = pilot.record.data, heads = {}, listed = {};
        const branches = upgradeCandidates(config.provisioning, data);
        if (branches.length && builds) {
          const access = await installationToken(data.fullName);
          await Promise.all(branches.map(async branch => {
            try { heads[branch] = (await apiRequest('/repos/' + data.fullName + '/branches/' + encodeURIComponent(branch), access)).commit.sha; } catch { return; }
            listed[branch] = await builds.list(pilot.project, branch).catch(() => []);
          }));
        }
        const stored = backups && data.provisioned ? await backups.list(pilot.project, data.branch).catch(() => null) : null;
        const transfer = transfers ? await transfers.list(pilot).catch(() => ({enabled:true, allowed:false, transfers:[], error:'Test upgrades could not be listed.'})) : {enabled:false};
        // The rehearsal Staging an upgraded database can be loaded into (POST /api/project-upgrade-import).
        const stage = stagingEnvironments(data).find(item => item.rehearsal && !item.deleting);
        const stageVersion = stage && stageRelease(config.provisioning, data, stage)?.version;
        if (transfers && stage && stageVersion) transfer.rehearsal = {branch: stage.branch, version: stageVersion, ready: Boolean(stage.configured)};
        send(200, {...upgradeReadiness({provisioning:config.provisioning, data, heads, builds:listed, backups:stored?.backups || []}), transfer});
      } else if (path === '/api/project-production-branch' && ['GET','POST'].includes(req.method)) {
        // Change Production branch (production-branch.mjs, docs/PRODUCTION-BRANCH-CHANGE.md). Production keeps its data.
        if (!session || !projectAdministrator || (req.method === 'POST' && (req.headers.origin !== config.origin ||
            req.headers['x-hmlab-project'] !== '1' || req.headers['x-hmlab-confirm-project'] !== url.searchParams.get('project')))) {
          send(403, {error:'Only project administrators can change the Production branch.'}); return true;
        }
        const pilot = (await dynamicProjects()).find(p => p.project === url.searchParams.get('project'));
        if (!pilot || !builds) { send(404, {error:'This project does not support automatic production builds.'}); return true; }
        const operation = async () => {
          try {
            // Re-read under the lock: the record must be the one the change is checked against.
            const fresh = (await dynamicProjects()).find(p => p.project === pilot.project) || pilot;
            const preview = await productionBranchPreview({provisioning:config.provisioning,pilot:fresh, target:url.searchParams.get('branch'), stages:stagingEnvironments(fresh.record.data),
              expired:subscriptionPaused, buildLock, kubernetes, apiRequest, installationToken, listBuilds:(project,branch)=>builds.list(project,branch),
              hasActive:async project => Boolean(await builds.hasActive(project) || imports && await imports.hasActive(project)),
              backupsReady:Boolean(backups && config.provisioning.backups?.preUpdateBackup !== false),
              pendingDeletion:branch => branchDeletions(fresh.record.data).some(r => r.branch === branch && r.phase !== 'completed'),
              ...(req.method === 'POST' && {confirm:{project:req.headers['x-hmlab-confirm-project'],currentSha:url.searchParams.get('currentSha'),targetSha:url.searchParams.get('targetSha')}})});
            if (req.method !== 'POST') return [200, preview];
            let saves = 0;
            const result = await startProductionChange({data:fresh.record.data, preview, by:session.login,
              save:fields => patchProjectRecord(fresh, fields, saves++ ? undefined : fresh.record.metadata.resourceVersion),
              enqueue:async change => {
                const current = (await dynamicProjects()).find(p => p.project === fresh.project);
                if (current?.record.data.branch !== change.to) throw Error('The project record did not keep the new Production branch.');
                return builds.enqueue(current, {repository:{id:current.record.data.repositoryId,full_name:current.record.data.fullName},
                  ref:'refs/heads/' + change.to, after:change.toSha,
                  head_commit:{message:'Make ' + change.to + ' the Production branch (was ' + change.from + ') via OdooTec'}},
                  undefined, false, {branchChange:change, idSalt:changeBuildSalt(change, 'change')});
              }});
            return [202, result];
          } catch (error) { if (error.status) return [error.status,{error:error.message}]; throw error; }
        };
        const [status,body] = req.method === 'POST'
          ? await locked([projectScope(pilot.project)], {by:session.login, label:'changing the Production branch'}, operation)
          : await operation();
        send(status,body);
      } else if (path === '/api/project-rollback' && ['GET','POST'].includes(req.method)) {
        // Production "Roll back this update": Code only (a Git commit restoring the previous revision's files) or
        // Code and data (restore the update's Before update backup and deploy the previous revision; project-rollback.mjs).
        if (!session || !projectAdministrator || (req.method === 'POST' && (req.headers.origin !== config.origin ||
            req.headers['x-hmlab-project'] !== '1' || req.headers['x-hmlab-confirm-project'] !== url.searchParams.get('project')))) {
          send(403, {error:'Only project administrators can roll back Production.'}); return true;
        }
        const pilot = (await dynamicProjects()).find(p => p.project === url.searchParams.get('project'));
        if (!pilot || !builds) { send(404, {error:'This project does not support automatic production builds.'}); return true; }
        const operation = async () => {
          try {
            const result = await productionRollback({pilot,expired:subscriptionPaused,buildLock,kubernetes,apiRequest,installationToken,by:session.login,
              listBuilds:(project,branch)=>builds.list(project,branch),
              ...(imports && backups && {listBackups:(project,branch)=>backups.list(project,branch),
                previousCode:async update=>Boolean(await builds.rollbackTemplate(update.id)),
                dataRollback:async ({update,backup,by}) => {
                  const template = await builds.rollbackTemplate(update.id);
                  if (!template) { const error = Error('The previous revision’s deployment is not recorded for this update.'); error.status = 409; throw error; }
                  return imports.rollbackRestore(pilot.project, pilot.record.data.branch, {backupId:backup.id, buildId:update.id, from:update.sha, to:update.previousSha,
                    template, fullName:pilot.record.data.fullName, fromMessage:update.commitMessage, by});
                }}),
              ...(req.method === 'POST' && {confirm:{project:req.headers['x-hmlab-confirm-project'],from:url.searchParams.get('from'),to:url.searchParams.get('to'),
                mode:url.searchParams.get('mode') === 'data' ? 'data' : 'code', backup:url.searchParams.get('backup') || ''}})});
            if (result.rolledBack) {
              let queued = false;
              try {
                await deployPush({repository:{id:pilot.record.data.repositoryId,full_name:pilot.record.data.fullName},
                  ref:'refs/heads/' + result.branch,after:result.sha,head_commit:{message:'Roll back ' + result.branch + ' to ' + result.to.slice(0,7) + ' via OdooTec'}},
                  code => {queued=[200,202].includes(code);});
              } catch (error) { console.error('Rollback committed; build enqueue will rely on GitHub webhook:',error.message); }
              result.queued = queued;
            }
            return [200,result];
          } catch (error) { if (error.status) return [error.status,{error:error.message}]; throw error; }
        };
        const [status,body] = req.method === 'POST'
          ? await locked([envScope(pilot.project, pilot.record.data.branch)], {by:session.login, label:'rolling back Production'}, operation)
          : await operation();
        send(status,body);
      } else if(path==='/api/project-branch'&&req.method==='DELETE'){
        const branch=url.searchParams.get('branch');
        if(!session||!projectAdministrator||req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1')send(403,{error:'Only the project owner can delete branches.'});
        else if(!branchCleanup)send(503,{error:'Branch cleanup is not configured.'});
        else if(!branch||req.headers['x-hmlab-confirm-branch']!==branch)send(400,{error:'Type the exact branch name to confirm permanent deletion.'});
        else{
          const pilot=(await dynamicProjects()).find(p=>p.project===url.searchParams.get('project'));
          try{send(202,await branchCleanup.request(pilot,branch));}catch(error){send(error.status||502,{error:error.message});}
        }
      } else if (path === '/api/staging-environment' && req.method === 'POST' && ['resume', 'stop'].includes(url.searchParams.get('action'))) {
        // stop: the post-deploy smoke test (docs/PORTAL-SMOKE-TESTS.md) returns its test Staging to the state it found.
        const stop = url.searchParams.get('action') === 'stop';
        if (!session || !projectAdministrator || req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: stop ? 'Invalid Stop request.' : 'Invalid Resume request.' }); return true;
        }
        const parent = (await dynamicProjects()).find(p => p.project === url.searchParams.get('project'));
        const stage = parent && !parent.record.data.deleting &&
          stagingEnvironments(parent.record.data).find(s => s.configured && !s.deleting && s.branch === url.searchParams.get('branch'));
        if (!stage || !stagingStops) send(404, { error: 'Staging environment unavailable.' });
        else if (subscriptionPaused(parent.record.data)) send(409, { error: 'The project subscription is paused.' });
        else {
          try {
            if (stop) send(200, { message: await stagingStops.stop(stage.name) ? 'Staging stopped.' : 'Staging is already stopped.' });
            else {
              const resumed = await stagingStops.resume(stage.name);
              send(200, { message: resumed ? 'Starting Staging…' : 'Staging is already running.' });
            }
          } catch (error) { send(409, { error: error.message }); }
        }
      } else if (path === '/api/staging-environment' && req.method === 'DELETE') {
        if(!session||!projectAdministrator||req.headers.origin!==config.origin||req.headers['x-hmlab-project']!=='1') {
          send(403,{error:'Only the project owner can delete Staging.'}); return true;
        }
        const stagingBranch=url.searchParams.get('branch')||'';
        const [status,body]=await locked([envScope(url.searchParams.get('project'),stagingBranch)],{by:session.login,label:'deleting Staging '+stagingBranch},async()=>{
         // Other environments of this project may change its record meanwhile: re-read and retry the mark.
         for(let attempt=0;;attempt++){
          const parent=(await dynamicProjects()).find(p=>p.project===url.searchParams.get('project'));
          if(!parent||parent.record.data.deleting)return [404,{error:'Project unavailable.'}];
          const stages=stagingEnvironments(parent.record.data),branch=url.searchParams.get('branch');
          const stage=stages.find(s=>s.branch===branch);
          if(!stage||stage.legacy||branch===parent.record.data.branch)return [400,{error:'Select a custom Staging environment.'}];
          if(req.headers['x-hmlab-confirm-staging']!==stage.branch)return [400,{error:'Type the exact Staging branch name to confirm deletion.'}];
          if(await builds.hasActive(parent.project)||(imports && await imports.hasActive(parent.project)))return [409,{error:'Wait for active builds or imports to finish before deleting Staging.'}];
          const path=projectMaps+'/'+parent.record.metadata.name;
          const saved=await catalogRequest(path,{metadata:{resourceVersion:parent.record.metadata.resourceVersion},data:{stagingEnvironments:JSON.stringify(stages.map(s=>s.name===stage.name?{...s,deleting:'true'}:s))}},'PATCH');
          if(saved.status===409&&attempt<4)continue;
          if(saved.status!==200)return [409,{error:'Project changed. Refresh and retry.'}];
          const stagePilot=stagingPilot(parent,stage);
          await deleteEnvironment(kubernetes,config.provisioning,credentials.cloudflareDnsToken,stagePilot);
          // Its stored backups hold Production-derived data and go with it, as on branch cleanup and Delete Project
          // (audit run 6). Nothing expires them once the Staging record is gone.
          if(backups)await backups.removeExcept(stagePilot.project,[]);
          for(let removal=0;removal<5;removal++){
           const current=await catalogRequest(path);
           const result=await catalogRequest(path,{metadata:{resourceVersion:current.data.metadata.resourceVersion},data:{stagingEnvironments:JSON.stringify(stagingEnvironments(current.data.data).filter(s=>s.name!==stage.name))}},'PATCH');
           if(result.status===200)return [200,{message:'Staging deleted. The GitHub branch was kept.'}];
           if(result.status!==409)break;
          }
          return [409,{error:'Cleanup completed. Retry to finish removing the Staging record.'}];
         }
        });
        send(status,body);
      } else if (path === '/api/project-upgrade-test' && req.method === 'POST') {
        // Odoo upgrade transfer (upgrade-transfer.mjs): sends one Production backup to Odoo's upgrade service as a TEST
        // request. The page names the project in a confirmation header, because the data leaves the platform.
        if (!session || !projectAdministrator || req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1' ||
            req.headers['x-hmlab-confirm-project'] !== url.searchParams.get('project')) {
          send(403, { error: 'Only project administrators can send a test upgrade to Odoo.' }); return true;
        }
        if (!transfers) { send(404, { error: 'Test upgrades through Odoo are not enabled on this platform.' }); return true; }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot || pilot.parentStateName) { send(404, { error: 'Project unavailable.' }); return true; }
        const [status, body] = await locked([envScope(pilot.project, pilot.record.data.branch)],
          { by: session.login, label: 'sending a test upgrade to Odoo' }, async () => {
            try {
              return [202, await transfers.start(pilot, { version: url.searchParams.get('version') || '', backupId: url.searchParams.get('backup') || '', by: session.login })];
            } catch (error) {
              if (error.status) return [error.status, { error: error.message }];
              throw error;
            }
          });
        send(status, body);
      } else if (path === '/api/project-upgrade-contract' && ['POST','DELETE'].includes(req.method)) {
        // The project's own Odoo subscription code for upgrades (upgrade-transfer.mjs). Write-only: POST stores or
        // replaces it (JSON body {code}, never the query string), DELETE removes it. Nothing ever returns the code.
        if (!session || !projectAdministrator || req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only project administrators can change the Odoo subscription code.' }); return true;
        }
        if (!transfers) { send(404, { error: 'Upgrades through Odoo are not enabled on this platform.' }); return true; }
        let code = '';
        if (req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (Buffer.byteLength(raw) > 1024) { send(413, { error: 'The request is too large.' }); return true; }
          }
          try { code = JSON.parse(raw).code; } catch { /* Refused below as an invalid code. */ }
        }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot || pilot.parentStateName) { send(404, { error: 'Project unavailable.' }); return true; }
        if (!transfers.allowed(pilot.project)) { send(403, { error: 'Sending data to Odoo is limited to the platform\'s test projects for now.' }); return true; }
        const [status, body] = await locked([envScope(pilot.project, pilot.record.data.branch)],
          { by: session.login, label: 'changing the Odoo subscription code' }, async () => {
            try {
              if (req.method === 'POST') await transfers.saveContract(pilot.project, code);
              else await transfers.removeContract(pilot.project);
              const fields = req.method === 'POST' ? { odooUpgradeCodeAt: new Date().toISOString(), odooUpgradeCodeBy: String(session.login).slice(0, 64) }
                : { odooUpgradeCodeAt: null, odooUpgradeCodeBy: null };
              for (let attempt = 0; attempt < 5; attempt++) {
                const fresh = (await dynamicProjects()).find(candidate => candidate.project === pilot.project);
                if (!fresh) return [404, { error: 'Project unavailable.' }];
                const saved = await catalogRequest(projectMaps + '/' + fresh.record.metadata.name,
                  { metadata: { resourceVersion: fresh.record.metadata.resourceVersion }, data: fields }, 'PATCH');
                if (saved.status === 200) return [200, { contract: contractStatus(saved.data.data) }];
                if (saved.status !== 409) break;
              }
              return [409, { error: 'The project changed. Retry.' }];
            } catch (error) {
              if (error.status) return [error.status, { error: error.message }];
              throw error;
            }
          });
        send(status, body);
      } else if (path === '/api/project-upgrade-import' && req.method === 'POST') {
        // Load the database Odoo upgraded in a test request (upgrade-transfer.mjs) into the project's rehearsal Staging
        // (project-imports.mjs restoreUpgrade). It is validated in isolation first and replaces the Staging's database
        // only after the usual typed confirmation in that Staging's Backups tab. Never Production.
        if (!session || !projectAdministrator || req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only project administrators can load an upgraded database.' }); return true;
        }
        if (!transfers || !imports) { send(404, { error: 'Test upgrades through Odoo are not enabled on this platform.' }); return true; }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot || pilot.parentStateName) { send(404, { error: 'Project unavailable.' }); return true; }
        const stage = stagingEnvironments(pilot.record.data).find(item => item.rehearsal && !item.deleting && item.branch === url.searchParams.get('branch'));
        if (!stage) { send(409, { error: 'Create the upgrade rehearsal Staging first.' }); return true; }
        const [status, body] = await locked([envScope(pilot.project, stage.branch)],
          { by: session.login, label: 'loading an upgraded database into ' + stage.branch }, async () => {
            try {
              const source = await transfers.result(pilot, url.searchParams.get('transfer') || '');
              return [202, { ...await imports.restoreUpgrade(pilot.project, stage.branch, source), branch: stage.branch }];
            } catch (error) {
              if (error.status) return [error.status, { error: error.message }];
              throw error;
            }
          });
        send(status, body);
      } else if (path === '/api/project-upgrade-production' && ['GET','POST'].includes(req.method)) {
        // Production upgrade (production-upgrade.mjs): GET is the read-only preview with every gate; POST (typed project
        // name and the reviewed commits) starts it. Production goes into maintenance until Odoo returns the database.
        if (!session || !projectAdministrator || (req.method === 'POST' && (req.headers.origin !== config.origin ||
            req.headers['x-hmlab-project'] !== '1' || req.headers['x-hmlab-confirm-project'] !== url.searchParams.get('project')))) {
          send(403, { error: 'Only project administrators can upgrade Production.' }); return true;
        }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot || pilot.parentStateName || !builds || !imports) { send(404, { error: 'Project unavailable.' }); return true; }
        const stageOf = data => stagingEnvironments(data).find(item => item.rehearsal && !item.deleting);
        const operation = async () => {
          try {
            const fresh = (await dynamicProjects()).find(p => p.project === pilot.project) || pilot, data = fresh.record.data;
            const stage = stageOf(data), access = await installationToken(data.fullName);
            const head = async branch => { try { return (await apiRequest('/repos/' + data.fullName + '/branches/' + encodeURIComponent(branch), access)).commit.sha; } catch { return ''; } };
            const read = async name => { const r = await kubernetes('/apis/apps/v1/namespaces/' + config.provisioning.namespace + '/deployments/' + name); return r.status === 200 ? r.data : null; };
            const busy = await builds.hasActive(fresh.project) ? 'a build of this project' : await imports.hasActive(fresh.project) ? 'an import, restore or upgrade of this project' :
              (await backups.list(fresh.project, data.branch).catch(() => null))?.running ? 'the running backup' : '';
            const prepared = stage?.configured ? await builds.upgradeTemplate(stage.name, fresh.project).catch(() => null) : null;
            const preview = productionUpgradePreview({ provisioning: config.provisioning, data, stage, buildLock,
              rehearsal: stage ? { deployment: await read(stage.name + '-odoo'), head: await head(stage.branch) } : null,
              production: { deployment: await read(fresh.workloadDeployment), head: await head(data.branch) },
              load: stage ? await imports.upgradedLoad(stage.name) : null, busy, template: Boolean(prepared),
              transfers: transfers ? { enabled: true, allowed: transfers.allowed(fresh.project), productionRequests: transfers.productionRequests, unsupported: transfers.unsupportedVersions } : { enabled: false } });
            if (req.method !== 'POST') return [200, preview];
            if (url.searchParams.get('productionSha') !== preview.productionSha || url.searchParams.get('rehearsalSha') !== preview.rehearsal.sha)
              return [409, { error: 'Production or the rehearsal changed since the preview. Review the upgrade again.' }];
            const started = await imports.upgradeProduction(fresh.project, data.branch, { target: preview.target.version, release: preview.target.release,
              sha: preview.rehearsal.sha, stage: stage.branch, template: prepared.template, mode: preview.mode, by: session.login, fullName: data.fullName });
            return [202, { ...preview, ...started }];
          } catch (error) { if (error.status) return [error.status, { error: error.message }]; throw error; }
        };
        const stage = stageOf(pilot.record.data);
        const [status, body] = req.method === 'POST'
          ? await locked([envScope(pilot.project, pilot.record.data.branch), ...(stage ? [envScope(pilot.project, stage.branch)] : [])],
            { by: session.login, label: 'upgrading Production' }, operation)
          : await operation();
        send(status, body);
      } else if (path === '/api/project-upgrade-rehearsal' && req.method === 'POST') {
        // Upgrade rehearsal (project-upgrade.mjs): a Staging at a newer Odoo version on an empty database, built from a
        // Development branch that already runs that version. Production data is never copied.
        if (!session || !projectAdministrator || req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only project administrators can create an upgrade rehearsal.' }); return true;
        }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot || pilot.parentStateName || !builds) { send(404, { error: 'Project unavailable.' }); return true; }
        const source = url.searchParams.get('source') || '', branch = url.searchParams.get('branch') || '';
        const [status, body] = await locked([envScope(pilot.project, branch), envScope(pilot.project, pilot.record.data.branch), CAPACITY],
          { by: session.login, label: 'creating the upgrade rehearsal ' + branch }, async () => {
            for (let attempt = 0, current = pilot; ; attempt++) {
              const data = current.record.data;
              let head = '';
              try { head = (await apiRequest('/repos/' + data.fullName + '/branches/' + encodeURIComponent(source), await installationToken(data.fullName))).commit.sha; } catch { /* gate refuses */ }
              const gate = rehearsalGate({ provisioning: config.provisioning, data, source, head,
                builds: head ? await builds.list(current.project, source).catch(() => []) : [], stages: stagingEnvironments(data) });
              if (gate.error) return [409, { error: gate.error }];
              const result = await forkStaging(current, source, branch, { rehearsal: { release: gate.release.id } });
              if (result[0] !== 409 || result[1]?.error !== 'The project changed. Retry the fork.' || attempt >= 3) return result;
              current = (await dynamicProjects()).find(candidate => candidate.project === pilot.project);
              if (!current) return [404, { error: 'Project unavailable.' }];
            }
          });
        send(status, body);
      } else if (path === '/api/staging-fork' && req.method === 'POST') {
        if (!session || !projectAdministrator ||
            req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only the project owner can create staging branches.' });
          return true;
        }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot) send(404, { error: 'Staging forks require a project created through the portal.' });
        else {
          const branch = url.searchParams.get('branch') || '';
          // CAPACITY covers the pool and Staging-limit checks; Production is locked while its database is the source.
          const [status, body] = await locked([envScope(pilot.project, branch), envScope(pilot.project, pilot.record.data.branch), CAPACITY],
            {by:session.login, label:'creating Staging ' + branch}, async () => {
              for (let attempt = 0, current = pilot; ; attempt++) {
                const result = await forkStaging(current, url.searchParams.get('source'), branch);
                if (result[0] !== 409 || result[1]?.error !== 'The project changed. Retry the fork.' || attempt >= 3) return result;
                current = (await dynamicProjects()).find(candidate => candidate.project === pilot.project);
                if (!current) return [404, { error: 'Project unavailable.' }];
              }
            });
          send(status, body);
        }
      } else if (path === '/api/development-branch' && req.method === 'POST') {
        if (!session || !projectAdministrator ||
            req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Only the project owner can create Development branches.' });
          return true;
        }
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === url.searchParams.get('project'));
        if (!pilot) send(404, { error: 'Development branches require a project created through the portal.' });
        else {
          const branch = url.searchParams.get('branch') || '';
          const [status, body] = await locked([envScope(pilot.project, branch)], {by:session.login, label:'creating Development ' + branch},
            () => createDevelopmentBranch(pilot, url.searchParams.get('source') || '', branch, url.searchParams.get('release') || 'inherit'));
          send(status, body);
        }
      } else if (path === '/api/project-size' && ['GET', 'POST'].includes(req.method)) {
        // Project Settings → Production size: CPU/memory presets and growing the database and rollback disks.
        if (!session || !projectAdministrator || (req.method === 'POST' &&
            (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1'))) {
          send(403, { error: 'Only the project owner can change the Production size.' }); return true;
        }
        const production = (await dynamicProjects()).find(item => item.project === url.searchParams.get('project'));
        if (!production?.record.data.provisioned || production.record.data.deleting || subscriptionPaused(production.record.data)) {
          send(404, { error: 'The Production size is unavailable for this project.' }); return true;
        }
        // A free trial keeps the default size (audit run 3): disks on shared storage must not grow without a plan.
        if (req.method === 'POST' && production.record.data.trial === 'true' && !ownerSession(session)) {
          send(409, { error: 'Free trials keep the default size. Apply a subscription code to change it.' }); return true;
        }
        // environment=<Staging name>: that Staging environment's disks (Staging keeps its fixed size).
        const stagingName = url.searchParams.get('environment');
        const stage = stagingName && stagingEnvironments(production.record.data).find(item => item.name === stagingName);
        if (stagingName && (!stage?.configured || stage.deleting)) { send(404, { error: 'This Staging environment is unavailable.' }); return true; }
        const pilot = stage ? stagingPilot(production, stage) : production;
        const current = await productionSize(pilot);
        if (current) current.view.staging = Boolean(stage);
        if (!current) { send(409, { error: 'Wait until the production deployment exists.' }); return true; }
        if (req.method === 'GET') { send(200, current.view); return true; }
        if (current.view.readOnly) { send(409, { error: 'This subscription\'s size is part of its plan. Change it in the Store.' }); return true; }
        const input = await smallJson(req);
        const { deployment } = current;
        if (deployment.metadata.annotations?.[buildLock] || await builds?.hasActive(pilot.project) || await imports?.hasActive(pilot.project) ||
            await backups?.running(pilot.project)) {
          send(409, { error: 'Wait for active builds, imports and backups to finish.' }); return true;
        }
        if (input?.size !== undefined && stage) { send(409, { error: 'Staging keeps its fixed size; only its disks can grow.' }); return true; }
        if (input?.size !== undefined) {
          const preset = sizePresets.find(p => p.id === input.size);
          if (deployment.status?.observedGeneration !== deployment.metadata.generation || deployment.status.availableReplicas !== deployment.spec.replicas) {
            send(409, { error: 'Wait until the production deployment is ready.' }); return true;
          }
          const problem = sizeProblem(preset, { args: current.odoo.args, freeMemoryBytes: current.freeMemoryBytes ?? NaN, node: current.node });
          if (problem) { send(preset ? 409 : 422, { error: problem }); return true; }
          const containers = deployment.spec.template.spec.containers.map(c => c.name === 'odoo' ? withSize(c, preset) : c);
          const result = await kubernetes(workload(pilot), { metadata: { resourceVersion: deployment.metadata.resourceVersion },
            spec: { template: { spec: { containers } } } }, 'PATCH');
          send(result.status === 200 ? 200 : 409, result.status === 200
            ? { size: currentSize(containers.find(c => c.name === 'odoo')), message: 'Saved. Production Odoo restarts with the new size.' }
            : { error: 'The deployment changed. Refresh and retry.' });
          return true;
        }
        const disk = current.disks.find(d => d.id === input?.disk);
        if (!disk) { send(422, { error: 'Choose the database disk or the rollback disk.' }); return true; }
        const problem = diskProblem({ ...disk, currentBytes: disk.sizeBytes, targetGiB: input.sizeGiB });
        if (problem) { send(409, { error: problem }); return true; }
        const ns = pilot.workloadNamespace;
        const result = disk.id === 'database'
          ? await kubernetes('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' + pilot.project + '-db', {
            metadata: { resourceVersion: current.cluster.metadata.resourceVersion }, spec: { storage: { size: input.sizeGiB + 'Gi' } } }, 'PATCH')
          : await kubernetes('/api/v1/namespaces/' + ns + '/persistentvolumeclaims/' + disk.claim, {
            spec: { resources: { requests: { storage: input.sizeGiB + 'Gi' } } } }, 'PATCH');
        send(result.status === 200 ? 200 : 409, result.status === 200
          ? { disk: disk.id, sizeGiB: input.sizeGiB, message: 'Growing the ' + disk.label + ' to ' + input.sizeGiB + ' GiB. It takes about a minute; Odoo keeps running.' }
          : { error: 'The ' + disk.label + ' changed. Refresh and retry.' });
      } else if (path === '/api/project-runtime' && ['GET', 'POST'].includes(req.method)) {
        // Production scheduled actions and outgoing mail (Project Settings → Production Runtime).
        if (!session || !projectAdministrator || (req.method === 'POST' &&
            (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1'))) {
          send(403, { error: 'Only the project owner can change the Production runtime.' }); return true;
        }
        const pilot = (await dynamicProjects()).find(item => item.project === url.searchParams.get('project'));
        if (!runtime || !pilot?.record.data.provisioned || pilot.record.data.deleting || subscriptionPaused(pilot.record.data)) {
          send(404, { error: 'The Production runtime is unavailable for this project.' }); return true;
        }
        const input = req.method === 'POST' ? await smallJson(req) : {
          ...(url.searchParams.has('cronThreads') && { cronThreads: Number(url.searchParams.get('cronThreads')) }),
          ...(url.searchParams.has('smtpEgress') && { smtpEgress: url.searchParams.get('smtpEgress') === 'on' }) };
        const target = {
          ...(input?.cronThreads !== undefined && { cronThreads: input.cronThreads }),
          ...(input?.smtpEgress !== undefined && { smtpEgress: input.smtpEgress }),
          allowQueuedMail: input?.allowQueuedMail === true };
        if ((target.cronThreads !== undefined && (!Number.isInteger(target.cronThreads) || target.cronThreads < 0 || target.cronThreads > 2)) ||
            (target.smtpEgress !== undefined && typeof target.smtpEgress !== 'boolean')) {
          send(422, { error: 'Choose 0 to 2 scheduled-action threads and whether outgoing mail is allowed.' }); return true;
        }
        try {
          const result = req.method === 'POST' ? await runtime.apply(pilot.project, target) : await runtime.review(pilot.project, target);
          send(result.status, result.body);
        } catch (error) { send(error.status || 503, { error: error.message }); }
      } else if (path === '/api/project-storage' && req.method === 'GET') {
        if (!session || !projectAdministrator) {
          send(403, { error: 'Only the portal owner can view project storage.' });
          return true;
        }
        const pilot = (await dynamicProjects()).find(item => item.project === url.searchParams.get('project'));
        if (!pilot?.record.data.provisioned || pilot.record.data.deleting) {
          send(404, { error: 'Production storage is unavailable for this project.' });
          return true;
        }
        const database = await kubernetes('/apis/postgresql.cnpg.io/v1/namespaces/' +
          pilot.workloadNamespace + '/clusters/' + pilot.project + '-db');
        if (database.status !== 200) {
          send(503, { error: 'Could not read production database storage.' });
          return true;
        }
        const selector = 'namespace="' + pilot.workloadNamespace + '",cnpg_cluster="' + pilot.project + '-db"';
        const sizes = await Promise.all([
          'max(cnpg_pg_database_size_bytes{' + selector + ',datname="odoo"})',
          'max(cnpg_odoo_filestore_database_bytes{' + selector + '})'
        ].map(async query => {
          if (!config.prometheusUrl) return null;
          try {
            const url = new URL('/api/v1/query', config.prometheusUrl);
            url.search = new URLSearchParams({ query });
            const response = await fetch(url, { signal: AbortSignal.timeout(6500) });
            const result = await response.json();
            if (!response.ok || result.status !== 'success') return null;
            const value = result.data.result[0]?.value;
            return value && Number.isFinite(Number(value[1]))
              ? { bytes: Number(value[1]), sampledAt: Number(value[0]) } : null;
          } catch { return null; }
        }));
        send(200, {
          database: sizes[0], attachments: sizes[1],
          provisioned: database.data.spec.storage.size,
          instances: database.data.spec.instances
        });
      } else if (path === '/api/project-monitor' && req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store');
        if (!session || !role && !projectAdministrator) {
          send(403, { error: 'Only the portal owner can view monitoring.' });
          return true;
        }
        const name = url.searchParams.get('project');
        const branch = url.searchParams.get('branch');
        const pilot = (await dynamicProjects()).find(candidate => candidate.project === name);
        const state = pilot?.record.data;
        const environment = state?.branch === branch ? name : state &&
          stagingEnvironments(state).find(stage => stage.configured && stage.branch === branch)?.name;
        if (!config.prometheusUrl || !state?.provisioned || state.deleting ||
            !/^[a-z0-9][a-z0-9-]{0,62}$/.test(environment || '')) {
          send(404, { error: 'Monitoring is unavailable for this branch.' });
          return true;
        }
        const hours = Number(url.searchParams.get('hours') || 6);
        if (![1, 6, 24, 48, 168].includes(hours)) {
          send(400, { error: 'Choose a supported time range.' });
          return true;
        }
        const monitor = await projectMonitor({prometheusUrl: config.prometheusUrl, environment, hours});
        // Deploy, rollback and restore markers for the charts; monitoring still answers if the records cannot be read.
        const [buildList, importList] = await Promise.all([builds ? builds.list(name, branch).catch(() => []) : [],
          imports ? imports.list(name, branch).then(result => result.imports || []).catch(() => []) : []]);
        // Storage breakdown (sizes only; cached five minutes). Monitoring still answers without it.
        const storage = await readStorage({namespace: pilot.workloadNamespace, cluster: environment + '-db'}).catch(() => null);
        send(200, {...monitor, markers: monitorMarkers({builds: buildList, imports: importList, environment, start: monitor.start, end: monitor.end}), storage});
      } else if (path === '/api/project-logs' && req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store');
        if (!session || !role && !projectAdministrator) {
          send(403, { error: 'Only the portal owner can read Odoo logs.' });
          return true;
        }
        const name = url.searchParams.get('project');
        const branch = url.searchParams.get('branch');
        const source = url.searchParams.get('source') ?? 'odoo';
        if (!['odoo', 'pip', 'import'].includes(source)) {
          send(400, { error: 'Choose an available log source.' });
          return true;
        }
        if (source === 'import' && !projectAdministrator) {
          send(403, { error: 'Only project administrators can read database import logs.' });
          return true;
        }
        let pilot = (await dynamicProjects()).find(candidate => candidate.project === name);
        if (!pilot?.record.data.provisioned || pilot.record.data.deleting) {
          send(404, { error: 'This project has no available deployment.' });
          return true;
        }
        if (branch !== pilot.record.data.branch) {
          const stage = stagingEnvironments(pilot.record.data).find(stage => stage.configured && stage.branch === branch);
          // A Development branch has Odoo logs while its live instance runs, and the pip log of its builds; no import logs.
          if (!stage && source === 'pip') {
            send(200, builds ? await builds.dependencyLog(name, branch, null, true) :
              { logs: '', pod: null, message: 'Dependency checks are unavailable for this branch.' });
            return true;
          }
          const target = stage ? stagingPilot(pilot, stage) : source === 'odoo' ? await branchPilot(pilot, branch) : null;
          if (!target) {
            send(404, { error: 'This branch has no deployed Odoo instance.' });
            return true;
          }
          pilot = target;
        }
        if (source === 'pip') {
          send(200, builds ? await builds.dependencyLog(name, branch, pilot.project) :
            { logs: '', pod: null, message: 'Dependency checks are unavailable for this branch.' });
          return true;
        }
        if (source === 'import') {
          send(200, imports ? await imports.log(name, branch, pilot.project) :
            { logs: '', pod: null, message: 'Database imports are unavailable for this branch.' });
          return true;
        }
        const result=await odooLogs(pilot);
        if (typeof result.body?.logs === 'string') result.body.logs = publicText(result.body.logs);
        send(result.status,result.body);
      } else if (path === '/api/project-commits' && req.method === 'GET') {
        if (!session) {
          send(401, { error: 'Sign in with GitHub to view commit history.' });
          return true;
        }
        const name = url.searchParams.get('project');
        const branch = url.searchParams.get('branch');
        const pilot = pilots.find(candidate => candidate.project === name) ||
          (await dynamicProjects()).find(candidate => candidate.project === name);
        const state = pilot && await project(pilot);
        if (!state?.data.repositoryId || !branch || branch.length > 255) {
          send(404, { error: 'Choose a branch in a connected repository.' });
          return true;
        }
        const repository = '/repos/' + (state.data.fullName || config.owner + '/' + pilot.project);
        const page = Math.max(1, Math.min(1000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
        const query = new URLSearchParams({ sha: branch, per_page: '20', page: String(page) });
        const access = await installationToken(state.data.fullName);
        const commits = await apiRequest(repository + '/commits?' + query, access);
        send(200, { page, hasMore: commits.length === 20, commits: await historyCommits(commits, { cache: mergedCommits,
          compare: (base, head) => apiRequest(repository + '/compare/' + base + '...' + head, access) }) });
      } else if (path === '/api/project-branches' && req.method === 'GET') {
        if(role==='developer'){send(200,{branches:[]});return true;}
        if (!session) {
          send(401, { error: 'Sign in with GitHub to view branches.' });
          return true;
        }
        const name = url.searchParams.get('project');
        const pilot = pilots.find(candidate => candidate.project === name) ||
          (await dynamicProjects()).find(candidate => candidate.project === name);
        const state = pilot && await project(pilot);
        if (!state?.data.repositoryId) {
          send(404, { error: 'This project has no connected repository.' });
          return true;
        }
        const access = await installationToken(state.data.fullName);
        const repository = '/repos/' + (state.data.fullName || config.owner + '/' + pilot.project);
        const branches = [];
        for (let page = 1; ; page++) {
          const entries = await apiRequest(repository + '/branches?per_page=100&page=' + page, access);
          branches.push(...entries.filter(branch => ![state.data.branch, ...stagingEnvironments(state.data).map(stage => stage.branch)].includes(branch.name))
            .map(branch => ({ name: branch.name, revision: branch.commit.sha })));
          if (entries.length < 100) break;
        }
        send(200, { branches });
      } else if (path === '/api/project-repositories' && req.method === 'GET') {
        const creator = !ownerSession(session) && await creatorGrant(session);
        if (!session || !ownerSession(session) && !creator) {
          send(403, { error: 'Sign in as the GitHub installation owner to create projects.' });
        } else if (!projectMaps || !credentials.projectKey) send(404, { error: 'Project provisioning is disabled.' });
        else if (creator && customerRepos) send(200, await customerRepositories(session));
        // A creator never sees the installation's repositories: new repositories only.
        else if (creator) send(200, { repositories: [], baseDomain: config.provisioning.baseDomain, installationUrl: null });
        else send(200, {
          ...await repositories(),
          baseDomain: config.provisioning.baseDomain,
          installationUrl: github + (config.personal ? '/settings/installations/' :
            '/organizations/' + encodeURIComponent(config.owner) + '/settings/installations/') + config.installationId
        });
      } else if (path === '/github/connect-repositories' && req.method === 'GET' && configured) {
        // Odoo.sh-style second authorization: repo and webhook scopes on the creator's own account.
        if (!customerRepos || !session || ownerSession(session) || !await creatorGrant(session)) {
          send(403, { error: 'Connecting your own GitHub account is unavailable.' }); return true;
        }
        const state = token(), verifier = token();
        res.setHeader('Set-Cookie', cookie(OAUTH_COOKIE, pack({ state, verifier, purpose: 'repositories', uid: session.id, exp: Date.now() + 600000 }), 600));
        redirect(github + '/login/oauth/authorize?' + new URLSearchParams({
          client_id: credentials.clientId, redirect_uri: callback, state, scope: customerScopes.join(' '), login: session.login,
          code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
        }));
      } else if (path === '/github/disconnect-repositories' && req.method === 'POST') {
        // Revokes OdooTec's grant on GitHub and forgets the token; linked projects stop building until reconnected.
        if (!customerRepos || !session || req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Invalid disconnect request.' }); return true;
        }
        const access = await userToken(session.id);
        if (access) {
          try {
            await request(api + '/applications/' + encodeURIComponent(credentials.clientId) + '/grant', { method: 'DELETE',
              headers: { Authorization: 'Basic ' + Buffer.from(credentials.clientId + ':' + credentials.clientSecret).toString('base64'),
                Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ access_token: access }) });
          } catch (error) { if (error.status !== 404 && error.status !== 422) throw error; }
        }
        await githubAccounts.remove(session.id);
        send(200, { connected: false });
      } else if (path === '/github/repo-webhook' && req.method === 'POST') {
        await repositoryWebhook(req, send);
      } else if (path === '/github/login' && req.method === 'GET' && configured) {
        const state = token();
        const verifier = token();
        res.setHeader('Set-Cookie', cookie(OAUTH_COOKIE, pack({ state, verifier, exp: Date.now() + 600000 }), 600));
        redirect(github + '/login/oauth/authorize?' + new URLSearchParams({
          client_id: credentials.clientId, redirect_uri: callback, state,
          code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
        }));
      } else if (path === '/github/logout' && req.method === 'POST') {
        // Sign out: clears the cookies here and revokes this person's sessions on the server, so a
        // copied session cookie stops working too (CR1). Same-origin POST only, so another site
        // cannot sign a user out.
        if (req.headers.origin !== config.origin) { send(403, { error: 'Invalid sign-out request.' }); return true; }
        if (session) await revocations.revoke(session);
        res.setHeader('Set-Cookie', [SESSION_COOKIE, OAUTH_COOKIE, ...LEGACY_COOKIES].map(name => cookie(name, '', 0)));
        res.setHeader('Cache-Control', 'no-store');
        redirect('/projects');
      } else if (path === '/github/callback' && req.method === 'GET' && configured) {
        const state = unpack(req, OAUTH_COOKIE);
        res.setHeader('Set-Cookie', cookie(OAUTH_COOKIE, '', 0));
        // Cancel on GitHub's repository screen: back to Projects, and no automatic prompt for 30 days.
        if (state?.purpose === 'repositories' && url.searchParams.get('error') && state.state === url.searchParams.get('state')) {
          res.setHeader('Set-Cookie', [cookie(OAUTH_COOKIE, '', 0), cookie('hmlab_connect_later', '1', 2592000)]);
          redirect('/projects');
          return true;
        }
        const code = url.searchParams.get('code');
        if (!code || !state || state.state !== url.searchParams.get('state')) {
          send(400, { error: 'Invalid or expired GitHub sign-in. Start again from Projects.' });
          return true;
        }
        const auth = await request(github + '/login/oauth/access_token', {
          method: 'POST', headers: { Accept: 'application/json' },
          body: new URLSearchParams({ client_id: credentials.clientId, client_secret: credentials.clientSecret,
            redirect_uri: callback, code, code_verifier: state.verifier })
        });
        const user = await apiRequest('/user', auth.access_token);
        if (state.purpose === 'repositories') {
          // Second authorization (Connect GitHub): bound to the signed-in creator who started it.
          const scopes = grantedScopes(auth.scope);
          if (!customerRepos || !session || session.id !== state.uid || user.id !== session.id || !await creatorGrant(session)) {
            send(403, { error: 'Sign in with the same GitHub account, then connect GitHub again from Projects.' });
          } else if (!scopes) send(403, { error: 'Allow repository and webhook access on GitHub to create projects in your own account.' });
          else {
            await githubAccounts.save({ id: user.id, login: user.login }, sealToken(credentials.projectKey, user.id, auth.access_token), scopes);
            redirect('/projects?github=connected');
          }
          return true;
        }
        const owner = ownerSession(user), member = (await dynamicProjects()).some(p=>projectRole(user,ownerSession,p.record.data));
        const creator = !owner && await creatorGrant(user), projectAccess = owner || member || Boolean(creator);
        const saasViewer = !owner && !member && await canViewSaas(user);
        if (!projectAccess && !saasViewer) {
          send(403, { error: 'This GitHub account has no access to OdooTec Projects.' });
          return true;
        }
        // A creator's sign-in token replaces their saved Connect GitHub token when it carries the same access.
        if (creator && customerRepos && credentials.projectKey) {
          try {
            if (await refreshCreatorToken({ accounts: githubAccounts, user, scope: auth.scope,
              seal: id => sealToken(credentials.projectKey, id, auth.access_token) })) console.info('Refreshed the saved GitHub token of ' + user.login + ' at sign-in.');
          } catch (error) { console.warn('Could not refresh the saved GitHub token of ' + user.login + ': ' + error.message); }
        }
        res.setHeader('Set-Cookie', [cookie(OAUTH_COOKIE, '', 0),
          cookie(SESSION_COOKIE, pack({ login: user.login, id:user.id, iat: Date.now(), exp: Date.now() + SESSION_MS }), SESSION_MS / 1000)]);
        // Odoo.sh-style first sign-in: a new creator (no project, no SaaS access, GitHub not connected,
        // not postponed) goes straight on to Connect GitHub. Collaborators and viewers never do.
        const newCreator = customerRepos && creator && !member && !saasViewer && !/(?:^|;\s*)hmlab_connect_later=1(?:;|$)/.test(req.headers.cookie || '') &&
          !await userToken(user.id);
        redirect(newCreator ? '/github/connect-repositories' : projectAccess ? '/projects' : '/projects?screen=saas-subscriptions');
      } else if (path === '/api/projects' && req.method === 'POST') {
        const creator = session && !ownerSession(session) ? await creatorGrant(session) : null;
        if (session && !ownerSession(session) && !creator) { send(403, { error: 'Only the platform owner can create projects.' }); return true; }
        if (creator && !customerRepos && !url.searchParams.has('newRepository')) { send(403, { error: 'Project creators can create new repositories only.' }); return true; }
        if (!session) send(401, { error: 'Sign in with an authorized GitHub account.' });
        else if (req.headers.origin !== config.origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Invalid project request.' });
        } else if (url.searchParams.has('repository') || url.searchParams.has('newRepository')) {
          if (!projectMaps || !credentials.projectKey || !(projectAdministrator || creator)) {
            send(403, { error: 'Project provisioning is unavailable for this account.' });
          } else {
            let raw = '';
            for await (const chunk of req) {
              raw += chunk;
              if (Buffer.byteLength(raw) > 512) {
                send(413, { error: 'Subscription request is too large.' });
                return true;
              }
            }
            let code, releaseId;
            try { ({ code, releaseId } = JSON.parse(raw)); } catch { /* The form requires a valid code. */ }
            code = typeof code === 'string' ? code.trim().toUpperCase() : '';
            // Self-service: no code means a free trial of a new repository.
            const customerAccess = creator && customerRepos ? await userToken(session.id) : null;
            if (creator && customerRepos && !customerAccess) { send(409, { error: 'Connect your GitHub account first.' }); return true; }
            const trial = !code && creator && selfService && selfService.trialProjects > 0 && (url.searchParams.has('newRepository') || Boolean(customerAccess));
            if (trial && releaseId === undefined) releaseId = trialReleases()[0]?.id;
            if (trial && !trialReleases().some(item => item.id === releaseId)) {
              send(400, { error: 'Free trials offer ' + selfService.trialEditions.join(' and ') + ' editions only. Enter a subscription code for other editions.' });
              return true;
            }
            if (!trial && !/^SUB-[A-F0-9]{24}$/.test(code)) {
              send(400, { error: 'Enter a valid subscription code.' });
              return true;
            }
            if (releaseId !== undefined && !releaseCatalog(config.provisioning).some(item => item.id === releaseId)) {
              send(400, { error: 'Choose an available Odoo version and edition.' });
              return true;
            }
            const chosen = customerAccess && !url.searchParams.has('newRepository') ? url.searchParams.get('projectName') : null;
            const name = url.searchParams.has('newRepository') ? url.searchParams.get('newRepository')
              : chosen !== null ? chosen.toLowerCase()
              : customerAccess ? projectNameFromRepository(String(url.searchParams.get('name') || '').split('/')[1] || '')
              : String(url.searchParams.get('name') || '').split('/')[1]?.toLowerCase();
            const [status, body] = await locked([CAPACITY], {by:session.login, label:'creating project ' + String(name || '').slice(0, 60)}, async () => {
              // Refused before any trial or quota is used.
              if (typeof name === 'string' && slug.test(name) && await deletedName(name) &&
                  (await catalogRequest(projectMaps + '/project-' + name)).status === 404) return [409, deletedNameError];
              // Counted under CAPACITY, so two requests cannot both take the last place.
              if (creator && await creatorUsage(session.id, name) >= creator.maxProjects)
                return [409, { error: 'You have reached your limit of ' + creator.maxProjects + ' projects. Ask the platform owner for more.' }];
              if (trial) {
                if (typeof name !== 'string' || !slug.test(name)) return [400, { error: 'Use a repository name of up to 30 lowercase letters, numbers, and hyphens. Start and end with a letter or number.' }];
                if (await creatorUsage(session.id, name, true) >= selfService.trialProjects)
                  return [409, { error: 'Your free trial is already in use. Enter a subscription code to create another project.' }];
                if (await trialsRunning(name) >= selfService.maxTrials)
                  return [409, { error: 'Free trials are full right now. Try again later or enter a subscription code.' }];
                code = trialCode(session.id, name);
                if (!await projectSubscriptions.reserveTrial(code, name, session.id, selfService.trialProjects,
                  { days: selfService.trialDays, staging: selfService.trialStaging, development: selfService.trialDevelopment }))
                  return [409, { error: 'You have used your free trial. Enter a subscription code to create a project.' }];
              }
              const owned = creator && { id: session.id, login: session.login, trial: Boolean(trial) };
              const pilot = customerAccess ? (url.searchParams.has('newRepository')
                ? await createCustomerRepository(name, url.searchParams.get('account'), code, releaseId, owned, customerAccess)
                : await createDynamicProject(url.searchParams.get('repository'), url.searchParams.get('name'), code, releaseId, owned, { token: customerAccess, projectName: name }))
                : url.searchParams.has('newRepository')
                ? await createRepository(name, code, releaseId, owned, !creator && url.searchParams.get('account') || config.owner)
                : await createDynamicProject(url.searchParams.get('repository'), url.searchParams.get('name'), code, releaseId);
              if (pilot?.error) return [pilot === noStorage ? 409 : 400, { error: pilot.error }];
              if (pilot) return [201, { project: pilot.project }];
              return [400, { error: 'Choose a supported private repository from the GitHub App installation.' }];
            }, CREATE_WAIT);
            send(status, body);
          }
        } else {
          const pilot = pilots.find(candidate => candidate.project === url.searchParams.get('project')) ||
            (!url.searchParams.has('project') && config);
          if (!pilot) send(400, { error: 'Unknown project.' });
          else send(201, { repository: await createProject(pilot) });
        }
      } else send(404, { error: 'Page unavailable.' });
    } catch (error) {
      // Users never see internal addresses or Kubernetes details; the reference finds the full error here.
      const reference = randomBytes(4).toString('hex');
      console.error('Request failed [' + reference + ']', req.method, path, error.message);
      send(error.status||502, { error: publicError(error.message, reference) });
    }
    return true;
  };
  // Audit Logs (project-audit.mjs): every audited request is recorded once it is answered, including refusals.
  const auditRepeat=repeatFilter();
  const auditEnvironment=(pilot,branch)=>{
    const data=pilot?.record?.data;
    if(!data||!branch||branch===data.branch)return {environment:'production',branch:data?.branch||''};
    if(stagingEnvironments(data).some(s=>s.branch===branch||(branch==='staging'&&s.legacy)))return {environment:'staging',branch};
    return {environment:'development',branch};
  };
  const recordAudit=(entry)=>auditLog?auditLog.append(entry):Promise.resolve(false);
  const handler = async (req, res, send) => {
    const context={};req.hmlabAudit=context;
    let reply=null;
    const answer=(status,body)=>{reply={status,body};return send(status,body);};
    const handled=await routeRequest(req,res,answer);
    if(handled&&auditLog)try{
      const url=new URL(req.url,'http://localhost');
      let {session,pilot}=context,project=pilot?.project;
      const status=reply?.status??res.statusCode;
      if(url.pathname==='/api/projects'&&req.method==='POST'&&status===201&&typeof reply?.body?.project==='string'){
        session=sessionFor(req);project=reply.body.project;
        if(session)await recordAudit({project,environment:'production',branch:'',githubId:session.id,login:session.login,action:'Create project',result:'done',detail:''});
        return handled;
      }
      if(!session||!project)return handled;
      const audited=auditAction(req.method,url.pathname,url.searchParams,req.hmlabAuditInput);
      const outcome=audited&&auditResult(status,reply?.body);
      if(!outcome)return handled;
      const place=audited.environment==='production'||audited.environment===''?{environment:audited.environment,branch:audited.environment?pilot.record?.data?.branch||'':''}
        :audited.environment==='staging'?{environment:'staging',branch:audited.branch||''}:auditEnvironment(pilot,audited.branch);
      if(audited.repeat&&!auditRepeat([session.id,project,place.branch,audited.action,audited.detail,outcome.result].join('\u0000')))return handled;
      const action=audited.action==='Rebuild'&&place.environment==='staging'?'Rebuild with fresh data':audited.action;
      await recordAudit({project,...place,githubId:session.id,login:session.login,action,result:outcome.result,
        detail:[audited.detail,outcome.reason&&(outcome.result==='refused'?'Refused: ':'Failed: ')+outcome.reason].filter(Boolean).join(' · ')});
    }catch(error){console.error('Audit log:',error.message);}
    return handled;
  };
  const shells=projectShell({config,kubernetes,audit:async(req,project,branch,scope,action,result,detail)=>{
    // Shell opened, closed and refused (SaaS subscription shells belong to the platform owner, not a project log).
    const session=sessionFor(req);if(scope==='saas'||!session||!project)return;
    const parent=(await dynamicProjects()).find(p=>p.project===project);if(!parent)return;
    await recordAudit({project,...auditEnvironment(parent,branch),githubId:session.id,login:session.login,action,result,detail});
  },isOwner:req=>Boolean(sessionFor(req)),actor:req=>sessionFor(req)?.login||'unknown',authorize:async(req,name,branch,scope)=>{if(scope==='saas')return Boolean(resolveSaasShell && ownerSession(sessionFor(req)));const {role,pilot}=await accessProject(sessionFor(req),name);if(pilot?.record?.data.saasOrderId)return ownerSession(sessionFor(req));return role==='admin'||role==='developer'&&stagingAccess(pilot.record.data,branch,stagingEnvironments);},resolve:async(project,branch,scope)=>{
    if(scope==='saas')return resolveSaasShell?.(project,branch);
    const parent=(await dynamicProjects()).find(p=>p.project===project);
    if(!parent || parent.record.data.saasRetirement)return null;
    // Production, a configured Staging, or a running Development instance (administrators only, see authorize).
    return branchPilot(parent,branch);
  }});
  handler.upgrade=shells.upgrade;
  handler.reserveManaged = reserveManaged;
  handler.removeDemo = demoMode ? removeDemo : null;
  handler.managedSizing = managedSizing;
  handler.managedSizingDefaults = managedSizingDefaults;
  handler.saasAddressAvailable = saasAddressAvailable;
  handler.resolveSaasRepository = resolveSaasRepository;
  handler.listSaasRepositoryCommits = listSaasRepositoryCommits;
  handler.demoRepositories = demoMode ? demoRepositories : null;
  handler.packageRepositories = demoMode ? null : packageRepositories;
  handler.demoBranches = demoMode ? demoBranches : null;
  handler.saasOdooReleases = () => releaseCatalog(config.provisioning)
    .filter(release => /@sha256:[a-f0-9]{64}$/.test(release.image) && !restrictedRelease(release))
    .map(({ id, version, edition }) => ({ id, version, edition }));
  handler.statusManaged = statusManaged;
  handler.managedSteps = managedSteps;
  handler.retryManaged = retryManaged;
  handler.managedLifecycle = managedLifecycle;
  handler.managedUsers = managedUsers;
  handler.managedRetirement = retirement.action;
  handler.managedRestore = managedRestore;
  handler.managedOperations = managedOperations;
  handler.managedResources = managedResources;
  handler.managedDatabase = managedDatabase;
  handler.managedUpdates = async(id,input,solution)=>{
    const [status,body]=await updates.request(id,input,solution);
    return {status,body};
  };
  handler.managedRollout = managedSaasEnabled && builds && readKitRelease ? updates.rollout : null;
  handler.accessManaged = accessManaged;
  handler.resetManagedPassword = resetManagedPassword;
  handler.configured = configured;
  handler.isSignedIn = req => Boolean(sessionFor(req));
  handler.canUseShellAssets = async req => {const session=sessionFor(req);return ownerSession(session)||Boolean(session&&(await dynamicProjects()).some(p=>projectRole(session,ownerSession,p.record.data)));};
  handler.removeDueTrials = removeDueTrials;
  handler.startDeletion = startDeletion;
  handler.resumeDeletions = resumeDeletions;
  handler.isOwner = req => ownerSession(sessionFor(req));
  handler.creatorUsage = id => creatorUsage(id);
  handler.creatorNotifications = creatorNotifications;
  handler.identity = sessionFor;
  handler.isOwnerIdentity = ownerSession;
  // Settings → Trials (owner only): who used a free trial, on which projects, and whether those still
  // exist. A trial can be given back only when none of its projects exists any more.
  const trialLogins = new Map();
  async function trialLogin(id, records) {
    const own = records.find(d => d.createdById === id && /^[A-Za-z0-9-]{1,39}$/.test(d.createdBy || ''));
    if (own) return own.createdBy;
    if (trialLogins.has(id)) return trialLogins.get(id);
    let login = null;
    try { login = (await apiRequest('/user/' + id, await installationToken())).login || null; }
    catch (error) { if (error.status !== 404) return null; }
    trialLogins.set(id, login);
    return login;
  }
  async function trialAccounts() {
    if (!projectSubscriptions?.trialUsers) return null;
    const records = (await dynamicProjects()).map(p => p.record.data);
    const users = await projectSubscriptions.trialUsers();
    const accounts = [];
    for (const user of users) {
      const projects = user.projects.map(name => {
        const d = records.find(r => r.name === name && r.createdById === user.userId);
        const state = !d ? 'deleted' : d.deleting ? 'deleting' : d.trial === 'true' ? (expired(d) ? 'expired' : 'running') : 'subscribed';
        return { name, state, expiresAt: d?.expiresAt || null, removesAt: d ? trialRemovalDate(d, selfService) : null };
      });
      accounts.push({ id: user.userId, login: await trialLogin(user.userId, records), projects,
        canReset: projects.every(p => p.state === 'deleted') });
    }
    return accounts.sort((a, b) => String(a.login || a.id).localeCompare(String(b.login || b.id)));
  }
  handler.trialAccounts = trialAccounts;
  handler.resetTrial = async (id, expected) => {
    const account = (await trialAccounts() || []).find(a => a.id === id);
    if (!account) return [404, { error: 'This GitHub account has no trial to reset.' }];
    if (JSON.stringify(account.projects.map(p => p.name)) !== JSON.stringify(expected))
      return [409, { error: 'This trial changed. Refresh and try again.' }];
    if (!account.canReset) return [409, { error: 'Delete the trial project first: a trial is given back only when its project no longer exists.' }];
    if (!await projectSubscriptions.resetTrial(id, expected, expected.map(name => trialCode(id, name))))
      return [409, { error: 'This trial changed. Refresh and try again.' }];
    return [200, { login: account.login }];
  };
  handler.lookupGithubUser = async login => {
    try {
      const user = await apiRequest('/users/' + encodeURIComponent(login), await installationToken());
      return user.type === 'User' ? publicProfile(user) : null;
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  };
  return handler;
}
