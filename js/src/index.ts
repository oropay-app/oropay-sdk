/**
 * oropay — client for the OroPay Merchant API (https://oropay.app/merchant).
 *
 * Zero dependencies, Node.js 18+ (global fetch). MIT License.
 *
 *   import { OroPay, verifyWebhook } from "oropay";
 *   const oropay = new OroPay({ apiKey: process.env.OROPAY_API_KEY! });
 *   const invoice = await oropay.createInvoice({ amount: "5.00", orderId: "order-1" });
 *   // send the buyer to invoice.payUrl (Telegram) or invoice.checkoutUrl (website)
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  Amount, Invoice, CreateInvoiceParams, ListInvoicesParams, InvoiceList,
  AddressNetwork, AddressPayment,
  Balance, Cheque, CreateChequeParams, ListChequesParams, Transfer, TransferParams,
  StarsPrice, StarsPriceParams, StarsOrder, BuyStarsParams, ListStarsOrdersParams,
  RefundParams, RefundResult, RefundList,
  Plan, CreatePlanParams, Subscription, ListSubscriptionsParams, SubscriptionList,
  WebhookEvent,
} from "./types.js";

export type {
  Amount, FiatCurrency, FeeMode, PaymentMethod, Asset, Network,
  InvoiceStatus, Invoice, CreateInvoiceParams, ListInvoicesParams, InvoiceList,
  AddressNetwork, AddressPaymentStatus, AddressPayment,
  BalanceRow, Balance, ChequeStatus, Cheque, CreateChequeParams, ListChequesParams,
  Transfer, TransferParams,
  StarsPrice, StarsPriceParams, StarsOrderStatus, StarsOrder, BuyStarsParams, ListStarsOrdersParams,
  Refund, RefundParams, RefundResult, RefundList,
  Plan, CreatePlanParams, SubscriptionStatus, Subscription, ListSubscriptionsParams, SubscriptionList,
  InvoicePaidEvent, InvoiceRefundedEvent, SubscriptionCharge, SubscriptionEventName, SubscriptionEvent,
  StarsOrderEvent, TestEvent, WebhookEvent,
} from "./types.js";

export const VERSION = "0.2.0";
export const DEFAULT_BASE_URL = "https://oropay.app/api/merchant";

/* ───────────────────────── errors ───────────────────────── */

/**
 * Any failed API call. `status` — HTTP status (0 — no response: network error
 * or timeout). `code` — stable machine code of `/v1/...` methods
 * (`DAILY_LIMIT_EXCEEDED`, `SPEND_ID_CONFLICT`, …), `TIMEOUT`/`NETWORK_ERROR`
 * for transport failures, or `null` (old invoice methods return only text).
 * `data` — the full response body (extra fields like `leftUsd`, `available`).
 */
