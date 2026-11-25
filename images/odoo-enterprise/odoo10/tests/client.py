# -*- coding: utf-8 -*-
# Python 2.7 test client for the Odoo 10 platform image (runs inside the image).
import base64, cookielib, hashlib, hmac, json, os, re, sys, time, urllib, urllib2, pickle

BASE = 'http://127.0.0.1:8069'
STATE = '/tmp/client-state.pickle'
CONTENT = 'HMLAB attachment test \xe2\x9c\x93 ' + 'x' * 5000

class NoRedirect(urllib2.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None

def opener(jar, follow=True):
    handlers = [urllib2.HTTPCookieProcessor(jar)] + ([] if follow else [NoRedirect()])
    return urllib2.build_opener(*handlers)

def call(op, path, data=None, headers=None):
    req = urllib2.Request(BASE + path, data, headers or {})
    try:
        r = op.open(req, timeout=60); return r.getcode(), r.info(), r.read()
    except urllib2.HTTPError as e:
        return e.code, e.info(), e.read()

def rpc(op, model, method, args, kwargs=None):
    body = json.dumps({'jsonrpc': '2.0', 'method': 'call', 'id': 1, 'params': {'model': model, 'method': method, 'args': args, 'kwargs': kwargs or {}}})
    code, _, out = call(op, '/web/dataset/call_kw', body, {'Content-Type': 'application/json'})
    data = json.loads(out)
    if 'error' in data: raise AssertionError('RPC error: %s' % data['error'].get('data', {}).get('message'))
    return data['result']

def session_info(op):
    code, _, out = call(op, '/web/session/get_session_info', json.dumps({'jsonrpc': '2.0', 'method': 'call', 'params': {}}), {'Content-Type': 'application/json'})
    return json.loads(out).get('result', {})

def ticket(nonce=None, origin_host='test.example', db='odoo', exp=None):
    b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip('=')
    claims = {'purpose': 'odoo-connect-v2', 'aud': origin_host, 'db': db, 'sub': 'owner',
              'exp': exp or int(time.time()) + 30, 'nonce': nonce or b64(os.urandom(32))}
    encoded = b64(json.dumps(claims))
    return encoded + '.' + b64(hmac.new('test-connect-key', encoded, hashlib.sha256).digest())

def check(name, ok):
    print('%s %s' % ('PASS' if ok else 'FAIL', name))
    if not ok: sys.exit(1)

def password_login(jar):
    op = opener(jar)
    code, _, page = call(op, '/web/login')
    token = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
    code, _, page = call(op, '/web/login', urllib.urlencode({'login': 'admin', 'password': 'admin-test-password', 'csrf_token': token, 'redirect': ''}))
    return op

def connect(jar, value, origin='https://portal.example'):
    return call(opener(jar, follow=False), '/hmlab/connect', urllib.urlencode({'ticket': value}), {'Origin': origin})

if sys.argv[1] == 'phase1':
    # Password login: session stored in PostgreSQL.
    jar = cookielib.CookieJar(); op = password_login(jar)
    check('password login uid=1', session_info(op).get('uid') == 1)
    # Attachment stored in the database, downloaded intact.
    att = rpc(op, 'ir.attachment', 'create', [{'name': 'hmlab-test.txt', 'datas_fname': 'hmlab-test.txt', 'datas': base64.b64encode(CONTENT), 'res_model': 'res.partner', 'res_id': 1}])
    meta = rpc(op, 'ir.attachment', 'read', [[att], ['store_fname', 'file_size', 'checksum']])[0]
    check('attachment in database (no store_fname)', not meta['store_fname'] and meta['file_size'] == len(CONTENT))
    code, _, body = call(op, '/web/content/%d?download=true' % att)
    check('attachment download identical', code == 200 and body == CONTENT)
    # Connect: valid ticket -> 303 /web and an administrator session.
    cjar = cookielib.CookieJar(); t = ticket()
    code, headers, body = connect(cjar, t)
    print('connect -> %s %r %r %r' % (code, headers.get('Location'), headers.get('Cache-Control'), body[:200]))
    check('connect valid ticket 303 -> /web', code == 303 and headers.get('Location', '').endswith('/web') and 'no-store' in headers.get('Cache-Control', ''))
    cop = opener(cjar)
    check('connect session uid=1', session_info(cop).get('uid') == 1)
    check('connect session can call RPC', rpc(cop, 'res.users', 'read', [[1], ['login']])[0]['login'] == 'admin')
    # Refusals.
    code, _, _ = connect(cookielib.CookieJar(), t); check('replayed ticket refused 403', code == 403)
    code, _, _ = connect(cookielib.CookieJar(), ticket(), origin='https://evil.example'); check('wrong origin refused 403', code == 403)
    bad = ticket()[:-2] + 'AA'; code, _, _ = connect(cookielib.CookieJar(), bad); check('bad signature refused 403', code == 403)
    code, _, _ = connect(cookielib.CookieJar(), ticket(exp=int(time.time()) - 5)); check('expired ticket refused 403', code == 403)
    code, _, _ = connect(cookielib.CookieJar(), ticket(db='other')); check('other database refused 403', code == 403)
    # A ticket must not work as a password on the login form or over XML-RPC.
    jar2 = cookielib.CookieJar(); op2 = opener(jar2)
    code, _, page = call(op2, '/web/login'); token = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
    call(op2, '/web/login', urllib.urlencode({'login': 'admin', 'password': 'hmlab-connect-ticket:' + ticket(), 'csrf_token': token, 'redirect': ''}))
    check('ticket as login-form password refused', not session_info(op2).get('uid'))
    import xmlrpclib
    common = xmlrpclib.ServerProxy(BASE + '/xmlrpc/2/common')
    check('ticket as XML-RPC password refused', not common.authenticate('odoo', 'admin', 'hmlab-connect-ticket:' + ticket(), {}))
    # Database manager off (--no-database-list): no master-password call works, not even with Odoo 10's default.
    def db_call(method, args):
        body = json.dumps({'jsonrpc': '2.0', 'method': 'call', 'id': 1, 'params': {'service': 'db', 'method': method, 'args': args}})
        data = json.loads(call(opener(cookielib.CookieJar()), '/jsonrpc', body, {'Content-Type': 'application/json'})[2])
        return data.get('error', {}).get('data', {}).get('name', 'accepted')
    for method, args in (('dump', ['admin', 'odoo', 'zip']), ('drop', ['admin', 'no-such-db-probe']),
                         ('change_admin_password', ['admin', 'probe']), ('duplicate_database', ['admin', 'odoo', 'probe-copy'])):
        check('db.%s with the default master password refused' % method, db_call(method, args) == 'odoo.exceptions.AccessDenied')
    xdb = xmlrpclib.ServerProxy(BASE + '/xmlrpc/db')
    try: xdb.dump('admin', 'odoo', 'zip'); refused = False
    except xmlrpclib.Fault: refused = True
    check('XML-RPC db.dump refused', refused)
    check('database list stays hidden', db_call('list', []) == 'odoo.exceptions.AccessDenied')
    check('database still exists', db_call('db_exist', ['odoo']) == 'accepted')
    # Logged-out request after Connect logout.
    pickle.dump({'password': [(c.name, c.value) for c in jar], 'connect': [(c.name, c.value) for c in cjar], 'att': att}, open(STATE, 'wb'))
else:
    state = pickle.load(open(STATE, 'rb'))
    def restored(cookies):
        jar = cookielib.CookieJar()
        for name, value in cookies:
            jar.set_cookie(cookielib.Cookie(0, name, value, None, False, '127.0.0.1', False, False, '/', True, False, None, False, None, None, {}))
        return opener(jar)
    op = restored(state['password']); cop = restored(state['connect'])
    check('password session survives restart', session_info(op).get('uid') == 1)
    check('connect session survives restart (session_token re-checked)', session_info(cop).get('uid') == 1 and rpc(cop, 'res.partner', 'search_count', [[]]) >= 1)
    code, _, body = call(op, '/web/content/%d?download=true' % state['att'])
    check('attachment survives restart', code == 200 and body == CONTENT)
    call(cop, '/web/session/logout')
    check('logout ends the connect session', not session_info(cop).get('uid'))
