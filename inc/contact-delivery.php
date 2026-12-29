<?php
declare(strict_types=1);

const IVP_CONTACT_SENDER = 'video@ivproduction.cz';
const IVP_CONTACT_RECIPIENT = 'video@ivproduction.cz';
const IVP_CONTACT_DIRECTORY = __DIR__ . '/../admin/data/inquiries';

function ivp_contact_message(string $id, string $subject, string $body, string $replyTo): array
{
    // Prázdná adresa znamená poptávku jen s telefonem.
    if ($replyTo !== '' && !filter_var($replyTo, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $replyTo)) {
        throw new InvalidArgumentException('Neplatná adresa pro odpověď.');
    }
    if (!ivp_contact_valid_id($id)) throw new InvalidArgumentException('Neplatné ID poptávky.');
    $words = [];
    while ($subject !== '') {
        $part = mb_strcut($subject, 0, 42, 'UTF-8');
        $words[] = '=?UTF-8?B?' . base64_encode($part) . '?=';
        $subject = substr($subject, strlen($part));
    }
    $body = preg_replace('/\r\n|\r|\n/', "\r\n", $body) ?? '';
    return [
        'recipient' => IVP_CONTACT_RECIPIENT,
        'subject' => implode("\r\n ", $words),
        'body' => quoted_printable_encode($body),
        'headers' => implode("\r\n", array_filter([
            'From: Iv Production web <' . IVP_CONTACT_SENDER . '>',
            $replyTo === '' ? '' : 'Reply-To: ' . $replyTo,
            'Date: ' . gmdate('D, d M Y H:i:s') . ' +0000',
            'Message-ID: <' . $id . '@ivproduction.cz>',
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: quoted-printable',
            'Auto-Submitted: auto-generated',
            'X-Auto-Response-Suppress: All',
        ])),
        // WEDOS requires a domain address here for SPF/DKIM alignment.
        // Use an existing mailbox so delivery failures can reach the owner.
        'parameters' => '-f ' . IVP_CONTACT_SENDER,
    ];
}

function ivp_contact_new_id(): string
{
    return gmdate('Ymd\THis\Z') . '-' . bin2hex(random_bytes(12));
}

function ivp_contact_send(array $delivery): bool
{
    try {
        return mail($delivery['recipient'], $delivery['subject'], $delivery['body'], $delivery['headers'], $delivery['parameters']);
    } catch (Throwable $error) {
        return false;
    }
}

function ivp_contact_valid_id(string $id): bool
{
    return preg_match('/^\d{8}T\d{6}Z-[a-f0-9]{24}$/', $id) === 1;
}

function ivp_contact_directory(string $directory): bool
{
    if (!is_dir($directory) && !@mkdir($directory, 0700, true) && !is_dir($directory)) return false;
    // Keep protection present even when the directory is created at runtime.
    $protection = $directory . '/.htaccess';
    if (!is_file($protection) && @file_put_contents($protection, "Require all denied\n", LOCK_EX) === false) return false;
    return true;
}

function ivp_contact_store(array $inquiry, string $directory = IVP_CONTACT_DIRECTORY): bool
{
    $id = (string) ($inquiry['id'] ?? '');
    if (!ivp_contact_valid_id($id) || !ivp_contact_directory($directory)) return false;
    $json = json_encode($inquiry, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) return false;
    $file = $directory . '/' . $id . '.json';
    $handle = @fopen($file, 'x');
    if ($handle === false) return false;
    @chmod($file, 0600);
    $payload = $json . "\n";
    $written = fwrite($handle, $payload);
    $flushed = fflush($handle);
    fclose($handle);
    if ($written === strlen($payload) && $flushed) return true;
    @unlink($file);
    return false;
}

function ivp_contact_read(string $id, string $directory = IVP_CONTACT_DIRECTORY): ?array
{
    if (!ivp_contact_valid_id($id)) return null;
    $data = json_decode((string) @file_get_contents($directory . '/' . $id . '.json'), true);
    return is_array($data) ? $data : null;
}

function ivp_contact_mail_status(string $id, bool $accepted, string $directory = IVP_CONTACT_DIRECTORY): bool
{
    $data = ivp_contact_read($id, $directory);
    if ($data === null) return false;
    $data['mailStatus'] = $accepted ? 'accepted' : 'failed';
    $data['mailAttemptedAt'] = gmdate('c');
    $payload = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) return false;
    $file = $directory . '/' . $id . '.json';
    $tmp = $file . '.tmp';
    if (@file_put_contents($tmp, $payload . "\n", LOCK_EX) === false) return false;
    @chmod($tmp, 0600);
    if (@rename($tmp, $file)) return true;
    @unlink($tmp);
    return false;
}

function ivp_contact_list(string $search = '', int $offset = 0, string $directory = IVP_CONTACT_DIRECTORY): array
{
    $files = glob($directory . '/*.json') ?: [];
    rsort($files, SORT_STRING);
    $items = [];
    foreach ($files as $file) {
        $id = basename($file, '.json');
        $item = ivp_contact_read($id, $directory);
        if ($item === null) continue;
        if ($search !== '' && mb_stripos(implode(' ', [
            (string) ($item['name'] ?? ''), (string) ($item['email'] ?? ''), (string) ($item['phone'] ?? ''),
            (string) ($item['source'] ?? ''), (string) ($item['body'] ?? ''),
        ]), $search, 0, 'UTF-8') === false) continue;
        $items[] = array_intersect_key($item, array_flip(['id', 'createdAt', 'name', 'email', 'phone', 'source', 'mailStatus']));
    }
    return ['items' => array_slice($items, max(0, $offset), 50), 'total' => count($items), 'offset' => max(0, $offset), 'limit' => 50];
}

function ivp_contact_delete(string $id, string $directory = IVP_CONTACT_DIRECTORY): bool
{
    if (!ivp_contact_valid_id($id)) return false;
    $file = $directory . '/' . $id . '.json';
    return is_file($file) && @unlink($file);
}

/** Counts recent records of one source; IDs start with their UTC creation time. */
function ivp_contact_recent_count(string $source, int $seconds, string $directory = IVP_CONTACT_DIRECTORY): int
{
    $since = gmdate('Ymd\THis\Z', time() - $seconds);
    $count = 0;
    foreach (glob($directory . '/*.json') ?: [] as $file) {
        $id = basename($file, '.json');
        if (strcmp($id, $since) < 0) continue;
        if ((ivp_contact_read($id, $directory)['source'] ?? '') === $source) $count++;
    }
    return $count;
}
