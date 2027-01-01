<?php
/**
 * Orders and invoices: creating an invoice, learning about the payment, marking the order as paid.
 *
 * The rule: an order is marked as paid only after the plugin itself has read the invoice from
 * the OroPay API with the shop key. A notification, the return of the buyer and the scheduled
 * check are just reasons to ask.
 *
 * @package CashTaco_WC
 */

defined( 'ABSPATH' ) || exit;

/**
 * Links WooCommerce orders with OroPay invoices.
 */
final class CashTaco_WC_Orders {

	const META_TOKEN    = '_cashtaco_token';    // Random part of our order number, one per order.
	const META_ATTEMPT  = '_cashtaco_attempt';  // Number of the invoice for this order.
	const META_CURRENT  = '_cashtaco_code';     // Invoice the buyer was sent to last.
	const META_INVOICES = '_cashtaco_invoices'; // code => what we asked for.
	const META_HANDLED  = '_cashtaco_handled';  // Codes of paid invoices already applied to the order.

	const CHECK_HOOK = 'cashtaco_wc_check_order';

	/**
	 * Hooks.
	 */
	public static function init() {
		add_action( 'woocommerce_api_cashtaco', array( __CLASS__, 'webhook' ) );
		add_action( self::CHECK_HOOK, array( __CLASS__, 'scheduled_check' ), 10, 2 );
		add_action( 'template_redirect', array( __CLASS__, 'buyer_returned' ) );
		add_filter( 'woocommerce_cancel_unpaid_order', array( __CLASS__, 'keep_while_invoice_lives' ), 10, 2 );
		add_filter( 'woocommerce_order_actions', array( __CLASS__, 'add_order_action' ), 10, 2 );
		add_action( 'woocommerce_order_action_cashtaco_check', array( __CLASS__, 'manual_check' ) );
	}

	/* ───────────── creating an invoice ───────────── */

	/**
	 * Returns the address to send the buyer to: the payment page, or the order if it is already paid.
	 *
	 * @param WC_Order          $order   Order.
	 * @param CashTaco_WC_Gateway $gateway Gateway.
	 * @return string|WP_Error
	 */
	public static function start_payment( WC_Order $order, CashTaco_WC_Gateway $gateway ) {
		$asked = array(
			'amount'   => self::amount( $order ),
			'currency' => $order->get_currency(),
			'test'     => $gateway->is_test(),
		);

		$attempt = max( 1, (int) $order->get_meta( self::META_ATTEMPT ) );
		$code    = (string) $order->get_meta( self::META_CURRENT );
		if ( '' !== $code ) {
			// The buyer came back to pay the same order: maybe it is paid already or the invoice still works.
			$invoice = self::sync( $order, $code, $gateway );
			if ( is_wp_error( $invoice ) && 'cashtaco_not_found' !== $invoice->get_error_code() ) {
				return $invoice;
			}
			if ( ! is_wp_error( $invoice ) ) {
				if ( 'PAID' === $invoice['status'] ) {
					return $gateway->get_return_url( $order );
				}
				$known = self::invoices( $order )[ $code ];
				if ( 'PENDING' === $invoice['status'] && $known['expires'] > time() + 5 * MINUTE_IN_SECONDS && array_intersect_key( $known, $asked ) === $asked ) {
					return self::payment_page( $invoice );
				}
			}
			++$attempt;
		}

		$token = (string) $order->get_meta( self::META_TOKEN );
		if ( '' === $token ) {
			// Random, so that a copy of the shop database can never reuse invoices of the live shop.
			$token = strtolower( wp_generate_password( 10, false ) );
			$order->update_meta_data( self::META_TOKEN, $token );
		}

		for ( $try = 0; $try < 3; $try++ ) {
			// The number is saved before the request: if the answer is lost, a retry gets the same invoice.
			$order->update_meta_data( self::META_ATTEMPT, $attempt );
			$order->delete_meta_data( self::META_CURRENT );
			$order->save();

			$invoice = $gateway->api()->create_invoice( self::invoice_params( $order, $gateway, $asked, $token . '-' . $attempt ) );
			if ( is_wp_error( $invoice ) && 'cashtaco_conflict' === $invoice->get_error_code() ) {
				++$attempt; // This number is taken by an expired invoice or by another amount.
				continue;
			}
			break;
		}
		if ( is_wp_error( $invoice ) ) {
			return $invoice;
		}
		if ( ! self::is_code( $invoice['code'] ) || (bool) $invoice['test'] !== $asked['test'] ) {
			return new WP_Error( 'cashtaco_bad_answer', 'OroPay returned an unexpected invoice' );
		}

		$all                     = self::invoices( $order );
		$all[ $invoice['code'] ] = $asked + array( 'expires' => (int) strtotime( (string) $invoice['expiresAt'] ) );
		$order->update_meta_data( self::META_INVOICES, $all );
		$order->update_meta_data( self::META_CURRENT, $invoice['code'] );
		$order->save();
		$order->add_order_note(
			sprintf(
				/* translators: 1: invoice code, 2: amount with currency */
				__( 'CashTaco: invoice %1$s for %2$s created.', 'cashtaco-crypto-payments-for-woocommerce' ),
				$invoice['code'],
				$asked['amount'] . ' ' . $asked['currency']
			) . ( $asked['test'] ? ' ' . __( 'TEST, no real money.', 'cashtaco-crypto-payments-for-woocommerce' ) : '' )
		);

		// If a notification does not get through, the plugin asks by itself. An invoice lives for an hour,
		// but a transfer sent in the last minutes is still accepted later.
		foreach ( array( 10 * MINUTE_IN_SECONDS, 70 * MINUTE_IN_SECONDS, 3 * HOUR_IN_SECONDS, 12 * HOUR_IN_SECONDS ) as $delay ) {
			as_schedule_single_action( time() + $delay, self::CHECK_HOOK, array( $order->get_id(), $invoice['code'] ), 'cashtaco' );
		}
		return self::payment_page( $invoice );
	}

