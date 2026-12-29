<?php
declare(strict_types=1);
require_once __DIR__ . '/inc/contact-delivery.php';

function redirect_to_form(string $status, string $returnTo = '/kontakt/'): void
{
    $allowedPages = [
        '/',
        '/kontakt/',
        '/svatby/',
        '/plesy/',
        '/reality/',
        '/ivbudka/',
        '/ivbudka360/',
        '/reels/',
        '/konference/',
        '/podcast/',
        '/aftermovie-promo-hudebniklipy/',
        '/tehotenska-a-newborn-videa/',
        '/ivshop/',
    ];
    if (!in_array($returnTo, $allowedPages, true)) {
        $returnTo = '/kontakt/';
    }
    header('Location: ' . $returnTo . '?status=' . rawurlencode($status) . '#poptavka', true, 303);
    exit;
}

// The frontend uses this same-origin check to distinguish PHP hosting from a
// static GitHub Pages deployment without ever exposing credentials.
if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['health'] ?? '') === '1') {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo '{"ok":true,"service":"ivp-contact","revision":"20261005"}';
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    redirect_to_form('error');
}

$returnValue = $_POST['return_to'] ?? '/kontakt/';
$returnTo = is_string($returnValue) ? trim($returnValue) : '/kontakt/';

// Honeypot: bots fill this field, real visitors never see it.
if (!empty($_POST['company'] ?? '')) {
    redirect_to_form('sent', $returnTo);
}

function clean_field(string $key, int $limit = 2000): string
{
    $rawValue = $_POST[$key] ?? '';
    $values = is_array($rawValue) ? $rawValue : [$rawValue];
    $cleanValues = [];
    foreach ($values as $value) {
        if (is_array($value)) {
            continue;
        }
        $value = trim((string) $value);
        $value = preg_replace('/[\r\n]+/', ' ', $value) ?? '';
        if ($value !== '') {
            $cleanValues[] = $value;
        }
    }
    $value = implode(', ', $cleanValues);
    $value = preg_replace('/[\r\n]+/', "\n", $value) ?? '';
    return mb_substr(mb_scrub($value, 'UTF-8'), 0, $limit, 'UTF-8');
}

$name = clean_field('name', 120);
$email = clean_field('email', 254);
$service = clean_field('service', 100);
$phone = clean_field('phone', 40);
$hasPhone = strlen(preg_replace('/\D/', '', $phone) ?? '') >= 9;

// Stačí jeden kontakt. Vyplněný e-mail ale musí být platný, jde do Reply-To.
if ($name === '' || ($email === '' && !$hasPhone) || ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL))) {
    redirect_to_form('error', $returnTo);
}

// Blocks header injection before the address is used in Reply-To.
if (preg_match('/[\r\n]/', $email)) {
    redirect_to_form('error', $returnTo);
}

$sourceLabels = [
    '/' => 'Homepage',
    '/kontakt/' => 'Kontakt',
    '/svatby/' => 'Svatby',
    '/plesy/' => 'Plesy',
    '/reality/' => 'Reality',
    '/ivbudka/' => 'Fotobudka',
    '/ivbudka360/' => 'Fotobudka 360°',
    '/reels/' => 'Reels',
    '/konference/' => 'Konference',
    '/podcast/' => 'Podcast',
    '/aftermovie-promo-hudebniklipy/' => 'Aftermovie & promo',
    '/tehotenska-a-newborn-videa/' => 'Těhotenská a newborn videa',
    '/ivshop/' => 'IV Shop',
];
$formSource = $sourceLabels[$returnTo] ?? 'Web Iv Production';
$subject = 'Nová poptávka – ' . $formSource;

$fieldLabels = [
    'name' => 'Jméno a příjmení',
    'email' => 'E-mail',
    'phone' => 'Telefon',
    'service' => 'Služba',
    'date' => 'Termín',
    'event_date' => 'Termín',
    'address' => 'Místo / adresa',
    'event_type' => 'Typ akce',
    'package' => 'Balíček / rozsah',
    'extras' => 'Doplňkové služby',
    'guest_count' => 'Počet hostů / osob',
    'student_count' => 'Počet studentů',
    'class_count' => 'Počet tříd',
    'venue_name' => 'Název místa / sálu',
    'preferred_duration' => 'Požadovaná délka',
    'backdrop' => 'Pozadí',
    'outdoor_plan' => 'Umístění / mokrá varianta',
    'branding' => 'Grafika / branding',
    'property_type' => 'Typ nemovitosti',
    'floor_area' => 'Plocha nemovitosti',
    'listing_status' => 'Stav nabídky',
    'services' => 'Požadované služby',
    'brand' => 'Firma / značka / projekt',
    'industry' => 'Obor',
    'content_goal' => 'Cíl obsahu',
    'project_type' => 'Typ projektu',
    'budget' => 'Orientační rozpočet',
    'quantity' => 'Počet výstupů',
    'channels' => 'Kanály / formáty',
    'location' => 'Místo akce / natáčení',
    'filming_location' => 'Místo natáčení',
    'deadline' => 'Požadovaný termín dodání',
    'event_duration' => 'Délka akce',
    'attendee_count' => 'Počet účastníků',
    'livestream_platform' => 'Platforma streamu',
    'episode_count' => 'Počet epizod',
    'episode_length' => 'Délka epizody',
    'outputs' => 'Požadované výstupy',
    'launch_date' => 'Plánovaný start',
    'message' => 'Doplňující informace',
];

$bodyLines = ['Zdroj formuláře: ' . $formSource, ''];
$addedTerm = false;
foreach ($fieldLabels as $key => $label) {
    $value = clean_field($key, $key === 'message' ? 4000 : 1000);
    if ($value === '') {
        continue;
    }
    if (($key === 'date' || $key === 'event_date') && $addedTerm) {
        continue;
    }
    if ($key === 'date' || $key === 'event_date') {
        $addedTerm = true;
    }
    if ($key === 'message') {
        $bodyLines[] = '';
        $bodyLines[] = $label . ':';
        $bodyLines[] = $value;
    } else {
        $bodyLines[] = $label . ': ' . $value;
    }
}
$body = implode("\n", $bodyLines);

$id = gmdate('Ymd\THis\Z') . '-' . bin2hex(random_bytes(12));
$inquiry = [
    'id' => $id,
    'createdAt' => gmdate('c'),
    'name' => $name,
    'email' => $email,
    'phone' => $phone,
    'source' => $formSource,
    'subject' => $subject,
    'body' => $body,
    'mailStatus' => 'pending',
];
$stored = ivp_contact_store($inquiry);
if (!$stored) error_log('Iv Production: inquiry archive write failed, ID ' . $id);

$delivery = ivp_contact_message($id, $subject, $body, $email);
try {
    $sent = mail($delivery['recipient'], $delivery['subject'], $delivery['body'], $delivery['headers'], $delivery['parameters']);
} catch (Throwable $error) {
    $sent = false;
    error_log('Iv Production: contact email could not be submitted, ID ' . $id);
}
if (!$sent) error_log('Iv Production: contact email was not accepted by mail server, ID ' . $id);
if ($stored && !ivp_contact_mail_status($id, $sent)) {
    error_log('Iv Production: inquiry mail status update failed, ID ' . $id);
}

// A stored inquiry is received even if the notification email fails.
if ($stored) header('X-IVP-Inquiry-Receipt: ' . $id);
redirect_to_form(($sent || $stored) ? 'sent' : 'error', $returnTo);
