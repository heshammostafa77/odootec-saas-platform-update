import {StrictMode,useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {creatorNote,parseCatalog,projectGroups,projectStatus,visibleProjects,type Catalog,type Project} from './projects';
import './styles.css';
import './console/console.css';
import './console/responsive.css';
import {AccountMenu,Icon,ThemeToggle,logoUrl} from './console/ui';
import {isLiveUi,projectsPath} from './ui-location';
import {ProductionSftp} from './ProductionSftp';
import {SaasPackages} from './SaasPackages';
import {ProjectCreators} from './ProjectCreators';
import {Trials} from './Trials';
import {Pricing} from './Pricing';
import {Notifications} from './Notifications';
import {ProjectSubscriptions} from './ProjectSubscriptions';
import {SaasSubscriptions,SaasSubscriptionWorkspace} from './SaasSubscriptions';
import {Infrastructure} from './Infrastructure';
import {infrastructureHref} from './infrastructure-data';
import {CreateProject} from './CreateProject';
import {Landing} from './Landing';
import {ProjectDeployment} from './ProjectDeployment';
import {Workspace,localClick,type Navigate} from './Workspace';
import {previewHref,selection} from './branch-history';
import {pipeline,commandConsole,redesign,sidebarStudio,splitDetail,launchpad} from './design';
import {StudioBar,StudioHome,StudioSidebar} from './ss/Studio';
import {ConsoleHome} from './cc/ConsoleHome';
import {JumpTo} from './cc/JumpTo';
import {PipelineHome} from './pb/PipelineHome';
import {SplitHome} from './sd/SplitHome';
import {Launchpad} from './lp/Launchpad';

// Each design's styles ship only in its own build: VITE_UI_DESIGN is replaced at build time, so the
// other branches (and their CSS files) are dropped. The classic build loads none of them.
const designEnv=import.meta.env.VITE_UI_DESIGN;
if(designEnv==='pb'||designEnv==='cc'||designEnv==='ss'||designEnv==='sd'||designEnv==='lp'||designEnv==='sh')await import('./redesign.css');
if(designEnv==='pb'||designEnv==='sd'||designEnv==='lp'||designEnv==='sh')await import('./pb/pb.css');
if(designEnv==='cc')await import('./cc/cc.css');
if(designEnv==='ss')await import('./ss/ss.css');
if(designEnv==='sd'||designEnv==='sh')await import('./sd/sd.css');
if(designEnv==='sh'){await import('./sh/sh.css');await import('./sh/sh-mobile.css');}
if(designEnv==='lp')await import('./lp/lp.css');

function ProjectCard({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const status=projectStatus(project);
 return <article className="card"><h2>{project.displayName}</h2><dl>
  <div><dt>Status</dt><dd><span aria-hidden="true" className={'dot'+(status==='Ready'?' ready':'')}/>{status}</dd></div>
  <div><dt>Version</dt><dd>{project.odooVersion} {project.odooEdition}</dd></div>
  <div><dt>Location</dt><dd>OdooTec Cloud</dd></div>
  <div><dt>Branch</dt><dd>{project.branch}</dd></div>
  {project.githubDisconnected&&<div className="github-disconnected"><dt>GitHub</dt><dd>{project.githubReconnect?<>Disconnected. <a href="/github/connect-repositories">Reconnect GitHub</a></>:<>Disconnected. {project.createdBy?project.createdBy+' must':'Its creator must'} reconnect GitHub from Projects.</>}</dd></div>}{project.createdBy&&<div><dt>Created by</dt><dd><a href={'https://github.com/'+project.createdBy} target="_blank" rel="noopener noreferrer">{project.createdBy}</a>{project.trial&&<span className="badge trial-badge">Trial</span>}</dd></div>}
 </dl><footer><a href={project.repository!} target="_blank" rel="noopener noreferrer">GitHub ↗</a><a href={previewHref(project.name,'',1,demo)} onClick={event=>localClick(event,()=>navigate(project.name))}>Open ›</a></footer></article>;
}
function App(){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[query,setQuery]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false),[demo,setDemo]=useState(false);
 const request=useRef<AbortController|null>(null);
 const [createCatalog,setCreateCatalog]=useState<Catalog|null>(null);
 const [route,setRoute]=useState(()=>selection(location.search));
 const [studioOpen,setStudioOpen]=useState(false),closeStudio=useCallback(()=>setStudioOpen(false),[]);
 const [deployment,setDeployment]=useState<string>(()=>history.state?.deployment || '');
 const navigate:Navigate=(project='',branch='',page=1,tab)=>{history.pushState(null,'',previewHref(project,branch,page,demo,tab));setRoute(selection(location.search));setDeployment('');};
 useEffect(()=>{const restore=()=>{setRoute(selection(location.search));setDeployment(history.state?.deployment || '');};window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);},[]);
 useEffect(()=>{document.body.classList.toggle('branch-view',Boolean(route.project));return()=>document.body.classList.remove('branch-view');},[route.project]);
 const refresh=useCallback(async()=>{
  if(request.current&&!request.current.signal.aborted)return;
  const controller=new AbortController();request.current=controller;setRefreshing(true);
  try{
   let data:unknown;
   if(import.meta.env.DEV&&new URLSearchParams(location.search).get('demo')==='1'){data=(await import('./demo')).demoCatalog;setDemo(true);}
   else {const r=await fetch('/api/projects',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),headers:{Accept:'application/json'}});if(!r.ok)throw Error(r.status===401||r.status===403?'Sign in with GitHub to access your projects.':'Projects are temporarily unavailable. Please refresh.');if(!r.headers.get('content-type')?.includes('application/json'))throw Error('The Projects API is temporarily unavailable.');data=await r.json();}
   if(controller.signal.aborted)return;setCatalog(parseCatalog(data));setError('');
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not load projects.');}
  finally{if(request.current===controller)request.current=null;if(!controller.signal.aborted){setLoading(false);setRefreshing(false);}}
 },[]);
 useEffect(()=>{void refresh();const focus=()=>void refresh();window.addEventListener('focus',focus);return()=>{window.removeEventListener('focus',focus);request.current?.abort();};},[refresh]);
 const trackingDeployment=Boolean(route.project&&deployment===route.project);
 useEffect(()=>{const timer=setInterval(()=>{if(!document.hidden)void refresh();},trackingDeployment?5000:15000);return()=>clearInterval(timer);},[refresh,trackingDeployment]);
 const finishDeployment=useCallback(()=>{
  history.replaceState(null,'',location.href);
  setDeployment('');
 },[]);
 const projects=catalog?visibleProjects(catalog,query):[];
 const live=isLiveUi(),infrastructure=!route.project&&(location.pathname.replace(/\/$/,'')==='/infrastructure'||new URLSearchParams(location.search).get('screen')==='infrastructure');
 const productionSftp=!route.project&&new URLSearchParams(location.search).get('screen')==='production-sftp';
 const saasPackages=!route.project&&new URLSearchParams(location.search).get('screen')==='saas-packages';
 const projectSubscriptions=!route.project&&new URLSearchParams(location.search).get('screen')==='subscriptions';
 const projectCreators=!route.project&&new URLSearchParams(location.search).get('screen')==='project-creators';
 const trialsScreen=!route.project&&new URLSearchParams(location.search).get('screen')==='trials';
 const pricingScreen=!route.project&&new URLSearchParams(location.search).get('screen')==='pricing';
 const saasSubscriptions=!route.project&&new URLSearchParams(location.search).get('screen')==='saas-subscriptions';
 const saasId=saasSubscriptions?new URLSearchParams(location.search).get('subscription'):null;
 useEffect(()=>{document.title=((saasSubscriptions?'SaaS Subscriptions':saasPackages?'SaaS Packages':projectCreators?'Project creators':trialsScreen?'Trials':pricingScreen?'Pricing':projectSubscriptions?'Subscriptions':productionSftp?'Production SFTP':infrastructure?'Infrastructure Monitoring':route.project?'Project '+route.project:'')+' · OdooTec Projects').replace(/^ · /,'');},[saasSubscriptions,saasPackages,projectSubscriptions,productionSftp,infrastructure,route.project,trialsScreen,pricingScreen,projectCreators]);
 const activeProject=catalog?.projects.find(project=>project.name===route.project&&project.repository);
 if(!loading&&!catalog?.user&&!error)return <Landing configured={Boolean(catalog?.configured)} live={live} onRefresh={()=>void refresh()}/>;
 const studioScreen=saasSubscriptions?'saas':infrastructure?'infrastructure':projectSubscriptions?'subscriptions':productionSftp?'production-sftp':saasPackages?'saas-packages':projectCreators?'project-creators':trialsScreen?'trials':pricingScreen?'pricing':'projects';
 const studioTitle=saasSubscriptions?'SaaS Subscriptions':infrastructure?'Infrastructure':projectSubscriptions?'Subscriptions':productionSftp?'Production SFTP':saasPackages?'SaaS Packages':projectCreators?'Project creators':trialsScreen?'Trials':pricingScreen?'Pricing':route.project?<><span className="ss-crumb">Projects /</span> {activeProject?.displayName||route.project}</>:'Projects';
 return <>{sidebarStudio&&catalog?.user&&<><StudioSidebar catalog={catalog} demo={demo} navigate={navigate} screen={studioScreen} project={route.project} open={studioOpen} onClose={closeStudio} onInfrastructure={()=>{history.pushState(null,'',infrastructureHref(demo));setRoute(selection(location.search));}}/><StudioBar title={studioTitle} catalog={catalog} demo={demo} navigate={navigate} onMenu={()=>setStudioOpen(true)}/></>}
 {!sidebarStudio&&(!activeProject||trackingDeployment||redesign)&&!(saasId&&catalog?.saasSubscriptions)&&<header className="site-header"><a className="site-logo" href="/projects"><img src={logoUrl} alt="OdooTec" width="86" height="40"/><span>Platform</span></a>
 <nav className="site-nav" aria-label="Portal">
 <a href={previewHref('','',1,demo)} onClick={event=>localClick(event,()=>navigate())} aria-current={infrastructure||productionSftp||saasPackages||projectSubscriptions||projectCreators||trialsScreen||pricingScreen||saasSubscriptions?undefined:'page'}><Icon name="grid"/>Projects</a>
 {catalog?.saasSubscriptions&&<a href={projectsPath()+'?screen=saas-subscriptions'} aria-current={saasSubscriptions?'page':undefined}><Icon name="layers"/>SaaS Subscriptions</a>}
 {catalog?.administrator&&<><a className="infrastructure-link" aria-current={infrastructure?'page':undefined} href={infrastructureHref(demo)} onClick={event=>localClick(event,()=>{history.pushState(null,'',infrastructureHref(demo));setRoute(selection(location.search));})}><Icon name="activity"/>Infrastructure</a>
 <a href="/setup"><Icon name="cloud"/>Platform setup</a>
 <details className="site-menu"><summary><Icon name="sliders"/>Settings</summary><div className="site-menu-panel">
  <a href={projectsPath()+'?screen=subscriptions'+(demo?'&demo=1':'')}><Icon name="file"/>Subscriptions</a>
  <a href={projectsPath()+'?screen=production-sftp'+(demo?'&demo=1':'')}><Icon name="database"/>Production SFTP</a>
  <a href={projectsPath()+'?screen=saas-packages'+(demo?'&demo=1':'')}><Icon name="bag"/>SaaS Packages</a>
  <a href={projectsPath()+'?screen=project-creators'+(demo?'&demo=1':'')}><Icon name="users"/>Project creators</a>
  <a href={projectsPath()+'?screen=trials'+(demo?'&demo=1':'')}><Icon name="users"/>Trials</a>
  <a href={projectsPath()+'?screen=pricing'+(demo?'&demo=1':'')}><Icon name="bag"/>Pricing</a>
 </div></details></>}
 </nav>
 {(commandConsole||splitDetail)&&catalog?.user&&<JumpTo projects={catalog.projects.filter(p=>p.repository&&!p.saasManaged)} demo={demo} navigate={navigate}/>}<span className="site-account"><ThemeToggle/>{catalog?.administrator&&!demo&&<Notifications/>}{catalog?.user&&<AccountMenu user={catalog.user}/>}</span>
 </header>}
 
 <main className={route.project||saasId&&catalog?.saasSubscriptions?'workspace-container':infrastructure?'infrastructure-container':productionSftp||saasPackages||projectSubscriptions||projectCreators||trialsScreen||pricingScreen?'sftp-admin-container':undefined}>{!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&!live&&<aside className="preview-note"><span>{demo?'Sample data · Local design preview':pipeline?'Pipeline Board design preview (ui-pb)':commandConsole?'Command Console design preview (ui-cc)':sidebarStudio?'Sidebar Studio design preview (ui-ss)':splitDetail?'Split Detail design preview (ui-sd)':launchpad?'Launchpad design preview (ui-lp)':'UI preview · Projects'}<span className="preview-detail">{redesign&&!demo?' · Your live projects and actions; changes made here are real.':' · Projects, Create Project and branch History preview.'}</span></span><a href="/projects">Current portal ↗</a></aside>}
 <div className="feedback" aria-live="polite">{loading&&<p className="status">Checking GitHub connection…</p>}{error&&<p className="status error" role="alert">{error} <button className="link" onClick={()=>void refresh()} disabled={refreshing}>Retry</button></p>}</div>
 {catalog?.user&&route.project&&(trackingDeployment?<ProjectDeployment
  key={route.project} name={route.project} project={activeProject} demo={demo} onReady={finishDeployment}
  onReturn={()=>navigate()} onBuilds={()=>navigate(route.project,activeProject?.branch,1,'builds')}/>:activeProject?<Workspace key={activeProject.name+':'+(activeProject.role||'admin')} project={activeProject} route={route} demo={demo} navigate={navigate} canManage={catalog.createEnabled||activeProject.role==='admin'} administrator={catalog.administrator} onChanged={()=>void refresh()} account={catalog.user||''}/>:<section className="missing-project"><p role="status">This project is unavailable.</p><button className="link" onClick={()=>navigate()}>Return to Projects</button></section>)}
 {catalog?.user&&infrastructure&&(catalog.administrator?<Infrastructure demo={demo}/>:<p role="alert">Infrastructure Monitoring is available to the platform administrator only.</p>)}
 {catalog?.user&&productionSftp&&(catalog.administrator?<ProductionSftp demo={demo}/>:<p role="alert">Production SFTP settings are available to the platform administrator only.</p>)}
 {catalog?.user&&saasSubscriptions&&(catalog.saasSubscriptions?(saasId?<SaasSubscriptionWorkspace key={saasId+':'+catalog.user} id={saasId} account={catalog.user} runtime={catalog.saasRuntime===true} shell={catalog.saasShell===true}/>:<SaasSubscriptions key={catalog.user} administrator={catalog.administrator}/>):<p role="alert">You do not have access to SaaS Subscriptions.</p>)}
 {catalog?.user&&saasPackages&&(catalog.administrator?<SaasPackages demo={demo}/>:<p role="alert">SaaS Packages is available to the platform administrator only.</p>)}
 {catalog?.user&&projectSubscriptions&&(catalog.administrator?<ProjectSubscriptions demo={demo}/>:<p role="alert">Subscriptions are available to the platform administrator only.</p>)}
 {catalog?.user&&projectCreators&&(catalog.administrator?<ProjectCreators demo={demo}/>:<p role="alert">Project creators are managed by the platform administrator only.</p>)}
 {catalog?.user&&trialsScreen&&(catalog.administrator?<Trials demo={demo}/>:<p role="alert">Trials are managed by the platform administrator only.</p>)}
 {catalog?.user&&pricingScreen&&(catalog.administrator?<Pricing demo={demo}/>:<p role="alert">Pricing is managed by the platform administrator only.</p>)}
 {catalog?.user&&!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&pipeline&&<PipelineHome catalog={catalog} projects={projects} query={query} setQuery={setQuery} refreshing={refreshing} onRefresh={()=>void refresh()} onCreate={catalog.createEnabled||catalog.creator||catalog.projects.some(p=>!p.repository)?()=>setCreateCatalog(catalog):null} demo={demo} navigate={navigate}/>}
 {catalog?.user&&!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&commandConsole&&<ConsoleHome catalog={catalog} projects={projects} query={query} setQuery={setQuery} refreshing={refreshing} onRefresh={()=>void refresh()} onCreate={catalog.createEnabled||catalog.creator||catalog.projects.some(p=>!p.repository)?()=>setCreateCatalog(catalog):null} demo={demo} navigate={navigate}/>}
 {catalog?.user&&!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&sidebarStudio&&<StudioHome catalog={catalog} projects={projects} query={query} setQuery={setQuery} refreshing={refreshing} onRefresh={()=>void refresh()} onCreate={catalog.createEnabled||catalog.creator||catalog.projects.some(p=>!p.repository)?()=>setCreateCatalog(catalog):null} demo={demo} navigate={navigate}/>}
 {catalog?.user&&!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&splitDetail&&<SplitHome catalog={catalog} projects={projects} query={query} setQuery={setQuery} refreshing={refreshing} onRefresh={()=>void refresh()} onCreate={catalog.createEnabled||catalog.creator||catalog.projects.some(p=>!p.repository)?()=>setCreateCatalog(catalog):null} demo={demo} navigate={navigate}/>}
{catalog?.user&&!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&launchpad&&<Launchpad catalog={catalog} projects={projects} query={query} setQuery={setQuery} refreshing={refreshing} onRefresh={()=>void refresh()} onCreate={catalog.createEnabled||catalog.creator||catalog.projects.some(p=>!p.repository)?()=>setCreateCatalog(catalog):null} demo={demo} navigate={navigate} onInfrastructure={()=>{history.pushState(null,'',infrastructureHref(demo));setRoute(selection(location.search));}}/>}
 {catalog?.user&&!route.project&&!infrastructure&&!productionSftp&&!saasPackages&&!projectSubscriptions&&!projectCreators&&!trialsScreen&&!pricingScreen&&!saasSubscriptions&&!redesign&&<section aria-label="Projects"><div className="toolbar"><h1>Your Projects</h1><div className="catalog-controls"><input className="search" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={e=>setQuery(e.target.value)}/><button className="refresh" onClick={()=>void refresh()} disabled={refreshing} aria-label="Refresh projects">{refreshing?'Refreshing…':'Refresh'}</button></div></div>
 <div className="grid">{(catalog.createEnabled||catalog.creator||catalog.projects.some(p=>!p.repository))&&<button className="new" type="button" onClick={()=>setCreateCatalog(catalog)}><strong aria-hidden="true">+</strong><span>Create New</span></button>}{projectGroups(projects).own.map(p=><ProjectCard key={p.name} project={p} demo={demo} navigate={navigate}/>)}</div>
 {projectGroups(projects).users.length>0&&<><h2 className="project-group-title">Projects by GitHub users <small>({projectGroups(projects).users.length})</small></h2>
 <div className="grid">{projectGroups(projects).users.map(p=><ProjectCard key={p.name} project={p} demo={demo} navigate={navigate}/>)}</div></>}
 {catalog.creator&&<p className="status creator-allowance">Project creator: {catalog.creator.used} of {catalog.creator.maxProjects} projects used. {creatorNote(catalog.creator)}</p>}
 {!projects.length&&<p className="empty">{query?'No projects match your search.':'No projects yet.'}{query&&<> <button className="link" onClick={()=>setQuery('')}>Clear search</button></>}</p>}
 <p className="refresh-note">Updates every 15 seconds · Open shows branch History.</p></section>}
 </main>{createCatalog&&<CreateProject catalog={createCatalog} demo={demo} onClose={()=>setCreateCatalog(null)} onCreated={name=>{setCreateCatalog(null);
  history.pushState({deployment:name},'',previewHref(name,'',1,demo));
  setRoute(selection(location.search));
  setDeployment(name);
  void refresh();}}/>}</>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
