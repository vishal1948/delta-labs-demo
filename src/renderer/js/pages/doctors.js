import { api, esc, money, openModal, confirmBox, toast, toastError, formData, emptyRow, can, seeMoney } from '../core.js';
import { openLedger, paymentForm } from './payments.js';

const $ = window.jQuery;

export default async function doctors($page) {
  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-person-vcard me-2 text-primary"></i>Doctors</h2>
      <input class="form-control form-control-sm ms-auto" style="max-width:260px" placeholder="Search name, clinic, location, phone…" id="dr-search">
      ${can('doctors.edit') ? '<button class="btn btn-primary btn-sm" id="dr-add"><i class="bi bi-plus-lg me-1"></i>Add doctor</button>' : ''}
    </div>
    <div class="table-wrap">
      <table class="table table-sm data">
        <thead><tr><th style="width:50px">#</th><th>Name</th><th>Clinic</th><th>Location</th><th>Phone</th>
          <th class="text-center">Cases</th><th class="text-center">Custom rates</th><th class="text-end ${seeMoney() ? '' : 'd-none'}">Balance</th><th>Actions</th></tr></thead>
        <tbody id="dr-body"></tbody>
      </table>
    </div>`);

  let rows = [];
  const draw = () => {
    const q = $('#dr-search').val().toLowerCase();
    const list = rows.filter((r) => [r.name, r.clinic, r.location, r.phone].join(' ').toLowerCase().includes(q));
    $('#dr-body').html(list.length ? list.map((r, i) => `
      <tr data-id="${r.id}">
        <td>${i + 1}</td><td class="fw-semibold">Dr. ${esc(r.name)}</td><td>${esc(r.clinic)}</td>
        <td>${esc(r.location)}</td><td>${esc(r.phone)}</td>
        <td class="text-center">${r.case_count}</td>
        <td class="text-center">${r.custom_rates ? `<span class="badge text-bg-info">${r.custom_rates}</span>` : '—'}</td>
        <td class="text-end fw-semibold ${!seeMoney() ? 'd-none' : r.balance > 0.004 ? 'text-danger' : r.balance < -0.004 ? 'text-success' : 'text-muted'}">${money(r.balance)}</td>
        <td class="actions">
          ${seeMoney() ? '<button class="btn btn-outline-success btn-sm act-rates"><i class="bi bi-currency-rupee"></i> Rates</button>' : ''}
          ${can('payments.view') ? '<button class="btn btn-outline-secondary btn-sm act-ledger"><i class="bi bi-journal-text"></i> Ledger</button>' : ''}
          ${can('payments.edit') ? '<button class="btn btn-outline-primary btn-sm act-pay" title="Receive payment"><i class="bi bi-cash"></i></button>' : ''}
          ${can('doctors.edit') ? '<button class="btn btn-outline-primary btn-sm act-edit"><i class="bi bi-pencil"></i> Edit</button>' : ''}
          ${!can('doctors.delete') ? '' : r.case_count
            ? `<span title="Has ${r.case_count} case(s), so it cannot be deleted"><button class="btn btn-outline-danger btn-sm" disabled><i class="bi bi-trash"></i> Delete</button></span>`
            : '<button class="btn btn-outline-danger btn-sm act-del"><i class="bi bi-trash"></i> Delete</button>'}
        </td>
      </tr>`).join('') : emptyRow(9, q ? 'No doctor matches this search.' : 'No doctors yet. Click <b>Add doctor</b> to add the first one.'));
  };
  const load = async () => { rows = await api('listDoctors'); draw(); };
  const byRow = (el) => rows.find((r) => r.id === $(el).closest('tr').data('id'));

  const edit = (d = {}) => openModal({
    title: d.id ? 'Edit doctor' : 'Add doctor', guard: true,
    body: `
      <div class="row g-3">
        <div class="col-12"><label class="form-label">Doctor name *</label>
          <div class="input-group"><span class="input-group-text">Dr.</span>
          <input class="form-control" name="name" value="${esc(d.name)}" required></div></div>
        <div class="col-12"><label class="form-label">Clinic</label><input class="form-control" name="clinic" value="${esc(d.clinic)}"></div>
        <div class="col-7"><label class="form-label">Location</label><input class="form-control" name="location" value="${esc(d.location)}"></div>
        <div class="col-5"><label class="form-label">Phone / WhatsApp</label><input class="form-control" name="phone" value="${esc(d.phone)}" placeholder="10-digit mobile"></div>
        <div class="col-7"><label class="form-label">GSTIN <span class="text-muted small">(optional)</span></label>
          <input class="form-control text-uppercase" name="gstin" maxlength="15" value="${esc(d.gstin)}"></div>
        <div class="col-5"><label class="form-label">Opening balance (₹)</label>
          <input class="form-control" name="opening_balance" type="number" step="0.01" value="${d.opening_balance ?? 0}">
          <div class="form-text">Old dues before using this app.</div></div>
      </div>`,
    onSubmit: async ($m) => {
      await api('saveDoctor', { id: d.id, ...formData($m) });
      toast('Doctor saved');
      await load();
    }
  });

  const rates = async (d) => {
    const list = await api('getDoctorRates', d.id);
    const ro = can('doctors.edit') ? '' : 'readonly';
    openModal({
      title: `Rates · Dr. ${esc(d.name)}`, size: 'modal-lg',
      submitText: 'Save rates',
      body: `
        <p class="text-muted small mb-2">Leave a custom rate empty to use the work type's default rate.</p>
        <table class="table table-sm data mb-0">
          <thead><tr><th>Work type</th><th class="text-end" style="width:140px">Default</th><th style="width:180px">Custom rate (₹)</th><th class="text-end" style="width:140px">Effective</th></tr></thead>
          <tbody>${list.map((r) => `
            <tr data-wt="${r.work_type_id}" data-def="${r.default_rate}">
              <td>${esc(r.name)}</td><td class="text-end text-muted">${money(r.default_rate)}</td>
              <td><input class="form-control form-control-sm rate-in" type="number" min="0" step="0.01" value="${r.custom_rate ?? ''}" ${ro}></td>
              <td class="text-end fw-semibold eff">${money(r.custom_rate ?? r.default_rate)}</td>
            </tr>`).join('')}
          </tbody>
        </table>`,
      onShown: ($m) => $m.on('input', '.rate-in', function () {
        const $tr = $(this).closest('tr');
        $tr.find('.eff').text(money(this.value === '' ? $tr.data('def') : this.value));
      }),
      onSubmit: can('doctors.edit') ? async ($m) => {
        const payload = $m.find('tbody tr').toArray().map((tr) => ({
          work_type_id: $(tr).data('wt'), rate: $(tr).find('.rate-in').val()
        }));
        await api('saveDoctorRates', { doctorId: d.id, rates: payload });
        toast('Rates saved');
        await load();
      } : null
    });
  };

  $('#dr-search').on('input', draw);
  $('#dr-add').on('click', () => edit());
  $('#dr-body')
    .on('click', '.act-edit', function () { edit(byRow(this)); })
    .on('click', '.act-rates', function () { rates(byRow(this)).catch(toastError); })
    .on('click', '.act-ledger', function () { openLedger(byRow(this).id).catch(toastError); })
    .on('click', '.act-pay', function () { paymentForm({ doctorId: byRow(this).id, onSaved: load }).catch(toastError); })
    .on('click', '.act-del', async function () {
      const d = byRow(this);
      if (!(await confirmBox(`Delete <b>Dr. ${esc(d.name)}</b>?`))) return;
      try { await api('deleteDoctor', d.id); toast('Deleted'); await load(); } catch (e) { toastError(e); }
    });

  await load();
}
