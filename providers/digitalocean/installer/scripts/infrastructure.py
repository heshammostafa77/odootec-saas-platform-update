#!/usr/bin/env python3
"""Offline DigitalOcean infrastructure configuration and Terraform JSON generation.
No command invokes doctl, Terraform, or a cloud API. No apply/destroy subcommands.
"""
import argparse,hashlib,ipaddress,json,re,sys
from pathlib import Path
PROVIDER_VERSION='2.107.0'
NONCURRENT_VERSION_DAYS=30
NONCURRENT_ABORT_DAYS=7
REQUIRED={'schemaVersion','clusterName','region','kubernetesVersion','nodeSize','nodeCount','vpcCidr','apiAllowedCidrs','registry','spaces'}


def validate(c):
    if set(c)!=REQUIRED or c['schemaVersion']!=1:raise ValueError('Unknown/missing infrastructure fields')
    for key in ['clusterName','region','nodeSize']:
        if not isinstance(c[key],str) or not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]',c[key]):raise ValueError('Invalid '+key)
    if not re.fullmatch(r'1\.\d+\.\d+-do\.\d+',c['kubernetesVersion']):raise ValueError('Pin an exact DOKS version slug; latest is not allowed')
    if isinstance(c['nodeCount'],bool) or not isinstance(c['nodeCount'],int) or not 3<=c['nodeCount']<=100:raise ValueError('Require at least three workers')
    if len(c['clusterName'])>40:raise ValueError('Cluster name must leave room for generated suffixes (max 40 characters)')
    network=ipaddress.ip_network(c['vpcCidr'],strict=True)
    if network.version!=4 or not any(network.subnet_of(ipaddress.ip_network(r)) for r in ['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16']) or not 16<=network.prefixlen<=24:raise ValueError('VPC must be private IPv4 /16 through /24')
    if not isinstance(c['apiAllowedCidrs'],list) or not c['apiAllowedCidrs']:raise ValueError('Specify management network CIDRs')
    for item in c['apiAllowedCidrs']:
        n=ipaddress.ip_network(item,strict=True)
        if n.prefixlen < (24 if n.version==4 else 64):raise ValueError('Management CIDR is too broad; use specific operator networks')
    for key,fields in [('registry',{'mode','name','tier'}),('spaces',{'mode','name','region'})]:
        if not isinstance(c[key],dict) or set(c[key])!=fields:raise ValueError('Use only documented non-secret '+key+' fields')
        if c[key]['mode'] not in ['create','external']:raise ValueError('Choose create or external ownership mode')
        if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]',c[key]['name']):raise ValueError('Invalid '+key+' name')
    if c['registry']['tier'] not in ['starter','basic','professional']:raise ValueError('Invalid registry tier')
    if not re.fullmatch(r'[a-z0-9]+',c['spaces']['region']):raise ValueError('Invalid Spaces region')
    return c


