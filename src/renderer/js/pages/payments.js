import {
  api, esc, money, fmtDate, today, openModal, confirmBox, toast, toastError, emptyRow, can, formData,
  fyStart, monthStart
} from '../core.js';
import { ledgerDoc, docButtons, wireDocButtons } from '../docs.js';

const $ = window.jQuery;
export const PAY_MODES = ['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Card', 'Other'];

const balClass = (v) => (v > 0.004 ? 'text-danger' : v < -0.004 ? 'text-success' : 'text-muted');

export default async function payments($page) {
  const doctors = await api('listDoctors');
  const tab = sessionStorage.getItem('payTab') || 'balances';

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-wallet2 me-2 text-primary"></i>Payments & Balances</h2>
      ${can('payments.edit') ? '<button class="btn btn-primary btn-sm ms-auto" id="pay-add"><i class="bi bi-plus-lg me-1"></i>Receive payment</button>' : ''}
    </div>
    <ul class="nav nav-tabs mb-3">
      <li class="nav-item"><a class="nav-link" role="button" data-tab="balances"><i class="bi bi-people me-1"></i>Doctor balances</a></li>
      <li class="nav-item"><a class="nav-link" role="button" data-tab="list"><i class="bi bi-cash-stack me-1"></i>Payments received</a></li>
    </ul>

    <div data-pane="balances">
      <div class="d-flex gap-2 mb-3 filters">
        <input class="form-control form-control-sm" id="b-search" style="width:260px" placeholder="Search doctor…">
        <div class="form-check form-switch align-self-center ms-2">
          <input class="form-check-input" type="checkbox" id="b-due" checked><label class="form-check-label small" for="b-due">Only with balance</label></div>
      </div>
      <div class="table-wrap">
        <table class="table table-sm data">
          <thead><tr><th>Doctor</th><th>Phone</th><th class="text-end">Opening</th><th class="text-end">Billed</th>
            <th class="text-end">Received</th><th class="text-end">Balance</th><th class="text-end" title="Delivered work not yet invoiced">Unbilled work</th>
            <th>Last payment</th><th>Actions</th></tr></thead>
          <tbody id="b-body"></tbody><tfoot id="b-foot"></tfoot>
        </table>
      </div>
    </div>

    <div data-pane="list">
      <div class="d-flex gap-2 mb-3 filters flex-wrap">
        <input type="date" class="form-control form-control-sm" id="p-from" value="${monthStart()}" style="width:auto">
        <input type="date" class="form-control form-control-sm" id="p-to" value="${today()}" style="width:auto">
        <select class="form-select form-select-sm" id="p-doctor" style="width:220px">
          <option value="">All doctors</option>
          ${doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap">
        <table class="table table-sm data">
          <thead><tr><th>Date</th><th>Doctor</th><th>Mode</th><th>Reference</th><th>Notes</th>
            <th class="text-end">Amount</th><th>Actions</th></tr></thead>
          <tbody id="p-body"></tbody><tfoot id="p-foot"></tfoot>
        </table>
      </div>
    </div>`);

  /* ---- balances ---- */
  let bal = [];
  const drawBal = () => {
    const q = $('#b-search').val().toLowerCase();
    const onlyDue = $('#b-due').prop('checked');
    const list = bal.filter((b) => `${b.name} ${b.clinic}`.toLowerCase().includes(q)
      && (!onlyDue || Math.abs(b.balance) > 0.004 || b.unbilled > 0));
    $('#b-body').html(list.length ? list.map((b) => `
      <tr data-id="${b.id}">
        <td class="fw-semibold">Dr. ${esc(b.name)}${b.clinic ? `<div class="small text-muted">${esc(b.clinic)}</div>` : ''}</td>
        <td>${esc(b.phone)}</td>
        <td class="text-end">${b.opening_balance ? money(b.opening_balance) : '—'}</td>
        <td class="text-end">${money(b.invoiced)}</td>
        <td class="text-end">${money(b.received)}</td>
        <td class="text-end fw-bold ${balClass(b.balance)}">${money(b.balance)}</td>
        <td class="text-end">${b.unbilled ? money(b.unbilled) : '—'}</td>
        <td>${fmtDate(b.last_payment) || '—'}</td>
        <td class="actions">
          ${can('payments.edit') ? '<button class="btn btn-outline-primary btn-sm act-pay"><i class="bi bi-plus-lg"></i> Payment</button>' : ''}
          <button class="btn btn-outline-secondary btn-sm act-ledger"><i class="bi bi-journal-text"></i> Ledger</button>
        </td>
      </tr>`).join('') : emptyRow(9, onlyDue ? 'No doctor has a balance. 🎉' : 'No doctors.'));
    const sum = (k) => list.reduce((s, b) => s + b[k], 0);
    $('#b-foot').html(list.length ? `<tr class="table-light fw-semibold"><td colspan="3">${list.length} doctor(s)</td>
      <td class="text-end">${money(sum('invoiced'))}</td><td class="text-end">${money(sum('received'))}</td>
      <td class="text-end ${balClass(sum('balance'))}">${money(sum('balance'))}</td><td class="text-end">${money(sum('unbilled'))}</td>
      <td colspan="2"></td></tr>` : '');
  };
  const loadBal = async () => { bal = await api('balances'); drawBal(); };

  /* ---- payments list ---- */
  let pays = [];
  const loadPays = async () => {
    pays = await api('listPayments', {
      from: $('#p-from').val() || null, to: $('#p-to').val() || null, doctorId: Number($('#p-doctor').val()) || null
    });
    $('#p-body').html(pays.length ? pays.map((p) => `
      <tr data-id="${p.id}">
        <td>${fmtDate(p.pay_date)}</td><td>Dr. ${esc(p.doctor_name)}</td>
        <td><span class="badge text-bg-light border">${esc(p.mode)}</span></td>
        <td>${esc(p.reference)}</td><td class="small">${esc(p.notes)}</td>
        <td class="text-end fw-semibold">${money(p.amount)}</td>
        <td class="actions">${can('payments.edit') ? '<button class="btn btn-outline-primary btn-sm act-edit"><i class="bi bi-pencil"></i></button>' : ''}
          ${can('payments.delete') ? '<button class="btn btn-outline-danger btn-sm act-del"><i class="bi bi-trash"></i></button>' : ''}</td>
      </tr>`).join('') : emptyRow(7, 'No payments in this period.'));
    $('#p-foot').html(pays.length ? `<tr class="table-light fw-semibold"><td colspan="5">${pays.length} payment(s)</td>
      <td class="text-end">${money(pays.reduce((s, p) => s + p.amount, 0))}</td><td></td></tr>` : '');
  };

  const reload = () => Promise.all([loadBal(), loadPays()]).catch(toastError);
  const showTab = (t) => {
    sessionStorage.setItem('payTab', t);
    $page.find('[data-tab]').removeClass('active').filter(`[data-tab=${t}]`).addClass('active');
    $page.find('[data-pane]').addClass('d-none').filter(`[data-pane=${t}]`).removeClass('d-none');
  };
  $page.find('[data-tab]').on('click', function () { showTab(this.dataset.tab); });
  showTab(tab);

  $('#b-search').on('input', drawBal);
  $('#b-due').on('change', drawBal);
  $('#p-from, #p-to, #p-doctor').on('change', () => loadPays().catch(toastError));
  $('#pay-add').on('click', () => paymentForm({ doctors, onSaved: reload }));

  $('#b-body')
    .on('click', '.act-pay', function () { paymentForm({ doctors, doctorId: $(this).closest('tr').data('id'), onSaved: reload }); })
    .on('click', '.act-ledger', function () { openLedger($(this).closest('tr').data('id')).catch(toastError); });
  $('#p-body')
    .on('click', '.act-edit', function () {
      paymentForm({ p: pays.find((x) => x.id === $(this).closest('tr').data('id')), doctors, onSaved: reload });
    })
    .on('click', '.act-del', async function () {
      const p = pays.find((x) => x.id === $(this).closest('tr').data('id'));
      if (!(await confirmBox(`Delete payment of <b>${money(p.amount)}</b> from Dr. ${esc(p.doctor_name)} (${fmtDate(p.pay_date)})?`))) return;
      try { await api('deletePayment', p.id); toast('Payment deleted'); await reload(); } catch (e) { toastError(e); }
    });

  await reload();
}

/** Add / edit a payment. */
export async function paymentForm({ p = {}, doctors, doctorId, amount, onSaved }) {
  doctors ??= await api('listDoctors');
  const selId = p.doctor_id ?? doctorId;
  const { $m } = openModal({
    title: p.id ? 'Edit payment' : 'Receive payment', guard: true,
    body: `
      <div class="row g-3">
        <div class="col-12"><label class="form-label">Doctor *</label>
          <select class="form-select" name="doctor_id" required>
            <option value="">Select doctor…</option>
            ${doctors.map((d) => `<option value="${d.id}" ${d.id === selId ? 'selected' : ''}>Dr. ${esc(d.name)}${d.clinic ? ' — ' + esc(d.clinic) : ''}</option>`).join('')}
          </select>
          <div class="form-text" id="pf-bal"></div></div>
        <div class="col-6"><label class="form-label">Date *</label>
          <input type="date" class="form-control" name="pay_date" value="${p.pay_date ?? today()}" required></div>
        <div class="col-6"><label class="form-label">Amount (₹) *</label>
          <input type="number" min="0.01" step="0.01" class="form-control fw-bold" name="amount" value="${p.amount ?? amount ?? ''}" required></div>
        <div class="col-6"><label class="form-label">Mode</label>
          <select class="form-select" name="mode">${PAY_MODES.map((m) => `<option ${m === (p.mode ?? 'Cash') ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        <div class="col-6"><label class="form-label">Reference</label>
          <input class="form-control" name="reference" value="${esc(p.reference)}" placeholder="UTR / cheque no."></div>
        <div class="col-12"><label class="form-label">Notes</label>
          <input class="form-control" name="notes" value="${esc(p.notes)}"></div>
      </div>`,
    submitText: 'Save payment',
    onSubmit: async ($m) => {
      await api('savePayment', { id: p.id, ...formData($m) });
      toast('Payment saved');
      await onSaved?.();
    }
  });
  const showBal = async () => {
    const id = Number($m.find('[name=doctor_id]').val());
    if (!id) return $m.find('#pf-bal').text('');
    const l = await api('ledger', { doctorId: id });
    $m.find('#pf-bal').html(`Current balance: <b class="${balClass(l.closing)}">${money(l.closing)}</b>`);
  };
  $m.find('[name=doctor_id]').on('change', () => showBal().catch(toastError));
  showBal().catch(toastError);
}

/** Statement of account for one doctor, with Print / PDF / WhatsApp. */
export async function openLedger(doctorId) {
  let led = await api('ledger', { doctorId, from: fyStart(), to: today() });
  const { $m } = openModal({
    title: `Ledger · Dr. ${esc(led.doctor.name)}`, size: 'modal-xl', footer: false,
    body: `
      <div class="d-flex gap-2 align-items-center mb-3 flex-wrap">
        <input type="date" class="form-control form-control-sm" id="l-from" value="${fyStart()}" style="width:auto">
        <span class="text-muted">to</span>
        <input type="date" class="form-control form-control-sm" id="l-to" value="${today()}" style="width:auto">
        <button type="button" class="btn btn-light btn-sm" id="l-all">All time</button>
        <div class="ms-auto d-flex gap-1">${docButtons()}</div>
      </div>
      <div class="table-wrap" style="max-height:60vh">
        <table class="table table-sm data">
          <thead><tr><th>Date</th><th>Particulars</th><th>Reference</th><th class="text-end">Debit (billed)</th>
            <th class="text-end">Credit (received)</th><th class="text-end">Balance</th></tr></thead>
          <tbody id="l-body"></tbody><tfoot id="l-foot"></tfoot>
        </table>
      </div>`
  });
  const draw = () => {
    $m.find('#l-body').html(`<tr class="table-light"><td></td><td colspan="4"><b>Opening balance</b></td>
        <td class="text-end fw-bold">${money(led.opening)}</td></tr>` + led.rows.map((r) => `
      <tr><td>${fmtDate(r.date)}</td>
        <td>${r.type === 'Invoice' ? '<i class="bi bi-receipt text-primary me-1"></i>' : '<i class="bi bi-cash text-success me-1"></i>'}${r.type}
          ${r.note ? `<span class="small text-muted">· ${esc(r.note)}</span>` : ''}</td>
        <td>${esc(r.ref)}</td><td class="text-end">${r.debit ? money(r.debit) : ''}</td>
        <td class="text-end">${r.credit ? money(r.credit) : ''}</td><td class="text-end">${money(r.balance)}</td></tr>`).join(''));
    $m.find('#l-foot').html(`<tr class="table-light fw-semibold"><td colspan="3" class="text-end">Totals / closing balance</td>
      <td class="text-end">${money(led.debit)}</td><td class="text-end">${money(led.credit)}</td>
      <td class="text-end ${balClass(led.closing)}">${money(led.closing)}</td></tr>`);
  };
  const reload = async () => {
    led = await api('ledger', { doctorId, from: $m.find('#l-from').val() || null, to: $m.find('#l-to').val() || null });
    draw();
  };
  $m.find('#l-from, #l-to').on('change', () => reload().catch(toastError));
  $m.find('#l-all').on('click', () => { $m.find('#l-from, #l-to').val(''); reload().catch(toastError); });
  wireDocButtons($m, () => ledgerDoc(led));
  draw();
}
