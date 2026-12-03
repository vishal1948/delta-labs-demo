import {
  api, esc, money, fmtDate, today, toastError, emptyRow, can, teethHtml, debounce, fyStart
} from '../core.js';
import { caseForm, warrantyBadge } from './cases.js';
import { warrantyText } from './worktypes.js';

const $ = window.jQuery;

export default async function remakes($page) {
  const doctors = await api('listDoctors');
  const tab = sessionStorage.getItem('rmTab') || 'list';
  const doctorOpts = `<option value="">All doctors</option>` +
    doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}</option>`).join('');

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-arrow-repeat me-2 text-primary"></i>Remakes & Warranty</h2>
    </div>
    <ul class="nav nav-tabs mb-3">
      <li class="nav-item"><a class="nav-link" role="button" data-tab="list"><i class="bi bi-arrow-repeat me-1"></i>Remakes</a></li>
      <li class="nav-item"><a class="nav-link" role="button" data-tab="warranty"><i class="bi bi-shield-check me-1"></i>Warranty check</a></li>
    </ul>

    <div data-pane="list">
      <div class="d-flex gap-2 mb-3 filters flex-wrap align-items-center">
        <input type="date" class="form-control form-control-sm" id="r-from" value="${fyStart()}" style="width:auto">
        <span class="text-muted">to</span>
        <input type="date" class="form-control form-control-sm" id="r-to" value="${today()}" style="width:auto">
        <select class="form-select form-select-sm" id="r-doctor" style="width:220px">${doctorOpts}</select>
        <span class="ms-auto small text-muted" id="r-summary"></span>
      </div>
      <div class="table-wrap">
        <table class="table table-sm data">
          <thead><tr><th>Date</th><th class="text-center">Model No.</th><th>Dr. Name</th><th>Patient</th><th>Work / Teeth</th>
            <th>Reason</th><th>Original case</th><th>Charge</th><th class="text-end">Amount</th><th>Actions</th></tr></thead>
          <tbody id="r-body"></tbody>
        </table>
      </div>
      <p class="small text-muted mt-2 mb-0"><i class="bi bi-info-circle me-1"></i>To record a remake, open <b>Cases</b> (or Warranty check) and click
        <i class="bi bi-arrow-repeat"></i> on the original case.</p>
    </div>

    <div data-pane="warranty">
      <div class="d-flex gap-2 mb-3 filters flex-wrap">
        <input class="form-control form-control-sm" id="w-search" style="width:280px" placeholder="Search patient, doctor or model no…">
        <select class="form-select form-select-sm" id="w-doctor" style="width:220px">${doctorOpts}</select>
        <select class="form-select form-select-sm" id="w-status" style="width:170px">
          <option value="">All</option><option value="in">In warranty</option><option value="out">Expired / none</option>
        </select>
      </div>
      <div class="table-wrap">
        <table class="table table-sm data">
          <thead><tr><th>Delivered</th><th class="text-center">Model No.</th><th>Dr. Name</th><th>Patient</th><th>Work Type</th>
            <th>Tooth No.</th><th class="text-center">Warranty</th><th>Status</th><th class="text-center">Remakes</th><th>Actions</th></tr></thead>
          <tbody id="w-body"></tbody>
        </table>
      </div>
      <p class="small text-muted mt-2 mb-0">Warranty = work type's warranty months (set in <b>Work Types</b>) counted from the delivery date. Showing latest 300 items.</p>
    </div>`);

  /* ---- remakes list ---- */
  const loadList = async () => {
    const rows = await api('listRemakes', {
      from: $('#r-from').val() || null, to: $('#r-to').val() || null, doctorId: Number($('#r-doctor').val()) || null
    });
    const free = rows.filter((r) => r.remake_free).length;
    $('#r-summary').text(rows.length ? `${rows.length} remake(s) · ${free} free · ${rows.length - free} charged` : '');
    $('#r-body').html(rows.length ? rows.map((c) => `
      <tr data-id="${c.id}">
        <td>${fmtDate(c.case_date)}</td><td class="text-center fw-bold">${c.model_no}</td>
        <td>Dr. ${esc(c.doctor_name)}</td><td>${esc(c.patient_name)}</td>
        <td>${c.items.map((i) => `<div class="sub-line">${esc(i.work_type)} ${teethHtml(i.teeth)}</div>`).join('')}</td>
        <td>${esc(c.remake_reason)}</td>
        <td>Model <b>${c.remake_of_model ?? '?'}</b> <span class="text-muted small">${fmtDate(c.remake_of_date)}</span></td>
        <td>${c.remake_free ? '<span class="badge text-bg-success">Free</span>' : '<span class="badge text-bg-warning">Charged</span>'}</td>
        <td class="text-end">${money(c.total)}</td>
        <td class="actions">${can('cases.edit') && !c.invoice_id
          ? '<button class="btn btn-outline-primary btn-sm act-edit" title="Edit"><i class="bi bi-pencil"></i></button>' : ''}</td>
      </tr>`).join('') : emptyRow(10, 'No remakes in this period. 👍'));
  };

  /* ---- warranty lookup ---- */
  const loadW = async () => {
    let rows = await api('warrantyLookup', { search: $('#w-search').val(), doctorId: Number($('#w-doctor').val()) || null });
    const on = today();
    rows = rows.map((r) => ({ ...r, in_warranty: Boolean(r.warranty_till && r.warranty_till >= on) }));
    const st = $('#w-status').val();
    if (st) rows = rows.filter((r) => (st === 'in' ? r.in_warranty : !r.in_warranty));
    $('#w-body').html(rows.length ? rows.map((r) => `
      <tr data-case="${r.case_id}">
        <td>${fmtDate(r.delivery_date)}</td><td class="text-center fw-bold">${r.model_no}</td>
        <td>Dr. ${esc(r.doctor_name)}</td><td>${esc(r.patient_name)}</td><td>${esc(r.work_type)}</td>
        <td>${teethHtml(r.teeth)}</td>
        <td class="text-center">${r.warranty_months ? warrantyText(r.warranty_months) : '—'}</td>
        <td>${warrantyBadge(r)}</td>
        <td class="text-center">${r.remake_count || ''}</td>
        <td class="actions">${can('cases.edit') ? '<button class="btn btn-outline-info btn-sm act-remake"><i class="bi bi-arrow-repeat"></i> Remake</button>' : ''}</td>
      </tr>`).join('') : emptyRow(10, 'No delivered work found.'));
  };

  const showTab = (t) => {
    sessionStorage.setItem('rmTab', t);
    $page.find('[data-tab]').removeClass('active').filter(`[data-tab=${t}]`).addClass('active');
    $page.find('[data-pane]').addClass('d-none').filter(`[data-pane=${t}]`).removeClass('d-none');
  };
  $page.find('[data-tab]').on('click', function () { showTab(this.dataset.tab); });
  showTab(tab);

  const reload = () => Promise.all([loadList(), loadW()]).catch(toastError);
  $('#r-from, #r-to, #r-doctor').on('change', () => loadList().catch(toastError));
  $('#w-doctor, #w-status').on('change', () => loadW().catch(toastError));
  $('#w-search').on('input', debounce(() => loadW().catch(toastError)));

  $('#r-body').on('click', '.act-edit', async function () {
    try { await caseForm({ c: await api('getCase', $(this).closest('tr').data('id')), onSaved: reload }); } catch (e) { toastError(e); }
  });
  $('#w-body').on('click', '.act-remake', async function () {
    try { await caseForm({ remake: await api('caseWarranty', $(this).closest('tr').data('case')), onSaved: reload }); } catch (e) { toastError(e); }
  });

  await reload();
}