	/**
	 * Request body for a new invoice. No personal data of the buyer is sent.
	 *
	 * @param WC_Order          $order   Order.
	 * @param CashTaco_WC_Gateway $gateway Gateway.
	 * @param array             $asked   Amount, currency and test flag.
	 * @param string            $suffix  Token and attempt.
	 * @return array
	 */
	private static function invoice_params( WC_Order $order, CashTaco_WC_Gateway $gateway, array $asked, $suffix ) {
		$params = $asked + array(
			'orderId'          => 'wc-' . $order->get_id() . '-' . $suffix,
			'description'      => self::cut(
				sprintf(
					/* translators: 1: order number, 2: name of the shop */
					__( 'Order %1$s, %2$s', 'cashtaco-crypto-payments-for-woocommerce' ),
					$order->get_order_number(),
					wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES )
				)
			),
			'customerLanguage' => substr( determine_locale(), 0, 2 ),
		);
		if ( 'address' === $gateway->get_option( 'methods' ) ) {
			$params['paymentMethods'] = array( 'address' );
		}
		// OroPay accepts only public https addresses. Without them the shop still learns about the payment from its own checks.
		$return  = $gateway->get_return_url( $order );
		$webhook = WC()->api_request_url( 'cashtaco' );
		if ( self::is_public( $return ) ) {
			$params['returnUrl'] = $return;
		}
		if ( self::is_public( $webhook ) ) {
			$params['callbackUrl'] = $webhook;
		}
		return $params;
	}

	/* ───────────── learning about the payment ───────────── */

	/**
	 * Notification from OroPay (?wc-api=cashtaco). Used only as a hint which invoice to ask about.
	 */
	public static function webhook() {
		$gateway = self::gateway();
		$raw     = (string) file_get_contents( 'php://input', false, null, 0, 65536 );
		if ( ! $gateway || '' === $raw ) {
			self::answer( 400, 'bad request' );
		}

		$secret = trim( (string) $gateway->get_option( 'webhook_secret' ) );
		if ( '' !== $secret && ! self::signature_ok( $raw, $secret ) ) {
			self::log( 'Notification with a wrong signature rejected', 'warning' );
			self::answer( 401, 'bad signature' );
		}

		$event = json_decode( $raw, true );
		if ( ! is_array( $event ) || ! isset( $event['event'] ) || 'invoice.paid' !== $event['event'] ) {
			self::answer( 200, 'ignored' ); // Test notifications, refunds, subscriptions.
		}
		$code   = isset( $event['invoice']['code'] ) && is_string( $event['invoice']['code'] ) ? $event['invoice']['code'] : '';
		$number = isset( $event['invoice']['orderId'] ) && is_string( $event['invoice']['orderId'] ) ? $event['invoice']['orderId'] : '';
		$order  = preg_match( '/^wc-(\d{1,18})-[a-z0-9]{10}-\d{1,6}$/', $number, $found ) ? wc_get_order( (int) $found[1] ) : null;
		if ( ! self::is_code( $code ) || ! $order instanceof WC_Order || ! isset( self::invoices( $order )[ $code ] ) ) {
			self::answer( 200, 'not our order' ); // The same OroPay shop may be used on another site.
		}

		$invoice = self::sync( $order, $code, $gateway );
		if ( is_wp_error( $invoice ) ) {
			self::log( 'Order ' . $order->get_id() . ': ' . $invoice->get_error_message(), 'error' );
			self::answer( 503, 'try again later' ); // OroPay will repeat the notification.
		}
		self::answer( 200, 'ok' );
	}

	/**
	 * The buyer returned from the payment page: refresh the order before the page is drawn.
	 */
	public static function buyer_returned() {
		if ( ! function_exists( 'is_order_received_page' ) || ! is_order_received_page() ) {
			return;
		}
		$order = wc_get_order( absint( get_query_var( 'order-received' ) ) );
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- A link from the payment page, protected by the order key.
		$key = isset( $_GET['key'] ) ? sanitize_text_field( wp_unslash( $_GET['key'] ) ) : '';
		if ( ! $order instanceof WC_Order || CashTaco_WC_Gateway::ID !== $order->get_payment_method() || ! $order->key_is_valid( $key ) || $order->is_paid() ) {
			return;
		}
		$code = (string) $order->get_meta( self::META_CURRENT );
		// Not more often than once in 5 seconds: the page can be reloaded endlessly.
		if ( '' === $code || get_transient( 'cashtaco_asked_' . $code ) ) {
			return;
		}
		set_transient( 'cashtaco_asked_' . $code, 1, 5 );
		self::sync( $order, $code );
	}

	/**
	 * Scheduled check, in case the notification did not get through.
	 *
	 * @param int    $order_id Order ID.
	 * @param string $code     Invoice code.
	 */
	public static function scheduled_check( $order_id, $code ) {
		$order = wc_get_order( $order_id );
		if ( $order instanceof WC_Order && ! in_array( $code, self::handled( $order ), true ) ) {
			$invoice = self::sync( $order, $code );
			if ( is_wp_error( $invoice ) ) {
				self::log( 'Order ' . $order_id . ': ' . $invoice->get_error_message(), 'error' );
			}
		}
	}

	/**
	 * "Check OroPay payment" in the order actions.
	 *
	 * @param array         $actions Actions.
	 * @param WC_Order|null $order   Order.
	 * @return array
	 */
	public static function add_order_action( $actions, $order = null ) {
		if ( $order instanceof WC_Order && self::invoices( $order ) ) {
			$actions['cashtaco_check'] = __( 'Check the payment in OroPay', 'cashtaco-crypto-payments-for-woocommerce' );
		}
		return $actions;
	}

	/**
	 * Manual check: asks about every invoice of the order and writes the answer to the order notes.
	 *
	 * @param WC_Order $order Order.
	 */
	public static function manual_check( $order ) {
		foreach ( array_keys( self::invoices( $order ) ) as $code ) {
			$invoice = self::sync( $order, $code );
			$order->add_order_note( 'CashTaco: ' . $code . ' — ' . ( is_wp_error( $invoice ) ? $invoice->get_error_message() : $invoice['status'] ) );
		}
	}

	/**
	 * WooCommerce cancels unpaid orders after "Hold stock" minutes. Wait while the invoice can still be paid.
	 *
	 * @param bool     $cancel Whether to cancel.
	 * @param WC_Order $order  Order.
	 * @return bool
	 */
	public static function keep_while_invoice_lives( $cancel, $order ) {
		$all  = self::invoices( $order );
		$code = (string) $order->get_meta( self::META_CURRENT );
		if ( isset( $all[ $code ] ) && $all[ $code ]['expires'] > time() ) {
			return false;
		}
		return $cancel;
	}

	/* ───────────── marking the order as paid ───────────── */

	/**
	 * Reads the invoice from OroPay and applies a payment to the order.
	 *
	 * @param WC_Order               $order   Order.
	 * @param string                 $code    Invoice code, one of the invoices of this order.
	 * @param CashTaco_WC_Gateway|null $gateway Gateway.
	 * @return array|WP_Error
	 */
	private static function sync( WC_Order $order, $code, $gateway = null ) {
		$gateway = $gateway ? $gateway : self::gateway();
		$all     = self::invoices( $order );
		if ( ! $gateway || ! isset( $all[ $code ] ) ) {
			return new WP_Error( 'cashtaco_not_found', 'unknown invoice ' . $code );
		}
		$invoice = $gateway->api()->get_invoice( $code );
		if ( is_wp_error( $invoice ) ) {
			return $invoice;
		}
		self::log( 'Order ' . $order->get_id() . ': invoice ' . $code . ' is ' . $invoice['status'] );

		$ours = 'wc-' . $order->get_id() . '-' . $order->get_meta( self::META_TOKEN ) . '-';
		if ( $invoice['code'] !== $code || ! isset( $invoice['orderId'] ) || 0 !== strpos( (string) $invoice['orderId'], $ours ) ) {
			return new WP_Error( 'cashtaco_bad_answer', 'invoice ' . $code . ' belongs to another order' );
		}
		if ( 'PAID' === $invoice['status'] && ! self::apply_payment( $order, $invoice, $all[ $code ] ) ) {
			return new WP_Error( 'cashtaco_busy', 'the order is being updated by another request' );
		}
		return $invoice;
	}

	/**
	 * Applies a paid invoice to the order exactly once.
	 *
	 * @param WC_Order $order   Order.
	 * @param array    $invoice Invoice from the API.
	 * @param array    $asked   What we asked for when creating it.
	 * @return bool False if another request is doing the same right now.
	 */
	private static function apply_payment( WC_Order $order, array $invoice, array $asked ) {
		$code = $invoice['code'];
		if ( ! self::lock( $order->get_id() ) ) {
			return false;
		}
		try {
			// The notification and the return of the buyer often come at the same second: look at the database, not at a copy in memory.
			$order->read_meta_data( true );
			$handled = self::handled( $order );
			if ( in_array( $code, $handled, true ) ) {
				return true;
			}

			$paid_with = self::paid_with( $invoice );
			$same      = self::same_amount( $invoice['amount'], $asked['amount'] )
				&& $invoice['currency'] === $asked['currency']
				&& (bool) $invoice['test'] === $asked['test']
				&& self::same_amount( $asked['amount'], self::amount( $order ) )
				&& $asked['currency'] === $order->get_currency();

			if ( ! $handled && $order->is_paid() && $order->get_transaction_id() === $code ) {
				// The site stopped halfway last time: the order is paid by this very invoice, only our mark is missing.
				self::log( 'Order ' . $order->get_id() . ': finishing an interrupted update' );
			} elseif ( $handled || $order->is_paid() || $order->has_status( 'refunded' ) ) {
				$order->add_order_note(
					sprintf(
						/* translators: 1: invoice code, 2: what was paid */
						__( 'CashTaco: one more payment for this order — invoice %1$s, %2$s. The order was already closed. Check it and return the money to the buyer if needed.', 'cashtaco-crypto-payments-for-woocommerce' ),
						$code,
						$paid_with
					)
				);
			} elseif ( ! $same ) {
				$order->set_transaction_id( $code );
				$order->update_status(
					'on-hold',
					sprintf(
						/* translators: 1: invoice code, 2: what was paid */
						__( 'CashTaco: invoice %1$s is paid (%2$s), but the order has changed since then. Check the amount before shipping.', 'cashtaco-crypto-payments-for-woocommerce' ),
						$code,
						$paid_with
					)
				);
			} else {
				$order->add_order_note(
					sprintf(
						/* translators: 1: invoice code, 2: what was paid */
						__( 'CashTaco: invoice %1$s is paid, %2$s.', 'cashtaco-crypto-payments-for-woocommerce' ),
						$code,
						$paid_with
					)
				);
				$order->payment_complete( $code );
			}

			$handled[] = $code;
			$order->update_meta_data( self::META_HANDLED, $handled );
			$order->save();
			return true;
		} finally {
			self::unlock( $order->get_id() );
		}
	}

	/**
	 * "10.02 USDT (TRON)" for order notes.
	 *
	 * @param array $invoice Invoice from the API.
	 * @return string
	 */
	private static function paid_with( array $invoice ) {
		if ( ! empty( $invoice['test'] ) ) {
			return __( 'TEST payment, no real money', 'cashtaco-crypto-payments-for-woocommerce' );
		}
		if ( isset( $invoice['paidWith'] ) && 'stars' === $invoice['paidWith'] ) {
			/* translators: %s: number of Telegram Stars */
			return sprintf( __( '%s Telegram Stars, credited to your balance after the hold', 'cashtaco-crypto-payments-for-woocommerce' ), $invoice['paidAmount'] );
		}
		return sanitize_text_field( $invoice['paidAmount'] . ' ' . $invoice['paidToken'] . ' (' . $invoice['paidChain'] . ')' );
	}

	/* ───────────── small things ───────────── */

	/**
	 * Lock for one order: a unique row in the options table, atomic on any database.
	 *
	 * @param int $order_id Order ID.
	 * @return bool
	 */
	private static function lock( $order_id ) {
		global $wpdb;
		$name = 'cashtaco_lock_' . $order_id;
		// phpcs:disable WordPress.DB.DirectDatabaseQuery -- add_option() is not atomic, a lock has to be.
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s AND CAST(option_value AS UNSIGNED) < %d", $name, time() - 60 ) );
		$got = $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %d, 'off')", $name, time() ) );
		// phpcs:enable
		return 1 === (int) $got;
	}

	/**
	 * Releases the lock.
	 *
	 * @param int $order_id Order ID.
	 */
	private static function unlock( $order_id ) {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- See lock().
		$wpdb->delete( $wpdb->options, array( 'option_name' => 'cashtaco_lock_' . $order_id ) );
	}

	/**
	 * Signature: HMAC-SHA256 of "timestamp\nbody", timestamp in milliseconds, not older than 5 minutes.
	 *
	 * @param string $raw    Raw body.
	 * @param string $secret Webhook secret.
	 * @return bool
	 */
	private static function signature_ok( $raw, $secret ) {
		$time = isset( $_SERVER['HTTP_X_CXC_TIMESTAMP'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_CXC_TIMESTAMP'] ) ) : '';
		$sign = isset( $_SERVER['HTTP_X_CXC_SIGNATURE'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_CXC_SIGNATURE'] ) ) : '';
		if ( ! preg_match( '/^\d{10,16}$/', $time ) || abs( microtime( true ) * 1000 - (float) $time ) > 300000 ) {
			return false;
		}
		return hash_equals( hash_hmac( 'sha256', $time . "\n" . $raw, $secret ), strtolower( $sign ) );
	}

	/**
	 * Payment page in the language of the shop.
	 *
	 * @param array $invoice Invoice.
	 * @return string
	 */
	private static function payment_page( array $invoice ) {
		$lang = in_array( substr( determine_locale(), 0, 2 ), array( 'ru', 'uk', 'be', 'kk' ), true ) ? 'ru' : 'en';
		return add_query_arg( 'lang', $lang, CashTaco_WC_API::host() . '/pay/' . rawurlencode( $invoice['code'] ) );
	}

	/**
	 * Amount of the order as OroPay expects it: "12.50".
	 *
	 * @param WC_Order $order Order.
	 * @return string
	 */
	private static function amount( WC_Order $order ) {
		return number_format( (float) $order->get_total(), 2, '.', '' );
	}

	/**
	 * Compares money without float tails.
	 *
	 * @param string $a Amount.
	 * @param string $b Amount.
	 * @return bool
	 */
	private static function same_amount( $a, $b ) {
		return abs( (float) $a - (float) $b ) < 0.005;
	}

	/**
	 * Whether an address can be opened from the internet over https.
	 *
	 * @param string $url Address.
	 * @return bool
	 */
	private static function is_public( $url ) {
		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		return 'https' === wp_parse_url( $url, PHP_URL_SCHEME )
			&& strlen( $url ) <= 512
			&& false !== strpos( $host, '.' )
			&& ! filter_var( trim( $host, '[]' ), FILTER_VALIDATE_IP )
			&& ! preg_match( '/\.(local|localhost|test|internal|example|invalid)$/', $host );
	}

	/**
	 * Shortens the text to what OroPay shows.
	 *
	 * @param string $text Text.
	 * @return string
	 */
	private static function cut( $text ) {
		return function_exists( 'mb_substr' ) ? mb_substr( $text, 0, 200 ) : substr( $text, 0, 200 );
	}

	/**
	 * Whether a string looks like an invoice code.
	 *
	 * @param mixed $code Code.
	 * @return bool
	 */
	private static function is_code( $code ) {
		return is_string( $code ) && 1 === preg_match( '/^PR[A-Za-z0-9]{6,20}$/', $code );
	}

	/**
	 * Invoices of the order.
	 *
	 * @param WC_Order $order Order.
	 * @return array
	 */
	private static function invoices( WC_Order $order ) {
		$all = $order->get_meta( self::META_INVOICES );
		return is_array( $all ) ? $all : array();
	}

	/**
	 * Paid invoices already applied to the order.
	 *
	 * @param WC_Order $order Order.
	 * @return array
	 */
	private static function handled( WC_Order $order ) {
		$codes = $order->get_meta( self::META_HANDLED );
		return is_array( $codes ) ? $codes : array();
	}

	/**
	 * Our gateway with its settings.
	 *
	 * @return CashTaco_WC_Gateway|null
	 */
	private static function gateway() {
		$all = WC()->payment_gateways()->payment_gateways();
		return isset( $all[ CashTaco_WC_Gateway::ID ] ) ? $all[ CashTaco_WC_Gateway::ID ] : null;
	}

	/**
	 * Ends a notification request.
	 *
	 * @param int    $status HTTP status.
	 * @param string $text   Short answer.
	 */
	private static function answer( $status, $text ) {
		status_header( $status );
		header( 'Content-Type: text/plain; charset=utf-8' );
		echo esc_html( $text );
		exit;
	}

	/**
	 * Log: errors always, details only when the owner turned them on. Keys are never written.
	 *
	 * @param string $text  Text.
	 * @param string $level Level.
	 */
	public static function log( $text, $level = 'debug' ) {
		$gateway = self::gateway();
		if ( 'debug' === $level && ( ! $gateway || 'yes' !== $gateway->get_option( 'debug' ) ) ) {
			return;
		}
		wc_get_logger()->log( $level, $text, array( 'source' => 'cashtaco' ) );
	}
}
