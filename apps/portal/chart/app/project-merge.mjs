import { mergedByTrailer } from './project-history.mjs';

// Promotion changes Git only. The existing PRD pipeline owns checks, backups and rollout.
export async function mergeBranchCode({pilot, source, stages, expired, buildLock, kubernetes, apiRequest, installationToken, listBuilds, confirm, mergedBy}) {
  const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
  const data = pilot.record.data;
  const stage = stages.find(s => s.configured && s.branch === source);
  if (!source || source.length > 255 || ['.', '..', data.branch].includes(source)) fail('Choose a Staging or Development branch from this project.', 400);
  if (!stage && stages.some(s => s.branch === source)) fail('Wait until this staging environment is configured.');
  const sourceType = stage ? 'staging' : 'development';
  if (!data.provisioned || data.deleting || expired(data)) fail('This project is suspended, deleting, or not provisioned.');
  const token = await installationToken(data.fullName), repo = '/repos/' + data.fullName;
  const base = await apiRequest(repo + '/branches/' + encodeURIComponent(data.branch), token);
  const head = await apiRequest(repo + '/branches/' + encodeURIComponent(source), token);
  const baseSha = base.commit.sha, headSha = head.commit.sha;
  if (confirm && (confirm.project !== data.name || confirm.baseSha !== baseSha || confirm.headSha !== headSha)) fail('Branches changed since the preview. Close this dialog and review the merge again.');
  for (const [label, branch, name, sha] of [['Production', data.branch, pilot.workloadDeployment, baseSha], ...(stage ? [['Staging', source, stage.name + '-odoo', headSha]] : [])]) {
    const result = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + name);
    const reason = await notReadyReason({label, branch, sha, result, buildLock, builds: () => listBuilds?.(data.name, branch)});
    if (reason) fail(reason + ' Close this dialog and review the merge again.');
  }
  const comparison = await apiRequest(repo + '/compare/' + baseSha + '...' + headSha, token);
  const checksPassed = stage ? true : (await listBuilds?.(data.name,source) || []).some(b => b.sha === headSha && b.branch === source && b.phase === 'succeeded' && (b.development || b.environmentType === 'development'));
  const preview = {project:data.name,source,sourceType,checksPassed,target:data.branch,baseSha,headSha,status:comparison.status,
    ahead:comparison.ahead_by,behind:comparison.behind_by,
    commits:(comparison.commits || []).map(c => ({id:c.sha,message:c.commit.message.split('\n')[0]})),
    files:(comparison.files || []).map(f => ({name:f.filename,status:f.status,additions:f.additions,deletions:f.deletions})),
    filesMayBeTruncated:(comparison.files || []).length >= 300};
  if (!confirm) return preview;
  if (!comparison.ahead_by) return {...preview,merged:false,unchanged:true};
  if (!checksPassed) fail('Development checks must pass for this exact commit before merging. Push to the branch and wait for its build to pass.');
  try {
    // Freeze the reviewed source commit; never force-update PRD or copy a database.
    const merged = await apiRequest(repo + '/merges', token, 'POST', {base:data.branch,head:headSha,
      commit_message:'Merge ' + source + ' into ' + data.branch + ' via HMLAB' + mergedByTrailer(mergedBy)});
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
