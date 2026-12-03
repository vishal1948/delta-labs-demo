/* Production helpers: due-date status, QR job slips, and the scan dialog (F4 / barcode scanner). */
import { api, esc, fmtDate, fmtMonth, today, teethHtml, teethText, openModal, toast, toastError, canWork, state, printHtml } from './core.js';

const $ = window.jQuery;

export const caseCode = (id) => `DLC:${id}`;

const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};
export const defaultDue = (caseDate) => addDays(caseDate || today(), Number(state.settings.default_due_days ?? 5));

/** { cls, text, level } for an undelivered case's due date. level: 3 late, 2 today, 1 tomorrow, 0 later/none */
export function dueInfo(c) {
  if (c.challan_id) return { cls: 'text-bg-success', text: 'Delivered', level: 0 };
  if (!c.due_date) return { cls: 'text-bg-light border', text: 'No due date', level: 0 };
  const t = today();
  if (c.due_date < t) {
    const days = Math.round((Date.parse(t) - Date.parse(c.due_date)) / 864e5);
    return { cls: 'text-bg-danger', text: `${days} day${days > 1 ? 's' : ''} late`, level: 3 };
  }
  if (c.due_date === t) return { cls: 'text-bg-warning', text: 'Due today', level: 2 };
  if (c.due_date === addDays(t, 1)) return { cls: 'text-bg-info', text: 'Due tomorrow', level: 1 };
  return { cls: 'text-bg-light border', text: `Due ${fmtDate(c.due_date)}`, level: 0 };
}
export const dueBadge = (c) => { const d = dueInfo(c); return `<span class="badge ${d.cls}">${d.text}</span>`; };
export const stageBadge = (c) => (c.challan_id
  ? '<span class="badge text-bg-success">Delivered</span>'
  : `<span class="badge text-bg-primary-subtle text-primary-emphasis border">${esc(c.stage_name ?? '—')}</span>`);

/* ---------- QR job slips (2 per A4 page) ---------- */
export async function printSlips(caseIds) {
  const cases = await api('casesByIds', caseIds);
  if (!cases.length) return toast('No cases to print', 'warning');
  const [stages, qrs] = await Promise.all([api('listStages'), api('qrSvgs', cases.map((c) => caseCode(c.id)))]);
  const s = state.settings;
  const slip = (c, i) => `
    <div class="slip">
      <div class="slip-head"><b>${esc(s.lab_name)}</b><span>JOB SLIP</span></div>
      <div class="slip-top">
        <div class="slip-qr">${qrs[i]}<div class="code">${caseCode(c.id)}</div></div>
        <div class="slip-model"><div class="lbl">Model No.</div><div class="no">${c.model_no}</div>
          <div class="lbl">${fmtMonth(c.month_key)}</div>
          ${c.remake_of ? `<div class="remake">REMAKE of ${c.remake_of_model}</div>` : ''}</div>
        <table class="slip-info">
          <tr><th>Doctor</th><td>Dr. ${esc(c.doctor_name)}${c.clinic ? `, ${esc(c.clinic)}` : ''}</td></tr>
          <tr><th>Patient</th><td>${esc(c.patient_name)}</td></tr>
          <tr><th>Received</th><td>${fmtDate(c.case_date)}</td></tr>
          <tr><th>Due</th><td class="due">${fmtDate(c.due_date) || '—'}</td></tr>
          <tr><th>Notes</th><td>${esc(c.notes) || '&nbsp;'}${c.remake_reason ? ` <i>(${esc(c.remake_reason)})</i>` : ''}</td></tr>
        </table>
      </div>
      <table class="slip-work"><thead><tr><th>Work type</th><th>Tooth No.</th><th class="c">Qty</th></tr></thead>
        <tbody>${c.items.map((it) => `<tr><td>${esc(it.work_type)}</td><td>${esc(teethText(it.teeth)) || '—'}</td><td class="c">${it.qty}</td></tr>`).join('')}</tbody></table>
      <table class="slip-steps"><thead><tr><th>Stage</th><th>Done by</th><th>Date</th><th>Sign</th></tr></thead>
        <tbody>${stages.map((st) => `<tr><td>${esc(st.name)}</td><td></td><td></td><td></td></tr>`).join('')}</tbody></table>
    </div>`;
  printHtml(`<div class="doc-print slips">${cases.map(slip).join('')}</div>`);
}

/* ---------- scan dialog ---------- */
const AUTO_KEY = 'scanAutoAdvance';
const autoAdvance = () => localStorage.getItem(AUTO_KEY) === '1';

/**
 * Handle one scanned / typed code. With auto-advance on, the case moves to the next stage at once.
 * Returns the case (after any move).
 */
export async function handleCode(code) {
  const c = await api('caseByCode', code);
  if (autoAdvance() && canWork() && !c.challan_id && c.next_stage) {
    const moved = await api('advanceCase', { caseId: c.id });
    $(document).trigger('production:changed');
    toast(`Model ${moved.model_no} (${moved.patient_name}) → ${moved.stage_name}`);
    return { ...c, ...moved, moved: true };
  }
  return c;
}

