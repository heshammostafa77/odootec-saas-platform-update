#!/usr/bin/env node
// Print strategic-merge patches that add the L2 hardening and PGPASSWORD (security review N3)
// to existing tenant Odoo Deployments (read-only). New Deployments and every build rollout already get it.
// Applying a patch restarts that tenant's Odoo pod (Recreate strategy): do one at a time.
//   node scripts/odoo-pod-hardening.mjs [--namespace hmlab-projects] [--only <deployment>]...
import { execFileSync } from 'node:child_process';
import { hardenOdooPod } from '../apps/portal/chart/app/pod-hardening.mjs';

const args = process.argv.slice(2);
let namespace = 'hmlab-projects';
const only = [];
for (let index = 0; index < args.length; index++) {
  if (args[index] === '--namespace') namespace = args[++index];
  else if (args[index] === '--only') only.push(args[++index]);
  else throw Error('Unknown argument ' + args[index]);
}
const deployments = JSON.parse(execFileSync('kubectl', ['get', 'deployments', '-n', namespace, '-l', 'hmlab.io/project', '-o', 'json'],
  { encoding: 'utf8', maxBuffer: 64 << 20 })).items;
const patches = [];
for (const deployment of deployments) {
  const name = deployment.metadata.name;
  if (only.length && !only.includes(name)) continue;
  if (deployment.metadata.annotations?.['hmlab.io/build-lock']) {
    console.error('Skipping ' + name + ': a build holds the rollout lock.');
    continue;
  }
  const spec = hardenOdooPod(structuredClone(deployment.spec.template.spec));
  // env merges by name, so the patch only adds PGPASSWORD (N3) and leaves the other variables alone.
  const pick = list => (list || []).filter(c => c.securityContext).map(c => {
    const password = c.env?.find(e => e.name === 'PGPASSWORD' && e.valueFrom);
    return { name: c.name, securityContext: c.securityContext, ...(password && { env: [password] }) };
  });
  const patch = { spec: { template: { spec: { securityContext: spec.securityContext,
    containers: pick(spec.containers), ...(spec.initContainers?.length && { initContainers: pick(spec.initContainers) }) } } } };
  const before = JSON.stringify(deployment.spec.template.spec);
  const after = JSON.stringify({ ...deployment.spec.template.spec, ...spec });
  patches.push({ name, changed: before !== after, patch });
}
const missing = only.filter(name => !patches.some(item => item.name === name));
if (missing.length) throw Error('No unlocked tenant Deployment named ' + missing.join(', '));
console.error(patches.filter(item => item.changed).length + ' of ' + patches.length + ' Deployments need hardening.');
console.log(JSON.stringify(patches, null, 2));
