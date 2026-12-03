/* Licence and vendor control on screen: banner, message window, switched-off features, Activation card (Lab Settings). */
import { api, state, esc, can, openModal, toast, toastError } from './core.js';

const $ = window.jQuery;
const POLL_MS = 60_000;   // the main process talks to the server hourly; this only re-reads its local state
let timer = null;
let onFeatures = () => {};
let shownPopup = '';

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }) : '');

/** Re-read the licence / vendor state and update the screen. */
export async function refreshControl() {
  let c;
  try { c = await api('controlInfo'); } catch { return; }
  const before = JSON.stringify(state.control?.features ?? {});
  state.control = c;
  renderBanner(c);
  document.body.classList.toggle('read-only', !!c.locked);
  document.body.classList.toggle('no-whatsapp', c.features?.whatsapp === false);
  document.body.classList.toggle('no-production', c.features?.production === false);
  if (JSON.stringify(c.features ?? {}) !== before) onFeatures();
  if (c.popup && state.user && c.popup.id !== shownPopup) showPopup(c.popup);
}

/** Start after sign-in. `featuresChanged` re-filters the menu when the vendor switches something on or off. */
export function startControl(featuresChanged) {
  onFeatures = featuresChanged ?? onFeatures;
  refreshControl();
  if (!timer) timer = setInterval(refreshControl, POLL_MS);
}

function renderBanner(c) {
  const rows = [];
  if (c.locked) rows.push(['danger', 'lock-fill', c.message || 'The app is read-only. Please contact your vendor.']);
  else if (c.lockWarning) rows.push(['warning', 'exclamation-triangle-fill', `From ${day(c.lockWarning.date)}: ${c.lockWarning.message}`]);
  if (c.notice) rows.push(['warning', 'clock-history', c.notice]);
  if (c.message && !c.locked) rows.push(['info', 'megaphone-fill', c.message]);
  $('#control-banner').html(rows.map(([type, icon, text]) =>
    `<div class="alert alert-${type} rounded-0 border-0 border-bottom py-2 px-4 mb-0 small d-flex align-items-center gap-2">
      <i class="bi bi-${icon}"></i><span>${esc(text)}</span></div>`).join(''));
}

function showPopup(p) {
  shownPopup = p.id;
  const { $m } = openModal({
    title: `<i class="bi bi-envelope-paper me-2 text-primary"></i>${esc(p.title || 'Message from your vendor')}`, footer: false,
    body: `<div style="white-space:pre-wrap">${esc(p.text)}</div>
      <div class="text-end mt-3"><button type="button" class="btn btn-primary px-4" data-bs-dismiss="modal">OK</button></div>`
  });
  $m.on('hidden.bs.modal', () => api('popupSeen', p.id).catch(() => {}));
}

const STATUS = {
  off: ['secondary', 'Not used in this version'],
  trial: ['warning', 'Trial'],
  trial_over: ['danger', 'Trial ended'],
  other_pc: ['danger', 'Key used on another computer'],
  active: ['success', 'Activated'],
  offline_warn: ['warning', 'Activated - please connect to the internet'],
  offline_over: ['danger', 'Activated - offline too long'],
};

