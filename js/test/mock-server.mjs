// Локальный мок OroPay API: записывает запросы и отвечает заданным JSON.
// Local OroPay API mock: records requests and replies with scripted JSON. No network.
import http from "node:http";

export async function startMock() {
  const requests = [];
  let handler = () => ({ status: 200, json: { ok: true } });
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url, "http://127.0.0.1");
      const rec = {
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        raw,
        body: raw ? JSON.parse(raw) : undefined,
      };
      requests.push(rec);
      const r = await handler(rec);
      if (r.delayMs) await new Promise((ok) => setTimeout(ok, r.delayMs));
      if (r.destroy) { req.socket.destroy(); return; }
      res.writeHead(r.status ?? 200, { "content-type": r.text !== undefined ? "text/html" : "application/json" });
      res.end(r.text !== undefined ? r.text : JSON.stringify(r.json));
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/api/merchant`,
    requests,
    reply(fn) { handler = typeof fn === "function" ? fn : () => fn; },
    last() { return requests[requests.length - 1]; },
    close() { return new Promise((ok) => server.close(ok)); },
  };
}

/** Invoice exactly as the server builds it (merchantService.видДляМагазина). */
export function invoiceFixture(over = {}) {
  return {
    code: "PRbtixbbdeoy",
    status: "PENDING",
    orderId: "order-1024",
    description: "Pro, 1 month",
    amount: "100.00",
    charged: "100.00",
    currency: "USD",
    feeMode: "SHOP",
    feePercent: "0",
    feeAmount: "0.00",
    paidToken: null,
    paidChain: null,
    paidAmount: null,
    createdAt: "2026-09-25T12:00:00.000Z",
    expiresAt: "2026-09-25T13:00:00.000Z",
    paidAt: null,
    payUrl: "https://t.me/OroPayBot?start=pay_PRbtixbbdeoy",
    checkoutUrl: "https://oropay.app/pay/PRbtixbbdeoy",
    returnUrl: null,
    paymentMethods: ["address", "telegram"],
    test: false,
    ...over,
  };
}
