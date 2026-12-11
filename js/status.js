// Unobtrusive data-activity box in the lower-right corner. Shows a spinner while
// sources are being fetched, then collapses to a small pill; click to see the log.

const MAX_LOG = 40;
let root;
let listEl;
let pillEl;
let pillText;
let expanded = false;
let collapseTimer = null;
const active = new Set();
const log = [];
let lastSummary = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function initStatus(container = document.body) {
  root = el('aside', 'status-box');
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-label', 'Data loading status');
  pillEl = el('button', 'status-pill');
  pillEl.type = 'button';
  pillEl.title = 'Data status: what is loaded, and from where. Click for details.';
  pillEl.append(el('span', 'status-dot'));
  pillText = el('span', 'status-pill-text', 'Ready');
  pillEl.append(pillText);
  pillEl.addEventListener('click', () => {
    expanded = !expanded;
    root.classList.remove('is-quiet');
    render();
    if (!expanded) scheduleCollapse();
  });
  listEl = el('ol', 'status-list');
  root.append(listEl, pillEl);
  container.append(root);
  render();
}

function render() {
  if (!root) return;
  const busy = active.size > 0;
  const errors = log.filter((x) => x.state === 'error' && !x.dismissed).length;
  const warns = log.filter((x) => x.state === 'warn' && !x.dismissed).length;
  root.classList.toggle('is-busy', busy);
  root.classList.toggle('has-error', !busy && errors > 0);
  root.classList.toggle('has-warn', !busy && !errors && warns > 0);
  root.classList.toggle('is-expanded', expanded || busy);

  if (busy) pillText.textContent = active.size === 1 ? 'Fetching data…' : `Fetching ${active.size} sources…`;
  else if (errors) pillText.textContent = `${errors} source${errors > 1 ? 's' : ''} unavailable`;
  else if (warns) pillText.textContent = lastSummary || 'Loaded with notes';
  else pillText.textContent = lastSummary || 'Ready';

  listEl.replaceChildren();
  if (expanded) listEl.append(headItem());
  const visible = expanded ? log.slice(-12) : log.filter((x) => x.state === 'busy');
  for (const item of visible) {
    const li = el('li', 'status-item is-' + item.state);
    li.append(el('span', 'status-icon', { busy: '', done: '✓', error: '✕', warn: '!', info: 'i' }[item.state] || ''));
    const body = el('span', 'status-body');
    body.append(el('span', 'status-label', item.label));
    if (item.detail) body.append(el('span', 'status-detail', item.detail));
    li.append(body);
    listEl.append(li);
  }
}

/** The explanation at the top of the open list: what the box is, its colours, a docs link. */
function headItem() {
  const li = el('li', 'status-head');
  li.append(el('b', null, 'Data status'));
  li.append(el('span', 'status-detail', 'Each data request this page made, newest last. Dot: green, all loaded; amber, loaded with notes; red, a source is unavailable.'));
  const a = el('a', null, 'What data the app uses →');
  a.href = '#docs/data';
  a.addEventListener('click', () => {
    expanded = false;
    render();
  });
  li.append(a);
  return li;
}

let quietTimer = null;

function scheduleCollapse() {
  clearTimeout(collapseTimer);
  clearTimeout(quietTimer);
  collapseTimer = setTimeout(() => {
    if (!active.size) {
      expanded = false;
      render();
    }
  }, 2500);
  // After a while idle, shrink to a small dot (hover or click to read it).
  quietTimer = setTimeout(() => {
    if (!active.size && !expanded && root) root.classList.add('is-quiet');
  }, 7000);
}

/**
 * Start a status task. Returns { done(detail), fail(detail), warn(detail), update(detail) }.
 */
export function startTask(label) {
  const item = { label, detail: '', state: 'busy', time: Date.now() };
  log.push(item);
  if (log.length > MAX_LOG) log.shift();
  active.add(item);
  if (root) root.classList.remove('is-quiet');
  render();
  const finish = (state, detail) => {
    if (!active.has(item)) return;
    active.delete(item);
    item.state = state;
    if (detail != null) item.detail = detail;
    render();
    if (!active.size) scheduleCollapse();
  };
  return {
    update(detail) {
      item.detail = detail;
      render();
    },
    done: (detail) => finish('done', detail),
    fail: (detail) => finish('error', detail),
    warn: (detail) => finish('warn', detail),
  };
}

/** Add a one-off note to the log (e.g. "Using snapshot data"). */
export function note(label, detail = '', state = 'info') {
  log.push({ label, detail, state, time: Date.now() });
  if (log.length > MAX_LOG) log.shift();
  render();
}

/** Text shown in the collapsed pill when idle, e.g. "Updated 9:41 PM". */
export function setSummary(text) {
  lastSummary = text;
  // Errors from older rounds no longer apply once a new round has been summarised.
  for (const item of log) if (item.state === 'error' || item.state === 'warn') item.dismissed = item.time < Date.now() - 60e3;
  render();
}

/** Mark the start of a new loading round: older errors are dismissed from the pill count. */
export function newRound() {
  for (const item of log) if (item.state === 'error' || item.state === 'warn') item.dismissed = true;
  render();
}
