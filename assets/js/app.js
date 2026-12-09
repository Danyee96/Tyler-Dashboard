/* =====================================================================
   TA Toolkit · Social Command — front-end app (vanilla JS, no build step)
   Sections:  1 core · 2 dialogs/toasts · 3 navigation · 4 overview
              5 calendar + monthly list · 6 post dialog
              8 reports · 9 audience · 10 team · 11 roles · 12 platforms
              13 activity · 14 backup · 15 profile · 16 search + boot
   ===================================================================== */
'use strict';

/* ---------- 1. core ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const CSRF = document.querySelector('meta[name=csrf]').content;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function localDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
let today = localDate(new Date());
let workspaceTimezone;
function workspaceDate() {
  return workspaceTimezone ? new Intl.DateTimeFormat('en-CA', {timeZone:workspaceTimezone, year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date()) : localDate(new Date());
}

const S = {
  me: null, platforms: [], team: [], statuses: {}, undo: null, workspace: {},
  page: 'company', current: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  expanded: null, filter: 'All', assigneeFilter: 'all', statusFilter: 'all',
  posts: [], monthly: [], daysOff: {}, groupOrder: [], templates: null, metrics: null, busy: 0,
};

const can = p => S.me.permissions.includes(p);
const isMine = p => p.assignee_id === S.me.id || p.created_by === S.me.id;
const canEditPost = p => can('content.edit') || (can('content.edit_own') && isMine(p));
const canToggle = p => can('content.complete') && (can('content.edit') || !p.assignee_id || p.assignee_id === S.me.id);
const plat = id => S.platforms.find(p => p.id === Number(id)) || { id, name: 'Unknown', color: '#607a86', types: [], group_name: 'Other', metric_label: 'followers', description: '', url: '' };
const member = id => S.team.find(u => u.id === Number(id));
const activePlatforms = () => S.platforms.filter(p => p.active);
const monthKey = () => localDate(S.current).slice(0, 7);
const lastDay = () => localDate(new Date(S.current.getFullYear(), S.current.getMonth() + 1, 0));
const count = ts => ts.filter(t => t.done).length;
const pct = ts => ts.length ? Math.round(count(ts) / ts.length * 100) : 0;
const pretty = (d, opts = { month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', opts);
const period = () => S.current.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const progress = (ts, p) => `<div class="progress"><i style="width:${p ?? pct(ts)}%"></i></div>`;
const metricNumber = n => n === undefined || n === null || n === '' ? '—' : Number(n).toLocaleString();
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (u, cls = '') => u ? `<span class="avatar ${cls}" style="--c:${esc(u.color)}" title="${esc(u.name)}">${esc(initials(u.name))}</span>` : '';
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysLabel = days => {
  const d = [...(days || [])].sort().join(',');
  if (d === '0,1,2,3,4,5,6') return 'Every day';
  if (d === '1,2,3,4,5') return 'Mon–Fri';
  if (d === '0,6') return 'Weekends';
  return (days || []).slice().sort().map(i => DOW[i]).join(', ') || 'No days';
};
const statusChip = s => `<span class="status ${esc(s)}">${esc(S.statuses[s] || s)}</span>`;
let CLOCK_SKEW = 0; // server timestamps are in the server timezone; correct for the browser's
const ago = ts => {
  if (!ts) return 'never';
  const d = Math.max(0, (Date.now() - CLOCK_SKEW - new Date(ts.replace(' ', 'T')).getTime()) / 1000);
  if (d < 60) return 'just now'; if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago'; if (d < 86400 * 7) return Math.floor(d / 86400) + 'd ago';
  return pretty(ts.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' });
};

function setStatus(t) {
  const el = $('#savestatus');
  if (!el) return;
  el.textContent = t;
  el.dataset.state = t.toLowerCase().replace('…','');
}

async function call(route, body, params) {
  const qs = params ? '&' + new URLSearchParams(params).toString() : '';
  const opt = body !== undefined ? {
    method: 'POST',
    headers: { 'X-CSRF-Token': CSRF, ...(body instanceof FormData ? {} : {'Content-Type':'application/json'}) },
    body: body instanceof FormData ? body : JSON.stringify(body),
  } : {};
  S.busy++; if (body !== undefined) setStatus('Saving…');
  try {
    const res = await fetch('api.php?r=' + route + qs, { credentials: 'same-origin', ...opt });
    let json; try { json = await res.json(); } catch { throw new Error('Server returned an invalid response.'); }
    if (res.status === 401) { location.href = 'login.php'; throw new Error('Signed out'); }
    if (!json.ok) throw new Error(json.error || 'Request failed');
    setStatus('Synced');
    return json.data;
  } catch (e) {
    setStatus(navigator.onLine ? 'Synced' : 'Offline');
    throw e;
  } finally { S.busy--; }
}
const get = (r, params) => call(r, undefined, params);
const post = (r, body = {}) => call(r, body);
/** Run a write; show its error as a toast and return null on failure. */
async function act(r, body, okMsg) {
  try { const d = await post(r, body); if (okMsg) toast(okMsg); return d ?? {}; }
  catch (e) { toast(e.message, { error: true }); return null; }
}

/* ---------- 2. dialogs + toasts ---------- */
function openDialog(html, { cls = '', onMount } = {}) {
  const d = document.createElement('dialog');
  d.className = cls; d.innerHTML = html;
  $('#dialogs').appendChild(d);
  d.addEventListener('close', () => setTimeout(() => d.remove(), 50));
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  $$('[data-close]', d).forEach(b => b.onclick = () => d.close());
  d.showModal();
  onMount && onMount(d);
  return d;
}
function confirmBox(title, text, ok = 'Confirm', danger = true) {
  return new Promise(resolve => {
    let answered = false;
    const d = openDialog(`<h2>${esc(title)}</h2><p class="muted" style="line-height:1.7">${text}</p>
      <div class="actions"><button type="button" data-close>Cancel</button><button type="button" class="primary" id="cb-ok">${esc(ok)}</button></div>`);
    $('#cb-ok', d).onclick = () => { answered = true; d.close(); resolve(true); };
    d.addEventListener('close', () => { if (!answered) resolve(false); });
  });
}
let toastTimer;
function toast(msg, { error = false, action, actionLabel } = {}) {
  const t = $('#toast');
  t.className = 'toast show' + (error ? ' err' : '');
  t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button">${esc(actionLabel || 'Undo')}</button>` : '');
  if (action) $('button', t).onclick = () => { t.className = 'toast'; action(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.className = 'toast', action ? 7000 : 3200);
}

/* ---------- 3. navigation ---------- */
const PAGES = {
  company: { label: 'Company Overview', ic: '◈', perm: 'dashboard.view', title: 'Company Overview', sub: '' },
  customers: { label: 'Customers', ic: '◎', perm: ['customers.view','customers.manage'], title: 'Customers', sub: 'Track signups, campaigns, and customer records.' },
  socials: { label: 'Overview', ic: '◎', perm: ['metrics.view', 'socials.manage'], title: 'Social Overview', sub: 'Audience growth, publishing progress, and today’s posts.' },
  tracking: { label: 'Tracking', ic: '▦', perm: 'content.view', title: 'Social Tracking', sub: 'Record posts and see how they performed.' },
  planner: { label: 'Planning tools', perm: 'content.view', title: 'Planning tools', sub: 'Manage templates, assignments, and scheduled posts.' },
  audience: { label: 'Audience', ic: '↗', perm: 'metrics.view', title: 'Audience', sub: 'Follower and subscriber counts from connected profiles.' },
  reports: { label: 'Reports', ic: '◔', perm: 'reports.view', title: 'Publishing reports', sub: 'Completion, consistency and team performance by month.' },
  overview: { label: 'Publishing overview', perm: 'dashboard.view', title: 'Publishing overview', sub: 'Publishing performance and planning.' },
  'creator-overview': {label:'Overview', ic:'◈', perm:['creators.view','creators.manage'], title:'Creator Overview', sub:'Track creator promotions, sales, and contribution.'},
  'creator-tracking': {label:'Tracking', ic:'▦', perm:['creators.view','creators.manage'], title:'Creator Tracking', sub:'Manage creator profiles, promotion logs, and monthly finances.'},
  sec: { section: 'Workspace' },
  team: { label: 'Team', ic: '☺', perm: 'users.view', title: 'Our team.', sub: 'Who has access, and what they can do.' },
  roles: { label: 'Roles & permissions', ic: '⚿', perm: 'roles.manage', title: 'Roles & permissions.', sub: 'Decide exactly what each role can see and change.' },
  platforms: { label: 'Platforms & templates', ic: '⚙', perm: 'platforms.manage', title: 'Platforms & templates.', sub: 'Channels, content types, daily slots and monthly checklist.' },
  activity: { label: 'Activity log', ic: '☰', perm: 'activity.view', title: 'Activity log.', sub: 'Every change, who made it and when.' },
  data: { label: 'Backup & import', ic: '⇅', perm: ['backup.export', 'backup.import'], title: 'Backup & import.', sub: 'Export everything, or bring in a backup from the old browser dashboard.' },
  apify: { label: 'Apify', title: 'Apify', sub: 'View the credential used for social sync.', superadmin: true },
  profile: { label: 'My profile', ic: '◎', perm: null, title: 'My profile.', sub: 'Your details and password.' },
};
const allowed = k => {
  const page = PAGES[k];
  if (!page) return false;
  if (page.superadmin) return S.me.role.slug === 'superadmin';
  return page.perm === null || (Array.isArray(page.perm) ? page.perm.some(can) : can(page.perm));
};
const settingsPages = ['team', 'roles', 'platforms', 'data', 'apify', 'profile'];
const socialPages = ['tracking', 'audience'];
const socialDetailPages = ['socials', 'overview', 'reports', 'planner'];
let socialNavOpen = false;
const creatorPages = ['creator-overview', 'creator-tracking'];
let creatorNavOpen = false;

function renderNav() {
  let html = '';
  const navLink = (key, child = false) => {
    const page = PAGES[key];
    const active = S.page === key || (key === 'socials' && S.page === 'overview');
    return `<button data-page="${key}" class="${child ? 'social-nav-child' : ''} ${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}><span class="ic">${page.ic}</span>${page.label}</button>`;
  };
  for (const [k, v] of Object.entries(PAGES)) {
    if (v.section) { html += `<div class="navsec">${v.section}</div>`; continue; }
    if (k === settingsPages[0]) {
      const active = settingsPages.includes(S.page);
      html += `<button data-page="settings" ${active ? 'class="active" aria-current="page"' : ''}><span class="ic">⚙</span>Settings</button>`;
    }
    if (k === socialPages[0]) {
      const links = socialPages.filter(allowed).map(key => navLink(key, true)).join('');
      if (links) {
        html += `<button type="button" id="social-nav-toggle" aria-expanded="${socialNavOpen}" aria-controls="social-nav-links">
          <span class="ic" aria-hidden="true">◎</span>Socials<span class="social-nav-chevron" aria-hidden="true"></span></button>
          <div id="social-nav-links" ${socialNavOpen ? '' : 'hidden'}>${links}</div>`;
      }
    }
    if (k === creatorPages[0] && allowed(k)) {
      html += `<button type="button" id="creator-nav-toggle" aria-expanded="${creatorNavOpen}" aria-controls="creator-nav-links">
        <span class="ic" aria-hidden="true">◈</span>Creators<span class="social-nav-chevron" aria-hidden="true"></span></button>
        <div id="creator-nav-links" ${creatorNavOpen ? '' : 'hidden'}>${creatorPages.map(key => navLink(key, true)).join('')}</div>`;
    }
    if (creatorPages.includes(k)) continue;
    if (socialDetailPages.includes(k) || settingsPages.includes(k) || socialPages.includes(k) || !allowed(k)) continue;
    html += navLink(k);
  }
  $('#nav').innerHTML = html;
  $$('#nav [data-page]').forEach(b => b.onclick = () => go(b.dataset.page));
  const creatorToggle = $('#creator-nav-toggle');
  if (creatorToggle) creatorToggle.onclick = () => {
    creatorNavOpen = !creatorNavOpen;
    creatorToggle.setAttribute('aria-expanded', String(creatorNavOpen));
    $('#creator-nav-links').hidden = !creatorNavOpen;
  };
  const toggle = $('#social-nav-toggle');
  if (toggle) toggle.onclick = () => {
    socialNavOpen = !socialNavOpen;
    toggle.setAttribute('aria-expanded', String(socialNavOpen));
    $('#social-nav-links').hidden = !socialNavOpen;
  };
  $('#add').classList.toggle('hidden', !can('content.create'));
}

function go(page, push = true) {
  if (page === 'mine') page = 'tracking';
  if (page === 'settings') page = settingsPages.find(allowed);
  if (!PAGES[page] || PAGES[page].section || !allowed(page)) page = ['company','socials','tracking','customers','profile'].find(allowed);
  S.page = page;
  if (creatorPages.includes(page)) creatorNavOpen = true;
  if (socialPages.includes(page) || socialDetailPages.includes(page)) socialNavOpen = true;
  if (push && location.hash !== '#/' + page) history.pushState(null, '', '#/' + page);
  $('#sidebar').classList.remove('open');
  $('#menutoggle').setAttribute('aria-expanded', 'false');
  return render();
}
window.addEventListener('popstate', () => go(location.hash.replace('#/', '') || 'company', false));

async function render() {
  const v = PAGES[S.page];
  const inSettings = settingsPages.includes(S.page);
  $('#heading').textContent = inSettings ? 'Settings' : v.title;
  $('#subtitle').textContent = v.sub;
  document.title = `${v.label} · ${S.workspace.name}`;
  renderNav();
  const settingsNav = $('#settings-nav');
  settingsNav.hidden = !inSettings;
  settingsNav.innerHTML = inSettings ? settingsPages.filter(allowed).map(page =>
    `<button data-settings-page="${page}" ${S.page === page ? 'aria-current="page"' : ''}>${esc(PAGES[page].label)}</button>`
  ).join('') : '';
  $$('[data-settings-page]', settingsNav).forEach(button => button.onclick = () => go(button.dataset.settingsPage));
  try {
    await ({ company: renderCompany, customers: renderCustomers, 'creator-overview': renderCreators, 'creator-tracking': renderCreators, overview: renderOverview, tracking: renderTracker, planner: renderTracking, reports: renderReports, socials: renderSocials, audience: renderAudience, team: renderTeam,
      roles: renderRoles, platforms: renderPlatforms, activity: renderActivity, data: renderData, apify: renderApifySettings, profile: renderProfile })[S.page]();
  } catch (e) {
    $('#view').innerHTML = `<div class="notice warn">Couldn't load this page: ${esc(e.message)} <button onclick="render()">Retry</button></div>`;
  }
}
const refresh = () => render();

/* shared task line (original checklist row + assignee/status) */
function taskHTML(t, { showDate = false } = {}) {
  const p = plat(t.platform_id), u = member(t.assignee_id);
  const overdue = !t.done && t.date < today;
  return `<div class="task ${t.done ? 'done' : ''}" ${canEditPost(t) ? `draggable="true" data-drag="${t.id}"` : ''}>
    <input type="checkbox" data-check="${t.id}" ${t.done ? 'checked' : ''} ${canToggle(t) ? '' : 'disabled'} aria-label="Mark ${esc(p.name + ' ' + (t.title || t.type))} published">
    <div class="info"><div class="tasktitle">${esc(t.title || t.type)}</div>
      <div class="taskmeta">${showDate ? `<b>${pretty(t.date, { weekday: 'short', month: 'short', day: 'numeric' })}</b> · ` : ''}${esc(p.name)} · ${esc(t.type)}${t.time ? ' · ' + esc(t.time) : ''}${u ? ' · ' + esc(u.name) : ''}${t.owner ? ' · ' + esc(t.owner) : ''}${overdue ? ' · <span class="overdue">Past due</span>' : ''}${t.status !== 'planned' && !t.done ? ' ' + statusChip(t.status) : ''}${t.comments ? ` · 💬 ${t.comments}` : ''}${t.monthly_item_id ? ' <span class="badge amber">Monthly</span>' : ''}</div>
      ${t.notes ? `<div class="taskmeta">${esc(t.notes)}</div>` : ''}
      ${t.link ? `<a style="display:inline-block;margin-top:5px;font-size:12px" href="${esc(t.link)}" target="_blank" rel="noopener">Open post / working link ↗</a>` : ''}</div>
    ${u ? avatar(u, 'sm') : ''}
    <button class="iconbtn" data-edit="${t.id}" aria-label="${canEditPost(t) ? 'Edit' : 'View'} post">${canEditPost(t) ? 'Edit' : 'View'}</button></div>`;
}
function bindTasks(root, after = refresh) {
  $$('[data-check]', root).forEach(b => b.onchange = async () => {
    const r = await act('posts.toggle', { id: Number(b.dataset.check), done: b.checked });
    if (!r) b.checked = !b.checked; else after();
  });
  $$('[data-edit]', root).forEach(b => b.onclick = () => openPost(Number(b.dataset.edit)));
  $$('[data-drag]', root).forEach(el => el.ondragstart = e => { e.dataTransfer.setData('text/post', el.dataset.drag); e.dataTransfer.effectAllowed = 'move'; });
}

/* ---------- 4. overview ---------- */
/* ---------- company and customers ---------- */
const customerView = { period:'all', from:'', to:'', q:'', page:0 };
const customerDateLabel = day => day ? pretty(day, {month:'short', day:'numeric', year:'numeric'}) : '—';
const isCustomerDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && localDate(new Date(value + 'T12:00:00')) === value;

function customerDateField(name, label, value) {
  return `<div class="customer-date-field">
    <label for="customer-date-${name}">${label}</label>
    <div class="customer-date-input">
      <input type="text" name="${name}" id="customer-date-${name}" placeholder="YYYY-MM-DD" maxlength="10" value="${esc(value)}" autocomplete="off">
      <button type="button" class="customer-date-trigger" data-date-field="${name}" aria-label="Choose ${label.toLowerCase()} date" aria-haspopup="dialog"><span aria-hidden="true">▦</span></button>
    </div>
  </div>`;
}

function openCustomerDatePicker(input, trigger, today) {
  const selected = isCustomerDate(input.value) ? input.value : '';
  const view = new Date((selected || today) + 'T12:00:00');
  view.setDate(1);
  const dialog = openDialog(`<div class="row between customer-picker-header">
    <h2 id="customer-picker-month" aria-live="polite"></h2>
    <div class="calendar-stepper"><button type="button" data-month-offset="-1" aria-label="Previous month">←</button>
      <button type="button" data-month-offset="1" aria-label="Next month">→</button></div>
  </div>
  <div class="customer-picker-grid" id="customer-picker-grid"></div>
  <div class="row between customer-picker-footer"><button type="button" data-picker-value="">Clear</button>
    <button type="button" data-picker-value="${esc(today)}">Today</button></div>`, {cls:'customer-date-picker'});
  dialog.setAttribute('aria-label', trigger.getAttribute('aria-label'));
  const grid = $('#customer-picker-grid', dialog);
  const renderMonth = focusDate => {
    $('#customer-picker-month', dialog).textContent = view.toLocaleDateString('en-US', {month:'long', year:'numeric'});
    const offset = (view.getDay() + 6) % 7;
    const first = new Date(view);
    first.setDate(1 - offset);
    const shownMonth = localDate(view).slice(0, 7);
    const preferred = [selected, today].find(date => date.startsWith(shownMonth));
    const tabDate = focusDate || preferred || localDate(view);
    const days = Array.from({length:42}, (_, i) => {
      const day = new Date(first);
      day.setDate(first.getDate() + i);
      const key = localDate(day);
      return `<button type="button" data-picker-value="${key}" class="${day.getMonth() === view.getMonth() ? '' : 'outside'}"
        tabindex="${key === tabDate ? 0 : -1}" aria-label="${esc(pretty(key,{dateStyle:'full'}))}" aria-pressed="${key === selected}" ${key === today ? 'aria-current="date"' : ''}>${day.getDate()}</button>`;
    });
    grid.innerHTML = [...DOW.slice(1), DOW[0]].map(day => `<span class="customer-picker-weekday" aria-hidden="true">${day.slice(0,2)}</span>`).join('') + days.join('');
    if (focusDate) $(`[data-picker-value="${focusDate}"]`,grid)?.focus();
  };
  const setPosition = () => {
    const field = trigger.closest('.customer-date-input').getBoundingClientRect();
    const left = Math.max(12, Math.min(field.left, innerWidth - dialog.offsetWidth - 12));
    const top = field.bottom + 8 + dialog.offsetHeight <= innerHeight - 12 ? field.bottom + 8 :
      Math.max(12, field.top - dialog.offsetHeight - 8);
    dialog.style.left = left + 'px';
    dialog.style.top = top + 'px';
  };
  renderMonth(selected || today);
  setPosition();
  window.addEventListener('resize', setPosition);
  dialog.addEventListener('close', () => {
    window.removeEventListener('resize', setPosition);
    trigger.focus();
  }, {once:true});
  dialog.addEventListener('click', e => {
    const choice = e.target.closest('[data-picker-value]');
    if (choice) {
      input.value = choice.dataset.pickerValue;
      dialog.close();
    }
    const direction = e.target.closest('[data-month-offset]');
    if (direction) {
      view.setMonth(view.getMonth() + Number(direction.dataset.monthOffset));
      renderMonth();
    }
  });
  grid.addEventListener('keydown', e => {
    const offset = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7}[e.key];
    const current = e.target.dataset.pickerValue;
    if (!offset || !current) return;
    e.preventDefault();
    const next = new Date(current + 'T12:00:00');
    next.setDate(next.getDate() + offset);
    view.setFullYear(next.getFullYear(), next.getMonth(), 1);
    renderMonth(localDate(next));
  });
}

const companyView = {days:30, metric:'customers'};

