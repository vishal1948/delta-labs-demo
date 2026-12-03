import {
  api, esc, fmtDate, fmtMonth, thisMonth, today, openModal, confirmBox, toast, toastError,
  emptyRow, can, teethHtml, debounce, monthNav, wireMonthNav
} from '../core.js';
import { dueInfo, dueBadge, stageBadge, printSlips, openHistory, defaultDue } from '../scan.js';
import { toothChart, wtColor } from '../tooth-chart.js';

const $ = window.jQuery;
const sortTeeth = (set) => [...set].sort();

export default async function cases($page) {
  const [doctors, workTypes] = await Promise.all([api('listDoctors'), api('listWorkTypes')]);

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-journal-medical me-2 text-primary"></i>Cases <small class="text-muted fs-6" id="cs-title"></small></h2>
      ${can('cases.edit') ? '<button class="btn btn-primary btn-sm ms-auto" id="cs-add"><i class="bi bi-plus-lg me-1"></i>New case <kbd class="ms-1">F2</kbd></button>' : ''}
    </div>
    <div class="d-flex gap-2 mb-3 filters flex-wrap">
      ${monthNav('casesMonth')}
      <select class="form-select form-select-sm" id="f-doctor" style="width:220px">
        <option value="">All doctors</option>
        ${doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}</option>`).join('')}
      </select>
      <select class="form-select form-select-sm" id="f-status" style="width:150px">
        <option value="">All status</option><option value="pending">Pending delivery</option><option value="delivered">Delivered</option>
      </select>
      <input class="form-control form-control-sm" id="f-search" style="width:240px" placeholder="Search patient, doctor, challan, model no…">
    </div>
    <div class="table-wrap">
      <table class="table table-sm data">
        <thead><tr>
          <th>Date</th><th class="text-center">Model No.</th><th>Tooth No.</th><th>Work Type</th><th class="text-center">Tooth Qty</th>
          <th>Dr. Name</th><th>Patient Name</th><th>Stage / Due</th><th>Delivery Challan No. / Date</th><th>Delivery Date</th>
          <th>Actions</th>
        </tr></thead>
        <tbody id="cs-body"></tbody>
        <tfoot id="cs-foot"></tfoot>
      </table>
    </div>`);

  // Status handed over by a Dashboard card (e.g. "Not yet delivered")
  const preStatus = sessionStorage.getItem('casesStatus');
  if (preStatus !== null) { $('#f-status').val(preStatus); sessionStorage.removeItem('casesStatus'); }

  let rows = [];
  const filters = () => ({
    month: $('#f-month').val() || null,
    doctorId: Number($('#f-doctor').val()) || null,
    status: $('#f-status').val() || null,
    search: $('#f-search').val()
  });

  const load = async () => {
    const f = filters();
    $('#cs-title').text(f.month ? `· ${fmtMonth(f.month)}` : '· All months');
    rows = await api('listCases', f);
    $('#cs-body').html(rows.length ? rows.map((c) => `
      <tr data-id="${c.id}" class="${dueInfo(c).level === 3 ? 'row-late' : ''}">
        <td>${fmtDate(c.case_date)}</td>
        <td class="text-center"><span class="fw-bold">${c.model_no}</span>${remakeBadges(c)}</td>
        <td>${c.items.map((i) => `<div class="sub-line">${teethHtml(i.teeth)}</div>`).join('')}</td>
        <td>${c.items.map((i) => `<div class="sub-line">${esc(i.work_type)}</div>`).join('')}</td>
        <td class="text-center">${c.items.map((i) => `<div class="sub-line">${i.qty}</div>`).join('')}</td>
        <td>Dr. ${esc(c.doctor_name)}</td>
        <td>${esc(c.patient_name)}</td>
        <td>${stageBadge(c)}${c.challan_id ? '' : `<div class="mt-1">${dueBadge(c)}</div>`}</td>
        <td>${c.challan_no ? `<b>${esc(c.challan_no)}</b> / ${fmtDate(c.challan_date)}` : '<span class="badge text-bg-warning">Pending</span>'}
          ${c.invoice_no ? `<div class="small text-success"><i class="bi bi-receipt"></i> ${esc(c.invoice_no)}</div>` : ''}</td>
        <td>${fmtDate(c.delivery_date)}</td>
        <td class="actions">
          <button class="btn btn-outline-secondary btn-sm act-slip" title="Print QR job slip"><i class="bi bi-qr-code"></i></button>
          <button class="btn btn-outline-secondary btn-sm act-hist" title="Production history"><i class="bi bi-clock-history"></i></button>
          ${can('cases.edit') ? `
          <button class="btn btn-outline-info btn-sm act-remake" title="Create a remake of this case"><i class="bi bi-arrow-repeat"></i></button>
          ${c.invoice_id ? `<button class="btn btn-outline-secondary btn-sm" disabled title="On invoice ${esc(c.invoice_no)} — delete the invoice to edit"><i class="bi bi-lock"></i></button>` : `
          <button class="btn btn-outline-primary btn-sm act-edit" title="Edit"><i class="bi bi-pencil"></i></button>`}` : ''}
          ${can('cases.delete') && !c.invoice_id ? '<button class="btn btn-outline-danger btn-sm act-del" title="Delete"><i class="bi bi-trash"></i></button>' : ''}
        </td>
      </tr>`).join('') : emptyRow(11, 'No cases for this filter.'));

    const teeth = rows.reduce((s, c) => s + c.tooth_qty, 0);
    $('#cs-foot').html(rows.length ? `<tr class="table-light fw-semibold">
      <td colspan="4">Total: ${rows.length} case(s)</td><td class="text-center">${teeth}</td>
      <td colspan="6"></td></tr>` : '');
  };

  wireMonthNav($page, 'casesMonth', () => load().catch(toastError));
  $('#f-doctor, #f-status').on('change', () => load().catch(toastError));
  $('#f-search').on('input', debounce(() => load().catch(toastError)));

  const openForm = (c, remake) => caseForm({ c, remake, doctors, workTypes, onSaved: load }).catch(toastError);
  $('#cs-add').on('click', () => openForm());
  $(document).off('keydown.cases').on('keydown.cases', (e) => {
    if (e.key === 'F2' && $('#cs-add').length && !$('.modal.show').length) { e.preventDefault(); openForm(); }
  });
  const rowCase = (el) => rows.find((r) => r.id === $(el).closest('tr').data('id'));
  $('#cs-body')
    .on('click', '.act-slip', function () { printSlips([rowCase(this).id]).catch(toastError); })
    .on('click', '.act-hist', function () { openHistory(rowCase(this)).catch(toastError); })
    .on('click', '.act-remake', async function () {
      try { openForm(null, await api('caseWarranty', $(this).closest('tr').data('id'))); } catch (e) { toastError(e); }
    })
    .on('click', '.act-edit', async function () {
      try { openForm(await api('getCase', $(this).closest('tr').data('id'))); } catch (e) { toastError(e); }
    })
    .on('click', '.act-del', async function () {
      const c = rows.find((r) => r.id === $(this).closest('tr').data('id'));
      if (!(await confirmBox(`Delete model <b>${c.model_no}</b> (${esc(c.patient_name)})?`))) return;
      try { await api('deleteCase', c.id); toast('Case deleted'); await load(); } catch (e) { toastError(e); }
    });

  await load();
}

