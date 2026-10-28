"""Origin guard for the Artifix engine (decision 13.83).

ComfyUI started with --enable-cors-header ORIGIN only adds CORS headers: it
drops its own origin check, and a browser still sends "simple" cross-site
POSTs (text/plain bodies need no preflight). Any website could then queue
work on this GPU. This middleware puts the check back:

- a request whose Origin is the allowed site, or this server itself (the
  ComfyUI page), passes;
- any other Origin is refused with 403, preflights included;
- a request without an Origin (scripts, curl, Artifix's own server) passes,
  as it did before; browsers always send Origin on cross-site POSTs.

Install: it ships inside artifix_nodes (Windows installer) and as a
one-file custom node on rented GPUs (public/engine/artifix-guard.py, kept
identical by tests/cloud-engine.test.mjs).
"""

from urllib.parse import urlsplit


def _origin_of(url):
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    default = 443 if parts.scheme == "https" else 80
    port = parts.port or default
    return (parts.scheme, parts.hostname.lower(), port)


def is_allowed(origin, host, allowed):
    """True when a request with this Origin (or none) may reach ComfyUI."""
    if origin is None or origin == "":
        return True
    seen = _origin_of(origin)
    if seen is None:
        return False
    wanted = _origin_of(allowed) if allowed and allowed != "*" else None
    if wanted is not None and seen == wanted:
        return True
    # The ComfyUI page itself: Origin names the same host and port.
    if host:
        same = urlsplit("//" + host.strip().lower())
        port = same.port or (443 if seen[0] == "https" else 80)
        if same.hostname == seen[1] and port == seen[2]:
            return True
    return False


def install(server, allowed):
    """Adds the guard in front of every route of a ComfyUI PromptServer."""
    from aiohttp import web

    @web.middleware
    async def artifix_origin_guard(request, handler):
        if not is_allowed(
            request.headers.get("Origin"), request.headers.get("Host"), allowed
        ):
            return web.Response(status=403, text="Origin not allowed.")
        return await handler(request)

    server.app.middlewares.insert(0, artifix_origin_guard)


def install_from_args():
    """Installs the guard when ComfyUI runs with --enable-cors-header ORIGIN."""
    from comfy.cli_args import args
    from server import PromptServer

    allowed = getattr(args, "enable_cors_header", None)
    if not allowed:
        return False  # ComfyUI's own origin check is active.
    install(PromptServer.instance, allowed)
    print(f"[artifix] origin guard on: only {allowed} may call this engine")
    return True


# Loaded as a one-file custom node (custom_nodes/artifix_guard/__init__.py).
NODE_CLASS_MAPPINGS = {}
try:
    install_from_args()
except Exception as error:  # pragma: no cover - only outside a ComfyUI server
    print(f"[artifix] origin guard not installed: {error}")
