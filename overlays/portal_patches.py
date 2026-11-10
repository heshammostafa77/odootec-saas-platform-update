"""Reviewed portal seams applied only to the verified maintained chart.
The cloud object is issued exclusively by the in-memory simulation constructor.
"""
def patch(out,replace):
 app=out/'app';p=app/'github.mjs';s=p.read_text()
 s="import {isPortalSimulation} from './cloud-portal.mjs';\n"+s
 s=replace(s,'export function githubRoutes({ config, credentials, kubernetes, html, projectSubscriptions }) {','export function githubRoutes({ config, credentials, kubernetes, html, projectSubscriptions, cloud }) {')
 s=replace(s,"  if(config.enabled || Object.keys(config.provisioning||{}).length) throw Error('Cloud GitHub lifecycle remains disabled pending installer and portal integration');", "  if(cloud && !isPortalSimulation(cloud)) throw Error('Unknown cloud portal adapter');\n  if(!cloud && (config.enabled || Object.keys(config.provisioning||{}).length)) throw Error('Cloud GitHub lifecycle remains disabled pending installer and portal integration');\n  const fetch = cloud ? cloud.fetch : globalThis.fetch;")
 for old,new in [('buildPipeline','legacyBuildPipeline'),('provisionProject','legacyProvisionProject'),('deleteEnvironment','legacyDeleteEnvironment'),('ensureProjectDns','legacyEnsureProjectDns'),('deleteProjectDns','legacyDeleteProjectDns'),('projectBackups','legacyProjectBackups'),('projectImports','legacyProjectImports'),('projectShell','legacyProjectShell')]:
  # Only import binding; body calls below resolve to the explicit local seam.
  import re
  s,count=re.subn(r'(?m)^(import \{[^\n]*?)(?<![A-Za-z])'+old+r'(?=\s*[,}])',lambda m:m[1]+old+' as '+new,s,count=1)
  if count!=1:raise ValueError('Portal import anchor changed: '+old)
 aliases='''  const provisionProject = cloud ? (_k,_c,pilot,key,sourceProject)=>cloud.provision(pilot,key,sourceProject) : legacyProvisionProject;
  const deleteEnvironment = cloud ? (_k,_s,_t,pilot)=>cloud.delete(pilot) : legacyDeleteEnvironment;
  const ensureProjectDns = cloud ? (_s,_t,host)=>cloud.ensureDns(host) : legacyEnsureProjectDns;
  const deleteProjectDns = cloud ? (_s,_t,host)=>cloud.releaseDns(host) : legacyDeleteProjectDns;
  const buildPipeline = cloud ? options=>cloud.builds(options) : legacyBuildPipeline;
  const projectBackups = cloud ? options=>cloud.backups(options) : legacyProjectBackups;
  const projectImports = cloud ? options=>cloud.imports(options) : legacyProjectImports;
  const projectShell = cloud ? options=>cloud.shell(options) : legacyProjectShell;
'''
 s=replace(s,'  const namespace = process.env.NAMESPACE;',aliases+'  const namespace = cloud ? config.platformNamespace : process.env.NAMESPACE;')
 s=replace(s,'  const admitStaging = config.provisioning && stagingAdmission(kubernetes, config);','  const admitStaging = config.provisioning && (cloud ? input=>cloud.admit(input) : stagingAdmission(kubernetes, config));')
 for old,new in [('  if(imports){','  if(imports && !cloud){'),('  if (backups) {','  if (backups && !cloud) {'),('  if (builds && config.provisioning.buildsEnabled) {','  if (builds && config.provisioning.buildsEnabled && !cloud) {'),('  if(branchCleanup && config.enabled){','  if(branchCleanup && config.enabled && !cloud){')]:s=replace(s,old,new)
 s=replace(s,"const query = target.expr.replaceAll('${environment:regex}', environment)","const query = target.expr.replaceAll('${projectsNamespace}',config.provisioning.namespace).replaceAll('${environment:regex}', environment)")
 s=replace(s,'  const statusPage=projectStatus({config,kubernetes,projects:dynamicProjects,backups});','  const statusPage=projectStatus({config,kubernetes,projects:dynamicProjects,backups,fetchImpl:fetch});')
 s=replace(s,"    if (!['/api/project-status'", "    if (cloud && !cloud.routeAllowed(req)) { send(409,{error:'This operation requires a separate cloud safety review.'}); return true; }\n    if (!['/api/project-status'")
 s=replace(s,"      send(502, { error: error.message });", "      send(cloud ? error.status || 502 : 502, { error: error.message });")
 s=replace(s,'  handler.upgrade=shells.upgrade;', '''  if(cloud) handler.simulationWorkers={builds,backups,imports,branchCleanup};
  handler.upgrade=shells.upgrade;''')
 p.write_text(s,encoding='utf-8',newline='\n')
 # Keep production resource/schema gates while injecting external I/O only in the
 # simulation harness. Defaults stay identical for frozen baseline tests.
 p=app/'builds.mjs';s=p.read_text();s=replace(s,'export function buildPipeline({ kubernetes: k, config, installationToken, apiRequest, resolveEnvironment }) {','export function buildPipeline({ kubernetes: k, config, installationToken, apiRequest, resolveEnvironment, fetchImpl = globalThis.fetch }) {')
 s=replace(s,"    const response = await fetch('https://api.github.com/repos/'", "    const response = await fetchImpl('https://api.github.com/repos/'")
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'project-imports.mjs';s=p.read_text();s=replace(s,'resolve,hasBuild,backups,store:providedStore})','resolve,hasBuild,backups,store:providedStore,fetchImpl=globalThis.fetch})');s=s.replace('await fetch(', 'await fetchImpl(')
 a=s.index('    for(const record of records){const s=JSON.parse(record.data.state);if(s.phase!==' )
 b=s.index('  }finally{running=false;}}',a)
 s=s[:a]+'    // Object/version retention is a separately reviewed operation.\n'+s[b:]
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'project-status.mjs';s=p.read_text();s=replace(s,'export function projectStatus({config,kubernetes,projects,backups}){','export function projectStatus({config,kubernetes,projects,backups,fetchImpl=globalThis.fetch}){');s=s.replace('await fetch(', 'await fetchImpl(');s=replace(s,"portalNs=process.env.NAMESPACE||'hmlab-platform',portalName=process.env.PORTAL_DEPLOYMENT||'platform-setup'","portalNs=config.platformNamespace||process.env.NAMESPACE||'hmlab-platform',portalName=config.installation||process.env.PORTAL_DEPLOYMENT||'platform-setup'");p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'project-shell.mjs';s=p.read_text();s=replace(s,'export function projectShell({config,kubernetes,resolve,isOwner}){','export function projectShell({config,kubernetes,resolve,isOwner,openExec}){')
 start=s.index("   upstream=new WebSocket('wss://kubernetes.default.svc")
 end=s.index('   // Buffer the greeting',start)
 old=s[start:end];s=s[:start]+'''   upstream=openExec ? await openExec({namespace:ns,pod:selected.pod,container:'odoo',query,podUID:selected.podUID}) : '''+old.strip().removeprefix('upstream=')+'\n'+s[end:]
 # Verify the actual ReplicaSet->Deployment owner chain, not merely its kind.
 s=replace(s,"return {pilot,pod:pod.metadata.name,command:shellCommand(","return {pilot,pod:pod.metadata.name,podUID:pod.metadata.uid,command:shellCommand(")
 s=replace(s,"if(current.pod!==selected.pod)","if(current.pod!==selected.pod||current.podUID!==selected.podUID)")
 s=replace(s,"  if(!pod)throw Error('No ready Odoo container is available.');", "  if(!pod)throw Error('No ready Odoo container is available.');\n  if(openExec){\n    const ref=pod.metadata.ownerReferences.find(r=>r.kind==='ReplicaSet');\n    const rs=await kubernetes('/apis/apps/v1/namespaces/'+ns+'/replicasets/'+encodeURIComponent(ref.name));\n    if(rs.status!==200||rs.data.metadata.uid!==ref.uid||!rs.data.metadata.ownerReferences?.some(r=>r.uid===d.data.metadata.uid&&r.kind==='Deployment'))throw Error('Odoo container ownership changed');\n  }")
 p.write_text(s,encoding='utf-8',newline='\n')

 (out/'templates/cloud-manual-workers.yaml').write_text("""{{- with .Values.github.provisioning }}
apiVersion: v1
kind: ConfigMap
metadata:
  name: project-backup-worker
  namespace: {{ required \"Set the project workload namespace\" .namespace }}
data:
  backup.py: |
{{ $.Files.Get \"app/backup-worker.py\" | indent 4 }}
  primary_guard.py: |
{{ $.Files.Get \"app/primary_guard.py\" | indent 4 }}
  build_snapshot.py: |
{{ $.Files.Get \"app/build_snapshot.py\" | indent 4 }}
  manual_archive.py: |
{{ $.Files.Get \"app/manual_archive.py\" | indent 4 }}
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: project-import-worker
  namespace: {{ .namespace }}
data:
  import.py: |
{{ $.Files.Get \"app/import-worker.py\" | indent 4 }}
  primary_guard.py: |
{{ $.Files.Get \"app/primary_guard.py\" | indent 4 }}
  build_snapshot.py: |
{{ $.Files.Get \"app/build_snapshot.py\" | indent 4 }}
  manual_archive.py: |
{{ $.Files.Get \"app/manual_archive.py\" | indent 4 }}
{{- end }}
""",encoding='utf-8',newline='\n')

 p=app/'odoo-releases.mjs';s=p.read_text();s=replace(s,"edition: 'Community', image: settings.odooImage,","edition: 'Community', image: settings.odooImage, imagePullSecret: settings.imagePullSecret,");p.write_text(s,encoding='utf-8',newline='\n')

 p=app/'project-monitor.json';s=p.read_text().replace('hmlab-projects','${projectsNamespace}');p.write_text(s,encoding='utf-8',newline='\n')
