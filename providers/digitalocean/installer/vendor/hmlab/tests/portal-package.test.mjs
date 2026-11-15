import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('portal ConfigMap packages every relative JavaScript dependency',()=>{
 const template=readFileSync(new URL('../chart/templates/setup.yaml',import.meta.url),'utf8').split('\n---')[0];
 const packaged=new Set([...template.matchAll(/\.Files.Get "app\/([^"\n]+)"/g)].map(m=>m[1]));
 assert.ok(packaged.has('server.mjs'));
 for(const file of packaged){
  if(!file.endsWith('.mjs'))continue;
  const source=readFileSync(new URL('../chart/app/'+file,import.meta.url),'utf8');
  for(const match of source.matchAll(/(?:from\s+|import\s*\()\s*['"]\.\/([^'"]+\.mjs)['"]/g)){
   assert.ok(packaged.has(match[1]),`${file} requires ${match[1]} in the deployed ConfigMap`);
  }
 }
});
