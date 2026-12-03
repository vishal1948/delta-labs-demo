/* Shared helpers: API, formatting, modals, toasts. */
import { featureOfPage } from '../../shared/features.js';

const $ = window.jQuery;

// control = licence / vendor state from the main process (api('controlInfo'), refreshed by app.js)
export const state = { user: null, settings: {}, control: null };

/** Is this part of the app switched on for the lab (src/shared/features.js)? */
export const featureOn = (name) => state.control?.features?.[name] !== false;

export async function api(method, payload) {
  const res = await window.api.call(method, payload);
  if (!res.ok) {
    if (res.error === 'Please sign in again.') location.reload();
    throw new Error(res.error);
  }
  return res.data;
}

/** Does the signed-in user's role have this permission (e.g. "cases.edit")? See src/shared/permissions.js. */
export const can = (perm) => Boolean(state.user && (state.user.is_admin || state.user.perms?.includes(perm)));
export const isAdmin = () => Boolean(state.user?.is_admin);
/** May move cases through production. */
export const canWork = () => can('production.move');
/** May see amounts, rates and balances. */
export const seeMoney = () => can('money.view');
// Permission needed to open each page (see data-perm on the nav links). Pages not listed are open to everyone.
const PAGE_PERM = { users: 'users.manage' };
export const canOpen = (page) => {
  const el = document.querySelector(`#nav [data-page="${page}"]`);
  const need = el?.dataset.perm ?? PAGE_PERM[page];
  const feature = featureOfPage(page);
  if (feature && !featureOn(feature)) return false;
  return !need || can(need);
};
/** First page this user may open (the dashboard unless their role has no access to it). */
export const homePage = () =>
  [...document.querySelectorAll('#nav [data-page]')].map((el) => el.dataset.page).find(canOpen) ?? 'guide';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const thisMonth = () => today().slice(0, 7);
export const fmtDate = (iso) => (iso ? iso.split('-').reverse().join('-') : '');
export const fmtMonth = (key) => {
  const [y, m] = key.split('-');
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
};
export const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const QUADS = ['UR', 'UL', 'LR', 'LL'];
/** ["UR1","UR2","UL3"] -> "UR 1,2 · UL 3" as HTML pills */
export function teethHtml(teeth) {
  if (!teeth?.length) return '<span class="text-muted">—</span>';
  return QUADS.filter((q) => teeth.some((t) => t.startsWith(q)))
    .map((q) => `<span class="teeth-pill">${q} ${teeth.filter((t) => t.startsWith(q)).map((t) => t[2]).join(',')}</span>`)
    .join('');
}
export function teethText(teeth) {
  return QUADS.filter((q) => teeth.some((t) => t.startsWith(q)))
    .map((q) => `${q} ${teeth.filter((t) => t.startsWith(q)).map((t) => t[2]).join(',')}`).join(' | ');
}

export function toast(msg, type = 'success') {
  const icon = type === 'success' ? 'check-circle-fill' : 'exclamation-triangle-fill';
  const $t = $(`<div class="toast align-items-center text-bg-${type} border-0" role="alert">
      <div class="d-flex"><div class="toast-body"><i class="bi bi-${icon} me-2"></i>${esc(msg)}</div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div></div>`);
  $('#toasts').append($t);
  const t = new bootstrap.Toast($t[0], { delay: type === 'success' ? 2500 : 5000 });
  $t.on('hidden.bs.toast', () => $t.remove());
  t.show();
}
export const toastError = (e) => toast(e.message || String(e), 'danger');

/**
 * Open a Bootstrap modal. `onSubmit($modal)` may return false to keep it open.
 * `guard`: after the user has typed or clicked something in the form, closing it (Esc, ×, Cancel) asks before
 * throwing the changes away. Use it for data-entry forms. Returns { $m, close }.
 */
export function openModal({ title, body, size = '', submitText = 'Save', onSubmit, onShown, footer = true, guard = false }) {
  const $m = $(`
    <div class="modal fade" tabindex="-1">
      <div class="modal-dialog modal-dialog-scrollable ${size}">
        <form class="modal-content" novalidate>
          <div class="modal-header py-2"><h5 class="modal-title">${title}</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
          <div class="modal-body">${body}</div>
          ${footer ? `<div class="modal-footer py-2">
            <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
            ${onSubmit ? `<button type="submit" class="btn btn-primary"><i class="bi bi-check2 me-1"></i>${submitText}</button>` : ''}
          </div>` : ''}
        </form>
      </div>
    </div>`);
  $('#modal-root').append($m);
  const modal = new bootstrap.Modal($m[0], { backdrop: 'static' });
  // Unsaved-changes guard: only real user actions mark the form dirty (programmatic .val() fires no events).
  let dirty = false, force = false;
  if (guard) {
    $m.find('.modal-body').on('input change', () => { dirty = true; })
      .on('click', 'button, .tooth, .qlabel', () => { dirty = true; });
    $m.on('hide.bs.modal', (e) => {
      if (!dirty || force || e.target !== $m[0]) return;
      e.preventDefault();
      confirmBox('You have changes that are not saved. Close and lose them?',
        { title: 'Unsaved changes', okText: 'Discard changes', okClass: 'btn-danger' })
        .then((yes) => { if (yes) { force = true; modal.hide(); } });
    });
  }
  const close = () => { force = true; modal.hide(); };
  $m.on('hidden.bs.modal', (e) => { if (e.target !== $m[0]) return; modal.dispose(); $m.remove(); });
  $m.on('shown.bs.modal', (e) => {
    if (e.target !== $m[0]) return;
    $m.find('input:visible:not([readonly]):first').trigger('focus'); onShown?.($m);
  });
  $m.find('form').on('submit', async (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    // Point at the first missing / invalid field instead of a generic error toast
    if (!e.currentTarget.checkValidity()) { e.currentTarget.reportValidity(); return; }
    const $btn = $m.find('[type=submit]').prop('disabled', true);
    try {
      const keep = await onSubmit($m);
      if (keep !== false) close();
      else dirty = false; // e.g. "Save & New": what was typed is saved
    } catch (err) { toastError(err); }
    finally { $btn.prop('disabled', false); }
  });
  modal.show();
  return { $m, close };
}

