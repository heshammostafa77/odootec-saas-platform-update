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

// github.mjs ships only as github.mjs.gz and only server.mjs can load it (its own hook, after its static imports
// resolve). A static import of './github.mjs' anywhere else fails at startup: outage 2026-11-25, platform-setup 292.
test('no packaged module imports github.mjs statically', () => {
  const template = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8').split('\n---')[0];
  const files = [...template.matchAll(/\.Files.Get "app\/([^"\n]+\.mjs(?:\.gz)?)"/g)].map(([, file]) => file);
  assert.ok(files.includes('github.mjs.gz') && files.includes('saas-subscriptions.mjs'));
  for (const file of files) {
    const content = readFileSync(new URL('../chart/app/' + file, import.meta.url));
    const source = (file.endsWith('.gz') ? gunzipSync(content) : content).toString('utf8');
    assert.doesNotMatch(source, /(?:^|\n)\s*import\b[^;]*?from\s*['"]\.\/github\.mjs['"]/, file + ' imports github.mjs statically');
  }
});
