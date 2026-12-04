import { deploymentDatabase } from './shared-database.mjs';
// Explicit direct-Odoo routing. Legacy deployments default to nginx.
export const proxyModeKey='hmlab.io/proxy-mode';
export function proxyMode(object){const mode=object?.metadata?.labels?.[proxyModeKey]||'nginx';if(!['nginx','envoy-only'].includes(mode))throw Error('Unknown proxy mode');return mode;}
// The login page of the deployment's own database: odoo, or demo_<project> on the shared demo database.
export const directHealthPath=d=>proxyMode(d)==='envoy-only'?'/web/login?db='+deploymentDatabase(d?.spec?.template?.spec?.containers?.find(c=>c.name==='odoo')?.env).name:'/healthz';
export async function environmentRoutes(k,namespace,environment){
 const path='/apis/gateway.networking.k8s.io/v1/namespaces/'+namespace+'/httproutes/';
 const read=async name=>{const r=await k(path+name);if(r.status!==200)throw Error('Could not read the environment route');return r.data;};
 const base=await read(environment+'-odoo');if(proxyMode(base)==='nginx')return [base];
 const ws=await read(environment+'-odoo-ws');
 for(const r of [base,ws])if(proxyMode(r)!=='envoy-only'||r.metadata.labels?.['hmlab.io/project']!==environment)throw Error('Direct route ownership mismatch');
 if(!['80','8072'].includes(ws.metadata.annotations?.['hmlab.io/websocket-port']))throw Error('Direct WebSocket mode is missing');
 return [ws,base];
}
export async function setEnvironmentBackend(k,namespace,environment,target){
 const routes=await environmentRoutes(k,namespace,environment),normal=environment+'-odoo';let changed=false;
 const backends=[normal,'build-maintenance','subscription-expired','subscription-suspended','staging-stopped'];
 if(!backends.includes(target))throw Error('Unknown serving backend');
 for(const r of routes){
  const direct=proxyMode(r)==='envoy-only',ws=r.metadata.name.endsWith('-ws');
  const rules=r.spec.rules.map(rule=>({...rule,...(rule.backendRefs&&{backendRefs:rule.backendRefs.map(ref=>{
   if(!backends.includes(ref.name))throw Error('Custom backend requires administrator review');
   return {...ref,name:target,...(direct&&{port:target===normal&&ws?Number(r.metadata.annotations['hmlab.io/websocket-port']):80})};
  })})}));
  if(JSON.stringify(rules)===JSON.stringify(r.spec.rules))continue;
  const result=await k('/apis/gateway.networking.k8s.io/v1/namespaces/'+namespace+'/httproutes/'+r.metadata.name,{metadata:{resourceVersion:r.metadata.resourceVersion},spec:{rules}},'PATCH');
  if(result.status!==200)throw Error('Environment route changed; retry before changing data');changed=true;
 }
 return !changed;
}
export async function setEnvoyWorkerRoute(k,namespace,environment,workers){
 const routes=await environmentRoutes(k,namespace,environment),ws=routes.find(r=>r.metadata.name.endsWith('-ws'));
 if(!ws)throw Error('Direct WebSocket route is missing');
 if(routes.some(r=>r.spec.rules.some(rule=>rule.backendRefs?.some(ref=>ref.name!==environment+'-odoo'))))throw Error('Worker settings are blocked during maintenance or expiry');
 const port=workers?8072:80,path='/apis/gateway.networking.k8s.io/v1/namespaces/'+namespace+'/httproutes/'+ws.metadata.name;
 const rules=ws.spec.rules.map(rule=>({...rule,backendRefs:rule.backendRefs.map(ref=>({...ref,port}))}));
 const result=await k(path,{metadata:{resourceVersion:ws.metadata.resourceVersion,annotations:{'hmlab.io/websocket-port':String(port)}},spec:{rules}},'PATCH');
 if(result.status!==200)throw Error('WebSocket route changed; retry worker settings');
 return async()=>{const r=await k(path);if(r.status!==200||r.data.metadata.uid!==ws.metadata.uid||JSON.stringify(r.data.spec.rules)!==JSON.stringify(rules))throw Error('Worker route rollback needs administrator review');const restored=await k(path,{metadata:{resourceVersion:r.data.metadata.resourceVersion,annotations:{'hmlab.io/websocket-port':ws.metadata.annotations['hmlab.io/websocket-port']}},spec:{rules:ws.spec.rules}},'PATCH');if(restored.status!==200)throw Error('Worker route rollback needs retry');};
}
// Sign-in POSTs (the nginx gateway's paths), per environment and Envoy replica; Odoo's cooldown is per address.
// proxy.envoySignInPerMinute: 0 turns it off.
export const SIGN_IN_PATHS='^/web/(login|session/authenticate|reset_password|signup)(/.*)?$';
export function signInRateLimit(settings){
 const perMinute=settings?.proxy?.envoySignInPerMinute??120;
 if(!Number.isSafeInteger(perMinute)||perMinute<0)throw Error('github.provisioning.proxy.envoySignInPerMinute must be a whole number, 0 or more.');
 return perMinute?{type:'Local',local:{rules:[{clientSelectors:[{path:{type:'RegularExpression',value:SIGN_IN_PATHS},methods:[{value:'POST'}]}],
  limit:{requests:perMinute,unit:'Minute'}}]}}:null;
}
// Brings existing Envoy-only policies to the current limit; returns how many changed.
// The API server sorts keys and adds invert:false; compare without both so an unchanged policy is not re-patched.
const canon=v=>Array.isArray(v)?v.map(canon):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>!(k==='invert'&&v[k]===false)).map(k=>[k,canon(v[k])])):v??null;
const same=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
export async function syncSignInLimits(k,namespace,settings){
 const desired=signInRateLimit(settings);
 const list=await k('/apis/gateway.envoyproxy.io/v1alpha1/namespaces/'+namespace+'/backendtrafficpolicies?labelSelector='+encodeURIComponent(proxyModeKey+'=envoy-only'));
 if(list.status!==200)throw Error('Could not list environment traffic policies.');
 let changed=0;
 for(const policy of list.data.items||[]){
  const project=policy.metadata.labels?.['hmlab.io/project'];
  if(!project||policy.metadata.name!==project+'-odoo')continue;
  if(same(policy.spec.rateLimit,desired))continue;
  const result=await k('/apis/gateway.envoyproxy.io/v1alpha1/namespaces/'+namespace+'/backendtrafficpolicies/'+policy.metadata.name,
   {metadata:{resourceVersion:policy.metadata.resourceVersion},spec:{rateLimit:desired}},'PATCH');
  if(result.status===200)changed++;else console.error('Sign-in limit:',policy.metadata.name,'not updated',result.status);
 }
 return changed;
}
export function envoyResources(settings,pilot,workerMode=false){
 const name=pilot.project,namespace=pilot.workloadNamespace,host=pilot.host,service=name+'-odoo',normal=service,ws=service+'-ws';
 const metadata=n=>({name:n,namespace,labels:{'hmlab.io/project':name,[proxyModeKey]:'envoy-only'}});
 const parentRefs=[{name:settings.gatewayName,namespace:settings.gatewayNamespace,sectionName:settings.httpsListener}];
 const target=name=>({group:'gateway.networking.k8s.io',kind:'HTTPRoute',name});
 const route=(name,rules)=>({apiVersion:'gateway.networking.k8s.io/v1',kind:'HTTPRoute',metadata:metadata(name),spec:{hostnames:[host],parentRefs,rules}});
  const lua=`
function envoy_on_request(h)
  local headers=h:headers()
  local path=headers:get(':path') or ''
  if string.sub(path,1,13)=='/web/database' then h:respond({[':status']='404'},'Not found');return end
  -- Odoo's database service over XML-RPC (create, drop, dump, restore); the database manager is off.
  local route=string.match(path,'^[^?#]*')
  if route=='/xmlrpc/db' or route=='/xmlrpc/2/db' or string.match(route,'^/xmlrpc/db/') or string.match(route,'^/xmlrpc/2/db/') then h:respond({[':status']='404'},'Not found');return end
  -- Envoy is the edge proxy and appends its observed peer to XFF.
  -- Match the deployed Nginx last-address trust rule; ignore client prefixes.
  local xff=headers:get('x-forwarded-for') or ''
  local peer=string.match(xff,'([^,]+)%s*$')
  if not peer then h:respond({[':status']='400'},'Missing trusted peer');return end
  peer=string.match(peer,'^%s*(.-)%s*$')
  headers:replace('x-forwarded-for',peer)
  headers:replace('x-real-ip',peer)
  headers:replace('x-forwarded-proto','https')
  headers:replace('x-forwarded-host',headers:get(':authority'))
  headers:remove('x-forwarded-prefix');headers:remove('authorization');headers:remove('forwarded')
end
function envoy_on_response(h)
  local headers=h:headers();local cookies={}
  for key,value in pairs(headers) do
    if string.lower(key)=='set-cookie' then
      if string.match(value,'^session_id=') then
        local parts={}
        for part in string.gmatch(value,'[^;]+') do
          local normalized=string.lower(string.match(part,'^%s*(.-)%s*$'))
          if normalized~='secure' and not string.match(normalized,'^samesite=') then table.insert(parts,part) end
        end
        value=table.concat(parts,';')..'; Secure; SameSite=Lax'
      end
      table.insert(cookies,value)
    end
  end
  headers:remove('set-cookie')
  for _,value in ipairs(cookies) do headers:add('set-cookie',value) end
  headers:replace('strict-transport-security','max-age=31536000')
end`;
  return [route(normal,[{matches:[{path:{type:'Exact',value:'/healthz'}}],filters:[{type:'RequestRedirect',requestRedirect:{path:{type:'ReplaceFullPath',replaceFullPath:'/'},statusCode:302}}]},{matches:[{path:{type:'PathPrefix',value:'/'}}],timeouts:{request:'900s',backendRequest:'900s'},backendRefs:[{name:service,port:80}]}]),
    {...route(ws,[{matches:[{path:{type:'PathPrefix',value:'/websocket'}}],timeouts:{request:'0s',backendRequest:'0s'},backendRefs:[{name:service,port:workerMode?8072:80}]}]),metadata:{...metadata(ws),annotations:{'hmlab.io/websocket-port':String(workerMode?8072:80)}}},
    {apiVersion:'gateway.envoyproxy.io/v1alpha1',kind:'BackendTrafficPolicy',metadata:metadata(normal),spec:{targetRefs:[target(normal)],requestBuffer:{limit:(settings.proxy?.maxUploadMiB||128)+'Mi'},compression:[{type:'Gzip',minContentLength:1024}],timeout:{tcp:{connectTimeout:'60s'},http:{streamIdleTimeout:'720s'}},...(signInRateLimit(settings)&&{rateLimit:signInRateLimit(settings)})}},
    {apiVersion:'gateway.envoyproxy.io/v1alpha1',kind:'BackendTrafficPolicy',metadata:metadata(ws),spec:{targetRefs:[target(ws)],timeout:{tcp:{connectTimeout:'60s'},http:{streamIdleTimeout:'720s'}}}},
    {apiVersion:'gateway.envoyproxy.io/v1alpha1',kind:'EnvoyExtensionPolicy',metadata:metadata(normal),spec:{targetRefs:[target(normal),target(ws)],lua:[{type:'Inline',inline:lua}]}}
  ];
}
