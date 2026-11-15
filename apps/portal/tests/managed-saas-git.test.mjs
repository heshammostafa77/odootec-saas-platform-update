import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {seedManagedRepository} from '../chart/app/managed-saas.mjs';

test('approved Git tree is seeded atomically and replay leaves both branches and the source unchanged', async t => {
  if (process.platform === 'win32') return t.skip('Requires POSIX Git wrapper.');
  const dir = mkdtempSync(join(tmpdir(),'hmlab-managed-git-'));
  const originalPath = process.env.PATH;
  t.after(()=>{process.env.PATH=originalPath;rmSync(dir,{recursive:true,force:true});});
  const binary = execFileSync('which',['git'],{encoding:'utf8'}).trim();
  const git = (repo,...args) => execFileSync(binary,['-C',repo,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const source = join(dir,'source'), target = join(dir,'target');
  git(dir,'init','--quiet','-b','main',source);
  git(dir,'init','--quiet','-b','main',target);
  const commit = (repo,message) => {
    git(repo,'add','.');
    git(repo,'-c','user.name=Test','-c','user.email=test@example.test','commit','-qm',message);
    return git(repo,'rev-parse','HEAD');
  };
  writeFileSync(join(source,'addon.txt'),'approved');
  const approved = commit(source,'Approved');
  writeFileSync(join(source,'addon.txt'),'newer unapproved revision');
  const latest = commit(source,'Later');
  writeFileSync(join(target,'README.md'),'Initial repository');
  const initial = commit(target,'Initial');
  const remote = join(dir,'remote.git');
  git(dir,'clone','--quiet','--bare',target,remote);
  writeFileSync(join(dir,'git'),`#!/bin/sh
bin=${JSON.stringify(binary)}
for arg do
  case "$arg" in
    https://github.com/test/template.git) set -- "$@" ${JSON.stringify(pathToFileURL(source).href)} ;;
    https://github.com/test/target.git) set -- "$@" ${JSON.stringify(pathToFileURL(remote).href)} ;;
    *) set -- "$@" "$arg" ;;
  esac
  shift
done
exec "$bin" "$@"
`,{mode:0o700});
  process.env.PATH = dir + ':' + originalPath;
  const request = {source:'test/template',revision:approved,target:'test/target',initialHead:initial,access:'fixture'};
  const seeded = await seedManagedRepository(request);
  assert.notEqual(seeded,approved);
  assert.equal(git(remote,'rev-parse','main'),seeded);
  assert.equal(git(remote,'rev-parse','PRD'),seeded);
  assert.equal(git(remote,'show','PRD:addon.txt'),'approved');
  assert.equal(git(source,'rev-parse','main'),latest);
  assert.equal(await seedManagedRepository({...request,initialHead:seeded}),seeded);
  await assert.rejects(seedManagedRepository({...request,revision:latest,initialHead:seeded}),/Could not seed/);
});
