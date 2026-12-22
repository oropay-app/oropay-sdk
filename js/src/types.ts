/**
 * Types of the OroPay Merchant API, as returned by the server.
 *
 * Money amounts are always strings ("100.00", "0.0625") so no precision is
 * lost. Dates are ISO 8601 strings in UTC. Field names are exactly what the
 * API sends (camelCase).
 */

/* ───────────────────────── shared ───────────────────────── */

/** A money amount. Strings are recommended: `"9.99"`. Numbers are converted with `String()`. */
export type Amount = string | number;

/** Fiat currency of an invoice. */
export type FiatCurrency = "USD" | "EUR" | "RUB" | "UAH";

/** Who pays the fee: `SHOP` — deducted from the payment, `BUYER` — added on top of the invoice. */
export type FeeMode = "SHOP" | "BUYER";

/** `telegram` — OroPay wallet in Telegram; `address` — transfer to an address from any wallet or exchange. */
export type PaymentMethod = "telegram" | "address";

/** Asset for cheques and transfers. `GRAM` and `TON` are the same coin (responses say `GRAM`). */
export type Asset = "USDT" | "USDC" | "GRAM" | "TON" | "TRX" | "BTC" | "ETH" | "LTC" | "BNB" | "SOL" | "XRP" | (string & {});

/** Network of a balance row. */
export type Network = "TRON" | "TON" | "EVM" | "BSC" | "LTC" | "BTC" | "SOL" | "XRP" | (string & {});

/* ───────────────────────── invoices ───────────────────────── */

export type InvoiceStatus = "PENDING" | "PAID" | "EXPIRED" | "CANCELLED";

/** Invoice object (`POST /invoice`, `GET /invoice/{code}`, webhooks). */
export interface Invoice {
  /** Invoice code, `PR` + 10 characters. All other methods take it. */
  code: string;
  /** A PENDING invoice whose hour has passed is reported as EXPIRED right away. */
  status: InvoiceStatus;
  orderId: string | null;
  description: string | null;
  /** Order amount — the fee is calculated from it. */
  amount: string;
  /** What the buyer pays, in `currency`. */
  charged: string;
  currency: FiatCurrency | (string & {});
  feeMode: FeeMode;
  /**
   * Fee percent fixed at creation, e.g. `"0.75"`. New shops have a welcome
   * offer (0% for 30 days, 60 with a promo code) — then it is `"0"`.
   * Never hard-code the percent: read it from the invoice.
   */
  feePercent: string;
  feeAmount: string;
  /** Coin, network and amount actually paid. `null` until paid (and for test invoices). */
  paidToken: string | null;
  paidChain: string | null;
  paidAmount: string | null;
  createdAt: string;
  /** Invoices live 1 hour. */
  expiresAt: string;
  paidAt: string | null;
  /** Link to pay inside the OroPay Telegram bot — for bots and chats. */
  payUrl: string;
  /** Hosted checkout page — for websites: amount, QR, any wallet, return to `returnUrl`. */
  checkoutUrl: string;
  /** Return URL set on this invoice, or `null` (then the shop default applies). */
  returnUrl: string | null;
  /** Allowed payment methods. */
  paymentMethods: PaymentMethod[];
  /** `true` for test invoices. Never ship goods for a test payment in production. */
  test: boolean;
}

export interface CreateInvoiceParams {
  /** Order amount, > 0, at most 2 decimals: `"100.00"`. */
  amount: Amount;
  /** Default `USD`. */
  currency?: FiatCurrency;
  /**
   * Your order number — the idempotency key (up to 128 chars). Repeating the
   * call with the same orderId, amount and currency returns the same invoice;
   * a different amount, or an expired/cancelled invoice → 409. Without it every
   * call creates a new invoice. Generate it once and store it — do not create
   * a fresh one on retry.
   */
  orderId?: string;
  /** Shown to the buyer, up to 512 chars. */
  description?: string;
  /** Default — the app setting. */
  feeMode?: FeeMode;
  /** Webhook URL for this invoice (https, public host). Default — the app webhook URL. */
  callbackUrl?: string;
  /** Where to send the buyer after payment: `https://your.site/...` or `https://t.me/your_bot?start=...`. */
  returnUrl?: string;
  /** Default — both. `["address"]` hides the Telegram bot from the buyer. */
  paymentMethods?: PaymentMethod[];
  /** Test invoice: no real money; pay it with the "Pay (test)" button on `checkoutUrl`. */
  test?: boolean;
}

export interface ListInvoicesParams {
  /** 1–100, default 20. */
  limit?: number;
  /** Filter by the stored status (an expired invoice may still be stored as PENDING). */
  status?: InvoiceStatus;
  /** `nextCursor` from the previous page. */
  cursor?: string;
}

export interface InvoiceList {
  invoices: Invoice[];
  /** Pass to `cursor` for the next page; `null` — no more pages. */
  nextCursor: string | null;
}

