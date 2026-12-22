"""Forward connections only from devices with the same Tailscale owner as this host.

Serves HTTPS when a certificate is present (see README), and plain HTTP until then.
"""

import asyncio
import contextlib
import ipaddress
import json
import os
import ssl
import subprocess
from pathlib import Path

SOCKET = Path.home() / ".local/state/lifelog/socket/web.sock"
CERTIFICATE = Path.home() / ".config/lifelog/tls/cert.pem"
KEY = CERTIFICATE.with_name("key.pem")
PORT = 8092


def tailscale(*args):
    return json.loads(subprocess.check_output(["/usr/bin/tailscale", *args], timeout=5))


def allowed(ip, owner):
    node = tailscale("whois", "--json", ip)["Node"]
    return owner and node["User"] == owner and not node.get("Tags") and f"{ip}/32" in node["Addresses"]


async def pipe(source, target):
    while data := await asyncio.wait_for(source.read(65536), 180):
        target.write(data)
        await target.drain()
    if target.can_write_eof():
        target.write_eof()
    else:
        target.close()


async def connect(reader, writer, owner):
    upstream = None
    try:
        ip = writer.get_extra_info("peername")[0]
        if not await asyncio.to_thread(allowed, ip, owner):
            return
        backend, upstream = await asyncio.open_unix_connection(SOCKET)
        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(pipe(reader, upstream))
            tasks.create_task(pipe(backend, writer))
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, ExceptionGroup):
        pass
    finally:
        for end in (writer, upstream):
            if end:
                with contextlib.suppress(OSError):
                    end.close()


def encryption():
    if not (CERTIFICATE.exists() and KEY.exists()):
        return None
    context = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    context.load_cert_chain(CERTIFICATE, KEY)
    return context


async def main():
    me = tailscale("status", "--json")["Self"]
    ip = str(ipaddress.IPv4Address(os.environ["LIFELOG_IP"]))
    if ip not in me["TailscaleIPs"] or not me.get("UserID") or me.get("Tags"):
        raise RuntimeError("Expected an owned Tailscale address")
    server = await asyncio.start_server(lambda r, w: connect(r, w, me["UserID"]), ip, PORT, ssl=encryption())
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
