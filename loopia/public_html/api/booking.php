<?php
// Booking endpoint for the Loopia build. It mirrors app/api/booking/route.node.ts:
// when the rules or the email text change there, change them here too.
// Mail goes out through Loopia's SMTP server with the login in booking-config.php.

declare(strict_types=1);

ini_set('display_errors', '0');
mb_internal_encoding('UTF-8');

const RATE_WINDOW_SECONDS = 3600;
const MAX_REQUESTS_PER_IP = 5;
const MAX_REQUESTS_PER_EMAIL = 3;

function respond(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function loadConfig(): ?array
{
    // Preferred: one level above public_html, where the web cannot reach it.
    foreach ([dirname(__DIR__, 2), __DIR__] as $folder) {
        $path = $folder . '/booking-config.php';
        if (is_file($path)) {
            $config = require $path;
            return is_array($config) ? $config : null;
        }
    }
    return null;
}

function clean(mixed $value, int $max = 1000): string
{
    if (!is_string($value)) {
        return '';
    }
    return mb_substr(str_replace(['<', '>', "\0"], '', trim($value)), 0, $max);
}

// No spaces, control characters or list separators: the address ends up in
// mail headers and SMTP commands.
function validEmail(string $email): bool
{
    $part = '[^\s@<>(),;:"\\\\\x00-\x1F\x7F]+';
    return preg_match("/^{$part}@{$part}\\.{$part}$/D", $email) === 1;
}

function validDate(string $date): bool
{
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $date, $m) !== 1) {
        return false;
    }
    if (!checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
        return false;
    }
    $today = (new DateTimeImmutable('now', new DateTimeZone('Europe/Stockholm')))->format('Y-m-d');
    return strcmp($date, $today) >= 0;
}

function clientIp(): string
{
    // The last forwarded address is the one added by the server closest to us.
    $forwarded = explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '');
    $ip = trim((string) end($forwarded)) ?: ($_SERVER['REMOTE_ADDR'] ?? '');

    // A private address would be Loopia's own proxy, shared by every visitor.
    $public = filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
    return $public === false ? '' : $ip;
}

// Best-effort abuse protection, counted in a temporary file.
function rateLimited(string $ip, string $email): bool
{
    $handle = @fopen(sys_get_temp_dir() . '/wv-booking-' . hash('sha256', __DIR__) . '.json', 'c+');
    if ($handle === false) {
        return false;
    }
    flock($handle, LOCK_EX);

    $now = time();
    $counters = json_decode((string) stream_get_contents($handle), true) ?: [];
    $counters = array_filter($counters, fn (array $entry) => $entry['resetAt'] > $now);

    $hit = function (string $key, int $max) use (&$counters, $now): bool {
        $counters[$key] ??= ['count' => 0, 'resetAt' => $now + RATE_WINDOW_SECONDS];
        return ++$counters[$key]['count'] > $max;
    };

    $limited = ($ip !== '' && $hit('ip:' . hash('sha256', $ip), MAX_REQUESTS_PER_IP))
        || $hit('email:' . hash('sha256', $email), MAX_REQUESTS_PER_EMAIL);

    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, (string) json_encode($counters));
    flock($handle, LOCK_UN);
    fclose($handle);

    return $limited;
}

/** Reads one SMTP reply (possibly several lines) and checks its code. */
function smtpExpect($socket, int ...$codes): void
{
    do {
        $line = fgets($socket, 1024);
        if ($line === false) {
            throw new RuntimeException('connection lost');
        }
    } while (($line[3] ?? '') === '-');

    $code = (int) substr($line, 0, 3);
    if (!in_array($code, $codes, true)) {
        throw new RuntimeException("server replied $code");
    }
}

function smtpCommand($socket, string $command, int ...$codes): void
{
    fwrite($socket, $command . "\r\n");
    smtpExpect($socket, ...$codes);
}

function sendEmail(array $config, string $label, string $to, string $replyTo, string $subject, string $html): bool
{
    $host = $config['smtp_host'];
    $from = $config['from_email'];
    $context = stream_context_create(['ssl' => ['peer_name' => $host]]);
    $socket = @stream_socket_client(
        "tcp://$host:{$config['smtp_port']}",
        $errorCode,
        $errorMessage,
        10,
        STREAM_CLIENT_CONNECT,
        $context,
    );

    if ($socket === false) {
        error_log("Booking email ($label): could not connect to the mail server");
        return false;
    }

    stream_set_timeout($socket, 10);
    $domain = substr((string) strrchr($from, '@'), 1);
    $message = implode("\r\n", [
        'Date: ' . date(DATE_RFC2822),
        'From: ' . mb_encode_mimeheader($config['from_name'], 'UTF-8', 'B') . " <$from>",
        "To: <$to>",
        "Reply-To: <$replyTo>",
        'Subject: ' . mb_encode_mimeheader($subject, 'UTF-8', 'B', "\r\n", strlen('Subject: ')),
        'Message-ID: <' . bin2hex(random_bytes(16)) . "@$domain>",
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        rtrim(chunk_split(base64_encode($html))),
    ]);

    try {
        smtpExpect($socket, 220);
        smtpCommand($socket, "EHLO $domain", 250);
        smtpCommand($socket, 'STARTTLS', 220);
        if (@stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) {
            throw new RuntimeException('TLS failed');
        }
        smtpCommand($socket, "EHLO $domain", 250);
        smtpCommand($socket, 'AUTH LOGIN', 334);
        smtpCommand($socket, base64_encode($config['smtp_user']), 334);
        smtpCommand($socket, base64_encode($config['smtp_pass']), 235);
        smtpCommand($socket, "MAIL FROM:<$from>", 250);
        smtpCommand($socket, "RCPT TO:<$to>", 250, 251);
        smtpCommand($socket, 'DATA', 354);
        smtpCommand($socket, "$message\r\n.", 250);
        @fwrite($socket, "QUIT\r\n");
        return true;
    } catch (RuntimeException $error) {
        error_log("Booking email ($label): " . $error->getMessage());
        return false;
    } finally {
        fclose($socket);
    }
}

