import { api, esc, money, fmtDate, fmtMonth, today, toastError, fyStart, monthStart, monthEnd } from '../core.js';
import { reportDoc, printDoc, pdfDoc } from '../docs.js';

const $ = window.jQuery;

const TABS = [
  ['doctors', 'person-vcard', 'Doctor-wise'],
  ['worktypes', 'tags', 'Work types'],
  ['trend', 'graph-up', 'Monthly trend'],
  ['ageing', 'hourglass-split', 'Outstanding & ageing'],
  ['remakes', 'arrow-repeat', 'Remakes'],
  ['staff', 'people', 'Production & staff']
];

/* period presets */
function presets() {
  const t = today();
  const [y, m] = t.split('-').map(Number);
  const prev = new Date(y, m - 2, 1);
  const prevKey = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
  const fy = fyStart();
  const lastFy = `${Number(fy.slice(0, 4)) - 1}-04-01`;
  return {
    month: ['This month', monthStart(), t],
    last: ['Last month', prevKey + '-01', monthEnd(prevKey)],
    fy: ['This financial year', fy, t],
    lastfy: ['Last financial year', lastFy, `${fy.slice(0, 4)}-03-31`]
  };
}

/* table helpers (work on screen and in print) */
const n = (v) => Number(v || 0).toLocaleString('en-IN');
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '—');
const bar = (v, max) => `<div class="bar" style="width:${max ? Math.max(2, (v / max) * 100) : 0}%"></div>`;
const R = 'text-end r';
const table = (head, body, foot = '') => `
  <table class="table table-sm data mb-0">
    <thead><tr>${head}</tr></thead><tbody>${body || `<tr class="empty-row"><td colspan="20">No data for this period.</td></tr>`}</tbody>
    ${foot ? `<tfoot><tr class="table-light fw-semibold">${foot}</tr></tfoot>` : ''}
  </table>`;

function doctorsHtml(r) {
  const rows = r.doctors.filter((d) => d.cases || d.invoiced || d.received || Math.abs(d.balance) > 0.004);
  const sum = (k) => rows.reduce((s, d) => s + d[k], 0);
  return table(
    `<th>Doctor</th><th class="${R}">Cases</th><th class="${R}">Units</th><th class="${R}">Work value</th><th class="${R}">Share</th>
     <th class="${R}">Remakes</th><th class="${R}">Invoiced</th><th class="${R}">Received</th><th class="${R}">Balance now</th>`,
    rows.map((d) => `<tr><td>Dr. ${esc(d.name)}${d.clinic ? ` <span class="text-muted small muted">· ${esc(d.clinic)}</span>` : ''}</td>
      <td class="${R}">${n(d.cases)}</td><td class="${R}">${n(d.units)}</td><td class="${R}">${money(d.value)}</td>
      <td class="${R}">${pct(d.value, r.totals.value)}</td><td class="${R}">${d.remakes || ''}</td>
      <td class="${R}">${money(d.invoiced)}</td><td class="${R}">${money(d.received)}</td>
      <td class="${R} fw-semibold">${money(d.balance)}</td></tr>`).join(''),
    `<td>Total · ${rows.length} doctor(s)</td><td class="${R}">${n(sum('cases'))}</td><td class="${R}">${n(sum('units'))}</td>
     <td class="${R}">${money(sum('value'))}</td><td></td><td class="${R}">${n(sum('remakes'))}</td>
     <td class="${R}">${money(sum('invoiced'))}</td><td class="${R}">${money(sum('received'))}</td><td class="${R}">${money(sum('balance'))}</td>`);
}

