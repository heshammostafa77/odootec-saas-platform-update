import {randomUUID} from 'node:crypto';
import {withManagedGit} from './managed-saas.mjs';
import {githubRepository} from './saas-packages.mjs';

const sha = /^[a-f0-9]{40}$/;
const terminal = new Set(['succeeded','failed','rolled_back','recovery_required','superseded','blocked']);
const packageOf = record => record?.data.saasPackage || 'construction';
// An update still in flight (or one that needs recovery) owns the tenant: retirement must not start.
export const updateInProgress = data => {
  const update=JSON.parse(data?.saasUpdate || 'null');
  return Boolean(update) && (!terminal.has(update.phase) || update.phase==='recovery_required');
};
const invalid = message => Object.assign(new Error(message),{status:409});

// Resolve only the bootstrap format generated for Construction. All other
// manifest edits and Git conflicts still require review.
const versionLine = /^    'version': '([0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})',\n/m;
const depsLine = /^    'depends': \[('[a-zA-Z_][a-zA-Z0-9_]*'(?:, *'[a-zA-Z_][a-zA-Z0-9_]*')*)\],\n/m;

function bootstrapManifest(text) {
  const version = text.match(versionLine);
  const deps = text.match(depsLine);
  if (!version || !deps) return null;
  const common = text.replace(versionLine, '').replace(depsLine, '');
  if (/['"](?:version|depends)['"]\s*:/.test(common)) return null;
  return { version: version[1].split('.').map(Number), deps: deps[1].match(/[a-zA-Z_][a-zA-Z0-9_]*/g), common };
}

async function mergeBootstrap(git, output) {
  const [index, messages] = (output || '').trim().split('\n\n');
  const [tree, ...entries] = index.split('\n');
  if (!sha.test(tree) || entries.length !== 3) return null;
  const stages = entries.map(entry => /^100644 ([a-f0-9]{40}) ([123])\t((?:addons\/)?initial_database\/__manifest__\.py)$/.exec(entry));
  if (stages.some((stage, index) => !stage || Number(stage[2]) !== index + 1 || stage[3] !== stages[0][3])) return null;
  const path = stages[0][3];
  if (messages !== 'Auto-merging '+path+'\nCONFLICT (content): Merge conflict in '+path) return null;
  const texts = await Promise.all(stages.map(stage => git('cat-file','blob',stage[1])));
  const [base, tenant, kit] = texts.map(bootstrapManifest);
  if (!base || !tenant || !kit || base.common !== tenant.common || base.common !== kit.common ||
      !base.deps.every(dep => tenant.deps.includes(dep) && kit.deps.includes(dep))) return null;
  const order = kit.version.map((part, index) => part - tenant.version[index]);
  if (order[0] || order[1] || !(order.find(Boolean) > 0)) return null;
  const deps = [...new Set([...kit.deps, ...tenant.deps])].map(dep => "'" + dep + "'").join(', ');
  const blob = await git.withInput(texts[2].replace(depsLine, "    'depends': [" + deps + "],\n") + '\n',
    'hash-object','-w','--stdin');
  await git('read-tree',tree);
  await git('update-index','--cacheinfo','100644,'+blob+','+path);
  return git('write-tree');
}

export async function prepareKitPromotion({release,data,previous,access,requestedAt,expectedCommit}, gitSession=withManagedGit) {
  if (![release.revision,data.saasRevision,previous].every(value=>sha.test(value || '')) ||
      ![release.repository,data.fullName].every(value=>githubRepository.test(value || '')))
    throw invalid('The subscription release history could not be verified.');
  return gitSession(access,async git=>{
    const url=repo=>'https://github.com/'+repo+'.git';
    const target=url(data.fullName);
    await git('fetch','--no-tags','--depth=1',target,previous,data.saasRevision);
    const seed=await git('rev-parse',data.saasRevision+'^{tree}');
    // Keep the Kit ancestry intact so a pin can never silently downgrade an applied release.
    await git('fetch','--no-tags','--depth=100',url(release.repository),release.revision);
    const history=(await git('log','--first-parent','-100','--format=%H %T',release.revision)).split('\n');
    const prior=data.saasKitRevision;
    // The installed release only has to be an ancestor of the new one. It may have reached the Kit's
    // PRD through a merge (a release pinned from a Staging branch, then merged into PRD), so it need not
    // lie on the first-parent line. Exit 1 (not an ancestor) and 128 (not in the fetched history) refuse.
    const ancestor=async commit=>git('merge-base','--is-ancestor',commit,release.revision).then(()=>true,
      error=>{ if ([1,128].includes(error.code)) return false; throw error; });
    const base=prior ? (sha.test(prior) && await ancestor(prior) ? prior : undefined) :
      history.find(line=>line.endsWith(' '+seed))?.split(' ')[0];
    if (!base) throw invalid('No verified common Kit release was found. Review this tenant in GitHub.');
    if (base===release.revision) return null;
    let tree;
    try { tree=await git('merge-tree','--write-tree','--merge-base='+base,previous,release.revision); }
    catch (error) {
      if (error.code!==1) throw error;
      tree=await mergeBootstrap(git,error.stdout);
      if (!tree) throw invalid('Kit changes conflict with this tenant. Resolve them in GitHub.');
    }
    if (!sha.test(tree)) throw Error('Invalid merged tree.');
    if (tree===await git('rev-parse',previous+'^{tree}')) return null;
    const commit=await git('-c','user.name=HMLAB SaaS','-c','user.email=saas@odootec.com',
      'commit-tree',tree,'-p',previous,'-m','Promote '+(data.saasPackage && data.saasPackage!=='construction' ? 'SaaS Kit ' : 'Construction Kit ')+release.revision);
    if (expectedCommit) {
      if (expectedCommit!==commit) throw invalid('The prepared commit changed.');
      await git('push',target,commit+':refs/heads/PRD');
    }
    return commit;
  },requestedAt);
}

export function saasUpdates({projects,readRecord,pilotFor,readRelease,readLive,head,tree,compare,prepare,promote,
  buildList,enqueue,busy,save,serialize,readRollout,saveRollout,lockTarget=(id,operation)=>operation(),now=()=>new Date()}) {
  const history = record => JSON.parse(record.data.saasUpdate || 'null');
  const stateOf = async(record,update)=>{
    if (!update || !update.commit || (terminal.has(update.phase) && update.phase!=='recovery_required')) return update;
    const builds=await buildList(record);
    const build=builds.find(item=>item.sha===update.commit);
    return build ? {...update,phase:build.phase,build:build.id,backup:build.backup,message:build.message} : update;
  };

  async function inspect(record,release,detail) {
    const data=record.data;
    const live=await readLive(record);
    const serving=live?.spec.template.metadata.annotations?.['hmlab.io/git-revision'] || null;
    const update=await stateOf(record,history(record));
    const result={id:data.saasOrderId,host:data.host,serving,update,
      installedRelease:serving && sha.test(data.saasKitRevision || '') ? data.saasKitRevision : null,
      available:Boolean(release && serving && release.revision!==data.saasKitRevision && (update?.release!==release.revision || update.phase==='blocked')),
      ready:false};
    if (!release || !serving || data.odooRelease!==release.odooRelease ||
        live.spec.template.spec.containers.find(c=>c.name==='odoo')?.image!==release.image) {
      result.available=false;
      result.reason='No compatible pinned release.';
    } else if (data.saasRetirement || data.deleting) {
      result.available=false;
      result.reason='This subscription is being retired.';
    } else if (update && !terminal.has(update.phase)) {
      result.reason='An update is running.';
    } else if (detail && result.available) {
      if (data.saasKitRevision) {
        const relation=await compare(release,data.saasKitRevision);
        if (relation!=='ahead') {
          result.available=false;
          result.reason=relation==='behind' ? 'Pinned Kit release is older than the installed release.' :
            'Kit release ancestry could not be verified. Review the release in GitHub.';
          return result;
        }
      }
      const current=await head(record);
      if (current.sha!==serving) result.reason='Production Git head differs from the serving revision. Review it before updating.';
      else if (await busy(record,live)) result.reason='Wait for Odoo readiness and active operations to finish.';
      else if (await tree(release,record,current.tree)) {
        result.available=false;
        result.reason='This tenant already serves the pinned release tree.';
      } else {
        // A different tree can also be tenant customization. The queued merge checks ancestry before pushing.
        result.ready=true;
      }
    }
    return result;
  }

  async function request(id,input,rolloutId,solution,approvedPin) {
    const record=await readRecord(id);
    if (!record || record.data.saasOrderId!==id || record.data.saasPhase!=='ready' || (solution && packageOf(record)!==solution))
      return [404,{error:'Managed subscription unavailable.'}];
    const release=await readRelease(record);
    if (approvedPin && (!release || release.repository!==approvedPin.repository ||
        release.odooRelease!==approvedPin.odooRelease || release.image!==approvedPin.image))
      return [409,{error:'The pinned Kit source or runtime changed.'}];
    const result=await inspect(record,release,true);
    if (!input) return [200,{...result,release:release?.revision || null}];
    if (!rolloutId && ['running','paused'].includes((await readRollout?.(packageOf(record)))?.state.phase))
      return [409,{error:'Finish or cancel the current rollout before starting an individual update.'}];
    if (!result.ready || input.confirmation!==record.data.host || input.release!==release?.revision ||
        input.serving!==result.serving) return [409,{error:result.reason || 'Review the current release and type the exact Odoo hostname.'}];
    if ((await projects()).some(p=>p.record.data.saasUpdate && (!terminal.has(history(p.record).phase) || history(p.record).phase==='recovery_required')))
      return [409,{error:'Wait for the current SaaS Kit update to finish.'}];
    const update={phase:'preparing',release:release.revision,previous:result.serving,
      source:release.repository,odooRelease:release.odooRelease,image:release.image,
      requestedAt:now().toISOString(),...(rolloutId && {rolloutId})};
    await save(record,{saasUpdate:JSON.stringify(update)});
    return [202,{update}];
  }

  async function reconcile(record) {
    let update=history(record);
    if (!update || (terminal.has(update.phase) && update.phase!=='recovery_required')) return;
    if (update.phase==='preparing') {
      const release=await readRelease(record);
      try {
        const live=await readLive(record);
        if (!release || release.revision!==update.release || release.repository!==update.source ||
            (update.image && (release.image!==update.image || release.odooRelease!==update.odooRelease)) ||
            (await head(record)).sha!==update.previous || await busy(record,live))
          throw invalid('The pin, Production head or runtime changed before promotion.');
        const commit=await prepare(record,release,update);
        if (!commit) {
          await save(record,{saasKitRevision:update.release,saasUpdate:JSON.stringify({...update,phase:'succeeded',message:'The pinned Kit changes are already present.'})});
          return;
        }
        update={...update,commit,phase:'promoting'};
        await save(record,{saasUpdate:JSON.stringify(update)});
      } catch (error) {
        if (error.status!==409) throw error;
        await save(record,{saasUpdate:JSON.stringify({...update,phase:'blocked',message:error.message})});
      }
      return;
    }
    if (update.phase==='promoting') {
      const current=await head(record);
      if (current.sha!==update.commit) {
        const release=await readRelease(record);
        if (current.sha!==update.previous || !release || release.revision!==update.release ||
            release.repository!==update.source || (update.image && (release.image!==update.image || release.odooRelease!==update.odooRelease)) ||
            await busy(record,await readLive(record))) {
          await save(record,{saasUpdate:JSON.stringify({...update,phase:'blocked',message:'The pin, Production head or runtime changed before promotion.'})});
          return;
        }
        try { await promote(record,release,update); }
        catch {
          if ((await head(record)).sha!==update.commit) {
            await save(record,{saasUpdate:JSON.stringify({...update,phase:'blocked',
              message:'GitHub refused the promotion. Review the Production branch and GitHub App access.'})});
            return;
          }
        }
      }
      // Also when Production already had the commit (portal restarted after the push): a subscription
      // being deleted or retired gets no new build (security audit 2026-11-28).
      if (record.data.deleting || record.data.saasRetirement) {
        await save(record,{saasUpdate:JSON.stringify({...update,phase:'blocked',
          message:'The subscription is being retired or deleted; the Kit build was not queued.'})});
        return;
      }
      const build=await enqueue(pilotFor(record),update);
      await save(record,{saasUpdate:JSON.stringify({...update,build,phase:'queued'})});
      return;
    }
    const progress=await stateOf(record,update);
    if (progress.phase!==update.phase && terminal.has(progress.phase))
      await save(record,{saasUpdate:JSON.stringify(progress),...(progress.phase==='succeeded'&&{saasKitRevision:progress.release})});
  }

  async function rollout(input,solution) {
    const saved=await readRollout(solution);
    const current=saved?.state;
    if (!input) return [200,{solution,linked:Boolean(await readRelease(null,solution)),rollout:current || null}];
    if (input.action==='cancel') {
      if (!current || input.id!==current.id || !['scheduled','paused'].includes(current.phase))
        return [409,{error:'Only the current scheduled or paused rollout can be cancelled.'}];
      await saveRollout(saved,{...current,phase:'cancelled'},solution);
      return [200,{accepted:true}];
    }
    if (current && ['scheduled','running','paused'].includes(current.phase))
      return [409,{error:'Finish or cancel the current rollout first.'}];
    const start=input.startAt===null ? now().toISOString() : input.startAt;
    const scheduled=input.startAt!==null;
    if (scheduled && !(Date.parse(start)>now().getTime()))
      return [422,{error:'Choose a future start time.'}];
    const targets=await Promise.all(input.targets.map(async target=>{
      const record=await readRecord(target.id);
      const data=record?.data;
      if (data?.saasOrderId!==target.id || packageOf(record)!==solution || data.saasPhase!=='ready' || data.saasKitCanary ||
          data.host!==target.host || data.saasKitRevision===input.release) return null;
      const serving=(await readLive(record))?.spec.template.metadata.annotations?.['hmlab.io/git-revision'];
      if (serving!==target.serving) return null;
      return {id:target.id,host:target.host,serving,phase:'pending'};
    }));
    const pin=await readRelease(null,solution);
    if (targets.includes(null) || pin?.revision!==input.release)
      return [409,{error:'A selected customer or the pinned release changed. Refresh and review the selection.'}];
    await saveRollout(saved,{id:randomUUID(),phase:scheduled?'scheduled':'running',release:input.release,source:pin.repository,odooRelease:pin.odooRelease,image:pin.image,startAt:start,targets},solution);
    return [202,{accepted:true}];
  }

  async function advanceRollout(solution='construction') {
    const saved=await readRollout(solution);
    const state=saved?.state;
    if (!state || !['scheduled','running'].includes(state.phase) || Date.parse(state.startAt)>now().getTime()) return;
    const target=state.targets.find(item=>item.phase!=='succeeded');
    if (!target) return saveRollout(saved,{...state,phase:'succeeded'},solution);
    const record=await readRecord(target.id);
    const update=record && history(record);
    async function mark(phase,fields={}) {
      await saveRollout(saved,{...state,phase,targets:state.targets.map(item=>item===target?{...item,...fields}:item)},solution);
    }
    if (update?.rolloutId===state.id) {
      const progress=await stateOf(record,update);
      // Wait until the subscription controller persists success and the Kit baseline.
      if (progress.phase==='succeeded' && update.phase!=='succeeded') return;
      const phase=terminal.has(progress.phase) && progress.phase!=='succeeded'?'paused':'running';
      const fields={phase:progress.phase,build:progress.build,backup:progress.backup,message:progress.message};
      if (phase!==state.phase || Object.keys(fields).some(key=>target[key]!==fields[key])) await mark(phase,fields);
      return;
    }
    if (target.phase!=='pending' || !record || record.data.saasOrderId!==target.id || packageOf(record)!==solution || record.data.saasKitCanary)
      return mark('paused',{phase:'blocked',message:'The selected subscription or its update record changed.'});
    if ((await projects()).some(p=>{
      const active=history(p.record);
      return active && (!terminal.has(active.phase) || active.phase==='recovery_required');
    })) return;
    // Persist the transition before the request. A restart can identify an
    // accepted request using its rollout ID even if this tick never returns.
    if (state.phase==='scheduled') return mark('running');
    const pin=await readRelease(null,solution);
    if (pin?.revision!==state.release || (state.source &&
        (pin.repository!==state.source || pin.odooRelease!==state.odooRelease || pin.image!==state.image)))
      return mark('paused',{phase:'blocked',message:'The pinned Kit release or runtime changed.'});
    // The tick holds only this rollout's lock; the target subscription is locked for its own request.
    const [status,body]=await lockTarget(target.id,()=>request(target.id,{confirmation:target.host,release:state.release,serving:target.serving},state.id,solution,pin));
    if (status!==202) await mark('paused',{phase:'blocked',message:body.error});
  }

  // serialize(operation, id, solution): a subscription's request locks that subscription, a rollout its solution.
  return {inspect,history,reconcile,request:(id,input,solution)=>input?serialize(()=>request(id,input,null,solution),id,solution):request(id,null,null,solution),
    rollout:(input,solution='construction')=>input?serialize(()=>rollout(input,solution),null,solution):rollout(null,solution),advanceRollout};
}
