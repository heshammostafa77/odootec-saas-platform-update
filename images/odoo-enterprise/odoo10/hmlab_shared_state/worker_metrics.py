# -*- coding: utf-8 -*-
"""Odoo 10 / Python 2.7 port (also runs on Python 3, so the same tests cover it). CPU and memory by Odoo worker type, for Monitor → CPU (HTTP workers, cron workers, the rest).

Kubernetes measures the whole Odoo container; all workers share it and, without setproctitle, the same
command line. This module names each worker process when it starts (/proc/<pid>/comm "odoo-http" or
"odoo-cron") and serves the counters on a separate metrics port, 9469, that only Prometheus may reach
(NetworkPolicy odoo-worker-metrics in hmlab-projects). Odoo's own port is not involved.

  hmlab_odoo_process_cpu_seconds_total{kind,pid}         user + system CPU of one process
  hmlab_odoo_process_resident_memory_bytes{kind,pid}     its resident memory
  hmlab_odoo_processes{kind}                             processes of each kind

kind: http, cron, gevent (websocket), master (prefork master), server (threaded mode: one process).
A worker's CPU includes its finished child processes (wkhtmltopdf reports); the master's does not,
because its children are the workers themselves. Running child processes, the metrics process and
anything else in the container are not listed; "the rest" in the chart is the container total
minus HTTP and cron workers.

Security: the metrics process answers only GET /metrics with the numbers above and 404 otherwise.
It never reads the database, sessions or environment variables and never outputs a command line
(one may hold the database password; it is read only to recognise the gevent process). Standard
library only, no log line per scrape, 5 seconds for a slow client. It is a fresh Python process
(python -E -s, about 10 MB; the listening socket is its standard input; not a fork of Odoo, so the prefork master stays single-threaded) started
only by the serving Odoo process (prefork master or threaded server), never by odoo shell,
--stop-after-init runs or the gevent process, and it ends when that Odoo process ends.
HMLAB_WORKER_METRICS_PORT=0 turns it off.
"""
import ctypes
import logging
import os
import socket
import subprocess
import sys
try:
    from BaseHTTPServer import BaseHTTPRequestHandler, HTTPServer
except ImportError:  # Python 3 (tests)
    from http.server import BaseHTTPRequestHandler, HTTPServer

_logger = logging.getLogger(__name__)

PORT = 9469
NAMES = {"odoo-http": "http", "odoo-cron": "cron"}
# Odoo's own setproctitle() titles (when the setproctitle package is installed), truncated to 15 bytes.
TITLES = {"odoo: WorkerHTT": "http", "odoo: WorkerCro": "cron"}
KINDS = ("http", "cron", "gevent", "master", "server")
PR_SET_NAME = 15
_children = []  # keeps the metrics process's Popen object alive


def set_process_name(name):
    """Names the calling process (/proc/self/comm). Best effort: never stops a worker from starting."""
    try:
        ctypes.CDLL(None, use_errno=True).prctl(PR_SET_NAME, name.encode()[:15], 0, 0, 0)
    except Exception:  # noqa: BLE001 - optional
        pass


def _read(path, mode="r"):
    with open(path, mode) as handle:
        return handle.read()


def classify(comm, argv, pid, server_pid, threaded):
    """The kind of one process, or None when it is not counted."""
    kind = NAMES.get(comm) or TITLES.get(comm)
    if kind:
        return kind
    if pid == server_pid:
        return "server" if threaded else "master"
    if len(argv) > 2 and argv[1].endswith(b"odoo") and argv[2] == b"gevent":
        return "gevent"
    return None


def read_processes(proc, server_pid, threaded):
    """[(kind, pid, cpu_seconds, rss_bytes)] for the Odoo processes visible in this container."""
    ticks, page = os.sysconf("SC_CLK_TCK"), os.sysconf("SC_PAGE_SIZE")
    rows = []
    for entry in os.listdir(proc):
        if not entry.isdigit():
            continue
        pid, base = int(entry), os.path.join(proc, entry)
        try:
            comm = _read(os.path.join(base, "comm")).strip()
            argv = _read(os.path.join(base, "cmdline"), "rb").split(b"\0")
            kind = classify(comm, argv, pid, server_pid, threaded)
            del argv
            if not kind:
                continue
            # After "(comm)": utime, stime, cutime, cstime are fields 14-17 of stat, rss is field 24.
            fields = _read(os.path.join(base, "stat")).rsplit(")", 1)[1].split()
            used = int(fields[11]) + int(fields[12])
            if kind != "master":
                used += int(fields[13]) + int(fields[14])
            rows.append((kind, pid, used / ticks, int(fields[21]) * page))
        except (OSError, IndexError, ValueError):
            continue  # the process ended while it was read
    return sorted(rows, key=lambda row: (KINDS.index(row[0]), row[1]))


