#!/usr/bin/env python3
"""Explicit functional checks for the fixed disposable HMLAB Envoy-only host.
Run from the repo root; private cookies/evidence remain under ignored .local/.
Never prints credentials, Connect tickets or cookie values.
"""
import argparse,base64,hashlib,json,re,socket,ssl,subprocess,time
from pathlib import Path
import requests
NAME='hmlab-envoy-only-check';HOST=NAME+'.cloud.odootec.com';ORIGIN='https://'+HOST
ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'.local/envoy-only';OUT.mkdir(parents=True,exist_ok=True)
STATE=OUT/'session.json';REPORT=OUT/'results.json'

def run(args,**kw):return subprocess.run(args,check=True,capture_output=True,**kw).stdout

def save(p,v):p.write_text(json.dumps(v,indent=2)+'\n');p.chmod(0o600)
results=[]
def proof(test,ok,**details):
 results.append({'test':test,'passed':bool(ok),**details});save(REPORT,results);print(json.dumps(results[-1]),flush=True)
 if not ok:raise SystemExit('Disposable test failed: '+test)

def rpc(session,model,method,args,kwargs=None):
 r=session.post(ORIGIN+'/web/dataset/call_kw/'+model+'/'+method,json={'jsonrpc':'2.0','method':'call','id':1,'params':{'model':model,'method':method,'args':args,'kwargs':kwargs or {}}},timeout=45);d=r.json()
 if r.status_code!=200 or 'error' in d:raise RuntimeError('Odoo RPC failed: '+model+'/'+method)
 return d['result']

def session():
 s=requests.Session();s.trust_env=False
 if STATE.exists():s.cookies.update(json.loads(STATE.read_text())['cookies'])
 return s

def websocket(s,label):
 sock=ssl.create_default_context().wrap_socket(socket.create_connection((HOST,443),timeout=15),server_hostname=HOST);sock.settimeout(15)
 key=base64.b64encode(b'0123456789abcdef').decode();request='GET /websocket?version=saas-19.5-1 HTTP/1.1\r\nHost: '+HOST+'\r\nOrigin: '+ORIGIN+'\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: '+key+'\r\nCookie: session_id='+s.cookies.get('session_id')+'\r\n\r\n';sock.sendall(request.encode());raw=b''
 while b'\r\n\r\n' not in raw:raw+=sock.recv(4096)
 proof(label,raw.startswith(b'HTTP/1.1 101') and b'sec-websocket-accept:' in raw.lower(),status=raw.split(b'\r\n',1)[0].decode());sock.close()