/** Scan dialog: keeps focus in the code box so a USB scanner can scan case after case. */
export function openScan({ onChange = () => $(document).trigger('production:changed') } = {}) {
  const { $m } = openModal({
    title: '<i class="bi bi-qr-code-scan me-2"></i>Scan case', size: 'modal-lg', footer: false,
    body: `
      <div class="input-group input-group-lg mb-2">
        <span class="input-group-text"><i class="bi bi-upc-scan"></i></span>
        <input class="form-control" id="sc-code" placeholder="Scan the slip QR code, or type DLC:123" autocomplete="off">
        <button type="button" class="btn btn-primary" id="sc-go">Find</button>
      </div>
      <div class="form-check form-switch mb-3">
        <input class="form-check-input" type="checkbox" id="sc-auto" ${autoAdvance() ? 'checked' : ''} ${canWork() ? '' : 'disabled'}>
        <label class="form-check-label small" for="sc-auto">Move to the next stage as soon as a code is scanned</label>
      </div>
      <div id="sc-result"><p class="text-muted small mb-0">Scanner tip: most USB/Bluetooth scanners type the code and press Enter — just scan.</p></div>
      <div id="sc-log" class="small mt-3"></div>`
  });
  const $code = $m.find('#sc-code');
  const focus = () => setTimeout(() => $code.trigger('focus').trigger('select'), 50);
  $m.on('shown.bs.modal', focus);
  $m.find('#sc-auto').on('change', function () { localStorage.setItem(AUTO_KEY, this.checked ? '1' : '0'); focus(); });

  const render = (c) => {
    const i = c.stages.findIndex((s) => s.id === c.stage_id);
    $m.find('#sc-result').html(`
      <div class="card-box">
        <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
          <span class="fs-5 fw-bold">Model ${c.model_no}</span><span class="text-muted">${fmtMonth(c.month_key)}</span>
          ${dueBadge(c)} ${c.remake_of ? '<span class="badge text-bg-info">Remake</span>' : ''}
          <span class="ms-auto">${stageBadge(c)}</span>
        </div>
        <div class="mb-2"><b>${esc(c.patient_name)}</b> · Dr. ${esc(c.doctor_name)}</div>
        <div class="small mb-3">${c.items.map((it) => `<div>${esc(it.work_type)} ${teethHtml(it.teeth)} × ${it.qty}</div>`).join('')}</div>
        <div class="stage-track mb-3">${c.stages.map((s, k) => `<span class="${k < i ? 'done' : k === i ? 'now' : ''}">${esc(s.name)}</span>`).join('')}</div>
        ${c.challan_id ? `<div class="alert alert-success py-2 mb-0">Delivered on challan <b>${esc(c.challan_no ?? '')}</b>.</div>`
          : canWork() ? `
          <div class="row g-2 align-items-end">
            <div class="col-md-5"><label class="form-label small mb-1">Move to</label>
              <select class="form-select" id="sc-stage">${c.stages.map((s) => `<option value="${s.id}" ${s.id === (c.next_stage?.id ?? c.stage_id) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
            <div class="col-md-4"><label class="form-label small mb-1">Note (optional)</label>
              <input class="form-control" id="sc-note" placeholder="e.g. shade A2"></div>
            <div class="col-md-3 d-grid"><button type="button" class="btn btn-success" id="sc-move"><i class="bi bi-check2-circle me-1"></i>Move</button></div>
          </div>` : ''}
        <div class="mt-2"><button type="button" class="btn btn-link btn-sm px-0" id="sc-slip"><i class="bi bi-printer me-1"></i>Print job slip</button></div>
      </div>`);
    $m.find('#sc-slip').on('click', () => printSlips([c.id]).catch(toastError));
    $m.find('#sc-move').on('click', async () => {
      try {
        const moved = await api('moveCaseStage', { caseId: c.id, stageId: Number($m.find('#sc-stage').val()), note: $m.find('#sc-note').val() });
        logLine(moved);
        toast(`Model ${moved.model_no} → ${moved.stage_name}`);
        $m.find('#sc-result').empty();
        onChange?.();
        focus();
      } catch (e) { toastError(e); }
    });
  };
  const logLine = (c) => $m.find('#sc-log').prepend(
    `<div><i class="bi bi-check2 text-success me-1"></i>Model <b>${c.model_no}</b> · ${esc(c.patient_name)} → <b>${esc(c.stage_name)}</b></div>`);

  const find = async () => {
    const code = $code.val().trim();
    if (!code) return;
    try {
      const c = await handleCode(code);
      if (c.moved) { logLine(c); $m.find('#sc-result').empty(); onChange?.(); }
      else render(c);
    } catch (e) {
      $m.find('#sc-result').html(`<div class="alert alert-danger py-2">${esc(e.message)}</div>`);
    }
    $code.val('');
    // After a scan, Enter moves the case; otherwise wait for the next scan
    if ($m.find('#sc-move').length) setTimeout(() => $m.find('#sc-move').trigger('focus'), 50); else focus();
  };
  $code.on('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
  $m.find('#sc-go').on('click', find);
  return $m;
}

/** Stage history of one case. */
export async function openHistory(c) {
  const h = await api('caseHistory', c.id);
  openModal({
    title: `History · Model ${c.model_no} · ${esc(c.patient_name)}`, footer: false,
    body: h.length ? `<table class="table table-sm data mb-0"><thead><tr><th>When</th><th>Stage</th><th>By</th><th>Note</th></tr></thead><tbody>
      ${h.map((r) => `<tr><td class="text-nowrap">${fmtDate(r.at.slice(0, 10))} ${r.at.slice(11, 16)}</td><td>${esc(r.stage_name)}</td>
        <td>${esc(r.user_name ?? '—')}</td><td class="small">${esc(r.note)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="text-muted mb-0">No production history yet.</p>'
  });
}
