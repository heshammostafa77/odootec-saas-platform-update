// Cloud journal binding for the reviewed upstream Envoy-only route helper.
import {proxyMode} from '../overlays/envoy/project-envoy.mjs';
import {blocked,getObject} from './cloud-snapshot.mjs';
export const proxyModeKey='hmlab.io/proxy-mode';
export function routePaths(c,entry){const base='/apis/gateway.networking.k8s.io/v1/namespaces/'+c.namespace+'/httproutes/'+entry.environmentName+'-odoo';return [base,...(entry.objectUIDs?.[base+'-ws']?[base+'-ws']:[])];}
export async function ownedRoutes(session,entry,optional=false){
 const paths=routePaths(session.c,entry),routes=[];
 for(const path of paths){const route=await getObject(session.k,path,optional);if(!route)continue;
  if(route.metadata.namespace!==session.c.namespace||route.metadata.labels?.['odoo-platform.io/installation']!==session.c.installation||route.metadata.labels?.['odoo-platform.io/reservation']!==entry.token||route.metadata.labels?.['hmlab.io/project']!==entry.environmentName||route.metadata.uid!==entry.objectUIDs?.[path]||!route.metadata.ownerReferences?.some(r=>r.uid===entry.stateUID))blocked('ENVIRONMENT_OWNERSHIP','Saved route identity changed');
  if(proxyMode(route)==='envoy-only'&&paths.length!==2)blocked('ENVIRONMENT_OWNERSHIP','Direct environment is missing its saved WebSocket identity');
  routes.push({path,route});
 }
 if(paths.length===2&&routes.some(x=>proxyMode(x.route)!=='envoy-only'))blocked('ENVIRONMENT_OWNERSHIP','Mixed route modes need review');
 return routes;
}
export async function maintenanceRoutes(session,entry){
 const routes=await ownedRoutes(session,entry,true);
 for(const {path,route} of routes){const rules=route.spec.rules.map(r=>({...r,...(r.backendRefs&&{backendRefs:r.backendRefs.map(b=>({...b,name:'build-maintenance',port:80}))})}));await session.assertHeld();const result=await session.k(path,{metadata:{uid:route.metadata.uid,resourceVersion:route.metadata.resourceVersion},spec:{rules}},'PATCH');if(result.status!==200)blocked('OBJECT_CONFLICT','Maintenance route changed; retry before stopping application');}
}
