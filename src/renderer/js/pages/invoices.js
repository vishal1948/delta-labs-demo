import {
  api, esc, money, fmtDate, fmtMonth, thisMonth, today, openModal, toast, toastError,
  emptyRow, can, teethHtml, state, askPassword, monthNav, wireMonthNav
} from '../core.js';
import { invoiceDoc, docButtons, wireDocButtons, printDoc, savePdf, BRAND_LABELS, brandInfo } from '../docs.js';
import { paymentForm } from './payments.js';

const $ = window.jQuery;

const STATUS = {
  paid: '<span class="badge text-bg-success">Paid</span>',
  partial: '<span class="badge text-bg-warning">Part paid</span>',
  unpaid: '<span class="badge text-bg-danger">Unpaid</span>'
};

/** Save the invoice PDF as "Dr <name> - <Month Year>.pdf" without opening it. Never throws. */
async function autoSavePdf(inv) {
  let doc;
  try { doc = await invoiceDoc(inv); await savePdf(doc); toast(`Saved Invoices\\${doc.name}.pdf`); }
  catch (e) { toastError(new Error(`Invoice saved, but the PDF was not: ${e.message}`)); }
}

/** Ask for the admin's password, then open the edit form. */
async function editInvoice(id, doctors, onSaved) {
  const inv = await api('getInvoice', id);
  const pw = await askPassword(`edit invoice <b>${esc(inv.invoice_no)}</b>`,
    (p) => api('checkPassword', p).then(() => p));
  if (pw) await invoiceForm(doctors, onSaved, inv, pw);
}

export default async function invoices($page) {
  const doctors = await api('listDoctors');

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-receipt me-2 text-primary"></i>Invoices <small class="text-muted fs-6" id="iv-title"></small></h2>
      ${can('invoices.edit') ? '<button class="btn btn-primary btn-sm ms-auto" id="iv-add"><i class="bi bi-plus-lg me-1"></i>New invoice</button>' : ''}
    </div>
    <div class="d-flex gap-2 mb-3 filters flex-wrap">
      ${monthNav('invoicesMonth')}
      <select class="form-select form-select-sm" id="f-doctor" style="width:220px">
        <option value="">All doctors</option>
        ${doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}</option>`).join('')}
      </select>
      <select class="form-select form-select-sm" id="f-status" style="width:150px">
        <option value="">All status</option><option value="due">Not fully paid</option>
        <option value="unpaid">Unpaid</option><option value="partial">Part paid</option><option value="paid">Paid</option>
      </select>
    </div>
    <div class="table-wrap">
      <table class="table table-sm data">
        <thead><tr><th>Invoice No.</th><th>Date</th><th>Dr. Name</th><th class="text-center">Cases</th>
          <th class="text-end">Subtotal</th><th class="text-end">GST</th><th class="text-end">Total</th>
          <th class="text-end">Paid</th><th class="text-end">Due</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="iv-body"></tbody><tfoot id="iv-foot"></tfoot>
      </table>
    </div>
    <p class="small text-muted mt-2 mb-0"><i class="bi bi-info-circle me-1"></i>Payments are applied to the oldest dues first (opening balance, then invoices by date).
      PDFs are saved as <b>Dr name - Month Year</b> in the <b>Invoices</b> sub-folder of the main folder (Lab Settings). Editing or deleting asks for your password.</p>`);

  let rows = [];
  const load = async () => {
    const month = $('#f-month').val();
    $('#iv-title').text(month ? `· ${fmtMonth(month)}` : '· All months');
    rows = await api('listInvoices', {
      month: month || null, doctorId: Number($('#f-doctor').val()) || null, status: $('#f-status').val() || null
    });
    $('#iv-body').html(rows.length ? rows.map((r) => `
      <tr data-id="${r.id}">
        <td class="fw-bold">${esc(r.invoice_no)}
          <span class="badge ${r.brand === 'studio' ? 'text-bg-dark' : 'text-bg-secondary'} ms-1">${BRAND_LABELS[r.brand] ?? ''}</span></td>
        <td>${fmtDate(r.invoice_date)}</td>
        <td>Dr. ${esc(r.doctor_name)}</td><td class="text-center">${r.case_count}</td>
        <td class="text-end">${money(r.subtotal - r.discount)}</td>
        <td class="text-end">${r.gst_percent ? money(r.cgst + r.sgst + r.igst) : '—'}</td>
        <td class="text-end fw-semibold">${money(r.total)}</td>
        <td class="text-end">${money(r.paid)}</td>
        <td class="text-end ${r.due > 0 ? 'text-danger fw-semibold' : ''}">${money(r.due)}</td>
        <td>${STATUS[r.status]}</td>
        <td class="actions">
          <button class="btn btn-outline-secondary btn-sm act-view" title="View"><i class="bi bi-eye"></i></button>
          ${docButtons()}
          ${can('invoices.edit') ? '<button class="btn btn-outline-primary btn-sm act-edit" title="Edit"><i class="bi bi-pencil"></i></button>' : ''}
          ${can('invoices.delete') ? '<button class="btn btn-outline-danger btn-sm act-del" title="Delete"><i class="bi bi-trash"></i></button>' : ''}
        </td>
      </tr>`).join('') : emptyRow(11, 'No invoices for this filter.'));
    const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
    $('#iv-foot').html(rows.length ? `<tr class="table-light fw-semibold"><td colspan="6">${rows.length} invoice(s)</td>
      <td class="text-end">${money(sum('total'))}</td><td class="text-end">${money(sum('paid'))}</td>
      <td class="text-end">${money(sum('due'))}</td><td colspan="2"></td></tr>` : '');
  };

  wireMonthNav($page, 'invoicesMonth', () => load().catch(toastError));
  $('#f-doctor, #f-status').on('change', () => load().catch(toastError));
  $('#iv-add').on('click', () => invoiceForm(doctors, load).catch(toastError));

  const rowId = (el) => $(el).closest('tr').data('id');
  wireDocButtons($('#iv-body'), async (el) => invoiceDoc(await api('getInvoice', rowId(el))));
  $('#iv-body')
    .on('click', '.act-view', async function () {
      try { await viewInvoice(await api('getInvoice', rowId(this)), load, doctors); } catch (e) { toastError(e); }
    })
    .on('click', '.act-edit', function () { editInvoice(rowId(this), doctors, load).catch(toastError); })
    .on('click', '.act-del', async function () {
      const r = rows.find((x) => x.id === rowId(this));
      const ok = await askPassword(`delete invoice <b>${esc(r.invoice_no)}</b>.<br>
        <span class="text-muted">Its ${r.case_count} case(s) become unbilled again. Payments stay on the doctor's account.</span>`,
      (pw) => api('deleteInvoice', { id: r.id, password: pw }));
      if (!ok) return;
      toast('Invoice deleted');
      await load().catch(toastError);
    });

  await load();
}