function workTypesHtml(r) {
  const max = Math.max(0, ...r.workTypes.map((w) => w.units));
  return table(
    `<th>Work type</th><th class="${R}">Cases</th><th class="${R}">Units</th><th style="width:22%"></th><th class="${R}">Work value</th>
     <th class="${R}">Avg rate / unit</th><th class="${R}">Remake units</th><th class="${R}">Remake %</th>`,
    r.workTypes.map((w) => `<tr><td>${esc(w.name)}</td><td class="${R}">${n(w.cases)}</td><td class="${R}">${n(w.units)}</td>
      <td>${bar(w.units, max)}</td><td class="${R}">${money(w.value)}</td><td class="${R}">${money(w.avg_rate)}</td>
      <td class="${R}">${w.remake_units || ''}</td><td class="${R}">${w.remake_units ? pct(w.remake_units, w.units) : ''}</td></tr>`).join(''),
    `<td>Total</td><td></td><td class="${R}">${n(r.totals.units)}</td><td></td><td class="${R}">${money(r.totals.value)}</td><td colspan="3"></td>`);
}

function trendHtml(t) {
  const max = Math.max(0, ...t.map((m) => m.value));
  const sum = (k) => t.reduce((s, m) => s + m[k], 0);
  return table(
    `<th>Month</th><th class="${R}">Cases</th><th class="${R}">Units</th><th class="${R}">Work value</th><th style="width:25%"></th>
     <th class="${R}">Invoiced</th><th class="${R}">Received</th><th class="${R}">Remakes</th>`,
    t.map((m) => `<tr><td>${fmtMonth(m.month)}</td><td class="${R}">${n(m.cases)}</td><td class="${R}">${n(m.units)}</td>
      <td class="${R}">${money(m.value)}</td><td>${bar(m.value, max)}</td><td class="${R}">${money(m.invoiced)}</td>
      <td class="${R}">${money(m.received)}</td><td class="${R}">${m.remakes || ''}</td></tr>`).join(''),
    `<td>12 months</td><td class="${R}">${n(sum('cases'))}</td><td class="${R}">${n(sum('units'))}</td><td class="${R}">${money(sum('value'))}</td>
     <td></td><td class="${R}">${money(sum('invoiced'))}</td><td class="${R}">${money(sum('received'))}</td><td class="${R}">${n(sum('remakes'))}</td>`);
}

function ageingHtml(b) {
  const rows = b.filter((d) => Math.abs(d.balance) > 0.004 || d.unbilled > 0).sort((x, y) => y.balance - x.balance);
  const sum = (k) => rows.reduce((s, d) => s + d[k], 0);
  const cell = (v) => `<td class="${R}">${v > 0.004 ? money(v) : ''}</td>`;
  return table(
    `<th>Doctor</th><th>Phone</th><th class="${R}">0–30 days</th><th class="${R}">31–60 days</th><th class="${R}">61–90 days</th>
     <th class="${R}">90+ days</th><th class="${R}">Balance</th><th class="${R}">Unbilled work</th><th>Last payment</th>`,
    rows.map((d) => `<tr><td>Dr. ${esc(d.name)}</td><td>${esc(d.phone)}</td>${cell(d.a30)}${cell(d.a60)}${cell(d.a90)}
      <td class="${R} ${d.a90p > 0.004 ? 'text-danger fw-semibold' : ''}">${d.a90p > 0.004 ? money(d.a90p) : ''}</td>
      <td class="${R} fw-semibold">${money(d.balance)}</td>${cell(d.unbilled)}<td>${fmtDate(d.last_payment) || '—'}</td></tr>`).join(''),
    `<td colspan="2">Total · ${rows.length} doctor(s)</td>${cell(sum('a30'))}${cell(sum('a60'))}${cell(sum('a90'))}${cell(sum('a90p'))}
     <td class="${R}">${money(sum('balance'))}</td>${cell(sum('unbilled'))}<td></td>`)
    + `<p class="small text-muted muted mt-2 mb-0">Ageing is as of today and uses unpaid invoice amounts (payments settle the oldest first).
       A negative balance is an advance paid by the doctor.</p>`;
}

