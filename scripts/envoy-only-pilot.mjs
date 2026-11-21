// Disposable HMLAB experiment only. Not imported by serving provisioning code.
// Render with: node scripts/envoy-only-pilot.mjs > .local/envoy-only/policies.json
import { pathToFileURL } from 'node:url';
// Gateway v1.8.6 emits gzip from the legacy compression field; the newer
// compressor field is schema-accepted but absent from its compiled routes.
export const pilotName='hmlab-envoy-only-check';
export function pilotPolicies({name=pilotName,namespace='hmlab-projects',host=name+'.cloud.odootec.com',workerMode=true}={}) {
  if(name!==pilotName||namespace!=='hmlab-projects'||host!==pilotName+'.cloud.odootec.com')throw Error('Only the fixed disposable HMLAB target is allowed');
  const service=name+'-odoo',normal=service,ws=service+'-ws';
  // Exclude these experiment routes from the existing project-wide Nginx policy.
  // Cleanup restores the normal ownership label before standard volume cleanup.
  const metadata=n=>({name:n,namespace,labels:{'hmlab.io/envoy-only-pilot':name}});
  const parentRefs=[{name:'hmlab-gateway',namespace:'hmlab-gateway',sectionName:'https'}];
  const target=name=>({group:'gateway.networking.k8s.io',kind:'HTTPRoute',name});
  const route=(name,rules)=>({apiVersion:'gateway.networking.k8s.io/v1',kind:'HTTPRoute',metadata:metadata(name),spec:{hostnames:[host],parentRefs,rules}});
  const lua=`
function envoy_on_request(h)
  local headers=h:headers()
  local path=headers:get(':path') or ''
  if string.sub(path,1,13)=='/web/database' then h:respond({[':status']='404'},'Not found');return end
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
    route(ws,[{matches:[{path:{type:'PathPrefix',value:'/websocket'}}],timeouts:{request:'0s',backendRequest:'0s'},backendRefs:[{name:service,port:workerMode?8072:80}]}]),
    {apiVersion:'gateway.envoyproxy.io/v1alpha1',kind:'BackendTrafficPolicy',metadata:metadata(normal),spec:{targetRefs:[target(normal)],requestBuffer:{limit:'128Mi'},compression:[{type:'Gzip',minContentLength:1024}],timeout:{tcp:{connectTimeout:'60s'},http:{streamIdleTimeout:'720s'}}}},
    {apiVersion:'gateway.envoyproxy.io/v1alpha1',kind:'BackendTrafficPolicy',metadata:metadata(ws),spec:{targetRefs:[target(ws)],timeout:{tcp:{connectTimeout:'60s'},http:{streamIdleTimeout:'720s'}}}},
    {apiVersion:'gateway.envoyproxy.io/v1alpha1',kind:'EnvoyExtensionPolicy',metadata:metadata(normal),spec:{targetRefs:[target(normal),target(ws)],lua:[{type:'Inline',inline:lua}]}}
  ];
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href)console.log(JSON.stringify({apiVersion:'v1',kind:'List',items:pilotPolicies()},null,2));
