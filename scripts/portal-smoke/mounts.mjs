// Smoke-start shim (scripts/portal-smoke-start.sh): the cluster's mounted CA and token files do not exist
// locally, so they read as a placeholder; pg (the image's /opt/portal-catalog copy) comes from next to this file.
import fs from 'node:fs';
import Module, { syncBuiltinESMExports } from 'node:module';
const original = fs.readFileSync;
const mounted = p => /^\/(backup-ca|sftp-ca|portal-catalog-ca|var\/run\/secrets)\//.test(String(p));
fs.readFileSync = function (p, ...rest) {
  return mounted(p) ? (rest[0] ? 'placeholder' : Buffer.from('placeholder')) : original.call(this, p, ...rest);
};
syncBuiltinESMExports();
const resolve = Module._resolveFilename, local = Module.createRequire(process.env.SMOKE_PG_DIR + '/package.json');
Module._resolveFilename = function (request, parent, ...rest) {
  if (request === 'pg' && String(parent?.filename || '').startsWith('/opt/portal-catalog')) return local.resolve('pg');
  return resolve.call(this, request, parent, ...rest);
};