async function renderCompany() {
  const days = companyView.days;
  const d = await get('company.overview', {days});
  if (S.page !== 'company' || companyView.days !== days) return;
  const audience = Object.entries(d.audience).sort((a,b) => b[1] - a[1]);
  const totalAudience = audience.length ? audience.reduce((total, [,count]) => total + count, 0) : null;
  const analytics = canViewSocials();
  const tiles = [
    ...(d.customers === null ? [] : [['Customers', d.customers, d.customer_coverage ? 'Export through ' + customerDateLabel(d.customer_coverage) : 'Import a CSV to get started', 'customers', '◎', 'mint']]),
    ...(analytics ? [
      ['Content published', d.posts, 'Imported from connected profiles', 'tracking', '▦', 'blue'],
      ['Total views', d.views, 'Reported channel and post views', 'tracking', '▷', 'lilac'],
      ['Followers and subscribers', totalAudience, `${audience.length} reporting platform${audience.length === 1 ? '' : 's'}`, 'socials', '↗', 'gold']
    ] : []),
  ];
  const trends = Object.keys(d.trends);
  if (!trends.includes(companyView.metric)) companyView.metric = trends[0];
  $('#view').innerHTML = `
  ${tiles.length ? `<div class="statgrid company-kpis">${tiles.map(([label,value,note,page,glyph,tone]) => `<button class="card company-kpi" data-company-page="${page}" data-kpi-tone="${tone}">
      <span class="row between"><span class="company-kpi-icon" aria-hidden="true">${glyph}</span><span class="company-kpi-arrow" aria-hidden="true">↗</span></span>
      <span class="company-kpi-label">${label}</span><strong class="big">${metricNumber(value)}</strong><span class="statline">${esc(note)}</span></button>`).join('')}</div>` : ''}
  <div class="section company-insights">
  ${trends.length || analytics ? `<div class="company-stack">
    ${trends.length ? `<section class="card company-trend"><div class="row between">
      <h2>Performance over time</h2><div class="company-segment" role="group" aria-label="Trend date range">${[7,30,90].map(n =>
        `<button type="button" data-company-days="${n}" aria-pressed="${n===days}">${n}D</button>`).join('')}</div></div>
      ${trends.length > 1 ? `<div class="row company-trend-options" role="group" aria-label="Trend metric">${trends.map(metric =>
        `<button type="button" data-company-metric="${metric}" aria-pressed="${metric===companyView.metric}">${metric==='customers'?'Customer signups':'Published posts'}</button>`).join('')}</div>` : ''}
      <div id="company-trend-plot"></div></section>` : ''}
  </div>` : ''}
  <div class="company-stack">
    ${analytics ? `<section class="card company-audience"><div class="row between"><h2>Social audience</h2><button class="iconbtn company-panel-link" data-company-page="socials">View profiles →</button></div>
      ${audience.length ? `<div class="company-audience-total"><strong class="big">${metricNumber(totalAudience)}</strong><span class="muted small">Followers and subscribers</span></div>
        <div class="company-audience-bars">${audience.map(([label,count],i) => {
          const share=totalAudience ? count/totalAudience*100 : 0;
          return `<div class="company-audience-item"><div class="row between"><span>${esc(label)}</span><strong>${metricNumber(count)}</strong></div>
            <div class="company-audience-track" aria-hidden="true"><i data-bar-tone="${i%5}" style="width:${share.toFixed(2)}%"></i></div></div>`;
        }).join('')}</div>
        <p class="muted small">People may follow more than one platform.</p>` : '<p class="muted">Connect social profiles to see audience totals.</p>'}
    </section>` : ''}
    <section class="card"><div class="row between"><h2>Activity feed</h2>${can('activity.view') ? '<button class="iconbtn company-panel-link" data-company-page="activity">Activity log →</button>' : ''}</div>
      <div class="list company-activity">${d.activity.length ? d.activity.map(activityLine).join('') : '<p class="muted">No activity to show.</p>'}</div>
    </section>
  </div>
  </div>`;
  $$('[data-company-page]').forEach(b => b.onclick = () => {
    return go(b.dataset.companyPage);
  });
  bindPublishedImages($('#view'));
  const plot = () => {
    const metric = companyView.metric, trend = d.trends[metric];
    if (!trend) return;
    const customer = metric === 'customers';
    const series = customerSeries(trend);
    const total = series.at(-1)?.total ?? 0;
    $('#company-trend-plot').innerHTML = `<div class="company-trend-summary"><strong>${series.length ? metricNumber(total) : '—'}</strong>
      <span>${customer ? 'customer signups' : 'imported posts'}</span></div>
      ${customerChart(series,false,{title:customer?'Daily customer signups':'Daily published posts', empty:customer?'No customer export covers this period.':'No published posts in this period.'})}`;
    bindCustomerCharts(series, customer ? d.customer_coverage : null, customer ? 'customers added' : 'published posts');
    $$('[data-company-metric]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.companyMetric===metric)));
  };
  $$('[data-company-metric]').forEach(b => b.onclick = () => {companyView.metric=b.dataset.companyMetric; plot();});
  $$('[data-company-days]').forEach(b => b.onclick = async () => {
    companyView.days = Number(b.dataset.companyDays);
    await refresh();
    $(`[data-company-days="${companyView.days}"]`)?.focus();
  });
  plot();
}

function customerSeries(report) {
  const points = Object.fromEntries(report.daily.map(row => [row.day, row.count]));
  if (!report.from || !report.to || report.from > report.to) return [];
  const first = new Date(report.from + 'T00:00:00Z'), last = new Date(report.to + 'T00:00:00Z');
  const days = Math.round((last - first) / 86400000) + 1;
  const labels = days > 366 ? Object.keys(points) : Array.from({length:days}, (_, i) =>
    new Date(+first + i * 86400000).toISOString().slice(0,10));
  let total = 0;
  return labels.map(day => ({day, count:points[day] || 0, total:total += points[day] || 0}));
}

function customerChart(series, cumulative, options = {}) {
  const title = options.title || (cumulative ? 'Cumulative customers' : 'New customers per day');
  if (!series.length) return `<section class="card"><h2>${title}</h2><div class="empty">${esc(options.empty || 'No customers in this period.')}</div></section>`;
  const values = series.map(p => cumulative ? p.total : p.count);
  const width = 480, height = 158, left = 40, right = 464, top = 12, baseline = 131;
  const max = Math.max(1, ...values);
  const tickStep = Math.ceil(max/4);
  const peak = Math.ceil(max/tickStep)*tickStep;
  const x = i => left + (i + 0.5) * (right-left)/series.length;
  const y = v => baseline - v/peak * (baseline-top);
  const coords = values.map((v,i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`);
  const step = Math.max(1, Math.ceil(series.length/6));
  const grid = Array.from({length:peak/tickStep+1}, (_, i) => i*tickStep).map(tick => `<line x1="${left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}"/>
    <text x="${left-6}" y="${y(tick)+4}" text-anchor="end">${tick.toLocaleString()}</text>`).join('');
  const bars = values.map((v,i) => {
    const bar = (right-left)/series.length*.68;
    return `<rect x="${x(i)-bar/2}" y="${y(v)}" width="${bar}" height="${baseline-y(v)}" rx="1" class="customer-chart-bar"/>`;
  }).join('');
  const marks = series.map((p,i) => i % step === 0 ? `<text x="${x(i)}" y="149" text-anchor="middle">${pretty(p.day)}</text>` : '').join('');
  return `<section class="card customer-chart-card"><h2>${title}</h2>
    <div class="customer-chart-plot"><svg class="customer-chart" data-peak="${peak}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}">
      ${grid}${marks}
      ${cumulative ? `<polygon points="${x(0)},${baseline} ${coords.join(' ')} ${x(values.length-1)},${baseline}" class="customer-chart-area"/>
        <polyline points="${coords.join(' ')}" class="customer-chart-line"/>
        <circle cx="${x(0)}" cy="${y(values[0])}" r="3" class="customer-chart-point"/>` : bars}
      <line class="customer-chart-cursor" x1="0" x2="0" y1="${top}" y2="${baseline}"/>
    </svg><div class="customer-chart-tooltip" hidden aria-hidden="true"><strong></strong><span></span></div></div>
    <input class="customer-chart-selector" aria-label="Explore ${title.toLowerCase()} by day" type="range" min="0" max="${series.length-1}" value="${series.length-1}">
    <p class="muted small customer-chart-caption"></p>
  </section>`;
}

function bindCustomerCharts(series, partialDay, unit = 'customers added') {
  $$('.customer-chart-card').forEach(card => {
    const graph = $('.customer-chart', card), input = $('.customer-chart-selector', card);
    const cursor = $('.customer-chart-cursor', graph), point = $('.customer-chart-point', graph);
    const tooltip = $('.customer-chart-tooltip', card);
    const plot = tooltip.parentElement;
    const select = (index, showTooltip = false) => {
      input.value = index;
      const day = series[index];
      const x = 40 + (index+.5)*424/series.length;
      cursor.setAttribute('x1', x);
      cursor.setAttribute('x2', x);
      if (point) {
        point.setAttribute('cx', x);
        point.setAttribute('cy', 131 - day.total/Number(graph.dataset.peak)*119);
      }
      const description = `${customerDateLabel(day.day)}${day.day === partialDay ? ' (partial)' : ''} · ${metricNumber(day.count)} ${unit} · ${metricNumber(day.total)} in period to date`;
      input.setAttribute('aria-valuetext', description);
      $('.customer-chart-caption', card).textContent = description;
      if (!showTooltip) return;
      $('strong', tooltip).textContent = customerDateLabel(day.day) + (day.day === partialDay ? ' (partial)' : '');
      $('span', tooltip).textContent = `${metricNumber(day.count)} ${unit}`;
      tooltip.hidden = false;
      const matrix = graph.getScreenCTM();
      if (matrix) {
        const anchor = new DOMPoint(x, 0).matrixTransform(matrix).x - plot.getBoundingClientRect().left;
        tooltip.style.left = Math.max(0, Math.min(plot.clientWidth - tooltip.offsetWidth, anchor - tooltip.offsetWidth / 2)) + 'px';
      }
    };
    input.oninput = input.onfocus = () => select(Number(input.value), true);
    input.onblur = graph.onpointerleave = () => { tooltip.hidden = true; };
    graph.onpointermove = event => {
      const matrix = graph.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const x = (point.x-40)/424;
      select(Math.min(series.length-1, Math.max(0, Math.floor(x*series.length))), true);
    };
    graph.onclick = graph.onpointermove;
    select(series.length-1);
  });
}

const creatorStatuses = ['Active', 'Inactive', 'Pending'];
const creatorTabs = new Map();
const creatorNoteDrafts = new Map();
const creatorFilter = {overview:'All', tracking:'All', id:'', period:'all', from:'', to:'', month:''};
const creatorCurrency = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
const creatorMoney = cents => creatorCurrency.format(cents / 100);
const creatorSum = (rows, key) => rows.reduce((sum, row) => sum + Number(row[key]), 0);
const creatorEarnings = row => Number(row.retainer) + Number(row.commission);
const creatorContribution = row => Number(row.revenue) - creatorEarnings(row) - Number(row.costs);
const creatorDate = date => pretty(date, {month:'short', day:'numeric', year:'numeric'});
const creatorMonth = month => pretty(month + '-01', {month:'long', year:'numeric'});

function creatorStats(creator, posts = creator.posts, months = creator.months, partial = false) {
  return `<dl class="creator-stats"><div><dt>Promotions</dt><dd>${posts.length}</dd></div>
    <div><dt>Tracked views</dt><dd>${metricNumber(creatorSum(posts,'views'))}</dd></div>
    <div><dt>Toolkit sales</dt><dd>${partial ? '—' : metricNumber(creatorSum(months,'sales'))}</dd></div></dl>`;
}

function creatorIdentity(creator) {
  return `<div class="row creator-identity">
    ${trackerLink(creator.photo) ? `<img class="creator-avatar" src="${esc(creator.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` :
      `<span class="avatar creator-avatar" aria-hidden="true">${esc(initials(creator.name))}</span>`}
    <div><h2>${esc(creator.name)}</h2><span class="muted">${esc(creator.platform)}</span></div>
    ${can('creators.manage') ? `<select data-creator-set-status="${Number(creator.id)}" aria-label="Status for ${esc(creator.name)}">
      ${creatorStatuses.map(status => `<option ${status === creator.status ? 'selected' : ''}>${status}</option>`).join('')}</select>` :
      `<span class="pill creator-status" data-status="${esc(creator.status)}">${esc(creator.status)}</span>`}
  </div>`;
}

function creatorStatusFilters(scope) {
  return `<div class="company-segment" role="group" aria-label="Creator status">${['All', ...creatorStatuses].map(status =>
    `<button data-creator-status="${status}" aria-pressed="${creatorFilter[scope] === status}">${status}</button>`).join('')}</div>`;
}

function creatorOverview(creators) {
  const {period, month, from, to} = creatorFilter;
  const monthEnd = value => trackerShift(trackerShift(value + '-28', 4).slice(0,7) + '-01', -1);
  const start = period === 'month' ? month + '-01' : period === 'range' ? from : '';
  const end = period === 'month' && month ? monthEnd(month) : period === 'range' ? to : '9999-12-31';
  const valid = period === 'all' || Boolean(start && end && start <= end && (period !== 'month' || month));
  let partial = false;
  const filtered = creators.map(creator => {
    let incomplete = false;
    const posts = creator.posts.filter(row => row.post_date >= start && row.post_date <= end);
    const months = creator.months.filter(row => {
      if (row.report_date) return row.report_date >= start && row.report_date <= end;
      const first = row.month + '-01', last = monthEnd(row.month);
      if (first > end || last < start) return false;
      if (first < start || last > end) { incomplete = true; return false; }
      return true;
    });
    partial ||= incomplete;
    return {creator, posts, months, incomplete};
  });
  const posts = filtered.flatMap(row => row.posts), months = filtered.flatMap(row => row.months);
  const measures = [
    ['Promotions posted', metricNumber(posts.length)], ['Tracked views', metricNumber(creatorSum(posts,'views'))],
    ['Toolkit sales', metricNumber(creatorSum(months,'sales'))], ['Revenue generated', creatorMoney(creatorSum(months,'revenue'))],
    ['Total spent', creatorMoney(months.reduce((sum,row) => sum + creatorEarnings(row) + Number(row.costs), 0))],
    ['Company contribution', creatorMoney(months.reduce((sum,row) => sum + creatorContribution(row), 0))],
  ];
  return `<div class="row creator-period">
    <label>Reporting period<select id="creator-period">
      ${[['all','All time'],['month','Month'],['range','Specific dates']].map(([value,label]) => `<option value="${value}" ${period===value ? 'selected' : ''}>${label}</option>`).join('')}
    </select></label>
    ${period === 'month' ? `<label>Month<input type="month" data-creator-period="month" value="${esc(month)}"></label>` : ''}
    ${period === 'range' ? `<label>From<input type="date" data-creator-period="from" value="${esc(from)}"></label>
      <label>Through<input type="date" data-creator-period="to" value="${esc(to)}"></label>` : ''}
  </div>${valid ? `<div class="statgrid creator-metrics">${measures.map(([label,value], index) =>
    `<div class="card"><span class="muted">${label}</span><div class="big">${partial && index >= 2 ? '—' : value}</div></div>`).join('')}</div>
    ${partial ? '<p class="notice">Sales and finance totals require a full month or a reporting date for each overlapping finance record.</p>' : ''}
    <div class="section creator-roster">${filtered.map(({creator,posts,months,incomplete}) => `<article class="card">
      ${creatorIdentity(creator)}${creatorStats(creator,posts,months,incomplete)}
      ${creator.tasks.some(task => !Number(task.done)) ? `<div class="creator-next"><span class="muted small">Next step</span>
        <button data-creator-open="${Number(creator.id)}" data-open-tasks>${esc(creator.tasks.find(task => !Number(task.done)).title)} →</button></div>` : ''}
      <button data-creator-open="${Number(creator.id)}">Open tracker →</button></article>`).join('') || '<p class="muted">No creators match this status.</p>'}</div>`
  : '<p class="notice">Choose a valid reporting period.</p>'}`;
}

function creatorRecords(creator, mode) {
  const content = mode === 'content';
  const records = content ? creator.posts : creator.months;
  const manage = can('creators.manage');
  const headers = content ? ['Date','Content type','Link','Views','Timestamp','Grade','Notes'] :
    ['Month','Sales','Revenue','Retainer','Commission','Other costs','Creator earnings','Company contribution'];
  return `<div class="row between"><h3>${content ? 'Content tracking' : 'Monthly finances'}</h3>
    ${manage ? `<button data-creator-record="new" data-kind="${mode}">+ Add ${content ? 'promotion' : 'month'}</button>` : ''}</div>
    ${content ? '' : `<dl class="creator-stats creator-financial-stats">
      ${[['Revenue generated',creatorSum(records,'revenue')],['Creator earnings',records.reduce((sum,row)=>sum+creatorEarnings(row),0)],
      ['Company contribution',records.reduce((sum,row)=>sum+creatorContribution(row),0)]].map(([label,value]) =>
        `<div><dt>${label}</dt><dd>${creatorMoney(value)}</dd></div>`).join('')}</dl>`}
    ${records.length ? `<div class="tablewrap" tabindex="0" aria-label="${content ? 'Promotion log' : 'Finance log'}"><table class="grid">
      <thead><tr>${headers.map(label => `<th scope="col">${label}</th>`).join('')}${manage ? '<th scope="col">Actions</th>' : ''}</tr></thead>
      <tbody>${records.map(row => {
        const cells = content ? [creatorDate(row.post_date), esc(row.type),
          trackerLink(row.link) ? `<a href="${esc(row.link)}" target="_blank" rel="noopener noreferrer">Open post ↗</a>` : '—',
          metricNumber(row.views), esc(row.stamp || '—'), esc(row.grade || '—'),
          row.notes ? `<details><summary>View note</summary><p>${esc(row.notes)}</p></details>` : '—'] :
          [creatorMonth(row.month), metricNumber(row.sales), ...['revenue','retainer','commission','costs'].map(key => creatorMoney(row[key])),
            creatorMoney(creatorEarnings(row)), creatorMoney(creatorContribution(row))];
        return `<tr>${cells.map(cell => `<td>${cell}</td>`).join('')}${manage ?
          `<td><button class="iconbtn" data-creator-record="${Number(row.id)}" data-kind="${mode}">Edit</button></td>` : ''}</tr>`;
      }).join('')}</tbody></table></div>` : `<p class="muted">No ${content ? 'promotions' : 'months'} logged yet.</p>`}`;
}

function creatorTasks(creator) {
  const manage = can('creators.manage');
  const note = creatorNoteDrafts.get(Number(creator.id)) ?? creator.note;
  return `<section><h3>To-do list</h3>
    ${creator.tasks.length ? `<ul class="creator-checklist">${creator.tasks.map(task => `<li class="row between">
      <label class="check"><input type="checkbox" data-creator-task="${Number(task.id)}" ${Number(task.done) ? 'checked' : ''} ${manage ? '' : 'disabled'}>
        <span>${esc(task.title)}</span></label>
      ${manage ? `<button class="iconbtn" data-edit-task="${Number(task.id)}" aria-label="Edit task ${esc(task.title)}">Edit</button>` : ''}
    </li>`).join('')}</ul>` : '<p class="muted">No tasks yet.</p>'}
    ${manage ? `<form class="row creator-add-task" data-add-task>
      <input name="title" required maxlength="240" aria-label="New task" placeholder="What needs to happen next?">
      <button class="primary">Add task</button></form>` : ''}
    <form class="creator-task-notes" data-creator-note>
      <label>Notes<textarea name="note" aria-label="Notes" maxlength="5000" ${manage ? '' : 'readonly'}>${esc(note)}</textarea></label>
      ${manage ? '<button>Save notes</button>' : ''}
    </form></section>`;
}

function creatorTracking(creators) {
  const visible = creators.filter(creator => !creatorFilter.id || String(creator.id) === creatorFilter.id);
  return `<div class="row between creator-tracking-tools"><label>Creator<select id="creator-filter"><option value="">All creators</option>
    ${creators.map(creator => `<option value="${Number(creator.id)}" ${creatorFilter.id === String(creator.id) ? 'selected' : ''}>${esc(creator.name)}</option>`).join('')}</select></label>
    ${can('creators.manage') ? '<button class="primary" data-edit-creator="new">+ Add creator</button>' : ''}</div>
    <div class="creator-lane">${visible.map(creator => {
      const id = Number(creator.id), mode = creatorTabs.get(id) || 'content';
      return `<article class="card creator-portal" data-creator-id="${id}">
        <div class="row between">${creatorIdentity(creator)}
          ${can('creators.manage') ? `<button data-edit-creator="${id}">Edit creator</button>` : ''}</div>
        ${creatorStats(creator)}
        <div class="company-segment creator-toggle" role="group" aria-label="${esc(creator.name)} records">
          ${[['content','Content'],['finances','Finances'],['tasks','To-do list']].map(([key,label]) => `<button data-creator-mode="${key}" aria-pressed="${key===mode}">${label}</button>`).join('')}
        </div>${mode === 'tasks' ? creatorTasks(creator) : creatorRecords(creator, mode)}
      </article>`;
    }).join('') || '<p class="muted">No creators match this status.</p>'}</div>`;
}

function creatorField(label, key, value, type = 'text', attrs = '') {
  return `<label>${label}<input name="${key}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
}

function creatorForm(title, fields, route, base, remove = false) {
  const dialog = openDialog(`<form><div class="dlghead"><h2>${esc(title)}</h2><button class="iconbtn" type="button" data-close aria-label="Close">✕</button></div>
    <div class="formgrid">${fields}</div><div class="actions">${remove ? '<button type="button" class="danger" data-creator-remove>Delete</button>' : ''}
    <button type="button" data-close>Cancel</button><button class="primary">Save</button></div></form>`);
  const form = $('form', dialog);
  const save = async (values, message) => {
    const controls = $$('button', form);
    controls.forEach(button => button.disabled = true);
    if (await act(route, {...base,...values}, message)) { dialog.close(); refresh(); }
    else controls.forEach(button => button.disabled = false);
  };
  form.onsubmit = event => { event.preventDefault(); save(Object.fromEntries(new FormData(form)), 'Saved'); };
  const del = $('[data-creator-remove]', form);
  if (del) del.onclick = async () => {
    if (await confirmBox('Delete this record?', 'The entry will be removed from the creator’s totals.', 'Delete')) save({remove:true}, 'Record deleted');
  };
}

function editCreator(creator = {}) {
  creatorForm(creator.id ? 'Edit creator' : 'Add creator', [
    creatorField('Name','name',creator.name,'text','required maxlength="120"'),
    creatorField('Platform or handle','platform',creator.platform,'text','required maxlength="120"'),
    creatorField('Photo URL (optional)','photo',creator.photo,'url','maxlength="1000"'),
    `<label>Status<select name="status">${['Pending','Active','Inactive'].map(status => `<option ${status===creator.status ? 'selected' : ''}>${status}</option>`).join('')}</select></label>`,
  ].join(''), 'creators.save', {id:creator.id});
}

function editCreatorRecord(creator, mode, row = {}) {
  const content = mode === 'content';
  const fields = content ? [
    creatorField('Content type','type',row.type,'text','required maxlength="60"'),
    creatorField('Post date','post_date',row.post_date || today,'date','required'),
    creatorField('Link','link',row.link,'url','maxlength="1000"'),
    creatorField('Views','views',row.views ?? 0,'number','required min="0" max="999999999999" step="1"'),
    creatorField('Timestamp','stamp',row.stamp,'text','maxlength="20" placeholder="4:18"'),
    creatorField('Grade','grade',row.grade,'text','maxlength="12" placeholder="A"'),
    `<label class="creator-notes">Notes<textarea name="notes" maxlength="240">${esc(row.notes)}</textarea></label>`,
  ] : [
    creatorField('Month','month',row.month || today.slice(0,7),'month','required'),
    creatorField('Reporting date (optional)','report_date',row.report_date,'date'),
    creatorField('Toolkit sales','sales',row.sales ?? 0,'number','required min="0" max="999999999999" step="1"'),
    ...[['revenue','Revenue'],['retainer','Retainer'],['commission','Commission'],['costs','Other direct costs']].map(([key,label]) =>
      creatorField(label + ' (USD)',key,((row[key] || 0)/100).toFixed(2),'number','required min="0" max="999999999.99" step="0.01"')),
  ];
  creatorForm(`${row.id ? 'Edit' : 'Add'} ${content ? 'promotion' : 'month'}`, fields.join(''),
    'creators.record', {creator_id:creator.id, kind:mode, id:row.id}, Boolean(row.id));
}

async function renderCreators() {
  const page = S.page;
  const scope = page === 'creator-tracking' ? 'tracking' : 'overview';
  const data = await get('creators.list');
  if (S.page !== page) return;
  creatorFilter.month ||= today.slice(0,7);
  creatorFilter.from ||= today;
  creatorFilter.to ||= today;
  const draw = () => {
    const creators = data.creators.filter(creator => creatorFilter[scope] === 'All' || creator.status === creatorFilter[scope]);
    if (scope === 'tracking' && !creators.some(creator => String(creator.id) === creatorFilter.id)) creatorFilter.id = '';
    const view = $('#view');
    view.innerHTML = `<div class="row creator-filters">${creatorStatusFilters(scope)}</div>${scope === 'overview' ? creatorOverview(creators) : creatorTracking(creators)}`;
    $$('[data-creator-status]', view).forEach(button => button.onclick = () => { creatorFilter[scope] = button.dataset.creatorStatus; draw(); });
    const period = $('#creator-period', view);
    if (period) period.onchange = () => { creatorFilter.period = period.value; draw(); };
    $$('[data-creator-period]', view).forEach(input => input.onchange = () => { creatorFilter[input.dataset.creatorPeriod] = input.value; draw(); });
    const filter = $('#creator-filter', view);
    if (filter) filter.onchange = () => { creatorFilter.id = filter.value; draw(); };
    $$('[data-creator-open]', view).forEach(button => button.onclick = () => {
      creatorFilter.id = button.dataset.creatorOpen;
      creatorFilter.tracking = 'All';
      if (button.hasAttribute('data-open-tasks')) creatorTabs.set(Number(button.dataset.creatorOpen), 'tasks');
      go('creator-tracking');
    });
    const find = id => data.creators.find(creator => String(creator.id) === id);
    $$('[data-creator-set-status]', view).forEach(select => select.onchange = async () => {
      const creator = find(select.dataset.creatorSetStatus);
      const status = select.value;
      select.disabled = true;
      if (await act('creators.status', {id:creator.id,status}, 'Creator status updated')) creator.status = status;
      if (S.page === page && select.isConnected) draw();
    });
    $$('[data-edit-creator]', view).forEach(button => button.onclick = () => editCreator(find(button.dataset.editCreator)));
    $$('[data-creator-mode]', view).forEach(button => button.onclick = () => {
      creatorTabs.set(Number(button.closest('[data-creator-id]').dataset.creatorId), button.dataset.creatorMode);
      draw();
    });
    const creatorFor = control => find(control.closest('[data-creator-id]').dataset.creatorId);
    $$('[data-creator-task]', view).forEach(input => input.onchange = async () => {
      const creator = creatorFor(input), task = creator.tasks.find(row => String(row.id) === input.dataset.creatorTask);
      const done = input.checked;
      input.disabled = true;
      if (await act('creators.task', {creator_id:creator.id, id:task.id, done})) task.done = done ? 1 : 0;
      input.checked = Boolean(Number(task.done));
      input.disabled = false;
    });
    $$('[data-edit-task]', view).forEach(button => button.onclick = () => {
      const creator = creatorFor(button), task = creator.tasks.find(row => String(row.id) === button.dataset.editTask);
      creatorForm('Edit task', creatorField('Task','title',task.title,'text','required maxlength="240"'),
        'creators.task', {creator_id:creator.id,id:task.id}, true);
    });
    $$('[data-add-task]', view).forEach(form => form.onsubmit = async event => {
      event.preventDefault();
      const creator = creatorFor(form);
      const title = form.elements.title.value.trim();
      const button = $('button', form);
      button.disabled = true;
      const result = await act('creators.task', {creator_id:creator.id,title}, 'Task added');
      if (result) {
        creator.tasks.push({id:result.id,title,done:0});
        if (form.isConnected) {
          draw();
          $(`[data-creator-id="${Number(creator.id)}"] [data-add-task] input`, view)?.focus();
        }
      }
      button.disabled = false;
    });
    $$('[data-creator-note]', view).forEach(form => {
      const creator = creatorFor(form), id = Number(creator.id), input = form.elements.note;
      input.oninput = () => creatorNoteDrafts.set(id, input.value);
      form.onsubmit = async event => {
        event.preventDefault();
        const note = input.value, button = $('button', form);
        button.disabled = true;
        const result = await act('creators.note', {creator_id:id,note}, 'Notes saved');
        if (result) {
          creator.note = result.note;
          if (creatorNoteDrafts.get(id) === note) creatorNoteDrafts.delete(id);
        }
        button.disabled = false;
      };
    });
    $$('[data-creator-record]', view).forEach(button => button.onclick = () => {
      const creator = find(button.closest('[data-creator-id]').dataset.creatorId);
      const mode = button.dataset.kind;
      const rows = mode === 'content' ? creator.posts : creator.months;
      editCreatorRecord(creator, mode, rows.find(row => String(row.id) === button.dataset.creatorRecord));
    });
  };
  draw();
}

async function renderCustomers() {
  const {from,to,q,page,period} = customerView;
  const report = await get('customers.report', {from,to,q,page});
  if (S.page !== 'customers' || from !== customerView.from || to !== customerView.to || q !== customerView.q || page !== customerView.page || period !== customerView.period) return;
  const series = customerSeries(report);
  const periods = [{id:'all',name:'All time'}, ...report.campaigns, {id:'specific',name:'Specific date'}];
  const buttons = periods.map(item => `<button type="button" data-customer-period="${esc(item.id)}" aria-pressed="${item.id === period}">${esc(item.name)}</button>`).join('');
  const rowHtml = report.records.map(row => `<tr>${[
    row.status, row.billing_interval, row.product, row.email,
    row.signup_date, row.renewal_date, row.cancellation_date
  ].map(value => `<td>${esc(value || '—')}</td>`).join('')}</tr>`).join('');
  $('#view').innerHTML = `
    <div class="row between customer-toolbar"><div class="row published-filters customer-periods" role="group" aria-label="Customer report period">${buttons}</div>
      ${can('customers.manage') ? '<div class="row"><button id="customer-campaigns">Manage campaigns</button><button class="primary" id="customer-import">Import CSV</button></div>' : ''}</div>
    ${period === 'specific' ? `<form id="customer-dates" class="row customer-dates">
      ${customerDateField('from', 'From', from)}
      ${customerDateField('to', 'Through', to)}<button>Apply dates</button>
    </form>` : ''}
    ${report.from && report.to ? `<p class="muted small">${customerDateLabel(report.from)} – ${customerDateLabel(report.to)}${report.partial_day ? ' · ' + customerDateLabel(report.partial_day) + ' may be partial' : ''}</p>` : ''}
    <div class="statgrid company-kpis">
      <div class="card"><div class="muted">Customers</div><div class="big accent">${metricNumber(report.total)}</div><div class="statline">First signups in this period</div></div>
      <div class="card"><div class="muted">Average per complete day</div><div class="big">${metricNumber(report.average)}</div><div class="statline">${report.complete_days} complete days</div></div>
      <div class="card"><div class="muted">Best day in period</div><div class="big">${metricNumber(report.best?.count)}</div><div class="statline">${report.best ? customerDateLabel(report.best.day) : 'No signups'}</div></div>
    </div>
    <div class="section two customer-charts">${customerChart(series,true)}${customerChart(series,false)}</div>
    <section class="section card customer-records">
      <h2>Customer records</h2>
      <p class="muted small">${report.coverage ? 'Export through ' + customerDateLabel(report.coverage) : 'Customer records will appear after an import.'}${report.imported_at ? ' · Last imported ' + ago(report.imported_at) : ''}</p>
      <form id="customer-search" class="row"><input type="search" name="q" aria-label="Search customer records" placeholder="Search customer records" value="${esc(q)}"><button>Search</button></form>
      <div class="tablewrap"><table class="grid"><thead><tr>${['Status','Interval','Product','Email','Created','Renewal date','Cancellation date'].map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
      <tbody>${rowHtml || '<tr><td colspan="7" class="muted">No matching records.</td></tr>'}</tbody></table></div>
      ${page || report.more ? `<div class="row between customer-pagination"><button id="customer-prev" ${page ? '' : 'disabled'}>Previous</button><span class="muted small">Page ${page+1}</span><button id="customer-next" ${report.more ? '' : 'disabled'}>Next</button></div>` : ''}
    </section>`;
  bindCustomerCharts(series, report.partial_day);
  $$('[data-customer-period]').forEach(button => button.onclick = async () => {
    const id = button.dataset.customerPeriod;
    const campaign = report.campaigns.find(c => c.id === id);
    Object.assign(customerView, {period:id, from:campaign?.from || '', to:campaign?.to || '', page:0});
    await refresh();
    if (id === 'specific') $('#customer-dates input')?.focus();
    else $(`[data-customer-period="${id}"]`)?.focus();
  });
  const dates = $('#customer-dates');
  if (dates) $$('[data-date-field]', dates).forEach(trigger => trigger.onclick = () =>
    openCustomerDatePicker(dates.elements[trigger.dataset.dateField], trigger, report.today));
  if (dates) dates.onsubmit = e => {
    e.preventDefault();
    const from = dates.elements.from.value.trim(), to = dates.elements.to.value.trim();
    if ((from && !isCustomerDate(from)) || (to && !isCustomerDate(to))) return toast('Enter dates as YYYY-MM-DD.', {error:true});
    if (from && to && from > to) return toast('The end date must come after the start date.', {error:true});
    Object.assign(customerView,{from,to,page:0});
    refresh();
  };
  $('#customer-search').onsubmit = e => {
    e.preventDefault();
    Object.assign(customerView,{q:e.currentTarget.elements.q.value.trim(),page:0});
    refresh();
  };
  if ($('#customer-prev')) $('#customer-prev').onclick = () => { customerView.page--; refresh(); };
  if ($('#customer-next')) $('#customer-next').onclick = () => { customerView.page++; refresh(); };
  if ($('#customer-import')) $('#customer-import').onclick = () => openCustomerImport(report.today);
  if ($('#customer-campaigns')) $('#customer-campaigns').onclick = () => openCustomerCampaigns(report.campaigns);
}

function openCustomerImport(today) {
  const dialog = openDialog(`<form><div class="dlghead"><h2>Import customer CSV</h2><button type="button" class="iconbtn" data-close aria-label="Close">✕</button></div>
    <p class="muted">Choose your Flux customer export. We’ll preview additions, updates, and any rows that need attention.</p>
    <label for="customer-csv">CSV file</label><input id="customer-csv" name="csv" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" required>
    <label for="customer-through">Export through (optional)</label><input id="customer-through" type="date" name="through" max="${esc(today)}">
    <p class="muted small">Leave blank to use the latest signup date in the file.</p>
    <a id="customer-template" class="published-source" href="data:text/csv;charset=utf-8,Status%2CInterval%2CProduct%2CEmail%2CCreated%2CRenewal%20Date%2CCancellation%20Date%0A" download="customer-import-template.csv">Download CSV template ↓</a>
    <div id="customer-import-result" aria-live="polite"></div>
    <div class="actions"><button type="button" data-close>Cancel</button><button class="primary" type="submit">Preview import</button></div></form>`);
  const form = $('form', dialog), submit = $('button[type=submit]', dialog), result = $('#customer-import-result', dialog);
  let preview = null;
  form.onchange = () => { preview = null; result.innerHTML = ''; submit.textContent = 'Preview import'; };
  form.onsubmit = async event => {
    event.preventDefault();
    const body = new FormData(form);
    if (preview) { body.set('mode','apply'); body.set('digest',preview.digest); }
    $$('input, button', form).forEach(control => control.disabled = true);
    try {
      const d = await post('customers.import', body);
      if (preview) {
        dialog.close();
        toast(`${d.added} added · ${d.updated} updated · ${d.unchanged} unchanged`);
        Object.assign(customerView,{period:'all',from:'',to:'',page:0,q:''});
        refresh();
        return;
      }
      preview = d.valid ? d : null;
      result.innerHTML = `<div class="notice" role="status"><strong>${d.added} to add · ${d.updated} to update · ${d.unchanged} unchanged</strong>
        <p>${d.duplicates} duplicate rows in the file · ${d.invalid} invalid rows will be skipped</p>
        ${d.errors.length ? `<ul>${d.errors.map(error=>`<li>Row ${error.row}: ${esc(error.message)}</li>`).join('')}</ul>` : ''}
        ${d.valid ? '' : '<p>No valid rows were found. Correct the CSV and select it again.</p>'}</div>`;
      submit.textContent = preview ? 'Import valid rows' : 'Preview import';
    } catch (e) {
      result.textContent = e.message;
    } finally {
      $$('input, button', form).forEach(control => control.disabled = false);
    }
  };
}

function openCustomerCampaigns(campaigns) {
  const dialog = openDialog(`<div class="dlghead"><h2>Customer campaigns</h2><button type="button" class="iconbtn" data-close aria-label="Close">✕</button></div>
    <div class="list section">${campaigns.map(c => `<div class="li"><span class="grow"><b>${esc(c.name)}</b><br><span class="muted">${customerDateLabel(c.from)}${c.to ? ' – ' + customerDateLabel(c.to) : ' onward'}</span></span>
      <button data-edit-campaign="${esc(c.id)}">Edit</button><button class="danger" data-remove-campaign="${esc(c.id)}">Remove</button></div>`).join('')}</div>
    <form id="campaign-form">
      <input type="hidden" name="id"><label>Campaign name<input name="name" maxlength="80" required></label>
      <div class="formgrid"><label>Start date<input type="date" name="from" required></label><label>End date (optional)<input type="date" name="to"></label></div>
      <div class="actions"><button type="button" data-close>Close</button><button class="primary">Save campaign</button></div>
    </form>`);
  const form = $('#campaign-form', dialog);
  $$('[data-edit-campaign]',dialog).forEach(button => button.onclick = () => {
    const c = campaigns.find(item=>item.id===button.dataset.editCampaign);
    for (const key of ['id','name','from','to']) form.elements[key].value = c[key];
    form.elements.name.focus();
  });
  const save = async body => {
    const response = await act('customers.campaign', body, body.action === 'delete' ? 'Campaign removed' : 'Campaign saved');
    if (!response) return;
    const selected = response.campaigns.find(c => c.id === customerView.period);
    if (body.id && customerView.period === body.id) Object.assign(customerView,{period:selected?.id || 'all',from:selected?.from || '',to:selected?.to || '',page:0});
    dialog.close();
    refresh();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = $('button[type=submit], button.primary', form);
    submit.disabled = true;
    try { await save(Object.fromEntries(new FormData(form))); }
    finally { submit.disabled = false; }
  };
  $$('[data-remove-campaign]',dialog).forEach(button => button.onclick = async () => {
    const id = button.dataset.removeCampaign;
    if (await confirmBox('Remove campaign?', 'Customer records will remain available.', 'Remove')) await save({id,action:'delete'});
  });
}

async function renderOverview() {
  const d = await get('overview', { month: monthKey(), today });
  const ts = d.month, tod = d.today, m = d.metrics;
  const known = m ? Object.values(m.current).filter(n => n !== null && n !== '') : [];
  const plats = S.platforms.filter(p => p.active || ts.some(t => t.platform_id === p.id));
  $('#view').innerHTML = `
  <div class="row between" style="margin-bottom:18px"><h2>Our publishing performance <span class="weeklabel">${period()}</span></h2>
    <div class="row"><button id="pm" aria-label="Previous month">←</button><button id="nm" aria-label="Next month">→</button>${can('content.view') ? '<button id="jump">Open calendar →</button>' : ''}</div></div>
  <div class="cards">
    <div class="card"><div class="muted">Combined manual audience</div><div class="big">${known.length ? known.reduce((a, b) => a + Number(b), 0).toLocaleString() : '—'}</div><div class="statline">${known.length} / ${activePlatforms().length} platforms updated · not unique people</div></div>
    <div class="card"><div class="muted">Month completion</div><div class="big accent">${pct(ts)}%</div><div class="statline">${count(ts)} of ${ts.length} posts published</div>${progress(ts)}</div>
    <div class="card"><div class="muted">Today’s checklist</div><div class="big">${count(tod)} <span class="muted" style="font-size:20px">/ ${tod.length}</span></div><div class="statline">${tod.length - count(tod)} posts left today · ${d.upcoming_count} open in the next 7 days</div></div>
    <div class="card"><div class="muted">Past due</div><div class="big ${d.pastdue_count ? 'overdue' : ''}">${d.pastdue_count}</div><div class="statline">Uncompleted posts before today</div></div>
  </div>
  ${weekPlanHTML(d.week)}
  ${canViewSocials() ? `<section class="section" ${d.socials_configured && d.socials.length ? 'data-social-poll' : ''}><div class="row between"><h2>Connected social analytics</h2><button id="go-socials">${can('socials.manage') ? 'Manage profiles' : 'View Socials'} →</button></div>
    ${can('socials.manage') && !d.socials_configured ? '<p class="notice">Connect Apify in Socials to load analytics for your linked profiles.</p>' : ''}
    <div id="dashboard-social-cards">${d.socials.length ? socialCards(d.socials) : '<p class="muted">No social profiles linked yet.</p>'}</div></section>` : ''}
  <div class="section row between" style="margin-bottom:16px"><h2>Publishing platforms and manual counts</h2>${can('metrics.update') ? '<button id="metrics">Update audience counts</button>' : ''}</div>
  <div class="platforms">${plats.map(p => {
    const a = ts.filter(t => t.platform_id === p.id), now = m ? m.current[p.id] : null, prev = m ? m.previous[p.id] : null;
    const delta = prev != null && now != null ? Number(now) - Number(prev) : null;
    return `<div class="card platform" style="--p:${esc(p.color)}"><div class="row between"><h3>${esc(p.name)}</h3>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">View channel ↗</a>` : '<span class="pill">Channel link not set</span>'}</div>
      <div class="big">${m ? metricNumber(now) : '—'}</div><div class="muted">${esc(p.metric_label)} ${delta !== null ? `<span class="${delta >= 0 ? 'accent' : 'overdue'}">· ${delta >= 0 ? '+' : ''}${delta.toLocaleString()} since prior update</span>` : ''}</div>
      <p class="muted" style="min-height:38px;line-height:1.6">${esc(p.description)}</p>
      <div class="row between"><span class="pill">${count(a)} / ${a.length} published</span><span class="muted">${pct(a)}%</span></div>${progress(a)}</div>`;
  }).join('')}
    <div class="card"><div class="eyebrow">Our operating rhythm</div><h2 style="margin-top:12px">Consistency creates the brand.</h2>
      <p class="muted" style="line-height:1.8">Plan the month, assign an owner, then check each post off when it goes live.</p>${can('content.generate') ? '<button id="build">Build a monthly checklist →</button>' : ''}</div>
  </div>
  <div class="section card"><div class="row between"><h2>Today · ${pretty(today)}</h2>${can('content.view') ? '<button id="todaybutton">Open today →</button>' : ''}</div>
    <div class="checklist" id="todaylist">${tod.length ? tod.map(t => taskHTML(t)).join('') : '<div class="empty">No posts scheduled today. Add a post or generate our monthly checklist.</div>'}</div></div>
  <div class="section card"><div class="row between"><h2>Past due</h2><span class="pill">${d.pastdue_count} open</span></div>
    <div class="checklist" id="duelist">${d.pastdue.length ? d.pastdue.map(t => taskHTML(t, { showDate: true })).join('') : '<div class="empty">Nothing past due. Nice work.</div>'}</div></div>
  ${d.activity.length ? `<div class="section card"><div class="row between"><h2>Recent activity</h2><button id="goact">Full log →</button></div><div class="list" style="margin-top:10px">${d.activity.map(activityLine).join('')}</div></div>` : ''}
  `;
  $('#pm').onclick = () => { S.current.setMonth(S.current.getMonth() - 1); render(); };
  $('#nm').onclick = () => { S.current.setMonth(S.current.getMonth() + 1); render(); };
  $('#jump') && ($('#jump').onclick = () => openTracker(monthKey() + '-01', 'month'));
  $('#metrics') && ($('#metrics').onclick = openMetrics);
  $('#go-socials') && ($('#go-socials').onclick = () => go('socials'));
  $('#build') && ($('#build').onclick = () => { go('planner'); openPlan(); });
  $('#todaybutton') && ($('#todaybutton').onclick = () => openTracker(today));
  $$('[data-weekday]').forEach(b => b.onclick = () => openTracker(b.dataset.weekday));
  $('#goact') && ($('#goact').onclick = () => go('activity'));
  bindTasks($('#view'));
}

/** Weekly planning view — the "start of every week, what do we have coming" check from the walkthrough. */
function weekPlanHTML(w, currentDay = today) {
  if (!w) return '';
  const off = Object.fromEntries(w.days_off.map(o => [o.date, o.reason]));
  const days = []; for (let i = 0; i < 7; i++) { const d = new Date(w.start + 'T12:00:00'); d.setDate(d.getDate() + i); days.push(localDate(d)); }
  const all = w.posts;
  const unassigned = all.filter(t => !t.done && !t.assignee_id).length;
  return `<div class="section card"><div class="row between"><div><h2>This week <span class="weeklabel">${pretty(w.start)} – ${pretty(w.end)}</span></h2><p class="muted small" style="margin:6px 0 0">${count(all)} of ${all.length} published · ${all.filter(t => !t.done && t.date < currentDay).length} past due${unassigned ? ` · ${unassigned} not assigned yet` : ''}</p></div>${can('content.view') ? '<button id="jump2" onclick="openTracker(today, \'month\')">Open calendar →</button>' : ''}</div>
    <div class="weekplan">${days.map(d => {
      const a = all.filter(t => t.date === d), mon = a.filter(t => t.monthly_item_id), isOff = off[d] !== undefined && !a.length;
      const state = !a.length ? (isOff ? 'off' : 'empty') : count(a) === a.length ? 'done' : d < currentDay ? 'late' : d === currentDay ? 'today' : 'todo';
      return `<button class="wp ${state} ${d === currentDay ? 'istoday' : ''}" data-weekday="${d}"><span class="wpd">${DOW[new Date(d + 'T12:00:00').getDay()]} <b>${Number(d.slice(-2))}</b></span>
        <span class="wpc">${a.length ? `${count(a)}/${a.length}` : isOff ? '🌴' : '—'}</span><span class="wps">${isOff ? esc(off[d] || 'Day off') : !a.length ? 'Nothing planned' : state === 'done' ? 'Complete' : state === 'late' ? 'Past due' : state === 'today' ? 'Due today' : 'Scheduled'}</span>
        ${mon.map(t => `<span class="wpm" style="--p:${esc(plat(t.platform_id).color)}">★ ${esc(t.title || t.type)}</span>`).join('')}</button>`;
    }).join('')}</div></div>`;
}

function activityLine(a) {
  return `<div class="li"><span class="avatar sm" style="--c:${esc(a.color)}">${esc(initials(a.user))}</span><div class="grow"><div class="ellipsis"><b>${esc(a.user)}</b> <span class="muted">·</span> ${esc(a.summary)}</div></div>
    <span class="muted small" title="${esc(a.created_at)}">${ago(a.created_at)}</span>${a.entity === 'post' && a.entity_id ? `<button class="iconbtn" data-openpost="${a.entity_id}">Open</button>` : ''}</div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-openpost]'); if (b) openPost(Number(b.dataset.openpost)); });

/* ---------- 5. calendar + monthly list ---------- */
function weekStart(d) { const n = new Date(d); n.setDate(n.getDate() - n.getDay()); return localDate(n); }
function weeks() {
  let d = new Date(S.current); d.setDate(1); d = new Date(weekStart(d) + 'T12:00:00');
  const out = [];
  while (d.getMonth() === S.current.getMonth() || d <= new Date(S.current.getFullYear(), S.current.getMonth() + 1, 0)) {
    const dates = []; for (let i = 0; i < 7; i++) { dates.push(localDate(d)); d.setDate(d.getDate() + 1); }
    out.push(dates); if (out.length === 6) break;
  }
  return out;
}
function filtered(ts) {
  return ts.filter(t => (S.filter === 'All' || t.platform_id === Number(S.filter))
    && (S.assigneeFilter === 'all' || (S.assigneeFilter === 'none' ? !t.assignee_id : t.assignee_id === Number(S.assigneeFilter)))
    && (S.statusFilter === 'all' || (S.statusFilter === 'open' ? !t.done : S.statusFilter === 'overdue' ? (!t.done && t.date < today) : t.status === S.statusFilter)));
}
function platformGroups() {
  const groups = [];
  const rank = n => { const i = S.groupOrder.indexOf(n); return i < 0 ? 99 : i; };
  for (const p of S.platforms) {
    if (!p.active && !S.posts.some(t => t.platform_id === p.id)) continue;
    let g = groups.find(g => g.name === p.group_name);
    if (!g) groups.push(g = { name: p.group_name, members: [], color: p.color });
    g.members.push(p.id);
  }
  return groups.sort((a, b) => rank(a.name) - rank(b.name));
}

async function loadMonth() {
  const [a, m] = await Promise.all([get('posts.list', { from: monthKey() + '-01', to: lastDay() }), get('monthly.list', { month: monthKey() })]);
  S.posts = a.posts; S.undo = a.undo; S.monthly = m.items;
  S.daysOff = Object.fromEntries((a.days_off || []).map(o => [o.date, o.reason]));
}

let trackerTargets = {};
const tracker = {date: '', mode: 'day', layouts: {week:'platform', month:'calendar'}, platform:'all', extras: [], drafts: new Map(), saving: new Set(), next: 0};
const trackerDate = date => new Date(date + 'T12:00:00Z');
function trackerShift(date, days) {
  const day = trackerDate(date);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
const trackerWeek = date => trackerShift(date, -trackerDate(date).getUTCDay());
const trackerKind = platform => platform.name.toLowerCase() === 'twitter' ? 'x' : platform.name.toLowerCase();
function trackerFormat(post, platform) {
  const type = post.type || 'Post';
  switch (trackerKind(platform)) {
    case 'youtube': return /^long form/i.test(type) ? 'Long form' : /^short/i.test(type) ? 'Short' : type;
    case 'instagram': return /^reel/i.test(type) ? 'Reel' : type;
    case 'x': return 'Post';
    case 'tiktok': return /^(video|short)/i.test(type) ? 'Video' : type;
    default: return type;
  }
}
const trackerClicks = (platform, format) => trackerKind(platform) === 'youtube' && format === 'Long form';
function trackerLink(value) {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol) ? value : '';
  } catch {
    return '';
  }
}
const trackerPublished = post => Boolean(trackerLink(post.link));
function trackerTotal(posts, key) {
  const counts = posts.map(post => post.tracking?.[key]).filter(value => value != null);
  return metricNumber(counts.length ? counts.reduce((sum, value) => sum + value, 0) : null);
}
const trackerWeekday = day => trackerDate(day).getUTCDay() % 6 !== 0;
const trackerTarget = (targets, date, platform, format, standard) =>
  targets[`${date}:${platform.id}:${format}`] ?? (trackerWeekday(date) ? standard : 0);

const trackerSlotFormat = (post, platform) => trackerKind(platform) === 'instagram' ? 'Reel' : trackerFormat(post, platform);

function trackerProgress(posts, platforms, date, targets) {
  const missing = [];
  let target = 0;
  for (const platform of platforms) {
    const own = posts.filter(post => post.platform_id === platform.id && trackerPublished(post));
    let gap = 0;
    for (const [format, standard] of trackerTargets[trackerKind(platform)] || []) {
      const quota = trackerTarget(targets, date, platform, format, standard);
      target += quota;
      gap += Math.max(0, quota - own.filter(post => trackerSlotFormat(post, platform) === format).length);
    }
    if (gap) missing.push([platform.name, gap]);
  }
  const remaining = missing.reduce((sum, [, count]) => sum + count, 0);
  return {target, remaining, filled: target - remaining, missing};
}

function trackerRow(post, platform, format, key, label, slot = '') {
  const saved = post.id != null;
  const editable = saved ? canEditPost(post) : can('content.create');
  const saving = tracker.saving.has(String(key));
  const fields = tracker.drafts.get(String(key)) || {link:post.link, title:post.title, views:post.tracking?.views, clicks:post.tracking?.clicks};
  const input = (name, text, type, attrs = '') => `<input name="${name}" aria-label="${esc(label + ' ' + text)}" placeholder="${text}" type="${type}" value="${esc(fields[name])}" ${attrs} ${saving ? 'disabled' : editable ? '' : 'readonly'}>`;
  const instagram = trackerKind(platform) === 'instagram';
  const igFormat = fields.ig_format ?? (!saved || /^reel/i.test(post.type) ? 'Reel' : 'Post');
  return `<form class="tracker-entry" data-track-row="${esc(key)}" data-post="${post.id || ''}" data-platform="${platform.id}" data-format="${esc(format)}" data-slot="${slot}">
    <span class="tracker-format">${instagram ? `<select name="ig_format" aria-label="${esc(label)} Instagram format" ${!editable || saving ? 'disabled' : ''}>
      ${['Reel','Post'].map(value => `<option ${igFormat === value ? 'selected' : ''}>${value}</option>`).join('')}</select>` : esc(label)}</span>
    <div class="tracker-link">${input('link','Link','url','maxlength="500"')}${trackerLink(post.link) ? `<a href="${esc(post.link)}" target="_blank" rel="noopener noreferrer" aria-label="Open saved post">↗</a>` : ''}</div>
    <label class="tracker-field"><span>24h views</span>${input('views','24h views','number','min="0" max="999999999999" step="1"')}</label>
    <label class="tracker-field"><span>Topic</span>${input('title','Topic','text','maxlength="255"')}</label>
    ${trackerClicks(platform, format) ? `<label class="tracker-field"><span>Clicks</span>${input('clicks','Clicks','number','min="0" max="999999999999" step="1"')}</label>` : ''}
    <div class="row tracker-row-actions">${editable ? `<button type="submit" ${saving ? 'disabled' : ''}>${saving ? 'Saving…' : 'Save'}</button>` : ''}
      ${saved && !saving && can('content.delete') ? `<button type="button" data-track-delete="${post.id}" class="iconbtn danger" aria-label="Delete ${esc(label)}">✕</button>` : ''}
      ${!saved && !saving && key.startsWith('extra-') ? `<button type="button" class="iconbtn" data-track-discard="${esc(key)}" aria-label="Remove unsaved row">✕</button>` : ''}</div>
  </form>`;
}

function trackerColumns(platforms, posts) {
  return platforms.flatMap(platform => {
    const own = posts.filter(post => post.platform_id === platform.id);
    const quota = trackerTargets[trackerKind(platform)] || [];
    if (trackerKind(platform) !== 'youtube') return [{platform, own, quota, name:platform.name}];
    const other = own.filter(post => !quota.some(([format]) => format === trackerFormat(post, platform)));
    return [
      ...quota.map(([format, amount]) => ({
        platform, quota:[[format, amount]], own:own.filter(post => trackerFormat(post, platform) === format),
        name:`${platform.name} ${format === 'Short' ? 'Shorts' : 'Long Form'}`,
      })),
      ...(other.length ? [{platform, own:other, quota:[], name:`${platform.name} Other`}] : []),
    ];
  });
}

function trackerDaily(date, posts, platforms, off, undo, targets, visiblePlatforms = platforms) {
  const published = posts.filter(trackerPublished);
  const target = trackerProgress(posts, platforms, date, targets);
  const missingViews = published.filter(post => post.tracking?.views == null).length;
  return `<div class="row tracker-summary"><strong>${published.length} posted</strong>
    <span>${!off && target.target ? `${target.filled} / ${target.target} target slots filled · ${target.remaining} remaining` : 'No target'}</span>
    <span class="muted">${missingViews} awaiting views</span>
    ${can('content.generate') && (trackerWeekday(date) || off) ? `<button data-track-off="${off ? 0 : 1}">${off ? 'Restore weekday target' : 'Mark day off'}</button>` : ''}
    ${undo ? '<button data-track-undo>Undo last removal</button>' : ''}
  </div>
  <div class="tracker-cards">${trackerColumns(visiblePlatforms, posts).map(({platform, own, quota, name}) => {
    const youtube = trackerKind(platform) === 'youtube';
    const clicks = youtube && quota.some(([format]) => format === 'Long form');
    const posted = own.filter(trackerPublished).length;
    const effective = quota.map(([format, standard]) => [format, trackerTarget(targets, date, platform, format, standard)]);
    const target = effective.reduce((sum, [, amount]) => sum + amount, 0);
    const filled = youtube ? Math.min(posted, target) : trackerProgress(own, [platform], date, targets).filled;
    const remaining = [...own];
    const slots = !off ? effective.flatMap(([format, amount]) => Array.from({length:amount}, (_, index) => {
      let found = remaining.findIndex(post => trackerSlotFormat(post, platform) === format && post.tracking?.slot === index + 1);
      if (found < 0) found = remaining.findIndex(post => trackerSlotFormat(post, platform) === format && (post.tracking?.slot == null || post.tracking.slot > amount));
      const post = found >= 0 ? remaining.splice(found, 1)[0] : {};
      return trackerRow(post, platform, format, post.id ?? `${date}-${platform.id}-${format}-${index}`, amount > 1 ? `${format} ${index + 1}` : format, index + 1);
    })) : [];
    const extras = tracker.extras.filter(row => row.date === date && row.platform === platform.id && (!youtube || quota.some(([format]) => format === row.format)));
    const formats = quota.length ? quota.map(([format]) => format) : platform.types.length ? platform.types : ['Post'];
    const rows = slots.concat(remaining.map(post => trackerRow(post, platform, trackerFormat(post, platform), post.id, trackerFormat(post, platform))),
      extras.map(row => trackerRow({}, platform, row.format, row.key, row.format)));
    return `<section class="card tracker-platform ${clicks ? 'tracker-youtube' : ''}" style="--platform-color:${esc(platform.color)}">
      <div class="row between"><h2>${esc(name)}</h2><span class="muted">${!off && target ? `${filled} / ${target} target filled` : `${posted} posted`}</span>
        ${!off && can('content.generate') && effective.length === 1 ? `<button class="iconbtn" data-edit-target="${platform.id}" data-format="${esc(effective[0][0])}" data-value="${effective[0][1]}" data-name="${esc(name)}" aria-label="Edit ${esc(name)} target">Edit target</button>` : ''}</div>
      ${rows.length ? `<div class="tracker-fields">
        <div class="tracker-entry tracker-labels" aria-hidden="true"><span>Format</span><span>Link</span><span>24h views</span><span>Topic</span>${clicks ? '<span>Clicks</span>' : ''}<span></span></div>
        ${rows.join('')}</div>` : '<p class="muted">No rows for this day.</p>'}
      ${can('content.create') && (!youtube || quota.length) ? `<div class="row tracker-add">${formats.length > 1 ? `<select aria-label="New ${esc(platform.name)} format">${formats.map(format => `<option ${format === 'Short' ? 'selected' : ''}>${esc(format)}</option>`).join('')}</select>` : ''}
        <button type="button" data-track-add="${platform.id}" data-format="${esc(formats[0])}">+ Add ${trackerKind(platform) === 'youtube' ? 'upload' : 'post'}</button></div>` : ''}</section>`;
  }).join('')}</div>`;
}

function trackerPlatformView(posts, platforms, period) {
  return `<div class="row tracker-summary"><strong>${posts.length} posts</strong>
    <span>${trackerTotal(posts, 'views')} recorded 24h views</span><span>${trackerTotal(posts, 'clicks')} recorded long-form clicks</span></div>
    <div class="tracker-cards">${trackerColumns(platforms, posts).map(({platform, own, quota, name}) => {
      const youtube = trackerKind(platform) === 'youtube' && quota.some(([format]) => format === 'Long form');
      return `<section class="card tracker-platform" style="--platform-color:${esc(platform.color)}"><div class="row between"><h2>${esc(name)}</h2>
        <span class="muted">${own.length} posts · ${trackerTotal(own,'views')} views</span></div>
        ${own.length ? `<div class="tablewrap"><table class="grid"><thead><tr><th>Date</th><th>Format</th><th>Link</th><th>24h views</th><th>Topic</th>${youtube ? '<th>Clicks</th>' : ''}</tr></thead>
        <tbody>${own.map(post => `<tr><td><button class="iconbtn" data-track-day="${post.date}">${pretty(post.date)}</button></td><td>${esc(trackerFormat(post, platform))}</td><td><a href="${esc(trackerLink(post.link))}" target="_blank" rel="noopener noreferrer">Open post ↗</a></td>
        <td>${metricNumber(post.tracking?.views)}</td><td>${esc(post.title || '—')}</td>${youtube ? `<td>${metricNumber(post.tracking?.clicks)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : `<p class="muted">No posts recorded this ${period}.</p>`}
        </section>`;
    }).join('')}</div>`;
}

function trackerWeeklyCalendar(start, posts, platforms) {
  return `<div class="tracker-cards tracker-week-cards" role="region" aria-label="Weekly content calendar">${Array.from({length:7}, (_, index) => {
    const date = trackerShift(start, index);
    const daily = posts.filter(post => post.date === date);
    const groups = trackerColumns(platforms, daily).filter(({own}) => own.length);
    return `<article class="card tracker-week-card"><div class="row between">
      <h2>${pretty(date, {weekday:'long'})}</h2><button class="iconbtn" data-track-day="${date}" aria-label="Open daily tracker for ${pretty(date)}">${pretty(date)} →</button>
      </div><p class="muted small">${daily.length} posted${daily.length ? ` · ${trackerTotal(daily, 'views')} views` : ''}</p>
      ${groups.map(({platform, name, own}) => `<section><h3>${esc(name)}</h3>
        <ul>${own.map(post => `<li><a href="${esc(trackerLink(post.link))}" target="_blank" rel="noopener noreferrer">${esc(post.title || trackerFormat(post, platform))} ↗</a>
        <span class="muted small">${esc(trackerFormat(post,platform))} · ${metricNumber(post.tracking?.views)} views
          ${trackerClicks(platform, trackerFormat(post,platform)) ? ` · ${metricNumber(post.tracking?.clicks)} clicks` : ''}</span></li>`).join('')}</ul></section>`).join('')}
      ${daily.length ? '' : '<p class="muted small">No posts recorded.</p>'}</article>`;
  }).join('')}</div>`;
}

function trackerMonthly(first, start, end, posts, platforms, daysOff, workspaceToday, targets) {
  const byDay = new Map();
  for (const post of posts) {
    if (!byDay.has(post.date)) byDay.set(post.date, []);
    byDay.get(post.date).push(post);
  }
  const published = rows => rows.filter(trackerPublished);
  const stats = rows => `<span>${rows.length} posted</span><span>${trackerTotal(rows, 'views')} views</span>`;
  const cells = [];
  for (let week = start; week <= end; week = trackerShift(week, 7)) {
    const dates = Array.from({length:7}, (_, index) => trackerShift(week, index));
    for (const day of dates) {
      const rows = byDay.get(day) || [];
      const {target, remaining, filled, missing} = trackerProgress(rows, platforms, day, targets);
      const hasTarget = target && !daysOff.has(day);
      const status = !hasTarget ? 'No target' : !remaining ? 'Hit' : day < workspaceToday ? 'Missed' : day === workspaceToday ? 'In progress' : 'Scheduled';
      cells.push(`<button class="tracker-cell ${day.slice(0,7) !== first.slice(0,7) ? 'outside' : ''} ${day === workspaceToday ? 'current' : ''}" data-track-day="${day}" aria-label="Open daily tracker for ${pretty(day)}">
        <strong>${Number(day.slice(-2))}</strong>${stats(published(rows))}
        <span class="tracker-target ${status === 'Missed' ? 'overdue' : status === 'Hit' ? 'accent' : ''}">${hasTarget ? `${filled} / ${target} · ${status}` : status}</span>
        ${hasTarget && remaining && day <= workspaceToday ? `<small class="muted">${missing.map(([name, count]) => `${count} ${esc(name)}`).join(', ')} short</small>` : ''}
        </button>`);
    }
    cells.push(`<button class="tracker-cell tracker-week-total" data-track-week="${week}"><strong>${pretty(week)} – ${pretty(dates[6])}</strong>${stats(published(dates.flatMap(day => byDay.get(day) || [])))}</button>`);
  }
  const inMonth = published(posts.filter(post => post.date.slice(0,7) === first.slice(0,7)));
  return `<div class="tracker-month-scroll" tabindex="0" aria-label="Monthly content calendar"><div class="tracker-month">
    ${[...DOW, 'Weekly overview'].map(day => `<span class="tracker-weekday">${day}</span>`).join('')}${cells.join('')}</div></div>
    <section class="section"><h2>Monthly overview</h2><div class="tracker-month-totals">
      ${[['All socials', inMonth], ...platforms.map(platform => [platform.name, inMonth.filter(post => post.platform_id === platform.id)])].map(([name, rows]) =>
      `<article class="card"><h3>${esc(name)}</h3><dl class="socialmetrics"><div><dt>Posts published</dt><dd>${metricNumber(rows.length)}</dd></div>
        <div><dt>Recorded 24h views</dt><dd>${trackerTotal(rows,'views')}</dd></div></dl></article>`).join('')}</div></section>`;
}

function openTracker(date, mode = 'day') {
  tracker.date = date;
  tracker.mode = mode;
  return go('tracking');
}

async function renderTracker() {
  const date = tracker.date ||= today;
  const mode = tracker.mode;
  const first = date.slice(0, 8) + '01';
  const month = trackerDate(first);
  month.setUTCMonth(month.getUTCMonth() + 1);
  const end = trackerShift(month.toISOString().slice(0,10), -1);
  const start = mode === 'day' ? date : trackerWeek(mode === 'week' ? date : first);
  const through = mode === 'month' ? trackerShift(trackerWeek(end), 6) : mode === 'week' ? trackerShift(start, 6) : date;
  const data = await get('posts.list', {from:start, to:through, tracking:1});
  if (S.page !== 'tracking' || tracker.date !== date || tracker.mode !== mode) return;
  trackerTargets = Object.fromEntries(Object.entries(data.template).map(([kind, formats]) => [kind, Object.entries(formats)]));
  const layout = tracker.layouts[mode];
  const daysOff = new Set(data.days_off.map(item => item.date));
  const ids = new Set(data.posts.map(post => post.platform_id));
  const platformOrder = Object.keys(trackerTargets);
  const platformRank = platform => platformOrder.includes(trackerKind(platform)) ? platformOrder.indexOf(trackerKind(platform)) : platformOrder.length;
  const platforms = S.platforms.filter(platform => (platform.active && trackerTargets[trackerKind(platform)]) || ids.has(platform.id))
    .sort((a,b) => platformRank(a) - platformRank(b));
  const canFilter = mode !== 'month' || layout === 'platform';
  const selectedPlatform = canFilter && platforms.some(platform => String(platform.id) === tracker.platform) ? tracker.platform : 'all';
  const visiblePlatforms = platforms.filter(platform => selectedPlatform === 'all' || String(platform.id) === selectedPlatform);
  const visiblePosts = data.posts.filter(post => selectedPlatform === 'all' || String(post.platform_id) === selectedPlatform);
  const heading = mode === 'month' ? pretty(first, {month:'long', year:'numeric'}) : mode === 'week' ?
    `${pretty(start)} – ${pretty(through)}` : pretty(date, {weekday:'long', month:'short', day:'numeric', year:'numeric'});
  $('#view').innerHTML = `<section class="card tracker-controls" aria-label="Tracking controls"><div class="row between tracker-toolbar">
    <div class="company-segment" role="group" aria-label="Tracking view">${[['day','Daily'],['week','Weekly'],['month','Monthly']].map(([key, label]) =>
      `<button type="button" data-track-mode="${key}" aria-pressed="${mode === key}">${label}</button>`).join('')}</div>
    <div class="row tracker-period"><button data-track-step="-1" aria-label="Previous period">←</button><h2>${heading}</h2><button data-track-step="1" aria-label="Next period">→</button><button data-track-today>Today</button></div>
  </div><div class="row between tracker-tools"><div class="row">
    <label class="tracker-filter"><span>Go to date</span><input type="date" id="tracker-date" value="${esc(date)}"></label>
    ${canFilter ? `<label class="tracker-filter"><span>Platform</span><select id="tracker-platform-filter" aria-label="Platform"><option value="all">All platforms</option>
      ${platforms.map(platform => `<option value="${platform.id}" ${String(platform.id) === selectedPlatform ? 'selected' : ''}>${esc(platform.name)}</option>`).join('')}</select></label>` : ''}
  </div><div class="row">
    ${layout ? `<div class="company-segment" role="group" aria-label="Tracking layout">${[['calendar','Calendar'],['platform','Platform']].map(([key,label]) =>
      `<button type="button" data-track-layout="${key}" aria-pressed="${layout === key}">${label}</button>`).join('')}</div>` : ''}
    <details class="tracker-options"><summary>More tools</summary><div class="card tracker-option-list">
      ${allowed('reports') ? '<button data-track-page="reports">Reports</button>' : ''}
      <button data-track-page="planner">Planning tools</button>
      ${allowed('platforms') ? '<button data-track-page="platforms">Tracking targets</button>' : ''}
    </div></details>
  </div></div></section>${mode === 'day' ? trackerDaily(date, data.posts, platforms, daysOff.has(date), data.undo, data.targets, visiblePlatforms) :
    layout === 'platform' ? trackerPlatformView(visiblePosts.filter(post => trackerPublished(post) && (mode === 'week' || (post.date >= first && post.date <= end))), visiblePlatforms, mode) :
    mode === 'week' ? trackerWeeklyCalendar(start, visiblePosts.filter(trackerPublished), visiblePlatforms) :
      trackerMonthly(first, start, end, data.posts, platforms, daysOff, today, data.targets)}`;
  $('#tracker-date').onchange = event => {
    if (isCustomerDate(event.target.value)) openTracker(event.target.value, mode);
  };
  const platformFilter = $('#tracker-platform-filter');
  if (platformFilter) platformFilter.onchange = async () => {
    tracker.platform = platformFilter.value;
    await refresh();
    $('#tracker-platform-filter')?.focus({preventScroll:true});
  };
  $$('[data-track-layout]').forEach(button => button.onclick = () => {
    tracker.layouts[mode] = button.dataset.trackLayout;
    refresh().then(() => $('[data-track-layout][aria-pressed="true"]')?.focus({preventScroll:true}));
  });
  $$('[data-track-page]').forEach(button => button.onclick = () => {
    if (button.dataset.trackPage === 'planner') {
      S.current = new Date(first + 'T12:00:00');
      S.expanded = date;
    }
    go(button.dataset.trackPage).then(() => {
      if (button.dataset.trackPage === 'platforms' && S.page === 'platforms') {
        $('#tracking-target-template input')?.focus({preventScroll:true});
        $('#tracking-target-template')?.scrollIntoView({block:'center'});
      }
    });
  });
  $$('[data-track-mode]').forEach(button => button.onclick = () => openTracker(date, button.dataset.trackMode));
  $$('[data-track-step]').forEach(button => button.onclick = () => {
    const step = Number(button.dataset.trackStep);
    if (mode === 'month') {
      const next = trackerDate(first);
      next.setUTCMonth(next.getUTCMonth() + step);
      return openTracker(next.toISOString().slice(0,10), mode);
    }
    return openTracker(trackerShift(date, step * (mode === 'week' ? 7 : 1)), mode);
  });
  $('[data-track-today]').onclick = () => openTracker(today);
  $$('[data-track-day]').forEach(button => button.onclick = () => openTracker(button.dataset.trackDay));
  $$('[data-track-week]').forEach(button => button.onclick = () => openTracker(button.dataset.trackWeek, 'week'));
  if ($('[data-track-off]')) $('[data-track-off]').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    if (await act('days_off.set', {date, off:button.dataset.trackOff === '1'}, 'Target updated') && S.page === 'tracking') refresh();
    button.disabled = false;
  };
  if ($('[data-track-undo]')) $('[data-track-undo]').onclick = doUndo;
  $$('[data-edit-target]').forEach(button => button.onclick = () => {
    const {editTarget, format, value, name} = button.dataset;
    const dialog = openDialog(`<form><h2>Edit ${esc(name)} target</h2>
      <p class="muted">${pretty(date, {dateStyle:'long'})} · Saved posts stay in the tracker.</p>
      <label for="daily-target">Posts planned</label>
      <input id="daily-target" name="target" type="number" min="0" max="50" step="1" value="${esc(value)}" required>
      <div class="actions"><button type="button" data-reset-target>Use default</button><button type="button" data-close>Cancel</button><button class="primary">Save target</button></div>
    </form>`);
    const form = $('form', dialog);
    const save = async target => {
      const buttons = $$('button', form);
      buttons.forEach(control => control.disabled = true);
      if (await act('posts.target', {date, platform_id:editTarget, format, target}, 'Daily target updated')) {
        dialog.close();
        if (S.page === 'tracking') refresh();
      } else buttons.forEach(control => control.disabled = false);
    };
    form.onsubmit = event => { event.preventDefault(); save(form.elements.target.valueAsNumber); };
    $('[data-reset-target]', form).onclick = () => save(null);
  });
  $$('[data-track-add]').forEach(button => button.onclick = async () => {
    const key = 'extra-' + ++tracker.next;
    tracker.extras.push({key,date,platform:Number(button.dataset.trackAdd),format:$('select', button.parentElement)?.value || button.dataset.format});
    await renderTracker();
    $(`[data-track-row="${key}"] input`)?.focus();
  });
  $$('[data-track-discard]').forEach(button => button.onclick = () => {
    const key = button.dataset.trackDiscard;
    tracker.drafts.delete(key);
    tracker.extras = tracker.extras.filter(row => row.key !== key);
    renderTracker();
  });
  $$('[data-track-delete]').forEach(button => button.onclick = async () => {
    if (!await confirmBox('Delete this post?', 'This removes the tracker entry and its recorded metrics.', 'Delete')) return;
    if (await act('posts.delete', {id:Number(button.dataset.trackDelete)}, 'Post deleted')) {
      tracker.drafts.delete(button.dataset.trackDelete);
      if (S.page === 'tracking') refresh();
    }
  });
  $$('[data-track-row]').forEach(form => {
    const {trackRow, post: id, platform, format, slot} = form.dataset;
    form.oninput = () => tracker.drafts.set(trackRow, Object.fromEntries(new FormData(form)));
    form.onsubmit = async event => {
      event.preventDefault();
      if (tracker.saving.has(trackRow)) return;
      const fields = Object.fromEntries(new FormData(form));
      if (!id && !Object.entries(fields).some(([key,value]) => key === 'ig_format' ? value === 'Post' : value.trim() !== '')) return;
      tracker.saving.add(trackRow);
      $('button[type=submit]', form).textContent = 'Saving…';
      $$('input,select,button', form).forEach(control => control.disabled = true);
      const result = await act('posts.track', {...fields, id, date, platform_id:platform, type:format, slot}, 'Tracking saved');
      tracker.saving.delete(trackRow);
      if (result) {
        tracker.drafts.delete(trackRow);
        tracker.extras = tracker.extras.filter(row => row.key !== trackRow);
      }
      if (S.page === 'tracking') await refresh();
    };
  });
}

async function renderTracking() {
  await loadMonth();
  const ts = filtered(S.posts);
  const filtersOn = S.filter !== 'All' || S.assigneeFilter !== 'all' || S.statusFilter !== 'all';
  $('#view').innerHTML = `
  <section class="card calendar-controls" aria-label="Calendar controls">
  <div class="row between calendar-controls-top"><div class="row calendar-period"><h2 class="monthlabel">${period()}</h2><div class="calendar-stepper"><button id="prev" aria-label="Previous month">←</button><button id="next" aria-label="Next month">→</button></div><button id="now">Today</button></div>
    <div class="row">${can('backup.export') ? '<button id="csv">Export CSV ↓</button>' : ''}${can('content.generate') ? '<button id="generate">＋ Generate daily slots</button>' : ''}</div></div>
  <div class="toolbar"><div class="row"><span class="calendar-completion">${count(ts)} of ${ts.length} published <span class="muted">· ${pct(ts)}%</span></span>${S.expanded ? '<button id="collapseall">Close day</button>' : ''}</div>
    <div class="row filters">
      <select id="filter" aria-label="Filter by platform"><option value="All">All platforms</option>${S.platforms.map(p => `<option value="${p.id}" ${String(S.filter) === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <select id="afilter" aria-label="Filter by assignee"><option value="all">Everyone</option><option value="${S.me.id}" ${String(S.assigneeFilter) === String(S.me.id) ? 'selected' : ''}>Assigned to me</option><option value="none" ${S.assigneeFilter === 'none' ? 'selected' : ''}>Unassigned</option>${S.team.filter(u => u.id !== S.me.id).map(u => `<option value="${u.id}" ${String(S.assigneeFilter) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="sfilter" aria-label="Filter by status"><option value="all">Any status</option><option value="open" ${S.statusFilter === 'open' ? 'selected' : ''}>Not published</option><option value="overdue" ${S.statusFilter === 'overdue' ? 'selected' : ''}>Past due</option>${Object.entries(S.statuses).map(([k, v]) => `<option value="${k}" ${S.statusFilter === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
      ${filtersOn ? '<button id="clearf" class="iconbtn">Reset filters</button>' : ''}</div></div></section>
  ${S.undo ? `<div class="notice row between" style="margin-bottom:18px"><span>${esc(S.undo.label)}.</span><button id="undoclear">${S.undo.kind === 'clear_day' ? 'Undo clear day' : S.undo.kind === 'clear_week' ? 'Undo clear' : 'Undo delete'}</button></div>` : ''}
  ${monthHTML(ts)}${monthlyHTML()}
  ${!S.posts.length ? '<div class="notice">Generate daily slots to create our recurring checklist, or add individual posts. Click any day to plan its posts.</div>' : ''}`;
  $('#prev').onclick = () => { S.current.setMonth(S.current.getMonth() - 1); S.expanded = null; render(); };
  $('#next').onclick = () => { S.current.setMonth(S.current.getMonth() + 1); S.expanded = null; render(); };
  $('#now').onclick = () => { S.current = new Date(today + 'T12:00:00'); S.current.setDate(1); S.expanded = today; render(); };
  $('#generate') && ($('#generate').onclick = openPlan);
  $('#csv') && ($('#csv').onclick = exportCSV);
  $('#undoclear') && ($('#undoclear').onclick = doUndo);
  $('#filter').onchange = e => { S.filter = e.target.value; render(); };
  $('#afilter').onchange = e => { S.assigneeFilter = e.target.value; render(); };
  $('#sfilter').onchange = e => { S.statusFilter = e.target.value; render(); };
  $('#clearf') && ($('#clearf').onclick = () => { S.filter = 'All'; S.assigneeFilter = 'all'; S.statusFilter = 'all'; render(); });
  if ($('#collapseall')) $('#collapseall').onclick = () => { S.expanded = null; render(); };
  $$('[data-day]').forEach(b => {
    b.onclick = () => { S.expanded = S.expanded === b.dataset.day ? null : b.dataset.day; render(); };
    b.ondragover = e => { if (e.dataTransfer.types.includes('text/post')) { e.preventDefault(); b.classList.add('dragover'); } };
    b.ondragleave = () => b.classList.remove('dragover');
    b.ondrop = async e => {
      e.preventDefault(); b.classList.remove('dragover');
      const id = Number(e.dataTransfer.getData('text/post'));
      if (id && await act('posts.move', { id, date: b.dataset.day }, 'Moved to ' + pretty(b.dataset.day))) { S.expanded = b.dataset.day; render(); }
    };
  });
  $$('[data-addday]').forEach(b => b.onclick = () => openPost(null, b.dataset.addday));
  $$('[data-clearday]').forEach(b => b.onclick = e => { e.stopPropagation(); clearDates([b.dataset.clearday]); });
  $$('[data-clearweek]').forEach(b => b.onclick = e => { e.stopPropagation(); clearDates(weeks()[Number(b.dataset.clearweek)].filter(d => d.slice(0, 7) === monthKey())); });
  $$('[data-markoff]').forEach(b => b.onclick = async () => { if (await act('days_off.set', { date: b.dataset.markoff, off: true }, 'Marked as a day off')) render(); });
  $$('[data-unoff]').forEach(b => b.onclick = async () => { if (await act('days_off.set', { date: b.dataset.unoff, off: false }, 'Day off removed — you can generate slots for it again')) render(); });
  $$('[data-completeday]').forEach(b => b.onclick = async () => { const r = await act('posts.complete_day', { date: b.dataset.completeday }); if (r) { toast(r.count + ' posts marked published'); render(); } });
  bindTasks($('#view'));
  bindMonthly();
}

function monthHTML(ts) {
  return `<div class="calendar"><div class="dow">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div>${d}</div>`).join('')}</div>${weeks().map((ds, i) => {
    const all = ts.filter(t => ds.includes(t.date)), open = ds.includes(S.expanded);
    return `<section class="calendarweek ${ds.includes(today) ? 'currentweek' : 'quietweek'}"><div class="calendarweekhead"><span><b>Week ${i + 1}</b> <span class="weeklabel">${pretty(ds[0])} – ${pretty(ds[6])}</span></span><span class="row" style="gap:12px">${count(all)} / ${all.length} published${can('content.delete') && ds.some(d => d.slice(0, 7) === monthKey() && S.posts.some(t => t.date === d)) ? `<button class="iconbtn weekclear" data-clearweek="${i}" title="Clear every day of this week in ${esc(period())} (e.g. a week away)">Clear week</button>` : ''}</span></div>
    <div class="calgrid">${ds.map(d => {
      const a = ts.filter(t => t.date === d), inMonth = d.slice(0, 7) === monthKey();
      return `<div ${inMonth ? `role="button" tabindex="0" data-day="${d}" aria-expanded="${S.expanded === d}" aria-label="${pretty(d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${count(a)} of ${a.length} published" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();this.click()}"` : ''} class="day compactday ${!inMonth ? 'other' : ''} ${d === today ? 'today' : ''} ${S.expanded === d ? 'selectedday' : ''}">
        <div class="daynum">${Number(d.slice(-2))}${d === today ? '<small class="accent">Today</small>' : ''}</div>
        ${inMonth ? `<div class="dailycount ${a.length && count(a) === a.length ? 'complete' : ''} ${!a.length && S.daysOff[d] !== undefined ? 'isoff' : ''}" ${S.daysOff[d] ? `title="${esc(S.daysOff[d])}"` : ''}>${a.length ? `<strong>${count(a)}</strong><span> / ${a.length}</span>` : ''}<small>${a.length ? (count(a) === a.length ? 'Complete' : d < today ? 'Past due' : d === today ? 'Due today' : 'Scheduled') : (S.daysOff[d] !== undefined ? (S.daysOff[d] ? esc(S.daysOff[d]) : 'Day off') : 'No posts')}</small></div>${a.some(t => t.monthly_item_id) ? `<span class="monthlymark" title="${a.filter(t => t.monthly_item_id).map(t => esc(t.title || t.type)).join(', ')}">★ ${a.filter(t => t.monthly_item_id).length}</span>` : ''}${a.length ? progress(a) : ''}` : ''}</div>`;
    }).join('')}</div>
    ${open ? `<div class="expandedweek">${ds.filter(d => d === S.expanded && d.slice(0, 7) === monthKey()).map(d => {
      const b = ts.filter(t => t.date === d), dayAll = S.posts.filter(t => t.date === d);
      return `<div class="daily"><div class="row between"><h3>${pretty(d, { weekday: 'long', month: 'short', day: 'numeric' })} ${d === today ? '<span class="pill accent">Today</span>' : ''}</h3>
        <div class="row dayactions"><span class="muted">${count(b)} / ${b.length} published</span>
          ${can('content.create') ? `<button class="iconbtn" data-addday="${d}">+ Add post</button>` : ''}
          ${can('content.complete') && b.some(t => !t.done) ? `<button class="iconbtn" data-completeday="${d}">✓ Mark all published</button>` : ''}
          ${can('content.generate') && S.daysOff[d] === undefined && !dayAll.length ? `<button class="iconbtn" data-markoff="${d}">Mark as day off</button>` : ''}
          ${can('content.delete') ? `<button class="iconbtn" style="color:var(--red)" data-clearday="${d}" ${dayAll.length ? '' : 'disabled'}>Clear day</button>` : ''}</div></div>
        ${S.daysOff[d] !== undefined ? `<div class="notice row between" style="margin:12px 0 0"><span>🌴 Day off${S.daysOff[d] ? ' · ' + esc(S.daysOff[d]) : ''} — “Generate daily slots” skips this day.</span>${can('content.generate') ? `<button class="iconbtn" data-unoff="${d}">Remove day off</button>` : ''}</div>` : ''}
        <div class="dayplatforms">${platformGroups().filter(g => S.filter === 'All' || g.members.includes(Number(S.filter))).map(g => {
          const group = b.filter(t => g.members.includes(t.platform_id));
          return `<div class="platformchecklist"><div class="platformheading" style="--p:${esc(g.color)}">${esc(g.name)}</div>${group.length ? group.map(t => taskHTML(t)).join('') : '<p class="muted">Nothing scheduled.</p>'}</div>`;
        }).join('')}</div></div>`;
    }).join('')}</div>` : ''}</section>`;
  }).join('')}</div>`;
}

/** Clear one day or a whole week (day off, holiday, a week away) — with reason + day-off memory + undo. */
function clearDates(dates) {
  const posts = S.posts.filter(t => dates.includes(t.date));
  const one = dates.length === 1;
  const when = one ? pretty(dates[0], { weekday: 'long', month: 'long', day: 'numeric' }) : `${pretty(dates[0])} – ${pretty(dates[dates.length - 1])}`;
  const d = openDialog(`<form id="cdf"><h2>${one ? 'Clear this day?' : 'Clear this week?'}</h2>
    <p class="muted" style="line-height:1.7">Remove all ${posts.length} posts from ${esc(when)} across every platform?${posts.some(t => t.done) ? ` <b>${count(posts)} are already checked off.</b>` : ''} This only clears the tracker; actual social posts stay published. This can be undone afterward.</p>
    <label>Reason (optional)</label><input id="cdr" maxlength="120" placeholder="${one ? 'e.g. Day off · birthday' : 'e.g. Cruise · team away'}">
    <label class="check"><input type="checkbox" id="cdo" checked> Remember as ${one ? 'a day off' : 'days off'} — “Generate daily slots” won’t refill ${one ? 'it' : 'them'}</label>
    <div class="actions"><button type="button" data-close>Keep content</button><button class="primary">Yes, clear ${one ? 'day' : 'week'}</button></div></form>`);
  $('#cdf', d).onsubmit = async e => {
    e.preventDefault();
    const r = await act('posts.clear_days', { dates, day_off: $('#cdo', d).checked, reason: $('#cdr', d).value });
    if (r) { d.close(); toast(`Cleared ${r.count} posts${r.days_off ? ` · ${r.days_off} day${r.days_off === 1 ? '' : 's'} off` : ''}`, { action: doUndo }); render(); }
  };
}
async function doUndo() {
  const r = await act('posts.undo', {});
  if (r) { toast(`Restored ${r.restored} post${r.restored === 1 ? '' : 's'}`); S.undo = null; render(); }
}

function monthlyHTML() {
  const items = S.monthly, done = items.filter(i => i.post?.done).length;
  return `<section class="section card" id="monthly-content"><div class="row between"><div><div class="eyebrow">Plan it once · Schedule when ready</div><h2 style="margin-top:9px">Monthly content list</h2><p class="muted">Choose a date to put an item on the calendar. Both views track the same post.</p></div>
    <div class="row"><span class="pill">${done} / ${items.length} complete</span>${can('monthly.manage') ? '<button id="monthlydefaults">Add monthly checklist</button><button class="primary" id="monthlyadd">+ Add monthly item</button>' : ''}</div></div>
  ${items.length ? items.map(i => {
    const t = i.post, p = plat(t?.platform_id || i.platform_id), canSched = t ? canEditPost(t) : can('content.create');
    return `<div class="monthlyrow"><input type="checkbox" data-monthcheck="${t?.id || ''}" ${t?.done ? 'checked' : ''} ${t && canToggle(t) ? '' : 'disabled'} aria-label="Mark ${esc(i.title)} complete">
      <div class="monthlyinfo"><b class="${t?.done ? 'accent' : ''}">${esc(t?.title || i.title)}</b><div class="taskmeta"><span class="tag" style="--p:${esc(p.color)}"><i class="dot"></i>${esc(p.name)}</span> · ${esc(t?.type || i.type)}${t && member(t.assignee_id) ? ' · ' + esc(member(t.assignee_id).name) : ''}</div>
        <div class="taskmeta">${t ? (t.done ? '✓ Published' : 'Scheduled · ' + pretty(t.date)) : 'Not scheduled yet'}</div></div>
      <div><label style="margin:0 0 5px">Assign date</label><input type="date" data-monthdate="${i.id}" value="${t?.date || ''}" min="${monthKey()}-01" max="${lastDay()}" ${canSched ? '' : 'disabled'} aria-label="Date for ${esc(i.title)}"></div>
      ${t ? `<button class="iconbtn" data-edit="${t.id}">${canEditPost(t) ? 'Edit post' : 'View post'}</button>` : ''}
      ${can('monthly.manage') ? `<button class="iconbtn" data-monthremove="${i.id}" aria-label="Remove ${esc(i.title)} from monthly list">Remove</button>` : ''}</div>`;
  }).join('') : '<div class="empty">Add our monthly live event, educational thread, product update, member spotlight, or branding post. Assign the dates when we’re ready.</div>'}</section>`;
}
function bindMonthly() {
  $('#monthlyadd') && ($('#monthlyadd').onclick = openMonthlyAdd);
  $('#monthlydefaults') && ($('#monthlydefaults').onclick = async () => { const r = await act('monthly.defaults', { month: monthKey() }); if (r) { toast(r.added ? `Added ${r.added} monthly items${r.scheduled ? ` · ${r.scheduled} put on their usual day` : ''}` : 'Monthly checklist already added'); render(); } });
  $$('[data-monthdate]').forEach(e => e.onchange = async () => { if (await act('monthly.schedule', { id: Number(e.dataset.monthdate), date: e.value }, e.value ? 'Scheduled for ' + pretty(e.value) : 'Unscheduled')) render(); });
  $$('[data-monthcheck]').forEach(e => e.onchange = async () => { if (!e.dataset.monthcheck) return; const r = await act('posts.toggle', { id: Number(e.dataset.monthcheck), done: e.checked }); if (!r) e.checked = !e.checked; else render(); });
  $$('[data-monthremove]').forEach(e => e.onclick = async () => { if (await act('monthly.remove', { id: Number(e.dataset.monthremove) }, 'Removed from the monthly list')) render(); });
}
function typeOptions(pid, sel) {
  const types = plat(pid).types;
  return (sel && !types.includes(sel) ? [...types, sel] : types).map(t => `<option ${t === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
}
function platformOptions(sel, includeInactive = false) { return S.platforms.filter(p => p.active || includeInactive || p.id === sel).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join(''); }
function openMonthlyAdd() {
  const first = activePlatforms()[0]?.id;
  const d = openDialog(`<form id="mf"><h2>Add monthly content</h2>
    <label for="mt">Topic / title</label><input id="mt" required placeholder="e.g. Meet the Price Meter carousel">
    <label for="mp">Platform</label><select id="mp">${platformOptions(first)}</select>
    <label for="mty">Content type</label><select id="mty">${typeOptions(first)}</select>
    <p class="muted">This stays in the monthly list until we assign a date.</p>
    <div class="actions"><button type="button" data-close>Cancel</button><button class="primary">Add to list</button></div></form>`);
  $('#mp', d).onchange = () => $('#mty', d).innerHTML = typeOptions(Number($('#mp', d).value));
  $('#mf', d).onsubmit = async e => { e.preventDefault(); if (await act('monthly.add', { month: monthKey(), title: $('#mt', d).value, platform_id: Number($('#mp', d).value), type: $('#mty', d).value }, 'Added to the monthly list')) { d.close(); render(); } };
}

async function openPlan() {
  const tpl = await get('templates.get');
  const isThisMonth = today.slice(0, 7) === monthKey();
  const d = openDialog(`<form id="pf"><h2>Build ${esc(period())}’s checklist</h2>
    <p class="muted">Choose what repeats each day. This adds blank planning slots, not finished posts. Existing posts are kept; duplicate slots are skipped.</p>
    ${tpl.slots.length ? tpl.slots.map(s => `<label class="check"><input type="checkbox" data-slot="${s.id}" ${s.active ? 'checked' : ''}><span class="grow"><span class="tag" style="--p:${esc(plat(s.platform_id).color)}"><i class="dot"></i></span> ${esc(plat(s.platform_id).name)} · ${esc(s.type)}</span><span class="badge">${daysLabel(s.days)}</span></label>`).join('') : '<div class="notice">No daily slot templates yet. Add them under Platforms & templates.</div>'}
    <div class="formgrid"><div><label>Schedule</label><select id="days"><option value="slots">Each slot’s own days (recommended)</option><option value="all">Every day</option><option value="weekdays">Monday–Friday only</option></select></div>
      <div><label>Starting from</label><input type="date" id="from" value="${isThisMonth ? today : monthKey() + '-01'}" min="${monthKey()}-01" max="${lastDay()}"></div></div>
    ${Object.keys(S.daysOff).length ? `<p class="muted small">🌴 ${Object.keys(S.daysOff).length} day${Object.keys(S.daysOff).length === 1 ? '' : 's'} off this month will be skipped.</p>` : ''}
    <label>Assign all slots to (optional)</label><select id="assignall"><option value="">Nobody yet</option>${S.team.filter(u => u.active).map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
    <div class="actions"><button type="button" data-close>Cancel</button><button class="primary">Generate month</button></div></form>`);
  $('#pf', d).onsubmit = async e => {
    e.preventDefault();
    const ids = $$('[data-slot]:checked', d).map(i => Number(i.dataset.slot));
    if (!ids.length) return toast('Pick at least one slot', { error: true });
    const r = await act('posts.generate', { month: monthKey(), slot_ids: ids, schedule: $('#days', d).value, from: $('#from', d).value, assignee_id: $('#assignall', d).value || null });
    if (r) { d.close(); toast(`Added ${r.added} slots${r.skipped ? ` · ${r.skipped} duplicates skipped` : ''}${r.days_off ? ` · ${r.days_off} days off skipped` : ''}`); if (S.page !== 'planner') go('planner'); else render(); }
  };
}

async function exportCSV() {
  try {
    const r = await get('backup.csv', { month: monthKey() });
    const csv = r.rows.map(row => row.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    download(new Blob(['﻿' + csv], { type: 'text/csv' }), `social-content-${monthKey()}.csv`);
  } catch (e) { toast(e.message, { error: true }); }
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- 6. post dialog (add / edit / view + comments) ---------- */
async function openPost(id, date) {
  let p = null, info = { can_edit: can('content.create'), comments: [], history: [] };
  if (id) { try { info = await get('posts.get', { id }); p = info.post; } catch (e) { return toast(e.message, { error: true }); } }
  const editable = p ? info.can_edit : can('content.create');
  const ro = editable ? '' : 'disabled';
  const pid = p?.platform_id || activePlatforms()[0]?.id;
  const defDate = p?.date || date || (today.startsWith(monthKey()) ? today : monthKey() + '-01');
  const assignOpts = `<option value="">Unassigned</option>${S.team.filter(u => u.active || u.id === p?.assignee_id).map(u => `<option value="${u.id}" ${u.id === (p ? p.assignee_id : (can('content.edit') ? null : S.me.id)) ? 'selected' : ''}>${esc(u.name)}${u.id === S.me.id ? ' (me)' : ''}</option>`).join('')}`;
  const d = openDialog(`<form id="tf"><div class="dlghead"><h2>${p ? (editable ? 'Edit content' : 'Post details') : 'Add content'}</h2><button type="button" class="iconbtn" data-close aria-label="Close">✕</button></div>
    <label>Post title / topic</label><input id="title" ${ro} value="${esc(p?.title)}" placeholder="e.g. NVIDIA: testing weekly support">
    <div class="formgrid">
      <div><label>Date</label><input id="date" type="date" required ${ro} value="${defDate}"></div>
      <div><label>Time (optional)</label><input id="time" type="time" ${ro} value="${esc(p?.time)}"></div>
      <div><label>Platform</label><select id="platform" ${ro}>${platformOptions(pid)}</select></div>
      <div><label>Content type</label><select id="type" ${ro}>${typeOptions(pid, p?.type)}</select></div>
      <div><label>Status</label><select id="status" ${ro}>${Object.entries(S.statuses).map(([k, v]) => `<option value="${k}" ${(p?.status || 'planned') === k ? 'selected' : ''} ${k === 'published' && !can('content.complete') ? 'disabled' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div><label>Assigned to</label><select id="assignee" ${ro} ${p && !can('content.edit') ? 'disabled' : ''}>${assignOpts}</select></div>
    </div>
    <label>Owner / label (optional)</label><input id="owner" ${ro} value="${esc(p?.owner)}" placeholder="Tyler / Bullseye / Team">
    <label>Published link / working link</label><input id="link" type="url" ${ro} value="${esc(p?.link)}" placeholder="https://">
    <label>Notes</label><textarea id="notes" ${ro} placeholder="Hook, asset, thumbnail idea, next step…">${esc(p?.notes)}</textarea>
    ${p ? `<p class="muted small">Created ${ago(p.created_at)}${p.done && p.done_at ? ` · Published ${ago(p.done_at)}${member(p.done_by) ? ' by ' + esc(member(p.done_by).name) : ''}` : ''}</p>` : ''}
    <div class="actions">
      ${p && can('content.delete') ? '<button type="button" id="del" class="danger">Delete post</button>' : ''}
      ${p && can('content.create') ? '<button type="button" id="dup">Duplicate</button>' : ''}
      <span style="flex:1"></span>
      <button type="button" data-close>${editable ? 'Cancel' : 'Close'}</button>${editable ? '<button class="primary">Save content</button>' : ''}</div></form>
    ${p ? `<div class="section"><h3>Comments</h3><div id="comments">${commentsHTML(info.comments)}</div>
      ${can('comments.add') ? `<form id="cf" class="row" style="margin-top:12px;flex-wrap:nowrap"><input id="cbody" placeholder="Write a comment, feedback or next step…" maxlength="3000"><button class="primary">Post</button></form>` : ''}</div>
      ${info.history.length ? `<div class="section"><h3>History</h3><div class="timeline" style="margin-top:8px">${info.history.map(h => `<div><b>${esc(h.name || 'Deleted user')}</b> · ${esc(h.summary)} · <span title="${esc(h.created_at)}">${ago(h.created_at)}</span></div>`).join('')}</div></div>` : ''}` : ''}`, { cls: 'wide' });
  $('#platform', d).onchange = () => $('#type', d).innerHTML = typeOptions(Number($('#platform', d).value));
  $('#tf', d).onsubmit = async e => {
    e.preventDefault();
    if (!editable) return d.close();
    const body = { id: p?.id, title: $('#title', d).value, date: $('#date', d).value, time: $('#time', d).value, platform_id: Number($('#platform', d).value),
      type: $('#type', d).value, status: $('#status', d).value, assignee_id: $('#assignee', d).value ? Number($('#assignee', d).value) : null,
      owner: $('#owner', d).value, link: $('#link', d).value.trim(), notes: $('#notes', d).value };
    if (p && !can('content.edit')) body.assignee_id = p.assignee_id;
    if (await act('posts.save', body, p ? 'Saved' : 'Post added')) { d.close(); refresh(); }
  };
  $('#del', d) && ($('#del', d).onclick = async () => { const r = await act('posts.delete', { id: p.id }); if (r) { d.close(); toast('Post deleted', { action: doUndo }); refresh(); } });
  $('#dup', d) && ($('#dup', d).onclick = async () => {
    const nd = prompt('Duplicate to which date? (YYYY-MM-DD)', p.date);
    if (nd && await act('posts.duplicate', { id: p.id, date: nd }, 'Duplicated to ' + nd)) { d.close(); refresh(); }
  });
  $('#cf', d) && ($('#cf', d).onsubmit = async e => {
    e.preventDefault();
    const body = $('#cbody', d).value.trim(); if (!body) return;
    if (await act('comments.add', { post_id: p.id, body })) {
      const fresh = await get('posts.get', { id: p.id }); $('#comments', d).innerHTML = commentsHTML(fresh.comments); $('#cbody', d).value = ''; bindComments(d, p.id);
    }
  });
  bindComments(d, p?.id);
}
function commentsHTML(list) {
  return list.length ? list.map(c => `<div class="comment"><div class="meta"><span class="avatar sm" style="--c:${esc(c.color || '#607a86')}">${esc(initials(c.name))}</span><b>${esc(c.name || 'Deleted user')}</b> · ${ago(c.created_at)}
    ${Number(c.user_id) === S.me.id || can('content.edit') ? `<button class="iconbtn" data-delcomment="${c.id}" style="margin-left:auto">Delete</button>` : ''}</div>${esc(c.body).replace(/\n/g, '<br>')}</div>`).join('') : '<p class="muted small">No comments yet.</p>';
}
function bindComments(d, pid) {
  $$('[data-delcomment]', d).forEach(b => b.onclick = async () => {
    if (await act('comments.delete', { id: Number(b.dataset.delcomment) })) { const fresh = await get('posts.get', { id: pid }); $('#comments', d).innerHTML = commentsHTML(fresh.comments); bindComments(d, pid); }
  });
}

/* ---------- 8. reports ---------- */
async function renderReports() {
  const r = await get('reports.get', { month: monthKey(), today });
  const t = r.totals, rate = (a, b) => b ? Math.round(a / b * 100) : 0;
  const days = r.days, [y, mo] = monthKey().split('-').map(Number), first = new Date(y, mo - 1, 1).getDay(), n = new Date(y, mo, 0).getDate();
  const heat = [];
  for (let i = 0; i < first; i++) heat.push('<div style="background:transparent"></div>');
  for (let i = 1; i <= n; i++) {
    const ds = `${monthKey()}-${String(i).padStart(2, '0')}`, v = days[ds];
    let l = 0, cls = '';
    if (v) { const p = v.done / v.total; l = p >= 1 ? 4 : p >= .66 ? 3 : p >= .33 ? 2 : 1; if (ds < today && p < 1) cls = 'miss'; }
    heat.push(`<div data-l="${l}" class="${cls}" title="${pretty(ds)}: ${v ? `${v.done}/${v.total} published` : 'day off'}">${i}${v ? `<br><b>${v.done}/${v.total}</b>` : ''}</div>`);
  }
  $('#view').innerHTML = `
  <div class="row between" style="margin-bottom:18px"><div class="row"><button id="prev">←</button><span class="monthlabel">${period()}</span><button id="next">→</button></div>${can('backup.export') ? '<button id="csv">Export month CSV ↓</button>' : ''}</div>
  <div class="cards">
    <div class="card"><div class="muted">Completion</div><div class="big accent">${rate(t.done, t.total)}%</div><div class="statline">${t.done} of ${t.total} posts published</div>${progress([], rate(t.done, t.total))}</div>
    <div class="card"><div class="muted">On-time rate</div><div class="big">${rate(t.on_time, t.done)}%</div><div class="statline">Checked off on or before the scheduled day</div></div>
    <div class="card"><div class="muted">Past due</div><div class="big ${t.overdue ? 'overdue' : ''}">${t.overdue}</div><div class="statline">Scheduled before today, not published</div></div>
    <div class="card"><div class="muted">Consistency streak</div><div class="big">${r.streak} <span class="muted" style="font-size:18px">days</span></div><div class="statline">Consecutive fully-completed days (days off skipped)</div></div>
  </div>
  <div class="section three">
    <div class="card"><h2>By platform</h2><table class="grid" style="margin-top:12px"><thead><tr><th>Platform</th><th>Published</th><th style="width:40%">Completion</th><th>Past due</th></tr></thead><tbody>
      ${r.platforms.length ? r.platforms.map(x => { const p = plat(x.platform_id); return `<tr><td><span class="tag" style="--p:${esc(p.color)}"><i class="dot"></i><b style="color:var(--text)">${esc(p.name)}</b></span></td><td>${x.done} / ${x.total}</td><td><div class="row" style="flex-wrap:nowrap"><div class="bar" style="flex:1;--p:${esc(p.color)}"><i style="width:${rate(x.done, x.total)}%"></i></div><span class="muted small">${rate(x.done, x.total)}%</span></div></td><td class="${x.overdue ? 'overdue' : 'muted'}">${x.overdue}</td></tr>`; }).join('') : '<tr><td colspan="4" class="muted">No posts this month.</td></tr>'}
    </tbody></table></div>
    <div class="card"><h2>Daily completion</h2><p class="muted small">Brighter = more of the day published. Red = past day left incomplete.</p>
      <div class="heat" style="margin-top:10px">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => `<div style="background:transparent;text-align:center;aspect-ratio:auto">${x}</div>`).join('')}${heat.join('')}</div></div>
  </div>
  <div class="section two">
    <div class="card"><h2>By team member</h2><table class="grid" style="margin-top:12px"><thead><tr><th>Person</th><th>Assigned</th><th>Published</th><th>On time</th><th>Past due</th></tr></thead><tbody>
      ${r.users.length ? r.users.map(x => { const u = member(x.user_id); return `<tr><td><div class="row" style="flex-wrap:nowrap">${u ? avatar(u, 'sm') : '<span class="avatar sm" style="--c:#2c414c">—</span>'}<span>${u ? esc(u.name) : (x.user_id ? 'Deleted user' : 'Unassigned')}</span></div></td><td>${x.total}</td><td>${x.done} <span class="muted small">(${rate(x.done, x.total)}%)</span></td><td>${rate(x.on_time, x.done)}%</td><td class="${x.overdue ? 'overdue' : 'muted'}">${x.overdue}</td></tr>`; }).join('') : '<tr><td colspan="5" class="muted">No posts this month.</td></tr>'}
    </tbody></table></div>
    <div class="card"><h2>By content type</h2><table class="grid" style="margin-top:12px"><thead><tr><th>Type</th><th>Published</th><th style="width:35%"></th></tr></thead><tbody>
      ${r.types.length ? r.types.map(x => { const p = plat(x.platform_id); return `<tr><td><span class="tag" style="--p:${esc(p.color)}"><i class="dot"></i>${esc(p.short_name || p.name)}</span> ${esc(x.type)}</td><td>${x.done} / ${x.total}</td><td><div class="bar" style="--p:${esc(p.color)}"><i style="width:${rate(x.done, x.total)}%"></i></div></td></tr>`; }).join('') : '<tr><td colspan="3" class="muted">No posts this month.</td></tr>'}
    </tbody></table></div>
  </div>
  ${r.metrics ? `<div class="section card"><div class="row between"><h2>Audience growth</h2><button id="goaud">Audience →</button></div>${growthHTML(r.metrics)}</div>` : ''}`;
  $('#prev').onclick = () => { S.current.setMonth(S.current.getMonth() - 1); render(); };
  $('#next').onclick = () => { S.current.setMonth(S.current.getMonth() + 1); render(); };
  $('#csv') && ($('#csv').onclick = exportCSV);
  $('#goaud') && ($('#goaud').onclick = () => go('audience'));
}

/* ---------- 9. audience ---------- */
function sparkline(points, color, w = 260, h = 64, byDate = false) {
  if (points.length < 2) return `<svg viewBox="0 0 ${w} ${h}" class="chart" style="height:${h}px" aria-hidden="true"><line x1="0" y1="${h - 4}" x2="${w}" y2="${h - 4}" stroke="#22323b" stroke-dasharray="4 4"/></svg>`;
  const vals = points.map(p => p[1]), min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const start = byDate ? Date.parse(points[0][0]) : 0;
  const duration = byDate ? Date.parse(points.at(-1)[0]) - start : points.length - 1;
  const xy = points.map((p, i) => [(byDate ? Date.parse(p[0]) - start : i) / (duration || 1) * (w - 8) + 4, h - 6 - (p[1] - min) / span * (h - 14)]);
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="chart" style="height:${h}px" role="img" aria-label="Trend from ${vals[0]} to ${vals[vals.length - 1]}">
    <path d="${d} L${xy[xy.length - 1][0]} ${h} L${xy[0][0]} ${h} Z" fill="${color}" opacity=".10"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="3.5" fill="${color}"/></svg>`;
}
function seriesFor(m, pid) { return [...m.history].reverse().filter(h => h.values[pid] != null).map(h => [h.date, Number(h.values[pid])]); }
function growthHTML(m) {
  if (!m.history.length) return '<div class="empty">No audience snapshots yet. Update audience counts to start tracking growth.</div>';
  return `<div class="platforms" style="margin-top:14px">${S.platforms.filter(p => p.active).map(p => {
    const s = seriesFor(m, p.id), first = s[0]?.[1], last = s[s.length - 1]?.[1];
    const change = s.length > 1 ? last - first : null;
    return `<div class="card platform" style="--p:${esc(p.color)};padding:18px"><div class="row between"><h3>${esc(p.name)}</h3><span class="muted small">${s.length} snapshot${s.length === 1 ? '' : 's'}</span></div>
      <div class="big" style="font-size:26px">${metricNumber(last)}</div><div class="muted small">${esc(p.metric_label)}${change !== null ? ` · <span class="${change >= 0 ? 'accent' : 'overdue'}">${change >= 0 ? '+' : ''}${change.toLocaleString()}${first ? ` (${change >= 0 ? '+' : ''}${(change / first * 100).toFixed(1)}%)` : ''}</span> since ${pretty(s[0][0])}` : ''}</div>
      ${sparkline(s, p.color)}</div>`;
  }).join('')}</div>`;
}
const canViewSocials = () => can('metrics.view') || can('socials.manage');

function publishedFeedHTML(items) {
  if (!items.length) return '<p class="muted">Recent posts from linked Instagram, X, and YouTube profiles appear here after syncing.</p>';
  return `<ul class="published-feed">${items.map(item => `<li>
    <div class="published-feed-meta"><span class="eyebrow">${esc(item.label)}</span><span>@${esc(item.handle)}</span>
      <time datetime="${esc(item.published_at)}">${esc(item.published_label)}</time></div>
    <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.caption || 'View post')} ↗</a>
  </li>`).join('')}</ul>`;
}

const socialCalendar = { month: '', day: '', platform: 'all' };
const socialGlyph = { instagram: 'IG', x: '𝕏', youtube: '▶' };
let todaySocialPlatform = 'all';

function bindTodaySocialTabs(data) {
  const root = $('.published-today');
  const list = $('[role=tablist]', root);
  const panel = $('#today-social-posts', root);
  const platforms = new Map([['all', 'All platforms']]);
  data.accounts.forEach(account => {
    if (Object.hasOwn(socialGlyph, account.platform)) platforms.set(account.platform, account.label);
  });
  if (!platforms.has(todaySocialPlatform)) todaySocialPlatform = 'all';
  list.innerHTML = [...platforms].map(([key, label]) => {
    const total = key === 'all' ? data.today_published.length : data.today_published.filter(item => item.platform === key).length;
    return `<button type="button" role="tab" id="today-social-${key}" data-today-platform="${key}" aria-controls="today-social-posts">
      ${esc(label)} <span>${total}</span></button>`;
  }).join('');
  const tabs = $$('[role=tab]', list);
  const select = key => {
    todaySocialPlatform = key;
    const items = key === 'all' ? data.today_published : data.today_published.filter(item => item.platform === key);
    tabs.forEach(tab => {
      const active = tab.dataset.todayPlatform === key;
      tab.setAttribute('aria-selected', active);
      tab.tabIndex = active ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', 'today-social-' + key);
    const syncing = data.configured && data.accounts.some(account =>
      platforms.has(account.platform) && (key === 'all' || key === account.platform) &&
      ['pending', 'syncing'].includes(account.status));
    panel.innerHTML = items.length ? publishedCards(items) : `<p class="empty">${syncing
      ? 'Waiting for the social sync to finish.'
      : key === 'all' ? 'No imported posts for this date.' : `No ${esc(platforms.get(key))} posts imported for today.`}</p>`;
    bindPublishedImages(panel);
    $$('[data-published-item]', panel).forEach(button => button.onclick = () => {
      const item = items[Number(button.dataset.publishedItem)];
      openPublished([item], item.label + ' post');
    });
  };
  list.onclick = e => {
    const tab = e.target.closest('[role=tab]');
    if (tab) select(tab.dataset.todayPlatform);
  };
  list.onkeydown = e => {
    const index = tabs.indexOf(e.target);
    if (index < 0) return;
    const next = {ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1}[e.key];
    if (next == null) return;
    e.preventDefault();
    tabs[next].focus();
    select(tabs[next].dataset.todayPlatform);
  };
  select(todaySocialPlatform);
}

function publishedVisual(item, compact = false) {
  return `<span class="published-visual ${compact ? 'mini' : ''}" data-platform="${esc(item.platform)}">
    <span aria-hidden="true">${socialGlyph[item.platform] || '●'}</span>
    ${item.preview?.thumbnail ? `<img src="${esc(item.preview.thumbnail)}" loading="lazy" referrerpolicy="no-referrer" alt="">` : ''}
  </span>`;
}

function bindPublishedImages(root) {
  $$('img', root).forEach(img => {
    const hide = () => { img.hidden = true; };
    img.addEventListener('error', hide, {once:true});
    if (img.complete && !img.naturalWidth) hide();
  });
}

function publishedCards(items, detailed = false, expandable = false) {
  if (!items.length) return '<p class="empty">No imported posts for this date.</p>';
  return `<div class="published-cards">${items.map((item, i) => {
    const stats = ['views','likes','comments','replies','reposts'].filter(key => item.preview?.[key] != null);
    return `<article class="published-card">
      ${publishedVisual(item)}
      <div class="published-card-body">
        <span class="eyebrow">${esc(item.label)}</span>
        <div class="published-feed-meta"><span>@${esc(item.handle)}</span><time datetime="${esc(item.published_at)}">${esc(item.published_label)}</time></div>
        <p ${expandable ? `id="published-caption-${i}"` : ''} class="${!detailed || expandable ? 'published-excerpt' : ''}">${esc(item.caption || 'Published post')}</p>
        ${expandable ? `<button type="button" class="published-caption-toggle" aria-expanded="false" aria-controls="published-caption-${i}" hidden>View more</button>` : ''}
        ${stats.length ? `<dl class="socialmetrics">${stats.map(key => `<div><dt>${key}</dt><dd>${metricNumber(item.preview[key])}</dd></div>`).join('')}</dl>` : ''}
        ${detailed ? `<a class="published-source" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Open original ↗</a>`
          : `<button data-published-item="${i}">View post →</button>`}
      </div>
    </article>`;
  }).join('')}</div>`;
}

function updatePublishedCaptionToggles() {
  $$('.published-caption-toggle').forEach(button => {
    const caption = document.getElementById(button.getAttribute('aria-controls'));
    const previewHeight = parseFloat(getComputedStyle(caption).lineHeight) * 3;
    button.hidden = caption.scrollHeight <= Math.ceil(previewHeight);
    button.onclick = () => {
      const expanded = caption.classList.toggle('published-excerpt') === false;
      button.setAttribute('aria-expanded', String(expanded));
      button.textContent = expanded ? 'View less' : 'View more';
    };
  });
}

window.addEventListener('resize', updatePublishedCaptionToggles);

function openPublished(items, title) {
  const dialog = openDialog(`<div class="dlghead"><h2>${esc(title)}</h2><button type="button" class="iconbtn" data-close aria-label="Close">✕</button></div>
    ${publishedCards(items, true)}`, {cls:'wide published-dialog'});
  bindPublishedImages(dialog);
}

function publishedPlatformFilters(platforms, counts = null) {
  return `<div class="row published-filters" role="group" aria-label="Filter by platform">
    ${Object.entries({all:'All platforms', ...platforms}).map(([key,label]) => `<button data-published-platform="${esc(key)}" aria-pressed="${key === socialCalendar.platform}">${esc(label)}${counts ? ` <span class="published-filter-count">${counts.get(key) ?? 0}</span>` : ''}</button>`).join('')}
  </div>`;
}

function bindPublishedPlatformFilters() {
  $$('[data-published-platform]').forEach(button => button.onclick = async () => {
    socialCalendar.platform = button.dataset.publishedPlatform;
    await refresh();
    $(`[data-published-platform="${socialCalendar.platform}"]`)?.focus();
  });
}


function renderPublishedDay(date, data, posts) {
  const title = pretty(date, {dateStyle:'full'});
  const counts = new Map();
  for (const item of data.items) {
    if (item.workspace_date !== date) continue;
    counts.set('all', (counts.get('all') ?? 0) + 1);
    counts.set(item.platform, (counts.get(item.platform) ?? 0) + 1);
  }
  $('#view').innerHTML = `<section class="published-day-view" ${data.configured ? 'data-social-poll' : ''}>
    <div class="row between published-toolbar">
      <button id="published-back">← Back to calendar</button>
      <div class="row"><button id="published-prev-day" aria-label="Previous day">←</button>
        <button id="published-open-today">Today</button><button id="published-next-day" aria-label="Next day">→</button></div>
    </div>
    <h2 id="published-day-title" tabindex="-1">${esc(title)}</h2>
    <p class="muted small">${posts.length} published post${posts.length === 1 ? '' : 's'}</p>
    ${publishedPlatformFilters(data.platforms, counts)}
    ${publishedCards(posts, true, true)}
  </section>`;
  const dayOffset = offset => {
    const next = new Date(date + 'T12:00:00');
    next.setDate(next.getDate() + offset);
    return showPublishedDay(localDate(next));
  };
  $('#published-prev-day').onclick = () => dayOffset(-1);
  $('#published-next-day').onclick = () => dayOffset(1);
  $('#published-open-today').onclick = () => showPublishedDay(data.today);
  $('#published-back').onclick = async () => {
    await go('social-feed');
    $(`[data-published-day="${date}"]`)?.focus();
  };
  bindPublishedPlatformFilters();
  bindPublishedImages($('.published-day-view'));
  updatePublishedCaptionToggles();
}

async function renderPublishedCalendar() {
  const {month, day} = socialCalendar;
  const d = await get('socials.calendar', month ? {month} : {});
  if (S.page !== 'social-feed' || socialCalendar.month !== month || socialCalendar.day !== day) return;
  const first = new Date(d.month + '-01T12:00:00');
  const year = first.getFullYear(), monthIndex = first.getMonth();
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const grouped = new Map();
  for (const item of d.items) {
    if (socialCalendar.platform !== 'all' && item.platform !== socialCalendar.platform) continue;
    if (!grouped.has(item.workspace_date)) grouped.set(item.workspace_date, []);
    grouped.get(item.workspace_date).push(item);
  }
  if (day) {
    renderPublishedDay(day, d, grouped.get(day) || []);
    return;
  }
  const monthLabel = first.toLocaleDateString('en-US', {month:'long', year:'numeric'});
  const cells = Array.from({length:days}, (_, i) => {
    const date = d.month + '-' + String(i + 1).padStart(2, '0');
    const posts = grouped.get(date) || [];
    const label = `${pretty(date, {dateStyle:'full'})}, ${posts.length} post${posts.length === 1 ? '' : 's'}`;
    const flags = `class="published-day ${date === d.today ? 'is-today' : ''}" ${date === d.today ? 'aria-current="date"' : ''}`;
    return `<button ${flags} data-published-day="${date}" aria-label="${esc(label)}">
      <span class="published-day-head"><span class="published-day-number">${i + 1}</span>${posts.length ? `<span class="published-day-count">${posts.length}</span>` : ''}</span>
      ${posts.slice(0, 2).map(item => `<span class="published-cell-post">${publishedVisual(item, true)}<span>${esc(item.caption || item.label)}</span></span>`).join('')}
      ${posts.length > 2 ? `<small>+${posts.length - 2} more</small>` : ''}
    </button>`;
  }).join('');
  const blanks = n => '<span class="published-day blank" aria-hidden="true"></span>'.repeat(n);
  $('#view').innerHTML = `<section class="card published-calendar" ${d.configured ? 'data-social-poll' : ''}>
    <div class="row between published-toolbar"><h2>${esc(monthLabel)}</h2><div class="row">
      <button id="published-prev" aria-label="Previous month">←</button><button id="published-today">Today</button><button id="published-next" aria-label="Next month">→</button>
    </div></div>
    ${publishedPlatformFilters(d.platforms)}
    <div class="published-calendar-grid">
      ${DOW.map(day => `<div class="published-weekday">${day}</div>`).join('')}
      ${blanks(first.getDay())}${cells}${blanks((7 - (first.getDay() + days) % 7) % 7)}
    </div>
    ${grouped.size ? '' : '<p class="muted small">No imported posts this month for the selected platform.</p>'}
  </section>`;
  bindPublishedImages($('#view'));
  const changeMonth = offset => {
    first.setMonth(first.getMonth() + offset);
    socialCalendar.month = localDate(first).slice(0, 7);
    refresh();
  };
  $('#published-prev').onclick = () => changeMonth(-1);
  $('#published-next').onclick = () => changeMonth(1);
  $('#published-today').onclick = () => { socialCalendar.month = ''; refresh(); };
  bindPublishedPlatformFilters();
  $$('[data-published-day]').forEach(button => button.onclick = () => showPublishedDay(button.dataset.publishedDay));
}

function socialCards(accounts, manage = false, configured = false, chart = null) {
  return `<div class="platforms socialcards">${accounts.map(a => {
    const syncing = a.status === 'syncing';
    const status = !configured && manage ? 'Setup required' :
      ({pending:'Awaiting sync', syncing:'Syncing', ready:a.stale ? 'Update due' : 'Up to date', error:'Sync error'}[a.status] || 'Awaiting sync');
    const secondary = [['Posts / videos', a.posts], ['Likes', a.likes], ['Views', a.views]]
      .filter(([, value]) => value != null);
    return `<article class="card">
      <div class="row between"><span class="eyebrow">${esc(a.label)}</span><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Public profile ↗</a></div>
      <h3>${esc(a.name || '@' + a.handle)}</h3>
      <div class="big">${metricNumber(a.followers)}</div>
      <div class="muted small">${esc(a.metric)}${a.growth == null ? '' : ` · <span class="${a.growth >= 0 ? 'accent' : 'overdue'}">${a.growth >= 0 ? '+' : ''}${metricNumber(a.growth)}</span> over the last 30 days`}</div>
      ${chart ? chart(a) : a.history.length >= 2 ? sparkline(a.history.map(day => [day.date, day.followers]), '#04e7d4') : ''}
      ${secondary.length ? `<dl class="socialmetrics">${secondary.map(([label, value]) => `<div><dt>${label}</dt><dd>${metricNumber(value)}</dd></div>`).join('')}</dl>` : ''}
      <p class="muted small">${a.last_synced ? 'Captured ' + esc(a.last_synced) : 'No snapshot yet'} · ${status}</p>
      ${manage && a.error ? `<p class="overdue small">${esc(a.error)}</p>` : ''}
      ${manage ? `<div class="row">
        <button data-social-refresh="${a.id}" ${!configured || syncing ? 'disabled' : ''}>${syncing ? 'Syncing…' : 'Sync now'}</button>
        <button class="danger" data-social-remove="${a.id}">Unlink</button>
      </div>` : ''}
    </article>`;
  }).join('')}</div>`;
}

let socialPlanningMonth = '';

function socialPublishingSummary({accounts, planning}) {
  const reporting = accounts.filter(account => account.followers != null);
  const audience = reporting.reduce((sum, account) => sum + Number(account.followers), 0);
  const percent = planning?.month_total ? Math.round(100 * planning.month_done / planning.month_total) : 0;
  return `<section class="social-performance">
    <div class="row between social-performance-heading"><h2>${planning ? 'Publishing performance' : 'Social audience'}
      ${planning ? `<span class="weeklabel">${pretty(planning.month + '-01', {month:'long', year:'numeric'})}</span>` : ''}</h2>
      ${planning ? '<div class="row"><button data-planning-month="-1" aria-label="Previous month">←</button><button data-planning-month="1" aria-label="Next month">→</button><button id="social-planning-calendar">Open calendar →</button></div>' : ''}</div>
    <div class="cards">
      <div class="card"><div class="muted">Combined audience</div><div class="big">${metricNumber(reporting.length ? audience : null)}</div><div class="statline">${reporting.length} of ${accounts.length} profiles reporting · people may follow multiple profiles</div></div>
      ${planning ? `<div class="card"><div class="muted">Month completion</div><div class="big accent">${percent}%</div><div class="statline">${planning.month_done} of ${planning.month_total} planned posts published</div>${progress([], percent)}</div>
      <div class="card"><div class="muted">Today’s checklist</div><div class="big">${planning.today_done} <span class="muted social-planned-total">/ ${planning.today_total}</span></div><div class="statline">${planning.today_total - planning.today_done} left today · ${planning.upcoming} open in the next 7 days</div></div>
      <div class="card"><div class="muted">Past due</div><div class="big ${planning.past_due ? 'overdue' : ''}">${planning.past_due}</div><div class="statline">Uncompleted posts before today</div></div>` : ''}
    </div>
  </section>`;
}

function openSocialTracking(date, expand = false) {
  openTracker(date, expand ? 'day' : 'month');
}

async function renderSocials() {
  const requestedMonth = socialPlanningMonth;
  const d = await get('socials.list', {planning_month: requestedMonth});
  if (S.page !== 'socials' || socialPlanningMonth !== requestedMonth) return;
  const manage = can('socials.manage');
  const canConfigure = S.me.role.slug === 'superadmin';
  $('#view').innerHTML = `
    ${socialPublishingSummary(d)}
    ${weekPlanHTML(d.planning?.week, d.today)}
    <div class="section row between"><h2>Connected social analytics</h2><div class="row">
      ${!d.configured && canConfigure ? '<button id="connect-apify">Connect Apify</button>' : ''}
      ${can('dashboard.view') ? '<button id="social-publishing-overview">Publishing overview</button>' : ''}
      ${manage ? '<button class="primary" id="link-social">Link profile</button>' : ''}
    </div></div>
    ${!d.configured && manage ? `<p class="notice">${canConfigure ? 'Connect your Apify account to load analytics for profiles you have already linked.' : 'Ask the Super Admin to connect Apify to load analytics.'}</p>` : ''}
    <div ${manage && d.configured && d.accounts.length ? 'data-social-poll' : ''}>
      ${d.accounts.length ? socialCards(d.accounts, manage, d.configured) : '<p class="empty">No social profiles linked yet.</p>'}
    </div>
    <section class="section published-today">
      <div class="row between"><div><h2>Today’s posts <span class="weeklabel">${pretty(d.today, {dateStyle:'long'})}</span></h2></div>
        <button id="social-calendar-link">Open published calendar →</button></div>
      <div class="today-social-tabs" role="tablist" aria-label="Today’s posts by platform"></div>
      <div id="today-social-posts" role="tabpanel" tabindex="0"></div>
    </section>`;
  $$('[data-planning-month]').forEach(button => button.onclick = () => {
    const month = new Date(d.planning.month + '-01T12:00:00');
    month.setMonth(month.getMonth() + Number(button.dataset.planningMonth));
    socialPlanningMonth = localDate(month).slice(0, 7);
    render();
  });
  if (d.planning) {
    $('#social-planning-calendar').onclick = () => openSocialTracking(d.planning.month + '-01');
    $('#jump2').onclick = () => openSocialTracking(d.today);
    $$('[data-weekday]').forEach(button => button.onclick = () => openSocialTracking(button.dataset.weekday, true));
  }
  if ($('#social-publishing-overview')) $('#social-publishing-overview').onclick = () => go('overview');
  bindTodaySocialTabs(d);
  if (!manage) return;

  if ($('#connect-apify')) $('#connect-apify').onclick = () => {
    const dialog = openDialog(`<form><div class="dlghead"><h2>Connect Apify</h2>
      <button type="button" class="iconbtn" data-close aria-label="Close">✕</button></div>
      <label for="apify-token">Apify API token</label>
      <input id="apify-token" name="token" type="password" required maxlength="250" autocomplete="off">
      <div class="actions"><button type="button" data-close>Cancel</button><button class="primary" type="submit">Connect Apify</button></div></form>`);
    const form = $('form', dialog);
    form.onsubmit = async e => {
      e.preventDefault();
      const submit = $('button[type=submit]', form);
      submit.disabled = true;
      if (await act('socials.connect', {token: form.elements.token.value}, 'Apify connected')) {
        form.reset();
        dialog.close();
        refresh();
      } else {
        submit.disabled = false;
      }
    };
  };

  $('#link-social').onclick = () => {
    const dialog = openDialog(`<form><div class="dlghead"><h2>Link a social profile</h2>
      <button type="button" class="iconbtn" data-close aria-label="Close">✕</button></div>
      <label for="social-platform">Platform</label><select id="social-platform" name="platform">${Object.entries(d.platforms).map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`).join('')}</select>
      <label for="social-profile">Public profile URL or handle</label>
      <input id="social-profile" name="profile" required maxlength="1500" placeholder="@handle" autocomplete="off">
      <div class="actions"><button type="button" data-close>Cancel</button><button class="primary" type="submit">Link profile</button></div></form>`);
    const form = $('form', dialog);
    form.onsubmit = async e => {
      e.preventDefault();
      const submit = $('button[type=submit]', form);
      submit.disabled = true;
      if (await act('socials.add', Object.fromEntries(new FormData(form)), 'Profile linked')) {
        dialog.close();
        refresh();
      } else {
        submit.disabled = false;
      }
    };
  };
  $$('[data-social-refresh]').forEach(button => button.onclick = async () => {
    button.disabled = true;
    button.textContent = 'Syncing…';
    if (await act('socials.refresh', {id: Number(button.dataset.socialRefresh)})) refresh();
    else {
      button.disabled = false;
      button.textContent = 'Sync now';
    }
  });
  $$('[data-social-remove]').forEach(button => button.onclick = async () => {
    if (!await confirmBox('Unlink profile?', 'The profile will be removed from analytics. Linking it again restores its saved history.', 'Unlink')) return;
    if (await act('socials.remove', {id: Number(button.dataset.socialRemove)}, 'Profile unlinked')) refresh();
  });
}

let audienceDays = 30;

function audienceTimeline(accounts, days, end) {
  const first = trackerShift(end, 1 - days);
  const dates = [...new Set([first, ...accounts.flatMap(account => account.history.map(day => day.date)
    .filter(date => date >= first && date <= end))])].sort();
  const series = accounts.map(account => {
    const snapshots = [...account.history].sort((a,b) => a.date.localeCompare(b.date));
    let latest = null;
    let next = 0;
    return dates.map(date => {
      const previous = next;
      while (next < snapshots.length && snapshots[next].date <= date) latest = snapshots[next++].followers;
      return {date, count:latest, recorded:next > previous};
    });
  });
  return {
    profiles: series.map(points => points.filter(point => point.recorded).map(({date, count}) => [date, count])),
    combined: dates.flatMap((date, index) => {
      const samples = series.map(points => points[index]);
      return samples.some(point => point.recorded) && samples.every(point => point.count != null) ?
        [[date, samples.reduce((sum, point) => sum + point.count, 0)]] : [];
    }),
  };
}

function audienceChart(points, color, height) {
  if (points.length < 2) return '<p class="muted small">More snapshots are needed to chart this period.</p>';
  const first = points[0], last = points.at(-1);
  const delta = last[1] - first[1];
  return `<div class="audience-chart">${sparkline(points, color, 720, height, true)}
    <div class="row between muted small"><span>${pretty(first[0])}</span><strong class="${delta < 0 ? 'overdue' : 'accent'}">${delta > 0 ? '+' : ''}${metricNumber(delta)} in period</strong><span>${pretty(last[0])}</span></div></div>`;
}

async function renderAudience() {
  const range = audienceDays;
  const data = await get('socials.list');
  if (S.page !== 'audience' || audienceDays !== range) return;
  const accounts = data.accounts;
  const known = accounts.filter(account => account.followers != null);
  const total = known.length ? known.reduce((sum, account) => sum + account.followers, 0) : null;
  const trends = audienceTimeline(known, range, data.today);
  const byId = new Map(known.map((account, index) => [account.id, trends.profiles[index]]));
  const pending = accounts.some(account => ['pending','syncing'].includes(account.status));
  const syncing = data.configured && pending;
  const canFetch = can('socials.manage') && data.configured && accounts.length;
  const history = accounts.flatMap(account => account.history.map(day => ({
    date:day.date, label:account.label, handle:account.handle, followers:day.followers,
  }))).sort((a,b) => b.date.localeCompare(a.date) || a.label.localeCompare(b.label)).slice(0,60);
  $('#view').innerHTML = `<div ${canFetch ? 'data-social-poll' : ''}>
    <div class="row between"><h2>Current audience</h2><div class="row">
      <button type="button" id="audience-profiles">Connected profiles →</button>
      ${canFetch ? `<button type="button" class="primary" id="audience-fetch" ${syncing ? 'disabled' : ''}>${syncing ? 'Fetching counts…' : 'Fetch audience counts'}</button>` : ''}
    </div></div>
    <section class="section card audience-hero"><div class="row between"><div><div class="muted">Combined followers and subscribers</div>
      <div class="big">${metricNumber(total)}</div></div><div class="company-segment" role="group" aria-label="Audience trend range">
      ${[7,30].map(days => `<button data-audience-days="${days}" aria-pressed="${range === days}">${days}D</button>`).join('')}</div></div>
      <div class="muted small">${known.length} of ${accounts.length} connected profiles reporting · People may follow more than one platform.</div>
      ${accounts.length ? '' : '<p class="muted">Link profiles in Socials to fetch audience counts.</p>'}
      ${accounts.length && !data.configured ? '<p class="muted">Connect Apify in Socials to fetch audience counts.</p>' : ''}
      ${known.length ? audienceChart(trends.combined, 'var(--teal)', 170) : ''}
    </section>
    ${accounts.length ? `<section class="section"><h2>Growth by profile</h2>${socialCards(accounts, false, false, account =>
      audienceChart(byId.get(account.id) || [], ({instagram:'#efa56b',x:'#76b6ff',youtube:'#ff7279'})[account.platform] || 'var(--teal)', 72))}</section>` : ''}
    ${accounts.some(account => account.error) ? `<p class="notice warn">${accounts.filter(account => account.error).map(account => esc(account.label + ': ' + account.error)).join(' · ')}</p>` : ''}
    <section class="section card"><h2>Snapshot history</h2>
      ${history.length ? `<div class="tablewrap"><table class="grid"><thead><tr><th scope="col">Date</th><th scope="col">Platform</th><th scope="col">Profile</th><th scope="col">Followers / subscribers</th></tr></thead>
        <tbody>${history.map(day => `<tr><td>${esc(customerDateLabel(day.date))}</td><td>${esc(day.label)}</td><td>@${esc(day.handle)}</td><td>${metricNumber(day.followers)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">Fetched counts will appear here after the first sync.</p>'}
    </section></div>`;
  $$('[data-audience-days]').forEach(button => button.onclick = () => { audienceDays = Number(button.dataset.audienceDays); refresh(); });
  $('#audience-profiles').onclick = () => go('socials');
  const fetchButton = $('#audience-fetch');
  if (fetchButton) fetchButton.onclick = async () => {
    fetchButton.disabled = true;
    fetchButton.textContent = 'Fetching counts…';
    const result = await act('socials.audience_refresh', {});
    if (S.page === 'audience') await refresh();
    if (result && S.page === 'audience' && !S.busy) {
      try {
        await post('socials.poll');
        if (S.page === 'audience') await refresh();
      } catch (e) {
        // The scheduled poll will retry.
      }
    }
  };
}
async function openMetrics() {
  const m = S.metrics && S.page === 'audience' ? S.metrics : await get('metrics.get');
  const d = openDialog(`<form id="mf"><h2>Update audience counts</h2><p class="muted">Enter our actual totals. Leave blank until the numbers are available.</p>
    <div class="formgrid"><div><label>Snapshot date</label><input type="date" id="mdate" value="${today}" max="${today}" required></div><div><label>Note (optional)</label><input id="mnote" placeholder="e.g. After NVDA video went viral"></div></div>
    ${activePlatforms().map(p => `<label>${esc(p.name)} ${esc(p.metric_label)}</label><input data-metric="${p.id}" type="number" min="0" step="1" value="${m.current[p.id] ?? ''}" placeholder="Not entered">`).join('')}
    <div class="actions"><button type="button" data-close>Cancel</button><button class="primary">Save metrics</button></div></form>`);
  $('#mf', d).onsubmit = async e => {
    e.preventDefault();
    const values = {}; $$('[data-metric]', d).forEach(i => values[i.dataset.metric] = i.value === '' ? null : Number(i.value));
    if (await act('metrics.save', { date: $('#mdate', d).value, note: $('#mnote', d).value, values }, 'Audience counts saved')) { d.close(); render(); }
  };
}

/* ---------- 10. team ---------- */
async function renderTeam() {
  const r = await get('users.list');
  const manage = can('users.manage');
  $('#view').innerHTML = `
  <div class="row between" style="margin-bottom:18px"><h2>${r.users.filter(u => u.active).length} active members <span class="weeklabel">${r.users.filter(u => !u.active).length} deactivated</span></h2>${manage ? '<button class="primary" id="adduser">+ Add user</button>' : ''}</div>
  <div class="card"><div class="tablewrap"><table class="grid"><thead><tr><th>Member</th>${manage ? '<th>Email</th>' : ''}<th>Role</th><th>Status</th><th>Workload</th><th>Last sign-in</th>${manage ? '<th></th>' : ''}</tr></thead><tbody>
  ${r.users.map(u => `<tr style="${u.active ? '' : 'opacity:.55'}"><td><div class="row" style="flex-wrap:nowrap">${avatar(u)}<div><b>${esc(u.name)}</b>${u.id === S.me.id ? ' <span class="badge teal">You</span>' : ''}<div class="muted small">${esc(u.title)}</div></div></div></td>
    ${manage ? `<td class="muted">${esc(u.email)}</td>` : ''}<td><span class="badge ${u.role_slug === 'superadmin' ? 'amber' : u.role_slug === 'admin' ? 'teal' : ''}">${esc(u.role_name)}</span></td>
    <td>${u.active ? '<span class="badge teal">Active</span>' : '<span class="badge red">Deactivated</span>'}</td>
    <td><span class="muted small">${u.stats.done} / ${u.stats.total} published</span><div class="bar" style="margin-top:5px"><i style="width:${u.stats.total ? Math.round(u.stats.done / u.stats.total * 100) : 0}%"></i></div></td>
    <td class="muted small">${ago(u.last_login_at)}</td>
    ${manage ? `<td style="white-space:nowrap">${u.id === S.me.id || u.role_level < S.me.role.level || S.me.role.slug === 'superadmin' ? `<button class="iconbtn" data-edituser="${u.id}">Edit</button>` : ''}${u.id !== S.me.id && (u.role_level < S.me.role.level || S.me.role.slug === 'superadmin') ? `<button class="iconbtn" data-toggleuser="${u.id}">${u.active ? 'Deactivate' : 'Reactivate'}</button><button class="iconbtn danger" data-deluser="${u.id}">Remove</button>` : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table></div></div>
  <div class="section card"><div class="row between"><h2>Who can do what</h2>${can('roles.manage') ? '<button id="goroles">Edit roles & permissions →</button>' : ''}</div>
    <div class="list" style="margin-top:10px">${r.roles.map(x => `<div class="li"><span class="badge ${x.slug === 'superadmin' ? 'amber' : x.slug === 'admin' ? 'teal' : ''}">${esc(x.name)}</span><div class="grow muted">${esc(x.description)}</div><span class="muted small">${x.users} user${x.users === 1 ? '' : 's'}</span></div>`).join('')}</div>
    <p class="muted small" style="margin-top:12px">Admins can add, edit and remove anyone in a role below their own. Only a Super Admin can manage other Super Admins or change permissions.</p></div>`;
  $('#adduser') && ($('#adduser').onclick = () => openUser(null, r.roles));
  $('#goroles') && ($('#goroles').onclick = () => go('roles'));
  $$('[data-edituser]').forEach(b => b.onclick = () => openUser(r.users.find(u => u.id === Number(b.dataset.edituser)), r.roles));
  $$('[data-toggleuser]').forEach(b => b.onclick = async () => {
    const u = r.users.find(x => x.id === Number(b.dataset.toggleuser));
    if (u.active && !await confirmBox('Deactivate ' + u.name + '?', 'They’ll be signed out immediately and can’t sign in until reactivated. Their posts and history stay.', 'Deactivate')) return;
    if (await act('users.save', { ...u, active: !u.active, password: '' }, u.active ? 'Deactivated' : 'Reactivated')) { await reloadTeam(); render(); }
  });
  $$('[data-deluser]').forEach(b => b.onclick = async () => {
    const u = r.users.find(x => x.id === Number(b.dataset.deluser));
    if (await confirmBox('Remove ' + u.name + '?', `This permanently deletes their account. Their ${u.stats.total} assigned posts stay on the calendar, unassigned (their name is kept as the owner label). Consider deactivating instead.`, 'Remove user')
      && await act('users.delete', { id: u.id }, 'User removed')) { await reloadTeam(); render(); }
  });
}
async function reloadTeam() { const b = await get('boot'); S.team = b.team; S.platforms = b.platforms; }
function openUser(u, roles) {
  const self = u && u.id === S.me.id;
  const assignable = roles.filter(r => r.assignable || (u && r.id === u.role_id));
  const d = openDialog(`<form id="uf"><h2>${u ? 'Edit ' + esc(u.name) : 'Add a team member'}</h2>
    <div class="formgrid"><div><label>Full name</label><input id="un" required value="${esc(u?.name)}"></div><div><label>Email (used to sign in)</label><input id="ue" type="email" required value="${esc(u?.email)}"></div>
      <div><label>Role</label><select id="ur" ${self ? 'disabled' : ''}>${assignable.map(r => `<option value="${r.id}" ${(u ? u.role_id : roles.find(x => x.slug === 'creator')?.id) === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
      <div><label>Job title (optional)</label><input id="ut" value="${esc(u?.title)}" placeholder="Video editor"></div>
      <div><label>${u ? 'Reset password (leave blank to keep)' : 'Temporary password (min. 8)'}</label><input id="up" type="text" ${u ? '' : 'required minlength="8"'} autocomplete="new-password" placeholder="${u ? '••••••••' : ''}"></div>
      <div><label>Colour</label><div class="row" style="flex-wrap:nowrap"><input id="uc" type="color" class="swatch" value="${esc(u?.color || randomColor())}"><button type="button" id="genpw" class="iconbtn">Generate password</button></div></div></div>
    <p class="muted small" id="roledesc"></p>
    ${!self ? `<label class="check"><input type="checkbox" id="ua" ${!u || u.active ? 'checked' : ''}> Account active (can sign in)</label>` : ''}
    <div class="notice">Share the email and password with them privately. ${u ? 'Resetting a password or changing the role signs them out of every device.' : 'They can change their password from My profile.'}</div>
    <div class="actions"><button type="button" data-close>Cancel</button><button class="primary">${u ? 'Save changes' : 'Add user'}</button></div></form>`);
  const desc = () => $('#roledesc', d).textContent = roles.find(r => r.id === Number($('#ur', d).value))?.description || '';
  $('#ur', d).onchange = desc; desc();
  $('#genpw', d).onclick = () => { const a = new Uint32Array(3); crypto.getRandomValues(a); $('#up', d).value = 'Ta-' + [...a].map(x => x.toString(36)).join('').slice(0, 11); };
  $('#uf', d).onsubmit = async e => {
    e.preventDefault();
    const body = { id: u?.id, name: $('#un', d).value, email: $('#ue', d).value, role_id: Number($('#ur', d).value), title: $('#ut', d).value, password: $('#up', d).value, color: $('#uc', d).value, active: self ? true : $('#ua', d).checked };
    if (await act('users.save', body, u ? 'Saved' : 'User added')) { d.close(); await reloadTeam(); render(); }
  };
}
function randomColor() { return ['#00d8c6', '#ff6969', '#d58fff', '#77adff', '#ffc46b', '#7ee081', '#ff9ad5'][Math.floor(Math.random() * 7)]; }

/* ---------- 11. roles & permissions ---------- */
async function renderRoles() {
  const r = await get('roles.list');
  const perms = Object.entries(r.catalogue);
  $('#view').innerHTML = `
  <div class="row between" style="margin-bottom:18px"><h2>${r.roles.length} roles</h2><button class="primary" id="addrole">+ New role</button></div>
  <div class="platforms">${r.roles.map(x => `<div class="card"><div class="row between"><h3>${esc(x.name)}</h3><span class="badge">Level ${x.level}</span></div>
    <p class="muted" style="line-height:1.6;min-height:44px">${esc(x.description)}</p>
    <div class="row between"><span class="pill">${x.permissions.length} permissions · ${x.users} user${x.users === 1 ? '' : 's'}</span>
      <div>${x.slug !== 'superadmin' && x.assignable ? `<button class="iconbtn" data-editrole="${x.id}">Edit</button>` : '<span class="muted small">Locked</span>'}${!x.is_system && x.assignable ? `<button class="iconbtn danger" data-delrole="${x.id}">Delete</button>` : ''}</div></div></div>`).join('')}</div>
  <div class="section card"><h2>Permission matrix</h2><div class="tablewrap"><table class="grid matrix" style="margin-top:12px"><thead><tr><th>Permission</th>${r.roles.map(x => `<th>${esc(x.name)}</th>`).join('')}</tr></thead><tbody>
    ${perms.map(([g, list]) => `<tr><td colspan="${r.roles.length + 1}" style="color:var(--teal);font-size:10px;letter-spacing:1px;text-transform:uppercase;font-weight:800;background:#0b151b">${esc(g)}</td></tr>` + Object.entries(list).map(([k, label]) => `<tr><td>${esc(label)}<div class="muted small"><code>${esc(k)}</code></div></td>${r.roles.map(x => `<td class="${x.permissions.includes(k) ? 'yes' : 'no'}">${x.permissions.includes(k) ? '✓' : '·'}</td>`).join('')}</tr>`).join('')).join('')}
  </tbody></table></div><p class="muted small" style="margin-top:12px">Level decides who manages whom: people can only manage users and roles with a lower level than their own. Super Admin always has every permission.</p></div>`;
  $('#addrole').onclick = () => openRole(null, r);
  $$('[data-editrole]').forEach(b => b.onclick = () => openRole(r.roles.find(x => x.id === Number(b.dataset.editrole)), r));
  $$('[data-delrole]').forEach(b => b.onclick = async () => { if (await confirmBox('Delete this role?', 'Only roles with no users can be deleted.', 'Delete role') && await act('roles.delete', { id: Number(b.dataset.delrole) }, 'Role deleted')) render(); });
}
function openRole(role, r) {
  const d = openDialog(`<form id="rf"><h2>${role ? 'Edit ' + esc(role.name) : 'New role'}</h2>
    <div class="formgrid"><div><label>Role name</label><input id="rn" required value="${esc(role?.name)}" placeholder="e.g. Video Editor"></div>
      <div><label>Level (1–${S.me.role.slug === 'superadmin' ? 99 : S.me.role.level - 1})</label><input id="rl" type="number" min="1" max="${S.me.role.slug === 'superadmin' ? 99 : S.me.role.level - 1}" value="${role?.level ?? 30}"></div></div>
    <label>Description</label><input id="rd" value="${esc(role?.description)}" placeholder="What this role is for">
    <div class="row between" style="margin-top:16px"><b>Permissions</b><div><button type="button" class="iconbtn" id="rall">Select all</button><button type="button" class="iconbtn" id="rnone">Clear</button></div></div>
    ${Object.entries(r.catalogue).map(([g, list]) => `<div class="permgroup"><h4>${esc(g)}</h4>${Object.entries(list).map(([k, label]) => `<label class="check"><input type="checkbox" data-perm="${k}" ${role?.permissions.includes(k) ? 'checked' : ''} ${S.me.permissions.includes(k) ? '' : 'disabled'}><span>${esc(label)}</span></label>`).join('')}</div>`).join('')}
    <div class="actions"><button type="button" data-close>Cancel</button><button class="primary">Save role</button></div></form>`, { cls: 'wide' });
  $('#rall', d).onclick = () => $$('[data-perm]:not(:disabled)', d).forEach(i => i.checked = true);
  $('#rnone', d).onclick = () => $$('[data-perm]:not(:disabled)', d).forEach(i => i.checked = false);
  $('#rf', d).onsubmit = async e => {
    e.preventDefault();
    const body = { id: role?.id, name: $('#rn', d).value, level: Number($('#rl', d).value), description: $('#rd', d).value, permissions: $$('[data-perm]:checked', d).map(i => i.dataset.perm) };
    if (await act('roles.save', body, 'Role saved')) { d.close(); render(); }
  };
}

/* ---------- 12. platforms & templates ---------- */
const trackingTemplateLabels = {
  youtube: {'Long form':'YouTube Long Form', Short:'YouTube Shorts'},
  instagram: {Reel:'Instagram Reels / Posts'}, x: {Post:'X Posts'}, tiktok: {Video:'TikTok Videos'},
};

function trackingTemplateForm(template) {
  return `<form id="tracking-target-template" class="section card">
    <h2>Social Tracking targets</h2>
    <p class="muted small">Set the default targets for weekdays. Date-specific targets take precedence, and days off have no target.</p>
    <div class="formgrid">${Object.entries(template).flatMap(([kind, formats]) => Object.entries(formats).map(([format,count]) =>
      `<label>${esc(trackingTemplateLabels[kind][format])}<input type="number" min="0" max="50" step="1" required value="${count}"
        data-target-platform="${esc(kind)}" data-target-format="${esc(format)}"></label>`)).join('')}</div>
    <div class="actions"><button class="primary">Save tracking targets</button></div></form>`;
}

async function renderPlatforms() {
  const tpl = await get('templates.get');
  S.templates = tpl;
  $('#view').innerHTML = `
  <div class="row between" style="margin-bottom:18px"><h2>Platforms</h2><button class="primary" id="addplat">+ Add platform</button></div>
  <div class="card"><div class="tablewrap"><table class="grid"><thead><tr><th>Order</th><th>Platform</th><th>Group on calendar</th><th>Content types</th><th>Channel</th><th>Status</th><th></th></tr></thead><tbody>
    ${S.platforms.map((p, i) => `<tr style="${p.active ? '' : 'opacity:.55'}"><td class="sortbtns"><button data-up="${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button> <button data-down="${i}" ${i < S.platforms.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button></td>
      <td><span class="tag" style="--p:${esc(p.color)}"><i class="dot"></i><b style="color:var(--text)">${esc(p.name)}</b></span><div class="muted small">${esc(p.metric_label)}</div></td>
      <td class="muted">${esc(p.group_name)}</td><td class="muted small">${p.types.map(esc).join(' · ')}</td>
      <td>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">Open ↗</a>` : '<span class="muted small">Not set</span>'}</td>
      <td>${p.active ? '<span class="badge teal">Active</span>' : '<span class="badge">Hidden</span>'}</td>
      <td><button class="iconbtn" data-editplat="${p.id}">Edit</button></td></tr>`).join('')}
  </tbody></table></div></div>
  ${trackingTemplateForm(tpl.tracking_targets)}
  <div class="section two">
    <div class="card"><h2>Daily slot templates</h2><p class="muted small">What “Generate daily slots” offers, and which days each one repeats on (e.g. long form Mon–Fri, Shorts every day). Ticked = selected by default.</p><div id="slots"></div><div class="row" style="margin-top:12px"><button id="addslot">+ Add slot</button></div></div>
    <div class="card"><h2>Monthly checklist template</h2><p class="muted small">What “Add monthly checklist” adds to each month’s list. Give an item a usual day (e.g. live event on the 1st, product update on the 28th) and it lands on the calendar automatically.</p><div id="mtpl"></div><div class="row" style="margin-top:12px"><button id="addmtpl">+ Add item</button></div></div>
  </div>
  <div class="section card"><h2>Day view column order</h2><p class="muted small">Order of the platform groups when you open a day (comma-separated group names).</p>
    <input id="gorder" style="margin-top:10px" value="${esc((S.groupOrder.length ? S.groupOrder : [...new Set(S.platforms.map(p => p.group_name))]).join(', '))}"></div>
  <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="primary" id="savetpl">Save templates</button></div>
  <div class="section card"><h2>Workspace</h2><form id="wsf" class="row" style="margin-top:12px;flex-wrap:nowrap"><input id="wsn" value="${esc(S.workspace.name)}" maxlength="60" style="max-width:320px"><button>Rename workspace</button></form><p class="muted small">Shown in the sidebar brand and page titles (e.g. “TA Toolkit” → TA / TOOLKIT).</p></div>`;
  const targetForm = $('#tracking-target-template');
  targetForm.onsubmit = async event => {
    event.preventDefault();
    const targets = {};
    $$('[data-target-platform]', targetForm).forEach(input => {
      const {targetPlatform, targetFormat} = input.dataset;
      (targets[targetPlatform] ||= {})[targetFormat] = input.valueAsNumber;
    });
    const button = $('button', targetForm);
    button.disabled = true;
    try { await act('posts.target_template', {targets}, 'Tracking targets saved'); }
    finally { button.disabled = false; }
  };
  const slotRow = s => `<div class="tplrow" data-row><div class="typeline" style="margin:0"><select data-sp>${platformOptions(s.platform_id, true)}</select><select data-st>${typeOptions(s.platform_id, s.type)}</select><label class="check" style="margin:0" title="Selected by default"><input type="checkbox" data-sa ${s.active ? 'checked' : ''}></label><button type="button" class="iconbtn danger" data-rm>✕</button></div>
    <div class="daypills">${DOW.map((n, i) => `<label><input type="checkbox" data-dow="${i}" ${(s.days || [0, 1, 2, 3, 4, 5, 6]).includes(i) ? 'checked' : ''}><span>${n[0]}</span></label>`).join('')}<span class="muted small" data-dl>${daysLabel(s.days || [0, 1, 2, 3, 4, 5, 6])}</span></div></div>`;
  const mRow = s => `<div class="tplrow" data-row><div class="typeline" style="margin:0"><select data-sp>${platformOptions(s.platform_id, true)}</select><select data-st>${typeOptions(s.platform_id, s.type)}</select><input data-sti value="${esc(s.title)}" placeholder="Title"><button type="button" class="iconbtn danger" data-rm>✕</button></div>
    <div class="daypills"><span class="muted small">Usual day of the month</span><input data-dom type="number" min="1" max="31" value="${s.day_of_month ?? ''}" placeholder="—" style="width:70px;padding:6px 8px"><span class="muted small">${s.day_of_month ? 'auto-scheduled when added' : 'pick a date each month'}</span></div></div>`;
  const paint = () => {
    $('#slots').innerHTML = `<div class="typesedit">${tpl.slots.map(slotRow).join('')}</div>`;
    $('#mtpl').innerHTML = `<div class="typesedit">${tpl.monthly.map(mRow).join('')}</div>`;
    $$('[data-row]').forEach(row => {
      $('[data-sp]', row).onchange = () => $('[data-st]', row).innerHTML = typeOptions(Number($('[data-sp]', row).value));
      $('[data-rm]', row).onclick = () => row.remove();
      $$('[data-dow]', row).forEach(c => c.onchange = () => $('[data-dl]', row).textContent = daysLabel($$('[data-dow]:checked', row).map(x => Number(x.dataset.dow))));
    });
  };
  paint();
  const collect = () => {
    tpl.slots = $$('#slots [data-row]').map(r => ({ platform_id: Number($('[data-sp]', r).value), type: $('[data-st]', r).value, active: $('[data-sa]', r).checked, days: $$('[data-dow]:checked', r).map(x => Number(x.dataset.dow)) }));
    tpl.monthly = $$('#mtpl [data-row]').map(r => ({ platform_id: Number($('[data-sp]', r).value), type: $('[data-st]', r).value, title: $('[data-sti]', r).value, day_of_month: $('[data-dom]', r).value ? Number($('[data-dom]', r).value) : null }));
    tpl.group_order = $('#gorder').value.split(',').map(x => x.trim()).filter(Boolean);
  };
  const first = activePlatforms()[0];
  $('#addslot').onclick = () => { collect(); tpl.slots.push({ platform_id: first.id, type: first.types[0], active: true, days: [0, 1, 2, 3, 4, 5, 6] }); paint(); };
  $('#addmtpl').onclick = () => { collect(); tpl.monthly.push({ platform_id: first.id, type: first.types[0], title: '' }); paint(); };
  $('#savetpl').onclick = async () => { collect(); if (tpl.slots.some(x => !x.days.length)) return toast('Each daily slot needs at least one day', { error: true }); if (await act('templates.save', tpl, 'Templates saved')) { S.groupOrder = tpl.group_order; render(); } };
  $('#addplat').onclick = () => openPlatform(null);
  $$('[data-editplat]').forEach(b => b.onclick = () => openPlatform(plat(b.dataset.editplat)));
  const reorder = async (i, j) => { const ids = S.platforms.map(p => p.id); [ids[i], ids[j]] = [ids[j], ids[i]]; const r = await act('platforms.reorder', { ids }); if (r) { S.platforms = r.platforms; render(); } };
  $$('[data-up]').forEach(b => b.onclick = () => reorder(Number(b.dataset.up), Number(b.dataset.up) - 1));
  $$('[data-down]').forEach(b => b.onclick = () => reorder(Number(b.dataset.down), Number(b.dataset.down) + 1));
  $('#wsf').onsubmit = async e => { e.preventDefault(); if (await act('settings.save', { workspace_name: $('#wsn').value }, 'Workspace renamed — reloading')) setTimeout(() => location.reload(), 600); };
}
function openPlatform(p) {
  const original = p ? [...p.types] : [];
  const d = openDialog(`<form id="plf"><h2>${p ? 'Edit ' + esc(p.name) : 'Add a platform'}</h2>
    <div class="formgrid"><div><label>Name</label><input id="pn" required value="${esc(p?.name)}" placeholder="LinkedIn"></div>
      <div><label>Colour</label><input id="pc" type="color" class="swatch" value="${esc(p?.color || '#00d8c6')}"></div>
      <div><label>Calendar group</label><input id="pg" value="${esc(p?.group_name)}" placeholder="Same as name (e.g. IG / Facebook)"></div>
      <div><label>Short label</label><input id="ps" value="${esc(p?.short_name)}" maxlength="10" placeholder="LI"></div>
      <div><label>Audience label</label><input id="pm" value="${esc(p?.metric_label || 'followers')}" placeholder="followers / subscribers"></div>
      <div><label>Channel link</label><input id="pu" type="url" value="${esc(p?.url)}" placeholder="https://"></div></div>
    <label>Description</label><input id="pd" value="${esc(p?.description)}" placeholder="What we post here">
    <label>Content types (one per line — renaming a line updates existing posts)</label>
    <div class="typesedit" id="types">${(p?.types || ['']).map((t, i) => `<div class="typeline"><input data-type data-orig="${esc(original[i] ?? '')}" value="${esc(t)}"><button type="button" class="iconbtn danger" data-rmtype>✕</button></div>`).join('')}</div>
    <button type="button" id="addtype" class="iconbtn" style="margin-top:8px">+ Add content type</button>
    <label class="check"><input type="checkbox" id="pa" ${!p || p.active ? 'checked' : ''}> Active (shown on calendar, overview and forms)</label>
    <div class="actions">${p ? '<button type="button" id="pdel" class="danger">Delete</button><span style="flex:1"></span>' : ''}<button type="button" data-close>Cancel</button><button class="primary">Save platform</button></div></form>`, { cls: 'wide' });
  const bindRm = () => $$('[data-rmtype]', d).forEach(b => b.onclick = () => b.parentElement.remove());
  bindRm();
  $('#addtype', d).onclick = () => { $('#types', d).insertAdjacentHTML('beforeend', '<div class="typeline"><input data-type data-orig="" value=""><button type="button" class="iconbtn danger" data-rmtype>✕</button></div>'); bindRm(); };
  $('#pdel', d) && ($('#pdel', d).onclick = async () => {
    if (!await confirmBox('Delete ' + p.name + '?', 'Only platforms with no posts can be deleted. To keep history, untick “Active” instead.', 'Delete')) return;
    const r = await act('platforms.delete', { id: p.id }, 'Platform deleted'); if (r) { S.platforms = r.platforms; d.close(); render(); }
  });
  $('#plf', d).onsubmit = async e => {
    e.preventDefault();
    const inputs = $$('[data-type]', d), renames = {};
    inputs.forEach(i => { if (i.dataset.orig && i.value.trim() && i.dataset.orig !== i.value.trim()) renames[i.dataset.orig] = i.value.trim(); });
    const body = { id: p?.id, name: $('#pn', d).value, color: $('#pc', d).value, group_name: $('#pg', d).value, short_name: $('#ps', d).value, metric_label: $('#pm', d).value,
      url: $('#pu', d).value.trim(), description: $('#pd', d).value, types: inputs.map(i => i.value), active: $('#pa', d).checked, renames };
    const r = await act('platforms.save', body, 'Platform saved'); if (r) { S.platforms = r.platforms; d.close(); render(); }
  };
}

/* ---------- 13. activity ---------- */
async function renderActivity(append = false) {
  if (!append) S.actPage = 0;
  const f = S.actFilter || (S.actFilter = { user_id: '', kind: '', q: '' });
  const r = await get('activity.list', { page: S.actPage, ...f });
  const kinds = { '': 'All activity', customers: 'Customers', post: 'Posts', day: 'Days', month: 'Generated months', monthly: 'Monthly list', comment: 'Comments', metrics: 'Audience', user: 'Users', role: 'Roles', platform: 'Platforms', auth: 'Sign-ins', backup: 'Backups' };
  if (!append) {
    $('#view').innerHTML = `<div class="filters" style="margin-bottom:16px"><select id="af-u"><option value="">Everyone</option>${S.team.map(u => `<option value="${u.id}" ${String(f.user_id) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="af-k">${Object.entries(kinds).map(([k, v]) => `<option value="${k}" ${f.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <input id="af-q" type="search" placeholder="Search the log…" value="${esc(f.q)}" style="max-width:260px"></div>
      <div class="card"><div class="list" id="actlist"></div><div id="actmore"></div></div>`;
    $('#af-u').onchange = e => { f.user_id = e.target.value; renderActivity(); };
    $('#af-k').onchange = e => { f.kind = e.target.value; renderActivity(); };
    let t; $('#af-q').oninput = e => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; renderActivity().then(() => { const q = $('#af-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 350); };
  }
  $('#actlist').insertAdjacentHTML('beforeend', r.rows.length ? r.rows.map(a => activityLine(a).replace('<span class="muted small"', `<span class="muted small">${esc(a.created_at.slice(0, 16))}</span><span class="muted small" style="min-width:60px;text-align:right"`)).join('') : (append ? '' : '<div class="empty">No activity matches.</div>'));
  $('#actmore').innerHTML = r.more ? '<div class="row" style="justify-content:center;margin-top:14px"><button id="loadmore">Load more</button></div>' : '';
  $('#loadmore') && ($('#loadmore').onclick = () => { S.actPage++; renderActivity(true); });
}

/* ---------- 14. backup & import ---------- */
async function renderData() {
  $('#view').innerHTML = `<div class="two">
    ${can('backup.export') ? `<div class="card"><div class="eyebrow">Export</div><h2 style="margin-top:10px">Download a full backup</h2><p class="muted" style="line-height:1.8">Every post, monthly list, audience snapshot, comment and template as one JSON file. Keep one before big changes.</p>
      <div class="row"><button class="primary" id="exp">Export backup ↓</button><button id="csv">This month as CSV ↓</button></div></div>` : ''}
    ${can('backup.import') ? `<div class="card"><div class="eyebrow">Import</div><h2 style="margin-top:10px">Restore or bring in data</h2><p class="muted" style="line-height:1.8">Accepts backups from this app <b>and</b> the original browser-only dashboard (“toolkit-social-backup-….json”). Owners are matched to team members by name.</p>
      <label>Import mode</label><select id="imode"><option value="merge">Merge — add new posts, skip duplicates</option><option value="replace">Replace — wipe posts, monthly lists & audience history first</option></select>
      <div class="row" style="margin-top:14px"><button class="primary" id="imp">Choose backup file ↑</button><input type="file" id="ifile" accept="application/json,.json" hidden></div></div>` : ''}
  </div>
  <div class="notice">Users, passwords, roles and permissions are never included in backups. For a full server-level backup, use Hostinger’s daily backups or export the database from phpMyAdmin.</div>`;
  $('#exp') && ($('#exp').onclick = async () => {
    try { const r = await get('backup.export'); download(new Blob([JSON.stringify(r.backup, null, 2)], { type: 'application/json' }), 'toolkit-social-backup-' + today + '.json'); toast('Backup downloaded'); }
    catch (e) { toast(e.message, { error: true }); }
  });
  $('#csv') && ($('#csv').onclick = exportCSV);
  $('#imp') && ($('#imp').onclick = () => $('#ifile').click());
  $('#ifile') && ($('#ifile').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    let data; try { data = JSON.parse(await file.text()); } catch { return toast('That file isn’t valid JSON.', { error: true }); }
    const mode = $('#imode').value;
    const n = (data.tasks || data.posts || []).length;
    if (!await confirmBox(mode === 'replace' ? 'Replace workspace data?' : 'Import this backup?', mode === 'replace' ? `This deletes <b>all current posts, monthly lists and audience history</b> and replaces them with the ${n} posts in this file. Export a backup first if needed.` : `Add up to ${n} posts from this file. Posts already on the calendar (same date, platform, type and title) are skipped.`, mode === 'replace' ? 'Replace everything' : 'Import')) return;
    const r = await act('backup.import', { data, mode });
    if (r) { toast(`Imported ${r.posts} posts, ${r.monthly} monthly items, ${r.snapshots} audience snapshots${r.skipped ? ` · ${r.skipped} skipped` : ''}`); await reloadTeam(); }
  });
}

/* ---------- 15. profile ---------- */
async function renderApifySettings() {
  const status = await get('socials.token');
  if (S.page !== 'apify') return;
  $('#view').innerHTML = `<section class="card apify-settings">
    <div class="row between"><h2>Apify API token</h2><span class="pill">${status.configured ? 'Connected' : 'Not connected'}</span></div>
    ${status.configured ? `<label for="settings-apify-token">Current token</label>
      <div class="row apify-token-row"><input id="settings-apify-token" type="password" placeholder="••••••••••••" readonly autocomplete="off">
        <button type="button" id="settings-apify-reveal" aria-controls="settings-apify-token" aria-expanded="false">Reveal</button></div>`
      : '<p class="muted">Connect Apify in Socials to enable social sync.</p><button type="button" id="settings-apify-connect">Open Socials</button>'}
  </section>`;
  if (!status.configured) {
    $('#settings-apify-connect').onclick = () => go('socials');
    return;
  }
  const input = $('#settings-apify-token'), reveal = $('#settings-apify-reveal');
  reveal.onclick = async () => {
    if (input.type === 'text') {
      input.value = '';
      input.type = 'password';
      reveal.textContent = 'Reveal';
      reveal.setAttribute('aria-expanded', 'false');
      return;
    }
    reveal.disabled = true;
    const result = await act('socials.token', {});
    if (!reveal.isConnected) return;
    reveal.disabled = false;
    if (!result) return;
    input.type = 'text';
    input.value = result.token;
    reveal.textContent = 'Hide';
    reveal.setAttribute('aria-expanded', 'true');
  };
}

async function renderProfile() {
  const m = S.me;
  $('#view').innerHTML = `<div class="two"><div class="card"><form id="pf"><h2>Your details</h2>
    <div class="formgrid"><div><label>Name</label><input id="pn" required value="${esc(m.name)}"></div><div><label>Job title</label><input id="pt" value="${esc(m.title)}"></div>
      <div><label>Email</label><input id="pe" type="email" required value="${esc(m.email)}"></div><div><label>Colour</label><input id="pc" type="color" class="swatch" value="${esc(m.color)}"></div></div>
    <h3 style="margin-top:24px">Change password</h3>
    <div class="formgrid"><div><label>New password</label><input id="pnew" type="password" minlength="8" autocomplete="new-password" placeholder="Leave blank to keep"></div><div><label>Confirm new password</label><input id="pnew2" type="password" autocomplete="new-password"></div></div>
    <label>Current password (needed to change email or password)</label><input id="pcur" type="password" autocomplete="current-password">
    <div class="actions"><button class="primary">Save profile</button></div></form></div>
    <div class="card"><h2>Your access</h2><p class="muted">Role: <span class="badge ${m.role.slug === 'superadmin' ? 'amber' : 'teal'}">${esc(m.role.name)}</span></p>
      <div class="list">${Object.entries(PERMISSIONS_LABELS()).map(([k, l]) => `<div class="li"><span class="${m.permissions.includes(k) ? 'accent' : 'muted'}">${m.permissions.includes(k) ? '✓' : '·'}</span><span class="grow ${m.permissions.includes(k) ? '' : 'muted'}">${esc(l)}</span></div>`).join('')}</div>
      <p class="muted small" style="margin-top:12px">Keyboard: <span class="kbd">/</span> search · <span class="kbd">N</span> new post · <span class="kbd">Esc</span> close</p></div></div>`;
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    if ($('#pnew').value && $('#pnew').value !== $('#pnew2').value) return toast('New passwords don’t match', { error: true });
    const body = { name: $('#pn').value, title: $('#pt').value, email: $('#pe').value, color: $('#pc').value, new_password: $('#pnew').value, current_password: $('#pcur').value };
    if (await act('profile.save', body, 'Profile saved')) { const b = await get('boot'); S.me = b.me; S.team = b.team; render(); }
  };
}
function PERMISSIONS_LABELS() {
  return { 'dashboard.view': 'View the overview', 'creators.view': 'View creator marketing', 'creators.manage': 'Manage creator marketing', 'content.view': 'View the calendar', 'content.create': 'Add posts', 'content.edit_own': 'Edit own / assigned posts', 'content.edit': 'Edit any post', 'content.complete': 'Check posts off', 'content.delete': 'Delete posts & clear days', 'content.generate': 'Generate monthly slots', 'monthly.manage': 'Manage monthly list', 'comments.add': 'Comment', 'metrics.view': 'View audience', 'metrics.update': 'Update audience', 'reports.view': 'View reports', 'users.manage': 'Manage users', 'roles.manage': 'Manage roles', 'platforms.manage': 'Manage platforms', 'activity.view': 'View activity log', 'backup.export': 'Export backups', 'backup.import': 'Import backups' };
}

/* ---------- 16. search + boot ---------- */
function bindSearch() {
  const box = $('#globalsearch');
  if (!can('content.view')) { box.classList.add('hidden'); return; }
  let t, panel;
  const close = () => { panel && panel.remove(); panel = null; };
  box.oninput = () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const q = box.value.trim();
      if (q.length < 2) return close();
      const r = await get('posts.search', { q }).catch(() => ({ posts: [] }));
      if (!panel) { panel = document.createElement('div'); panel.className = 'searchresults'; box.parentElement.appendChild(panel); }
      panel.innerHTML = r.posts.length ? r.posts.map(p => `<div class="sr-item" data-sr="${p.id}"><b>${esc(p.title || p.type)}</b><div class="taskmeta">${pretty(p.date, { month: 'short', day: 'numeric', year: 'numeric' })} · ${esc(plat(p.platform_id).name)} · ${esc(p.type)} ${statusChip(p.status)}</div></div>`).join('') : '<p class="muted">No posts match.</p>';
      $$('[data-sr]', panel).forEach(el => el.onclick = () => { close(); box.value = ''; openPost(Number(el.dataset.sr)); });
    }, 250);
  };
  box.onkeydown = e => { if (e.key === 'Escape') { close(); box.blur(); } };
  document.addEventListener('click', e => { if (panel && !panel.contains(e.target) && e.target !== box) close(); });
}

document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.querySelector('dialog[open]');
  if (typing) return;
  if (e.key === '/') { e.preventDefault(); $('#globalsearch').focus(); }
  if ((e.key === 'n' || e.key === 'N') && can('content.create')) { e.preventDefault(); openPost(null, S.page === 'tracking' ? tracker.date : S.expanded); }
});

// Keep everyone in sync: refresh the current view every 60s when the tab is visible and idle
setInterval(() => {
  const newToday = workspaceDate();
  if (newToday !== today) today = newToday;
  if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]') && !S.busy && !$('.searchresults')
    && ['company', 'overview', 'tracking', 'socials', 'audience'].includes(S.page) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const y = window.scrollY; render().then(() => window.scrollTo(0, y));
  }
}, 60000);

// Let open admin analytics screens start and collect due jobs without cron.
setInterval(async () => {
  const page = S.page;
  if (!['socials', 'overview', 'audience'].includes(page) || !can('socials.manage') || S.busy ||
      document.visibilityState !== 'visible' || $('dialog[open]') ||
      !$('[data-social-poll]')) return;
  try {
    const result = await post('socials.poll');
    if (!result.processed || S.page !== page || $('dialog[open]')) return;
    if (page !== 'overview') {
      await render();
    } else {
      const data = await get('socials.list');
      const cards = $('#dashboard-social-cards');
      if (S.page === page && cards && data.accounts.length) cards.innerHTML = socialCards(data.accounts);
    }
  } catch (e) {
    // The next poll or cron pass can retry.
  }
}, 15000);

(async function boot() {
  try {
    const b = await get('boot');
    if (b.server_now) CLOCK_SKEW = Date.now() - new Date(b.server_now.replace(' ', 'T')).getTime();
    workspaceTimezone = b.workspace.timezone;
    today = workspaceDate();
    S.groupOrder = b.group_order || [];
    Object.assign(S, { me: b.me, platforms: b.platforms, team: b.team, statuses: b.statuses, undo: b.undo, workspace: b.workspace });
  } catch (e) {
    $('#view').innerHTML = `<div class="notice warn">Couldn't start the app: ${esc(e.message)}</div>`;
    return;
  }
  $('#add').onclick = () => openPost(null, S.page === 'tracking' ? tracker.date : S.page === 'planner' ? S.expanded : null);
  $('#menutoggle').onclick = () => {
    const open = $('#sidebar').classList.toggle('open');
    $('#menutoggle').setAttribute('aria-expanded', String(open));
  };
  bindSearch();
  go(location.hash.replace('#/', '') || 'company', false);
})();
