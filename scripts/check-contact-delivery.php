<?php
declare(strict_types=1);
require __DIR__ . '/../inc/contact-delivery.php';

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}
$directory = sys_get_temp_dir() . '/ivp-contact-test-' . bin2hex(random_bytes(8));
try {
    $id = '20261005T010000Z-' . str_repeat('a', 24);
    $subject = 'Nová poptávka – Těhotenská a newborn videa';
    $body = "Jméno: Žofie Šťastná\n" . str_repeat('Žluťoučký kůň. ', 100) . "\nKonec.";
    $message = ivp_contact_message($id, $subject, $body, 'visitor@example.com');
    check(quoted_printable_decode($message['body']) === str_replace("\n", "\r\n", $body), 'MIME must preserve Czech text and line breaks.');
    foreach (explode("\r\n", $message['body']) as $line) check(strlen($line) <= 76, 'MIME body line too long.');
    preg_match_all('/=\?UTF-8\?B\?([^?]+)\?=/', $message['subject'], $matches);
    check(implode('', array_map('base64_decode', $matches[1])) === $subject, 'Subject must round-trip.');
    foreach ($matches[0] as $word) check(strlen($word) <= 75, 'Encoded subject word too long.');
    check(str_contains($message['headers'], 'From: Iv Production web <video@ivproduction.cz>'), 'Sender must use own mailbox.');
    check(str_contains($message['headers'], 'Reply-To: visitor@example.com'), 'Visitor must be Reply-To only.');
    check($message['parameters'] === '-f video@ivproduction.cz', 'Envelope must use existing domain mailbox.');
    check(str_contains($message['headers'], 'Message-ID: <' . $id . '@ivproduction.cz>'), 'Message ID must be unique and domain aligned.');
    try { ivp_contact_message($id, $subject, $body, "visitor@example.com\r\nBcc: evil@example.com"); throw new RuntimeException('Header injection accepted.'); }
    catch (InvalidArgumentException $expected) {}
    $phoneOnly = ivp_contact_message($id, $subject, $body, '');
    check(!str_contains($phoneOnly['headers'], 'Reply-To'), 'Phone-only inquiry must not have Reply-To.');
    check(!str_contains($phoneOnly['headers'], "\r\n\r\n"), 'Headers must not contain an empty line.');
    $inquiry = ['id' => $id, 'createdAt' => gmdate('c'), 'name' => 'Žofie Šťastná', 'email' => 'visitor@example.com', 'source' => 'Svatby', 'subject' => $subject, 'body' => $body, 'mailStatus' => 'pending'];
    check(ivp_contact_store($inquiry, $directory), 'Inquiry must be archived before email.');
    check(!ivp_contact_store([...$inquiry, 'body' => 'Overwrite'], $directory), 'Duplicate ID must not overwrite inquiry.');
    check(ivp_contact_mail_status($id, false, $directory), 'Failed email status must be recorded.');
    $saved = ivp_contact_read($id, $directory);
    check($saved['body'] === $body && $saved['mailStatus'] === 'failed', 'Inquiry must survive mail failure.');
    check(ivp_contact_mail_status($id, true, $directory), 'Accepted email status must be recorded.');
    check(ivp_contact_read($id, $directory)['mailStatus'] === 'accepted', 'Accepted status mismatch.');
    check(ivp_contact_read('../outside', $directory) === null, 'Traversal must be rejected.');
    check(!ivp_contact_store(['id' => '../outside'], $directory), 'Invalid ID must not create files.');
    $list = ivp_contact_list('žofie', 0, $directory);
    check($list['total'] === 1 && !isset($list['items'][0]['body']), 'Search must match Czech names without leaking detail bodies into list.');
    for ($i = 1; $i <= 50; $i++) {
        $other = $inquiry;
        $other['id'] = '20261005T010001Z-' . str_pad(dechex($i), 24, '0', STR_PAD_LEFT);
        check(ivp_contact_store($other, $directory), 'Archive write failed.');
    }
    check(count(ivp_contact_list('', 0, $directory)['items']) === 50, 'Page size must be bounded.');
    check(count(ivp_contact_list('', 50, $directory)['items']) === 1, 'Next page must preserve remaining inquiry.');
    check(trim((string) file_get_contents($directory . '/.htaccess')) === 'Require all denied', 'Archive must deny public access.');
    check(ivp_contact_valid_id(ivp_contact_new_id()), 'Generated ID must be valid.');
    check(ivp_contact_recent_count('Svatby', 3600, $directory) === 0, 'Old records must not count as recent.');
    check(ivp_contact_store([...$inquiry, 'id' => ivp_contact_new_id()], $directory), 'Recent record write failed.');
    check(ivp_contact_recent_count('Svatby', 3600, $directory) === 1, 'Recent record must be counted.');
    check(ivp_contact_recent_count('Reality', 3600, $directory) === 0, 'Other sources must not be counted.');
    check(!ivp_contact_delete('../outside', $directory), 'Delete must reject traversal.');
    check(ivp_contact_delete($id, $directory) && ivp_contact_read($id, $directory) === null, 'Delete must remove the inquiry.');
    check(!ivp_contact_delete($id, $directory), 'Repeated delete must report failure.');
    echo "Contact MIME, archive failure recovery, injection protection, search and pagination passed.\n";
} finally {
    foreach (glob($directory . '/*') ?: [] as $file) unlink($file);
    if (is_file($directory . '/.htaccess')) unlink($directory . '/.htaccess');
    if (is_dir($directory)) rmdir($directory);
}