export async function viewInvoice(inv, onChange, doctors = null) {
  const doc = await invoiceDoc(inv);
  const { $m, close } = openModal({
    title: `Invoice ${esc(inv.invoice_no)} ${STATUS[inv.status]}`, size: 'modal-xl', body: doc.html,
    submitText: 'Print', onSubmit: () => printDoc(doc),
    onShown: ($m) => {
      $m.find('.modal-footer').prepend(`<div class="me-auto d-flex gap-1">${docButtons('')}
        ${can('invoices.edit') ? `<button type="button" class="btn btn-outline-primary ms-2" id="iv-edit">
          <i class="bi bi-pencil me-1"></i>Edit</button>` : ''}
        ${can('payments.edit') && inv.due > 0 ? `<button type="button" class="btn btn-primary ms-2" id="iv-pay">
          <i class="bi bi-cash me-1"></i>Record payment</button>` : ''}</div>`);
      $m.find('#iv-pay').on('click', () => {
        close();
        paymentForm({ doctorId: inv.doctor_id, amount: inv.due, onSaved: onChange });
      });
      $m.find('#iv-edit').on('click', async () => {
        close();
        try { await editInvoice(inv.id, doctors ?? await api('listDoctors'), onChange ?? (() => {})); }
        catch (e) { toastError(e); }
      });
    }
  });
  wireDocButtons($m, () => doc);
}

/**
 * New invoice, or (with `inv` and the already-checked `password`) edit an existing one.
 * When editing, the invoice's own cases are listed first (ticked) followed by the doctor's other unbilled cases.
 */
