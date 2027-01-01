<?php
/**
 * Payment method shown at checkout and its settings.
 *
 * @package CashTaco_WC
 */

defined( 'ABSPATH' ) || exit;

/**
 * OroPay payment gateway.
 */
class CashTaco_WC_Gateway extends WC_Payment_Gateway {

	const ID = 'cashtaco';

	/**
	 * Currencies OroPay has a rate for.
	 */
	const CURRENCIES = array( 'USD', 'EUR', 'RUB', 'UAH' );

	/**
	 * Constructor.
	 */
	public function __construct() {
		$this->id                   = self::ID;
		$this->method_title         = __( 'CashTaco — crypto payments', 'cashtaco-crypto-payments-for-woocommerce' );
		$this->method_description   = __( 'Buyers pay in USDT, USDC, ETH, TON and other coins from any wallet or exchange. The money goes to your OroPay balance, and the order is marked as paid automatically.', 'cashtaco-crypto-payments-for-woocommerce' );
		$this->icon                 = plugins_url( 'assets/img/coin.png', CASHTACO_WC_FILE );
		$this->has_fields           = false;
		$this->supports             = array( 'products' );
		$this->view_transaction_url = CashTaco_WC_API::host() . '/pay/%s';

		$this->init_form_fields();
		$this->init_settings();

		$this->title       = $this->get_option( 'title' );
		$this->description = $this->get_option( 'description' );

		add_action( 'woocommerce_update_options_payment_gateways_' . $this->id, array( $this, 'process_admin_options' ) );
	}

