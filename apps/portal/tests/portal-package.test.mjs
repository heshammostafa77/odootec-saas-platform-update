import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

test('portal ConfigMap packages every relative JavaScript dependency',()=>{
 const template=readFileSync(new URL('../chart/templates/setup.yaml',import.meta.url),'utf8').split('\n---')[0];
 const packaged=new Map([...template.matchAll(/\.Files.Get "app\/([^"\n]+)"/g)]
   .map(([,file])=>[file.replace(/\.gz$/,''),file]));
 for(const file of readdirSync(new URL('../terminal-chart/modules',import.meta.url)))packaged.set(file.replace(/\.gz$/,''),file);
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
  // github.mjs.gz itself ships in the terminal-assets modules ConfigMap (terminal-chart/modules symlinks).
  files.push(...readdirSync(new URL('../terminal-chart/modules', import.meta.url)));
  assert.ok(files.includes('github.mjs.gz') && files.includes('saas-subscriptions.mjs'));
  for (const file of files) {
    const content = readFileSync(new URL('../chart/app/' + file, import.meta.url));
    const source = (file.endsWith('.gz') ? gunzipSync(content) : content).toString('utf8');
    assert.doesNotMatch(source, /(?:^|\n)\s*import\b[^;]*?from\s*['"]\.\/github\.mjs['"]/, file + ' imports github.mjs statically');
  }
});

// Every file server.mjs reads at startup must be in the ConfigMap. Outage 2026-11-26 (platform-setup 295):
// projects.html.gz left the release but the CSP list still read 'projects' + '.html.gz'.
test('every asset server.mjs reads is packaged', () => {
  const template = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8').split('\n---')[0];
  const packaged = new Set([...template.matchAll(/^  ([A-Za-z0-9._-]+):/gm)].map(([, name]) => name));
  // The static pages ship in the terminal-assets release (pages/ symlinks), merged into /app by a projected volume.
  for (const name of readdirSync(new URL('../terminal-chart/pages', import.meta.url))) packaged.add(name);
  for (const name of readdirSync(new URL('../terminal-chart/modules', import.meta.url))) packaged.add(name);
  assert.match(readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8'), /projected:[\s\S]*?printf "%s-pages"/, 'the portal mounts the pages ConfigMap into /app');
  const server = readFileSync(new URL('../chart/app/server.mjs', import.meta.url), 'utf8');
  const names = [...server.matchAll(/asset\('([^']+)'\)/g)].map(([, name]) => name);
  for (const [, list, suffix] of server.matchAll(/\[((?:'[^']+',?\s*)+)\][\s\S]{0,80}?asset\(page \+ '([^']+)'\)/g))
    names.push(...[...list.matchAll(/'([^']+)'/g)].map(([, page]) => page + suffix));
  assert.ok(names.includes('index.html.gz'), 'found ' + names);
  for (const name of names) assert.ok(packaged.has(name), name + ' is read by server.mjs but not packaged');
});

// Large modules ship in the terminal-assets release under a digest-named ConfigMap that Helm keeps, so a portal
// revision (and its rollback) always mounts the module code it was built with.
test('the portal mounts the modules ConfigMap named by the committed digest', () => {
  const setup = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8');
  assert.match(setup, /projected:[\s\S]*?printf "%s-modules-%s" \.Values\.terminal\.configMap \(\.Files\.Get "app\/modules\.digest" \| trim\)/);
  assert.doesNotMatch(setup, /"app\/github\.mjs\.gz"/);
  assert.match(readFileSync(new URL('../chart/.helmignore', import.meta.url), 'utf8'), /^app\/github\.mjs\.gz$/m);
  assert.match(readFileSync(new URL('../chart/app/modules.digest', import.meta.url), 'utf8'), /^[0-9a-f]{12}\n$/);
  const modules = readFileSync(new URL('../terminal-chart/templates/modules.yaml', import.meta.url), 'utf8');
  assert.match(modules, /helm\.sh\/resource-policy: keep/);
  assert.match(modules, /-modules-\{\{ \$digest \| sha256sum \| trunc 12 \}\}/);
});
