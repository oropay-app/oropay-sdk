import hashlib
import hmac
import json
import os
import sys
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from oropay import WebhookVerificationError, sign_webhook, verify_webhook  # noqa: E402

SECRET = "kq7wz3n9p2xr8tdm4vbc6yhj5fgs2aek9umw3rtz7npq4xcd"


def server_sign(secret, ts, body):
    """Exactly how the server signs (merchantService.подписьВебхука): HMAC-SHA256 hex of f"{ts}\\n{body}"."""
    return hmac.new(secret.encode(), (ts + "\n" + body).encode("utf-8"), hashlib.sha256).hexdigest()


BODY = json.dumps({
    "event": "invoice.paid",
    "invoice": {"code": "PRbtixbbdeoy", "status": "PAID", "orderId": "tg123456789-1", "description": "Подписка Pro", "test": False},
}, ensure_ascii=False)


def signed(body=BODY, ts=None, secret=SECRET):
    ts = ts or str(int(time.time() * 1000))
    return body.encode("utf-8"), {"x-cxc-timestamp": ts, "x-cxc-signature": server_sign(secret, ts, body), "x-cxc-invoice": "PRbtixbbdeoy"}


class WebhookTest(unittest.TestCase):
    def assertFails(self, reason, *args, **kw):
        with self.assertRaises(WebhookVerificationError) as cm:
            verify_webhook(*args, **kw)
        self.assertEqual(cm.exception.reason, reason)

    def test_cross_language_vector(self):
        body = '{"event":"invoice.paid","invoice":{"code":"PRbtixbbdeoy","description":"Подписка Pro"}}'
        expected = "50dfea7deb52387fd98ce3a1418f735d926fd475c4955d7703a13e6b7a7cf396"
        self.assertEqual(sign_webhook(SECRET, "1758801600000", body.encode("utf-8")), expected)
        self.assertEqual(sign_webhook(SECRET.encode(), 1758801600000, body), expected)

    def test_valid_variants(self):
        raw, headers = signed()
        self.assertEqual(verify_webhook(raw, headers, SECRET)["invoice"]["code"], "PRbtixbbdeoy")
        self.assertEqual(verify_webhook(raw.decode("utf-8"), headers, SECRET)["event"], "invoice.paid")
        self.assertEqual(verify_webhook(bytearray(raw), headers, SECRET.encode())["invoice"]["description"], "Подписка Pro")
        mixed = {"X-Cxc-Timestamp": headers["x-cxc-timestamp"], "X-CXC-SIGNATURE": [headers["x-cxc-signature"].upper()]}
        self.assertEqual(verify_webhook(raw, mixed, SECRET)["event"], "invoice.paid")
        pairs = [("X-Cxc-Timestamp", headers["x-cxc-timestamp"]), ("x-cxc-signature", headers["x-cxc-signature"])]
        self.assertEqual(verify_webhook(raw, pairs, SECRET)["event"], "invoice.paid")

    def test_subscription_event(self):
        body = json.dumps({"id": "evt_1", "event": "subscription.renewed", "subscription": {"id": "5021", "active": True}})
        raw, headers = signed(body)
        self.assertEqual(verify_webhook(raw, headers, SECRET)["id"], "evt_1")

    def test_tampered(self):
        raw, headers = signed()
        self.assertFails("INVALID_SIGNATURE", raw.replace(b"PAID", b"PA1D"), headers, SECRET)
        reencoded = json.dumps(json.loads(raw), indent=2).encode()
        self.assertFails("INVALID_SIGNATURE", reencoded, headers, SECRET)
        self.assertFails("INVALID_SIGNATURE", raw, headers, SECRET + "x")
        sig = headers["x-cxc-signature"]
        bad = dict(headers, **{"x-cxc-signature": sig[:-1] + ("1" if sig.endswith("0") else "0")})
        self.assertFails("INVALID_SIGNATURE", raw, bad, SECRET)
        self.assertFails("INVALID_SIGNATURE", raw, dict(headers, **{"x-cxc-signature": "zz"}), SECRET)
        self.assertFails("INVALID_SIGNATURE", raw, dict(headers, **{"x-cxc-signature": "ж" * 64}), SECRET)
        shifted = dict(headers, **{"x-cxc-timestamp": str(int(headers["x-cxc-timestamp"]) + 1)})
        self.assertFails("INVALID_SIGNATURE", raw, shifted, SECRET)

    def test_stale(self):
        now_ms = int(time.time() * 1000)
        raw, old = signed(ts=str(now_ms - 301000))
        self.assertFails("STALE_TIMESTAMP", raw, old, SECRET)
        raw, future = signed(ts=str(now_ms + 400000))
        self.assertFails("STALE_TIMESTAMP", raw, future, SECRET)
        raw, old = signed(ts=str(now_ms - 301000))
        self.assertEqual(verify_webhook(raw, old, SECRET, tolerance=600)["event"], "invoice.paid")
        raw, edge = signed(ts=str(now_ms - 299000))
        self.assertEqual(verify_webhook(raw, edge, SECRET, now=now_ms / 1000)["event"], "invoice.paid")

    def test_missing_and_malformed(self):
        raw, headers = signed()
        self.assertFails("MISSING_TIMESTAMP", raw, {"x-cxc-signature": headers["x-cxc-signature"]}, SECRET)
        self.assertFails("MISSING_SIGNATURE", raw, {"x-cxc-timestamp": headers["x-cxc-timestamp"]}, SECRET)
        self.assertFails("INVALID_TIMESTAMP", raw, dict(headers, **{"x-cxc-timestamp": "yesterday"}), SECRET)
        self.assertFails("MISSING_TIMESTAMP", raw, None, SECRET)

    def test_invalid_body(self):
        raw, headers = signed("not json")
        self.assertFails("INVALID_BODY", raw, headers, SECRET)

    def test_programming_errors(self):
        raw, headers = signed()
        with self.assertRaises(TypeError):
            verify_webhook(json.loads(raw), headers, SECRET)
        with self.assertRaises(ValueError):
            verify_webhook(raw, headers, "")


if __name__ == "__main__":
    unittest.main()