def main():
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--disposable-hmlab-only',action='store_true',required=True);a.add_argument('--phase',choices=['main','resume','install','maintenance','expired'],default='main');args=a.parse_args();s=session()
 if args.phase=='main':s.cookies.clear()
 global REPORT
 REPORT=OUT/('results-'+args.phase+'.json')
 if args.phase in ['maintenance','expired']:
  expected=503 if args.phase=='maintenance' else 410
  phrase='Deployment in progress' if args.phase=='maintenance' else 'Subscription expired'
  for path in ['/','/websocket?version=saas-19.5-1']:
   r=s.get(ORIGIN+path,headers={'Upgrade':'websocket','Connection':'Upgrade'} if path.startswith('/websocket') else {},timeout=30)
   proof(args.phase+':'+path,r.status_code==expected and phrase in r.text,status=r.status_code)
  return
 if args.phase=='install':
  modules=rpc(s,'ir.module.module','search',[[['name','=','contacts']]])
  proof('contacts-module-found',len(modules)==1)
  rpc(s,'ir.module.module','button_immediate_install',[modules])
  state=rpc(s,'ir.module.module','read',[modules,['state']])
  proof('module-install-through-envoy',state[0]['state']=='installed')
  r=s.get(ORIGIN+'/hmlab/proxy-check',timeout=30);proof('session-after-module-install',r.status_code==200 and r.json().get('uid')==json.loads(STATE.read_text())['uid'])
  websocket(s,'websocket-after-module-install');return
 if args.phase=='resume':
  state=json.loads(STATE.read_text());r=s.get(ORIGIN+'/hmlab/proxy-check',timeout=30);proof('session-after-pod-replacement',r.status_code==200 and r.json().get('uid')==state['uid']);r=s.get(ORIGIN+'/web/content/'+str(state['attachment'])+'?download=true',timeout=30);proof('attachment-after-pod-replacement',r.status_code==200 and hashlib.sha256(r.content).hexdigest()==state['sha256']);websocket(s,'websocket-after-pod-replacement');return
 r=s.get(ORIGIN+'/web/login',timeout=30);proof('public-https-and-login',r.status_code==200 and 'login' in r.text.lower(),status=r.status_code)
 html=run(['ssh','k8s-cp01','sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf exec -i -n hmlab-platform deployment/platform-setup -- node --input-type=module - connect --disposable-hmlab-only'],input=(ROOT/'scripts/envoy-only-pilot-ops.mjs').read_text(),text=True)
 match=re.search(r'name="ticket" value="([A-Za-z0-9_.-]+)"',html)
 proof('actual-portal-connect-form',bool(match))
 r=s.post(ORIGIN+'/hmlab/connect',data={'ticket':match[1]},headers={'Origin':'https://portal.cloud.odootec.com'},allow_redirects=False,timeout=30)
 flags=r.headers.get('Set-Cookie','').lower();proof('connect-login-with-secure-cookie',r.status_code==303 and bool(s.cookies.get('session_id')) and all(f in flags for f in ['secure','httponly','samesite=lax']),status=r.status_code)
 r=s.post(ORIGIN+'/hmlab/connect',data={'ticket':match[1]},headers={'Origin':'https://portal.cloud.odootec.com'},timeout=30);proof('connect-ticket-replay-rejected',r.status_code==403,status=r.status_code)
 r=s.get(ORIGIN+'/hmlab/proxy-check',timeout=30);data=r.json();proof('authenticated-record-and-proxy-scheme',r.status_code==200 and data.get('uid') and data.get('scheme')=='https' and data.get('xfhost')==HOST)
 partner=data['partner'];uid=data['uid'];record=rpc(s,'res.partner','read',[[partner],['name']]);proof('existing-record-opens',record[0]['name']=='Envoy-only disposable proof')
 forged={'X-Forwarded-For':'198.51.100.123, 203.0.113.12','X-Real-IP':'198.51.100.123','X-Forwarded-Proto':'http','X-Forwarded-Host':'forged.example','X-Forwarded-Prefix':'/spoof','Forwarded':'for=198.51.100.123;proto=http','Authorization':'Bearer synthetic-invalid'}
 r=s.get(ORIGIN+'/hmlab/proxy-check',headers=forged,timeout=30);d=r.json();proof('forged-forwarding-headers-stripped',r.status_code==200 and d['scheme']=='https' and d['xfhost']==HOST and d['xff']==data['xff'] and d['xreal']==data['xreal'] and not d['authorization'] and not d['prefix'] and not d['forwarded'])
 for path in ['/web/database','/web/database/manager','/web/database/selector','/web/%64atabase/manager']:
  r=s.get(ORIGIN+path,allow_redirects=False,timeout=20);proof('database-manager-blocked:'+path,r.status_code==404,status=r.status_code)
 r=s.get('http://'+HOST+'/web/login',allow_redirects=False,timeout=20);proof('http-redirect-to-https',r.status_code in [301,308] and r.headers.get('Location','').startswith(ORIGIN),status=r.status_code)
 r=s.get(ORIGIN+'/web/login',headers={'Accept-Encoding':'gzip'},stream=True,timeout=20);proof('compression-and-hsts',r.headers.get('Content-Encoding')=='gzip' and 'max-age=31536000' in r.headers.get('Strict-Transport-Security',''),status=r.status_code);r.close()
 body=b'Envoy upload proof\n'*(2*1024*1024//19);r=s.post(ORIGIN+'/hmlab/proxy-upload',data=body,headers={'Content-Type':'application/octet-stream'},timeout=45);d=r.json();proof('binary-upload-checksum',r.status_code==200 and d.get('size')==len(body) and d.get('sha256')==hashlib.sha256(body).hexdigest(),bytes=len(body))
 oversized_file=OUT/'oversized.bin'
 try:
  with oversized_file.open('wb') as f:f.truncate(129*1024*1024)
  with oversized_file.open('rb') as f:r=s.post(ORIGIN+'/hmlab/proxy-upload',data=f,headers={'Content-Type':'application/octet-stream'},timeout=90)
  proof('129MiB-upload-rejected',r.status_code==413,status=r.status_code)
 finally:oversized_file.unlink(missing_ok=True)

 content=b'HMLAB isolated attachment proof\n'+bytes(range(256))*32;sha=hashlib.sha256(content).hexdigest()
 page=s.get(ORIGIN+'/odoo',timeout=30).text
 csrf=re.search(r"csrf_token[\"']?\s*:\s*[\"']([^\"']+)",page)
 proof('attachment-upload-csrf-available',bool(csrf))
 r=s.post(ORIGIN+'/web/binary/upload_attachment',data={'model':'res.partner','id':str(partner),'csrf_token':csrf[1]},files={'ufile':('envoy-proof.bin',content,'application/octet-stream')},timeout=30)
 uploaded=r.json();attachment=uploaded[0]['id']
 r=s.get(ORIGIN+'/web/content/'+str(attachment)+'?download=true',timeout=30);proof('attachment-round-trip',r.status_code==200 and hashlib.sha256(r.content).hexdigest()==sha,bytes=len(content))

 save(STATE,{'cookies':s.cookies.get_dict(),'uid':uid,'attachment':attachment,'sha256':sha,'partner':partner})
 start=time.monotonic();r=s.get(ORIGIN+'/report/pdf/hmlab_build_probe.proxy_test_report/'+str(partner),timeout=120);proof('real-pdf-report',r.status_code==200 and r.content.startswith(b'%PDF-') and len(r.content)>1000,status=r.status_code,bytes=len(r.content),seconds=round(time.monotonic()-start,2));(OUT/'proof.pdf').write_bytes(r.content)
 websocket(s,'websocket-worker-upgrade')
 start=time.monotonic();r=s.get(ORIGIN+'/hmlab/proxy-slow',timeout=150);proof('long-response-beyond-old-120s-limit',r.status_code==200 and r.json().get('slept')==125,status=r.status_code,seconds=round(time.monotonic()-start,2))
if __name__=='__main__':main()