function remakesHtml(r) {
  const x = r.remakes;
  const maxR = Math.max(0, ...x.byReason.map((a) => a.n));
  return `
    <p class="mb-2"><b>${x.total}</b> remake(s) out of <b>${x.cases}</b> case(s) — remake rate <b>${pct(x.total, x.cases)}</b>
      · ${x.free} free, ${x.total - x.free} charged</p>
    <h3 class="h6 fw-bold mt-3">By reason</h3>
    ${table(`<th>Reason</th><th class="${R}">Remakes</th><th style="width:35%"></th><th class="${R}">Share</th>`,
      x.byReason.map((a) => `<tr><td>${esc(a.name || '—')}</td><td class="${R}">${a.n}</td><td>${bar(a.n, maxR)}</td>
        <td class="${R}">${pct(a.n, x.total)}</td></tr>`).join(''))}
    <h3 class="h6 fw-bold mt-3">By work type</h3>
    ${table(`<th>Work type</th><th class="${R}">Remakes</th><th class="${R}">Units</th>`,
      x.byWorkType.map((a) => `<tr><td>${esc(a.name)}</td><td class="${R}">${a.n}</td><td class="${R}">${a.units}</td></tr>`).join(''))}
    <h3 class="h6 fw-bold mt-3">By doctor</h3>
    ${table(`<th>Doctor</th><th class="${R}">Remakes</th><th class="${R}">Cases</th><th class="${R}">Remake rate</th>`,
      x.byDoctor.map((a) => `<tr><td>Dr. ${esc(a.name)}</td><td class="${R}">${a.n}</td><td class="${R}">${a.cases}</td>
        <td class="${R}">${pct(a.n, a.cases)}</td></tr>`).join(''))}`;
}

function staffHtml(x) {
  const onTime = x.withDue ? pct(x.onTime, x.withDue) : '—';
  const maxU = Math.max(0, ...x.users.map((u) => u.units));
  return `
    <p class="mb-2">Delivered <b>${x.delivered}</b> case(s) · average <b>${x.avgDays ?? '—'}</b> day(s) from receipt to delivery
      · on time <b>${onTime}</b> (${x.onTime} of ${x.withDue} with a due date)
      · now in production <b>${x.inProduction}</b>, late <b class="text-danger">${x.overdue}</b></p>
    <h3 class="h6 fw-bold mt-3">Units handled per person, by stage</h3>
    ${table(`<th>Person</th>${x.stages.map((st) => `<th class="${R}">${esc(st.name)}</th>`).join('')}
       <th class="${R}">Moves</th><th class="${R}">Units</th><th style="width:18%"></th>`,
      x.users.map((u) => `<tr><td>${esc(u.name)}</td>${x.stages.map((st) => `<td class="${R}">${u.byStage[st.id] || ''}</td>`).join('')}
        <td class="${R}">${n(u.moves)}</td><td class="${R} fw-semibold">${n(u.units)}</td><td>${bar(u.units, maxU)}</td></tr>`).join(''))}
    <p class="small text-muted muted mt-2 mb-0">A "unit" is a tooth / item of the case that was moved into that stage. Moves are counted
      by the date they were made. Give each technician their own login (Staff & Users) to see who did what.</p>`;
}