async function invoiceForm(doctors, onSaved, inv = null, password = null) {
  const editing = Boolean(inv);
  const nextNo = editing ? inv.invoice_no : await api('peekInvoiceNo');
  const s = state.settings;
  const gstNow = editing ? Number(inv.gst_percent) : Number(s.gst_percent);
  const { $m } = openModal({
    title: editing ? `Edit invoice ${esc(inv.invoice_no)}` : 'New invoice', size: 'modal-xl', guard: true,
    submitText: editing ? 'Save changes' : 'Create invoice',
    body: `
      <div class="row g-3 mb-3">
        <div class="col-md-2"><label class="form-label">Invoice No.</label>
          <input class="form-control fw-bold text-primary" name="invoice_no" value="${esc(nextNo)}"
            ${editing ? 'required' : 'readonly tabindex="-1"'}></div>
        <div class="col-md-2"><label class="form-label">Invoice date *</label>
          <input type="date" class="form-control" name="date" value="${editing ? inv.invoice_date : today()}" required></div>
        <div class="col-md-3"><label class="form-label">Doctor *</label>
          <select class="form-select" name="doctor" ${editing ? 'disabled' : ''}>
            <option value="">Select doctor…</option>
            ${doctors.map((d) => `<option value="${d.id}" ${editing && d.id === inv.doctor_id ? 'selected' : ''}>Dr. ${esc(d.name)}${d.clinic ? ' — ' + esc(d.clinic) : ''}</option>`).join('')}
          </select></div>
        <div class="col-md-2"><label class="form-label">Bill as *</label>
          <div class="btn-group w-100" role="group">
            ${Object.entries(BRAND_LABELS).map(([k, l]) => `
              <input type="radio" class="btn-check" name="brand" id="brand-${k}" value="${k}" ${(editing ? inv.brand : 'lab') === k ? 'checked' : ''}>
              <label class="btn btn-outline-primary" for="brand-${k}" title="${esc(brandInfo(k).full)}">${l}</label>`).join('')}
          </div></div>
        <div class="col-md-3"><label class="form-label">Challan dates <span class="text-muted small">(optional${editing ? ', filters cases you can add' : ''})</span></label>
          <div class="input-group">
            <input type="date" class="form-control" name="from" title="From">
            <input type="date" class="form-control" name="to" title="To">
          </div></div>
      </div>
      <div class="table-wrap" style="max-height:40vh">
        <table class="table table-sm data">
          <thead><tr><th style="width:36px"><input type="checkbox" class="form-check-input" id="chk-all"></th>
            <th>Challan</th><th>Date</th><th class="text-center">Model No.</th><th>Patient</th><th>Work / Teeth</th>
            <th class="text-center">Qty</th><th class="text-end">Amount</th></tr></thead>
          <tbody id="ub-body">${emptyRow(8, 'Select a doctor to see delivered, unbilled cases.')}</tbody>
        </table>
      </div>
      <div class="row g-3 mt-1">
        <div class="col-md-2"><label class="form-label">GST %</label>
          <select class="form-select" name="gst_percent">
            ${[...new Set([0, 5, 12, 18, gstNow])].map((g) => `<option value="${g}" ${gstNow === g ? 'selected' : ''}>${g ? g + '%' : 'No GST'}</option>`).join('')}
          </select></div>
        <div class="col-md-3"><label class="form-label">Tax type</label>
          <select class="form-select" name="tax_mode">
            <option value="intra">Same state (CGST + SGST)</option>
            <option value="inter" ${editing && inv.tax_mode === 'inter' ? 'selected' : ''}>Other state (IGST)</option>
          </select></div>
        <div class="col-md-2"><label class="form-label">Discount (₹)</label>
          <input type="number" min="0" step="0.01" class="form-control" name="discount" value="${editing ? inv.discount : 0}"></div>
        <div class="col-md-5"><label class="form-label">Notes</label>
          <input class="form-control" name="notes" placeholder="Printed on the invoice" value="${editing ? esc(inv.notes) : ''}"></div>
      </div>
      <div class="d-flex justify-content-end mt-3">
        <table class="table table-sm mb-0" style="width:340px" id="iv-sum"></table>
      </div>`,
    onSubmit: async ($m) => {
      const caseIds = $m.find('.chk:checked').toArray().map((el) => Number(el.value));
      const fields = {
        date: $m.find('[name=date]').val(), caseIds,
        gst_percent: $m.find('[name=gst_percent]').val(), tax_mode: $m.find('[name=tax_mode]').val(),
        discount: $m.find('[name=discount]').val(), notes: $m.find('[name=notes]').val(),
        brand: $m.find('[name=brand]:checked').val()
      };
      const saved = editing
        ? await api('updateInvoice', { ...fields, id: inv.id, invoice_no: $m.find('[name=invoice_no]').val(), password })
        : await api('createInvoice', { ...fields, doctorId: Number($m.find('[name=doctor]').val()) });
      toast(`Invoice ${saved.invoice_no} ${editing ? 'updated' : 'created'}`);
      await autoSavePdf(saved);
      await onSaved();
      setTimeout(() => viewInvoice(saved, onSaved, doctors).catch(toastError), 350);
    }
  });

  let list = [];
  const r2 = (n) => Math.round(n * 100) / 100;
  const summary = () => {
    const sel = $m.find('.chk:checked').toArray().map((el) => list.find((c) => c.id === Number(el.value)));
    const sub = r2(sel.reduce((t, c) => t + c.total, 0));
    const disc = Number($m.find('[name=discount]').val()) || 0;
    const gst = Number($m.find('[name=gst_percent]').val()) || 0;
    const taxable = r2(sub - disc);
    const intra = $m.find('[name=tax_mode]').val() === 'intra';
    const half = r2(taxable * gst / 200);
    const tax = intra ? half * 2 : r2(taxable * gst / 100);
    const gross = r2(taxable + tax);
    const total = Math.round(gross);
    const line = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="text-end">${v}</td></tr>`;
    $m.find('#iv-sum').html(
      line(`${sel.length} case(s) · subtotal`, money(sub))
      + (disc ? line('Discount', '− ' + money(disc)) : '')
      + (gst ? (intra ? line(`CGST ${gst / 2}%`, money(half)) + line(`SGST ${gst / 2}%`, money(half))
        : line(`IGST ${gst}%`, money(tax))) : '')
      + (Math.abs(total - gross) > 0.004 ? line('Round off', money(total - gross)) : '')
      + line('<b>Invoice total</b>', `<b class="fs-5">${money(total)}</b>`, 'table-light'));
  };

  const caseRow = (c, checked, onThis) => `
    <tr class="${onThis ? 'table-primary' : ''}"><td><input type="checkbox" class="form-check-input chk" value="${c.id}" ${checked ? 'checked' : ''}></td>
      <td><b>${esc(c.challan_no)}</b><div class="small text-muted">${fmtDate(c.challan_date)}</div></td>
      <td>${fmtDate(c.case_date)}</td><td class="text-center fw-bold">${c.model_no}</td>
      <td>${esc(c.patient_name)}${c.remake_of ? ` <span class="badge text-bg-info">Remake${c.remake_free ? ' · free' : ''}</span>` : ''}
        ${onThis ? ' <span class="badge text-bg-primary">On this invoice</span>' : ''}</td>
      <td>${c.items.map((i) => `<div class="sub-line">${esc(i.work_type)} ${teethHtml(i.teeth)}</div>`).join('')}</td>
      <td class="text-center">${c.tooth_qty}</td><td class="text-end">${money(c.total)}</td></tr>`;

  // Ticks survive reloading the list (e.g. after changing the challan date filter)
  let ticked = new Set(editing ? inv.cases.map((c) => c.id) : []);
  const loadCases = async () => {
    const doctorId = editing ? inv.doctor_id : Number($m.find('[name=doctor]').val());
    if (!doctorId) { list = []; $m.find('#ub-body').html(emptyRow(8, 'Select a doctor to see delivered, unbilled cases.')); summary(); return; }
    const unbilled = await api('unbilledCases', { doctorId, from: $m.find('[name=from]').val() || null, to: $m.find('[name=to]').val() || null });
    if (editing) {
      list = [...inv.cases, ...unbilled];
      $m.find('#ub-body').html(list.map((c) => caseRow(c, ticked.has(c.id), c.invoice_id === inv.id)).join(''));
    } else {
      list = unbilled;
      ticked = new Set(list.map((c) => c.id));
      $m.find('#ub-body').html(list.length ? list.map((c) => caseRow(c, true, false)).join('')
        : emptyRow(8, 'No delivered, unbilled cases for this doctor. Make a delivery challan first.'));
    }
    $m.find('#chk-all').prop('checked', list.length > 0 && list.every((c) => ticked.has(c.id)));
    summary();
  };

  $m.find('[name=doctor], [name=from], [name=to]').on('change', () => loadCases().catch(toastError));
  // New invoice: default to the letterhead last used for this doctor
  if (!editing) $m.find('[name=doctor]').on('change', async function () {
    if (!this.value) return;
    const b = await api('lastBrand', Number(this.value)).catch(() => 'lab');
    $m.find(`#brand-${b}`).prop('checked', true);
  });
  $m.on('change', '#chk-all', function () {
    $m.find('.chk').prop('checked', this.checked);
    ticked = new Set(this.checked ? list.map((c) => c.id) : []);
    summary();
  });
  $m.on('change', '.chk', function () {
    if (this.checked) ticked.add(Number(this.value)); else ticked.delete(Number(this.value));
    summary();
  });
  $m.on('change', '[name=gst_percent], [name=tax_mode]', summary);
  $m.on('input', '[name=discount]', summary);
  if (editing) await loadCases(); else summary();
}