export class OroPayError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly data: any;

  constructor(message: string, status: number, code: string | null = null, data: any = null) {
    super(message);
    this.name = "OroPayError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export type WebhookFailure =
  | "MISSING_SIGNATURE"
  | "MISSING_TIMESTAMP"
  | "INVALID_TIMESTAMP"
  | "INVALID_SIGNATURE"
  | "STALE_TIMESTAMP"
  | "INVALID_BODY";

/** Webhook did not pass verification. Respond 4xx and do nothing. */
export class WebhookVerificationError extends Error {
  readonly reason: WebhookFailure;

  constructor(reason: WebhookFailure, message: string) {
    super(message);
    this.name = "WebhookVerificationError";
    this.reason = reason;
  }
}

/* ───────────────────────── client ───────────────────────── */

/** Minimal fetch signature, so any compatible implementation can be injected. */
export type FetchLike = (url: string, init: {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export interface OroPayOptions {
  /** API key `cxc_…` from the shop dashboard. Keep it on the server only. */
  apiKey: string;
  /** Default `https://oropay.app/api/merchant`. */
  baseUrl?: string;
  /** Per-request timeout, ms. Default 30000. */
  timeoutMs?: number;
  /** Custom fetch (tests, proxies). Default — global fetch. */
  fetch?: FetchLike;
  /** Default `oropay-node/<version>`. */
  userAgent?: string;
}

type Query = Record<string, string | number | boolean | undefined | null>;

/** Drops undefined/null so they are not sent as "undefined". */
function compact<T extends Record<string, any>>(o: T): Partial<T> {
  const out: any = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

function str(v: Amount | undefined): string | undefined {
  return v === undefined || v === null ? undefined : String(v);
}

function seg(v: string | number, what: string): string {
  const s = String(v ?? "").trim();
  if (!s) throw new TypeError(`oropay: ${what} is required`);
  return encodeURIComponent(s);
}

function withoutOk<T>(data: any): T {
  const { ok: _ok, ...rest } = data;
  return rest as T;
}

export class OroPay {
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly userAgent: string;

  constructor(options: OroPayOptions) {
    if (!options || typeof options.apiKey !== "string" || options.apiKey.trim() === "") {
      throw new TypeError("oropay: apiKey is required (cxc_… from the shop dashboard)");
    }
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 30_000;
    const f = options.fetch ?? (globalThis as any).fetch;
    if (typeof f !== "function") throw new TypeError("oropay: global fetch is missing — use Node.js 18+ or pass options.fetch");
    this.fetchImpl = f;
    this.userAgent = options.userAgent || `oropay-node/${VERSION}`;
  }

  /** Low-level call. Returns the parsed JSON body or throws OroPayError. */
  async request<T = any>(method: string, path: string, opts: { query?: Query; body?: Record<string, any> } = {}): Promise<T> {
    let url = this.baseUrl + path;
    if (opts.query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.query)) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
      const s = qs.toString();
      if (s) url += "?" + s;
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(compact(opts.body));
    }

    let res: { status: number; ok: boolean; text(): Promise<string> };
    let text: string;
    try {
      res = await this.fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(this.timeoutMs) });
      text = await res.text();
    } catch (err: any) {
      const timeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      throw new OroPayError(
        timeout ? `OroPay did not answer in ${this.timeoutMs} ms` : `Network error: ${err?.cause?.message || err?.message || err}`,
        0, timeout ? "TIMEOUT" : "NETWORK_ERROR", null,
      );
    }

    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok || data === null || typeof data !== "object" || data.ok === false) {
      const message = data && typeof data.error === "string"
        ? data.error
        : `HTTP ${res.status}${text ? ": " + text.slice(0, 200) : ""}`;
      throw new OroPayError(message, res.status, data && typeof data.code === "string" ? data.code : null, data ?? text);
    }
    return data as T;
  }

  /* ───────────── invoices ───────────── */

  /** Create an invoice. Send the buyer to `payUrl` (Telegram) or `checkoutUrl` (website). */
  async createInvoice(params: CreateInvoiceParams): Promise<Invoice> {
    if (!params || params.amount === undefined || params.amount === null || params.amount === "") {
      throw new TypeError("oropay: amount is required");
    }
    const data = await this.request<{ invoice: Invoice }>("POST", "/invoice", {
      body: {
        amount: str(params.amount),
        currency: params.currency,
        orderId: params.orderId,
        description: params.description,
        feeMode: params.feeMode,
        callbackUrl: params.callbackUrl,
        returnUrl: params.returnUrl,
        paymentMethods: params.paymentMethods,
        test: params.test,
      },
    });
    return data.invoice;
  }

  /** Current state of an invoice (fallback when you have no webhook). */
  async getInvoice(code: string): Promise<Invoice> {
    return (await this.request<{ invoice: Invoice }>("GET", `/invoice/${seg(code, "code")}`)).invoice;
  }

  /** Cancel an unpaid invoice. Cancelling a cancelled one is not an error. */
  async cancelInvoice(code: string): Promise<Invoice> {
    return (await this.request<{ invoice: Invoice }>("POST", `/invoice/${seg(code, "code")}/cancel`)).invoice;
  }

  /** Invoices of the app, newest first, cursor pagination. */
  async listInvoices(params: ListInvoicesParams = {}): Promise<InvoiceList> {
    const data = await this.request<InvoiceList>("GET", "/invoices", { query: { ...params } });
    return { invoices: data.invoices, nextCursor: data.nextCursor ?? null };
  }

  /** Networks available for paying an invoice to an address. */
  async getNetworks(): Promise<AddressNetwork[]> {
    return (await this.request<{ networks: AddressNetwork[] }>("GET", "/networks")).networks;
  }

  /** Address and exact amount to pay the invoice from any wallet (`network` like `TRON:USDT`). */
  async createAddressPayment(code: string, network: string): Promise<AddressPayment> {
    const data = await this.request<{ payment: AddressPayment }>("POST", `/invoice/${seg(code, "code")}/address`, { body: { network } });
    return this.absoluteQr(data.payment);
  }

  /** Address payments of the invoice (waiting and paid). */
  async listAddressPayments(code: string): Promise<AddressPayment[]> {
    const data = await this.request<{ payments: AddressPayment[] }>("GET", `/invoice/${seg(code, "code")}/address`);
    return (data.payments || []).map((p) => this.absoluteQr(p));
  }

  private absoluteQr(p: AddressPayment): AddressPayment {
    if (p && typeof p.qr === "string" && p.qr.startsWith("/")) {
      try { return { ...p, qr: new URL(p.qr, this.baseUrl).toString() }; } catch { /* leave as is */ }
    }
    return p;
  }

  /* ───────────── payouts and refunds ───────────── */

  /** Balances of the shop owner and the payout limits. Any valid key. */
  async getBalance(): Promise<Balance> {
    return withoutOk<Balance>(await this.request("GET", "/v1/balance"));
  }

  /** Create a cheque (a claim link). Needs the `payouts` scope and payouts enabled. */
  async createCheque(params: CreateChequeParams): Promise<{ cheque: Cheque; repeated: boolean }> {
    return withoutOk(await this.request("POST", "/v1/cheques", {
      body: {
        spend_id: params.spendId,
        asset: params.asset,
        amount: str(params.amount),
        activations: params.activations,
        network: params.network,
        description: params.description,
        expires_in_days: params.expiresInDays,
        password: params.password,
        new_users_only: params.newUsersOnly,
        channel: params.channel,
        captcha: params.captcha,
      },
    }));
  }

  /** Cheques created by this app via API, newest first. */
  async listCheques(params: ListChequesParams = {}): Promise<Cheque[]> {
    return (await this.request<{ cheques: Cheque[] }>("GET", "/v1/cheques", { query: { ...params } })).cheques;
  }

  /** Cancel a cheque by id or code (`CQ…`); unclaimed activations return to the balance. */
  async cancelCheque(idOrCode: string | number): Promise<{ cheque: Cheque; repeated: boolean }> {
    return withoutOk(await this.request("DELETE", `/v1/cheques/${seg(idOrCode, "cheque id")}`));
  }

  /** Instant internal transfer to an OroPay user by Telegram ID. */
  async transfer(params: TransferParams): Promise<{ transfer: Transfer; repeated: boolean }> {
    return withoutOk(await this.request("POST", "/v1/transfers", {
      body: {
        spend_id: params.spendId,
        user_id: params.userId === undefined ? undefined : String(params.userId),
        asset: params.asset,
        amount: str(params.amount),
        comment: params.comment,
        network: params.network,
      },
    }));
  }

  /** Price of Telegram Stars for the shop right now; with `username` — also the recipient's name. */
  async getStarsPrice(params: StarsPriceParams): Promise<StarsPrice> {
    return withoutOk<StarsPrice>(await this.request("GET", "/v1/stars/price", { query: { ...params } }));
  }

  /** Buy Telegram Stars for any @username with USDT from the shop balance. The result comes as a `stars.*` webhook. */
  async buyStars(params: BuyStarsParams): Promise<{ order: StarsOrder; repeated: boolean }> {
    return withoutOk(await this.request("POST", "/v1/stars", {
      body: { spend_id: params.spendId, username: params.username, stars: params.stars, max_price: str(params.maxPrice) },
    }));
  }

  /** One Stars order by its id. */
  async getStarsOrder(id: string | number): Promise<StarsOrder> {
    return (await this.request<{ order: StarsOrder }>("GET", `/v1/stars/${seg(id, "order id")}`)).order;
  }

  /** Stars orders of the app, newest first; `spendId` finds one by your own id. */
  async listStarsOrders(params: ListStarsOrdersParams = {}): Promise<StarsOrder[]> {
    return (await this.request<{ orders: StarsOrder[] }>("GET", "/v1/stars", {
      query: { spend_id: params.spendId, limit: params.limit, before: params.before },
    })).orders;
  }

  /** Refund a paid invoice, fully (no amount) or partially. Needs payouts enabled in the dashboard. */
  async refund(code: string, params: RefundParams): Promise<RefundResult> {
    return withoutOk<RefundResult>(await this.request("POST", `/v1/invoices/${seg(code, "code")}/refund`, {
      body: { refund_id: params?.refundId, amount: str(params?.amount), reason: params?.reason },
    }));
  }

  /** Refunds of an invoice, refunded total and what is still refundable. */
  async listRefunds(code: string): Promise<RefundList> {
    return withoutOk<RefundList>(await this.request("GET", `/v1/invoices/${seg(code, "code")}/refunds`));
  }

  /* ───────────── subscriptions ───────────── */

  /** All plans of the app (disabled included), newest first. */
  async listPlans(): Promise<Plan[]> {
    return (await this.request<{ plans: Plan[] }>("GET", "/v1/plans")).plans;
  }

  /** Create a plan; give `plan.link` to the user. */
  async createPlan(params: CreatePlanParams): Promise<{ plan: Plan; repeated: boolean }> {
    return withoutOk(await this.request("POST", "/v1/plans", {
      body: {
        name: params.name,
        asset: params.asset,
        price: str(params.price),
        period_days: params.periodDays,
        trial_days: params.trialDays,
        description: params.description,
        plan_id: params.planId,
      },
    }));
  }

  /** Stop accepting new subscribers (existing ones keep renewing). */
  async disablePlan(code: string): Promise<Plan> {
    return (await this.request<{ plan: Plan }>("POST", `/v1/plans/${seg(code, "plan code")}/disable`)).plan;
  }

  async enablePlan(code: string): Promise<Plan> {
    return (await this.request<{ plan: Plan }>("POST", `/v1/plans/${seg(code, "plan code")}/enable`)).plan;
  }

  /** Subscriptions; with `userId` the result has `active` — does this person have access now. */
  async listSubscriptions(params: ListSubscriptionsParams = {}): Promise<SubscriptionList> {
    return withoutOk<SubscriptionList>(await this.request("GET", "/v1/subscriptions", {
      query: { user_id: params.userId, plan: params.plan, status: params.status, limit: params.limit, offset: params.offset },
    }));
  }

  /** Shortcut: does this Telegram user have paid access (optionally — by a given plan code). */
  async hasAccess(userId: string | number, options: { plan?: string } = {}): Promise<boolean> {
    const list = await this.listSubscriptions({ userId, plan: options.plan });
    return list.active === true;
  }

  async getSubscription(id: string | number): Promise<Subscription> {
    return (await this.request<{ subscription: Subscription }>("GET", `/v1/subscriptions/${seg(id, "subscription id")}`)).subscription;
  }

  /** Cancel from the shop side: no more charges, access stays until currentPeriodEnd. */
  async cancelSubscription(id: string | number): Promise<{ subscription: Subscription; repeated: boolean }> {
    return withoutOk(await this.request("POST", `/v1/subscriptions/${seg(id, "subscription id")}/cancel`));
  }
}

