import {memorySettings, quantity, resourceProfile} from './staging-capacity.mjs';

export const saasSizingDefaults = {
  databaseGiB: 2, backupGiB: 2,
  odooCpuMillis: 1000, odooMemoryMiB: 1024,
  // PostgreSQL gets 2 cores like Git production projects (productionResources.database).
  postgresCpuMillis: 2000, postgresMemoryMiB: 1024
};

// Backups follow the shared 7 daily / 4 weekly / 3 monthly policy; there is no per-subscription retention.
export function validSaasSizing(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const bounds = {
    databaseGiB:[2,1024], backupGiB:[2,1024],
    odooCpuMillis:[250,16000], odooMemoryMiB:[512,65536],
    postgresCpuMillis:[500,16000], postgresMemoryMiB:[1024,65536]
  };
  const entries = Object.entries(bounds);
  if (!entries.every(([key,[min,max]]) => Number.isInteger(input[key]) && input[key]>=min && input[key]<=max)) return null;
  return Object.fromEntries(entries.map(([key]) => [key,input[key]]));
}

// Demo engine only (github.demos.sizing): demos are short-lived with one or two users, so their
// volumes may be 1 GiB. Missing keys keep the SaaS defaults; returns null when a value is invalid.
export function demoSaasSizing(input) {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) return null;
  const values = {...saasSizingDefaults, ...input};
  const bounds = {
    databaseGiB:[1,1024], backupGiB:[1,1024],
    odooCpuMillis:[250,16000], odooMemoryMiB:[512,65536],
    postgresCpuMillis:[500,16000], postgresMemoryMiB:[1024,65536]
  };
  if (Object.keys(input).some(key => !(key in bounds))) return null;
  const entries = Object.entries(bounds);
  if (!entries.every(([key,[min,max]]) => Number.isInteger(values[key]) && values[key]>=min && values[key]<=max)) return null;
  return Object.fromEntries(entries.map(([key]) => [key,values[key]]));
}

// The limits are the plan's; github.provisioning.memory.saas.odoo.request lowers only what is reserved.
export function saasWorkloadResources(sizing, settings) {
  const profile = resourceProfile(settings, true);
  const odooRequest = memorySettings(settings)?.saas?.odoo?.request;
  const odooLimit = sizing.odooMemoryMiB + 'Mi';
  const odooRequests = odooRequest ? {...profile.odoo.requests, memory: quantity(odooRequest) > quantity(odooLimit) ? odooLimit : odooRequest} : profile.odoo.requests;
  return {
    ...profile,
    odoo: {...profile.odoo, requests:odooRequests, limits:{cpu:sizing.odooCpuMillis+'m', memory:odooLimit}},
    database: {...profile.database, limits:{cpu:sizing.postgresCpuMillis+'m', memory:sizing.postgresMemoryMiB+'Mi'}}
  };
}

export function saasProvisioningOverrides(sizing, settings) {
  const larger = sizing.databaseGiB > 2 || sizing.backupGiB > 2;
  return {storageSize:sizing.databaseGiB+'Gi', buildBackupSize:sizing.backupGiB+'Gi',
    ...(larger && settings.legacyProjectStorageClass && {storageClass:settings.legacyProjectStorageClass})};
}
