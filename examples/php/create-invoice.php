<?php
/**
 * Создаёт счёт OroPay и отправляет покупателя на страницу оплаты (checkoutUrl).
 * Creates an OroPay invoice and redirects the buyer to the hosted checkout page.
 *
 * PHP 7.4+ с расширением curl. Ключ — в переменной окружения OROPAY_API_KEY.
 * PHP 7.4+ with the curl extension. The key comes from the OROPAY_API_KEY env var.
 */
declare(strict_types=1);

$apiKey = (string) getenv('OROPAY_API_KEY');
if ($apiKey === '') {
    http_response_code(500);
    exit('Set OROPAY_API_KEY');
}
$baseUrl   = rtrim(getenv('OROPAY_BASE_URL') ?: 'https://oropay.app/api/merchant', '/');
$publicUrl = rtrim((string) getenv('PUBLIC_URL'), '/');      // https://your.site — где лежит webhook.php
$testMode  = getenv('OROPAY_TEST_MODE') !== '0';              // по умолчанию тестовые счета, без денег

// Номер заказа — ключ идемпотентности: повтор с тем же orderId и суммой вернёт тот же счёт.
// В бою берите его из своей базы, а не генерируйте заново при повторе.
$orderId = 'php-' . bin2hex(random_bytes(8));

$payload = [
    'amount'      => '5.00',          // строкой, до 2 знаков после точки
    'currency'    => 'USD',           // USD, EUR, RUB, UAH
    'orderId'     => $orderId,
    'description' => 'Электронная книга / E-book',
    'test'        => $testMode,
];
// OroPay принимает адреса возврата и вебхука только https.
if (strpos($publicUrl, 'https://') === 0) {
    $payload['returnUrl']   = $publicUrl . '/?order=' . rawurlencode($orderId);
    $payload['callbackUrl'] = $publicUrl . '/webhook.php';
}

$ch = curl_init($baseUrl . '/invoice');
curl_setopt_array($ch, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    CURLOPT_HTTPHEADER     => [
        'Authorization: Bearer ' . $apiKey,
        'Content-Type: application/json',
        'Accept: application/json',
    ],
    CURLOPT_USERAGENT      => 'MyShop/1.0 (php)',  // свой User-Agent: некоторые заголовки по умолчанию отклоняет защита сайта
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 30,
]);
$body   = curl_exec($ch);
$status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$error  = curl_error($ch);
curl_close($ch);

$data = is_string($body) ? json_decode($body, true) : null;
if (!is_array($data) || empty($data['ok'])) {
    // Ошибка: у /invoice — текст в error (400/401/409), у /v1/… — ещё и code.
    http_response_code(502);
    $reason = is_array($data) && isset($data['error']) ? (string) $data['error'] : ($error ?: substr((string) $body, 0, 200));
    exit('OroPay error (HTTP ' . $status . '): ' . htmlspecialchars($reason, ENT_QUOTES, 'UTF-8'));
}

$invoice = $data['invoice'];
// Сохраните у себя: $orderId → $invoice['code'] (статус потом можно спросить GET /invoice/{code}).
header('Location: ' . $invoice['checkoutUrl'], true, 303);