export function confirmBox(message, { title = 'Please confirm', okText = 'Delete', okClass = 'btn-danger' } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const { $m } = openModal({
      title, size: 'modal-sm', footer: false,
      body: `<p class="mb-3">${message}</p><div class="d-flex justify-content-end gap-2">
        <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
        <button type="button" class="btn ${okClass}" id="cf-ok">${okText}</button></div>`
    });
    $m.find('#cf-ok').on('click', () => { answered = true; resolve(true); bootstrap.Modal.getInstance($m[0]).hide(); });
    $m.on('hidden.bs.modal', () => !answered && resolve(false));
  });
}

/**
 * Ask the signed-in user for their password before a protected action.
 * `run(password)` performs the action; a wrong password keeps the box open. Resolves to run's result, or null if cancelled.
 */
export function askPassword(what, run) {
  return new Promise((resolve) => {
    let done = false;
    const { $m } = openModal({
      title: '<i class="bi bi-shield-lock me-2 text-primary"></i>Password required', size: 'modal-sm', submitText: 'Continue',
      body: `<p class="small mb-2">Enter your password (<b>${esc(state.user?.username)}</b>) to ${what}.</p>
        <input type="password" class="form-control" name="pw" autocomplete="current-password" required>`,
      onSubmit: async ($m) => {
        const pw = $m.find('[name=pw]').val();
        if (!pw) return false;
        try {
          const res = await run(pw);
          done = true;
          resolve(res);
        } catch (e) {
          toastError(e);
          $m.find('[name=pw]').val('').trigger('focus');
          return false;
        }
      }
    });
    $m.on('hidden.bs.modal', () => !done && resolve(null));
  });
}

export const formData = ($form) =>
  Object.fromEntries($form.find('[name]').toArray().map((el) => [el.name, el.value]));

export const emptyRow = (cols, text = 'No records found.') => `<tr class="empty-row"><td colspan="${cols}">${text}</td></tr>`;

export function printHtml(html) {
  $('#print-area').html(html);
  window.addEventListener('afterprint', () => $('#print-area').empty(), { once: true });
  setTimeout(() => window.print(), 50);
}

/**
 * Month filter used on list pages: ◀ [month] ▶ [All months]. The choice is remembered for the session under `key`.
 * monthNav() returns the HTML; wireMonthNav() hooks it up and calls onChange() after every change.
 */
export const monthNav = (key) => {
  const v = sessionStorage.getItem(key) ?? thisMonth();
  return `<div class="input-group input-group-sm month-nav" style="width:auto">
      <button type="button" class="btn btn-outline-secondary" data-mn="-1" title="Previous month"><i class="bi bi-chevron-left"></i></button>
      <input type="month" class="form-control" id="f-month" value="${v}">
      <button type="button" class="btn btn-outline-secondary" data-mn="1" title="Next month"><i class="bi bi-chevron-right"></i></button>
      <button type="button" class="btn btn-outline-secondary ${v ? '' : 'active'}" data-mn="all" title="Show every month">All months</button>
    </div>`;
};
export function wireMonthNav($page, key, onChange) {
  const $in = $page.find('#f-month');
  const changed = () => {
    sessionStorage.setItem(key, $in.val());
    $page.find('[data-mn=all]').toggleClass('active', !$in.val());
    onChange();
  };
  $page.find('[data-mn]').on('click', function () {
    const d = this.dataset.mn;
    if (d === 'all') $in.val('');
    else {
      const [y, m] = ($in.val() || thisMonth()).split('-').map(Number);
      const dt = new Date(y, m - 1 + Number(d), 1);
      $in.val(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
    }
    changed();
  });
  $in.on('change', changed);
}

/** Debounce helper for search boxes */
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/** Start of the Indian financial year (1 April) containing `iso` (default today). */
export const fyStart = (iso = today()) => {
  const [y, m] = iso.split('-').map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
};
export const monthStart = (iso = today()) => iso.slice(0, 7) + '-01';
export const monthEnd = (key = thisMonth()) => {
  const [y, m] = key.split('-').map(Number);
  return `${key}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};
