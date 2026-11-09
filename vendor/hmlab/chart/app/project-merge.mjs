// Promotion changes Git only. The existing PRD pipeline owns checks, backups and rollout.
export async function mergeBranchCode({pilot, source, stages, expired, buildLock, kubernetes, apiRequest, installationToken, listBuilds, confirm}) {
  const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
  const data = pilot.record.data;
  const stage = stages.find(s => s.configured && s.branch === source);
  if (!source || source.length > 255 || ['.', '..', data.branch].includes(source)) fail('Choose a Staging or Development branch from this project.', 400);
  if (!stage && stages.some(s => s.branch === source)) fail('Wait until this staging environment is configured.');
  const sourceType = stage ? 'staging' : 'development';
  if (!data.provisioned || data.deleting || expired(data)) fail('This project is suspended, deleting, or not provisioned.');
  const token = await installationToken(), repo = '/repos/' + data.fullName;
  const base = await apiRequest(repo + '/branches/' + encodeURIComponent(data.branch), token);
  const head = await apiRequest(repo + '/branches/' + encodeURIComponent(source), token);
  const baseSha = base.commit.sha, headSha = head.commit.sha;
  if (confirm && (confirm.project !== data.name || confirm.baseSha !== baseSha || confirm.headSha !== headSha)) fail('Branches changed since the preview. Close this dialog and review the merge again.');
  for (const [name, sha] of [[pilot.workloadDeployment, baseSha], ...(stage ? [[stage.name + '-odoo', headSha]] : [])]) {
    const result = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + name);
    const d = result.data;
    if (result.status !== 200 || d.metadata.annotations?.[buildLock] || !d.spec.replicas ||
        d.status?.observedGeneration !== d.metadata.generation || d.status.availableReplicas !== d.spec.replicas ||
        d.status.updatedReplicas !== d.spec.replicas || d.spec.template.metadata.annotations?.['hmlab.io/git-revision'] !== sha) {
      fail(stage ? 'Wait until Production and Staging are Ready at their current GitHub revisions.' : 'Wait until Production is Ready at its current GitHub revision.');
    }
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
      commit_message:'Merge ' + source + ' into ' + data.branch + ' via HMLAB'});
    if (!merged?.sha) return {...preview,merged:false,unchanged:true};
    return {...preview,merged:true,sha:merged.sha};
  } catch (error) {
    if (error.status === 409) fail('GitHub found merge conflicts. Resolve them on GitHub, pass the source branch checks, then review again.');
    if (error.status === 403) fail('GitHub denied the merge. Check branch protection and the app’s Contents write permission.',403);
    throw error;
  }
}
