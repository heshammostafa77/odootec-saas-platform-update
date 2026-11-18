"""Odoo capacity test: how many concurrent users one Odoo environment serves at an acceptable speed.

Each simulated user logs in once, then works like a person in the web client: opens lists, opens
records, searches, and now and then creates a contact or a draft quotation, with 5-15 s of
"thinking" between actions. One simulated user is therefore one *concurrent* user.

Load rises in steps (see STEPS) and the run stops itself when the 95th-percentile response time
or the error rate passes the limits below, so it never keeps hammering a struggling server.

Every record it creates is named with RUN_TAG (LOADTEST-<time>) so cleanup.py can remove them.
Credentials come from the environment (ODOO_URL, ODOO_DB, ODOO_LOGIN, ODOO_PASSWORD), never Git.
See README.md.
"""
import itertools,os,random,time
from locust import HttpUser,LoadTestShape,between,events,task

DB=os.environ.get('ODOO_DB','odoo')
LOGIN=os.environ.get('ODOO_LOGIN','')
PASSWORD=os.environ.get('ODOO_PASSWORD','')
RUN_TAG=os.environ.get('LOADTEST_TAG') or time.strftime('LOADTEST-%Y%m%d-%H%M%S')
# Users at each step; each step lasts STEP_SECONDS. Override with LOADTEST_STEPS="5,10,20".
STEPS=[int(x) for x in os.environ.get('LOADTEST_STEPS','5,10,15,20,30,40,50').split(',')]
STEP_SECONDS=int(os.environ.get('LOADTEST_STEP_SECONDS','180'))
# Stop the whole run when a step's p95 or error rate passes these limits.
MAX_P95_MS=int(os.environ.get('LOADTEST_MAX_P95_MS','4000'))
MAX_ERROR_RATIO=float(os.environ.get('LOADTEST_MAX_ERROR_RATIO','0.05'))
STEP_LOG=os.environ.get('LOADTEST_STEP_LOG','results/steps.csv')
# New users join at this many per second (people log in spread out, not all in the same second).
SPAWN_RATE=float(os.environ.get('LOADTEST_SPAWN_RATE','0.5'))
WRITE_SHARE=float(os.environ.get('LOADTEST_WRITE_SHARE','1'))  # 0 = read-only run

ids=itertools.count(1)


@events.init.add_listener
def check_settings(environment,**_):
    if not (LOGIN and PASSWORD):raise SystemExit('Set ODOO_LOGIN and ODOO_PASSWORD (see README.md)')
    print(f'Run tag {RUN_TAG}; steps {STEPS} x {STEP_SECONDS}s; stop at p95>{MAX_P95_MS}ms or errors>{MAX_ERROR_RATIO:.0%}')