/* ───────────────────────── webhooks ───────────────────────── */

/** Request headers: Node's `req.headers`, a Fetch `Headers` object, or a plain object. */
export type HeadersInput =
  | { get(name: string): string | null | undefined }
  | Record<string, string | string[] | undefined>;

function header(headers: HeadersInput, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as any).get === "function") {
    const v = (headers as any).get(name);
    return v == null ? undefined : String(v);
  }
  const h = headers as Record<string, string | string[] | undefined>;
  let v = h[name];
  if (v === undefined) {
    const key = Object.keys(h).find((k) => k.toLowerCase() === name);
    if (key !== undefined) v = h[key];
  }
  if (Array.isArray(v)) v = v[0];
  return v == null ? undefined : String(v);
}

function bytes(rawBody: string | Uint8Array | ArrayBuffer): Buffer {
  if (typeof rawBody === "string") return Buffer.from(rawBody, "utf8");
  if (rawBody instanceof ArrayBuffer) return Buffer.from(new Uint8Array(rawBody));
  if (rawBody instanceof Uint8Array) return Buffer.from(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
  throw new TypeError(
    "oropay: rawBody must be the raw request body (string or Buffer), not a parsed object. " +
    "In Express use express.raw({ type: \"application/json\" }) on the webhook route.",
  );
}

/** HMAC-SHA256 hex of `${timestamp}\n${rawBody}` — exactly how OroPay signs webhooks. */
export function signWebhook(secret: string, timestamp: string | number, rawBody: string | Uint8Array | ArrayBuffer): string {
  return createHmac("sha256", secret).update(String(timestamp) + "\n").update(bytes(rawBody)).digest("hex");
}

export interface VerifyWebhookOptions {
  /** Max allowed difference between x-cxc-timestamp and now, seconds (either direction). Default 300. */
  toleranceSec?: number;
  /** Current time in ms (for tests). Default Date.now(). */
  now?: number;
}

/**
 * Verify an OroPay webhook and return the parsed event.
 *
 * Pass the RAW body exactly as received (string/Buffer), the request headers
 * and your webhook secret (not the API key). Checks the HMAC-SHA256 signature
 * from `x-cxc-signature` with a constant-time compare and rejects timestamps
 * (`x-cxc-timestamp`, Unix ms) older or newer than `toleranceSec`.
 * Throws WebhookVerificationError on any failure.
 *
 * The same event can arrive twice — dedupe by `invoice.code`,
 * `refund.refundId` or the subscription event `id`.
 */
export function verifyWebhook(
  rawBody: string | Uint8Array | ArrayBuffer,
  headers: HeadersInput,
  secret: string,
  options: VerifyWebhookOptions = {},
): WebhookEvent {
  if (typeof secret !== "string" || secret === "") throw new TypeError("oropay: webhook secret is required");
  const body = bytes(rawBody);
  const ts = (header(headers, "x-cxc-timestamp") || "").trim();
  const sig = (header(headers, "x-cxc-signature") || "").trim().toLowerCase();
  if (!ts) throw new WebhookVerificationError("MISSING_TIMESTAMP", "x-cxc-timestamp header is missing");
  if (!sig) throw new WebhookVerificationError("MISSING_SIGNATURE", "x-cxc-signature header is missing");
  if (!/^\d{10,16}$/.test(ts)) throw new WebhookVerificationError("INVALID_TIMESTAMP", "x-cxc-timestamp must be Unix time in milliseconds");

  const expected = Buffer.from(signWebhook(secret, ts, body), "utf8");
  const got = Buffer.from(sig, "utf8");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
    throw new WebhookVerificationError("INVALID_SIGNATURE", "Signature mismatch — wrong secret or the body was modified (use the raw body)");
  }

  const tolerance = options.toleranceSec ?? 300;
  const now = options.now ?? Date.now();
  if (Math.abs(now - Number(ts)) > tolerance * 1000) {
    throw new WebhookVerificationError("STALE_TIMESTAMP", `Webhook timestamp is more than ${tolerance} s away from now — replay or clock skew (sync NTP)`);
  }

  try {
    return JSON.parse(body.toString("utf8")) as WebhookEvent;
  } catch {
    throw new WebhookVerificationError("INVALID_BODY", "Webhook body is not valid JSON");
  }
}