function handleBooking(): never
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        header('Allow: POST');
        respond(405, ['error' => 'Ogiltig förfrågan.']);
    }

    $body = json_decode((string) file_get_contents('php://input', false, null, 0, 20000), true);
    if (!is_array($body)) {
        respond(400, ['error' => 'Ogiltig förfrågan.']);
    }

    // Honeypot field: real users never see this.
    if (clean($body['company'] ?? null, 200) !== '') {
        respond(200, ['ok' => true, 'reference' => 'WV-OK']);
    }

    $lengths = [
        'service' => 100, 'details' => 1000, 'size' => 300, 'address' => 300, 'postalCode' => 20,
        'city' => 100, 'date' => 20, 'time' => 50, 'name' => 150, 'phone' => 80, 'email' => 200,
        'message' => 2000,
    ];
    $p = [];
    foreach ($lengths as $field => $max) {
        $p[$field] = clean($body[$field] ?? null, $max);
    }
    $p['email'] = mb_strtolower($p['email']);
    $consent = ($body['consent'] ?? null) === true;

    if ($p['email'] !== '' && !validEmail($p['email'])) {
        respond(400, ['error' => 'Ange en giltig e-postadress.']);
    }

    if ($p['date'] !== '' && !validDate($p['date'])) {
        respond(400, ['error' => 'Välj ett giltigt datum, tidigast dagens datum.']);
    }

    $options = require __DIR__ . '/booking-options.php';
    if (
        !in_array($p['service'], $options['services'], true)
        || $p['address'] === ''
        || $p['city'] === ''
        || $p['date'] === ''
        || !in_array($p['time'], $options['times'], true)
        || $p['name'] === ''
        || $p['phone'] === ''
        || $p['email'] === ''
        || !$consent
    ) {
        respond(400, ['error' => 'Kontrollera de obligatoriska fälten.']);
    }

    $config = loadConfig();
    if ($config === null || empty($config['smtp_pass'])) {
        respond(503, ['error' => 'Bokningskanalen är inte konfigurerad ännu.']);
    }

    // Checked after validation so correcting a typo does not use up an attempt.
    if (rateLimited(clientIp(), $p['email'])) {
        respond(429, ['error' => 'För många förfrågningar. Försök igen senare eller ring oss direkt.']);
    }

    $reference = 'WV-' . substr((string) (int) round(microtime(true) * 1000), -7);
    $e = array_map(fn (string $value) => htmlspecialchars($value, ENT_QUOTES, 'UTF-8'), $p);
    $size = $e['size'] ?: '—';
    $details = $e['details'] ?: '—';
    $note = $e['message'] ?: '—';

    $adminHtml = <<<HTML
        <h2>Ny bokningsförfrågan $reference</h2>
        <p><strong>Tjänst:</strong> {$e['service']}</p>
        <p><strong>Kund:</strong> {$e['name']} · {$e['phone']} · {$e['email']}</p>
        <p><strong>Plats:</strong> {$e['address']}, {$e['postalCode']} {$e['city']}</p>
        <p><strong>Önskad tid:</strong> {$e['date']} · {$e['time']}</p>
        <p><strong>Omfattning:</strong> $size</p>
        <p><strong>Behov:</strong> $details</p>
        <p><strong>Meddelande:</strong> $note</p>
        HTML;

    // Only validated, non-free-text values go here: the recipient address is
    // unverified, so this email must not be able to carry a sender's message.
    $customerHtml = <<<HTML
        <h2>Tack för din förfrågan</h2>
        <p>Vi har tagit emot din bokningsförfrågan hos White Velvet.</p>
        <p><strong>Referens:</strong> $reference</p>
        <p><strong>Tjänst:</strong> {$e['service']}</p>
        <p><strong>Önskad tid:</strong> {$e['date']} · {$e['time']}</p>
        <p>Tiden är inte bekräftad ännu. White Velvet återkommer så snart som möjligt med en bekräftelse eller ett alternativ.</p>
        HTML;

    // The business copy decides success. Sending it first means a bad customer
    // address cannot report failure for a request that was actually received.
    $subject = "Ny bokningsförfrågan · {$p['service']} · $reference";
    if (!sendEmail($config, 'admin', $config['to_email'], $p['email'], $subject, $adminHtml)) {
        respond(502, ['error' => 'Förfrågan kunde inte levereras.']);
    }

    $subject = "White Velvet · vi har tagit emot din förfrågan ($reference)";
    sendEmail($config, 'customer', $p['email'], $config['to_email'], $subject, $customerHtml);

    respond(200, ['ok' => true, 'reference' => $reference]);
}

try {
    handleBooking();
} catch (Throwable $error) {
    error_log('Booking failed: ' . get_class($error));
    respond(500, ['error' => 'Förfrågan kunde inte levereras.']);
}
