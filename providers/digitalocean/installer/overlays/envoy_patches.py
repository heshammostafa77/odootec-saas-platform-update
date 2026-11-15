"""Selective, anchor-checked Envoy integration over the maintained cloud package.
Frozen HMLAB provenance, CSI ownership/fencing and disabled preview stay intact.
"""
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def verify():
 source=ROOT/'overlays/envoy';record=json.loads((source/'UPSTREAM.json').read_text());raw=(source/'project-envoy.mjs').read_bytes()
 if hashlib.sha256(raw).hexdigest()!=record['files']['chart/app/project-envoy.mjs']:raise ValueError('Reviewed Envoy helper provenance mismatch')
 return record
def patch(out,replace):
 verify()
 app=out/'app';source=ROOT/'overlays/envoy';record=json.loads((source/'UPSTREAM.json').read_text());raw=(source/'project-envoy.mjs').read_bytes()
 if hashlib.sha256(raw).hexdigest()!=record['files']['chart/app/project-envoy.mjs']:raise ValueError('Reviewed Envoy helper provenance mismatch')
 (app/'project-envoy.mjs').write_bytes(raw)
 p=app/'project-workload.lab.mjs';s=p.read_text();s="import {envoyResources,proxyModeKey} from './project-envoy.mjs';\n"+s
 s=replace(s,'  const labels = { [projectLabel]: name };',"  const mode=pilot.record?.data.proxyMode||settings.proxy?.mode||'nginx';\n  if(!['nginx','envoy-only'].includes(mode))throw Error('Unknown proxy mode');\n  const direct=mode==='envoy-only';\n  const labels = { [projectLabel]: name, [proxyModeKey]:mode };")
 s=replace(s,"    const result = await kubernetes(path, {\n      apiVersion, kind, metadata: { name: resourceName, labels }, ...fields\n    });", """    const object={apiVersion,kind,metadata:{name:resourceName,labels},...fields};
    if(direct&&kind==='Deployment'){
      const pod=object.spec.template.spec,o=pod.containers.find(c=>c.name==='odoo');
      pod.containers=[o];pod.volumes=pod.volumes.filter(v=>v.name!=='gateway');o.args.push('--http-interface=0.0.0.0');
      o.ports=[{name:'web',containerPort:8069},{name:'websocket',containerPort:8072}];
      o.startupProbe={httpGet:{path:'/web/login?db=odoo',port:8069},periodSeconds:5,failureThreshold:90};
      o.readinessProbe={httpGet:{path:'/web/login?db=odoo',port:8069},periodSeconds:5};
    }
    const result=await kubernetes(path,object);""")
 s=replace(s,'ports: [{ port: 8080 }]','ports: direct?[{port:8069},{port:8072}]:[{port:8080}]')
 s=replace(s,"selector: labels, ports: [{ port: 80, targetPort: 'web' }]", "selector: labels, ports:[{name:'http',port:80,targetPort:'web'},...(direct?[{name:'websocket',port:8072,targetPort:'websocket'}]:[])]")
 s=replace(s,"  await add(group('gateway.networking.k8s.io/v1', 'httproutes'),", """  if(direct)for(const resource of envoyResources(settings,pilot)){
    const {metadata,...fields}=resource;
    await add(group(resource.apiVersion,resource.kind==='HTTPRoute'?'httproutes':resource.kind==='BackendTrafficPolicy'?'backendtrafficpolicies':'envoyextensionpolicies'),resource.apiVersion,resource.kind,metadata.name,{...fields,metadata});
  }
  else await add(group('gateway.networking.k8s.io/v1', 'httproutes'),""")
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'builds.mjs';s=p.read_text();s="import {setEnvironmentBackend,directHealthPath,proxyMode} from './project-envoy.mjs';\n"+s
 a=s.index('  async function route(state, maintenance, suspended = false) {');b=s.index('\n  async function setDeployment',a)
 s=s[:a]+"  async function route(state,maintenance,suspended=false){await setEnvironmentBackend(k,ns,state.environment,suspended?'subscription-expired':maintenance?'build-maintenance':state.environment+'-odoo');}\n"+s[b:]
 s=replace(s,"await fetch('http://' + state.environment + '-odoo.' + ns + '.svc/healthz'", "await fetchImpl('http://' + state.environment + '-odoo.' + ns + '.svc'+directHealthPath(live)")
 s=replace(s,'ports: [{ port: 8080 }]','ports: [{port:proxyMode(deployment)===\'envoy-only\'?8069:8080}]')
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'subscriptions.mjs';s="import {setEnvironmentBackend} from './project-envoy.mjs';\n"+p.read_text();a=s.index('  async function routeTo(name, suspended) {');b=s.index('\n  const registry',a)
 s=s[:a]+"  async function routeTo(name,suspended){return setEnvironmentBackend(kubernetes,namespace,name.slice(0,-5),suspended?'subscription-expired':name);}\n"+s[b:];p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'project-imports.mjs';s="import {setEnvironmentBackend,directHealthPath} from './project-envoy.mjs';\n"+p.read_text();a=s.index('  async function route(');b=s.index('  async function healthy(',a)
 s=s[:a]+"  async function route(s,paused){await setEnvironmentBackend(k,ns,s.environment,paused?'build-maintenance':s.environment+'-odoo');}\n"+s[b:]
 s=replace(s,"'-odoo.'+ns+'.svc/healthz'", "'-odoo.'+ns+'.svc'+directHealthPath(d)")
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'github.mjs';s="import {proxyMode,setEnvoyWorkerRoute} from './project-envoy.mjs';\n"+p.read_text()
 s=replace(s,'branch: stage.branch, deleting:',"branch: stage.branch, proxyMode:stage.proxyMode||'nginx', deleting:")
 s=replace(s,'stage = { name, branch, capacityPlan,',"stage = { name, branch, proxyMode:config.provisioning.proxy?.mode||'nginx', capacityPlan,")
 s=replace(s,'data: { name, ...(capacityPlan',"data: { name, proxyMode:config.provisioning.proxy?.mode||'nginx', ...(capacityPlan")
 s=replace(s,'if (!odoo?.args || !gateway?.configMap)',"if (!odoo?.args || (proxyMode(deployment)!=='envoy-only'&&!gateway?.configMap))")
 old="""          gateway.configMap.name = multiprocess ? 'project-odoo-worker-gateway' : 'project-odoo-gateway';
          const result = await kubernetes(path, {
            metadata: { resourceVersion: deployment.metadata.resourceVersion },
            spec: { template: { spec: { containers, volumes } } }
          }, 'PATCH');"""
 new="""          let rollbackRoute;
          if(proxyMode(deployment)==='envoy-only')rollbackRoute=await setEnvoyWorkerRoute(kubernetes,pilot.workloadNamespace,pilot.project,Number(workers));
          else gateway.configMap.name=multiprocess?'project-odoo-worker-gateway':'project-odoo-gateway';
          let result;
          try{result=await kubernetes(path,{metadata:{resourceVersion:deployment.metadata.resourceVersion},spec:{template:{spec:{containers,volumes}}}},'PATCH');}
          catch(error){if(rollbackRoute)await rollbackRoute();throw error;}
          if(result.status!==200&&rollbackRoute)await rollbackRoute();"""
 s=replace(s,old,new);p.write_text(s,encoding='utf-8',newline='\n')
 p=out/'templates/setup.yaml';s=replace(p.read_text(),'  project-proxy.mjs: |','  project-envoy.mjs: |\n{{ .Files.Get "app/project-envoy.mjs" | indent 4 }}\n  project-proxy.mjs: |');p.write_text(s,encoding='utf-8',newline='\n')
 p=out/'templates/project-proxy-policy.yaml';s=replace(p.read_text(),'          operator: Exists','          operator: Exists\n        - key: hmlab.io/proxy-mode\n          operator: NotIn\n          values: [envoy-only]');p.write_text(s,encoding='utf-8',newline='\n')