/* ------------------------------------------------------------------ */
/* Case form: one case, many (work type + teeth) rows                  */
/* ------------------------------------------------------------------ */
export async function caseForm({ c, remake, doctors, workTypes, onSaved }) {
  const isEdit = Boolean(c?.id);
  doctors ??= await api('listDoctors');
  workTypes ??= await api('listWorkTypes');
  // Remake: `remake` is the original case (with warranty info). New remake = copy of the original.
  if (!remake && c?.remake_of) remake = await api('caseWarranty', c.remake_of).catch(() => null);
  if (remake && !isEdit) {
    c = {
      doctor_id: remake.doctor_id, patient_name: remake.patient_name, remake_of: remake.id,
      remake_free: remake.in_warranty ? 1 : 0,
      items: remake.items.map((i) => ({ work_type_id: i.work_type_id, teeth: i.teeth, qty: i.qty }))
    };
  }
  // No rates in this form: the server prices each row from the doctor's rate list (see keepRates in main.js).
  const wtById = new Map(workTypes.map((w) => [w.id, w]));
  // One entry per work row: { $row, teeth: Set }. Its work type is the row's select.
  let rows = [];
  let chart;

  const wtOptions = (sel) => `<option value="">Select work type…</option>` +
    workTypes.map((w) => `<option value="${w.id}" ${w.id === sel ? 'selected' : ''}>${esc(w.name)}</option>`).join('');

  const { $m } = openModal({
    title: isEdit ? `Edit case · Model ${c.model_no}${remake ? ' <span class="badge text-bg-info">Remake</span>' : ''}`
      : remake ? 'New remake <span class="badge text-bg-info">Remake</span>' : 'New case',
    size: 'modal-xl', guard: true,
    body: `
      <div class="row g-3 mb-3">
        <div class="col-md-2"><label class="form-label">Date *</label>
          <input type="date" class="form-control" name="case_date" value="${c?.case_date ?? today()}" required></div>
        <div class="col-md-2"><label class="form-label">Model No.</label>
          <input class="form-control fw-bold text-primary" id="model-no" readonly tabindex="-1"></div>
        <div class="col-md-4"><label class="form-label">Doctor *</label>
          <select class="form-select" name="doctor_id" required>
            <option value="">Select doctor…</option>
            ${doctors.map((d) => `<option value="${d.id}" ${d.id === c?.doctor_id ? 'selected' : ''}>Dr. ${esc(d.name)}${d.clinic ? ' — ' + esc(d.clinic) : ''}</option>`).join('')}
          </select></div>
        <div class="col-md-4"><label class="form-label">Patient name *</label>
          <input class="form-control" name="patient_name" value="${esc(c?.patient_name)}" required></div>
      </div>
      ${remake ? remakeBox(remake, c) : ''}
      <div class="d-flex align-items-center mb-2">
        <h6 class="fw-bold mb-0">Work & teeth</h6>
      </div>
      <div class="chart-wrap" id="case-chart"></div>
      <div id="items"></div>
      <div id="items-empty" class="text-muted small mb-2">No work yet — select teeth above and pick a work type.</div>
      <button type="button" class="btn btn-link btn-sm px-0" id="add-item"><i class="bi bi-plus-lg"></i> Add work without teeth</button>
      <div class="row g-3 mt-1">
        <div class="col-md-2"><label class="form-label">Due date</label>
          <input type="date" class="form-control" name="due_date" value="${c?.due_date ?? (isEdit ? '' : defaultDue(c?.case_date ?? today()))}">
          <div class="form-text">Promised to the doctor.</div></div>
        <div class="col-md-2"><label class="form-label">Delivery date</label>
          <input type="date" class="form-control" name="delivery_date" value="${c?.delivery_date ?? ''}">
          <div class="form-text">Set by the challan.</div></div>
        <div class="col-md-4"><label class="form-label">Notes</label>
          <input class="form-control" name="notes" value="${esc(c?.notes)}" placeholder="Shade, remarks…"></div>
        <div class="col-md-4 text-end align-self-center">
          <div class="text-muted">Tooth qty <b class="fs-5" id="sum-qty">0</b></div>
        </div>
      </div>
      ${isEdit ? `<div class="small mt-3">Production: ${stageBadge(c)} <a href="#" id="cf-hist" class="ms-2">History</a></div>` : `
        <div class="form-check mt-3"><input class="form-check-input" type="checkbox" id="cf-slip" ${localStorage.getItem('slipAfterSave') === '1' ? 'checked' : ''}>
          <label class="form-check-label" for="cf-slip"><i class="bi bi-qr-code me-1"></i>Print QR job slip after saving</label></div>`}
      ${c?.challan_no ? `<div class="alert alert-info py-2 mt-3 mb-0 small">On challan <b>${esc(c.challan_no)}</b> (${fmtDate(c.challan_date)}).</div>` : ''}`,
    onShown: ($m) => {
      if (!isEdit && !remake) {
        $m.find('.modal-footer [type=submit]').before(
          '<button type="submit" class="btn btn-outline-primary" id="save-new"><i class="bi bi-plus-lg me-1"></i>Save & New</button>');
        $m.find('#save-new').on('click', () => $m.data('again', true));
        $m.find('.modal-footer [type=submit]').not('#save-new').on('click', () => $m.data('again', false));
      }
    },
    onSubmit: async ($m) => {
      const payload = {
        id: c?.id,
        case_date: $m.find('[name=case_date]').val(),
        doctor_id: $m.find('[name=doctor_id]').val(),
        patient_name: $m.find('[name=patient_name]').val(),
        delivery_date: $m.find('[name=delivery_date]').val(),
        due_date: $m.find('[name=due_date]').val(),
        notes: $m.find('[name=notes]').val(),
        remake_of: remake?.id ?? null,
        remake_reason: $m.find('[name=remake_reason]').val(),
        remake_free: $m.find('[name=remake_free]').prop('checked'),
        items: rows.map((r) => ({
          work_type_id: r.$row.find('.wt').val(),
          teeth: [...r.teeth],
          qty: r.$row.find('.qty').val()
        }))
      };
      const saved = await api('saveCase', payload);
      toast(`Case saved · Model ${saved.model_no}`);
      await onSaved();
      if ($m.find('#cf-slip').prop('checked')) printSlips([saved.id]).catch(toastError);
      if ($m.data('again')) {
        // keep date + doctor, reset the rest
        $m.find('[name=patient_name], [name=notes], [name=delivery_date]').val('');
        $m.find('[name=due_date]').val(defaultDue($m.find('[name=case_date]').val())).data('touched', false);
        $m.find('#items').empty(); rows = [];
        chart.reset(); recalc();
        refreshModelNo();
        $m.find('[name=patient_name]').trigger('focus');
        return false;
      }
    }
  });

  const recalc = () => {
    let q = 0;
    for (const r of rows) {
      const teeth = r.teeth.size;
      const $qty = r.$row.find('.qty');
      if (teeth) $qty.val(teeth).prop('readonly', true); else $qty.prop('readonly', false);
      const qty = Number($qty.val()) || 0;
      r.$row.find('.teeth').html(teeth ? teethHtml(sortTeeth(r.teeth)) : '<span class="text-muted small">No teeth — enter qty</span>');
      const w = wtById.get(Number(r.$row.find('.wt').val()));
      r.$row.find('.wt-dot').css('background', w ? wtColor(w) : 'transparent').toggleClass('empty', !w);
      q += qty;
    }
    $m.find('#items-empty').toggle(!rows.length);
    $m.find('#sum-qty').text(q);
  };

  function addItem(item = null) {
    const $row = $(`
      <div class="item-row work-row">
        <span class="wt-dot"></span>
        <select class="form-select form-select-sm wt">${wtOptions(item?.work_type_id)}</select>
        <div class="teeth"></div>
        <div class="input-group input-group-sm qty-g"><span class="input-group-text">Qty</span>
          <input type="number" min="1" step="1" class="form-control qty" value="${item?.qty ?? 1}"></div>
        <button type="button" class="btn btn-outline-danger btn-sm rm" title="Remove this work and its teeth"><i class="bi bi-x-lg"></i></button>
      </div>`);
    const row = { $row, teeth: new Set(item?.teeth ?? []) };
    rows.push(row);
    $m.find('#items').append($row);
    $row.find('.wt').on('change', () => { chart.paint(); recalc(); });
    $row.find('.qty').on('input', recalc);
    $row.find('.rm').on('click', () => {
      rows = rows.filter((r) => r !== row);
      $row.remove();
      chart.paint();
      recalc();
    });
    recalc();
    return row;
  }

  // Which work type a tooth has: the first row that holds it.
  const rowOf = (t) => rows.find((r) => r.teeth.has(t));
  const workOf = (t) => { const r = rowOf(t); return r ? wtById.get(Number(r.$row.find('.wt').val())) ?? null : null; };

  // Give `teeth` work type `wtId` (null = clear). Rows left with no teeth are dropped.
  const assign = (teeth, wtId) => {
    const emptied = new Set();
    for (const r of rows) for (const t of teeth) if (r.teeth.delete(t) && !r.teeth.size) emptied.add(r);
    if (wtId) {
      let target = rows.find((r) => Number(r.$row.find('.wt').val()) === wtId);
      if (!target) target = addItem({ work_type_id: wtId, teeth: [] });
      teeth.forEach((t) => target.teeth.add(t));
      emptied.delete(target);
    }
    for (const r of emptied) { rows = rows.filter((x) => x !== r); r.$row.remove(); }
    chart.paint();
    recalc();
  };

  const refreshModelNo = async () => {
    const date = $m.find('[name=case_date]').val();
    if (isEdit && date.slice(0, 7) === c.month_key) return $m.find('#model-no').val(c.model_no);
    try { $m.find('#model-no').val(date ? await api('nextModelNo', date) : ''); } catch { $m.find('#model-no').val(''); }
  };

  $m.find('#add-item').on('click', () => addItem());
  $m.on('change', '[name=remake_free]', recalc);
  $m.find('[name=case_date]').on('change', function () {
    refreshModelNo();
    // keep the default due date in step with the case date until the user sets it
    const $due = $m.find('[name=due_date]');
    if (!isEdit && !$due.data('touched') && this.value) $due.val(defaultDue(this.value));
  });
  $m.find('[name=due_date]').on('input change', function (e) { if (e.originalEvent) $(this).data('touched', true); });
  $m.find('#cf-slip').on('change', function () { localStorage.setItem('slipAfterSave', this.checked ? '1' : '0'); });
  $m.find('#cf-hist').on('click', (e) => { e.preventDefault(); openHistory(c).catch(toastError); });

  chart = toothChart($m.find('#case-chart'), { workTypes, workOf, onAssign: assign });
  $m.on('hidden.bs.modal', () => chart.destroy());
  (c?.items ?? []).forEach((it) => addItem(it));
  chart.paint();
  recalc();
  refreshModelNo();
}

