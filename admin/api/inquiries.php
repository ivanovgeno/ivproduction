<?php
declare(strict_types=1);
require __DIR__ . '/../inc/bootstrap.php';
require_once IVP_ROOT . '/inc/contact-delivery.php';
ivp_require_auth(true);
header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    ivp_require_csrf();
    $payload = ivp_read_payload();
    $id = is_string($payload['id'] ?? null) ? $payload['id'] : '';
    if (($payload['action'] ?? '') !== 'delete') ivp_json(['ok' => false, 'error' => 'Neznámá akce.'], 400);
    if (ivp_contact_read($id) === null) ivp_json(['ok' => false, 'error' => 'Poptávka neexistuje.'], 404);
    if (!ivp_contact_delete($id)) ivp_json(['ok' => false, 'error' => 'Poptávku se nepodařilo smazat.'], 500);
    ivp_json(['ok' => true]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') ivp_json(['ok' => false, 'error' => 'Nepodporovaná metoda.'], 405);
if (isset($_GET['id'])) {
    $id = is_string($_GET['id']) ? $_GET['id'] : '';
    $item = ivp_contact_read($id);
    if ($item === null) ivp_json(['ok' => false, 'error' => 'Poptávka neexistuje.'], 404);
    ivp_json(['ok' => true, 'item' => $item]);
}
$search = is_string($_GET['search'] ?? null) ? mb_substr(trim($_GET['search']), 0, 200, 'UTF-8') : '';
$offset = max(0, (int) ($_GET['offset'] ?? 0));
ivp_json(['ok' => true, ...ivp_contact_list($search, $offset)]);
