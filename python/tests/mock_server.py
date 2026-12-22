"""Local OroPay API mock on http.server: records requests, replies with scripted JSON. No network."""

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlsplit


class MockOroPay:
    def __init__(self):
        self.requests = []
        self.handler = lambda r: {"status": 200, "json": {"ok": True}}
        mock = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # keep test output clean
                pass

            def _serve(self):
                length = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(length).decode("utf-8") if length else ""
                parts = urlsplit(self.path)
                rec = {
                    "method": self.command,
                    "path": parts.path,
                    "query": dict(parse_qsl(parts.query)),
                    "headers": {k.lower(): v for k, v in self.headers.items()},
                    "raw": raw,
                    "body": json.loads(raw) if raw else None,
                }
                mock.requests.append(rec)
                r = mock.handler(rec)
                if r.get("delay"):
                    time.sleep(r["delay"])
                if r.get("drop"):
                    self.close_connection = True
                    self.connection.shutdown(2)
                    return
                payload = (r["text"] if "text" in r else json.dumps(r.get("json"))).encode("utf-8")
                try:
                    self.send_response(r.get("status", 200))
                    self.send_header("Content-Type", "text/html" if "text" in r else "application/json")
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    pass  # the client gave up (timeout test)

            do_GET = do_POST = do_DELETE = _serve

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.base_url = "http://127.0.0.1:%d/api/merchant" % self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def reply(self, fn_or_response):
        self.handler = fn_or_response if callable(fn_or_response) else (lambda r: fn_or_response)

    def last(self):
        return self.requests[-1]

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def invoice_fixture(**over):
    """Invoice exactly as the server builds it (merchantService.видДляМагазина)."""
    inv = {
        "code": "PRbtixbbdeoy", "status": "PENDING", "orderId": "order-1024", "description": "Pro, 1 month",
        "amount": "100.00", "charged": "100.00", "currency": "USD", "feeMode": "SHOP", "feePercent": "0",
        "feeAmount": "0.00", "paidToken": None, "paidChain": None, "paidAmount": None,
        "createdAt": "2026-09-25T12:00:00.000Z", "expiresAt": "2026-09-25T13:00:00.000Z", "paidAt": None,
        "payUrl": "https://t.me/OroPayBot?start=pay_PRbtixbbdeoy", "checkoutUrl": "https://oropay.app/pay/PRbtixbbdeoy",
        "returnUrl": None, "paymentMethods": ["address", "telegram"], "test": False,
    }
    inv.update(over)
    return inv
