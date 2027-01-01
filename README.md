# OroPay SDK

Accept crypto in a Telegram bot or on a website: invoices, signed webhooks, subscriptions, payouts and refunds. Buyers pay from any wallet or exchange and don't need an account.

```bash
npm i oropay          # Node.js 18+, TypeScript types, zero dependencies
pip install oropay    # Python 3.8+, standard library only
```

```js
import { OroPay } from "oropay";

const oropay = new OroPay({ apiKey: process.env.OROPAY_API_KEY });
const invoice = await oropay.createInvoice({ amount: "5.00", currency: "USD", orderId: "order-1001", test: true });
console.log(invoice.checkoutUrl); // open it and press "Pay (test)" — no real money moves
```

**Need a whole shop, not just payments?** [telegram-shop-bot](https://github.com/oropay-app/telegram-shop-bot) is a ready-made Telegram bot built on this library: catalog, orders, delivery in the chat, payments in Stars and crypto.

| Folder | What's inside |
|---|---|
| [`js/`](js) | npm package `oropay` |
| [`python/`](python) | PyPI package `oropay` |
| [`examples/`](examples) | aiogram 3 bot, grammY bot, Express website, PHP |
| [`woocommerce/`](woocommerce) | CashTaco: accept crypto through OroPay in WooCommerce (GPL-2.0-or-later) |

**Docs:** [oropay.app/merchant/en](https://oropay.app/merchant/en) · **Step-by-step guides:** [Telegram bot](https://oropay.app/guides/accept-usdt-telegram-bot), [WooCommerce](https://oropay.app/guides/woocommerce-usdt-payments), [Stars or crypto?](https://oropay.app/guides/telegram-stars-vs-crypto) · **Support:** support@oropay.app

**Fees:** 0% for the first 30 days, then 0.75% per paid invoice. No monthly fee.

Selling digital goods inside Telegram? Telegram's rules require Stars for those — see [the guide](https://oropay.app/guides/telegram-stars-vs-crypto) before you choose.

## License

MIT for the libraries and examples, GPL-2.0-or-later for the WooCommerce plugin.
