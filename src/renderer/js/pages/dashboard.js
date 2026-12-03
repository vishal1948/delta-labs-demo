import { api, esc, money, fmtMonth, thisMonth, seeMoney, teethHtml, toastError, canOpen } from '../core.js';
import { go } from '../app.js';
import { dueBadge, stageBadge, openScan } from '../scan.js';

const $ = window.jQuery;

export default async function dashboard($page) {
  const month = thisMonth();
  const d = await api('dashboard', month);
  const max = Math.max(1, ...d.byWorkType.map((w) => w.qty));
  // `preset`: sessionStorage values the target page reads, so a card opens the list it counts.
  const stat = (icon, color, v, l, page, preset = {}) => `
    <div class="col-md-6 col-xl-3"><div class="stat" ${page && canOpen(page)
      ? `role="button" data-go="${page}" data-preset="${esc(JSON.stringify(preset))}" title="Open"` : ''}>
      <div class="ic bg-${color}-subtle text-${color}"><i class="bi bi-${icon}"></i></div>
      <div><div class="v">${v}</div><div class="l">${l}</div></div></div></div>`;
  const thisMonthCases = { casesMonth: month, casesStatus: '' };

  $page.html(`
    <div class="page-head"><h2>Dashboard <small class="text-muted fs-6">· ${fmtMonth(month)}</small></h2>
      <button class="btn btn-outline-primary btn-sm ms-auto" id="db-scan"><i class="bi bi-qr-code-scan me-1"></i>Scan case <kbd>F4</kbd></button></div>
    <div class="row g-3 mb-4">
      ${stat('exclamation-octagon', 'danger', d.overdue, 'Late (past due date)', 'production', { prodDue: '3' })}
      ${stat('alarm', 'warning', d.dueToday, 'Due today', 'production', { prodDue: '2' })}
      ${stat('calendar-event', 'info', d.dueTomorrow, 'Due tomorrow', 'production', { prodDue: '1' })}
      ${stat('gear-wide-connected', 'primary', d.inProduction, 'In production', 'production', { prodDue: '' })}
    </div>
    <div class="row g-3 mb-4">
      ${stat('journal-medical', 'primary', d.monthCases, 'Cases this month', 'cases', thisMonthCases)}
      ${stat('grid-3x3-gap', 'info', d.monthTeeth, 'Units this month', 'cases', thisMonthCases)}
      ${!seeMoney() ? '' : stat('currency-rupee', 'success', money(d.monthAmount), 'Work value this month', 'reports')}
      ${stat('arrow-repeat', 'info', d.monthRemakes, 'Remakes this month', 'remakes', { rmTab: 'list' })}
    </div>
    ${!seeMoney() ? '' : `<div class="row g-3 mb-4">
      ${stat('wallet2', 'danger', money(d.outstanding), 'Total outstanding', 'payments', { payTab: 'balances' })}
      ${stat('cash-coin', 'success', money(d.monthReceived), 'Received this month', 'payments', { payTab: 'list' })}
      ${stat('receipt', 'secondary', money(d.unbilled), 'Delivered, not invoiced', 'invoices')}
      ${stat('hourglass-split', 'warning', d.pending, 'Not yet delivered', 'cases', { casesMonth: '', casesStatus: 'pending' })}
    </div>`}
    <div class="row g-3">
      <div class="col-xl-7"><div class="card-box h-100">
        <h6 class="fw-bold mb-3"><i class="bi bi-alarm text-danger me-1"></i>Late & due by tomorrow</h6>
        ${d.lateList.length ? `<div class="table-responsive"><table class="table table-sm data mb-0">
          <thead><tr><th>Model</th><th>Patient</th><th>Doctor</th><th>Work</th><th>Stage</th><th>Due</th></tr></thead><tbody>
          ${d.lateList.map((c) => `<tr><td class="fw-bold">${c.model_no} <span class="text-muted small fw-normal">${c.month_key.slice(5)}/${c.month_key.slice(2, 4)}</span></td>
            <td>${esc(c.patient_name)}</td><td>Dr. ${esc(c.doctor_name)}</td>
            <td class="small">${c.items.map((i) => `${esc(i.work_type)} ${teethHtml(i.teeth)}`).join('<br>')}</td>
            <td>${stageBadge(c)}</td><td>${dueBadge(c)}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="text-muted mb-0">Nothing late or due by tomorrow. 👍</p>'}
      </div></div>
      <div class="col-xl-5"><div class="card-box h-100">
        <h6 class="fw-bold mb-3">Units by work type · ${fmtMonth(month)}</h6>
        ${d.byWorkType.length ? d.byWorkType.map((w) => `
          <div class="d-flex align-items-center gap-3 mb-2">
            <div style="width:160px" class="small">${esc(w.name)}</div>
            <div class="progress flex-grow-1" style="height:18px">
              <div class="progress-bar" style="width:${(w.qty / max) * 100}%">${w.qty}</div></div>
          </div>`).join('') : '<p class="text-muted mb-0">No cases recorded this month yet.</p>'}
      </div></div>
    </div>`);

  $page.find('[data-go]').on('click', function () {
    for (const [k, v] of Object.entries(JSON.parse(this.dataset.preset || '{}'))) sessionStorage.setItem(k, v);
    go(this.dataset.go);
  });
  $page.find('#db-scan').on('click', () => { try { openScan(); } catch (e) { toastError(e); } });
}
