<?php
/**
 * Removes the settings (with the API key). Orders and their notes stay: this is the shop's history.
 *
 * @package OroPay_WC
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

delete_option( 'woocommerce_oropay_settings' );
