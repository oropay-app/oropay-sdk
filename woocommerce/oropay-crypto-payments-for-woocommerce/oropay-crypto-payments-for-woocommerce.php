<?php
/**
 * Plugin Name:          OroPay Crypto Payments for WooCommerce
 * Plugin URI:           https://oropay.app/merchant/en
 * Description:          Accept USDT, USDC, ETH, TON and other coins in WooCommerce. Buyers pay from any wallet or exchange, orders are marked as paid automatically.
 * Version:              1.0.1
 * Requires at least:    6.8
 * Requires PHP:         7.4
 * Requires Plugins:     woocommerce
 * Author:               OroPay
 * Author URI:           https://oropay.app
 * License:              GPLv2 or later
 * License URI:          https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:          oropay-crypto-payments-for-woocommerce
 * Domain Path:          /languages
 * WC requires at least: 8.9
 * WC tested up to:      11.4
 *
 * @package OroPay_WC
 */

defined( 'ABSPATH' ) || exit;

define( 'OROPAY_WC_VERSION', '1.0.1' );
define( 'OROPAY_WC_FILE', __FILE__ );

// WooCommerce features this plugin works with: order tables (HPOS) and the block checkout.
add_action(
	'before_woocommerce_init',
	static function () {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', OROPAY_WC_FILE, true );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', OROPAY_WC_FILE, true );
		}
	}
);

add_action(
	'plugins_loaded',
	static function () {
		if ( ! class_exists( 'WC_Payment_Gateway' ) ) {
			return; // WooCommerce is not active.
		}

		require_once __DIR__ . '/includes/class-oropay-wc-api.php';
		require_once __DIR__ . '/includes/class-oropay-wc-gateway.php';
		require_once __DIR__ . '/includes/class-oropay-wc-orders.php';

		add_filter(
			'woocommerce_payment_gateways',
			static function ( $gateways ) {
				$gateways[] = 'OroPay_WC_Gateway';
				return $gateways;
			}
		);

		OroPay_WC_Orders::init();
	}
);

add_action(
	'woocommerce_blocks_payment_method_type_registration',
	static function ( $registry ) {
		if ( ! class_exists( 'OroPay_WC_Gateway' ) ) {
			return;
		}
		require_once __DIR__ . '/includes/class-oropay-wc-blocks.php';
		$registry->register( new OroPay_WC_Blocks() );
	}
);

add_filter(
	'plugin_action_links_' . plugin_basename( __FILE__ ),
	static function ( $links ) {
		$url = admin_url( 'admin.php?page=wc-settings&tab=checkout&section=oropay' );
		array_unshift( $links, '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Settings', 'oropay-crypto-payments-for-woocommerce' ) . '</a>' );
		return $links;
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		if ( function_exists( 'as_unschedule_all_actions' ) ) {
			as_unschedule_all_actions( '', array(), 'oropay' );
		}
	}
);
