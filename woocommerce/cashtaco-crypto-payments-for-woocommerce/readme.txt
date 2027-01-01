=== CashTaco Crypto Payments for WooCommerce ===
Contributors: oropay
Tags: crypto, usdt, usdc, payment gateway, woocommerce
Requires at least: 6.8
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Accept USDT, USDC, ETH, TON and other coins in WooCommerce. Buyers pay from any wallet or exchange, orders are marked as paid automatically.

== Description ==

CashTaco adds crypto payments to your WooCommerce shop. Payments are processed by the crypto payment service at [oropay.app](https://oropay.app). The team of that service makes this plugin, and you need an account there.

The plugin accepts crypto only: no payment cards and no bank transfers.

**How it works**

1. The buyer chooses crypto at checkout and places the order.
2. The OroPay payment page opens: address, exact amount, QR code and a timer. The buyer pays from any wallet or exchange and does not need an OroPay account.
3. The order becomes "Processing" as soon as the payment arrives, and the buyer returns to your shop.

**What you get**

* Coins: USDT (TRON, BNB Chain, Ethereum, TON), USDC, ETH, SOL, TON, TRX, BNB, LTC, and BTC for orders from about $70. The payment page always shows the current list.
* Prices stay in your shop currency: USD, EUR, RUB or UAH. The amount in crypto is calculated at the moment of payment.
* Works with the block checkout and with the classic one, and with the new order tables (HPOS).
* Test mode: go through the whole purchase without real money. While it is on, only shop managers see this payment method.
* The API key of a new shop can only create and read invoices. It cannot withdraw your money.

**Fees**

OroPay takes a percentage of each paid invoice. The current fee and the offer for new shops are on [oropay.app/business](https://oropay.app/business/en). The plugin itself is free, all its features are open.

**Reliable by design**

An order is marked as paid only after the plugin has asked OroPay about the invoice with your key. A forged notification cannot close an order. If a notification from OroPay does not reach your site, the plugin finds the payment by its own scheduled checks.

== External services ==

The plugin connects your shop to the OroPay service (https://oropay.app). Without it crypto payments are not possible.

* When a buyer places an order and pays with crypto, the plugin sends to `https://oropay.app/api/merchant`: the amount and currency, the order number, the name of your shop, the language of the site, the address of the "order received" page (it contains the order key) and the address for payment notifications. The name, email, postal address of the buyer and the list of goods are not sent.
* When the payment status is checked (a notification, the return of the buyer, a scheduled check, a manual check), the plugin sends the invoice code.
* When you save the settings, the plugin checks your API key with one request.
* The buyer is redirected to the payment page `https://oropay.app/pay/...`, where the OroPay terms apply.

All requests to the API carry the API key of your shop. Nothing is sent until you enter the key.

[Terms of use](https://oropay.app/terms?lang=en) · [Privacy policy](https://oropay.app/privacy?lang=en)

== Installation ==

1. Install and activate the plugin. WooCommerce must be active.
2. Create a shop on [oropay.app/business](https://oropay.app/business/en) (email is enough) and copy its API key. It starts with `cxc_` and is shown once.
3. Open WooCommerce → Settings → Payments → CashTaco, paste the key and save. The plugin tells you right away whether the key works.
4. Make a test purchase: test mode is on by default. Then turn it off, and your customers will see the payment method.

You do not need to set up notifications (webhooks): the plugin does it for every invoice.

== Frequently Asked Questions ==

= Does the buyer need an OroPay account? =

No. The buyer transfers crypto from any wallet or exchange. Those who use OroPay in Telegram can also pay from their balance there.

= Which currencies can my shop use? =

USD, EUR, RUB and UAH. With another shop currency the payment method is hidden, and the settings page tells you why.

= In which coin do I receive the money? =

In the coin the buyer paid with. It appears on your OroPay balance, where you can swap it or withdraw it to your own wallet.

= The buyer paid late. What happens? =

An invoice is valid for one hour. A transfer sent in the last minutes is still accepted when it arrives, and the plugin keeps checking for several hours. If WooCommerce has already cancelled the order, it becomes "Processing" again.

= What if the order was changed after the invoice was created? =

The order goes "On hold" with a note, so that you compare the amounts before shipping. If the buyer opens the payment again, a new invoice for the new amount is created.

= How do I make a refund? =

Refunds are made in OroPay, not from the WooCommerce order: a key stored on your site should not be able to send money.

= The payment does not show up in the order =

Open the order, choose "Check the payment in OroPay" in the order actions and run it. The answer appears in the order notes. If it does not help, turn on the log in the plugin settings and write to support@oropay.app.

== Screenshots ==

1. The block checkout.
2. The payment page (a test invoice).
3. Plugin settings.

== Changelog ==

= 1.1.0 =
* The plugin has a new name: CashTaco Crypto Payments for WooCommerce.

= 1.0.2 =
* The description says who makes the plugin and that it accepts crypto only.

= 1.0.1 =
* The payment method is enabled from the start: paste the key, save, and make a test order.
* The texts name only the coins that can be sent to an address.

= 1.0.0 =
* First version.