export default async function reports($page) {
  const P = presets();
  const saved = JSON.parse(sessionStorage.getItem('rptRange') || 'null');
  let tab = sessionStorage.getItem('rptTab') || 'doctors';

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-bar-chart-line me-2 text-primary"></i>Reports</h2>
      <div class="ms-auto d-flex gap-1">
        <button class="btn btn-outline-secondary btn-sm" id="rp-print"><i class="bi bi-printer me-1"></i>Print</button>
        <button class="btn btn-outline-danger btn-sm" id="rp-pdf"><i class="bi bi-file-earmark-pdf me-1"></i>PDF</button>
      </div>
    </div>
    <div class="d-flex gap-2 mb-3 filters flex-wrap align-items-center">
      <div class="btn-group btn-group-sm" id="rp-presets">
        ${Object.entries(P).map(([k, [label]]) => `<button class="btn btn-outline-primary" data-p="${k}">${label}</button>`).join('')}
      </div>
      <input type="date" class="form-control form-control-sm" id="rp-from" value="${saved?.[0] ?? P.month[1]}" style="width:auto">
      <span class="text-muted">to</span>
      <input type="date" class="form-control form-control-sm" id="rp-to" value="${saved?.[1] ?? P.month[2]}" style="width:auto">
    </div>
    <div class="row g-3 mb-3" id="rp-kpis"></div>
    <ul class="nav nav-tabs mb-0">
      ${TABS.map(([k, icon, label]) => `<li class="nav-item"><a class="nav-link" role="button" data-tab="${k}"><i class="bi bi-${icon} me-1"></i>${label}</a></li>`).join('')}
    </ul>
    <div class="card-box border-top-0 rounded-top-0" id="rp-body" style="overflow:auto"></div>`);

  let data = null;
  const range = () => [$('#rp-from').val(), $('#rp-to').val()];
  const subtitle = () => {
    const [f, t] = range();
    return tab === 'trend' ? `12 months ending ${fmtMonth(t.slice(0, 7))}`
      : tab === 'ageing' ? `As of ${fmtDate(today())}` : `${fmtDate(f)} to ${fmtDate(t)}`;
  };
  const sectionHtml = () => ({
    doctors: () => doctorsHtml(data.report),
    worktypes: () => workTypesHtml(data.report),
    trend: () => trendHtml(data.trend),
    ageing: () => ageingHtml(data.balances),
    remakes: () => remakesHtml(data.report),
    staff: () => staffHtml(data.staff)
  })[tab]();

  const draw = () => {
    $page.find('[data-tab]').removeClass('active').filter(`[data-tab=${tab}]`).addClass('active');
    $('#rp-body').html(data ? sectionHtml() : '');
  };

  const load = async () => {
    const [from, to] = range();
    if (!from || !to) return;
    sessionStorage.setItem('rptRange', JSON.stringify([from, to]));
    $('#rp-presets .btn').removeClass('active').filter((_, el) => P[el.dataset.p][1] === from && P[el.dataset.p][2] === to).addClass('active');
    const [report, trend, balances, staff] = await Promise.all([
      api('report', { from, to }), api('monthlyTrend', to.slice(0, 7)), api('balances'), api('staffReport', { from, to })
    ]);
    data = { report, trend, balances, staff };
    const t = report.totals;
    const kpi = (icon, color, v, l) => `<div class="col-6 col-md-4 col-xxl-2"><div class="stat">
      <div class="ic bg-${color}-subtle text-${color}"><i class="bi bi-${icon}"></i></div>
      <div><div class="v">${v}</div><div class="l">${l}</div></div></div></div>`;
    $('#rp-kpis').html(
      kpi('journal-medical', 'primary', n(t.cases), 'Cases')
      + kpi('grid-3x3-gap', 'info', n(t.units), 'Units')
      + kpi('currency-rupee', 'success', money(t.value), 'Work value')
      + kpi('receipt', 'secondary', money(t.invoiced), 'Invoiced')
      + kpi('cash-coin', 'success', money(t.received), 'Received')
      + kpi('wallet2', 'danger', money(t.outstanding), 'Outstanding now'));
    draw();
  };

  const doc = () => {
    const label = TABS.find(([k]) => k === tab)[2];
    return reportDoc(`${label} report`, subtitle(), sectionHtml(), `Report - ${label} - ${range().join(' to ')}`);
  };

  $('#rp-presets').on('click', '.btn', function () {
    const [, f, t] = P[this.dataset.p];
    $('#rp-from').val(f); $('#rp-to').val(t);
    load().catch(toastError);
  });
  $('#rp-from, #rp-to').on('change', () => load().catch(toastError));
  $page.find('[data-tab]').on('click', function () { tab = this.dataset.tab; sessionStorage.setItem('rptTab', tab); draw(); });
  $('#rp-print').on('click', () => data && printDoc(doc()));
  $('#rp-pdf').on('click', async function () {
    if (!data) return;
    $(this).prop('disabled', true);
    try { await pdfDoc(doc()); } catch (e) { toastError(e); } finally { $(this).prop('disabled', false); }
  });

  await load();
}
