#!/usr/bin/env node
// Print the project database NetworkPolicies for existing tenants as a Kubernetes List.
// Read-only: review the output, then `kubectl apply --dry-run=server -f -` and `kubectl apply -f -`.
// New projects get the same policy from the portal when they are provisioned.
//   node scripts/database-policies.mjs [--namespace hmlab-projects] [--only <project>]...
import { execFileSync } from 'node:child_process';
import { databasePolicyName, databasePolicySpec } from '../apps/portal/chart/app/database-policy.mjs';

const args = process.argv.slice(2);
let namespace = 'hmlab-projects';
const only = [];
for (let index = 0; index < args.length; index++) {
  if (args[index] === '--namespace') namespace = args[++index];
  else if (args[index] === '--only') only.push(args[++index]);
  else throw Error('Unknown argument ' + args[index]);
}

const clusters = JSON.parse(execFileSync('kubectl', ['get', 'clusters.postgresql.cnpg.io', '-n', namespace, '-o', 'json'],
  { encoding: 'utf8', maxBuffer: 64 << 20 })).items;
const items = [];
for (const cluster of clusters) {
  const project = cluster.metadata.labels?.['hmlab.io/project'];
  if (!project || cluster.metadata.name !== project + '-db') {
    console.error('Skipping ' + cluster.metadata.name + ': not a portal project database.');
    continue;
  }
  if (only.length && !only.includes(project)) continue;
  const labels = { 'hmlab.io/project': project };
  const mode = cluster.metadata.labels['hmlab.io/proxy-mode'];
  if (mode) labels['hmlab.io/proxy-mode'] = mode;
  items.push({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: databasePolicyName(project), namespace, labels }, spec: databasePolicySpec(project) });
}
const missing = only.filter(project => !items.some(item => item.metadata.labels['hmlab.io/project'] === project));
if (missing.length) throw Error('No project database for ' + missing.join(', '));
console.error(items.length + ' database policies for ' + namespace + '.');
console.log(JSON.stringify({ apiVersion: 'v1', kind: 'List', items }, null, 2));
