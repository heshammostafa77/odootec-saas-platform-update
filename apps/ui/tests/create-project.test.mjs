import test from 'node:test';
import assert from 'node:assert/strict';
import {deploymentRequest,installationLink,mergeRepositories,parseRepositories,pilotRepositories,requiresSubscription,submitProject,validProjectName} from '../src/create-project.ts';
import {parseCatalog} from '../src/projects.ts';
import {demoCatalog,demoRepositories} from '../src/demo.ts';
const catalog=parseCatalog(demoCatalog),remote=parseRepositories(demoRepositories);
const code='SUB-'+'A'.repeat(24);
const existing={mode:'existing',newName:'',repository:remote.repositories[0],code,releaseId:'enterprise-20'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});

test('Create Project preserves the existing same-origin POST contract and keeps subscription out of the URL',()=>{
 const r=deploymentRequest(existing,catalog),u=new URL(r.url,'https://portal.example.invalid');
 assert.equal(u.pathname,'/api/projects');assert.equal(u.searchParams.get('repository'),'1');assert.equal(u.searchParams.get('name'),'example/new-addons');assert.equal(u.searchParams.has('code'),false);
 assert.equal(r.init.method,'POST');assert.equal(r.init.credentials,'same-origin');assert.equal(r.init.headers['X-HMLAB-Project'],'1');assert.deepEqual(JSON.parse(r.init.body),{code,releaseId:'enterprise-20'});assert.equal(r.expectedProject,'new-addons');
 const fresh=deploymentRequest({...existing,mode:'new',newName:'customer-erp',code:code.toLowerCase()},catalog);
 assert.equal(new URL(fresh.url,'https://portal.example.invalid').searchParams.get('newRepository'),'customer-erp');assert.equal(fresh.expectedProject,'customer-erp');assert.equal(JSON.parse(fresh.init.body).code,code);
 const pilot=deploymentRequest({...existing,repository:{name:'example/pilot',project:'pilot',host:'pilot.example.invalid',branch:'main',reason:''},code:'',releaseId:''},catalog);
 assert.equal(pilot.url,'/api/projects?project=pilot');assert.equal(pilot.init.body,undefined);
});
test('a subscription code is asked for with a new or an existing repository, but not for a configured pilot',()=>{
 assert.equal(requiresSubscription({...existing,mode:'new'}),true);
 assert.equal(requiresSubscription({...existing,repository:null}),true);
 assert.equal(requiresSubscription(existing),true);
 assert.equal(requiresSubscription({...existing,repository:{name:'example/pilot',project:'pilot',host:'pilot.example.invalid',branch:'main',reason:''}}),false);
});
test('invalid codes, releases, assigned repositories, names and unavailable access cannot submit',()=>{
 for(const draft of [{...existing,code:'bad'},{...existing,releaseId:'unpublished'},{...existing,repository:remote.repositories[1]},{...existing,repository:null},{...existing,mode:'new',newName:'../bad'},{...existing,mode:'new',newName:'UPPER'}])assert.throws(()=>deploymentRequest(draft,catalog));
 assert.throws(()=>deploymentRequest(existing,{...catalog,user:null}));assert.throws(()=>deploymentRequest(existing,{...catalog,createEnabled:false}));
 assert.equal(validProjectName('a'.repeat(30)),true);assert.equal(validProjectName('a'.repeat(31)),false);assert.equal(validProjectName('a-'),false);
});
test('repository refresh retains disabled reasons, validates domain and deduplicates pilot candidates',()=>{
 assert.equal(remote.repositories[1].reason,'Already assigned to a project');assert.equal(installationLink('https://evil.invalid/settings/installations/123'),null);
 assert.equal(installationLink('https://github.com/organizations/example/settings/installations/123'),'https://github.com/organizations/example/settings/installations/123');
 assert.throws(()=>parseRepositories({...demoRepositories,baseDomain:'x/path'}));assert.throws(()=>parseRepositories({...demoRepositories,repositories:[{id:'1',name:'../bad',host:'a.example.invalid',branch:'main'}]}));
 const disabled=parseRepositories({...demoRepositories,repositories:[{id:'4',name:'example/.github',host:'.github.example.invalid',branch:'main',reason:'Ineligible for deployment'},{id:'5',name:'example/my_addons',host:'my_addons.example.invalid',branch:'main',reason:'Ineligible for deployment'}]});assert.equal(disabled.repositories.length,2);
 const pilots=pilotRepositories({...catalog,projects:[...catalog.projects,{name:'pilot',repository:null,host:'pilot.example.invalid',branch:'main'}]});assert.equal(pilots[0].project,'pilot');
 assert.equal(mergeRepositories(pilots,[{...remote.repositories[0],name:pilots[0].name},remote.repositories[1]]).length,2);
});
test('successful creation uses returned workspace; capacity/auth failures surface without a retry',async()=>{
 let calls=0;assert.equal(await submitProject(existing,catalog,async()=>{calls++;return json({project:'new-addons'},201);}), 'new-addons');assert.equal(calls,1);
 for(const status of [401,403,409,422,502]){calls=0;await assert.rejects(submitProject(existing,catalog,async()=>{calls++;return json({error:'Backend gate refused'},status);}),/Backend gate refused/);assert.equal(calls,1);}
});
test('a lost or HTML response reconciles once with Projects and never repeats POST',async()=>{
 for(const first of [()=>new Response('upstream reset',{status:504}),()=>Promise.reject(Error('network reset')),()=>json(null)]){
  const calls=[];const fetcher=async(url,init)=>{calls.push([url,init]);if(calls.length===1)return first();return json({projects:[{name:'new-addons',repository:'https://github.com/example/new-addons',provisioning:false}]});};
  assert.equal(await submitProject(existing,catalog,fetcher),'new-addons');assert.equal(calls.length,2);assert.equal(calls[1][0],'/api/projects');assert.equal(calls.filter(([,init])=>init.method==='POST').length,1);
 }
 for(const projects of [[],[{name:'new-addons',repository:'https://github.com/example/new-addons',provisioning:true}]]){
  let calls=0;await assert.rejects(submitProject(existing,catalog,async()=>++calls===1?new Response('upstream reset',{status:504}):json({projects})),/Check Projects for progress before retrying/);assert.equal(calls,2);
 }
});
test('a project creator may only request a new repository; the server enforces the limit',()=>{
 const creatorCatalog=parseCatalog({...demoCatalog,createEnabled:false,administrator:false,creator:{maxProjects:2,used:2}});
 assert.deepEqual(creatorCatalog.creator,{maxProjects:2,used:2});
 const fresh=deploymentRequest({...existing,mode:'new',newName:'creator-erp'},creatorCatalog);
 assert.equal(new URL(fresh.url,'https://portal.example.invalid').searchParams.get('newRepository'),'creator-erp');
 assert.throws(()=>deploymentRequest(existing,creatorCatalog),/new repositories only/);
 const plain=parseCatalog({...demoCatalog,createEnabled:false,administrator:false});assert.equal(plain.creator,null);
 assert.throws(()=>deploymentRequest({...existing,mode:'new',newName:'creator-erp'},plain));
 assert.equal(parseCatalog({...demoCatalog,creator:{maxProjects:0,used:0}}).creator,null,'an invalid allowance is ignored');
});
test('a self-service creator with a free trial left may create a new repository without a code, from trial releases only',()=>{
 const trialCatalog={...catalog,createEnabled:false,odooReleases:[{id:'20-community',version:'20.0',edition:'Community'},{id:'enterprise-20',version:'20.0',edition:'Enterprise'}],
  creator:{maxProjects:3,used:0,trial:{days:7,maxProjects:1,used:0,releases:['20-community']}}};
 const draft={mode:'new',newName:'my-trial',repository:null,code:'',releaseId:'20-community'};
 const r=deploymentRequest(draft,trialCatalog);assert.deepEqual(JSON.parse(r.init.body),{releaseId:'20-community'},'no code is sent for a trial');
 assert.throws(()=>deploymentRequest({...draft,releaseId:'enterprise-20'},trialCatalog),/Free trials/);
 assert.deepEqual(JSON.parse(deploymentRequest({...draft,code,releaseId:'enterprise-20'},trialCatalog).init.body),{code,releaseId:'enterprise-20'},'a code gives the full release list');
 const used={...trialCatalog,creator:{...trialCatalog.creator,trial:{...trialCatalog.creator.trial,used:1}}};
 assert.throws(()=>deploymentRequest(draft,used),/subscription code/,'a used trial needs a code again');
 assert.throws(()=>deploymentRequest(draft,{...trialCatalog,creator:{maxProjects:3,used:0}}),/subscription code/,'no trial without the allowance');
 assert.deepEqual(parseCatalog({projects:[],creator:{maxProjects:3,used:0,trial:{days:7,maxProjects:1,used:0,releases:['20-community',5]}}}).creator.trial,{days:7,maxProjects:1,used:0,releases:['20-community']});
});
test('customer repositories: a creator links an existing repository of theirs or creates one on a chosen account, after connecting GitHub',()=>{
 const base={...catalog,createEnabled:false,odooReleases:[{id:'20-community',version:'20.0',edition:'Community'}],creator:{maxProjects:3,used:0,github:{connected:true}}};
 const repo={id:'42',name:'cust/erp',host:'erp.example.com',branch:'PRD',reason:''};
 const linked=deploymentRequest({mode:'existing',newName:'',repository:repo,code,releaseId:'20-community'},base);
 const u=new URL(linked.url,'https://portal.example.invalid');assert.equal(u.searchParams.get('repository'),'42');assert.equal(u.searchParams.get('name'),'cust/erp');assert.equal(linked.expectedProject,'erp');
 const created=new URL(deploymentRequest({mode:'new',newName:'erp',repository:null,code,releaseId:'20-community',account:'cust-org'},base).url,'https://portal.example.invalid');
 assert.equal(created.searchParams.get('newRepository'),'erp');assert.equal(created.searchParams.get('account'),'cust-org');
 assert.throws(()=>deploymentRequest({mode:'new',newName:'erp',repository:null,code,releaseId:'20-community',account:''},base),/GitHub account/);
 assert.throws(()=>deploymentRequest({mode:'existing',newName:'',repository:repo,code,releaseId:'20-community'},{...base,creator:{...base.creator,github:{connected:false}}}),/Connect your GitHub account/);
 const under={id:'43',name:'cust/alfares_custom_addons_test',host:'alfares-custom-addons-test.example.com',branch:'PRD',projectName:'alfares-custom-addons-test',reason:''};
 const derived=deploymentRequest({mode:'existing',newName:'',repository:under,code,releaseId:'20-community'},base),du=new URL(derived.url,'https://portal.example.invalid');
 assert.equal(du.searchParams.get('name'),'cust/alfares_custom_addons_test');assert.equal(du.searchParams.get('projectName'),'alfares-custom-addons-test');assert.equal(derived.expectedProject,'alfares-custom-addons-test');
 assert.equal(deploymentRequest({mode:'existing',newName:'',repository:under,code,releaseId:'20-community',projectName:'alfares'},base).expectedProject,'alfares');
 assert.throws(()=>deploymentRequest({mode:'existing',newName:'',repository:under,code,releaseId:'20-community',projectName:'Bad_Name'},base),/project name/);
 assert.equal(parseRepositories({repositories:[{...under}],baseDomain:'example.com'}).repositories[0].projectName,'alfares-custom-addons-test');
 const parsed=parseRepositories({repositories:[],baseDomain:'example.com',installationUrl:null,accounts:['cust','bad name'],connect:true});
 assert.deepEqual(parsed.accounts,['cust']);assert.equal(parsed.connect,true);
});
test('the creator note explains the free trial, the subscription code and the GitHub connection',async()=>{
 const {creatorNote}=await import('../src/projects.ts');
 assert.match(creatorNote({maxProjects:3,used:0,trial:{days:7,maxProjects:1,used:0,releases:[]}}),/free 7-day trial/);
 assert.match(creatorNote({maxProjects:3,used:1,trial:{days:7,maxProjects:1,used:1,releases:[]}}),/free trial is used/);
 assert.equal(creatorNote({maxProjects:3,used:0}),'Each new project needs a subscription code from OdooTec.');
 assert.match(creatorNote({maxProjects:3,used:0,github:{connected:false}}),/Connect your GitHub account/);
 assert.doesNotMatch(creatorNote({maxProjects:3,used:0,github:{connected:true}}),/Connect/);
});
test('a trial project sends its subscription code in the body, normalised, and the catalogue marks trials',async()=>{
 const {applySubscriptionCode,validSubscriptionCode}=await import('../src/settings-data.ts');
 let seen;const fetcher=async(url,init)=>{seen={url,init};return json({expiresAt:'2027-11-21T00:00:00.000Z',staging:2,development:3});};
 await applySubscriptionCode('shop',' sub-'+'a'.repeat(24),fetcher);
 assert.equal(seen.url,'/api/project-subscription?project=shop');assert.equal(seen.init.method,'POST');assert.deepEqual(JSON.parse(seen.init.body),{code:'SUB-'+'A'.repeat(24)});
 assert.equal(seen.init.headers['X-HMLAB-Project'],'1');
 await assert.rejects(applySubscriptionCode('shop','SUB-1',fetcher),/valid subscription code/);assert.equal(validSubscriptionCode('SUB-'+'A'.repeat(24)),true);
 assert.equal(parseCatalog({projects:[{name:'shop',trial:true}]}).projects[0].trial,true);
 assert.equal(parseCatalog({projects:[{name:'shop'}]}).projects[0].trial,false);
});
test('the catalogue carries a valid trial removal date only',()=>{
 assert.equal(parseCatalog({projects:[{name:'shop',trial:true,expired:true,trialRemovesAt:'2026-12-12T00:00:00.000Z'}]}).projects[0].trialRemovesAt,'2026-12-12T00:00:00.000Z');
 assert.equal(parseCatalog({projects:[{name:'shop',trialRemovesAt:'soon'}]}).projects[0].trialRemovesAt,null);
});

