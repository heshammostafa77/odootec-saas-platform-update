import { mergeVersionCheck } from './branch-releases.mjs';
import { mergedByTrailer } from './project-history.mjs';

// Merging changes Git only: databases are never copied. A Staging or Development branch may be merged
// into PRD or into another Staging or Development branch; Production is never a merge source. The
// target's own pipeline then builds it (PRD keeps its checks, backups and rollout).
//
// Gates: into PRD, Production must be Ready on its current commit, a Staging source Ready on its
// commit, and a Development source must have passed checks for its exact commit. Into Staging or
// Development, the source must have passed (Staging Ready on its commit, Development checks passed)
// and the target must have no build or rollout running.
const terminalPhases = new Set(['succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required']);
export async function mergeBranchCode({provisioning, pilot, source, target, stages, expired, buildLock, kubernetes, apiRequest, installationToken, listBuilds, confirm, mergedBy}) {
  const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
  const data = pilot.record.data;
  target = target || data.branch;
  const valid = name => typeof name === 'string' && name && name.length <= 255 && !['.', '..'].includes(name);
  if (!valid(source) || !valid(target) || source === target) fail('Choose two different branches of this project.', 400);
  const kindOf = branch => {
    if (branch === data.branch) return {type: 'production', label: 'Production', deployment: pilot.workloadDeployment};
    const stage = stages.find(s => s.branch === branch);
    if (stage && (!stage.configured || stage.deleting)) fail('Wait until Staging ' + branch + ' is configured (or finishes deleting).');
    return stage ? {type: 'staging', label: 'Staging', deployment: stage.name + '-odoo'} : {type: 'development', label: 'Development'};
  };
  const from = kindOf(source), into = kindOf(target);
  if (from.type === 'production') fail('Production cannot be merged into other branches. Merge a Staging or Development branch instead.', 400);
  // Staging and Production hold Production's data, so a merge into them keeps one Odoo version (branch-releases.mjs).
  const versions = mergeVersionCheck(provisioning, data, {source, sourceType: from.type, target, targetType: into.type});
  if (versions.error) fail(versions.error);
  if (!data.provisioned || data.deleting || expired(data)) fail('This project is suspended, deleting, or not provisioned.');
  const token = await installationToken(data.fullName), repo = '/repos/' + data.fullName;
  const branchHead = async branch => {
    try { return (await apiRequest(repo + '/branches/' + encodeURIComponent(branch), token)).commit.sha; }
    catch (error) { if (error.status === 404) fail('Branch ' + branch + ' no longer exists on GitHub.', 404); throw error; }
  };
  const baseSha = await branchHead(target), headSha = await branchHead(source);
  if (confirm && (confirm.project !== data.name || confirm.baseSha !== baseSha || confirm.headSha !== headSha)) fail('Branches changed since the preview. Close this dialog and review the merge again.');
  const builds = async branch => (await listBuilds?.(data.name, branch)) || [];
  const ready = async (kind, branch, sha) => {
    const result = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + kind.deployment);
    const reason = await notReadyReason({label: kind.label, branch, sha, result, buildLock, builds: () => builds(branch)});
    if (reason) fail(reason); // The reason already says what to do (push again, wait for the build).
  };
  // The source has passed: a deployed environment is Ready on its commit; Development checks passed.
  // Production is checked first when it is the target, so its state is reported before the source's.
  if (into.type === 'production') await ready(into, target, baseSha);
  let checksPassed = true;
  if (from.type === 'development') {
    checksPassed = (await builds(source)).some(b => b.sha === headSha && b.branch === source && b.phase === 'succeeded' && (b.development || b.environmentType === 'development'));
  } else await ready(from, source, headSha);
  if (into.type !== 'production') {
    // A Staging or Development target may be on a failed commit (a merge can fix it), but nothing may be running.
    if (into.type === 'staging') {
      const live = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + into.deployment);
      if (live.status === 200 && live.data.metadata.annotations?.[buildLock]) fail(into.label + ' (' + target + ') has a build in progress. Wait for it to finish.');
    }
    if ((await builds(target)).some(b => b.branch === target && !terminalPhases.has(b.phase)))
      fail(into.label + ' (' + target + ') has a build in progress. Wait for it to finish.');
  }
  const comparison = await apiRequest(repo + '/compare/' + baseSha + '...' + headSha, token);
  const preview = {project:data.name,source,...(versions.warning && {versionWarning:versions.warning}),sourceType:from.type,checksPassed,target,targetType:into.type,baseSha,headSha,status:comparison.status,
    ahead:comparison.ahead_by,behind:comparison.behind_by,
    commits:(comparison.commits || []).map(c => ({id:c.sha,message:c.commit.message.split('\n')[0]})),
    files:(comparison.files || []).map(f => ({name:f.filename,status:f.status,additions:f.additions,deletions:f.deletions})),
    filesMayBeTruncated:(comparison.files || []).length >= 300};
  if (!confirm) return preview;
  if (!comparison.ahead_by) return {...preview,merged:false,unchanged:true};
  if (!checksPassed) fail('Development checks must pass for this exact commit before merging. Push to the branch and wait for its build to pass.');
  try {
    // Freeze the reviewed source commit; never force-update a branch or copy a database.
    const merged = await apiRequest(repo + '/merges', token, 'POST', {base:target,head:headSha,
      commit_message:'Merge ' + source + ' into ' + target + ' via OdooTec' + mergedByTrailer(mergedBy)});
    if (!merged?.sha) return {...preview,merged:false,unchanged:true};
    return {...preview,merged:true,sha:merged.sha};
  } catch (error) {
    if (error.status === 409) fail('GitHub found merge conflicts. Resolve them on GitHub, pass the source branch checks, then review again.');
    if (error.status === 403) fail('GitHub denied the merge. Check branch protection and the app’s Contents write permission.',403);
    throw error;
  }
}

