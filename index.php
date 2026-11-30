<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/layout.php';
start_session();
security_headers();

$me = current_user();
if (!$me) {
    header('Location: login.php');
    exit;
}
$ws = setting('workspace_name', 'TA Toolkit');
?><!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="csrf" content="<?= h(csrf_token()) ?>">
<title><?= h($ws) ?> · Dashboard</title>
<link rel="icon" href="assets/brand/ta-mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/css/app.css?v=<?= APP_VERSION ?>">
</head>
<body>
<aside id="sidebar">
  <div class="brand"><?= brand_html() ?></div>
  <div class="workspace-tagline">Technical Analysis, Simplified</div>
  <nav class="nav" id="nav" aria-label="Main"></nav>
  <div class="asidefoot">
    <form method="post" action="logout.php" style="margin-top:12px">
      <input type="hidden" name="csrf" value="<?= h(csrf_token()) ?>">
      <button class="wide">Sign out</button>
    </form>
  </div>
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
<script src="assets/js/app.js?v=<?= APP_VERSION ?>"></script>
</body>
</html>
