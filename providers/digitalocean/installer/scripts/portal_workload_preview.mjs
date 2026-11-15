// Local source/schema audit input. Does not call Kubernetes, GitHub or a database.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [chart,descriptorPath]=process.argv.slice(2),descriptor=JSON.parse(readFileSync(descriptorPath,'utf8'));
if(descriptor.productionTransportEnabled!==false||descriptor.providerAcceptance!==false)throw Error('Offline descriptor required');
const module=async name=>import(pathToFileURL(resolve(chart,'app',name)));
const {renderEnvironment}=await module('cloud-workloads.mjs'),{provisionProject}=await module('project-workload.lab.mjs'),{buildPipeline}=await module('builds.mjs');
const config=descriptor.config,results=[];
for(const release of ['20-community',...config.provisioning.odooReleases.map(x=>x.id)])for(const kind of ['production','staging']){
 const name='audit-'+release+(kind==='staging'?'-qa':''),namespace=config.provisioning.namespace;
 const state={metadata:{name:'project-'+name,namespace,uid:'synthetic-'+name,labels:{'odoo-platform.io/installation':config.installation,'hmlab.io/project':name}},data:{name,odooRelease:release}};
 const pilot={project:name,stateName:state.metadata.name,workloadNamespace:namespace,workloadDeployment:name+'-odoo',host:name+'.'+config.provisioning.baseDomain,record:state};
 const result=await renderEnvironment({baseProvision:provisionProject,buildFactory:buildPipeline,config,pilot,key:'synthetic-schema-audit-key',sourceProject:kind==='staging'?'audit-source':undefined,state,contract:descriptor.contracts[kind]});
 // Generated signing material is never emitted. This is schema input, not a deploy bundle.
 results.push({release,kind,demand:result.demand,objects:result.objects.map(x=>x.body).filter(o=>o.kind!=='Secret')});
}
process.stdout.write(JSON.stringify({schemaVersion:1,productionTransportEnabled:false,providerAcceptance:false,results}));
