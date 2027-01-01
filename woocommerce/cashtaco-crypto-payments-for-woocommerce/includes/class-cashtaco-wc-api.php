<?php
/**
 * OroPay Merchant API client: only the calls the plugin needs.
 *
 * @package CashTaco_WC
 */

defined( 'ABSPATH' ) || exit;

/**
 * Creates and reads invoices. Docs: https://oropay.app/merchant/en
 */
final class CashTaco_WC_API {

	/**
	 * API key of the shop (cxc_…).
	 *
	 * @var string
	 */
	private $key;

	/**
	 * Constructor.
	 *
	 * @param string $key API key.
	 */
	public function __construct( $key ) {
		$this->key = trim( (string) $key );
	}

	/**
	 * Address of the service. CASHTACO_WC_HOST in wp-config.php is for development only.
	 *
	 * @return string
	 */
	public static function host() {
		return defined( 'CASHTACO_WC_HOST' ) ? untrailingslashit( CASHTACO_WC_HOST ) : 'https://oropay.app';
	}

	/**
	 * Checks the key: reads the list of invoices, changes nothing.
	 *
	 * @return true|WP_Error
	 */
	public function check_key() {
		$answer = $this->request( 'GET', '/invoices?limit=1' );
		return is_wp_error( $answer ) ? $answer : true;
	}

	/**
	 * Creates an invoice. Repeating the call with the same orderId returns the same invoice.
	 *
	 * @param array $params Invoice parameters.
	 * @return array|WP_Error
	 */
	public function create_invoice( array $params ) {
		return $this->invoice_from( $this->request( 'POST', '/invoice', $params ) );
	}

	/**
	 * Reads an invoice.
	 *
	 * @param string $code Invoice code.
	 * @return array|WP_Error
	 */
	public function get_invoice( $code ) {
		return $this->invoice_from( $this->request( 'GET', '/invoice/' . rawurlencode( $code ) ) );
	}

	/**
	 * Takes the invoice out of an answer.
	 *
	 * @param array|WP_Error $answer Answer of the API.
	 * @return array|WP_Error
	 */
	private function invoice_from( $answer ) {
		if ( is_wp_error( $answer ) ) {
			return $answer;
		}
		$invoice = isset( $answer['invoice'] ) ? $answer['invoice'] : null;
		if ( ! is_array( $invoice ) || empty( $invoice['code'] ) || empty( $invoice['status'] ) ) {
			return new WP_Error( 'cashtaco_bad_answer', 'OroPay answered without an invoice' );
		}
		return $invoice;
	}

	/**
	 * Sends a request.
	 *
	 * @param string     $method GET or POST.
	 * @param string     $path   Path after /api/merchant.
	 * @param array|null $body   JSON body.
	 * @return array|WP_Error
	 */
	private function request( $method, $path, $body = null ) {
		$args = array(
			'method'      => $method,
			'timeout'     => 20,
			'redirection' => 0, // The key must never follow a redirect to another host.
			'user-agent'  => 'CashTaco-WooCommerce/' . CASHTACO_WC_VERSION,
			'headers'     => array(
				'Authorization' => 'Bearer ' . $this->key,
				'Accept'        => 'application/json',
			),
		);
		if ( null !== $body ) {
			$args['headers']['Content-Type'] = 'application/json';
			$args['body']                    = wp_json_encode( $body );
		}

		$response = wp_remote_request( self::host() . '/api/merchant' . $path, $args );
		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'cashtaco_network', $response->get_error_message() );
		}

		$status = (int) wp_remote_retrieve_response_code( $response );
		$data   = json_decode( wp_remote_retrieve_body( $response ), true );
		if ( 200 === $status && is_array( $data ) && ! empty( $data['ok'] ) ) {
			return $data;
		}

		$codes  = array(
			401 => 'cashtaco_key',
			403 => 'cashtaco_key',
			404 => 'cashtaco_not_found',
			409 => 'cashtaco_conflict',
		);
		$reason = is_array( $data ) && isset( $data['error'] ) && is_string( $data['error'] ) ? $data['error'] : 'no details';
		$code   = isset( $codes[ $status ] ) && is_array( $data ) ? $codes[ $status ] : ( 400 === $status ? 'cashtaco_rejected' : 'cashtaco_network' );
		return new WP_Error( $code, 'HTTP ' . $status . ': ' . wp_strip_all_tags( $reason ) );
	}
}
