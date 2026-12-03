import { wtColor } from '../tooth-chart.js';
import { api, esc, money, openModal, confirmBox, toast, toastError, formData, emptyRow, can, seeMoney } from '../core.js';

const $ = window.jQuery;
export const warrantyText = (m) => (m % 12 === 0 ? `${m / 12} yr` : `${m} mo`);

export default async function worktypes($page) {
  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-tags me-2 text-primary"></i>Work Types</h2>
      <input class="form-control form-control-sm ms-auto" style="max-width:240px" placeholder="Search…" id="wt-search">
      ${can('worktypes.edit') ? '<button class="btn btn-primary btn-sm" id="wt-add"><i class="bi bi-plus-lg me-1"></i>Add work type</button>' : ''}
    </div>
    <div class="table-wrap">
      <table class="table table-sm data">
        <thead><tr><th style="width:60px">#</th><th>Work type</th><th class="text-end">Default rate</th><th class="text-center">Warranty</th><th class="text-center">Used in cases</th><th>Actions</th></tr></thead>
        <tbody id="wt-body"></tbody>
      </table>
    </div>`);

  let rows = [];
  const draw = () => {
    const q = $('#wt-search').val().toLowerCase();
    const list = rows.filter((r) => r.name.toLowerCase().includes(q));
    $('#wt-body').html(list.length ? list.map((r, i) => `
      <tr data-id="${r.id}">
        <td>${i + 1}</td><td><span class="wt-swatch" style="background:${wtColor(r)}"></span>${esc(r.name)}</td>
        <td class="text-end">${seeMoney() ? money(r.default_rate) : '<span class="text-muted">—</span>'}</td>
        <td class="text-center">${r.warranty_months ? warrantyText(r.warranty_months) : '<span class="text-muted">—</span>'}</td>
        <td class="text-center">${r.used}</td>
        <td class="actions">${can('worktypes.edit') ? '<button class="btn btn-outline-primary btn-sm act-edit"><i class="bi bi-pencil"></i> Edit</button>' : ''}
          ${!can('worktypes.delete') ? '' : r.used
            ? `<span title="Used in ${r.used} case(s), so it cannot be deleted"><button class="btn btn-outline-danger btn-sm" disabled><i class="bi bi-trash"></i> Delete</button></span>`
            : '<button class="btn btn-outline-danger btn-sm act-del"><i class="bi bi-trash"></i> Delete</button>'}
        </td>
      </tr>`).join('') : emptyRow(6, q ? 'No work type matches this search.' : 'No work types yet.'));
  };
  const PALETTE = ['#a020a0', '#2f7a6f', '#a8a800', '#7b2ff7', '#6b7280', '#0a8a0a', '#7a0f2a', '#c0224f',
    '#4ea3dc', '#c06aa8', '#d65a5a', '#2f5a1a', '#1155cc', '#22889a', '#1fbf6f', '#3f3f46'];
  const nextColor = () => PALETTE.find((c) => !rows.some((r) => r.color === c)) ?? PALETTE[rows.length % PALETTE.length];
  const load = async () => { rows = await api('listWorkTypes'); draw(); };

  const edit = (wt = {}) => openModal({
    title: wt.id ? 'Edit work type' : 'Add work type', size: 'modal-sm', guard: true,
    body: `
      <div class="mb-3"><label class="form-label">Name *</label>
        <input class="form-control" name="name" value="${esc(wt.name)}" required></div>
      <div class="mb-3"><label class="form-label">Colour</label>
        <input class="form-control form-control-color" type="color" name="color" value="${wt.color ?? nextColor()}">
        <small class="text-muted">Shown on the tooth chart.</small></div>
      <div class="mb-1"><label class="form-label">Default rate (₹)</label>
        <input class="form-control" name="default_rate" type="number" min="0" step="0.01" value="${wt.default_rate ?? 0}"></div>
      <small class="text-muted">Used when a doctor has no custom rate.</small>
      <div class="mt-3 mb-1"><label class="form-label">Warranty (months)</label>
        <input class="form-control" name="warranty_months" type="number" min="0" max="240" step="1" value="${wt.warranty_months ?? 0}"></div>
      <small class="text-muted">Counted from the delivery date. 0 = no warranty.</small>`,
    onSubmit: async ($m) => {
      await api('saveWorkType', { id: wt.id, ...formData($m) });
      toast('Work type saved');
      await load();
    }
  });

  $('#wt-search').on('input', draw);
  $('#wt-add').on('click', () => edit());
  $('#wt-body')
    .on('click', '.act-edit', function () { edit(rows.find((r) => r.id === $(this).closest('tr').data('id'))); })
    .on('click', '.act-del', async function () {
      const r = rows.find((x) => x.id === $(this).closest('tr').data('id'));
      if (!(await confirmBox(`Delete work type <b>${esc(r.name)}</b>?`))) return;
      try { await api('deleteWorkType', r.id); toast('Deleted'); await load(); } catch (e) { toastError(e); }
    });

  await load();
}
