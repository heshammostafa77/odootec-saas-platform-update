# -*- coding: utf-8 -*-
# Connect as checks against a running Odoo (Python 2.7 or 3), with tickets signed like the portal.
import base64, hashlib, hmac, json, os, subprocess, sys, time
try:
    import urllib.request as request, urllib.parse as parse, http.cookiejar as cookies
    from urllib.error import HTTPError
except ImportError:  # Python 2.7 (Odoo 10)
    import urllib2 as request, urllib as parse, cookielib as cookies
    from urllib2 import HTTPError

BASE, KEY = 'http://127.0.0.1:8069', b'test-connect-key'
ids = json.load(open(sys.argv[1]))

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs): return None

def b64(raw): return base64.urlsafe_b64encode(raw).rstrip(b'=').decode('ascii')

def ticket(user=None, purpose=None, nonce=None):
    claims = {'purpose': purpose or ('odoo-connect-v3' if user else 'odoo-connect-v2'), 'aud': 'test.example', 'db': 'odoo',
              'sub': 'owner', 'exp': int(time.time()) + 30, 'nonce': nonce or b64(os.urandom(32))}
    if user is not None: claims['user'] = user
    encoded = b64(json.dumps(claims).encode('utf-8'))
    return encoded + '.' + b64(hmac.new(KEY, encoded.encode('ascii'), hashlib.sha256).digest())

def call(opener, path, data=None, headers=None):
    req = request.Request(BASE + path, data, headers or {})
    try:
        r = opener.open(req, timeout=60); return r.getcode(), r.read()
    except HTTPError as e:
        return e.code, e.read()

def connect(value):
    jar = cookies.CookieJar()
    code, body = call(request.build_opener(request.HTTPCookieProcessor(jar), NoRedirect()), '/hmlab/connect',
                      parse.urlencode({'ticket': value}).encode('ascii'), {'Origin': 'https://portal.example'})
    return code, body, request.build_opener(request.HTTPCookieProcessor(jar))

def uid(opener):
    code, body = call(opener, '/web/session/get_session_info', json.dumps({'jsonrpc': '2.0', 'method': 'call', 'params': {}}).encode('ascii'),
                      {'Content-Type': 'application/json'})
    try: return json.loads(body.decode('utf-8')).get('result', {}).get('uid')
    except ValueError: return None

def check(name, ok):
    print('%s %s' % ('PASS' if ok else 'FAIL', name))
    if not ok: sys.exit(1)

code, body = call(request.build_opener(), '/hmlab/connect/version')
check('version route answers connect 3', code == 200 and json.loads(body.decode('utf-8')).get('connect') == 3)
code, _, op = connect(ticket()); check('v2 ticket opens the administrator', code == 303 and uid(op) == ids['admin'])
sara = ticket(ids['sara'])
code, _, op = connect(sara); check('Connect as an internal user', code == 303 and uid(op) == ids['sara'])
code, _, _ = connect(sara); check('a Connect as ticket works once', code == 403)
code, _, op = connect(ticket(ids['pat'])); check('Connect as a portal user', code == 303 and uid(op) == ids['pat'])
code, _, op = connect(ticket(ids['admin'])); check('Connect as the administrator by id', code == 303 and uid(op) == ids['admin'])
for name in [n for n in ('public', 'gone', 'template') if n in ids]:
    code, _, op = connect(ticket(ids[name])); check('refused: %s user' % name, code == 403 and not uid(op))
code, _, op = connect(ticket(999999)); check('refused: unknown user', code == 403 and not uid(op))
code, _, op = connect(ticket(ids['sara'], purpose='odoo-connect-v2')); check('refused: v2 ticket naming a user', code == 403 and not uid(op))
if 'tina' in ids:
    code, body, op = connect(ticket(ids['tina'])); check('two-factor user is not opened', code == 403 and not uid(op))
# Sessions older than the 7-day lifetime are refused on read, not only by vacuum (security audit run 9).
code, _, op = connect(ticket(ids['sara'])); check('a fresh session is kept', code == 303 and uid(op) == ids['sara'])
subprocess.check_call(['psql', '-h', '127.0.0.1', '-U', 'odoo', '-d', 'odoo', '-qAtc',
                       "UPDATE hmlab_http_session SET updated_at = now() - interval '8 days'"])
check('a session idle for 8 days is signed out', not uid(op))