/** Activation & support card on the Lab Settings page. */
export async function renderActivation($box) {
  const c = state.control = await api('controlInfo');
  const [cls, text] = STATUS[c.licence?.status] ?? ['secondary', c.licence?.status ?? '-'];
  const sub = c.subscription ?? {};
  const edit = can('settings.edit');
  const u = await api('updateStatus').catch(() => ({ status: 'dev' }));
  const UPD = {
    dev: 'Updates work in the installed app.', idle: 'Not checked yet.', checking: 'Checking…', current: 'You have the latest version.',
    available: `Version ${u.version} is available.`, downloading: `Downloading ${u.version}… ${u.progress}%`,
    ready: `Version ${u.version} is downloaded and ready to install.`, error: `Could not check: ${u.error}`,
  };
  $box.html(`
    <h6 class="fw-bold mb-3"><i class="bi bi-patch-check me-1"></i>Activation &amp; support</h6>
    <div class="small mb-1">Version <b>${esc(c.version)}</b> · <span class="text-muted">${esc(UPD[u.status] ?? u.status)}</span></div>
    ${u.status !== 'dev' ? `<div class="d-flex flex-wrap gap-1 mb-2">
      <button type="button" class="btn btn-outline-secondary btn-sm" id="upd-check"><i class="bi bi-cloud-arrow-down me-1"></i>Check for updates</button>
      ${edit && u.status === 'available' ? '<button type="button" class="btn btn-primary btn-sm" id="upd-get">Download</button>' : ''}
      ${edit && u.status === 'ready' ? '<button type="button" class="btn btn-success btn-sm" id="upd-install">Install and restart</button>' : ''}
    </div>` : ''}
    ${!c.configured ? `<div class="small text-muted">This version works fully offline without a lab key.</div>` : `
    <div class="small mb-1">Licence: <span class="badge text-bg-${cls}">${esc(text)}</span>
      ${c.licence?.status === 'trial' ? `<span class="text-muted">${c.licence.daysLeft} day(s) left</span>` : ''}</div>
    ${sub.until ? `<div class="small mb-1">${sub.trial ? 'Trial' : 'Subscription'} valid until <b>${esc(day(sub.until))}</b></div>` : ''}
    ${c.keyHint ? `<div class="small mb-1">Lab key: <code>${esc(c.keyHint)}</code></div>` : ''}
    <div class="small mb-1">Last contact with your vendor: <b>${c.lastSync?.at ? esc(when(c.lastSync.at)) : 'not yet'}</b>
      ${c.lastSync?.ok === false && c.lastSync.error ? `<span class="text-danger">(${esc(c.lastSync.error)})</span>` : ''}</div>
    ${c.notice ? `<div class="alert alert-warning py-2 small my-2">${esc(c.notice)}</div>` : ''}
    ${c.locked ? `<div class="alert alert-danger py-2 small my-2"><i class="bi bi-lock-fill me-1"></i>${esc(c.message)}</div>` : ''}
    ${edit ? `<form class="mt-2" id="act-form">
      <label class="form-label small mb-1">${c.activated ? 'Replace the lab key' : 'Lab key from your vendor'}</label>
      <div class="input-group input-group-sm">
        <input class="form-control font-monospace" name="key" placeholder="xxxxxxxx-xxxx-....xxxx" autocomplete="off" spellcheck="false">
        <button class="btn btn-primary"><i class="bi bi-key me-1"></i>Activate</button>
      </div></form>` : ''}
    <div class="d-flex gap-1 mt-2">
      <button type="button" class="btn btn-outline-secondary btn-sm" id="act-sync"><i class="bi bi-arrow-repeat me-1"></i>Contact now</button>
    </div>
    <details class="small text-muted mt-3"><summary>What is sent to your vendor (once an hour)</summary>
      <p class="mt-2 mb-1">App version, this computer's id (<code>${esc(String(c.installId).slice(0, 12))}</code>), lab name, database size,
        number of cases (total and this month), last backup time and backup errors, error count, licence state,
        and the Lab Settings shown on this page (lab details, numbering, GST, bank / UPI, letterheads) so your vendor can help with them.</p>
      <p class="mb-0">Never sent: cases, patients, doctors, amounts, payments, users, passwords (also not the PDF password), logos or files.
        Your vendor can switch parts of the app on or off, change Lab Settings, show messages and make the app read-only
        (viewing, printing and backups always keep working). Nothing is ever deleted remotely.</p>
    </details>`}`);

  const upd = (sel, method, wait = 0) => $box.find(sel).on('click', async function () {
    $(this).prop('disabled', true);
    try {
      const r = await api(method);
      if (r && r.ok === false) toastError(new Error(r.reason));
      if (wait) await new Promise((res) => setTimeout(res, wait));
      await renderActivation($box);
    } catch (err) { toastError(err); $(this).prop('disabled', false); }
  });
  upd('#upd-check', 'checkUpdate', 1500);
  upd('#upd-get', 'downloadUpdate', 1500);
  upd('#upd-install', 'installUpdate');

  $box.find('#act-form').on('submit', async function (e) {
    e.preventDefault();
    const $b = $(this).find('button').prop('disabled', true);
    try {
      await api('activate', $(this).find('[name=key]').val());
      toast('Activated');
      await refreshControl();
      await renderActivation($box);
    } catch (err) { toastError(err); } finally { $b.prop('disabled', false); }
  });
  $box.find('#act-sync').on('click', async function () {
    const $b = $(this).prop('disabled', true).html('<span class="spinner-border spinner-border-sm me-1"></span>Contacting… (up to a minute)');
    try {
      const r = await api('syncNow');
      if (r.lastSync?.ok) toast('Up to date'); else if (r.lastSync?.error) toastError(new Error(r.lastSync.error));
      await refreshControl();
      await renderActivation($box);
    } catch (err) { toastError(err); $b.prop('disabled', false); }
  });
}
