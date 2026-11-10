"""Digest-enforce actual rendered controller/workload images, not only inventory."""
import copy,re
IMAGE=re.compile(r'^(?:docker\.io|quay\.io|ghcr\.io|registry\.k8s\.io)/[^\s]+$')
def index(lock):
 result={}
 for item in lock['images']:
  ref=item['reference'];repo=ref.rsplit(':',1)[0]
  pinned=repo+'@'+item['digest'];result[ref]=pinned;result[pinned]=pinned
 return result

def pin(ref,lock):
 if ref not in index(lock):raise ValueError('Rendered image has no reviewed digest lock')
 return index(lock)[ref]

def enforce(documents,lock):
 """Includes CR image fields, CLI image arguments and Envoy's embedded YAML."""
 import yaml
 count=0;out=copy.deepcopy(documents)
 def walk(obj):
  nonlocal count
  if isinstance(obj,list):
   for i,v in enumerate(obj):
    if isinstance(v,str) and v.startswith('--') and '=' in v and IMAGE.fullmatch(v.split('=',1)[1]):obj[i]=v.split('=',1)[0]+'='+pin(v.split('=',1)[1],lock);count+=1
    else:walk(v)
  elif isinstance(obj,dict):
   for key,val in obj.items():
    if key=='image' and isinstance(val,str):obj[key]=pin(val,lock);count+=1
    elif key=='value' and isinstance(val,str) and str(obj.get('name','')).startswith('RELATED_IMAGE'):
     obj[key]=pin(val,lock);count+=1
    else:walk(val)
 for doc in out:
  if doc.get('kind')=='CustomResourceDefinition':continue
  walk(doc)
  if doc.get('kind')=='ConfigMap':
   for key,value in doc.get('data',{}).items():
    if key=='envoy-gateway.yaml':
     config=yaml.safe_load(value);walk(config);doc['data'][key]=yaml.safe_dump(config,sort_keys=False)
 return out,count
