<?php
declare(strict_types=1);

const MASTER_BRIDGE_SECTIONS = [
    'company' => ['company.overview'],
    'social-overview' => ['socials.list'],
    'publishing' => ['posts.list', 'monthly.list'],
    'published' => ['socials.calendar'],
    'audience' => ['socials.list', 'metrics.get'],
    'reports' => ['reports.get'],
    'customers' => ['customers.report'],
    'creators' => ['creators.list'],
    'creator-tracking' => ['creators.list'],
    'team' => ['users.list', 'roles.list'],
    'platforms' => ['templates.get'],
    'activity' => ['activity.list'],
];

function master_bridge_request(array $routes): array
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') fail('GET required.', 405);
    if (!is_https() && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
        fail('HTTPS required.', 403);
    }
    $config = cfg('master_bridge', []);
    $overrideFile = APP_ROOT . '/storage/master-bridge.local.php';
    if (is_file($overrideFile)) {
        $override = require $overrideFile;
        if (is_array($override)) $config = array_replace(is_array($config) ? $config : [], $override);
    }
    $configured = $config['token_sha256'] ?? '';
    $email = $config['viewer_email'] ?? '';
    $token = $_SERVER['HTTP_X_TA_BRIDGE_TOKEN'] ?? '';
    if (!is_string($configured) || !preg_match('/\A[a-f0-9]{64}\z/', $configured) || !is_string($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fail('Integration disabled.', 503);
    }
    if (!is_string($token) || !preg_match('/\A[a-f0-9]{64}\z/', $token) || !hash_equals($configured, hash('sha256', $token))) {
        fail('Invalid integration credential.', 401);
    }
    $section = is_string($_GET['section'] ?? null) ? $_GET['section'] : '';
    if (!isset(MASTER_BRIDGE_SECTIONS[$section])) fail('Unknown integration section.', 404);
    migrate();

    $viewer = db_one('SELECT u.id, u.name, u.email, u.title, u.color, u.role_id, r.slug AS role_slug, r.name AS role_name, r.level AS role_rank
        FROM users u JOIN roles r ON r.id=u.role_id WHERE LOWER(u.email)=? AND u.active=1', [strtolower($email)]);
    if (!$viewer) fail('The configured Toolkit viewer does not have access.', 403);
    $viewer['permissions'] = user_permissions($viewer);
    $GLOBALS['master_bridge_viewer'] = $viewer;

    $month = is_string($_GET['month'] ?? null) && valid_month($_GET['month']) ? $_GET['month'] : date('Y-m');
    [$first, $last] = month_bounds($month);
    $page = max(0, min(10000, filter_var($_GET['page'] ?? null, FILTER_VALIDATE_INT) ?: 0));
    $search = is_string($_GET['q'] ?? null) ? mb_substr($_GET['q'], 0, 120) : '';
    $_GET = ['month'=>$month, 'today'=>date('Y-m-d'), 'from'=>$first, 'to'=>$last, 'page'=>$page, 'q'=>$search];
    if ($section === 'social-overview') $_GET['planning_month'] = $month;

    $payload = [];
    try {
        foreach (MASTER_BRIDGE_SECTIONS[$section] as $route) {
            try {
                $payload[$route] = $routes[$route]();
            } catch (ApiError $error) {
                if ($error->status !== 403) throw $error;
            }
        }
        if (!$payload) fail('The configured Toolkit viewer cannot access this section.', 403);
        if (isset($payload['users.list'])) {
            foreach ($payload['users.list']['users'] as &$member) unset($member['email']);
            unset($member);
        }
        return [
            'section'=>$section, 'month'=>$month, 'today'=>date('Y-m-d'),
            'updated_at'=>(new DateTimeImmutable())->format(DATE_ATOM),
            'data'=>$payload, 'platforms'=>platforms_all(),
            'team'=>($section === 'publishing' || $section === 'reports') ? team_list() : [],
        ];
    } finally {
        unset($GLOBALS['master_bridge_viewer']);
    }
}
