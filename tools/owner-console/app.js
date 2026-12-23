// Siralim Atlas — LOCAL owner console UI (vanilla ES module, zero dependencies).
// SECURITY: every value that comes from the server/backend is rendered with
// textContent / DOM APIs. Never build HTML strings or assign markup here.

const $ = (id) => document.getElementById(id);

const STATUS_META = {
  pending: { label: 'Pending', tone: 'pending' },
  in_review: { label: 'In review', tone: 'in_review' },
  approved: { label: 'Approved', tone: 'approved' },
  needs_changes: { label: 'Needs changes', tone: 'needs_changes' },
  declined: { label: 'Declined', tone: 'declined' },
};

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'in_review', label: 'In review' },
  { key: 'held', label: 'Held' },
  { key: 'needs_changes', label: 'Needs changes' },
  { key: 'approved', label: 'Approved' },
  { key: 'declined', label: 'Declined' },
];

const ACTION_LABELS = {
  approve: 'Approve & publish',
  'needs-changes': 'Needs changes',
  reject: 'Decline',
  delete: 'Delete submission',
  merge: 'Merge duplicate',
  'rebuild-cache': 'Rebuild cache',
};

const ACTION_BUTTON_IDS = ['btn-approve', 'btn-changes', 'btn-reject', 'btn-merge', 'btn-delete', 'btn-rebuild'];
const ACTION_INPUT_IDS = ['approve-slug', 'approve-reviewer', 'approve-note', 'changes-note', 'reject-note', 'merge-target'];
const FORM_FIELD_IDS = ['approve-slug', 'approve-reviewer', 'approve-note', 'changes-note', 'reject-note', 'merge-target'];
const ERROR_IDS = ['approve-error', 'changes-error', 'reject-error', 'merge-error'];

const ERA_LABELS = {
  story: 'Story',
  'post-story': 'Post-story',
  gotg: 'Gate of the Gods',
  guilds: 'Guilds',
};

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REVIEWER_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u;
const MAX_ID_LENGTH = 120;
const MAX_SLUG_LENGTH = 80;
const MAX_REVIEWER_LENGTH = 60;
const MAX_NOTE_LENGTH = 1000;

const state = {
  health: { status: 'checking', data: null, error: null, seq: 0 },
  stats: { loading: false, data: null, error: null, seq: 0 },
  queue: { status: 'all', loading: false, data: null, counts: null, error: null, seq: 0 },
  detail: { id: null, loading: false, data: null, error: null, seq: 0 },
  busy: null,
  refreshing: false,
  activity: [],
};

let nextActivityUid = 1;
const tabButtons = new Map();
let confirmResolver = null;

// ---------------------------------------------------------------------------
// DOM helpers (textContent only)
// ---------------------------------------------------------------------------

function isObj(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function appendChildren(node, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === '') continue;
    if (Array.isArray(child)) appendChildren(node, child);
    else if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  }
}

function h(tag, props = null, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = String(value);
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'title') node.title = String(value);
      else if (key === 'value') node.value = String(value);
      else if (key === 'disabled') node.disabled = Boolean(value);
      else if (key === 'hidden') node.hidden = Boolean(value);
      else if (key === 'type') node.type = String(value);
      else if (key === 'on') {
        for (const [eventName, handler] of Object.entries(value)) {
          if (typeof handler === 'function') node.addEventListener(eventName, handler);
        }
      } else if (key === 'attrs') {
        for (const [name, attrValue] of Object.entries(value)) {
          if (attrValue === null || attrValue === undefined || attrValue === false) continue;
          node.setAttribute(name, attrValue === true ? '' : String(attrValue));
        }
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(node, children);
  return node;
}

function pill(text, tone = 'neutral', extraClass = '') {
  return h('span', { class: `pill pill-${tone}${extraClass ? ` ${extraClass}` : ''}`, text: String(text) });
}

function statusLabel(status) {
  return STATUS_META[status]?.label ?? (typeof status === 'string' && status ? status : 'Unknown');
}

function statusPill(status) {
  return pill(statusLabel(status), STATUS_META[status]?.tone ?? 'neutral', 'status-pill');
}

function actionLabel(action) {
  return ACTION_LABELS[action] ?? String(action);
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() ? value : '';
}

function firstString(...values) {
  for (const value of values) {
    const text = nonEmpty(value);
    if (text) return text;
  }
  return '';
}

