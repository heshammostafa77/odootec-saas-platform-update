#!/usr/bin/env node
// Offline policy inspection. Never collects a live snapshot or executes a plan.
import {readFileSync} from 'node:fs';
import {admitCloud} from '../runtime/cloud-capacity.mjs';
import {captureStorageReceipt,planStorageCleanup} from '../runtime/cloud-storage.mjs';
const [command,...args]=process.argv.slice(2);
const schemas={'admit':['snapshot','demand','policy'],'capture-storage':['snapshot','identity'],'cleanup-storage':['snapshot','receipt']};
try {
  const expected=schemas[command];
  if (!expected) throw Error('Use admit, capture-storage or cleanup-storage with explicit local JSON file arguments');
  const values={};
  for(let i=0;i<args.length;i+=2) {
    const name=args[i].slice(2);
    if(!args[i].startsWith('--') || !expected.includes(name) || name in values || !args[i+1])
      throw Error('Unknown, repeated or missing local-file argument');
    values[name]=JSON.parse(readFileSync(args[i+1],'utf8').replace(/^\uFEFF/,''));
  }
  if(expected.some(k=>!(k in values))) throw Error('Missing required local-file argument');
  const r=command==='admit'?admitCloud(values.snapshot,values.demand,values.policy):
    command==='capture-storage'?captureStorageReceipt(values.snapshot,values.identity):planStorageCleanup(values.snapshot,values.receipt);
  console.log(JSON.stringify(r,null,2));
} catch(e) {
  // No raw files, object bodies, credentials or API responses in diagnostics.
  console.error(JSON.stringify({executed:false,status:'blocked',code:e.code||'INVALID_INPUT',message:e.message}));
  process.exitCode=2;
}
