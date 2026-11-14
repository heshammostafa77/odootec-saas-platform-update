import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

test('portal ConfigMap packages every relative JavaScript dependency',()=>{
 const template=readFileSync(new URL('../chart/templates/setup.yaml',import.meta.url),'utf8').split('\n---')[0];
 const packaged=new Map([...template.matchAll(/\.Files.Get "app\/([^"\n]+)"/g)]
   .map(([,file])=>[file.replace(/\.gz$/,''),file]));
 assert.ok(packaged.has('server.mjs'));
 for(const [module,file] of packaged){
  if(!module.endsWith('.mjs'))continue;
  const content=readFileSync(new URL('../chart/app/'+file,import.meta.url));
  const source=(file.endsWith('.gz')?gunzipSync(content):content).toString('utf8');
  for(const match of source.matchAll(/(?:from\s+|import\s*\()\s*['"]\.\/([^'"]+\.mjs)['"]/g)){
   assert.ok(packaged.has(match[1]),`${module} requires ${match[1]} in the deployed ConfigMap`);
  }
 }
});
