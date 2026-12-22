<?php
/**
 * Вебхук OroPay: проверяет подпись и отмечает заказ оплаченным.
 * OroPay webhook: verifies the signature and marks the order as paid.
 *
 * Подпись = HMAC-SHA256(секрет вебхука, x-cxc-timestamp + "\n" + сырое тело), hex.
 * Signature = HMAC-SHA256(webhook secret, x-cxc-timestamp + "\n" + raw body), hex.
 */
declare(strict_types=1);

const MAX_AGE_MS = 5 * 60 * 1000; // старше 5 минут (в любую сторону) — отвергаем

$secret = (string) getenv('OROPAY_WEBHOOK_SECRET');  // секрет вебхука, НЕ ключ API
$raw    = (string) file_get_contents('php://input');  // сырое тело — до json_decode
$ts     = (string) ($_SERVER['HTTP_X_CXC_TIMESTAMP'] ?? '');
$sig    = strtolower((string) ($_SERVER['HTTP_X_CXC_SIGNATURE'] ?? ''));

// 1. Время: метка — миллисекунды Unix.
if ($secret === '' || !preg_match('/^\d{10,16}$/', $ts) || abs(microtime(true) * 1000 - (float) $ts) > MAX_AGE_MS) {
    http_response_code(401);
    exit;
}
// 2. Подпись — сравнение с постоянным временем.
$expected = hash_hmac('sha256', $ts . "\n" . $raw, $secret);
if (!hash_equals($expected, $sig)) {
    http_response_code(401);
    exit;
}

$event = json_decode($raw, true);
if (is_array($event) && ($event['event'] ?? '') === 'invoice.paid') {
    $invoice  = $event['invoice'];
    $liveMode = getenv('OROPAY_TEST_MODE') === '0';
    // Тестовая оплата ("test": true) в боевом режиме товара не даёт.
    if ($invoice['status'] === 'PAID' && !($invoice['test'] && $liveMode)) {
        // 3. Отметьте заказ $invoice['orderId'] оплаченным, если ещё не отмечен:
        //    одно событие может прийти дважды — проверяйте по $invoice['code'].
        //    Здесь вместо базы — строка в файле.
        file_put_contents(
            __DIR__ . '/paid-orders.log',
            date('c') . ' ' . $invoice['orderId'] . ' ' . $invoice['code'] . ($invoice['test'] ? ' test' : '') . PHP_EOL,
            FILE_APPEND | LOCK_EX
        );
    }
}

// 4. Ответ 2xx за 15 секунд — иначе OroPay повторит доставку (1, 2, 4… минут).
http_response_code(200);
echo 'ok';