def render(rows):
    lines = [
        "# HELP hmlab_odoo_process_cpu_seconds_total User and system CPU seconds of one Odoo process.",
        "# TYPE hmlab_odoo_process_cpu_seconds_total counter",
    ]
    lines += ['hmlab_odoo_process_cpu_seconds_total{kind="%s",pid="%d"} %.2f' % (k, p, c) for k, p, c, _ in rows]
    lines += [
        "# HELP hmlab_odoo_process_resident_memory_bytes Resident memory of one Odoo process.",
        "# TYPE hmlab_odoo_process_resident_memory_bytes gauge",
    ]
    lines += ['hmlab_odoo_process_resident_memory_bytes{kind="%s",pid="%d"} %d' % (k, p, m) for k, p, _, m in rows]
    lines += ["# HELP hmlab_odoo_processes Odoo processes of each kind.", "# TYPE hmlab_odoo_processes gauge"]
    lines += ['hmlab_odoo_processes{kind="%s"} %d' % (kind, sum(1 for row in rows if row[0] == kind)) for kind in KINDS]
    return ("\n".join(lines) + "\n").encode()


class Handler(BaseHTTPRequestHandler):
    timeout = 5
    server_version = "hmlab-metrics"
    sys_version = ""

    def do_GET(self):
        if self.path != "/metrics":
            return self._reply(404, b"Not found\n", "text/plain")
        try:
            body = render(read_processes(self.server.proc, self.server.odoo_pid, self.server.threaded))
        except Exception:  # noqa: BLE001 - one failed scrape, not a failed process
            return self._reply(500, b"Unavailable\n", "text/plain")
        return self._reply(200, body, "text/plain; version=0.0.4")

    def _reply(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):  # no log line per scrape
        pass


def metrics_server(listening, odoo_pid, threaded, proc="/proc"):
    """An HTTPServer on an already listening socket."""
    server = HTTPServer(listening.getsockname(), Handler, bind_and_activate=False)
    server.socket.close()
    server.socket, server.odoo_pid, server.threaded, server.proc = listening, odoo_pid, threaded, proc
    server.timeout = 10
    return server


def main(argv):
    """The metrics process: python -E -s worker_metrics.py <odoo pid> <threaded 0|1>, the socket on stdin."""
    odoo_pid, threaded = int(argv[0]), argv[1] == "1"
    set_process_name("odoo-metrics")
    listening = socket.fromfd(0, socket.AF_INET, socket.SOCK_STREAM)
    os.close(0)
    server = metrics_server(listening, odoo_pid, threaded)
    while os.getppid() == odoo_pid:  # Odoo's process ended: this one ends too
        server.handle_request()


def serve(threaded, port=None):
    """Starts the metrics process for this (serving) Odoo process. Returns its pid, or None."""
    port = int(os.environ.get("HMLAB_WORKER_METRICS_PORT", PORT)) if port is None else port
    if not port:
        return None
    listening = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        listening.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listening.bind(("0.0.0.0", port))
        listening.listen(8)
    except (OSError, socket.error) as error:
        listening.close()
        _logger.warning("Worker metrics are off: port %s: %s", port, error.strerror)
        return None
    try:
        child = subprocess.Popen(
            [sys.executable, "-E", "-s", os.path.abspath(__file__).replace(".pyc", ".py"), str(os.getpid()), "1" if threaded else "0"],
            stdin=listening.fileno(), close_fds=True, env={"PATH": "/usr/bin:/bin"})
    except OSError as error:
        _logger.warning("Worker metrics are off: %s", error.strerror)
        return None
    finally:
        listening.close()  # Odoo and its workers keep no copy of the socket
    _children.append(child)
    return child.pid


def install():
    """Patches Odoo's server classes. Called once on import (server-wide module, loaded before fork)."""
    from odoo.service import server

    def named(start, name):
        def wrapped(self, *args, **kwargs):
            result = start(self, *args, **kwargs)
            set_process_name(name)
            return result
        wrapped._hmlab_worker_metrics = True
        return wrapped

    def serving(run, threaded):
        def wrapped(self, preload=None, stop=False, *args, **kwargs):
            if not stop:
                serve(threaded)
            return run(self, preload, stop, *args, **kwargs)
        wrapped._hmlab_worker_metrics = True
        return wrapped

    for name, process in (("WorkerHTTP", "odoo-http"), ("WorkerCron", "odoo-cron")):
        cls = getattr(server, name, None)
        if cls and not getattr(cls.start, "_hmlab_worker_metrics", False):
            cls.start = named(cls.start, process)
    for name, threaded in (("PreforkServer", False), ("ThreadedServer", True)):
        cls = getattr(server, name, None)
        if cls and not getattr(cls.run, "_hmlab_worker_metrics", False):
            cls.run = serving(cls.run, threaded)


if __name__ == "__main__":
    main(sys.argv[1:])