class OdooUser(HttpUser):
    wait_time=between(5,15)

    def rpc(self,model,method,args=None,kwargs=None,name=None):
        payload={'jsonrpc':'2.0','method':'call','id':next(ids),
                 'params':{'model':model,'method':method,'args':args or [],'kwargs':{'context':self.odoo_ctx,**(kwargs or {})}}}
        label=name or f'{model}.{method}'
        with self.client.post(f'/web/dataset/call_kw/{model}/{method}',json=payload,name=label,catch_response=True) as r:
            try:body=r.json()
            except ValueError:r.failure(f'HTTP {r.status_code}, not JSON');return None
            if 'error' in body:
                r.failure(body['error'].get('data',{}).get('message') or body['error'].get('message'));return None
            r.success();return body.get('result')

    def on_start(self):
        with self.client.post('/web/session/authenticate',name='login',catch_response=True,
                              json={'jsonrpc':'2.0','method':'call','params':{'db':DB,'login':LOGIN,'password':PASSWORD}}) as r:
            try:result=r.json().get('result') or {}
            except ValueError:result={}
            if not result.get('uid'):r.failure('login refused');self.stop(force=True);return
            r.success()
        self.odoo_ctx={'lang':result.get('user_context',{}).get('lang','en_US'),'tz':'UTC'}
        installed=self.rpc('ir.module.module','search_read',[[['state','=','installed'],['name','in',['sale','account','stock','helpdesk','project']]]],
                           {'fields':['name']},name='setup: modules') or []
        self.apps={m['name'] for m in installed}
        self.client.get('/odoo',name='open web client')

    # --- reading: most of what people do -------------------------------------------------------
    def open_list(self,model,fields,domain=None,name=None):
        return self.rpc(model,'web_search_read',kwargs={'domain':domain or [],'specification':{f:{} for f in fields},
                        'limit':80,'order':'id desc'},name=name or f'list {model}')

    def open_record(self,model,fields,name=None):
        found=self.open_list(model,['id'],name=f'list {model}')
        records=(found or {}).get('records') or []
        if records:self.rpc(model,'web_read',[[random.choice(records)['id']]],{'specification':{f:{} for f in fields}},name=name or f'open {model}')

    @task(6)
    def contacts(self):
        if random.random()<0.5:self.open_list('res.partner',['display_name','email','phone','city','country_id'])
        else:self.open_record('res.partner',['name','email','phone','street','city','country_id','category_id','child_ids'])

    @task(3)
    def search_contacts(self):
        self.rpc('res.partner','name_search',[],{'name':random.choice('aeimnorst'),'limit':8},name='search res.partner')

    @task(2)
    def products(self):
        self.open_list('product.template',['display_name','list_price','default_code','categ_id'])

    @task(5)
    def sales(self):
        if 'sale' not in self.apps:return
        if random.random()<0.5:self.open_list('sale.order',['name','partner_id','date_order','amount_total','state'])
        else:self.open_record('sale.order',['name','partner_id','order_line','amount_untaxed','amount_tax','amount_total','state'])

    @task(4)
    def invoices(self):
        if 'account' not in self.apps:return
        domain=[['move_type','in',['out_invoice','out_refund']]]
        if random.random()<0.6:self.open_list('account.move',['name','partner_id','invoice_date','amount_total','state'],domain,name='list invoices')
        else:self.rpc('account.move','search_count',[domain],name='count invoices')

    @task(2)
    def stock(self):
        if 'stock' in self.apps:self.open_list('stock.picking',['name','partner_id','scheduled_date','state'])

    @task(4)
    def helpdesk(self):
        if 'helpdesk' not in self.apps:return
        if random.random()<0.5:self.open_list('helpdesk.ticket',['name','partner_id','team_id','stage_id','user_id','priority'],[['stage_id.fold','=',False]])
        else:self.open_record('helpdesk.ticket',['name','partner_id','team_id','stage_id','user_id','description','priority'])

    @task(4)
    def project_tasks(self):
        if 'project' not in self.apps:return
        if random.random()<0.5:self.open_list('project.task',['name','project_id','stage_id','user_ids','priority','date_deadline'])
        else:self.open_record('project.task',['name','project_id','stage_id','user_ids','description','priority'])

    @task(int(os.environ.get('LOADTEST_PDF_WEIGHT','1')))
    def print_invoice(self):
        """The heaviest common action: render a posted invoice as PDF."""
        if 'account' not in self.apps or getattr(self,'no_pdf',False):return
        found=self.rpc('account.move','search',[[['move_type','=','out_invoice'],['state','=','posted']]],{'limit':50},name='find posted invoice')
        if not found:return
        with self.client.get(f'/report/pdf/account.report_invoice/{random.choice(found)}',name='print invoice PDF',catch_response=True) as r:
            if r.ok and r.content[:4]==b'%PDF':r.success()
            else:r.failure(f'HTTP {r.status_code}, not a PDF')

    # --- writing: a smaller share, tagged for cleanup ------------------------------------------
    @task(2)
    def create_contact(self):
        if random.random()>=WRITE_SHARE:return
        self.rpc('res.partner','create',[[{'name':f'{RUN_TAG} contact {next(ids)}','email':f'loadtest{next(ids)}@example.invalid',
                                          'comment':RUN_TAG}]],name='create contact')

    @task(1)
    def create_ticket(self):
        if 'helpdesk' not in self.apps or random.random()>=WRITE_SHARE:return
        self.rpc('helpdesk.ticket','create',[[{'name':f'{RUN_TAG} ticket {next(ids)}','description':RUN_TAG}]],name='create ticket')

    @task(1)
    def create_task(self):
        if 'project' not in self.apps or random.random()>=WRITE_SHARE:return
        project=self.rpc('project.project','search',[[]],{'limit':20},name='pick project') or []
        if project:self.rpc('project.task','create',[[{'name':f'{RUN_TAG} task {next(ids)}','project_id':random.choice(project)}]],name='create task')

    @task(1)
    def create_quotation(self):
        if 'sale' not in self.apps or random.random()>=WRITE_SHARE:return
        product=self.rpc('product.product','search_read',[[['sale_ok','=',True]]],{'fields':['id'],'limit':20},name='pick product') or []
        if not product:return
        partner=self.rpc('res.partner','create',[[{'name':f'{RUN_TAG} customer {next(ids)}','comment':RUN_TAG}]],name='create contact')
        if not partner:return
        self.rpc('sale.order','create',[[{'partner_id':partner[0],'client_order_ref':RUN_TAG,
                 'order_line':[[0,0,{'product_id':random.choice(product)['id'],'product_uom_qty':random.randint(1,5)}]]}]],
                 name='create quotation')


