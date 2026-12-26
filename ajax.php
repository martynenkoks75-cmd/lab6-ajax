<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function respond(mixed $payload, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function param(string $key, string $fallback = ''): string
{
    $value = $_POST[$key] ?? $_GET[$key] ?? $fallback;
    if (!is_string($value)) {
        respond(['error' => 'Неверный формат параметра.'], 400);
    }
    return $value;
}

function number(string $key, int $fallback): int
{
    $value = filter_var(param($key, (string) $fallback), FILTER_VALIDATE_INT);
    if ($value === false || $value < 0 || $value > 10000) {
        respond(['error' => 'Неверный номер страницы или смещение.'], 400);
    }
    return $value;
}

function card(array $item): array
{
    unset($item['body']);
    return $item;
}

$method = $_SERVER['REQUEST_METHOD'];
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    respond(['error' => 'Для поиска используйте POST.'], 405);
}

$type = param('type', $method === 'GET' ? 'nickname' : '');
$datasets = ['nickname' => 'nicknames.json', 'news' => 'news.json'];
if (!isset($datasets[$type])) {
    respond(['error' => 'Допустимые значения type: nickname и news.'], 400);
}
$rows = json_decode(file_get_contents(__DIR__ . '/data/' . $datasets[$type]), true);
if (!is_array($rows)) {
    respond(['error' => 'Набор данных недоступен.'], 500);
}
if ($method === 'GET') {
    respond($type === 'news' ? array_map('card', $rows) : $rows);
}

if (param('id') !== '') {
    if ($type !== 'news') {
        respond(['error' => 'Запрос по id доступен для новостей.'], 400);
    }
    $id = number('id', 0);
    foreach ($rows as $item) {
        if ($item['id'] === $id) {
            respond($item);
        }
    }
    respond(['error' => 'Новость не найдена.'], 404);
}

$query = trim(param('q'));
if (strlen($query) > 400 || !preg_match('//u', $query)) {
    respond(['error' => 'Слишком длинный или некорректный запрос.'], 400);
}
$terms = preg_split('/\s+/u', $query, -1, PREG_SPLIT_NO_EMPTY);
$rows = array_values(array_filter($rows, static function (array $item) use ($type, $terms): bool {
    $haystack = $type === 'nickname'
        ? str_replace('_', ' ', $item['name'])
        : implode(' ', [$item['title'], $item['summary'], $item['body']]);
    foreach ($terms as $term) {
        if (!preg_match('/' . preg_quote($term, '/') . '/iu', $haystack)) {
            return false;
        }
    }
    return true;
}));
$order = param('sort', 'default');
if (!in_array($order, ['default', 'asc', 'desc'], true)) {
    respond(['error' => 'Неизвестный порядок сортировки.'], 400);
}
if ($order !== 'default') {
    $key = $type === 'nickname' ? 'name' : 'date';
    $direction = $order === 'asc' ? 1 : -1;
    usort($rows, static fn(array $a, array $b): int => $direction * strcmp($a[$key], $b[$key]));
}

$total = count($rows);
if ($type === 'nickname') {
    $offset = number('offset', 0);
    $items = array_slice($rows, $offset, 10);
    respond(['items' => $items, 'total' => $total, 'hasMore' => $offset + count($items) < $total]);
}

$pages = max(1, (int) ceil($total / 5));
$page = min($pages, max(1, number('page', 1)));
$items = array_map('card', array_slice($rows, ($page - 1) * 5, 5));
respond(['items' => $items, 'total' => $total, 'page' => $page, 'pages' => $pages]);

