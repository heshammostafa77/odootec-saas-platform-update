import base64
import hashlib
import hmac
import importlib.util
import json
import pathlib
import sys
import types
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1] / 'chart/modules'
KEY = 'synthetic-assertion-key'
HOST = 'stage.example.invalid'
NOW = 1000


def sign(claims, key=KEY):
    raw = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b'=')
    return raw.decode() + '.' + base64.urlsafe_b64encode(hmac.new(key.encode(), raw, hashlib.sha256).digest()).rstrip(b'=').decode()


def claims(**changes):
    return {**dict(purpose='odoo-connect-v2', aud=HOST, db='odoo', sub='developer-user', exp=NOW+30, nonce='a'*43), **changes}


def load(folder, filename):
    name = 'test_'+folder
    pkg = types.ModuleType(name); pkg.__path__ = [str(ROOT / folder)]
    sys.modules[name] = pkg
    spec = importlib.util.spec_from_file_location(name+'.'+filename, ROOT / folder / (filename+'.py'))
    module = importlib.util.module_from_spec(spec);sys.modules[spec.name] = module;spec.loader.exec_module(module)
    return module


class ConnectTests(unittest.TestCase):
    def test_signed_assertions_reject_tampering_bad_types_wrong_scope_and_expiry(self):
        for folder in ['hmlab_shared_state', 'hmlab_shared_state_legacy']:
            validate = load(folder, 'ticket').validate_ticket
            c = claims();self.assertEqual(validate(sign(c), KEY, HOST, 'odoo', NOW)['sub'], 'developer-user')
            invalid = [None, '', 'a.b.c', 'x'*2049, sign(c, 'different'), sign([]), sign('x')]
            for field, value in [('purpose','password'),('db','other'),('aud','production.example.invalid'),('sub',''),('sub','<x>'),('sub',17),('nonce','short'),('nonce',[]),('exp',True),('exp',NOW-1),('exp',NOW+36)]:
                bad = dict(c);bad[field]=value;invalid.append(sign(bad))
            for ticket in invalid:
                with self.subTest(folder=folder,ticket_type=type(ticket).__name__),self.assertRaises(ValueError):
                    validate(ticket,KEY,HOST,'odoo',NOW)
            for key,host,db in [('',HOST,'odoo'),(KEY,'','odoo'),(KEY,HOST,'')]:
                with self.assertRaises(ValueError):validate(sign(c),key,host,db,NOW)

    def test_password_login_delegates_and_ticket_uses_normal_mfa_with_atomic_replay_guard(self):
        for folder in ['hmlab_shared_state','hmlab_shared_state_legacy']:
            class Denied(Exception): pass
            class Parent:
                def _check_credentials(self, credential, env):
                    if credential.get('password')!='customer-password':raise Denied()
                    return {'uid':self.id,'auth_method':'password','mfa':'default'}
            class Cursor:
                dbname='odoo'
                used=set()
                inserted=False
                def execute(self,sql,args):
                    if sql.startswith('INSERT'):
                        self.inserted=args[0] not in self.used;self.used.add(args[0])
                def fetchone(self):return ('nonce',) if self.inserted else None
            request=types.SimpleNamespace(httprequest=types.SimpleNamespace(path='/hmlab/connect',method='POST',headers={'Origin':'https://portal.example.invalid'}))
            odoo=types.ModuleType('odoo');odoo.models=types.SimpleNamespace(Model=Parent)
            exc=types.ModuleType('odoo.exceptions');exc.AccessDenied=Denied
            http=types.ModuleType('odoo.http');http.request=request
            with patch.dict(sys.modules,{'odoo':odoo,'odoo.exceptions':exc,'odoo.http':http}),patch.dict('os.environ',{'HMLAB_CONNECT_ORIGIN':'https://portal.example.invalid','HMLAB_CONNECT_HOST':HOST,'HMLAB_CONNECT_KEY':KEY,'HMLAB_CONNECT_PASSWORD':'deliberately-wrong-bootstrap-password'}):
                module=load(folder,'connect_users'); user=module.HmlabConnectUsers();user.id=2;user.active=True
                user.env=types.SimpleNamespace(cr=Cursor(),ref=lambda name,raise_if_not_found=True:types.SimpleNamespace(id={'base.user_admin':2,'base.public_user':3,'base.user_root':1}.get(name,99)))
                ticket={'type':'hmlab_connect_ticket','ticket':sign(claims())}
                with patch.object(module.time,'time',return_value=NOW):
                    result=user._check_credentials(ticket,{'interactive':True})
                    self.assertEqual(result,{'uid':2,'auth_method':'hmlab_connect','mfa':'default'})
                    with self.assertRaises(Denied):user._check_credentials(ticket,{'interactive':True})
                    request.httprequest.path='/web/session/authenticate'
                    with self.assertRaises(Denied):user._check_credentials(ticket,{'interactive':True})
                    request.httprequest.path='/hmlab/connect'
                    with self.assertRaises(Denied):user._check_credentials(ticket,{'interactive':False})
                    request.httprequest.headers={'Origin':'https://evil.invalid'}
                    with self.assertRaises(Denied):user._check_credentials(ticket,{'interactive':True})
                    request.httprequest.headers={'Origin':'https://portal.example.invalid'}
                    user.active=False
                    with self.assertRaises(Denied):user._check_credentials(ticket,{'interactive':True})
                    user.active=True;user.id=5
                    with self.assertRaises(Denied):user._check_credentials(ticket,{'interactive':True})
                    result=user._check_credentials({'type':'password','password':'customer-password'},{'interactive':True})
                    self.assertEqual(result['uid'],5)
                    with self.assertRaises(Denied):user._check_credentials({'type':'password','password':'wrong'},{'interactive':True})


    def test_session_stores_refuse_expired_sessions_on_read(self):
        # Every copy baked into the Odoo images checks the lifetime on read, not only in vacuum (audit run 9).
        for path in [ROOT / 'hmlab_shared_state/session_store.py', ROOT / 'hmlab_shared_state_legacy/session_store.py',
                     ROOT.parents[3] / 'images/odoo-enterprise/odoo10/hmlab_shared_state/session_store.py']:
            source = path.read_text()
            read = source[source.index('def get('):source.index('def save(')]
            with self.subTest(path=path.name if 'odoo10' not in str(path) else 'odoo10'):
                self.assertIn('updated_at > now() - make_interval(secs => %s)', read)
                self.assertIn('SESSION_LIFETIME', read)

    def test_connect_as_tickets_name_one_user_and_older_purposes_never_carry_one(self):
        for folder in ['hmlab_shared_state', 'hmlab_shared_state_legacy']:
            module = load(folder, 'ticket')
            ok = module.validate_ticket(sign(claims(purpose='odoo-connect-v3', user=7)), KEY, HOST, 'odoo', NOW)
            self.assertEqual(module.ticket_user(ok), 7)
            self.assertIsNone(module.ticket_user(module.validate_ticket(sign(claims()), KEY, HOST, 'odoo', NOW)))
            for bad in [claims(purpose='odoo-connect-v3'), claims(purpose='odoo-connect-v3', user=True),
                        claims(purpose='odoo-connect-v3', user=0), claims(purpose='odoo-connect-v3', user='7'),
                        claims(purpose='odoo-connect-v3', user=2**31), claims(user=7), claims(purpose='odoo-connect-v4', user=7)]:
                with self.subTest(folder=folder, claims=bad), self.assertRaises(ValueError):
                    module.validate_ticket(sign(bad), KEY, HOST, 'odoo', NOW)

    def test_connect_as_signs_in_only_as_the_named_non_service_user(self):
        for folder in ['hmlab_shared_state', 'hmlab_shared_state_legacy']:
            class Denied(Exception): pass
            class Parent:
                def _check_credentials(self, credential, env): raise Denied()
            class Cursor:
                dbname = 'odoo'; used = set(); inserted = False
                def execute(self, sql, args):
                    if sql.startswith('INSERT'): self.inserted = args[0] not in self.used; self.used.add(args[0])
                def fetchone(self): return ('nonce',) if self.inserted else None
            request = types.SimpleNamespace(httprequest=types.SimpleNamespace(path='/hmlab/connect', method='POST', headers={'Origin': 'https://portal.example.invalid'}))
            odoo = types.ModuleType('odoo'); odoo.models = types.SimpleNamespace(Model=Parent)
            exc = types.ModuleType('odoo.exceptions'); exc.AccessDenied = Denied
            http = types.ModuleType('odoo.http'); http.request = request
            refs = {'base.user_admin': 2, 'base.public_user': 3, 'base.user_root': 1, 'base.template_portal_user': 4}
            with patch.dict(sys.modules, {'odoo': odoo, 'odoo.exceptions': exc, 'odoo.http': http}), patch.dict('os.environ', {'HMLAB_CONNECT_ORIGIN': 'https://portal.example.invalid', 'HMLAB_CONNECT_HOST': HOST, 'HMLAB_CONNECT_KEY': KEY}):
                module = load(folder, 'connect_users')
                def user(uid):
                    u = module.HmlabConnectUsers(); u.id = uid; u.active = True
                    u.env = types.SimpleNamespace(cr=Cursor(), ref=lambda name, raise_if_not_found=True: types.SimpleNamespace(id=refs[name]) if name in refs else None)
                    return u
                def ticket(uid, nonce):
                    return {'type': 'hmlab_connect_ticket', 'ticket': sign(claims(purpose='odoo-connect-v3', user=uid, nonce=nonce))}
                with patch.object(module.time, 'time', return_value=NOW):
                    self.assertEqual(user(7)._check_credentials(ticket(7, 'b'*43), {'interactive': True})['uid'], 7)
                    for uid, named, nonce in [(5, 7, 'c'*43), (2, 7, 'd'*43), (3, 3, 'e'*43), (4, 4, 'f'*43), (1, 1, 'g'*43)]:
                        with self.subTest(folder=folder, uid=uid, named=named), self.assertRaises(Denied):
                            user(uid)._check_credentials(ticket(named, nonce), {'interactive': True})
                    # A Connect as ticket for the administrator's own id is allowed like any user.
                    self.assertEqual(user(2)._check_credentials(ticket(2, 'h'*43), {'interactive': True})['uid'], 2)

    def test_odoo10_port_has_the_same_connect_as_rules(self):
        # No Python 2.7 here: the port is exercised in the Odoo 10 image test; this guards its source.
        root = pathlib.Path(__file__).resolve().parents[3] / 'images/odoo-enterprise/odoo10/hmlab_shared_state'
        ticket, users, connect = [(root / name).read_text() for name in ('ticket.py', 'connect_users.py', 'connect.py')]
        self.assertIn('PURPOSES = ("odoo-connect-v2", "odoo-connect-v3")', ticket)
        self.assertIn('if claims["purpose"] == "odoo-connect-v3":', ticket)
        self.assertIn('elif "user" in claims:', ticket)
        self.assertIn('if not connect_allowed(self.env, self.env.uid, ticket_user(claims)) or not self.browse(self.env.uid).active:', users)
        self.assertIn('SERVICE_USERS = ("base.public_user", "base.default_user", "auth_signup.default_template_user")', users)
        self.assertIn('if not uid or uid != user.id:', connect)
        self.assertIn('/hmlab/connect/version', connect)

if __name__ == '__main__':unittest.main()
