"""Forward Odoo over authenticated VSOCK while the guest stays off IP networks."""

import argparse
import contextlib
import hmac
import os
from pathlib import Path
import signal
import socket
import socketserver
import threading

GUEST_CID = 180100
PORT = 18069
UNIX_SOCKET = "/run/demos-odoo-browser.sock"


def copy_stream(source, target):
    try:
        while data := source.recv(65536):
            target.sendall(data)
    except OSError:
        pass
    finally:
        with contextlib.suppress(OSError):
            target.shutdown(socket.SHUT_WR)


def forward(first, second):
    with second:
        first.settimeout(300)
        second.settimeout(300)
        client_to_server = threading.Thread(target=copy_stream, args=(first, second), daemon=True)
        client_to_server.start()
        copy_stream(second, first)
        client_to_server.join()


def read_key(connection):
    data = bytearray()
    while len(data) < 65:
        packet = connection.recv(65 - len(data))
        if not packet:
            break
        data.extend(packet)
    return data


class GuestRequest(socketserver.BaseRequestHandler):
    def handle(self):
        if self.client_address[0] != socket.VMADDR_CID_HOST:
            return
        try:
            self.request.settimeout(5)
            if hmac.compare_digest(read_key(self.request), self.server.key):
                forward(self.request, socket.create_connection(("127.0.0.1", self.server.port), timeout=10))
        except OSError:
            pass


class HostRequest(socketserver.BaseRequestHandler):
    def handle(self):
        with socket.socket(socket.AF_VSOCK, socket.SOCK_STREAM) as guest:
            try:
                guest.settimeout(10)
                guest.connect((GUEST_CID, self.server.port))
                guest.sendall(self.server.key)
                forward(self.request, guest)
            except OSError:
                pass


class GuestServer(socketserver.ThreadingTCPServer):
    address_family = socket.AF_VSOCK
    daemon_threads = True


class HostServer(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True


def terminate(_signum, _frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("guest", "host"))
    parser.add_argument("key_path", type=Path)
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--socket", default=UNIX_SOCKET, dest="unix_socket")
    args = parser.parse_args()
    key = bytes.fromhex(args.key_path.read_text().strip()).hex().encode() + b"\n"
    if len(key) != 65:
        raise ValueError("The browser relay key must contain 32 bytes.")
    signal.signal(signal.SIGTERM, terminate)
    if args.mode == "guest":
        server = GuestServer((socket.VMADDR_CID_ANY, args.port), GuestRequest)
    else:
        os.umask(0o177)
        server = HostServer(args.unix_socket, HostRequest)
    try:
        with server:
            server.key = key
            server.port = args.port
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if args.mode == "host":
            Path(args.unix_socket).unlink(missing_ok=True)


if __name__ == "__main__":
    main()
