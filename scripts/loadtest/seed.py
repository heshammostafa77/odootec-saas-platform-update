"""Prepare a disposable test instance: install the apps under test and fill it with realistic data.

Run only against a test instance made for load testing; it installs apps (not reversible cleanly)
and adds thousands of records. Credentials from the same environment variables as the load test,
for a user with Administration rights.

Usage: python seed.py --install                 # install the apps (once)
       python seed.py --seed [--scale 1.0]      # add data; scale 1.0 = sizes below
"""
import argparse,http.cookiejar,json,os,random,sys,time,urllib.request

APPS=['sale_management','account','stock','helpdesk','project']
SIZES={'customers':2000,'products':500,'orders':800,'invoices':1000,'tickets':1500,'projects':20,'tasks':2000}
TAG='LOADSEED'

p=argparse.ArgumentParser();p.add_argument('--install',action='store_true');p.add_argument('--seed',action='store_true')
p.add_argument('--scale',type=float,default=1.0);a=p.parse_args()
if not (a.install or a.seed):sys.exit('Choose --install and/or --seed')
url=os.environ['ODOO_URL'].rstrip('/')
opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def call(path,params,timeout=600):
    req=urllib.request.Request(url+path,json.dumps({'jsonrpc':'2.0','method':'call','params':params}).encode(),{'Content-Type':'application/json'})
    body=json.load(opener.open(req,timeout=timeout))
    if 'error' in body:raise RuntimeError(body['error'].get('data',{}).get('message') or body['error'])
    return body['result']


def kw(model,method,args,**kwargs):
    return call(f'/web/dataset/call_kw/{model}/{method}',{'model':model,'method':method,'args':args,'kwargs':kwargs})


def login():
    if not call('/web/session/authenticate',{'db':os.environ.get('ODOO_DB','odoo'),'login':os.environ['ODOO_LOGIN'],
                                              'password':os.environ['ODOO_PASSWORD']}).get('uid'):sys.exit('Login refused')


def create(model,values,batch=100):
    ids=[]
    for i in range(0,len(values),batch):ids+=kw(model,'create',[values[i:i+batch]])
    print(f'  {model}: {len(ids)}',flush=True);return ids


login()
if a.install:
    mods=kw('ir.module.module','search_read',[[['name','in',APPS]]],fields=['name','state'])
    todo=[m['id'] for m in mods if m['state']!='installed']
    print('Installing',[m['name'] for m in mods if m['state']!='installed'] or 'nothing; already installed',flush=True)
    if todo:kw('ir.module.module','button_immediate_install',[todo]);login()
    missing=set(APPS)-{m['name'] for m in kw('ir.module.module','search_read',[[['name','in',APPS],['state','=','installed']]],fields=['name'])}
    if missing:sys.exit(f'Not installed: {sorted(missing)}')
    print('Apps installed:',APPS)

if a.seed:
    n={k:max(1,int(v*a.scale)) for k,v in SIZES.items()};start=time.time();rnd=random.Random(7)
    print('Seeding',n,flush=True)
    cities=['Cairo','Alexandria','Giza','Dubai','Riyadh','Jeddah','Doha','Kuwait','Amman','Muscat']
    customers=create('res.partner',[{'name':f'{TAG} Customer {i:05d}','email':f'customer{i}@example.invalid','phone':f'+20100{i:07d}',
                                     'city':rnd.choice(cities),'street':f'{rnd.randint(1,300)} Test Street','is_company':i%4==0} for i in range(n['customers'])])
    products=create('product.template',[{'name':f'{TAG} Product {i:04d}','default_code':f'LT{i:04d}','list_price':round(rnd.uniform(5,900),2),
                                         'standard_price':round(rnd.uniform(2,500),2),'type':'consu','is_storable':i%3!=0,'sale_ok':True}
                                        for i in range(n['products'])])
    variants=kw('product.product','search',[[['product_tmpl_id','in',products]]])
    storable=kw('product.product','search',[[['product_tmpl_id','in',products],['is_storable','=',True]]])
    location=kw('stock.warehouse','search_read',[[]],fields=['lot_stock_id'],limit=1)[0]['lot_stock_id'][0]
    create('stock.quant',[{'product_id':pid,'location_id':location,'inventory_quantity':rnd.randint(20,500)} for pid in storable])
    quants=kw('stock.quant','search',[[['product_id','in',storable],['inventory_quantity_set','=',True]]])
    if quants:kw('stock.quant','action_apply_inventory',[quants])
    lines=lambda:[[0,0,{'product_id':rnd.choice(variants),'product_uom_qty':rnd.randint(1,10)}] for _ in range(rnd.randint(1,6))]
    orders=create('sale.order',[{'partner_id':rnd.choice(customers),'client_order_ref':TAG,'order_line':lines()} for _ in range(n['orders'])],batch=50)
    confirm=orders[:int(len(orders)*0.7)]
    for i in range(0,len(confirm),50):kw('sale.order','action_confirm',[confirm[i:i+50]])
    print(f'  confirmed {len(confirm)} orders (deliveries created)',flush=True)
    inv_lines=lambda:[[0,0,{'product_id':rnd.choice(variants),'quantity':rnd.randint(1,10),'price_unit':round(rnd.uniform(5,900),2)}] for _ in range(rnd.randint(1,5))]
    invoices=create('account.move',[{'move_type':'out_invoice','partner_id':rnd.choice(customers),'ref':TAG,'invoice_line_ids':inv_lines()}
                                     for _ in range(n['invoices'])],batch=50)
    post=invoices[:int(len(invoices)*0.8)]
    for i in range(0,len(post),50):kw('account.move','action_post',[post[i:i+50]])
    print(f'  posted {len(post)} invoices',flush=True)
    teams=kw('helpdesk.team','search',[[]])
    stages=kw('helpdesk.stage','search',[[]])
    create('helpdesk.ticket',[{'name':f'{TAG} Ticket {i:05d}: '+rnd.choice(['Cannot log in','Invoice question','Delivery late','Wrong item','Refund request']),
                               'partner_id':rnd.choice(customers),'team_id':rnd.choice(teams),'stage_id':rnd.choice(stages),
                               'description':'Generated for load testing.'} for i in range(n['tickets'])])
    projects=create('project.project',[{'name':f'{TAG} Project {i:02d}'} for i in range(n['projects'])])
    create('project.task',[{'name':f'{TAG} Task {i:05d}','project_id':rnd.choice(projects),'description':'Generated for load testing.',
                            'priority':rnd.choice(['0','1'])} for i in range(n['tasks'])])
    print(f'Seeded in {time.time()-start:.0f}s')
