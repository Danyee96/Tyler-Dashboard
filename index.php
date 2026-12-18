<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
$embedded = defined('TA_MASTER_VIEW');
security_headers();
if ($embedded) {
    $parentOrigin = 'https://tracker.tylerhill.io';
    if (in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true) &&
        preg_match('/^127\.0\.0\.1:\d+$/', $_SERVER['HTTP_HOST'] ?? '')) {
        $parentOrigin = 'http://127.0.0.1:8000';
    }
    header_remove('X-Frame-Options');
    header("Content-Security-Policy: frame-ancestors $parentOrigin");
    header('Cache-Control: no-store');
    $ws = 'TA Toolkit';
} else {
    start_session();
    $me = current_user();
    if (!$me) {
        header('Location: login.php');
        exit;
    }
    $ws = setting('workspace_name', 'TA Toolkit');
}
$assetVersion = $embedded ? filemtime(__DIR__ . '/assets/js/app.js') : APP_VERSION;
?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="csrf" content="<?= h(csrf_token()) ?>">
<title><?= h($ws) ?> · Dashboard</title>
<link rel="icon" href="assets/brand/ta-mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/css/app.css?v=<?= $embedded ? filemtime(__DIR__ . '/assets/css/app.css') : APP_VERSION ?>">
<?php if ($embedded): ?>
<style>
.master-navigation-ready #sidebar, .master-navigation-ready #menutoggle { display: none; }
.master-navigation-ready .app-main { margin-left: 0; }
</style>
<?php endif; ?>
</head>
<body<?= $embedded ? ' class="master-embedded"' : '' ?>>
<aside id="sidebar">
  <div class="brand"><?= brand_html() ?></div>
  <div class="workspace-tagline">Technical Analysis, Simplified</div>
  <nav class="nav" id="nav" aria-label="Main"></nav>
  <?php if (!$embedded): ?><div class="asidefoot">
    <form method="post" action="logout.php" style="margin-top:12px">
      <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
      <button class="wide">Sign out</button>
    </form>
  </div><?php endif; ?>
</aside>
<button id="menutoggle" class="menutoggle" aria-label="Toggle navigation" aria-controls="sidebar" aria-expanded="false">☰</button>
<main class="app-main">
  <header class="app-header">
    <div class="app-commandbar">
      <div class="eyebrow" id="crumb"><?= h($ws) ?></div>
      <div class="row app-actions">
        <input id="globalsearch" class="search" type="search" placeholder="Search posts…" aria-label="Search posts">
        <span class="pill" id="savestatus" role="status">Synced</span>
        <button class="primary" id="add">+ Add content</button>
      </div>
    </div>
    <div class="app-page-title">
      <h1 id="heading">Company Overview</h1>
      <div class="muted" id="subtitle"></div>
    </div>
  </header>
  <nav class="settings-nav" id="settings-nav" aria-label="Settings" hidden></nav>
  <section id="view" aria-live="polite"><div class="empty">Loading…</div></section>
</main>
<div id="dialogs"></div>
<div id="toast" class="toast" role="status" aria-live="polite"></div>
<?php if ($embedded): ?>
  <meta name="master-parent-origin" content="<?= h($parentOrigin) ?>">
  <script src="assets/js/master-view.js?v=<?= filemtime(__DIR__ . '/assets/js/master-view.js') ?>"></script>
<?php endif; ?>
<script src="assets/js/app.js?v=<?= $assetVersion ?>"></script>
</body>
</html>
