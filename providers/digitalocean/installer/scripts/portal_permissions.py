#!/usr/bin/env python3
"""Review-only portal permission proposal. Never rendered into the active chart."""
import argparse,importlib.util,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def proposal(config):
 s=importlib.util.spec_from_file_location('permissions_config',ROOT/'scripts/platform.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m);m.validate(config)
 install=config['installation'];namespace=config['projectsNamespace'];service={'kind':'ServiceAccount','name':install,'namespace':config['platformNamespace']}
 rules=[{'apiGroups':[''],'resources':['pods','pods/log','configmaps','services','secrets','persistentvolumeclaims'],'verbs':['get','list']},
   {'apiGroups':[''],'resources':['configmaps','services','secrets'],'verbs':['create','patch','delete']},
   {'apiGroups':[''],'resources':['persistentvolumeclaims'],'verbs':['delete']},
   {'apiGroups':[''],'resources':['pods/exec'],'verbs':['get','create']},
   {'apiGroups':['apps'],'resources':['deployments','replicasets'],'verbs':['get','list']},
   {'apiGroups':['apps'],'resources':['deployments'],'verbs':['create','patch','delete']},
   {'apiGroups':['batch'],'resources':['jobs'],'verbs':['get','list','create','delete']},
   {'apiGroups':['networking.k8s.io'],'resources':['networkpolicies'],'verbs':['get','list','create','patch','delete']},
   {'apiGroups':['gateway.envoyproxy.io'],'resources':['backendtrafficpolicies','envoyextensionpolicies'],'verbs':['get','list','create','patch','delete']},
   {'apiGroups':['gateway.networking.k8s.io'],'resources':['httproutes'],'verbs':['get','list','create','patch','delete']},
   {'apiGroups':['postgresql.cnpg.io'],'resources':['clusters'],'verbs':['get','list','create','delete']},
   {'apiGroups':['postgresql.cnpg.io'],'resources':['backups','scheduledbackups'],'verbs':['get','list']},
   {'apiGroups':['barmancloud.cnpg.io'],'resources':['objectstores'],'verbs':['get','list']}]
 role={'apiVersion':'rbac.authorization.k8s.io/v1','kind':'Role','metadata':{'name':install+'-project-runtime-proposal','namespace':namespace,'labels':{'odoo-platform.io/installation':install}},'rules':rules}
 binding={'apiVersion':role['apiVersion'],'kind':'RoleBinding','metadata':{'name':role['metadata']['name'],'namespace':namespace},'roleRef':{'apiGroup':'rbac.authorization.k8s.io','kind':'Role','name':role['metadata']['name']},'subjects':[service]}
 return {'schemaVersion':1,'activationAllowed':False,'productionTransportEnabled':False,'objects':[role,binding],
   'reviewRequired':['Namespace-wide Secret get/list grants payload access; Kubernetes RBAC cannot enforce metadata-only reads or installation labels','pods/exec can modify project data; portal owner/origin and selected Pod/ReplicaSet/Deployment UID checks remain required','Pod/Job creation can mount namespace Secrets. Use a dedicated installation/projects namespace and admission restrictions','No PV or CSI attachment writes, finalizer removal, cron controllers, cluster-admin or wildcard rights','This proposal is outside Helm/install plans. A later live adapter and explicit permission review are required']}
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--config',required=True);a=p.parse_args();print(json.dumps(proposal(json.loads(Path(a.config).read_text())),indent=2))
