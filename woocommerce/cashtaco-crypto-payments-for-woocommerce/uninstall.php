<?php
/**
 * Removes the settings (with the API key). Orders and their notes stay: this is the shop's history.
 *
 * @package CashTaco_WC
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

delete_option( 'woocommerce_cashtaco_settings' );
