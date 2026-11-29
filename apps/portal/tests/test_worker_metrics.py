"""hmlab_shared_state/worker_metrics.py: CPU by Odoo worker type on a separate metrics port."""
import http.client
import importlib.util
import os
import pathlib
import socket
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1] / 'chart/modules'
SOURCE = ROOT / 'hmlab_shared_state/worker_metrics.py'
SECRET = 'synthetic-db-password'


def load():
    spec = importlib.util.spec_from_file_location('test_worker_metrics_module', SOURCE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


wm = load()


def stat(pid, comm, utime, stime, cutime, cstime, rss):
    # pid (comm) state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime cutime cstime
    # priority nice threads itrealvalue starttime vsize rss
    return f'{pid} ({comm}) S 1 1 1 0 -1 0 0 0 0 0 {utime} {stime} {cutime} {cstime} 20 0 1 0 100 1000 {rss}\n'


def fake_proc(folder, processes):
    for pid, comm, argv, times in processes:
        base = pathlib.Path(folder, str(pid))
        base.mkdir()
        (base / 'comm').write_text(comm + '\n')
        (base / 'cmdline').write_bytes(b'\0'.join(a.encode() for a in argv) + b'\0')
        (base / 'stat').write_text(stat(pid, comm, *times))
    pathlib.Path(folder, 'self').mkdir()  # not a pid


ODOO = ['/usr/bin/python3', '/usr/bin/odoo', '-d', 'odoo', '--db_password=' + SECRET]
PROCESSES = [
    (1, 'odoo', ODOO, (100, 50, 9000, 9000, 1000)),               # master: children (dead workers) not counted
    (14, 'odoo-http', ODOO, (300, 100, 50, 50, 2000)),            # its reports (cutime) are counted
    (15, 'odoo-http', ODOO, (100, 0, 0, 0, 2000)),
    (16, 'odoo-cron', ODOO, (200, 0, 0, 0, 3000)),
    (17, 'python3', ['/usr/bin/python3', '/usr/bin/odoo', 'gevent', '-d', 'odoo'], (10, 0, 0, 0, 500)),
    (20, 'wkhtmltopdf', ['/usr/local/bin/wkhtmltopdf', '--db_password=' + SECRET], (900, 0, 0, 0, 9000)),
    (21, 'sh', ['sh', '-c', 'echo ' + SECRET], (1, 0, 0, 0, 10)),
    (22, 'python3', ['/usr/bin/python3', '-I', str(SOURCE), '3', '1', '0'], (1, 0, 0, 0, 10)),
]


class WorkerMetricsTests(unittest.TestCase):
    def setUp(self):
        self.proc = tempfile.TemporaryDirectory()
        fake_proc(self.proc.name, PROCESSES)
        self.ticks, self.page = os.sysconf('SC_CLK_TCK'), os.sysconf('SC_PAGE_SIZE')

    def tearDown(self):
        self.proc.cleanup()

    def test_processes_are_counted_by_worker_type(self):
        rows = wm.read_processes(self.proc.name, 1, False)
        self.assertEqual([(k, p) for k, p, _, _ in rows], [('http', 14), ('http', 15), ('cron', 16), ('gevent', 17), ('master', 1)])
        cpu = {p: c for _, p, c, _ in rows}
        self.assertAlmostEqual(cpu[1], 150 / self.ticks)   # own time only
        self.assertAlmostEqual(cpu[14], 500 / self.ticks)  # with finished reports
        self.assertEqual({p: m for _, p, _, m in rows}[16], 3000 * self.page)

    def test_threaded_odoo_is_one_server_process(self):
        rows = wm.read_processes(self.proc.name, 1, True)
        self.assertIn(('server', 1), [(k, p) for k, p, _, _ in rows])

    def test_odoo_setproctitle_titles_are_recognised(self):
        self.assertEqual(wm.classify('odoo: WorkerHTT', [], 9, 1, False), 'http')
        self.assertEqual(wm.classify('odoo: WorkerCro', [], 9, 1, False), 'cron')
        self.assertIsNone(wm.classify('odoo', [b'/usr/bin/python3', b'/usr/bin/odoo', b'shell'], 9, 1, False))

    def test_output_holds_only_numbers_never_a_command_line(self):
        body = wm.render(wm.read_processes(self.proc.name, 1, False)).decode()
        self.assertNotIn(SECRET, body)
        self.assertNotIn('/usr/bin', body)
        self.assertNotIn('wkhtmltopdf', body)
        self.assertIn('hmlab_odoo_process_cpu_seconds_total{kind="http",pid="14"}', body)
        self.assertIn('hmlab_odoo_processes{kind="http"} 2', body)
        self.assertIn('hmlab_odoo_processes{kind="server"} 0', body)
        for line in body.splitlines():
            self.assertRegex(line, r'^(# (HELP|TYPE) hmlab_odoo_\w+ .+|hmlab_odoo_\w+\{kind="[a-z]+"(,pid="\d+")?\} [0-9.]+)$')

    def test_listener_answers_only_get_metrics(self):
        listening = socket.create_server(('127.0.0.1', 0))
        server = wm.metrics_server(listening, 1, False, self.proc.name)
        thread = threading.Thread(target=lambda: [server.handle_request() for _ in range(5)], daemon=True)
        thread.start()
        port = listening.getsockname()[1]

        def call(method, path):
            connection = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
            connection.request(method, path)
            response = connection.getresponse()
            result = response.status, dict(response.getheaders()), response.read().decode()
            connection.close()
            return result

        status, headers, body = call('GET', '/metrics')
        self.assertEqual(status, 200)
        self.assertIn('hmlab_odoo_process_cpu_seconds_total', body)
        self.assertEqual(headers['Cache-Control'], 'no-store')
        self.assertNotIn('Python', headers['Server'])
        for method, path in (('GET', '/'), ('GET', '/metrics?x=1'), ('GET', '/web/login')):
            self.assertEqual(call(method, path)[0], 404)
        self.assertEqual(call('POST', '/metrics')[0], 501)
        thread.join(5)
        server.server_close()

    def test_metrics_process_is_a_fresh_interpreter_that_ends_with_odoo(self):
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        with patch.object(wm.subprocess, 'Popen', wraps=wm.subprocess.Popen) as popen:
            pid = wm.serve(False, port)
        self.assertTrue(pid)
        command = popen.call_args.args[0]
        self.assertEqual(command[1:3], ['-I', str(SOURCE)])
        self.assertEqual(popen.call_args.kwargs['env'], {'PATH': '/usr/bin:/bin'})
        child = wm._children.pop()
        try:
            for _ in range(50):
                try:
                    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
                    connection.request('GET', '/metrics')
                    body = connection.getresponse().read().decode()
                    break
                except OSError:
                    time.sleep(0.1)
            self.assertIn('kind="master",pid="%d"' % os.getpid(), body)
            # This (Odoo) process kept no copy of the listening socket.
            self.assertFalse(any(os.readlink('/proc/self/fd/' + fd).startswith('socket:') and
                                 _listening_port(int(fd)) == port for fd in os.listdir('/proc/self/fd') if _is_socket(fd)))
        finally:
            child.kill()
            child.wait(5)

    def test_port_in_use_or_zero_leaves_odoo_running_without_metrics(self):
        with socket.create_server(('0.0.0.0', 0)) as taken:
            self.assertIsNone(wm.serve(False, taken.getsockname()[1]))
        self.assertIsNone(wm.serve(False, 0))

    def test_install_names_workers_and_serves_only_from_the_serving_process(self):
        calls, started = [], []

        class Worker:
            def start(self):
                calls.append('start')

        class WorkerHTTP(Worker):
            pass

        class WorkerCron(Worker):
            def start(self):
                calls.append('nice')
                super().start()

        class PreforkServer:
            def run(self, preload, stop):
                return 'ran'

        class ThreadedServer:
            def run(self, preload=None, stop=False):
                return 'ran'

        server = types.SimpleNamespace(Worker=Worker, WorkerHTTP=WorkerHTTP, WorkerCron=WorkerCron,
                                       PreforkServer=PreforkServer, ThreadedServer=ThreadedServer)
        odoo = types.ModuleType('odoo'); service = types.ModuleType('odoo.service'); service.server = server
        with patch.dict(sys.modules, {'odoo': odoo, 'odoo.service': service}), \
                patch.object(wm, 'set_process_name', side_effect=lambda name: calls.append(name)), \
                patch.object(wm, 'serve', side_effect=lambda threaded: started.append(threaded)):
            wm.install()
            wm.install()  # once only
            WorkerHTTP().start()
            WorkerCron().start()
            Worker().start()
            self.assertEqual(PreforkServer().run(None, False), 'ran')
            self.assertEqual(ThreadedServer().run(None, True), 'ran')   # --stop-after-init
            ThreadedServer().run()
        self.assertEqual(calls, ['start', 'odoo-http', 'nice', 'start', 'odoo-cron', 'start'])
        self.assertEqual(started, [False, True])

    def test_all_python3_modules_ship_the_same_counter_loaded_at_startup(self):
        for folder in ('hmlab_shared_state', 'hmlab_shared_state_legacy'):
            self.assertEqual((ROOT / folder / 'worker_metrics.py').read_bytes(), SOURCE.read_bytes())
            init = (ROOT / folder / '__init__.py').read_text()
            self.assertRegex(init, r'from \. import .*worker_metrics')
            self.assertIn('worker_metrics.install()', init)
        # The metrics process runs this file alone with python3 -I: standard library imports only at the top.
        top = [line for line in SOURCE.read_text().splitlines() if line.startswith(('import ', 'from '))]
        self.assertFalse([line for line in top if 'odoo' in line], top)


def _is_socket(fd):
    try:
        return os.readlink('/proc/self/fd/' + fd).startswith('socket:')
    except OSError:
        return False


def _listening_port(fd):
    try:
        with socket.socket(fileno=os.dup(fd)) as s:
            return s.getsockname()[1] if s.family in (socket.AF_INET, socket.AF_INET6) else None
    except OSError:
        return None


ODOO10 = pathlib.Path(__file__).resolve().parents[3] / 'images/odoo-enterprise/odoo10/hmlab_shared_state/worker_metrics.py'


class Odoo10WorkerMetricsTests(WorkerMetricsTests):
    """The Odoo 10 copy (Python 2.7 and 3): same reader, listener and install; the socket is the process's stdin."""

    def setUp(self):
        global wm
        self._py3, wm = wm, _load(ODOO10, 'test_worker_metrics_odoo10')
        super().setUp()

    def tearDown(self):
        global wm
        wm = self._py3
        super().tearDown()

    def test_metrics_process_is_a_fresh_interpreter_that_ends_with_odoo(self):
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        with patch.object(wm.subprocess, 'Popen', wraps=wm.subprocess.Popen) as popen:
            pid = wm.serve(False, port)
        self.assertTrue(pid)
        self.assertEqual(popen.call_args.args[0][1:4], ['-E', '-s', str(ODOO10)])
        self.assertTrue(popen.call_args.kwargs['close_fds'])
        child = wm._children.pop()
        try:
            body = _get_metrics(port)
            self.assertIn('kind="master",pid="%d"' % os.getpid(), body)
        finally:
            child.kill()
            child.wait(5)

    def test_all_python3_modules_ship_the_same_counter_loaded_at_startup(self):
        init = (ODOO10.parent / '__init__.py').read_text()
        self.assertRegex(init, r'from \. import .*worker_metrics')
        self.assertIn('worker_metrics.install()', init)
        # Python 2.7 syntax the Odoo 10 image needs: no f-strings, keyword-only arguments or nonlocal.
        text = ODOO10.read_text()
        self.assertNotRegex(text, r'\bf"|\bf\'|nonlocal|\*, |create_server|pass_fds')


def _load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _get_metrics(port):
    for _ in range(50):
        try:
            connection = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
            connection.request('GET', '/metrics')
            return connection.getresponse().read().decode()
        except OSError:
            time.sleep(0.1)
    raise AssertionError('metrics process did not answer')


if __name__ == '__main__':
    unittest.main()
