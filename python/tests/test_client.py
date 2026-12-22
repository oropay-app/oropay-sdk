import os
import sys
import unittest
from decimal import Decimal

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import oropay  # noqa: E402
from oropay import OroPay, OroPayError  # noqa: E402
from tests.mock_server import MockOroPay, invoice_fixture  # noqa: E402

KEY = "cxc_" + "a" * 40


class ClientTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mock = MockOroPay()
        cls.client = OroPay(api_key=KEY, base_url=cls.mock.base_url + "/")

    @classmethod
    def tearDownClass(cls):
        cls.mock.close()

    def setUp(self):
        self.mock.requests.clear()
        self.mock.reply({"status": 200, "json": {"ok": True}})

    def test_constructor(self):
        with self.assertRaises(ValueError):
            OroPay(api_key="")
        self.assertEqual(self.client.base_url, self.mock.base_url)
        self.assertEqual(OroPay(api_key=KEY).base_url, "https://oropay.app/api/merchant")
        self.assertNotIn(KEY, repr(self.client))

    def test_create_invoice_request_shape(self):
        self.mock.reply({"json": {"ok": True, "invoice": invoice_fixture(test=True)}})
        inv = self.client.create_invoice(
            Decimal("5.00"), currency="USD", order_id="tg123-1", description="Электронная книга",
            return_url="https://t.me/my_shop_bot?start=paid", payment_methods=("telegram", "address"), test=True,
        )
        r = self.mock.last()
        self.assertEqual(r["method"], "POST")
        self.assertEqual(r["path"], "/api/merchant/invoice")
        self.assertEqual(r["headers"]["authorization"], "Bearer " + KEY)
        self.assertEqual(r["headers"]["content-type"], "application/json")
        # Not the default Python-urllib UA: the site firewall rejects it.
        self.assertEqual(r["headers"]["user-agent"], "oropay-python/" + oropay.__version__)
        self.assertEqual(r["body"], {
            "amount": "5.00", "currency": "USD", "orderId": "tg123-1", "description": "Электронная книга",
            "returnUrl": "https://t.me/my_shop_bot?start=paid", "paymentMethods": ["telegram", "address"], "test": True,
        })
        self.assertTrue(inv["test"])
        self.assertEqual(inv["feePercent"], "0")  # welcome offer: SDK passes it through

    def test_create_invoice_requires_amount(self):
        with self.assertRaises(ValueError):
            self.client.create_invoice("")
        self.assertEqual(self.mock.requests, [])

    def test_get_cancel_list_invoices(self):
        def reply(r):
            if r["path"].endswith("/invoices"):
                return {"json": {"ok": True, "invoices": [invoice_fixture()], "nextCursor": "PRnext"}}
            status = "CANCELLED" if r["path"].endswith("/cancel") else "PAID"
            return {"json": {"ok": True, "invoice": invoice_fixture(status=status)}}
        self.mock.reply(reply)

        self.assertEqual(self.client.get_invoice("PR/x y")["status"], "PAID")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/invoice/PR%2Fx%20y")
        self.assertEqual(self.client.cancel_invoice("PRbtixbbdeoy")["status"], "CANCELLED")
        self.assertEqual(self.mock.last()["method"], "POST")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/invoice/PRbtixbbdeoy/cancel")
        page = self.client.list_invoices(status="PAID", limit=50, cursor="PRprev")
        self.assertEqual(self.mock.last()["query"], {"status": "PAID", "limit": "50", "cursor": "PRprev"})
        self.assertEqual(page["nextCursor"], "PRnext")
        self.client.list_invoices()
        self.assertEqual(self.mock.last()["query"], {})
        with self.assertRaises(ValueError):
            self.client.get_invoice("")

    def test_address_payments(self):
        payment = {"code": "abc", "status": "waiting", "network": "TRON:USDT", "address": "TXyz",
                   "payAmount": "5.53", "qr": "/api/public/donate/invoice/abc/qr.png"}

        def reply(r):
            if r["path"].endswith("/networks"):
                return {"json": {"ok": True, "networks": [{"network": "TRON:USDT", "minUsd": 1, "ttlMin": 25}]}}
            if r["method"] == "POST":
                return {"json": {"ok": True, "payment": payment}}
            return {"json": {"ok": True, "payments": [payment]}}
        self.mock.reply(reply)

        self.assertEqual(self.client.get_networks()[0]["network"], "TRON:USDT")
        p = self.client.create_address_payment("PRbtixbbdeoy", "TRON:USDT")
        self.assertEqual(self.mock.last()["body"], {"network": "TRON:USDT"})
        self.assertEqual(p["qr"], self.mock.base_url.replace("/api/merchant", "") + "/api/public/donate/invoice/abc/qr.png")
        self.assertTrue(self.client.list_address_payments("PRbtixbbdeoy")[0]["qr"].startswith("http://127.0.0.1"))

    def test_payouts_snake_case(self):
        self.mock.reply({"json": {"ok": True, "repeated": False, "cheque": {"code": "CQabc"}, "cheques": [],
                                  "transfer": {"id": "9"}, "balances": [], "payouts": {"enabled": True}}})
        bal = self.client.get_balance()
        self.assertNotIn("ok", bal)
        self.assertTrue(bal["payouts"]["enabled"])

        ch = self.client.create_cheque("task-1", "USDT", "0.5", activations=20, expires_in_days=7, new_users_only=True)
        self.assertEqual(self.mock.last()["body"], {"spend_id": "task-1", "asset": "USDT", "amount": "0.5",
                                                   "activations": 20, "expires_in_days": 7, "new_users_only": True})
        self.assertEqual(ch["cheque"]["code"], "CQabc")
        self.assertFalse(ch["repeated"])

        self.client.list_cheques(status="ACTIVE", count=10, offset=20)
        self.assertEqual(self.mock.last()["query"], {"status": "ACTIVE", "count": "10", "offset": "20"})
        self.client.cancel_cheque("CQabc")
        self.assertEqual((self.mock.last()["method"], self.mock.last()["path"]), ("DELETE", "/api/merchant/v1/cheques/CQabc"))

        self.client.transfer("t-1", 123456789, "USDT", 1.25, comment="Задание #1")
        self.assertEqual(self.mock.last()["body"], {"spend_id": "t-1", "user_id": "123456789", "asset": "USDT",
                                                   "amount": "1.25", "comment": "Задание #1"})

    def test_stars(self):
        self.mock.reply({"json": {"ok": True, "repeated": False, "price": "1.58", "order": {"id": "7", "status": "processing"},
                                  "orders": [{"id": "7"}]}})
        self.assertEqual(self.client.get_stars_price(100, "alex")["price"], "1.58")
        self.assertEqual((self.mock.last()["path"], self.mock.last()["query"]),
                         ("/api/merchant/v1/stars/price", {"stars": "100", "username": "alex"}))
        o = self.client.buy_stars("order-1", "@alex", 100, max_price="1.60")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/v1/stars")
        self.assertEqual(self.mock.last()["body"], {"spend_id": "order-1", "username": "@alex", "stars": 100, "max_price": "1.60"})
        self.assertEqual(o["order"]["status"], "processing")
        self.assertEqual(self.client.get_stars_order(7)["id"], "7")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/v1/stars/7")
        self.assertEqual(len(self.client.list_stars_orders(spend_id="order-1")), 1)
        self.assertEqual(self.mock.last()["query"], {"spend_id": "order-1"})

    def test_refunds(self):
        self.mock.reply({"json": {"ok": True, "repeated": True, "refund": {"refundId": "r1"}, "refunds": [],
                                  "refundedTotal": "40", "refundable": "61.26", "invoice": invoice_fixture()}})
        r = self.client.refund("PRbtixbbdeoy", "order-1024-r1", amount="40", reason="Out of stock")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/v1/invoices/PRbtixbbdeoy/refund")
        self.assertEqual(self.mock.last()["body"], {"refund_id": "order-1024-r1", "amount": "40", "reason": "Out of stock"})
        self.assertTrue(r["repeated"])
        self.client.refund("PRbtixbbdeoy", "full")
        self.assertEqual(self.mock.last()["body"], {"refund_id": "full"})
        self.assertEqual(self.client.list_refunds("PRbtixbbdeoy")["refundedTotal"], "40")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/v1/invoices/PRbtixbbdeoy/refunds")

    def test_subscriptions(self):
        def reply(r):
            if r["path"].startswith("/api/merchant/v1/plans"):
                return {"json": {"ok": True, "repeated": False, "plans": [{"code": "SBk3"}],
                                 "plan": {"code": "SBk3", "active": not r["path"].endswith("/disable")}}}
            if r["path"] == "/api/merchant/v1/subscriptions":
                active = r["query"].get("user_id") == "111111"
                return {"json": {"ok": True, "active": active, "subscriptions": []}}
            status = "cancelled" if r["path"].endswith("/cancel") else "active"
            return {"json": {"ok": True, "repeated": False, "subscription": {"id": "5021", "status": status}}}
        self.mock.reply(reply)

        created = self.client.create_plan("VIP", "USDT", "9.99", 30, trial_days=3, plan_id="vip-monthly")
        self.assertEqual(self.mock.last()["body"], {"name": "VIP", "asset": "USDT", "price": "9.99", "period_days": 30,
                                                   "trial_days": 3, "plan_id": "vip-monthly"})
        self.assertEqual(created["plan"]["code"], "SBk3")
        self.assertEqual(self.client.list_plans()[0]["code"], "SBk3")
        self.assertFalse(self.client.disable_plan("SBk3")["active"])
        self.assertEqual(self.mock.last()["path"], "/api/merchant/v1/plans/SBk3/disable")
        self.assertTrue(self.client.enable_plan("SBk3")["active"])

        self.client.list_subscriptions(user_id=111111, plan="SBk3", status="active", limit=10)
        self.assertEqual(self.mock.last()["query"], {"user_id": "111111", "plan": "SBk3", "status": "active", "limit": "10"})
        self.assertTrue(self.client.has_access(111111))
        self.assertFalse(self.client.has_access("222222", plan="SBk3"))
        self.assertEqual(self.client.get_subscription(5021)["id"], "5021")
        self.assertEqual(self.client.cancel_subscription("5021")["subscription"]["status"], "cancelled")
        self.assertEqual(self.mock.last()["path"], "/api/merchant/v1/subscriptions/5021/cancel")

    def test_error_old_invoice_route(self):
        self.mock.reply({"status": 401, "json": {"ok": False, "error": "неизвестный ключ"}})
        with self.assertRaises(OroPayError) as cm:
            self.client.get_invoice("PRx")
        self.assertEqual((cm.exception.status, cm.exception.code, cm.exception.message), (401, None, "неизвестный ключ"))

    def test_error_v1_code_and_extra_fields(self):
        self.mock.reply({"status": 403, "json": {"ok": False, "code": "DAILY_LIMIT_EXCEEDED", "error": "limit",
                                                 "limitUsd": 500, "spentUsd": 498.1, "leftUsd": 1.9}})
        with self.assertRaises(OroPayError) as cm:
            self.client.transfer("x", "1234", "USDT", "5")
        self.assertEqual(cm.exception.status, 403)
        self.assertEqual(cm.exception.code, "DAILY_LIMIT_EXCEEDED")
        self.assertEqual(cm.exception.data["leftUsd"], 1.9)

    def test_error_429_html_network_timeout(self):
        self.mock.reply({"status": 429, "json": {"error": "Слишком часто. Магазину положено не больше 120 запросов в минуту."}})
        with self.assertRaises(OroPayError) as cm:
            self.client.list_invoices()
        self.assertEqual((cm.exception.status, cm.exception.code), (429, None))

        self.mock.reply({"status": 403, "text": "error code: 1010"})
        with self.assertRaises(OroPayError) as cm:
            self.client.get_balance()
        self.assertEqual(cm.exception.message, "HTTP 403: error code: 1010")

        self.mock.reply({"drop": True})
        with self.assertRaises(OroPayError) as cm:
            self.client.get_balance()
        self.assertEqual((cm.exception.status, cm.exception.code), (0, "NETWORK_ERROR"))

        self.mock.reply({"delay": 0.5, "json": {"ok": True}})
        slow = OroPay(api_key=KEY, base_url=self.mock.base_url, timeout=0.1)
        with self.assertRaises(OroPayError) as cm:
            slow.get_balance()
        self.assertEqual((cm.exception.status, cm.exception.code), (0, "TIMEOUT"))

        dead = OroPay(api_key=KEY, base_url="http://127.0.0.1:9/api/merchant", timeout=2)
        with self.assertRaises(OroPayError) as cm:
            dead.get_balance()
        self.assertEqual(cm.exception.code, "NETWORK_ERROR")


if __name__ == "__main__":
    unittest.main()
