import { api, state, toastError, today, fmtDate, esc, canOpen, homePage, featureOn } from './core.js';
import { startControl, refreshControl } from './control.js';
import { mountLogin, openSwitchUser, avatar } from './auth.js';
import { openScan } from './scan.js';
import dashboard from './pages/dashboard.js';
import cases from './pages/cases.js';
import challans from './pages/challans.js';
import invoices from './pages/invoices.js';
import payments from './pages/payments.js';
import remakes from './pages/remakes.js';
import reports from './pages/reports.js';
import worktypes from './pages/worktypes.js';
import doctors from './pages/doctors.js';
import settings from './pages/settings.js';
import guide from './pages/guide.js';
import production from './pages/production.js';
import users from './pages/users.js';

const $ = window.jQuery;
const PAGES = { dashboard, cases, production, challans, invoices, payments, remakes, reports, worktypes, doctors, users, settings, guide };

export async function refreshLabName() {
  state.settings = await api('getSettings');
  const name = state.settings.lab_name || 'Delta Labs';
  $('#top-lab-name, #login-lab-name').text(name);
  document.title = name;
}

export async function go(page) {
  if (!PAGES[page] || !canOpen(page)) page = homePage();
  localStorage.setItem('page', page);
  $('#nav .nav-link').removeClass('active').filter(`[data-page=${page}]`).addClass('active');
  const $page = $('#page').empty();
  try { await PAGES[page]($page); } catch (e) { toastError(e); }
}

/** Menu items this user's role (and the lab's switched-on features) allow. */
const applyNav = () => $('#nav .nav-link[data-page]').each(function () { $(this).toggleClass('d-none', !canOpen(this.dataset.page)); });

/** Show the app for state.user: menu items their role allows, then their last page (or the first one they may open). */
async function showApp() {
  await refreshControl();
  $('#login-screen').addClass('d-none');
  $('#app').removeClass('d-none');
  $('#top-user').html(`${avatar(state.user, 'sm')}${esc(state.user.full_name || state.user.username)}
    <span class="role">· ${esc(state.user.role)}</span>`);
  applyNav();
  $('#top-date').text(fmtDate(today()));
  go(localStorage.getItem('page') || homePage());
  // the vendor switched a part of the app on or off: update the menu, and leave a page that is now off
  startControl(() => {
    applyNav();
    const cur = $('#nav .nav-link.active').data('page');
    if (state.user && cur && !canOpen(cur)) go(homePage());
  });
}

async function showLogin() {
  $('#app').addClass('d-none');
  $('#page').empty();
  $('#login-screen').removeClass('d-none');
  try { await mountLogin(async () => { await refreshLabName(); showApp(); }); } catch (e) { toastError(e); }
}

/* ---------- wiring ---------- */
if (localStorage.getItem('sbCollapsed') === '1') document.body.classList.add('sb-collapsed');
// Names on hover, so the icon-only (collapsed) menu can still be read
$('#sidebar .nav-link').each(function () { this.title = $(this).find('.label').text(); });
const toggleSidebar = () => {
  document.body.classList.toggle('sb-collapsed');
  localStorage.setItem('sbCollapsed', document.body.classList.contains('sb-collapsed') ? '1' : '0');
};
$('#btn-toggle').on('click', toggleSidebar);
$(document).on('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSidebar(); }
  // F4 anywhere: scan a case QR code / barcode
  if (e.key === 'F4' && state.user && featureOn('production') && !$('.modal.show').length) { e.preventDefault(); openScan(); }
});

$('#nav').on('click', '.nav-link', function () { go($(this).data('page')); });

$('#btn-logout').on('click', async () => {
  await api('logout');
  state.user = null;
  showLogin();
});

// Switch user: sign someone else in without logging out first (sidebar button, or the name in the top bar)
$('#btn-switch, #top-user').on('click', () => {
  if ($('.modal.show').length) return;
  openSwitchUser(async () => { await refreshLabName(); showApp(); }).catch(toastError);
});

/* ---------- boot ---------- */
(async () => {
  const name = await api('labName');
  $('#login-lab-name').text(name);
  document.title = name;
  state.user = await api('me');
  if (state.user) { await refreshLabName(); showApp(); }
  else showLogin();
})();