function formatRelative(iso) {
  if (typeof iso !== 'string' || !iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const diff = Math.max(0, Date.now() - ms);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatAbsolute(iso) {
  if (typeof iso !== 'string' || !iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function formatNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en-US') : '—';
}

function intOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;
}

function signed(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value > 0 ? `+${value}` : String(value);
}

function initialsFor(name) {
  const text = nonEmpty(name);
  if (!text) return '?';
  const words = text.trim().split(/\s+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => Array.from(word)[0] || '').join('');
  return (letters || '?').toUpperCase();
}

function safePrettyJson(value) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function requestJson(url, options = {}) {
  const init = {
    method: options.method || 'GET',
    headers: { Accept: 'application/json', ...(options.headers || {}) },
    cache: 'no-store',
  };
  if (options.body !== undefined) init.body = options.body;
  let response;
  try {
    response = await fetch(url, init);
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      message: 'Could not reach the local owner console server. Is it still running on 127.0.0.1?',
    };
  }
  let data = null;
  let parseOk = false;
  try {
    data = await response.json();
    parseOk = true;
  } catch {
    parseOk = false;
  }
  const message = data && typeof data.message === 'string' && data.message
    ? data.message
    : `Request failed (HTTP ${response.status}).`;
  return {
    ok: response.ok && parseOk && isObj(data) && data.ok !== false,
    status: response.status,
    data: parseOk ? data : null,
    message,
  };
}

// ---------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------

function showBanner(kind, text) {
  const banner = $('banner');
  banner.hidden = false;
  banner.className = `banner banner-${kind}`;
  $('banner-text').textContent = text;
}

function hideBanner() {
  const banner = $('banner');
  banner.hidden = true;
  banner.className = 'banner';
  $('banner-text').textContent = '';
}

// ---------------------------------------------------------------------------
// Health chip
// ---------------------------------------------------------------------------

async function checkHealth() {
  const seq = ++state.health.seq;
  state.health.status = 'checking';
  renderHealth();
  const res = await requestJson('/api/health');
  if (seq !== state.health.seq) return;
  const data = res.data;
  if (res.ok && isObj(data) && data.ok === true && isObj(data.worker)) {
    state.health.data = data;
    state.health.error = null;
    state.health.status = data.tokenConfigured ? 'online' : 'token-missing';
  } else {
    state.health.data = isObj(data) ? data : null;
    state.health.error = res.message;
    state.health.status = 'offline';
  }
  renderHealth();
}

function renderHealth() {
  const chip = $('health-chip');
  const text = $('health-text');
  const health = state.health;
  chip.dataset.state = health.status;
  if (health.status === 'checking') {
    text.textContent = 'Checking API…';
    chip.title = 'Checking iru-api /health…';
  } else if (health.status === 'online') {
    const data = health.data || {};
    const worker = isObj(data.worker) ? data.worker : {};
    const version = nonEmpty(worker.version) ? `v${worker.version}` : 'ok';
    text.textContent = 'API online';
    chip.title = `Worker ${version} · ${data.apiUrl || ''} · token from ${data.tokenSource || 'unknown'} (server-side only)`;
  } else if (health.status === 'token-missing') {
    const data = health.data || {};
    text.textContent = 'API online · token missing';
    chip.title = `iru-api is reachable at ${data.apiUrl || ''}, but ADMIN_TOKEN is not configured on this PC. Admin routes return 503 until ADMIN_TOKEN or the local token file exists.`;
  } else {
    const data = isObj(health.data) ? health.data : {};
    text.textContent = 'API offline';
    chip.title = `${health.error || 'iru-api is unreachable.'}${data.apiUrl ? ` (${data.apiUrl})` : ''}`;
  }
}

// ---------------------------------------------------------------------------
// Stats strip
// ---------------------------------------------------------------------------

async function loadStats() {
  const seq = ++state.stats.seq;
  state.stats.loading = true;
  state.stats.error = null;
  renderStats();
  const res = await requestJson('/api/stats');
  if (seq !== state.stats.seq) return;
  state.stats.loading = false;
  if (res.ok && isObj(res.data)) {
    state.stats.data = res.data;
    state.stats.error = null;
  } else {
    state.stats.data = null;
    state.stats.error = res.message;
  }
  renderStats();
  renderTabs();
}

function renderStats() {
  const strip = $('stat-strip');
  clear(strip);
  const data = isObj(state.stats.data) ? state.stats.data : null;
  const counts = data && isObj(data.counts) ? data.counts : {};
  if (state.stats.error) {
    strip.appendChild(h('div', { class: 'stats-error', attrs: { role: 'status' }, text: `Stats unavailable: ${state.stats.error}` }));
  }
  const cells = [
    { label: 'Total submissions', value: data ? formatNumber(counts.all) : '—' },
    { label: 'Pending', value: data ? formatNumber(counts.pending) : '—' },
    { label: 'In review', value: data ? formatNumber(counts.in_review) : '—' },
    { label: 'Held', value: data ? formatNumber(counts.held) : '—' },
    { label: 'Votes cast', value: data ? formatNumber(data.votes) : '—' },
    { label: 'Reactions', value: data ? formatNumber(data.reactions) : '—' },
    { label: 'KV cache', value: data ? (data.kvAvailable ? 'Available' : 'Not bound') : '—' },
  ];
  for (const cell of cells) {
    strip.appendChild(h('div', { class: 'stat-cell' },
      h('span', { class: 'stat-label', text: cell.label }),
      h('span', { class: 'stat-value', text: cell.value }),
    ));
  }
}

// ---------------------------------------------------------------------------
// Queue tabs + list
// ---------------------------------------------------------------------------

function renderTabs() {
  const container = $('status-tabs');
  if (tabButtons.size === 0) {
    for (const tab of STATUS_TABS) {
      const countEl = h('span', { class: 'tab-count', text: '·' });
      const btn = h('button', { type: 'button', class: 'status-tab' },
        h('span', { class: 'tab-label', text: tab.label }),
        countEl,
      );
      btn.addEventListener('click', () => {
        if (state.queue.status !== tab.key || !state.queue.data) loadQueue(tab.key);
      });
      tabButtons.set(tab.key, { btn, countEl });
      container.appendChild(btn);
    }
  }
  const counts = state.queue.counts || (state.stats.data && isObj(state.stats.data.counts) ? state.stats.data.counts : null);
  for (const tab of STATUS_TABS) {
    const entry = tabButtons.get(tab.key);
    const active = state.queue.status === tab.key;
    entry.btn.classList.toggle('is-active', active);
    entry.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const count = counts && typeof counts[tab.key] === 'number' ? counts[tab.key] : null;
    entry.countEl.textContent = count === null ? '·' : String(count);
    entry.btn.title = tab.key === 'held'
      ? 'Held submissions (in_review with the held flag)'
      : `Filter queue: ${tab.key}`;
  }
}

async function loadQueue(status = state.queue.status) {
  const seq = ++state.queue.seq;
  state.queue.status = status;
  state.queue.loading = true;
  state.queue.error = null;
  state.queue.data = null;
  renderTabs();
  renderQueue();
  const res = await requestJson(`/api/queue?status=${encodeURIComponent(status)}&limit=100`);
  if (seq !== state.queue.seq) return;
  state.queue.loading = false;
  if (res.ok && isObj(res.data) && Array.isArray(res.data.submissions)) {
    state.queue.data = res.data;
    if (isObj(res.data.counts)) state.queue.counts = res.data.counts;
    state.queue.error = null;
  } else {
    state.queue.data = null;
    state.queue.error = res.message;
  }
  renderTabs();
  renderQueue();
  reconcileSelection();
}

function stateCard(kind, title, message, actions = []) {
  const glyph = kind === 'error' ? '!' : kind === 'loading' ? '…' : kind === 'empty' ? '∅' : 'i';
  const card = h('div', { class: `state-card state-${kind}`, attrs: { role: kind === 'error' ? 'alert' : 'status' } },
    h('span', { class: 'state-icon', attrs: { 'aria-hidden': 'true' }, text: glyph }),
    h('div', { class: 'state-copy' },
      h('div', { class: 'state-title', text: title }),
      message ? h('div', { class: 'state-message', text: message }) : null,
    ),
  );
  if (actions.length > 0) {
    const row = h('div', { class: 'state-actions' });
    for (const action of actions) {
      const btn = h('button', { type: 'button', class: `btn btn-${action.variant || 'secondary'} btn-sm`, text: action.label });
      btn.addEventListener('click', action.onClick);
      row.appendChild(btn);
    }
    card.appendChild(row);
  }
  return card;
}

function renderQueue() {
  const stateEl = $('queue-state');
  const listEl = $('queue-list');
  const metaEl = $('queue-meta');
  clear(stateEl);
  clear(listEl);
  metaEl.textContent = '';
  const queue = state.queue;

  if (queue.loading) {
    stateEl.appendChild(stateCard('loading', 'Loading queue…', 'Fetching submissions from the iru-api admin queue.'));
    return;
  }
  if (queue.error) {
    stateEl.appendChild(stateCard('error', 'Could not load the queue', queue.error, [
      { label: 'Retry', variant: 'primary', onClick: () => loadQueue(queue.status) },
    ]));
    return;
  }
  const submissions = queue.data && Array.isArray(queue.data.submissions)
    ? queue.data.submissions.filter(isObj)
    : [];
  if (submissions.length === 0) {
    stateEl.appendChild(stateCard('empty', 'No submissions in this view', 'Nothing matches this status filter. Try another tab or refresh the queue.', [
      { label: 'Refresh queue', variant: 'secondary', onClick: () => loadQueue(queue.status) },
    ]));
    return;
  }
  const generated = queue.data && queue.data.generatedAt ? ` · fetched ${formatRelative(queue.data.generatedAt)}` : '';
  metaEl.textContent = `${submissions.length} shown${generated}`;
  for (const sub of submissions) {
    listEl.appendChild(renderQueueItem(sub));
  }
}

function renderQueueItem(sub) {
  const id = typeof sub.id === 'string' ? sub.id : '';
  const selected = Boolean(state.detail.id && id && state.detail.id === id);
  const meta = isObj(sub.meta) ? sub.meta : {};
  const title = firstString(sub.title, meta.title) || '(untitled)';
  const credit = firstString(sub.credit, sub.author, meta.credit, meta.credit === undefined ? meta.author : '') || 'unknown credit';
  const eraRaw = firstString(sub.era, meta.era);
  const era = eraRaw ? (ERA_LABELS[eraRaw] ?? eraRaw) : '';
  const rdValue = meta.rd ?? meta.realmDepth ?? sub.rd ?? sub.realmDepth;
  const rd = (typeof rdValue === 'number' && Number.isFinite(rdValue)) || nonEmpty(rdValue) ? String(rdValue) : '';
  const votes = isObj(sub.votes) ? sub.votes : null;
  const reasons = Array.isArray(sub.filterReasonCodes)
    ? sub.filterReasonCodes.filter((code) => typeof code === 'string' && code)
    : [];
  const updatedIso = firstString(sub.updatedAt, sub.createdAt, meta.updatedAt, meta.createdAt);
  const held = sub.held === true;

  const top = h('span', { class: 'q-top' },
    h('span', { class: 'q-title', text: title }),
    h('span', { class: 'q-pills' },
      statusPill(typeof sub.status === 'string' ? sub.status : ''),
      held ? pill('HELD', 'held') : null,
    ),
  );

  const metaBits = [h('span', { class: 'q-credit', text: `by ${credit}` })];
  if (era) metaBits.push(h('span', { text: era }));
  if (rd) metaBits.push(h('span', { text: `RD ${rd}` }));
  if (typeof sub.slug === 'string' && sub.slug) metaBits.push(h('span', { class: 'mono', text: sub.slug }));
  if (typeof sub.revisionNumber === 'number' && Number.isFinite(sub.revisionNumber)) {
    metaBits.push(h('span', { text: `rev ${sub.revisionNumber}` }));
  }
  const metaRow = h('span', { class: 'q-meta' }, metaBits);

  let votesText = 'no vote data';
  if (votes) {
    const up = intOrZero(votes.up);
    const down = intOrZero(votes.down);
    const net = typeof votes.net === 'number' && Number.isFinite(votes.net) ? votes.net : up - down;
    const total = typeof votes.total === 'number' && Number.isFinite(votes.total) ? votes.total : up + down;
    votesText = `▲ ${up}  ▼ ${down}  · net ${signed(net)}  · total ${intOrZero(total)}`;
  }
  const foot = h('span', { class: 'q-foot' },
    h('span', { class: 'q-votes mono', text: votesText }),
    h('span', { class: 'q-updated', text: `updated ${formatRelative(updatedIso)}`, title: formatAbsolute(updatedIso) }),
  );

  let reasonsRow = null;
  if (reasons.length > 0) {
    reasonsRow = h('span', { class: 'q-reasons' },
      h('span', { class: 'q-reasons-label mono', text: 'ADMIN · filter:' }),
      reasons.slice(0, 4).map((code) => h('span', { class: 'chip chip-reason', text: code })),
      reasons.length > 4 ? h('span', { class: 'chip chip-more', text: `+${reasons.length - 4}` }) : null,
    );
  }

  const button = h('button', {
    type: 'button',
    class: `queue-item${selected ? ' is-selected' : ''}`,
    attrs: { 'aria-current': selected ? 'true' : null, 'data-id': id },
  }, top, metaRow, foot, reasonsRow);
  button.addEventListener('click', () => onQueueItemClick(id));
  return h('li', { class: 'queue-entry' }, button);
}

function onQueueItemClick(id) {
  if (!id) return;
  if (state.detail.id === id && state.detail.data) {
    loadDetail(id, { resetForms: false });
  } else {
    selectSubmission(id);
  }
}

function renderQueueSelection() {
  for (const btn of document.querySelectorAll('.queue-item')) {
    const id = btn.getAttribute('data-id');
    const selected = Boolean(state.detail.id && id && id === state.detail.id);
    btn.classList.toggle('is-selected', selected);
    if (selected) btn.setAttribute('aria-current', 'true');
    else btn.removeAttribute('aria-current');
  }
}

function selectSubmission(id) {
  if (!id) {
    state.detail = { id: null, loading: false, data: null, error: null, seq: state.detail.seq + 1 };
    renderDetail();
    updateActionPanel();
    renderQueueSelection();
    return;
  }
  loadDetail(id, { resetForms: true });
}

function reconcileSelection() {
  const data = state.queue.data;
  if (!data || !Array.isArray(data.submissions)) return;
  const submissions = data.submissions.filter(isObj);
  const ids = new Set(submissions.map((sub) => sub.id).filter((id) => typeof id === 'string' && id));
  if (state.detail.id && ids.has(state.detail.id)) {
    renderQueueSelection();
    return;
  }
  const first = submissions.find((sub) => typeof sub.id === 'string' && sub.id);
  if (first) selectSubmission(first.id);
  else selectSubmission(null);
}

// ---------------------------------------------------------------------------
// Detail pane
// ---------------------------------------------------------------------------

async function loadDetail(id, { resetForms = true } = {}) {
  const seq = ++state.detail.seq;
  state.detail = { id, loading: true, data: null, error: null, seq };
  if (resetForms) resetActionForms();
  renderDetail();
  updateActionPanel();
  renderQueueSelection();
  const res = await requestJson(`/api/submission/${encodeURIComponent(id)}`);
  if (seq !== state.detail.seq) return;
  state.detail.loading = false;
  if (res.ok && isObj(res.data) && isObj(res.data.submission)) {
    state.detail.data = res.data;
    state.detail.error = null;
  } else {
    state.detail.data = null;
    state.detail.error = {
      status: res.status,
      message: res.status === 404
        ? 'Submission not found. It may have been deleted or merged — refresh the queue.'
        : res.message,
    };
  }
  renderDetail();
  updateActionPanel();
  renderQueueSelection();
}

function renderDetail() {
  const stateEl = $('detail-state');
  const contentEl = $('detail-content');
  clear(stateEl);
  clear(contentEl);
  const detail = state.detail;

  if (detail.loading) {
    contentEl.hidden = true;
    stateEl.appendChild(stateCard('loading', 'Loading submission…', 'Fetching admin detail, full build and party lookups.'));
    return;
  }
  if (detail.error) {
    contentEl.hidden = true;
    stateEl.appendChild(stateCard('error', 'Could not load submission', detail.error.message, [
      { label: 'Retry', variant: 'primary', onClick: () => loadDetail(detail.id, { resetForms: false }) },
      { label: 'Refresh queue', variant: 'secondary', onClick: () => refreshAll() },
    ]));
    return;
  }
  if (!isObj(detail.data) || !isObj(detail.data.submission)) {
    contentEl.hidden = true;
    stateEl.appendChild(stateCard('empty', 'No submission selected', 'Choose a submission from the queue to review its public fields, admin-only signals and owner actions.'));
    return;
  }
  contentEl.hidden = false;
  renderDetailContent(contentEl, detail.data);
}

function kv(label, valueNode, className = '') {
  return h('div', { class: `kv${className ? ` ${className}` : ''}` },
    h('span', { class: 'kv-label', text: label }),
    h('span', { class: 'kv-value' }, valueNode),
  );
}

function chipList(items, emptyText = 'None') {
  if (!Array.isArray(items) || items.length === 0) return h('span', { class: 'dim', text: emptyText });
  return h('span', { class: 'chips' }, items.map((item) => h('span', { class: 'chip', text: String(item) })));
}

function spriteNode(spriteUrl, name) {
  const fallback = () => h('span', { class: 'sprite-fallback', attrs: { 'aria-hidden': 'true' }, text: initialsFor(name) });
  if (typeof spriteUrl === 'string' && /^\/sprites\/[A-Za-z0-9_.-]+$/.test(spriteUrl)) {
    const img = h('img', {
      class: 'sprite-img',
      attrs: { src: spriteUrl, alt: '', width: '48', height: '48', loading: 'lazy', decoding: 'async' },
    });
    img.addEventListener('error', () => {
      if (img.parentNode) img.parentNode.replaceChild(fallback(), img);
    }, { once: true });
    return img;
  }
  return fallback();
}

function renderDetailContent(container, data) {
  const sub = data.submission;
  const enriched = isObj(data.enriched) ? data.enriched : { specialization: null, party: [] };
  const meta = isObj(sub.meta) ? sub.meta : {};
  const build = isObj(sub.build) ? sub.build : {};
  const status = typeof sub.status === 'string' ? sub.status : '';
  const held = sub.held === true;
  const reasons = Array.isArray(sub.filterReasonCodes)
    ? sub.filterReasonCodes.filter((code) => typeof code === 'string' && code)
    : [];
  const tags = Array.isArray(sub.tags)
    ? sub.tags.filter((tag) => typeof tag === 'string' && tag)
    : (Array.isArray(meta.tags) ? meta.tags.filter((tag) => typeof tag === 'string' && tag) : []);
  const title = firstString(sub.title, meta.title) || '(untitled)';
  const credit = firstString(sub.credit, sub.author, meta.credit, meta.author);
  const eraRaw = firstString(sub.era, meta.era, meta.stage);
  const era = eraRaw ? (ERA_LABELS[eraRaw] ?? eraRaw) : '';
  const rdValue = meta.rd ?? meta.realmDepth ?? sub.rd ?? sub.realmDepth;
  const rdText = (typeof rdValue === 'number' && Number.isFinite(rdValue)) || nonEmpty(rdValue) ? String(rdValue) : '';
  const revision = typeof sub.revisionNumber === 'number'
    ? sub.revisionNumber
    : (typeof sub.revision === 'number' ? sub.revision : null);
  const reviewerNote = firstString(sub.reviewerNote, meta.reviewerNote);
  const summary = firstString(meta.summary, sub.summary);
  const strategy = firstString(meta.strategy, sub.strategy);
  const buildNotes = firstString(build.notes, meta.notes);
  const sourceUrl = firstString(meta.sourceUrl, sub.sourceUrl);
  const plannerUrl = firstString(meta.plannerUrl, sub.plannerUrl);
  const supersedes = firstString(sub.supersedes, meta.supersedes);
  const slug = firstString(sub.slug, meta.slug);
  const reviewer = firstString(sub.reviewer, meta.reviewer);

  // ---- Header + public meta ----
  const header = h('section', { class: 'detail-card detail-head', attrs: { 'aria-label': 'Submission header' } });
  header.appendChild(h('div', { class: 'detail-title-row' },
    h('h2', { class: 'detail-title', text: title }),
    h('div', { class: 'detail-pills' },
      statusPill(status),
      held ? pill('HELD', 'held') : null,
      revision !== null ? pill(`rev ${revision}`, 'neutral', 'mono') : null,
      slug ? pill(`slug: ${slug}`, 'neutral', 'mono') : null,
    ),
  ));
  header.appendChild(h('div', { class: 'detail-id-line mono', text: `id: ${nonEmpty(sub.id) || '—'}${sub.buildHash ? ` · build ${String(sub.buildHash).slice(0, 16)}…` : ''}` }));

  const metaGrid = h('div', { class: 'meta-grid' });
  metaGrid.appendChild(kv('Credit / author', credit || '—'));
  metaGrid.appendChild(kv('Era / stage', era || '—'));
  metaGrid.appendChild(kv('Realm depth', rdText || '—'));
  metaGrid.appendChild(kv('Revision', revision !== null ? String(revision) : '—'));
  metaGrid.appendChild(kv('Created', formatAbsolute(sub.createdAt), 'mono-soft'));
  metaGrid.appendChild(kv('Updated', formatAbsolute(sub.updatedAt), 'mono-soft'));
  metaGrid.appendChild(kv('Reviewed', formatAbsolute(sub.reviewedAt), 'mono-soft'));
  metaGrid.appendChild(kv('Approved', formatAbsolute(sub.approvedAt), 'mono-soft'));
  if (supersedes) metaGrid.appendChild(kv('Supersedes', supersedes, 'mono-soft'));
  header.appendChild(metaGrid);

  if (reviewerNote) {
    header.appendChild(h('div', { class: 'reviewer-note' },
      h('div', { class: 'reviewer-note-label', text: reviewer ? `Reviewer note · ${reviewer}` : 'Reviewer note' }),
      h('div', { class: 'reviewer-note-text', text: reviewerNote }),
    ));
  }
  container.appendChild(header);

  // ---- Admin-only signals ----
  const votes = isObj(sub.votes) ? sub.votes : null;
  let votesSummary = '—';
  if (votes) {
    const up = intOrZero(votes.up);
    const down = intOrZero(votes.down);
    const net = typeof votes.net === 'number' && Number.isFinite(votes.net) ? votes.net : up - down;
    const total = typeof votes.total === 'number' && Number.isFinite(votes.total) ? votes.total : up + down;
    votesSummary = `up ${up} · down ${down} · total ${intOrZero(total)} · net ${signed(net)}`;
  }
  const adminBox = h('section', { class: 'admin-box', attrs: { 'aria-label': 'Admin-only signals' } },
    h('div', { class: 'admin-box-head' },
      pill('ADMIN ONLY', 'admin'),
      h('span', { class: 'admin-box-note', text: 'Not exposed by the public site — admin detail fields only' }),
    ),
  );
  const adminGrid = h('div', { class: 'meta-grid meta-grid-admin' });
  adminGrid.appendChild(kv('Held for review', held ? pill('YES · HELD', 'held') : h('span', { class: 'dim', text: 'No' })));
  adminGrid.appendChild(kv('Filter reason codes', chipList(reasons, 'None')));
  adminGrid.appendChild(kv('Votes (backend)', votesSummary, 'mono-soft'));
  adminGrid.appendChild(kv('Reviewer', reviewer || '—'));
  adminGrid.appendChild(kv('Reviewer note stored', reviewerNote || '—', reviewerNote ? 'pre-wrap' : ''));
  adminGrid.appendChild(kv('Build hash', nonEmpty(sub.buildHash) ? sub.buildHash : '—', 'mono-soft break'));
  adminBox.appendChild(adminGrid);
  container.appendChild(adminBox);

  // ---- Public fields ----
  const publicCard = h('section', { class: 'detail-card', attrs: { 'aria-label': 'Public submission fields' } },
    h('h3', { class: 'card-title', text: 'Public submission fields' }),
  );
  const fieldRows = [];
  if (summary) fieldRows.push(h('div', { class: 'text-block' }, h('div', { class: 'block-label', text: 'Summary' }), h('div', { class: 'block-text', text: summary })));
  if (strategy) fieldRows.push(h('div', { class: 'text-block' }, h('div', { class: 'block-label', text: 'Strategy' }), h('div', { class: 'block-text', text: strategy })));
  if (buildNotes) fieldRows.push(h('div', { class: 'text-block' }, h('div', { class: 'block-label', text: 'Build notes' }), h('div', { class: 'block-text', text: buildNotes })));
  if (fieldRows.length === 0) fieldRows.push(h('p', { class: 'dim', text: 'This submission has no summary, strategy or build notes.' }));
  publicCard.appendChild(h('div', { class: 'text-blocks' }, fieldRows));
  const pubGrid = h('div', { class: 'meta-grid' });
  pubGrid.appendChild(kv('Tags', chipList(tags, 'None')));
  if (sourceUrl) pubGrid.appendChild(kv('Source URL', sourceUrl, 'mono-soft break'));
  if (plannerUrl) pubGrid.appendChild(kv('Planner URL', plannerUrl, 'mono-soft break'));
  if (build.dataVersion) pubGrid.appendChild(kv('Build data version', String(build.dataVersion), 'mono-soft'));
  publicCard.appendChild(pubGrid);
  container.appendChild(publicCard);

  // ---- Party ----
  const partyCard = h('section', { class: 'detail-card', attrs: { 'aria-label': 'Party' } });
  const spec = isObj(enriched.specialization) ? enriched.specialization : null;
  partyCard.appendChild(h('div', { class: 'card-title-row' },
    h('h3', { class: 'card-title', text: 'Party' }),
    spec ? h('span', { class: 'party-spec' }, h('span', { class: 'dim', text: 'Specialization: ' }), h('span', { text: nonEmpty(spec.name) || nonEmpty(spec.id) || '—' })) : null,
  ));
  const party = Array.isArray(enriched.party) ? enriched.party.filter(isObj) : [];
  if (party.length === 0) {
    partyCard.appendChild(h('p', { class: 'dim', text: 'No build party data in this submission.' }));
  } else {
    const grid = h('div', { class: 'party-grid' });
    for (const slot of party) {
      const name = nonEmpty(slot.name) || nonEmpty(slot.creatureId) || 'Empty slot';
      const klass = nonEmpty(slot.klass);
      const fusionName = nonEmpty(slot.fusionName);
      const gems = Array.isArray(slot.gems) ? slot.gems.filter(isObj) : [];
      const gemNames = gems.map((gem) => {
        const gemName = nonEmpty(gem.name) || nonEmpty(gem.spellId) || 'Unknown spell';
        return typeof gem.tier === 'number' ? `${gemName} (T${gem.tier})` : gemName;
      });
      const gemText = gemNames.length > 0
        ? `${gemNames.slice(0, 2).join(', ')}${gemNames.length > 2 ? ` +${gemNames.length - 2} more` : ''}`
        : 'No gems';
      const slotCard = h('div', { class: 'party-slot' },
        h('div', { class: 'slot-sprite' }, spriteNode(slot.spriteUrl, name)),
        h('div', { class: 'slot-body' },
          h('div', { class: 'slot-line' },
            h('span', { class: 'slot-index mono', text: String(typeof slot.slot === 'number' ? slot.slot : '?') }),
            h('span', { class: 'slot-name', text: name }),
            klass ? h('span', { class: `chip chip-klass klass-${klass.toLowerCase().replace(/[^a-z]/g, '')}`, text: klass }) : null,
          ),
          fusionName ? h('div', { class: 'slot-sub' }, h('span', { class: 'dim', text: 'Fuses with ' }), h('span', { text: fusionName })) : null,
          h('div', { class: 'slot-gems', title: gemNames.join(', ') || 'No gems' },
            h('span', { class: 'dim', text: 'Gems: ' }),
            h('span', { text: gemText }),
          ),
          nonEmpty(slot.artifactTraitId) ? h('div', { class: 'slot-artifact mono' }, h('span', { class: 'dim', text: 'Artifact trait: ' }), h('span', { text: slot.artifactTraitId })) : null,
          nonEmpty(slot.notes) ? h('div', { class: 'slot-notes', text: slot.notes }) : null,
        ),
      );
      grid.appendChild(slotCard);
    }
    partyCard.appendChild(grid);
  }
  container.appendChild(partyCard);

  // ---- Raw admin JSON ----
  const raw = h('details', { class: 'raw-details' },
    h('summary', { text: 'Raw admin JSON (full build, meta, extras and evidence)' }),
    h('pre', { class: 'raw-json mono', text: safePrettyJson(sub) }),
  );
  container.appendChild(raw);
}

// ---------------------------------------------------------------------------
// Action panel + forms
// ---------------------------------------------------------------------------

function setFieldError(id, message) {
  const node = $(id);
  node.textContent = message || '';
  node.hidden = !message;
}

function resetActionForms() {
  for (const id of FORM_FIELD_IDS) $(id).value = '';
  for (const id of ERROR_IDS) setFieldError(id, '');
}

function currentSubmission() {
  return isObj(state.detail.data) && isObj(state.detail.data.submission) ? state.detail.data.submission : null;
}

function updateActionPanel() {
  const panel = $('action-panel');
  const sub = currentSubmission();
  const hasSelection = Boolean(state.detail.id && sub);
  panel.hidden = !hasSelection;
  const target = $('action-target');
  if (hasSelection) {
    target.textContent = `${nonEmpty(sub.id) || state.detail.id} · ${statusLabel(sub.status)}${sub.held === true ? ' · HELD' : ''}`;
  } else {
    target.textContent = '';
  }
  const busy = state.busy;
  const disabled = !hasSelection || Boolean(busy);
  for (const id of ACTION_BUTTON_IDS) $(id).disabled = disabled;
  for (const id of ACTION_INPUT_IDS) $(id).disabled = disabled;
  const busyEl = $('action-busy');
  if (busy) {
    busyEl.hidden = false;
    busyEl.textContent = `Running ${actionLabel(busy)}… action controls are locked until it finishes.`;
  } else {
    busyEl.hidden = true;
    busyEl.textContent = '';
  }
}

// ---------------------------------------------------------------------------
// Confirm dialog
// ---------------------------------------------------------------------------

function askConfirm({ title, paragraphs = [], confirmLabel = 'Confirm', tone = 'primary' }) {
  const dialog = $('confirm-dialog');
  $('confirm-title').textContent = title;
  const body = $('confirm-body');
  clear(body);
  for (const para of paragraphs) {
    if (Array.isArray(para)) {
      const list = h('ul', { class: 'confirm-list' });
      for (const item of para) list.appendChild(h('li', { text: String(item) }));
      body.appendChild(list);
    } else {
      body.appendChild(h('p', { text: String(para) }));
    }
  }
  const okBtn = $('confirm-ok');
  okBtn.textContent = confirmLabel;
  okBtn.className = `btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`;

  if (typeof dialog.showModal !== 'function') {
    const plain = [title, ...paragraphs.map((para) => (Array.isArray(para) ? para.map((item) => `- ${item}`).join('\n') : String(para)))].join('\n\n');
    return Promise.resolve(window.confirm(plain));
  }
  return new Promise((resolve) => {
    if (confirmResolver) {
      const previous = confirmResolver;
      confirmResolver = null;
      previous(false);
    }
    confirmResolver = resolve;
    dialog.returnValue = '';
    dialog.showModal();
  });
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

function renderActivity() {
  const list = $('activity-list');
  const empty = $('activity-empty');
  clear(list);
  if (state.activity.length === 0) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  for (const entry of state.activity) list.appendChild(renderActivityItem(entry));
}

function renderActivityItem(entry) {
  const running = entry.status === 'running';
  const ok = entry.status === 'ok';
  const badge = running
    ? pill('Running…', 'pending', 'mono')
    : ok
      ? pill('OK', 'approved', 'mono')
      : pill('Failed', 'declined', 'mono');

  const metaBits = [];
  if (entry.httpStatus !== null && entry.httpStatus !== undefined) metaBits.push(`HTTP ${entry.httpStatus}`);
  if (entry.exitCode !== null && entry.exitCode !== undefined) metaBits.push(`exit ${entry.exitCode}`);
  if (entry.durationMs !== null && entry.durationMs !== undefined) metaBits.push(`${entry.durationMs} ms`);
  metaBits.push(`started ${formatAbsolute(entry.startedAt)}`);

  const item = h('li', { class: `activity-item activity-${entry.status}` },
    h('div', { class: 'act-head' },
      h('div', { class: 'act-title-wrap' },
        h('span', { class: 'act-label', text: entry.label }),
        h('span', { class: 'act-target mono', text: entry.targetId || '' }),
      ),
      badge,
    ),
    h('div', { class: 'act-summary', text: entry.summary || '' }),
    h('div', { class: 'act-meta mono', text: metaBits.join(' · ') }),
  );

  if (running) {
    item.appendChild(h('div', { class: 'act-running', text: 'Waiting for the action to finish. Output is captured and redacted before it is shown.' }));
  } else if (entry.output) {
    const details = h('details', { class: 'act-output-wrap', attrs: { open: true } },
      h('summary', { text: 'Captured output (tail)' }),
      h('pre', { class: 'act-output mono', text: entry.output }),
    );
    item.appendChild(details);
  } else if (entry.status === 'failed') {
    item.appendChild(h('div', { class: 'act-no-output', text: 'No pipeline output was captured. See the message above.' }));
  }

  if (ok && entry.action === 'approve') {
    item.appendChild(h('div', { class: 'act-note', text: 'Local commit only — nothing was pushed or deployed. Review the commit, push when ready, then run "npm run deploy" separately.' }));
  }
  return item;
}

// ---------------------------------------------------------------------------
// Running actions
// ---------------------------------------------------------------------------

async function refreshAfterAction(action, targetId) {
  const clearSelection = action === 'delete' || action === 'merge';
  if (clearSelection && state.detail.id === targetId) selectSubmission(null);
  const tasks = [loadQueue(state.queue.status), loadStats()];
  if (!clearSelection && state.detail.id === targetId) {
    tasks.push(loadDetail(targetId, { resetForms: false }));
  }
  await Promise.all(tasks);
}

function describeFailure(res) {
  const data = isObj(res.data) ? res.data : null;
  let message = res.message || 'Action failed.';
  if (data && isObj(data.fields)) {
    const parts = Object.entries(data.fields)
      .slice(0, 6)
      .map(([key, value]) => `${key}: ${String(value)}`);
    if (parts.length > 0) message = `${message} (${parts.join('; ')})`;
  }
  return message;
}

async function runAction(action, payload, meta) {
  if (state.busy) return;
  const entry = {
    uid: nextActivityUid++,
    action,
    label: meta.label || actionLabel(action),
    targetId: meta.targetId || '',
    startedAt: new Date().toISOString(),
    status: 'running',
    summary: `Running ${meta.label || actionLabel(action)}…`,
    output: '',
    exitCode: null,
    httpStatus: null,
    durationMs: null,
  };
  state.activity.unshift(entry);
  state.busy = action;
  hideBanner();
  renderActivity();
  updateActionPanel();

  const res = await requestJson(`/api/actions/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Owner-Console': '1',
    },
    body: JSON.stringify(payload),
  });
  const data = isObj(res.data) ? res.data : null;
  const succeeded = res.ok && Boolean(data) && data.ok === true;
  entry.httpStatus = res.status || null;
  entry.status = succeeded ? 'ok' : 'failed';
  entry.exitCode = data && Number.isInteger(data.exitCode) ? data.exitCode : null;
  entry.durationMs = data && typeof data.durationMs === 'number' ? data.durationMs : null;
  entry.summary = succeeded
    ? (data && typeof data.summary === 'string' && data.summary ? data.summary : `${meta.label || actionLabel(action)} finished.`)
    : describeFailure(res);
  if (data) {
    if (typeof data.output === 'string') entry.output = data.output;
    if (!entry.output && action === 'rebuild-cache' && data.upstream) {
      entry.output = safePrettyJson(data.upstream);
    }
  }
  entry.finishedAt = new Date().toISOString();
  state.busy = null;
  updateActionPanel();
  renderActivity();
  showBanner(succeeded ? 'ok' : 'error', succeeded
    ? `${meta.label || actionLabel(action)}: ${entry.summary}`
    : `${meta.label || actionLabel(action)} failed: ${entry.summary}`);

  const sameTarget = state.detail.id === meta.targetId;
  if (succeeded && sameTarget) resetActionForms();
  await refreshAfterAction(action, meta.targetId);
}

function submissionTitle(sub) {
  const meta = isObj(sub.meta) ? sub.meta : {};
  return firstString(sub.title, meta.title) || '(untitled)';
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

async function onApproveClick() {
  const sub = currentSubmission();
  if (!sub || state.busy) return;
  setFieldError('approve-error', '');
  const slug = $('approve-slug').value.trim();
  const reviewer = $('approve-reviewer').value.trim();
  const note = $('approve-note').value.trim();
  if (slug && (slug.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(slug))) {
    setFieldError('approve-error', 'Slug must be lowercase kebab-case (a-z, 0-9, single hyphens), at most 80 characters.');
    $('approve-slug').focus();
    return;
  }
  if (reviewer && (reviewer.length > MAX_REVIEWER_LENGTH || !REVIEWER_PATTERN.test(reviewer))) {
    setFieldError('approve-error', 'Reviewer may only contain letters, digits, spaces, ".", "_" or "-", starting with a letter or digit (max 60).');
    $('approve-reviewer').focus();
    return;
  }
  if (note.length > MAX_NOTE_LENGTH) {
    setFieldError('approve-error', 'Reviewer note must be at most 1000 characters.');
    $('approve-note').focus();
    return;
  }
  const payload = { id: sub.id };
  if (note) payload.note = note;
  if (slug) payload.slug = slug;
  if (reviewer) payload.reviewer = reviewer;
  const title = submissionTitle(sub);
  const confirmed = await askConfirm({
    title: 'Approve & publish this build?',
    paragraphs: [
      `Submission: ${title} (${sub.id})`,
      `Runs locally: python pipeline/submission_queue.py approve ${sub.id}`,
      [
        'Validates the packet against the local atlas data.',
        'Generates Simulated evidence and stores it on the backend submission.',
        'Writes data/shared/approved/<slug>.json, rebuilds public/data/sharedBuilds.json and public/data/meta.json, and validates data.',
        'Creates a local git commit (never a push).',
        'PATCHes the backend submission to status=approved with the slug, reviewer and note.',
      ],
      'Nothing is pushed or deployed. After it finishes, review the commit, push when ready, and run "npm run deploy" separately.',
    ],
    confirmLabel: 'Approve & publish',
    tone: 'primary',
  });
  if (!confirmed) return;
  await runAction('approve', payload, { label: ACTION_LABELS.approve, targetId: sub.id });
}

async function onNoteActionClick(action, textareaId, errorId, missingMessage, description, extraLines, confirmLabel, tone) {
  const sub = currentSubmission();
  if (!sub || state.busy) return;
  setFieldError(errorId, '');
  const note = $(textareaId).value.trim();
  if (!note) {
    setFieldError(errorId, missingMessage);
    $(textareaId).focus();
    return;
  }
  if (note.length > MAX_NOTE_LENGTH) {
    setFieldError(errorId, 'Note must be at most 1000 characters.');
    $(textareaId).focus();
    return;
  }
  const title = submissionTitle(sub);
  const confirmed = await askConfirm({
    title: confirmLabel === 'Decline' ? 'Decline this submission?' : 'Request changes to this submission?',
    paragraphs: [
      `Submission: ${title} (${sub.id})`,
      `Runs locally: python pipeline/submission_queue.py ${action} ${sub.id} --note …`,
      description,
      ...extraLines,
    ],
    confirmLabel,
    tone,
  });
  if (!confirmed) return;
  await runAction(action, { id: sub.id, note }, { label: ACTION_LABELS[action], targetId: sub.id });
}

async function onDeleteClick() {
  const sub = currentSubmission();
  if (!sub || state.busy) return;
  const title = submissionTitle(sub);
  const confirmed = await askConfirm({
    title: 'Permanently delete this submission?',
    paragraphs: [
      `Submission: ${title} (${sub.id})`,
      `Runs locally: python pipeline/submission_queue.py delete ${sub.id} (admin API).`,
      'Deletes the submission row plus all of its votes and reactions. This cannot be undone.',
      'No files, commits or deploys are made. An already-approved record in the repo (if any) is not removed.',
    ],
    confirmLabel: 'Delete permanently',
    tone: 'danger',
  });
  if (!confirmed) return;
  await runAction('delete', { id: sub.id }, { label: ACTION_LABELS.delete, targetId: sub.id });
}

async function onMergeClick() {
  const sub = currentSubmission();
  if (!sub || state.busy) return;
  setFieldError('merge-error', '');
  const target = $('merge-target').value.trim();
  if (!target) {
    setFieldError('merge-error', 'Enter the target submission id or slug to keep.');
    $('merge-target').focus();
    return;
  }
  if (target.length > MAX_ID_LENGTH || !ID_PATTERN.test(target)) {
    setFieldError('merge-error', 'Target must be an id or slug: letters, digits, "_" or "-", starting with a letter or digit (max 120).');
    $('merge-target').focus();
    return;
  }
  if (target === sub.id) {
    setFieldError('merge-error', 'Target must be a different submission than this one.');
    $('merge-target').focus();
    return;
  }
  const title = submissionTitle(sub);
  const confirmed = await askConfirm({
    title: 'Merge this duplicate into another submission?',
    paragraphs: [
      `Duplicate (deleted): ${title} (${sub.id})`,
      `Target (kept): ${target}`,
      `Runs locally: python pipeline/submission_queue.py merge ${sub.id} --target ${target} (admin API).`,
      'Votes and reactions are moved to the target; the duplicate submission is deleted. This cannot be undone.',
      'No files, commits or deploys are made.',
    ],
    confirmLabel: 'Merge duplicate',
    tone: 'danger',
  });
  if (!confirmed) return;
  await runAction('merge', { id: sub.id, target }, { label: ACTION_LABELS.merge, targetId: sub.id });
}

async function onRebuildClick() {
  const sub = currentSubmission();
  if (!sub || state.busy) return;
  const confirmed = await askConfirm({
    title: 'Rebuild iru-api list caches?',
    paragraphs: [
      'Calls POST /v1/admin/rebuild-cache through the local console server.',
      'Rebuilds the pending and approved list caches in the Worker (KV). Submissions, votes and reactions are not modified.',
      'No files, commits, pushes or deploys are made.',
    ],
    confirmLabel: 'Rebuild cache',
    tone: 'primary',
  });
  if (!confirmed) return;
  await runAction('rebuild-cache', {}, { label: ACTION_LABELS['rebuild-cache'], targetId: sub.id });
}

async function refreshAll() {
  if (state.refreshing) return;
  state.refreshing = true;
  const btn = $('refresh-btn');
  const previousLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Refreshing…';
  try {
    const tasks = [checkHealth(), loadStats(), loadQueue(state.queue.status)];
    if (state.detail.id) tasks.push(loadDetail(state.detail.id, { resetForms: false }));
    await Promise.all(tasks);
  } finally {
    state.refreshing = false;
    btn.disabled = false;
    btn.textContent = previousLabel || 'Refresh';
  }
}

function bindEvents() {
  $('refresh-btn').addEventListener('click', () => refreshAll());
  $('health-chip').addEventListener('click', () => {
    checkHealth();
    loadStats();
  });
  $('banner-close').addEventListener('click', () => hideBanner());
  $('activity-refresh-btn').addEventListener('click', () => {
    loadQueue(state.queue.status);
    loadStats();
  });
  $('btn-approve').addEventListener('click', () => onApproveClick());
  $('btn-changes').addEventListener('click', () => onNoteActionClick(
    'needs-changes',
    'changes-note',
    'changes-error',
    'A note is required so the submitter knows what to change.',
    'Sets the backend submission to status=needs_changes and stores your reviewer note (pipeline/submission_queue.py needs-changes). No files, commit, push or deploy.',
    ['The submitter will see the note as the reviewer explanation.'],
    'Request changes',
    'primary',
  ));
  $('btn-reject').addEventListener('click', () => onNoteActionClick(
    'reject',
    'reject-note',
    'reject-error',
    'A note is required explaining why this submission is declined.',
    'Sets the backend submission to status=declined and stores your reviewer note (pipeline/submission_queue.py reject). No files, commit, push or deploy.',
    ['Declining does not delete the submission; use Delete separately if you want it removed.'],
    'Decline',
    'danger',
  ));
  $('btn-delete').addEventListener('click', () => onDeleteClick());
  $('btn-merge').addEventListener('click', () => onMergeClick());
  $('btn-rebuild').addEventListener('click', () => onRebuildClick());

  const dialog = $('confirm-dialog');
  $('confirm-ok').addEventListener('click', () => dialog.close('ok'));
  $('confirm-cancel').addEventListener('click', () => dialog.close('cancel'));
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close('cancel');
  });
  dialog.addEventListener('close', () => {
    const resolver = confirmResolver;
    confirmResolver = null;
    if (resolver) resolver(dialog.returnValue === 'ok');
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function init() {
  bindEvents();
  renderTabs();
  renderStats();
  renderActivity();
  renderDetail();
  updateActionPanel();
  checkHealth();
  loadStats();
  loadQueue('all');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
