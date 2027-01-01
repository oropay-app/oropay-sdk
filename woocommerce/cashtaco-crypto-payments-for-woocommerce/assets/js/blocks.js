/* CashTaco in the block checkout: a title with an icon and a description. No build step. */
( function () {
	'use strict';
	var data = window.wc.wcSettings.getSetting( 'cashtaco_data', null );
	if ( ! data ) {
		return;
	}
	var el = window.wp.element.createElement;
	var decode = window.wp.htmlEntities.decodeEntities;
	var title = decode( data.title || 'Crypto' );

	function Label( props ) {
		var Text = props.components.PaymentMethodLabel;
		return el(
			'span',
			{ style: { display: 'flex', alignItems: 'center', gap: '8px' } },
			el( 'img', { src: data.icon, alt: '', width: 24, height: 24 } ),
			el( Text, { text: title } )
		);
	}

	function Content() {
		return el( 'p', { style: { margin: 0 } }, decode( data.description || '' ) );
	}

	window.wc.wcBlocksRegistry.registerPaymentMethod( {
		name: 'cashtaco',
		label: el( Label ),
		ariaLabel: title,
		content: el( Content ),
		edit: el( Content ),
		canMakePayment: function () {
			return true;
		},
		supports: { features: data.supports }
	} );
} )();
