<?php
/**
 * Block checkout support.
 *
 * @package CashTaco_WC
 */

defined( 'ABSPATH' ) || exit;

use Automattic\WooCommerce\Blocks\Payments\Integrations\AbstractPaymentMethodType;

/**
 * Tells the block checkout about OroPay.
 */
final class CashTaco_WC_Blocks extends AbstractPaymentMethodType {

	/**
	 * Name of the payment method, same as the gateway ID.
	 *
	 * @var string
	 */
	protected $name = CashTaco_WC_Gateway::ID;

	/**
	 * Gateway.
	 *
	 * @var CashTaco_WC_Gateway|null
	 */
	private $gateway;

	/**
	 * Called by WooCommerce Blocks.
	 */
	public function initialize() {
		$gateways      = WC()->payment_gateways()->payment_gateways();
		$this->gateway = isset( $gateways[ $this->name ] ) ? $gateways[ $this->name ] : null;
	}

	/**
	 * Whether to load the script.
	 *
	 * @return bool
	 */
	public function is_active() {
		return $this->gateway && $this->gateway->is_available();
	}

	/**
	 * Script of the payment method.
	 *
	 * @return string[]
	 */
	public function get_payment_method_script_handles() {
		wp_register_script(
			'cashtaco-wc-blocks',
			plugins_url( 'assets/js/blocks.js', CASHTACO_WC_FILE ),
			array( 'wc-blocks-registry', 'wc-settings', 'wp-element', 'wp-html-entities' ),
			CASHTACO_WC_VERSION,
			true
		);
		return array( 'cashtaco-wc-blocks' );
	}

	/**
	 * Data for the script.
	 *
	 * @return array
	 */
	public function get_payment_method_data() {
		return array(
			'title'       => $this->gateway ? $this->gateway->get_title() : '',
			'description' => $this->gateway ? $this->gateway->get_description() : '',
			'icon'        => plugins_url( 'assets/img/coin.png', CASHTACO_WC_FILE ),
			'supports'    => $this->gateway ? array_values( $this->gateway->supports ) : array(),
		);
	}
}
