// Synthetic local-only branch, history and log fixtures; no customer data.
const rev=(n:number)=>n.toString(16).padStart(40,'0');
const commit=(n:number,date='2026-11-10T13:00:00Z')=>({id:rev(n),message:n===6?'[FIX] Example invalid field':'[IMP] Example addon change '+n,author:'example-developer',date,avatar:null});
const build=(n:number,phase:string,branch='PRD',extra={})=>({id:'build-'+String(n).padStart(32,'0'),sha:rev(n),branch,phase,message:phase==='failed'?'Example module validation failed':'Example build',createdAt:'2026-11-10T13:00:0'+n+'Z',updatedAt:'2026-11-10T13:01:00Z',version:'20.0',environment:branch==='STG-example'?'example-enterprise-stg-1':'example-enterprise',commits:n===5?[5,4,3,2].map(n=>commit(n)):[],...extra});
let buildReads=0,simulatedPush=false;
function workspaceResponse(path:string){const url=new URL(path,'http://local.invalid'),branch=url.searchParams.get('branch')||'PRD';
 if(url.pathname==='/api/project-branches')return {branches:[{name:'main',revision:rev(6)},{name:'development/sidebar-example',revision:rev(7)}]};
 if(url.pathname==='/api/project-builds'&&url.searchParams.has('build'))return {logs:'2026-11-10 13:00:00 INFO Example isolated build started\n2026-11-10 13:00:01 WARNING Example warning\n2026-11-10 13:00:02 ERROR Example invalid field\nTraceback (example):\nValueError: Example invalid field',diagnostics:[{date:'2026-11-10 13:00:01',level:'WARNING',type:'server',message:'Example warning: review module manifest'},{date:'2026-11-10 13:00:02',level:'ERROR',type:'server',message:'ValueError: Example invalid field'}]};
 if(url.pathname==='/api/project-builds'&&typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('simulatePush')==='1'&&++buildReads>=4)simulatedPush=true;
 if(url.pathname==='/api/project-builds')return {builds:[...(simulatedPush?[build(10,'checking','PRD',{createdAt:'2026-11-10T13:02:00Z',message:'Example automatic push detected'})]:[]),build(6,'failed'),build(5,'succeeded'),build(8,'checking','STG-example'),build(6,'failed','main',{development:true,environmentType:'development'}),build(7,'succeeded','development/sidebar-example',{development:true,environmentType:'development'})]};
 if(url.pathname==='/api/project-commits'){const page=Number(url.searchParams.get('page')||1);return {hasMore:page===1,commits:page===1?(branch==='STG-example'?[commit(8)]:[...(simulatedPush?[{...commit(10),message:'[TEST] New push appeared automatically'}]:[]),...[6,5,4,3,2,1].map(n=>commit(n,n===1?'2026-11-09T11:00:00Z':'2026-11-10T13:00:00Z'))]):[commit(9,'2026-11-08T12:00:00Z')]};}
 throw Error('No synthetic response for this view');
}

// DEV-only slow response for visual verification of the first-load spinner.
export function demoWorkspace(path:string){const result=workspaceResponse(path);return typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('slowHistory')==='1'&&path.startsWith('/api/project-commits?')?new Promise(resolve=>setTimeout(()=>resolve(result),8000)):result;}