	/**
	 * Settings fields.
	 */
	public function init_form_fields() {
		$this->form_fields = array(
			'enabled'        => array(
				'title'   => __( 'Enable', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'    => 'checkbox',
				'label'   => __( 'Show crypto payments at checkout', 'cashtaco-crypto-payments-for-woocommerce' ),
				// On from the start: without a key, or for customers in test mode, is_available() hides the method anyway.
				'default' => 'yes',
			),
			'api_key'        => array(
				'title'             => __( 'API key', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'              => 'password',
				'description'       => sprintf(
					/* translators: %s: link to the OroPay website */
					__( 'Create a shop in OroPay and copy its API key (starts with cxc_). A new key can only create and read invoices, it cannot withdraw money. %s', 'cashtaco-crypto-payments-for-woocommerce' ),
					'<a href="https://oropay.app/business?src=woocommerce" target="_blank" rel="noopener">' . __( 'Get a key', 'cashtaco-crypto-payments-for-woocommerce' ) . '</a>'
				),
				'default'           => '',
				'custom_attributes' => array( 'autocomplete' => 'new-password' ),
			),
			'testmode'       => array(
				'title'       => __( 'Test mode', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'        => 'checkbox',
				'label'       => __( 'Create test invoices, no real money', 'cashtaco-crypto-payments-for-woocommerce' ),
				'description' => __( 'While test mode is on, only shop managers see this payment method, so customers cannot get goods for a test payment.', 'cashtaco-crypto-payments-for-woocommerce' ),
				'default'     => 'yes',
			),
			'title'          => array(
				'title'       => __( 'Title', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'        => 'text',
				'description' => __( 'What the buyer sees in the list of payment methods.', 'cashtaco-crypto-payments-for-woocommerce' ),
				'default'     => __( 'Crypto (USDT, USDC, ETH, TON)', 'cashtaco-crypto-payments-for-woocommerce' ),
				'desc_tip'    => true,
			),
			'description'    => array(
				'title'       => __( 'Description', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'        => 'textarea',
				'description' => __( 'Text under the title at checkout.', 'cashtaco-crypto-payments-for-woocommerce' ),
				'default'     => __( 'Pay from any crypto wallet or exchange. After you place the order, you will see the address, the exact amount and a QR code.', 'cashtaco-crypto-payments-for-woocommerce' ),
				'desc_tip'    => true,
			),
			'methods'        => array(
				'title'   => __( 'Ways to pay', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'    => 'select',
				'options' => array(
					'all'     => __( 'Any wallet or exchange, and OroPay in Telegram', 'cashtaco-crypto-payments-for-woocommerce' ),
					'address' => __( 'Any wallet or exchange only', 'cashtaco-crypto-payments-for-woocommerce' ),
				),
				'default' => 'all',
			),
			'webhook_secret' => array(
				'title'             => __( 'Webhook secret (optional)', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'              => 'password',
				'description'       => __( 'Not required: the plugin asks OroPay about every payment itself and never trusts a notification alone. If you enter the secret, notifications without a valid signature are rejected right away.', 'cashtaco-crypto-payments-for-woocommerce' ),
				'default'           => '',
				'custom_attributes' => array( 'autocomplete' => 'new-password' ),
			),
			'debug'          => array(
				'title'   => __( 'Log', 'cashtaco-crypto-payments-for-woocommerce' ),
				'type'    => 'checkbox',
				'label'   => __( 'Write details to WooCommerce → Status → Logs', 'cashtaco-crypto-payments-for-woocommerce' ),
				'default' => 'no',
			),
		);
	}

	/**
	 * Settings page: explain an unsupported currency before the shop owner starts looking for a bug.
	 */
	public function admin_options() {
		if ( ! $this->currency_supported() ) {
			echo '<div class="notice notice-error inline"><p>' . esc_html(
				sprintf(
					/* translators: 1: currency of the shop, 2: list of supported currencies */
					__( 'OroPay does not support the currency of your shop (%1$s), so buyers will not see this payment method. Supported: %2$s.', 'cashtaco-crypto-payments-for-woocommerce' ),
					get_woocommerce_currency(),
					implode( ', ', self::CURRENCIES )
				)
			) . '</p></div>';
		}
		parent::admin_options();
	}

	/**
	 * Saves the settings and checks the key at once.
	 *
	 * @return bool
	 */
	public function process_admin_options() {
		$saved = parent::process_admin_options();
		if ( '' === $this->key() ) {
			return $saved;
		}
		$check = $this->api()->check_key();
		if ( true === $check ) {
			WC_Admin_Settings::add_message( __( 'CashTaco: the key works.', 'cashtaco-crypto-payments-for-woocommerce' ) );
		} elseif ( 'cashtaco_key' === $check->get_error_code() ) {
			WC_Admin_Settings::add_error( __( 'OroPay did not accept the API key. Copy it again: the key is shown only once, when you create the shop or reissue the key.', 'cashtaco-crypto-payments-for-woocommerce' ) );
		} else {
			WC_Admin_Settings::add_error(
				sprintf(
					/* translators: %s: technical reason */
					__( 'Could not reach OroPay to check the key: %s', 'cashtaco-crypto-payments-for-woocommerce' ),
					$check->get_error_message()
				)
			);
		}
		return $saved;
	}

	/**
	 * WooCommerce asks this before switching the method on from the list of payments.
	 *
	 * @return bool
	 */
	public function needs_setup() {
		return '' === $this->key();
	}

	/**
	 * Whether the buyer can choose OroPay.
	 *
	 * @return bool
	 */
	public function is_available() {
		if ( ! parent::is_available() || '' === $this->key() || ! $this->currency_supported() ) {
			return false;
		}
		// Test invoices are paid with a button. Customers must not be able to press it.
		return ! $this->is_test() || current_user_can( 'manage_woocommerce' );
	}

	/**
	 * Creates an invoice and sends the buyer to the payment page.
	 *
	 * @param int $order_id Order ID.
	 * @return array
	 * @throws Exception With a text for the buyer.
	 */
	public function process_payment( $order_id ) {
		$order  = wc_get_order( $order_id );
		$answer = $order ? CashTaco_WC_Orders::start_payment( $order, $this ) : new WP_Error( 'cashtaco_no_order', 'no order' );

		if ( is_wp_error( $answer ) ) {
			CashTaco_WC_Orders::log( 'Order ' . $order_id . ': ' . $answer->get_error_message(), 'error' );
			throw new Exception( esc_html__( 'Crypto payment is temporarily unavailable. Please try again in a minute or choose another payment method.', 'cashtaco-crypto-payments-for-woocommerce' ) );
		}
		return array(
			'result'   => 'success',
			'redirect' => $answer,
		);
	}

	/**
	 * Client for the API with the key from the settings.
	 *
	 * @return CashTaco_WC_API
	 */
	public function api() {
		return new CashTaco_WC_API( $this->key() );
	}

	/**
	 * API key.
	 *
	 * @return string
	 */
	private function key() {
		return trim( (string) $this->get_option( 'api_key' ) );
	}

	/**
	 * Test mode.
	 *
	 * @return bool
	 */
	public function is_test() {
		return 'yes' === $this->get_option( 'testmode' );
	}

	/**
	 * Whether OroPay has a rate for the currency of the shop.
	 *
	 * @return bool
	 */
	private function currency_supported() {
		return in_array( get_woocommerce_currency(), self::CURRENCIES, true );
	}
}