/** A network for paying an invoice to an address (`GET /networks`). */
export interface AddressNetwork {
  /** Network key for `createAddressPayment`, e.g. `TRON:USDT`, `BSC:USDT`, `TON:TON`. */
  network: string;
  /** Human label, e.g. `USDT · TRC-20`. */
  label: string;
  coin: string;
  /** Minimum invoice amount in USD for this network. */
  minUsd: number;
  /** How long the address and amount stay valid, minutes. */
  ttlMin: number;
}

export type AddressPaymentStatus = "waiting" | "expired" | "paid" | "cancelled";

/** Address + exact amount for paying an invoice from any wallet. */
export interface AddressPayment {
  code: string;
  status: AddressPaymentStatus;
  network: string;
  label: string;
  coin: string;
  /** Where to send. */
  address: string;
  /** Send EXACTLY this amount — the payment is matched by it. */
  payAmount: string;
  /** Invoice amount in the coin (without the network surcharge and unique tag). */
  amount: string;
  /** Network surcharge in the coin. */
  surcharge: string;
  createdAt: string;
  /** Wait for the transfer until this time. */
  expiresAt: string;
  /** Server time of the response. */
  now: string;
  /** QR image URL. The API returns a site-relative path; the SDK makes it absolute. */
  qr: string;
}

/* ───────────────────────── payouts ───────────────────────── */

export interface BalanceRow {
  asset: string;
  network: string;
  /** Rounded down to the coin precision — can be paid out as is. */
  available: string;
}

export interface Balance {
  balances: BalanceRow[];
  payouts: {
    /** Payouts really work: the switch is on and the key has the `payouts` scope. */
    enabled: boolean;
    scopes: string[];
    dailyLimitUsd: number;
    dailySpentUsd: number;
    dailyLeftUsd: number;
    maxPayoutUsd: number;
  };
}

export type ChequeStatus = "ACTIVE" | "CLAIMED" | "CANCELLED" | "EXPIRED";