def terraform(c):
    validate(c)
    protect={'prevent_destroy':True}
    resources={'digitalocean_vpc':{'platform':{'name':c['clusterName']+'-vpc','region':c['region'],'ip_range':c['vpcCidr'],'lifecycle':protect}},
      'digitalocean_kubernetes_cluster':{'platform':{
        'name':c['clusterName'],'region':c['region'],'version':c['kubernetesVersion'],'vpc_uuid':'${digitalocean_vpc.platform.id}',
        'ha':True,'auto_upgrade':False,'surge_upgrade':True,'destroy_all_associated_resources':False,
        'control_plane_firewall':[{'enabled':True,'allowed_addresses':c['apiAllowedCidrs']}],
        'node_pool':[{'name':c['clusterName']+'-workers','size':c['nodeSize'],'node_count':c['nodeCount'],'auto_scale':False,'labels':{'odoo-platform/installation':c['clusterName']}}],
        'lifecycle':{'prevent_destroy':True,'precondition':[{'condition':'${contains(data.digitalocean_kubernetes_versions.available.valid_versions, "'+c['kubernetesVersion']+'")}','error_message':'Selected Kubernetes slug is not available; review compatibility instead of using latest.'}]}}}}
    outputs={'cluster_id':{'value':'${digitalocean_kubernetes_cluster.platform.id}'},'cluster_endpoint':{'value':'${digitalocean_kubernetes_cluster.platform.endpoint}'}}
    if c['registry']['mode']=='create':
        resources['digitalocean_container_registry']={'platform':{'name':c['registry']['name'],'subscription_tier_slug':c['registry']['tier'],'region':c['region'],'lifecycle':protect}}
        outputs['registry_endpoint']={'value':'${digitalocean_container_registry.platform.endpoint}'}
    if c['spaces']['mode']=='create':
        resources['digitalocean_spaces_bucket']={'backup':{'name':c['spaces']['name'],'region':c['spaces']['region'],'acl':'private','force_destroy':False,'versioning':[{'enabled':True}],
            # Versioning keeps replaced/deleted backups recoverable; expire those old versions so retention
            # still bounds storage cost (docs/PORTAL-PROVIDERS.md, phase 6c).
            'lifecycle_rule':[{'id':'expire-noncurrent-versions','enabled':True,'abort_incomplete_multipart_upload_days':NONCURRENT_ABORT_DAYS,
                'noncurrent_version_expiration':[{'days':NONCURRENT_VERSION_DAYS}]}],'lifecycle':protect}}
        outputs['backup_endpoint']={'value':'${digitalocean_spaces_bucket.backup.endpoint}'}
    return {'terraform':{'required_version':'>= 1.6.0, < 2.0.0','required_providers':{'digitalocean':{'source':'digitalocean/digitalocean','version':'= '+PROVIDER_VERSION}}},'provider':{'digitalocean':{}},'data':{'digitalocean_kubernetes_versions':{'available':{}}},'resource':resources,'output':outputs}


def summary(c):
    validate(c)
    return {'executed':False,'cloudMutationsEnabled':False,'cluster':c['clusterName'],'region':c['region'],'version':c['kubernetesVersion'],
      'workers':{'count':c['nodeCount'],'size':c['nodeSize']},'haControlPlane':True,'registryOwnership':c['registry']['mode'],'backupBucketOwnership':c['spaces']['mode'],
      'resourceIntent':['VPC','DOKS cluster + worker pool']+(['private registry'] if c['registry']['mode']=='create' else [])+(['private versioned Spaces bucket'] if c['spaces']['mode']=='create' else []),
      'blockingChecks':['Account catalog/region/size/version availability and cost have not been checked','Terraform provider schema validation has not run unless separately recorded','Secure off-lab Terraform state backend and credential flow must be selected','New cluster and provider acceptance require future authorization'],
      'credentials':'Provider reads DIGITALOCEAN_TOKEN and SPACES_ACCESS_KEY_ID/SPACES_SECRET_ACCESS_KEY from the operator environment; never put them in JSON or Git.',
      'existingResources':'Reuse external resources by name/reference. Existing clusters/VPCs require reviewed Terraform import and state; do not recreate/adopt on name alone.'}


