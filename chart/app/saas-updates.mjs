import {withManagedGit} from './managed-saas.mjs';
import {githubRepository} from './saas-packages.mjs';

const sha = /^[a-f0-9]{40}$/;
const terminal = new Set(['succeeded','failed','rolled_back','recovery_required','superseded','blocked']);
const invalid = message => Object.assign(new Error(message),{status:409});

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
    const base=prior ? history.find(line=>line.startsWith(prior+' '))?.split(' ')[0] :
      history.find(line=>line.endsWith(' '+seed))?.split(' ')[0];
    if (!base) throw invalid('No verified common Kit release was found. Review this tenant in GitHub.');
    if (base===release.revision) return null;
    let tree;
    try { tree=await git('merge-tree','--write-tree','--merge-base='+base,previous,release.revision); }
    catch (error) {
      if (error.code===1) throw invalid('Kit changes conflict with this tenant. Resolve them in GitHub.');
      throw error;
    }
    if (!sha.test(tree)) throw Error('Invalid merged tree.');
    if (tree===await git('rev-parse',previous+'^{tree}')) return null;
    const commit=await git('-c','user.name=HMLAB SaaS','-c','user.email=saas@odootec.com',
      'commit-tree',tree,'-p',previous,'-m','Promote Construction Kit '+release.revision);
    if (expectedCommit) {
      if (expectedCommit!==commit) throw invalid('The prepared commit changed.');
      await git('push',target,commit+':refs/heads/PRD');
    }
    return commit;
  },requestedAt);
}

export function saasUpdates({projects,readRecord,pilotFor,readRelease,readLive,head,tree,compare,prepare,promote,
  buildList,enqueue,busy,save,serialize}) {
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

  async function request(id,input) {
    const record=await readRecord(id);
    const release=await readRelease(record);
    if (!record || record.data.saasOrderId!==id || record.data.saasPhase!=='ready')
      return [404,{error:'Managed subscription unavailable.'}];
    const result=await inspect(record,release,true);
    if (!input) return [200,{...result,release:release?.revision || null}];
    if (!result.ready || input.confirmation!==record.data.host || input.release!==release?.revision ||
        input.serving!==result.serving) return [409,{error:result.reason || 'Review the current release and type the exact Odoo hostname.'}];
    if ((await projects()).some(p=>p.record.data.saasUpdate && (!terminal.has(history(p.record).phase) || history(p.record).phase==='recovery_required')))
      return [409,{error:'Wait for the current Construction update to finish.'}];
    const update={phase:'preparing',release:release.revision,previous:result.serving,
      source:release.repository,requestedAt:new Date().toISOString()};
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
            release.repository!==update.source || await busy(record,await readLive(record))) {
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
      const build=await enqueue(pilotFor(record),update);
      await save(record,{saasUpdate:JSON.stringify({...update,build,phase:'queued'})});
      return;
    }
    const progress=await stateOf(record,update);
    if (progress.phase!==update.phase && terminal.has(progress.phase))
      await save(record,{saasUpdate:JSON.stringify(progress),...(progress.phase==='succeeded'&&{saasKitRevision:progress.release})});
  }

  return {inspect,history,reconcile,request:(id,input)=>input?serialize(()=>request(id,input)):request(id)};
}
