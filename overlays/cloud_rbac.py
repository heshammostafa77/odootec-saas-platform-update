"""Cloud preview hardening; applied only after frozen-source hash verification."""
import json


def patch(out,replace):
    app=out/'app'
    p=app/'project-delete.mjs'
    p.write_text("export async function deleteEnvironment() { throw Error('Cloud deletion requires the owned simulation coordinator; live deletion is disabled'); }\n",encoding='utf-8',newline='\n')
    (app/'volume-recycling.mjs').unlink()
    p=app/'staging-capacity.mjs';s=p.read_text()
    marker='export function choosePlacement('
    if s.count(marker)!=1:raise ValueError('Local admission anchor changed')
    s=s[:s.index(marker)]+"export function choosePlacement() { throw Error('Local placement is disabled in the cloud package'); }\nexport function stagingAdmission() { throw Error('Cloud admission requires the owned simulation coordinator'); }\n"
    p.write_text(s,encoding='utf-8',newline='\n')
    p=app/'project-workload.lab.mjs';s=p.read_text()
    for old,new in [
        ("  const nodeSelector = capacityPlan && {'kubernetes.io/hostname':capacityPlan.node};\n",''),
        ("affinity: { ...(nodeSelector && {nodeSelector}), topologyKey:","affinity: { topologyKey:"),
        ('    ...(capacityPlan && {volumeName:capacityPlan.backupVolume}),\n',''),
        ('      ...(nodeSelector && {nodeSelector}),\n','')]:s=replace(s,old,new)
    p.write_text(s,encoding='utf-8',newline='\n')
    p=app/'github.mjs';s=p.read_text()
    s=replace(s,'  const configured = Boolean(',"  if(config.enabled || Object.keys(config.provisioning||{}).length) throw Error('Cloud GitHub lifecycle remains disabled pending installer and portal integration');\n  const configured = Boolean(")
    p.write_text(s,encoding='utf-8',newline='\n')
    p=out/'templates/setup.yaml';s=p.read_text()
    s=replace(s,'  volume-recycling.mjs: |\n{{ .Files.Get "app/volume-recycling.mjs" | indent 4 }}\n','')
    a=s.index('---\napiVersion: rbac.authorization.k8s.io/v1\nkind: Role\n')
    b=s.index('---\napiVersion: apps/v1\nkind: Deployment\n',a)
    s=s[:a]+s[b:];p.write_text(s,encoding='utf-8',newline='\n')
    p=out/'templates/project-provisioning.yaml';s=p.read_text()
    a=s.index('---\napiVersion: rbac.authorization.k8s.io/v1\nkind: Role\n')
    b=s.index('---\napiVersion: v1\nkind: ConfigMap\n',a)
    s=s[:a]+s[b:];p.write_text(s,encoding='utf-8',newline='\n')
    for name in ['github-workload-rbac.yaml','infrastructure-reader.yaml','project-backups.yaml']:
        (out/'templates'/name).unlink()
    # JSON is valid YAML; use it so the dependency-free audit parses actual Helm
    # output structurally, without implementing a partial YAML/RBAC parser.
    api='rbac.authorization.k8s.io/v1';subject={'kind':'ServiceAccount','name':'NAME','namespace':'NAMESPACE'}
    objects=[
        {'apiVersion':api,'kind':'Role','metadata':{'name':'NAME','namespace':'NAMESPACE'},'rules':[
            {'apiGroups':['postgresql.cnpg.io'],'resources':['clusters'],'resourceNames':['DATABASE'],'verbs':['get']}]},
        {'apiVersion':api,'kind':'RoleBinding','metadata':{'name':'NAME','namespace':'NAMESPACE'},
         'roleRef':{'apiGroup':'rbac.authorization.k8s.io','kind':'Role','name':'NAME'},'subjects':[subject]},
        {'apiVersion':api,'kind':'ClusterRole','metadata':{'name':'INVENTORY'},'rules':[
            {'apiGroups':[''],'resources':['nodes','pods','persistentvolumeclaims','persistentvolumes'],'verbs':['get','list']},
            {'apiGroups':[''],'resources':['namespaces'],'resourceNames':['kube-system'],'verbs':['get']},
            {'apiGroups':['storage.k8s.io'],'resources':['storageclasses','csinodes','volumeattachments'],'verbs':['get','list']}]},
        {'apiVersion':api,'kind':'ClusterRoleBinding','metadata':{'name':'INVENTORY'},
         'roleRef':{'apiGroup':'rbac.authorization.k8s.io','kind':'ClusterRole','name':'INVENTORY'},'subjects':[subject]}]
    for obj in objects:
        text=json.dumps(obj,indent=2)+'\n'
        for key,value in {'NAME':'.Release.Name','NAMESPACE':'.Release.Namespace','DATABASE':'.Values.postgres.clusterName',
                          'INVENTORY':'printf "%s-%s-cloud-inventory" .Release.Namespace .Release.Name'}.items():
            text=text.replace(json.dumps(key),'{{ '+value+' | toJson }}')
        (out/('templates/cloud-rbac-'+obj['kind'].lower()+'.yaml')).write_text(text,encoding='utf-8',newline='\n')
    (out/'templates/000-cloud-guards.yaml').write_text('''{{- if .Values.github.enabled }}
{{- fail "Cloud GitHub lifecycle is disabled pending installer/portal acceptance" }}
{{- end }}
{{- $p := .Values.github.provisioning | default dict }}
{{- range $key := list "checkLocalCapacity" "localVolumeRecycling" "stagingCapacity" "projectCapacity" "capacityPlan" "nodeName" "nodeSelector" "buildBackupSize" "buildTestDatabaseSize" "cloudflareDns" }}
{{- if hasKey $p $key }}
{{- fail (printf "Legacy cloud provisioning setting is forbidden: %s" $key) }}
{{- end }}
{{- end }}
{{- if or .Values.github.workloadNamespace .Values.github.workloadDeployment .Values.github.addonPilot }}
{{- fail "Legacy workload rollout settings are forbidden in the cloud preview" }}
{{- end }}
{{- if ($p.backups | default dict).enabled }}
{{- fail "Cloud manual backup/import integration is disabled pending portal acceptance" }}
{{- end }}
''',encoding='utf-8',newline='\n')
