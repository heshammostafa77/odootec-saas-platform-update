import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureJobDatabasePolicy } from '../chart/app/job-database-policy.mjs';

test('job database policy retries accept an existing identical rule and reject an unsafe conflict', async () => {
  let existing;
  const kubernetes = async (path, body, method) => {
    if (method === 'POST') {
      if (existing) return { status: 409 };
      existing = structuredClone(body);
      return { status: 201 };
    }
    assert.match(path, /\/networkpolicies\/sample-staging-job-db$/);
    return { status: 200, data: existing };
  };
  const ensure = () => ensureJobDatabasePolicy(kubernetes, 'projects', 'sample-staging');
  await ensure();
  await ensure();
  existing.spec.egress[0].to[0].podSelector.matchLabels['cnpg.io/cluster'] = 'other-db';
  await assert.rejects(ensure(), /Could not ensure scoped job database access/);
});
