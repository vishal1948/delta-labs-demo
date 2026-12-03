import {
  api, esc, money, fmtDate, fmtMonth, thisMonth, today, openModal, toast, toastError,
  emptyRow, can, teethHtml, askPassword, monthNav, wireMonthNav
} from '../core.js';
import { challanDoc, docButtons, wireDocButtons, printDoc } from '../docs.js';
import { stageBadge } from '../scan.js';

const $ = window.jQuery;

/** Ask for the admin's password, then open the edit form. */
async function editChallan(id, doctors, onSaved) {
  const ch = await api('getChallan', id);
  const pw = await askPassword(`edit challan <b>${esc(ch.challan_no)}</b>`,
    (p) => api('checkPassword', p).then(() => p));
  if (pw) await challanForm(doctors, onSaved, ch, pw);
}

export default async function challans($page) {
  const doctors = await api('listDoctors');

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-truck me-2 text-primary"></i>Delivery Challans <small class="text-muted fs-6" id="ch-title"></small></h2>
      ${can('challans.edit') ? '<button class="btn btn-primary btn-sm ms-auto" id="ch-add"><i class="bi bi-plus-lg me-1"></i>New challan</button>' : ''}
    </div>
    <div class="d-flex gap-2 mb-3 filters flex-wrap">
      ${monthNav('challansMonth')}
      <select class="form-select form-select-sm" id="f-doctor" style="width:220px">
        <option value="">All doctors</option>
        ${doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}</option>`).join('')}
      </select>
    </div>
    <div class="table-wrap">
      <table class="table table-sm data">
        <thead><tr><th>Challan No.</th><th>Date</th><th>Dr. Name</th><th>Clinic</th>
          <th class="text-center">Cases</th><th class="text-center">Tooth Qty</th><th class="text-end">Amount</th><th>Actions</th></tr></thead>
        <tbody id="ch-body"></tbody>
      </table>
    </div>
    ${can('challans.edit') || can('challans.delete') ? '<p class="small text-muted mt-2 mb-0"><i class="bi bi-shield-lock me-1"></i>Editing or deleting a challan asks for your password.</p>' : ''}`);

  let rows = [];
  const load = async () => {
    const month = $('#f-month').val();
    $('#ch-title').text(month ? `· ${fmtMonth(month)}` : '· All months');
    rows = await api('listChallans', { month: month || null, doctorId: Number($('#f-doctor').val()) || null });
    $('#ch-body').html(rows.length ? rows.map((r) => `
      <tr data-id="${r.id}">
        <td class="fw-bold">${esc(r.challan_no)}</td><td>${fmtDate(r.challan_date)}</td>
        <td>Dr. ${esc(r.doctor_name)}</td><td>${esc(r.clinic)}</td>
        <td class="text-center">${r.case_count}</td><td class="text-center">${r.tooth_qty}</td>
        <td class="text-end">${money(r.total)}</td>
        <td class="actions">
          <button class="btn btn-outline-secondary btn-sm act-view"><i class="bi bi-eye"></i> View</button>
          ${docButtons()}
          ${can('challans.edit') ? '<button class="btn btn-outline-primary btn-sm act-edit" title="Edit"><i class="bi bi-pencil"></i></button>' : ''}
          ${can('challans.delete') ? '<button class="btn btn-outline-danger btn-sm act-del" title="Delete"><i class="bi bi-trash"></i></button>' : ''}
        </td>
      </tr>`).join('') : emptyRow(8, 'No challans for this filter.'));
  };

  wireMonthNav($page, 'challansMonth', () => load().catch(toastError));
  $('#f-doctor').on('change', () => load().catch(toastError));
  $('#ch-add').on('click', () => challanForm(doctors, load).catch(toastError));

  const rowId = (el) => $(el).closest('tr').data('id');
  wireDocButtons($('#ch-body'), async (el) => challanDoc(await api('getChallan', rowId(el))));
  $('#ch-body')
    .on('click', '.act-view', async function () {
      try { viewChallan(await api('getChallan', rowId(this)), doctors, load); } catch (e) { toastError(e); }
    })
    .on('click', '.act-edit', function () { editChallan(rowId(this), doctors, load).catch(toastError); })
    .on('click', '.act-del', async function () {
      const r = rows.find((x) => x.id === rowId(this));
      const ok = await askPassword(`delete challan <b>${esc(r.challan_no)}</b>.<br>
        <span class="text-muted">Its ${r.case_count} case(s) go back to pending.</span>`,
      (pw) => api('deleteChallan', { id: r.id, password: pw }));
      if (!ok) return;
      toast('Challan deleted');
      await load().catch(toastError);
    });

  await load();
}

/**
 * New challan, or (with `ch` and the already-checked `password`) edit an existing one.
 * When editing, the challan's cases are listed first (ticked; invoiced ones are locked) followed by the doctor's pending cases.
 */