/* ------------------------------------------------------------------ */
/* Remakes                                                             */
/* ------------------------------------------------------------------ */
export const REMAKE_REASONS = ['Shade mismatch', 'Poor fit / open margin', 'Fracture / chipping', 'High bite / occlusion',
  'Loose / tight contact', 'Doctor changed design', 'Impression / model issue', 'Lab error', 'Patient request'];

function remakeBadges(c) {
  let s = '';
  if (c.remake_of) {
    s += `<div><span class="badge text-bg-info" title="${esc(c.remake_reason)}">Remake of ${c.remake_of_model}${
      c.remake_of_month ? ' · ' + c.remake_of_month.slice(5) + '/' + c.remake_of_month.slice(2, 4) : ''}${c.remake_free ? ' · free' : ''}</span></div>`;
  }
  if (c.remake_count) s += `<div><span class="badge text-bg-light border" title="This case was remade">↻ ${c.remake_count}</span></div>`;
  return s;
}

export function warrantyBadge(item) {
  if (!item.warranty_months) return '<span class="badge text-bg-light border">No warranty</span>';
  if (!item.warranty_till) return '<span class="badge text-bg-light border">Not delivered</span>';
  return item.in_warranty
    ? `<span class="badge text-bg-success">In warranty till ${fmtDate(item.warranty_till)}</span>`
    : `<span class="badge text-bg-secondary">Expired ${fmtDate(item.warranty_till)}</span>`;
}