def review_plan(document):
    # Terraform show -json can contain credentials in before/after values.
    # Emit identities/actions/reasons only; never echo state or output values.
    if not document.get('format_version') or not document.get('terraform_version') or 'planned_values' not in document:raise ValueError('Expected Terraform show -json output, not a configuration or state dump')
    allowed={'digitalocean_vpc','digitalocean_kubernetes_cluster','digitalocean_container_registry','digitalocean_spaces_bucket'}
    result=[]
    for item in document.get('resource_changes',[]):
        if item.get('mode')=='data':continue
        change=item.get('change',{});actions=change.get('actions',[]);reasons=[]
        before=change.get('before') or {};after=change.get('after') or {}
        if item.get('type') not in allowed:reasons.append('Unexpected resource type')
        if not actions or any(a not in ['create','update','no-op'] for a in actions):reasons.append('Delete/replacement/unknown actions require a separate migration')
        if item.get('type')=='digitalocean_kubernetes_cluster':
            if after.get('destroy_all_associated_resources'):reasons.append('Cascade destruction is forbidden')
            if before.get('ha') is True and after.get('ha') is not True:reasons.append('Cannot disable HA control plane')
            def ver(value):
                m=re.fullmatch(r'(\d+)\.(\d+)\.(\d+)-do\.(\d+)',value or '')
                return tuple(map(int,m.groups())) if m else None
            if not ver(after.get('version')):reasons.append('Pin a known exact Kubernetes version')
            if after.get('ha') is not True:reasons.append('Reviewed profile requires HA control plane')
            if 'update' in actions and before.get('version')!=after.get('version'):
                old,new=ver(before.get('version')),ver(after.get('version'))
                if not old or not new or new<old:reasons.append('Unrecognized version change or downgrade')
            pools=after.get('node_pool') or []
            if len(pools)!=1 or pools[0].get('auto_scale') or pools[0].get('node_count',0)<3:reasons.append('Reviewed profile requires a fixed pool of at least three workers')
        if item.get('type')=='digitalocean_spaces_bucket' and (after.get('force_destroy') or after.get('acl')!='private'):reasons.append('Backup bucket must stay private and protected')
        if item.get('type')=='digitalocean_spaces_bucket':
            rules=after.get('lifecycle_rule') or []
            if not any((v.get('enabled') for v in after.get('versioning') or [])):reasons.append('Backup bucket must keep versioning enabled')
            if not any(r.get('enabled') and any(0<(x.get('days') or 0)<=365 for x in r.get('noncurrent_version_expiration') or []) for r in rules):
                reasons.append('Backup bucket must expire old object versions (1-365 days)')
        result.append({'address':item.get('address'),'actions':actions,'blocked':bool(reasons),'reasons':reasons})
    return {'executed':False,'cloudMutationsEnabled':False,'reviewPassed':bool(result) and not any(x['blocked'] for x in result),'resources':result,'note':'An offline policy review is not account validation, approval to apply, or proof of provider compatibility.'}


def ask(label,default=None):return input(label+(f' [{default}]' if default is not None else '')+': ').strip() or default or ''


def configure(path):
    c={'schemaVersion':1,'clusterName':ask('Cluster name','odoo-cloud'),'region':ask('DOKS region'),'kubernetesVersion':ask('Exact supported DOKS version slug'),
      'nodeSize':ask('Worker size slug'),'nodeCount':int(ask('Worker count','3')),'vpcCidr':ask('New VPC CIDR (check existing networks)','10.60.0.0/16'),
      'apiAllowedCidrs':[s.strip() for s in ask('Management public IP/network CIDRs, comma-separated').split(',')],
      'registry':{'mode':ask('Registry ownership: create or external','external'),'name':ask('Registry name'),'tier':ask('Registry tier (if creating)','basic')},
      'spaces':{'mode':ask('Spaces bucket ownership: create or external','external'),'name':ask('Future cloud backup bucket name'),'region':ask('Spaces region')}}
    validate(c);p=Path(path);p.parent.mkdir(parents=True,exist_ok=True)
    with p.open('x',encoding='utf-8') as f:json.dump(c,f,indent=2);f.write('\n')
    print('Saved non-secret infrastructure configuration. No cloud APIs called.')


def render(c,directory):
    out=Path(directory)
    if out.exists():raise ValueError('Output exists; generate to a new directory and diff; never overwrite state/configuration')
    out.mkdir(parents=True)
    data=(json.dumps(terraform(c),indent=2)+'\n').encode()
    (out/'main.tf.json').write_bytes(data)
    report=summary(c);report['terraformSHA256']=hashlib.sha256(data).hexdigest();(out/'plan-intent.json').write_text(json.dumps(report,indent=2)+'\n')
    return report


def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
    q=sub.add_parser('configure');q.add_argument('--output',default='deployments/infrastructure.json')
    for name in ['plan','render']:
        q=sub.add_parser(name);q.add_argument('--config',required=True)
        if name=='render':q.add_argument('--output',required=True)
    q=sub.add_parser('review-plan');q.add_argument('--plan',required=True)
    a=p.parse_args()
    try:
        if a.command=='configure':configure(a.output);return 0
        if a.command=='review-plan':
            r=review_plan(json.loads(Path(a.plan).read_text(encoding='utf-8-sig')));print(json.dumps(r,indent=2));return 0 if r['reviewPassed'] else 2
        c=validate(json.loads(Path(a.config).read_text(encoding='utf-8-sig')))
        print(json.dumps(render(c,a.output) if a.command=='render' else summary(c),indent=2));return 0
    except (ValueError,OSError,KeyError,TypeError) as e:print('ERROR: '+str(e),file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
