#!/usr/bin/env python3
"""HMLAB-only HTTPS Connect checks. Tickets/cookies stay in process memory, never logs."""
import argparse,hashlib,json,re,subprocess,socket,ssl,base64
import requests
from pathlib import Path
TARGETS={'hmlab-ee18-verify','hmlab-ee19-verify','hmlab-ee20-verify','hmlab-project-test','shada-custom-addons'}
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--project',required=True,choices=sorted(TARGETS));p.add_argument('--branch',required=True);p.add_argument('--host',required=True);p.add_argument('--environment');a=p.parse_args()
 if not re.fullmatch(r'[a-z0-9-]+\.(?:dev|cloud)\.odootec\.com',a.host):raise ValueError('Unexpected host')
 command="sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf exec -i -n hmlab-platform deployment/platform-setup -- node --input-type=module - "+a.project+' '+__import__('shlex').quote(a.branch)
 helper=Path(__file__).with_name('envoy-connect-check.mjs').read_text()
 html=subprocess.run(['ssh','k8s-cp01',command],input=helper,check=True,capture_output=True,text=True).stdout;ticket=re.search(r'name="ticket" value="([A-Za-z0-9_.-]+)"',html)
 if not ticket:raise RuntimeError('No actual Connect form')
 s=requests.Session();origin='https://'+a.host;r=s.post(origin+'/hmlab/connect',data={'ticket':ticket[1]},headers={'Origin':'https://portal.dev.odootec.com'},allow_redirects=False,timeout=30)
 assert r.status_code==303 and s.cookies.get('session_id'),'Connect login failed'
 def rpc(model,method,args):
  r=s.post(origin+'/web/dataset/call_kw/'+model+'/'+method,json={'jsonrpc':'2.0','id':1,'method':'call','params':{'model':model,'method':method,'args':args,'kwargs':{}}},timeout=30);data=r.json();assert r.status_code==200 and 'error' not in data,model+' RPC failed';return data['result']
 ids=rpc('res.partner','search',[[],0,1]);assert ids and rpc('res.partner','read',[ids,['name']]),'Record unavailable'
 attachments=rpc('ir.attachment','search',[[['type','=','binary'],['file_size','>',0]],0,1]);attachment_check=False
 if attachments:
  info=rpc('ir.attachment','read',[attachments,['checksum']])[0];r=s.get(origin+'/web/content/'+str(attachments[0])+'?download=true',timeout=30);assert r.status_code==200 and hashlib.sha1(r.content).hexdigest()==info['checksum'],'Attachment checksum mismatch';attachment_check=True
 env=a.environment or a.project
 if not (env==a.project or env.startswith(a.project+'-stg-')):raise ValueError('Unexpected environment')
 code='import ast,pathlib; t=ast.parse(pathlib.Path("/usr/lib/python3/dist-packages/odoo/addons/bus/websocket.py").read_text()); print(next(n.value.value for n in ast.walk(t) if isinstance(n,ast.Assign) and any(isinstance(x,ast.Name) and x.id=="_VERSION" for x in n.targets)))'
 import shlex
 cmd=shlex.join(['sudo','-n','kubectl','--kubeconfig','/etc/kubernetes/admin.conf','exec','-n','hmlab-projects','deployment/'+env+'-odoo','-c','odoo','--','python3','-c',code]);ws=subprocess.run(['ssh','k8s-cp01',cmd],check=True,capture_output=True,text=True).stdout.strip();assert re.fullmatch(r'[a-zA-Z0-9.\-]+',ws)
 page=s.get(origin+'/odoo',timeout=30);assert page.status_code==200
 with socket.create_connection((a.host,443),timeout=20) as raw:
  with ssl.create_default_context().wrap_socket(raw,server_hostname=a.host) as sock:
   key=base64.b64encode(b'0123456789abcdef').decode();headers=f'GET /websocket?version={ws} HTTP/1.1\r\nHost: {a.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nCookie: session_id={s.cookies.get("session_id")}\r\nOrigin: {origin}\r\n\r\n';sock.sendall(headers.encode());status=sock.recv(4096).split(b'\r\n')[0].decode();assert '101' in status,status
 for path in ['/web/database/manager','/web/%64atabase/manager']:
  assert s.get(origin+path,timeout=20).status_code==404
 print(json.dumps({'project':a.project,'branch':a.branch,'host':a.host,'connect':True,'record':True,'attachmentChecksum':attachment_check,'websocket':101,'databaseManagerBlocked':True}))
if __name__=='__main__':main()
