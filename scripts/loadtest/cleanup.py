"""Remove the records a load-test run created (quotations, then contacts), found by their run tag.

Lists what it would remove unless --delete is given. Credentials from the same environment
variables as the load test (ODOO_URL, ODOO_DB, ODOO_LOGIN, ODOO_PASSWORD).
Usage: python cleanup.py LOADTEST-20261118-160000 [--delete]   (or LOADTEST- for every run)
"""
import argparse,http.cookiejar,json,os,sys,urllib.request

p=argparse.ArgumentParser();p.add_argument('tag');p.add_argument('--delete',action='store_true');a=p.parse_args()
if not a.tag.startswith('LOADTEST-'):sys.exit('The tag must start with LOADTEST-')
url=os.environ['ODOO_URL'].rstrip('/')
opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def call(path,params):
    req=urllib.request.Request(url+path,json.dumps({'jsonrpc':'2.0','method':'call','params':params}).encode(),{'Content-Type':'application/json'})
    body=json.load(opener.open(req,timeout=120))
    if 'error' in body:raise SystemExit(body['error'].get('data',{}).get('message') or body['error'])
    return body['result']


def kw(model,method,args,**kwargs):
    return call(f'/web/dataset/call_kw/{model}/{method}',{'model':model,'method':method,'args':args,'kwargs':kwargs})


if not call('/web/session/authenticate',{'db':os.environ.get('ODOO_DB','odoo'),'login':os.environ['ODOO_LOGIN'],
                                          'password':os.environ['ODOO_PASSWORD']}).get('uid'):sys.exit('Login refused')
installed={m['name'] for m in kw('ir.module.module','search_read',[[['state','=','installed'],['name','in',['sale','helpdesk','project']]]],fields=['name'])}
orders=kw('sale.order','search',[[['client_order_ref','=like',a.tag+'%']]]) if 'sale' in installed else []
partners=kw('res.partner','search',[[['name','=like',a.tag+'%']]],context={'active_test':False})
tickets=kw('helpdesk.ticket','search',[[['name','=like',a.tag+'%']]]) if 'helpdesk' in installed else []
tasks=kw('project.task','search',[[['name','=like',a.tag+'%']]],context={'active_test':False}) if 'project' in installed else []
print(f'{len(orders)} quotation(s), {len(tickets)} ticket(s), {len(tasks)} task(s) and {len(partners)} contact(s) tagged {a.tag}')
if not a.delete:print('Nothing removed. Add --delete to remove them.');sys.exit()
for i in range(0,len(orders),200):
    chunk=orders[i:i+200];kw('sale.order','action_cancel',[chunk]);kw('sale.order','unlink',[chunk])
for model,found in [('helpdesk.ticket',tickets),('project.task',tasks)]:
    for i in range(0,len(found),200):kw(model,'unlink',[found[i:i+200]])
for i in range(0,len(partners),200):kw('res.partner','unlink',[partners[i:i+200]])
print('Removed.')