function remakeBox(orig, c) {
  return `
    <div class="alert alert-info py-2 mb-3">
      <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
        <i class="bi bi-arrow-repeat"></i>
        <b>Remake of Model ${orig.model_no}</b> (${fmtMonth(orig.month_key)}) · ${esc(orig.patient_name)}
        · Dr. ${esc(orig.doctor_name)} · delivered ${fmtDate(orig.delivery_date) || '<i>not yet</i>'}
        ${orig.in_warranty ? '<span class="badge text-bg-success ms-auto">Under warranty</span>' : '<span class="badge text-bg-secondary ms-auto">Out of warranty</span>'}
      </div>
      <div class="small mb-2">${orig.items.map((i) => `<div>${esc(i.work_type)} ${teethHtml(i.teeth)} ${warrantyBadge(i)}</div>`).join('')}</div>
      <div class="row g-2 align-items-end">
        <div class="col-md-7"><label class="form-label small mb-1">Reason for remake *</label>
          <input class="form-control form-control-sm" name="remake_reason" list="remake-reasons" value="${esc(c?.remake_reason)}" placeholder="Pick or type a reason">
          <datalist id="remake-reasons">${REMAKE_REASONS.map((r) => `<option value="${esc(r)}">`).join('')}</datalist></div>
        <div class="col-md-5"><div class="form-check">
          <input class="form-check-input" type="checkbox" name="remake_free" id="rm-free" ${c?.remake_free ? 'checked' : ''}>
          <label class="form-check-label" for="rm-free"><b>Free remake</b> (no charge — warranty / lab fault)</label></div></div>
      </div>
    </div>`;
}