class Steps(LoadTestShape):
    """Hold each user count for STEP_SECONDS; stop after the last step or when a step goes over the limits."""
    def __init__(self):
        super().__init__();self.step=-1;self.mark=None

    def tick(self):
        step=int(self.get_run_time()//STEP_SECONDS)
        if step!=self.step:
            if self.step>=0 and self.over_limits():return None
            self.step=step
            self.mark=snapshot(self.runner.stats)
        if step>=len(STEPS):return None
        users=STEPS[step];return (users,SPAWN_RATE)

    def over_limits(self):
        requests,failures,p95=since(self.mark,self.runner.stats)
        users=STEPS[self.step];print(f'Step {users} users: {requests} requests, {failures} failed, p95 {p95} ms')
        new=not os.path.exists(STEP_LOG)
        with open(STEP_LOG,'a') as f:
            if new:f.write('run,users,requests,failures,p95_ms,requests_per_s\n')
            f.write(f'{RUN_TAG},{users},{requests},{failures},{p95},{requests/STEP_SECONDS:.2f}\n')
        if requests and (failures/requests>MAX_ERROR_RATIO or p95>MAX_P95_MS):
            print(f'Stopping: limits passed at {STEPS[self.step]} users');return True
        return False


# Once-a-session actions (login hashes the password on purpose; the first page load) are reported by
# Locust but left out of the step limits: they say nothing about working speed and spike as users join.
ONCE=('login','setup: modules','open web client')


def working(stats):
    return [e for (name,_),e in stats.entries.items() if name not in ONCE]


def snapshot(stats):
    times={}
    for e in working(stats):
        for k,v in e.response_times.items():times[k]=times.get(k,0)+v
    return {'requests':sum(e.num_requests for e in working(stats)),'failures':sum(e.num_failures for e in working(stats)),'times':times}


def since(mark,stats):
    """Working requests, failures and p95 (ms) for the current step only, from Locust's cumulative counters."""
    now=snapshot(stats)
    times={k:v-mark['times'].get(k,0) for k,v in now['times'].items() if v-mark['times'].get(k,0)>0}
    count=sum(times.values())
    if not count:return 0,0,0
    seen=0
    for rounded in sorted(times):
        seen+=times[rounded]
        if seen>=0.95*count:break
    return now['requests']-mark['requests'],now['failures']-mark['failures'],rounded