const short = sha => String(sha || '').slice(0, 7);
const failedPhases = new Set(['failed', 'rolled_back', 'recovery_required']);
const idlePhases = new Set(['succeeded', 'superseded', 'skipped']);

// Explain why an environment blocks promotion: the owner must know which branch to fix or wait for.
export async function notReadyReason({label, branch, sha, result, buildLock, builds}) {
  const where = label + ' (' + branch + ')';
  if (result.status !== 200) return where + ' has no running deployment.';
  const d = result.data;
  if (d.metadata.annotations?.[buildLock]) return where + ' has a build in progress. Wait for it to finish.';
  const deployed = d.spec.template.metadata.annotations?.['hmlab.io/git-revision'];
  if (deployed !== sha) {
    let build;
    try { build = (await builds() || []).find(b => b.sha === sha && b.branch === branch); } catch { build = undefined; }
    const running = deployed ? where + ' is still running ' + short(deployed) + '; ' : where + ' is not deployed; ';
    const latest = 'its latest commit ' + short(sha);
    if (build && failedPhases.has(build.phase)) {
      const why = String(build.message || '').split('\n')[0].trim().slice(0, 160);
      return running + latest + ' failed its build' + (why ? ' (' + why + ')' : '') + '. Fix ' + branch + ' and push again.';
    }
    if (build && !idlePhases.has(build.phase)) return running + latest + ' is still building (' + build.phase + '). Wait for it to finish.';
    return running + latest + ' was not deployed. Push to ' + branch + ' again or retry its build.';
  }
  const want = d.spec.replicas || 0, available = d.status?.availableReplicas || 0;
  if (!want) return where + ' is stopped (0 replicas). Start it first.';
  if (d.status?.observedGeneration !== d.metadata.generation || available !== want || d.status.updatedReplicas !== want) {
    return where + ' is not Ready yet (' + available + ' of ' + want + ' replicas available). Wait for the rollout to finish.';
  }
  return '';
}