test('the owner picks the GitHub account for new and existing repositories',async()=>{
 const {repositoriesOnAccount,deploymentRequest}=await import('../src/create-project.ts');
 const list=[{name:'heshammostafa07/build-e2e-test'},{name:'OdooTec/hr-kit'},{name:'odootec/other'}];
 assert.deepEqual(repositoriesOnAccount(list,'OdooTec').map(r=>r.name),['OdooTec/hr-kit','odootec/other']);
 assert.equal(repositoriesOnAccount(list,'').length,3,'no account: everything');
 const catalog={user:{login:'heshammostafa07'},createEnabled:true,odooReleases:[{id:'20-community'}]};
 const draft={mode:'new',newName:'acme',repository:null,code:'SUB-'+'A'.repeat(24),releaseId:'20-community',account:'OdooTec'};
 assert.equal(new URL(deploymentRequest(draft,catalog).url,'https://x').searchParams.get('account'),'OdooTec');
 assert.equal(new URL(deploymentRequest({...draft,account:''},catalog).url,'https://x').searchParams.get('account'),null,'no account: the server uses the owner');
});
test('a release restricted to accounts (Odoo 10) is parsed and offered only for those accounts',async()=>{
 const {releaseForAccount}=await import('../src/create-project.ts');
 const parsed=parseCatalog({...demoCatalog,odooReleases:[{id:'20-community',version:'20.0',edition:'Community'},{id:'10-enterprise',version:'10.0',edition:'Enterprise',accounts:['OdooTec',7]}]});
 const [open,restricted]=parsed.odooReleases;
 assert.equal(open.accounts,undefined);assert.deepEqual(restricted.accounts,['OdooTec']);
 assert.equal(releaseForAccount(open,'anyone'),true);
 assert.equal(releaseForAccount(restricted,'odootec'),true);
 assert.equal(releaseForAccount(restricted,'heshammostafa07'),false);
});
test('a mistyped subscription code is caught with a reason, not a silent grey Deploy button',async()=>{
 const {validSubscriptionCode}=await import('../src/create-project.ts');
 const good='SUB-'+'0123456789ABCDEF01234567';
 assert.equal(validSubscriptionCode(good),true);assert.equal(validSubscriptionCode(' '+good.toLowerCase()+' '),true);
 for(const bad of ['SUB-'+'A'.repeat(23),'SUB-'+'A'.repeat(25),'SUB-'+'O'.repeat(24),'SUB-0123 456789ABCDEF0123456','SUB0123456789ABCDEF012345678',''])assert.equal(validSubscriptionCode(bad),false,bad);
 const fresh={...existing,mode:'new',newName:'odootec-test-project1'};
 assert.throws(()=>deploymentRequest({...fresh,code:'SUB-'+'O'.repeat(24)},catalog),/SUB- followed by 24 characters/);
 assert.doesNotThrow(()=>deploymentRequest({...fresh,code:good},catalog));
});
test('the wizard checks the code format on its step and shows why Deploy is disabled on Review',async()=>{
 const {readFile}=await import('node:fs/promises');
 const source=await readFile(new URL('../src/CreateProject.tsx',import.meta.url),'utf8');
 assert.match(source,/codeReady=!needsCode\|\|validSubscriptionCode\(code\)/);
 assert.match(source,/catch\(e\)\{invalidReason=/);
 assert.match(source,/deploy-blocked/);
 assert.doesNotMatch(source,/catch\{\/\* Field validation is shown on submit/);
});
