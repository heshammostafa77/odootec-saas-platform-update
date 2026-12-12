#!/usr/bin/env python3
"""Preserve the SMTP peer address from the dedicated FortiGate port forward."""
import asyncio
import ipaddress
import logging

LISTENER = ("10.0.0.70", 10025)
WORKER = ("172.31.250.3", 31225)
SOURCE = ("172.31.250.1", 0)
PUBLIC = "41.32.30.27"
MAX_CONNECTIONS = 64
TIMEOUT = 300
active = 0


async def forward(reader, writer):
    while data := await asyncio.wait_for(reader.read(65536), TIMEOUT):
        writer.write(data)
        await asyncio.wait_for(writer.drain(), TIMEOUT)
    if writer.can_write_eof():
        writer.write_eof()


async def handle(client, writer):
    global active
    upstream = None
    address, port = writer.get_extra_info("peername")[:2]
    ip = ipaddress.IPv4Address(address)
    if active >= MAX_CONNECTIONS or not ip.is_global or ip.is_multicast:
        writer.close()
        return

    active += 1
    try:
        server, upstream = await asyncio.wait_for(
            asyncio.open_connection(*WORKER, local_addr=SOURCE), 8)
        upstream.write(f"PROXY TCP4 {address} {PUBLIC} {port} 25\r\n".encode("ascii"))
        await upstream.drain()
        await asyncio.gather(forward(client, upstream), forward(server, writer))
    except (TimeoutError, OSError) as error:
        logging.info("SMTP connection closed (%s)", type(error).__name__)
    finally:
        active -= 1
        writer.close()
        if upstream is not None:
            upstream.close()


async def main():
    logging.basicConfig(level=logging.INFO)
    async with await asyncio.start_server(handle, *LISTENER) as listener:
        await listener.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
