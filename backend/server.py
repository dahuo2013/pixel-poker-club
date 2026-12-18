import asyncio
import json
import logging
import socket
from contextlib import suppress
from ipaddress import IPv4Address, IPv4Network, ip_address
from urllib.parse import urlsplit

from aiohttp import WSMsgType, web

from .catalog import ROOT, GameError, now_ms
from .rooms import Rooms

HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; "
        "base-uri 'self'; frame-ancestors 'none'"
    ),
    "Cache-Control": "no-cache",
}
logger = logging.getLogger(__name__)
PRIVATE_NETWORKS = tuple(map(IPv4Network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))


def lan_addresses(host):
    if host != "0.0.0.0":
        return []
    try:
        records = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET, socket.SOCK_STREAM)
    except OSError:
        logger.warning("Cannot determine LAN addresses; open the game using its LAN address to share.", exc_info=True)
        return []
    candidates = {IPv4Address(record[4][0]) for record in records}
    return [str(ip) for ip in sorted(candidates) if any(ip in network for network in PRIVATE_NETWORKS)]


async def static_file(request):
    relative = request.match_info.get("path") or "index.html"
    root = ROOT / "public"
    if relative.startswith("shared/"):
        root = ROOT / "shared"
        relative = relative.removeprefix("shared/")
    if any(ch in relative for ch in ("\0", "\\", ":")):
        raise web.HTTPForbidden()
    path = (root / relative).resolve()
    if not path.is_relative_to(root):
        raise web.HTTPForbidden()
    if not path.is_file():
        raise web.HTTPNotFound()
    response = web.FileResponse(path, headers=HEADERS)
    if path.suffix == ".mjs":
        response.content_type = "text/javascript"
    return response


class Connection:
    def __init__(self, game, connections, lan_hosts):
        self.game = game
        self.connections = connections
        self.lan_hosts = lan_hosts
        self.ws = web.WebSocketResponse(heartbeat=15, compress=False, max_msg_size=16 * 1024)
        self.outbox = asyncio.Queue(maxsize=128)
        self.session = None

    def send(self, message):
        if not self.ws.closed:
            if message["type"] == "welcome" and self.lan_hosts:
                message = {**message, "lanHosts": self.lan_hosts}
            if self.outbox.full():
                asyncio.create_task(self.ws.close(code=1013, message=b"Slow connection"))
            else:
                self.outbox.put_nowait(json.dumps(message, ensure_ascii=False, separators=(",", ":")))

    async def write_messages(self):
        try:
            while True:
                await self.ws.send_str(await self.outbox.get())
        except ConnectionError:
            await self.ws.close()

    def handle(self, raw):
        try:
            data = json.loads(raw)
        except (ValueError, RecursionError) as error:
            raise GameError("请求格式不正确。") from error
        if not isinstance(data, dict) or not isinstance(data.get("type"), str):
            raise GameError("请求格式不正确。")
        if data["type"] == "hello":
            if self.session:
                raise GameError("连接已经就绪。")
            self.session = self.game.connect(data, self.send)
            previous = self.connections.get(self.session.id)
            self.connections[self.session.id] = self
            if previous:
                asyncio.create_task(previous.ws.close(code=4001, message=b"Connected in another tab"))
        elif not self.session or self.connections.get(self.session.id) is not self:
            raise GameError("连接尚未就绪，请稍等。")
        else:
            self.game.handle(self.session, data)

    async def run(self, request):
        await self.ws.prepare(request)
        writer = asyncio.create_task(self.write_messages())
        start = window = now_ms()
        count = 0
        try:
            while not self.ws.closed:
                remaining = max(0.001, (start + 10_000 - now_ms()) / 1000) if not self.session else None
                try:
                    message = await self.ws.receive(timeout=remaining)
                except TimeoutError:
                    await self.ws.close(code=4000, message=b"Handshake timeout")
                    break
                if message.type != WSMsgType.TEXT:
                    if message.type == WSMsgType.BINARY:
                        await self.ws.close(code=1003, message=b"Expected text")
                    break
                if now_ms() - window > 10_000:
                    window, count = now_ms(), 0
                count += 1
                try:
                    if count > 70:
                        raise GameError("操作太快啦，稍等几秒再试。")
                    self.handle(message.data)
                except GameError as error:
                    self.send({"type": "error", "message": str(error)})
                except Exception:
                    logger.exception("Failed to process a player request")
                    self.send({"type": "error", "message": "牌局处理遇到问题，请重新创建房间。"})
        finally:
            if self.session and self.connections.get(self.session.id) is self:
                del self.connections[self.session.id]
                self.game.disconnect(self.session)
            writer.cancel()
            with suppress(asyncio.CancelledError):
                await writer
        return self.ws


def create_app(*, lan_hosts=(), **settings):
    app = web.Application()
    game = Rooms(**settings)
    connections = {}
    sockets = set()

    async def home(request):
        if request.headers.get("Upgrade", "").lower() != "websocket":
            return await static_file(request)
        origin = request.headers.get("Origin")
        if origin:
            try:
                host = urlsplit(origin).netloc
            except ValueError as error:
                raise web.HTTPForbidden() from error
            if host != request.host:
                raise web.HTTPForbidden()
        # Only the local browser needs the server's private adapter addresses.
        local = (request.remote and ip_address(request.remote).is_loopback
                 and request.url.host in ("localhost", "127.0.0.1", "::1", "0.0.0.0"))
        connection = Connection(game, connections, lan_hosts if local else ())
        sockets.add(connection.ws)
        try:
            return await connection.run(request)
        finally:
            sockets.discard(connection.ws)

    async def health(request):
        return web.json_response({"ok": True, "name": "pixel-poker-club"}, headers=HEADERS)

    async def housekeeping():
        while True:
            await asyncio.sleep(30)
            game.expire()

    async def lifecycle(app):
        task = asyncio.create_task(housekeeping())
        yield
        game.close()
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task

    async def shutdown(app):
        await asyncio.gather(*(ws.close(code=1001, message=b"Server shutdown") for ws in list(sockets)))

    app.cleanup_ctx.append(lifecycle)
    app.on_shutdown.append(shutdown)
    app.router.add_get("/", home)
    app.router.add_get("/health", health)
    app.router.add_get("/{path:.*}", static_file)
    return app