export interface Cheque {
  id: string;
  code: string;
  spendId: string | null;
  asset: string;
  network: string;
  /** Amount of one activation. */
  amount: string;
  activations: number;
  claimed: number;
  /** amount × activations. */
  total: string;
  /** Returned to the balance on cancel/expiry. */
  returned: string;
  status: ChequeStatus;
  /** Send this link to the recipient. */
  link: string;
  description: string | null;
  hasPassword: boolean;
  newUsersOnly: boolean;
  channel: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreateChequeParams {
  /** Your unique operation id (1–64 printable ASCII, no spaces). Same id + same data → same cheque. */
  spendId: string;
  asset: Asset;
  /** Amount of ONE activation, not more precise than the coin. */
  amount: Amount;
  /** 1–1000, default 1. */
  activations?: number;
  /** Needed only if the coin sits in several networks (never for USDT). */
  network?: Network;
  /** Up to 200 chars. */
  description?: string;
  /** 1, 7 or 30. Omitted or 0 — no expiry. */
  expiresInDays?: 0 | 1 | 7 | 30;
  /** Up to 64 chars. */
  password?: string;
  newUsersOnly?: boolean;
  /** `@username` of a public channel/group — only subscribers can claim. */
  channel?: string;
  /** Captcha on claim (multi-cheques only). */
  captcha?: boolean;
}

export interface ListChequesParams {
  status?: ChequeStatus;
  /** 1–100, default 20. */
  count?: number;
  offset?: number;
}

export interface Transfer {
  id: string;
  spendId: string;
  userId: string;
  asset: string;
  network: string;
  amount: string;
  comment: string | null;
  status: "COMPLETED";
  createdAt: string;
}

export interface TransferParams {
  /** Your unique operation id. */
  spendId: string;
  /** Telegram ID of the recipient (4–15 digits). They must have started the OroPay bot. */
  userId: string | number;
  asset: Asset;
  amount: Amount;
  /** Shown to the recipient, up to 200 chars. */
  comment?: string;
  network?: Network;
}

/** Current price of Telegram Stars for the shop; `name` — who will receive them (when `username` was given). */
export interface StarsPrice {
  stars: number;
  /** USDT, taken from the shop balance. */
  price: string;
  asset: "USDT";
  username: string | null;
  name: string | null;
  /** The smallest and the largest order possible right now. */
  min: number;
  max: number;
}

export interface StarsPriceParams {
  stars: number;
  /** Recipient, with or without `@`. */
  username?: string;
}

/** `processing` — on the way; `completed` — delivered; `delayed` — paid, Telegram hasn't confirmed yet; `refunded` — USDT is back on the balance. */
export type StarsOrderStatus = "processing" | "completed" | "delayed" | "refunded";

export interface StarsOrder {
  id: string;
  spendId: string;
  username: string;
  name: string;
  stars: number;
  price: string;
  asset: "USDT";
  status: StarsOrderStatus;
  /** Why it was refunded: `USERNAME_NOT_FOUND`, `PRICE_CHANGED`, `STARS_UNAVAILABLE`, … */
  reason: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface BuyStarsParams {
  /** Your unique operation id: a retry with the same id never pays twice. */
  spendId: string;
  /** Recipient, with or without `@`. A person, not a channel or a bot. */
  username: string;
  /** 50 or more. */
  stars: number;
  /** Do not pay more than this, USDT. Otherwise — `PRICE_CHANGED`. */
  maxPrice?: Amount;
}

export interface ListStarsOrdersParams {
  /** Find one order by your own id. */
  spendId?: string;
  /** 1–100, default 50. */
  limit?: number;
  /** Order id: return orders older than this one. */
  before?: string;
}

export interface Refund {
  id: string;
  refundId: string;
  invoiceCode: string;
  asset: string;
  network: string;
  amount: string;
  reason: string | null;
  createdAt: string;
}

export interface RefundParams {
  /** Your unique refund id — a retry never refunds twice. */
  refundId: string;
  /** Amount in the coin of payment. Omitted — the whole remainder. */
  amount?: Amount;
  /** Shown to the buyer, up to 200 chars. */
  reason?: string;
}

export interface RefundResult {
  repeated: boolean;
  refund: Refund;
  refundedTotal: string;
  refundable: string;
  invoice: Invoice;
}

export interface RefundList {
  refunds: Refund[];
  refundedTotal: string;
  refundable: string;
  invoice: Invoice;
}

/* ───────────────────────── subscriptions ───────────────────────── */

export interface Plan {
  /** Plan code, `SB…`. */
  code: string;
  /** Your `plan_id`, or null. */
  planId: string | null;
  name: string;
  description: string | null;
  asset: "USDT" | "USDC" | (string & {});
  price: string;
  periodDays: number;
  trialDays: number;
  active: boolean;
  /** Subscribe link — give it to the user. */
  link: string;
  createdAt: string;
}

export interface CreatePlanParams {
  /** Up to 64 chars. */
  name: string;
  asset: "USDT" | "USDC";
  /** "0.01"–"100000", at most 4 decimals. */
  price: Amount;
  periodDays: 7 | 30 | 90 | 365;
  /** 0 (default), 3 or 7. */
  trialDays?: 0 | 3 | 7;
  /** Up to 256 chars. */
  description?: string;
  /** Your plan id — idempotency key. */
  planId?: string;
}

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "cancelled" | "expired";

export interface Subscription {
  id: string;
  status: SubscriptionStatus;
  /** Has paid access right now. */
  active: boolean;
  /** Telegram ID of the subscriber. */
  userId: string;
  plan: { code: string; name: string } | null;
  asset: string;
  price: string;
  periodDays: number;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  /** `null` for cancelled and expired subscriptions. */
  nextChargeAt: string | null;
  failedAttempts: number;
  cancelledAt: string | null;
  cancelledBy: "user" | "merchant" | null;
  expiredAt: string | null;
  createdAt: string;
}

export interface ListSubscriptionsParams {
  /** Telegram ID. With it, the response has a top-level `active`. */
  userId?: string | number;
  /** Plan code `SB…`. */
  plan?: string;
  status?: SubscriptionStatus;
  /** 1–100, default 50. */
  limit?: number;
  offset?: number;
}

export interface SubscriptionList {
  /** Only when `userId` was passed: does this person have access by any subscription of the shop. */
  active?: boolean;
  subscriptions: Subscription[];
}

/* ───────────────────────── webhooks ───────────────────────── */

export interface InvoicePaidEvent {
  event: "invoice.paid";
  invoice: Invoice;
}

export interface InvoiceRefundedEvent {
  event: "invoice.refunded";
  refund: Refund;
  refundedTotal: string;
  refundable: string;
  invoice: Invoice;
}

export interface SubscriptionCharge {
  id: string;
  asset: string;
  network: string;
  amount: string;
  fee: string;
  merchantAmount: string;
  periodStart: string;
  periodEnd: string;
}

export type SubscriptionEventName =
  | "subscription.created"
  | "subscription.renewed"
  | "subscription.past_due"
  | "subscription.expired"
  | "subscription.cancelled"
  | "subscription.resumed";

export interface SubscriptionEvent {
  /** Event id `evt_…` — the same on redelivery; dedupe by it. */
  id: string;
  event: SubscriptionEventName;
  subscription: Subscription;
  /** Present on `subscription.renewed` and on `subscription.created` without a trial. */
  charge?: SubscriptionCharge;
  createdAt: string;
}

/** The final result of a Stars order bought via API. */
export interface StarsOrderEvent {
  event: "stars.completed" | "stars.refunded";
  order: StarsOrder;
}

/** "Send test webhook" button in the shop dashboard. No money behind it. */
export interface TestEvent {
  event: "test";
  test: true;
  id: string;
  app: { id: string; name: string };
  createdAt: string;
  message: string;
}

export type WebhookEvent = InvoicePaidEvent | InvoiceRefundedEvent | SubscriptionEvent | StarsOrderEvent | TestEvent;
