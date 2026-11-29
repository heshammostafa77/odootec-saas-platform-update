# -*- coding: utf-8 -*-
# Worker counter checks against a running prefork Odoo (Python 2.7 or 3): port 9469 answers only GET /metrics,
# with the HTTP and cron workers, the master and numbers only.
import re, sys, time
try:
    import urllib.request as request
    from urllib.error import HTTPError
except ImportError:  # Python 2.7 (Odoo 10)
    import urllib2 as request
    from urllib2 import HTTPError

URL = 'http://127.0.0.1:9469'
body = None
for _ in range(30):
    try:
        body = request.urlopen(URL + '/metrics', timeout=5).read().decode('ascii')
        if re.search(r'hmlab_odoo_processes\{kind="cron"\} [1-9]', body):
            break
    except Exception:
        pass
    time.sleep(2)
assert body, 'METRICS no answer on 9469'
count = lambda kind: int(re.search(r'hmlab_odoo_processes\{kind="%s"\} (\d+)' % kind, body).group(1))
assert count('http') == 2 and count('cron') == 1 and count('master') == 1, body
assert re.search(r'hmlab_odoo_process_cpu_seconds_total\{kind="http",pid="\d+"\} [0-9.]+', body), body
for line in body.splitlines():
    assert re.match(r'^(# (HELP|TYPE) hmlab_odoo_\w+ .+|hmlab_odoo_\w+\{kind="[a-z]+"(,pid="\d+")?\} [0-9.]+)$', line), line
for method, path in (('GET', '/'), ('GET', '/web/login'), ('POST', '/metrics')):
    req = request.Request(URL + path, data=b'x' if method == 'POST' else None)
    try:
        request.urlopen(req, timeout=5)
        raise AssertionError('METRICS answered %s %s' % (method, path))
    except HTTPError as error:
        assert error.code in (404, 501), (path, error.code)
print('METRICS ok: http %d, cron %d, master %d, gevent %d' % (count('http'), count('cron'), count('master'), count('gevent')))
