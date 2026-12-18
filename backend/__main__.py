import asyncio
import os
import sys


def main():
    if sys.platform == "win32":
        # aiohttp reads this at import. Windows asyncio's sendfile fallback reuses
        # a mutable buffer while a slow socket can still have earlier writes queued.
        os.environ["AIOHTTP_NOSENDFILE"] = "1"

    from aiohttp import web
    from .server import create_app, lan_addresses

    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "3100"))
    addresses = lan_addresses(host)
    app = create_app(lan_hosts=addresses, bot_delay_ms=int(os.getenv("BOT_DELAY_MS", "850")),
                     auto_next_ms=int(os.getenv("AUTO_NEXT_MS", "10000")))
    local = "localhost" if host in ("0.0.0.0", "127.0.0.1") else host
    print(f"Pixel Poker Club · http://{local}:{port}", flush=True)
    for address in addresses:
        print(f"LAN: http://{address}:{port}", flush=True)
    # On Windows the proactor can raise WinError 10054 as a browser closes a tab.
    loop = asyncio.SelectorEventLoop() if sys.platform == "win32" else None
    web.run_app(app, host=host, port=port, loop=loop)


if __name__ == "__main__":
    main()
