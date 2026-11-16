import {productionResources} from './staging-capacity.mjs';

export const saasSizingDefaults = {
  databaseGiB: 2, backupGiB: 2, retentionDays: 10,
  odooCpuMillis: 1000, odooMemoryMiB: 1024,
  // PostgreSQL gets 2 cores like Git production projects (productionResources.database).
  postgresCpuMillis: 2000, postgresMemoryMiB: 1024
};

export function validSaasSizing(input, {legacyRetention = false} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const bounds = {
    databaseGiB:[2,1024], backupGiB:[2,1024], retentionDays:[1,365],
    odooCpuMillis:[250,16000], odooMemoryMiB:[512,65536],
    postgresCpuMillis:[500,16000], postgresMemoryMiB:[1024,65536]
  };
  const entries = Object.entries(bounds);
  if (!entries.every(([key,[min,max]]) => (key==='retentionDays' && legacyRetention && input[key]===null) ||
    (Number.isInteger(input[key]) && input[key]>=min && input[key]<=max))) return null;
  return Object.fromEntries(entries.map(([key]) => [key,input[key]]));
}

export function saasWorkloadResources(sizing) {
  return {
    ...productionResources,
    odoo: {...productionResources.odoo, limits:{cpu:sizing.odooCpuMillis+'m', memory:sizing.odooMemoryMiB+'Mi'}},
    database: {...productionResources.database, limits:{cpu:sizing.postgresCpuMillis+'m', memory:sizing.postgresMemoryMiB+'Mi'}}
  };
}

export function saasProvisioningOverrides(sizing, settings) {
  const larger = sizing.databaseGiB > 2 || sizing.backupGiB > 2;
  return {storageSize:sizing.databaseGiB+'Gi', buildBackupSize:sizing.backupGiB+'Gi',
    ...(larger && settings.legacyProjectStorageClass && {storageClass:settings.legacyProjectStorageClass})};
}
