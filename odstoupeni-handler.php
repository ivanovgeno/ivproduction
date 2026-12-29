<?php
declare(strict_types=1);

require_once __DIR__ . '/inc/contact-delivery.php';

function ivp_withdrawal_redirect(string $status): never
{
    header('Location: /odstoupeni-od-smlouvy/?status=' . $status, true, 303);
    exit;
}

function ivp_withdrawal_field(string $name, int $limit, bool $multiline = false): string
{
    $value = $_POST[$name] ?? '';
    if (!is_string($value)) return '';
    $value = mb_scrub($value, 'UTF-8');
    $value = preg_replace($multiline ? '/\r\n?/' : '/[\r\n]+/', $multiline ? "\n" : ' ', $value) ?? '';
    return mb_substr(trim($value), 0, $limit, 'UTF-8');
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Location: /odstoupeni-od-smlouvy/', true, 303);
    exit;
}
if (ivp_withdrawal_field('company', 100) !== '') ivp_withdrawal_redirect('error');

$name = ivp_withdrawal_field('name', 120);
$email = ivp_withdrawal_field('email', 254);
$contract = ivp_withdrawal_field('contract', 1000, true);
if ($name === '' || $contract === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) ivp_withdrawal_redirect('error');

$now = new DateTimeImmutable('now', new DateTimeZone('Europe/Prague'));
$content = "Oznamuji, že odstupuji od smlouvy uzavřené s podnikatelem Geno Ivanov – IV Production, IČO 09814493.\n\n"
    . 'Jméno a příjmení: ' . $name . "\n"
    . 'Smlouva: ' . $contract . "\n"
    . 'E-mail pro potvrzení: ' . $email . "\n"
    . 'Datum a čas odeslání: ' . $now->format('j. n. Y H:i:s') . "\n";

$recent = ivp_contact_recent_count('Odstoupení od smlouvy', 3600);
$id = ivp_contact_new_id();
$subject = 'Odstoupení od smlouvy – ' . $name;
$stored = ivp_contact_store([
    'id' => $id, 'createdAt' => gmdate('c'), 'name' => $name, 'email' => $email,
    'source' => 'Odstoupení od smlouvy', 'subject' => $subject, 'body' => $content, 'mailStatus' => 'pending',
]);
if (!$stored) error_log('Iv Production: withdrawal archive write failed, ID ' . $id);

$notified = ivp_contact_send(ivp_contact_message($id, $subject, $content, $email));
if ($stored) ivp_contact_mail_status($id, $notified);
if (!$stored && !$notified) ivp_withdrawal_redirect('error');

// The hourly cap stops the form from being abused to mail third parties.
$confirmed = false;
if ($recent < 10) {
    $confirmation = ivp_contact_message(
        ivp_contact_new_id(),
        'Potvrzení o přijetí odstoupení od smlouvy',
        "Dobrý den,\n\npotvrzujeme přijetí vašeho odstoupení od smlouvy v tomto znění:\n\n" . $content
            . "\nPokud jste odstoupení neodeslali vy, odpovězte prosím na tento e-mail.\n\nGeno Ivanov – IV Production\n+420 773 210 194\n",
        IVP_CONTACT_SENDER
    );
    $confirmation['recipient'] = $email;
    $confirmed = ivp_contact_send($confirmation);
}
ivp_withdrawal_redirect($confirmed ? 'sent' : 'stored');