async function challanForm(doctors, onSaved, ch = null, password = null) {
  const editing = Boolean(ch);
  const nextNo = editing ? ch.challan_no : await api('peekChallanNo');
  const { $m } = openModal({
    title: editing ? `Edit challan ${esc(ch.challan_no)}` : 'New delivery challan', size: 'modal-xl', guard: true,
    submitText: editing ? 'Save changes' : 'Create & Print',
    body: `
      <div class="row g-3 mb-3">
        <div class="col-md-3"><label class="form-label">Challan No.</label>
          <input class="form-control fw-bold text-primary" name="challan_no" value="${esc(nextNo)}"
            ${editing ? 'required' : 'readonly tabindex="-1"'}></div>
        <div class="col-md-3"><label class="form-label">Challan / delivery date *</label>
          <input type="date" class="form-control" name="date" value="${editing ? ch.challan_date : today()}" required></div>
        <div class="col-md-6"><label class="form-label">Doctor *</label>
          <select class="form-select" name="doctor" ${editing ? 'disabled' : ''}>
            <option value="">Select doctor…</option>
            ${doctors.map((d) => `<option value="${d.id}" ${editing && d.id === ch.doctor_id ? 'selected' : ''}>Dr. ${esc(d.name)}${d.clinic ? ' — ' + esc(d.clinic) : ''}</option>`).join('')}
          </select></div>
      </div>
      <div class="table-wrap" style="max-height:50vh">
        <table class="table table-sm data">
          <thead><tr><th style="width:36px"><input type="checkbox" class="form-check-input" id="chk-all"></th>
            <th>Date</th><th class="text-center">Model No.</th><th>Patient</th><th>Work / Teeth</th>
            <th class="text-center">Qty</th><th class="text-end">Amount</th></tr></thead>
          <tbody id="pend-body">${emptyRow(7, 'Select a doctor to see pending cases.')}</tbody>
        </table>
      </div>
      <div class="text-end mt-2">Selected: <b id="sel-count">0</b> case(s) · <b id="sel-amt">₹0.00</b></div>`,
    onSubmit: async ($m) => {
      const caseIds = $m.find('.chk:checked').toArray().map((el) => Number(el.value));
      const date = $m.find('[name=date]').val();
      const saved = editing
        ? await api('updateChallan', { id: ch.id, challan_no: $m.find('[name=challan_no]').val(), date, caseIds, password })
        : await api('createChallan', { doctorId: Number($m.find('[name=doctor]').val()), date, caseIds });
      toast(`Challan ${saved.challan_no} ${editing ? 'updated' : 'created'}`);
      await onSaved();
      if (editing) setTimeout(() => viewChallan(saved, doctors, onSaved), 350);
      else printDoc(challanDoc(saved));
    }
  });

  let list = [];
  const sumSel = () => {
    const sel = $m.find('.chk:checked').toArray().map((el) => list.find((p) => p.id === Number(el.value)));
    $m.find('#sel-count').text(sel.length);
    $m.find('#sel-amt').text(money(sel.reduce((s, c) => s + c.total, 0)));
  };
  const caseRow = (c, checked, onThis) => {
    const locked = onThis && c.invoice_id;
    return `
      <tr class="${onThis ? 'table-primary' : ''}"><td><input type="checkbox" class="form-check-input chk" value="${c.id}"
          ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}></td>
        <td>${fmtDate(c.case_date)}</td><td class="text-center fw-bold">${c.model_no}</td>
        <td>${esc(c.patient_name)} ${onThis ? '' : stageBadge(c)}
          ${locked ? `<span class="badge text-bg-secondary" title="Remove it from the invoice first"><i class="bi bi-lock me-1"></i>Invoiced ${esc(c.invoice_no)}</span>` : ''}</td>
        <td>${c.items.map((i) => `<div class="sub-line">${esc(i.work_type)} ${teethHtml(i.teeth)}</div>`).join('')}</td>
        <td class="text-center">${c.tooth_qty}</td><td class="text-end">${money(c.total)}</td></tr>`;
  };

  const loadCases = async (doctorId) => {
    if (!doctorId) { list = []; $m.find('#pend-body').html(emptyRow(7, 'Select a doctor to see pending cases.')); sumSel(); return; }
    const pending = await api('listCases', { doctorId, status: 'pending' });
    if (editing) {
      list = [...ch.cases, ...pending];
      $m.find('#pend-body').html(ch.cases.map((c) => caseRow(c, true, true)).join('')
        + pending.map((c) => caseRow(c, false, false)).join(''));
      $m.find('#chk-all').prop('checked', !pending.length);
    } else {
      list = pending;
      $m.find('#pend-body').html(pending.length ? pending.map((c) => caseRow(c, true, false)).join('')
        : emptyRow(7, 'No pending cases for this doctor.'));
      $m.find('#chk-all').prop('checked', true);
    }
    sumSel();
  };

  $m.find('[name=doctor]').on('change', function () { loadCases(Number(this.value)).catch(toastError); });
  // "All" never unticks invoiced (locked) cases
  $m.on('change', '#chk-all', function () { $m.find('.chk:not(:disabled)').prop('checked', this.checked); sumSel(); });
  $m.on('change', '.chk', sumSel);
  if (editing) await loadCases(ch.doctor_id);
}

function viewChallan(ch, doctors, onChange) {
  const doc = challanDoc(ch);
  const { $m, close } = openModal({ title: `Challan ${esc(ch.challan_no)}`, size: 'modal-xl', body: doc.html, submitText: 'Print',
    onSubmit: () => printDoc(doc),
    onShown: ($m) => {
      $m.find('.modal-footer').prepend(`<div class="me-auto doc-btns">${docButtons('')}
        ${can('challans.edit') ? '<button type="button" class="btn btn-outline-primary ms-2" id="ch-edit"><i class="bi bi-pencil me-1"></i>Edit</button>' : ''}</div>`);
      $m.find('#ch-edit').on('click', async () => {
        close();
        try { await editChallan(ch.id, doctors, onChange); } catch (e) { toastError(e); }
      });
    } });
  wireDocButtons($m, () => doc);
}
