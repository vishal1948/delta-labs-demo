import { api, esc, fmtDate, toast, toastError, can, canWork, canOpen, teethHtml, debounce, openModal, confirmBox } from '../core.js';
import { dueInfo, dueBadge, printSlips, openScan, openHistory, handleCode } from '../scan.js';
import { go } from '../app.js';

const $ = window.jQuery;

export default async function production($page) {
  const doctors = await api('listDoctors');

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-kanban me-2 text-primary"></i>Production</h2>
      <div class="input-group input-group-sm ms-auto" style="width:300px">
        <span class="input-group-text"><i class="bi bi-upc-scan"></i></span>
        <input class="form-control" id="pr-scan" placeholder="Scan slip / type DLC:123 (F4)" autocomplete="off">
      </div>
      <button class="btn btn-outline-primary btn-sm" id="pr-scan-dlg" title="Scan dialog (F4)"><i class="bi bi-qr-code-scan"></i> Scan</button>
      <button class="btn btn-outline-secondary btn-sm" id="pr-slips" title="Print QR job slips for the cases shown"><i class="bi bi-printer"></i> Slips</button>
      ${can('production.stages') ? '<button class="btn btn-outline-secondary btn-sm" id="pr-stages"><i class="bi bi-list-ol"></i> Stages</button>' : ''}
    </div>
    <div class="row g-3 mb-3" id="pr-stats"></div>
    <div class="d-flex gap-2 mb-3 filters flex-wrap align-items-center">
      <select class="form-select form-select-sm" id="pr-doctor" style="width:220px">
        <option value="">All doctors</option>
        ${doctors.map((d) => `<option value="${d.id}">Dr. ${esc(d.name)}</option>`).join('')}
      </select>
      <input class="form-control form-control-sm" id="pr-search" style="width:240px" placeholder="Search patient, doctor, model no…">
      <div class="btn-group btn-group-sm" id="pr-due">
        <button class="btn btn-outline-secondary active" data-due="">All</button>
        <button class="btn btn-outline-danger" data-due="3">Late</button>
        <button class="btn btn-outline-warning" data-due="2">Due today</button>
        <button class="btn btn-outline-info" data-due="1">Due tomorrow</button>
      </div>
      ${canWork() ? '<span class="small text-muted ms-auto"><i class="bi bi-arrows-move me-1"></i>Drag cards between columns, or use ◀ ▶</span>' : ''}
    </div>
    <div class="board" id="pr-board"></div>`);

  let data = { stages: [], cases: [] };
  // Due filter: '' = all, '3' late, '2' due today, '1' due tomorrow (exact, so it matches the counts above the board).
  // The Dashboard cards hand over a filter through sessionStorage.
  let due = sessionStorage.getItem('prodDue') ?? '';
  sessionStorage.removeItem('prodDue');
  const shown = () => data.cases.filter((c) => !due || dueInfo(c).level === Number(due));

  const card = (c, k, last) => {
    const d = dueInfo(c);
    return `
      <div class="pcard due-${d.level}" data-id="${c.id}" ${canWork() ? 'draggable="true"' : ''}>
        <div class="d-flex align-items-center gap-1 mb-1">
          <span class="fw-bold">Model ${c.model_no}</span>
          <span class="text-muted small">${c.month_key.slice(5)}/${c.month_key.slice(2, 4)}</span>
          ${c.remake_of ? '<span class="badge text-bg-info">Remake</span>' : ''}
          <span class="ms-auto">${dueBadge(c)}</span>
        </div>
        <div class="small"><b>${esc(c.patient_name)}</b> · Dr. ${esc(c.doctor_name)}</div>
        <div class="small text-muted">${c.items.map((i) => `<div>${esc(i.work_type)} ${teethHtml(i.teeth)}</div>`).join('')}</div>
        <div class="d-flex align-items-center gap-1 mt-1">
          <span class="text-muted" style="font-size:11px" title="In this stage since">${c.stage_at ? fmtDate(c.stage_at.slice(0, 10)) : ''}</span>
          <span class="ms-auto"></span>
          <button class="btn btn-light btn-xs act-hist" title="History"><i class="bi bi-clock-history"></i></button>
          <button class="btn btn-light btn-xs act-slip" title="Print job slip"><i class="bi bi-qr-code"></i></button>
          ${canWork() ? `
            <button class="btn btn-light btn-xs act-prev" title="Back one stage" ${k === 0 ? 'disabled' : ''}><i class="bi bi-chevron-left"></i></button>
            <button class="btn btn-primary btn-xs act-next" title="Next stage" ${last ? 'disabled' : ''}><i class="bi bi-chevron-right"></i></button>` : ''}
        </div>
      </div>`;
  };

  const draw = () => {
    const list = shown();
    const n = data.stages.length;
    $('#pr-board').html(data.stages.map((s, k) => {
      const col = list.filter((c) => c.stage_id === s.id || (k === 0 && !data.stages.some((x) => x.id === c.stage_id)));
      return `
        <div class="bcol" data-stage="${s.id}">
          <div class="bcol-head"><span>${esc(s.name)}</span><span class="badge text-bg-secondary">${col.length}</span></div>
          <div class="bcol-body">${col.map((c) => card(c, k, k === n - 1)).join('') || '<div class="bcol-empty">—</div>'}</div>
          ${k === n - 1 && col.length ? `<div class="bcol-foot small text-muted">Ready → ${canOpen('challans')
            ? '<a href="#" class="act-challan">make a delivery challan</a>' : 'make a delivery challan'}</div>` : ''}
        </div>`;
    }).join(''));
    drawStats();
  };

  // Counts come from the cases loaded for the board, so they follow the doctor / search filter and match what a click shows.
  const drawStats = () => {
    const count = (lvl) => data.cases.filter((c) => dueInfo(c).level === lvl).length;
    const stat = (icon, color, v, l, d) => `<div class="col-6 col-xl-3"><div class="stat ${due === d ? 'active' : ''}" role="button" data-due="${d}"
      title="${d ? 'Show only these cases' : 'Show all cases'}">
      <div class="ic bg-${color}-subtle text-${color}"><i class="bi bi-${icon}"></i></div>
      <div><div class="v">${v}</div><div class="l">${l}</div></div></div></div>`;
    $('#pr-stats').html(
      stat('exclamation-octagon', 'danger', count(3), 'Late (past due date)', '3')
      + stat('alarm', 'warning', count(2), 'Due today', '2')
      + stat('calendar-event', 'info', count(1), 'Due tomorrow', '1')
      + stat('gear-wide-connected', 'primary', data.cases.length, 'In production', ''));
  };

  const load = async () => {
    data = await api('production', { doctorId: Number($('#pr-doctor').val()) || null, search: $('#pr-search').val() });
    draw();
  };

  const setDue = (v) => {
    due = v;
    $('#pr-due .btn').removeClass('active').filter(`[data-due="${v}"]`).addClass('active');
    draw();
  };
  setDue(due);
  $('#pr-due').on('click', '.btn', function () { setDue(this.dataset.due); });
  $('#pr-stats').on('click', '.stat', function () { setDue(this.dataset.due); });
  $('#pr-doctor').on('change', () => load().catch(toastError));
  $('#pr-search').on('input', debounce(() => load().catch(toastError)));

  const byId = (el) => data.cases.find((c) => c.id === $(el).closest('.pcard').data('id'));
  const move = async (c, stageId) => {
    try { const m = await api('moveCaseStage', { caseId: c.id, stageId }); toast(`Model ${m.model_no} → ${m.stage_name}`); await load(); }
    catch (e) { toastError(e); }
  };
  const stageIdx = (c) => Math.max(0, data.stages.findIndex((s) => s.id === c.stage_id));
  $('#pr-board')
    .on('click', '.act-next', function () { const c = byId(this); move(c, data.stages[stageIdx(c) + 1].id); })
    .on('click', '.act-prev', function () { const c = byId(this); move(c, data.stages[stageIdx(c) - 1].id); })
    .on('click', '.act-slip', function () { printSlips([byId(this).id]).catch(toastError); })
    .on('click', '.act-hist', function () { openHistory(byId(this)).catch(toastError); })
    .on('click', '.act-challan', (e) => { e.preventDefault(); go('challans'); })
    // drag & drop between columns
    .on('dragstart', '.pcard', function (e) { e.originalEvent.dataTransfer.setData('text/plain', String($(this).data('id'))); $(this).addClass('dragging'); })
    .on('dragend', '.pcard', function () { $(this).removeClass('dragging'); })
    .on('dragover', '.bcol', function (e) { if (canWork()) { e.preventDefault(); $(this).addClass('drop'); } })
    .on('dragleave', '.bcol', function () { $(this).removeClass('drop'); })
    .on('drop', '.bcol', function (e) {
      e.preventDefault();
      $(this).removeClass('drop');
      const c = data.cases.find((x) => x.id === Number(e.originalEvent.dataTransfer.getData('text/plain')));
      const stageId = Number(this.dataset.stage);
      if (c && c.stage_id !== stageId) move(c, stageId);
    });

  // Scan box: the scanner types the code + Enter
  $('#pr-scan').on('keydown', async function (e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = this.value.trim();
    this.value = '';
    if (!code) return;
    try {
      const c = await handleCode(code);
      if (c.moved) await load();
      else { const $m = openScan(); $m.find('#sc-code').val(code); $m.find('#sc-go').trigger('click'); }
    } catch (err) { toastError(err); }
  });
  $('#pr-scan-dlg').on('click', () => openScan());
  $('#pr-slips').on('click', () => {
    const ids = shown().map((c) => c.id);
    if (!ids.length) return toast('No cases shown', 'warning');
    printSlips(ids).catch(toastError);
  });
  $('#pr-stages').on('click', () => editStages(load).catch(toastError));
  // reload when any scan dialog (also F4) moves a case
  $(document).off('production:changed').on('production:changed', () => { if ($('#pr-board').length) load().catch(toastError); });

  await load();
  $('#pr-scan').trigger('focus');
}

/** Admin: add, rename, reorder, delete production stages. */
async function editStages(onChange) {
  const { $m } = openModal({
    title: 'Production stages', footer: false,
    body: `
      <p class="small text-muted">Cases move through these stages in order. New cases start at the first; delivery (challan) puts them at the last.</p>
      <ul class="list-group mb-3" id="st-list"></ul>
      <div class="input-group input-group-sm"><input class="form-control" id="st-new" placeholder="New stage name">
        <button type="button" class="btn btn-primary" id="st-add"><i class="bi bi-plus-lg"></i> Add</button></div>`
  });
  const load = async () => {
    const list = await api('listStages');
    $m.find('#st-list').html(list.map((s, i) => `
      <li class="list-group-item d-flex align-items-center gap-2 py-1" data-id="${s.id}">
        <span class="text-muted small" style="width:18px">${i + 1}</span>
        <input class="form-control form-control-sm st-name" value="${esc(s.name)}">
        <span class="badge text-bg-light border" title="Cases at this stage now">${s.active_cases}</span>
        <button type="button" class="btn btn-light btn-sm st-up" ${i === 0 ? 'disabled' : ''}><i class="bi bi-arrow-up"></i></button>
        <button type="button" class="btn btn-light btn-sm st-down" ${i === list.length - 1 ? 'disabled' : ''}><i class="bi bi-arrow-down"></i></button>
        <button type="button" class="btn btn-outline-danger btn-sm st-del"><i class="bi bi-trash"></i></button>
      </li>`).join(''));
  };
  const id = (el) => $(el).closest('li').data('id');
  const run = async (fn) => { try { await fn(); await load(); await onChange(); } catch (e) { toastError(e); } };
  $m.on('change', '.st-name', function () { run(() => api('saveStage', { id: id(this), name: this.value })); })
    .on('click', '.st-up', function () { run(() => api('moveStageOrder', { id: id(this), dir: -1 })); })
    .on('click', '.st-down', function () { run(() => api('moveStageOrder', { id: id(this), dir: 1 })); })
    .on('click', '.st-del', async function () {
      const name = $(this).closest('li').find('.st-name').val();
      if (await confirmBox(`Delete stage <b>${esc(name)}</b>?`)) run(() => api('deleteStage', id(this)));
    });
  $m.find('#st-add').on('click', () => run(async () => { await api('saveStage', { name: $m.find('#st-new').val() }); $m.find('#st-new').val(''); }));
  await load();
}
