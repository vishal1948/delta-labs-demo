/**
 * Tooth chart drawn as upper and lower arches, coloured by work type, with a work type palette beside it.
 * Flow: click teeth (or drag across them, or click a quadrant label) to select -> click a work type -> done.
 * The chart only draws and selects; the caller owns which tooth has which work type.
 * Teeth are named Palmer style: UR1..UR8, UL1..UL8, LR1..LR8, LL1..LL8.
 */
import { esc } from './core.js';

const $ = window.jQuery;
const DESC = [8, 7, 6, 5, 4, 3, 2, 1];
const ASC = [1, 2, 3, 4, 5, 6, 7, 8];
const QUADS = ['UR', 'UL', 'LR', 'LL'];
const SVGNS = 'http://www.w3.org/2000/svg';
export const quadTeeth = (q) => ASC.map((n) => q + n);

/** Black or white text, whichever reads better on `hex`. */
export function textOn(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  if (!m) return '#fff';
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#1b1f24' : '#fff';
}
export const wtColor = (w) => w?.color || '#6c757d';

const sortTeeth = (list) => [...list].sort((a, b) => QUADS.indexOf(a.slice(0, 2)) - QUADS.indexOf(b.slice(0, 2)) || a[2] - b[2]);

/* ---------- arch drawing ----------
 * Teeth sit along two half-ellipses (upper opens down, lower opens up), sized by typical tooth widths (mm).
 * Viewer's left is the patient's right, as on a dental chart. */
const SIZE = { // [width along the arch, depth] for teeth 1..8
  upper: [[8.5, 7], [6.5, 6.5], [7.5, 8], [7, 9], [6.5, 9], [10, 11], [9, 10.5], [8.5, 10]],
  lower: [[5.5, 6], [6, 6], [7, 7.5], [7, 8], [7, 8], [11, 10.5], [10, 10], [9.5, 9.5]]
};
const VB = { w: 440, h: 500, cx: 220, rx: 172, ry: 160, upperY: 215, lowerY: 285, gap: 3 };
const f1 = (n) => n.toFixed(1);

function archTeeth(jaw) {
  const [R, L] = jaw === 'upper' ? ['UR', 'UL'] : ['LR', 'LL'];
  const cy = jaw === 'upper' ? VB.upperY : VB.lowerY;
  const dir = jaw === 'upper' ? -1 : 1;
  const teeth = [...DESC.map((n) => [R + n, n]), ...ASC.map((n) => [L + n, n])];
  const dims = teeth.map(([, n]) => SIZE[jaw][n - 1]);

  // sample the half-ellipse: patient's right molars -> front -> left molars
  const N = 600, pts = [], len = [0];
  for (let i = 0; i <= N; i++) {
    const a = Math.PI - (Math.PI * i) / N;
    pts.push([VB.cx + VB.rx * Math.cos(a), cy + dir * VB.ry * Math.sin(a)]);
    if (i) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const scale = (len[N] - VB.gap * (teeth.length - 1)) / dims.reduce((s, d) => s + d[0], 0);
  const at = (d) => {
    let i = len.findIndex((l) => l >= d);
    if (i < 1) i = 1;
    const f = (d - len[i - 1]) / (len[i] - len[i - 1] || 1);
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, ang: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI };
  };

  let pos = 0;
  const body = teeth.map(([t, n], i) => {
    const w = dims[i][0] * scale, h = dims[i][1] * scale * 1.2;
    const c = at(pos + w / 2);
    pos += w + VB.gap;
    const r = Math.min(w, h) * (n >= 6 ? 0.32 : 0.45);
    return `<g class="tooth" data-t="${t}" tabindex="0" role="button" aria-label="Tooth ${t}"><title>${t}</title>
      <rect class="shape" x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(r)}"
        transform="translate(${f1(c.x)} ${f1(c.y)}) rotate(${f1(c.ang)})"/>
      <text x="${f1(c.x)}" y="${f1(c.y)}">${n}</text></g>`;
  }).join('');
  return `<g class="row-teeth ${jaw}">${body}</g>`;
}

const qlabel = (q, x, y) => `<g class="qlabel" data-q="${q}" tabindex="0" role="button" aria-label="Select all ${q}">
  <title>Select all ${q}</title><rect x="${x - 22}" y="${y - 13}" width="44" height="26" rx="13"/><text x="${x}" y="${y}">${q}</text></g>`;

function archSvg() {
  const mid = (VB.upperY + VB.lowerY) / 2;
  return `
  <svg class="tooth-arch" viewBox="0 0 ${VB.w} ${VB.h}" xmlns="${SVGNS}">
    <line class="midline" x1="${VB.cx}" y1="${VB.upperY - VB.ry + 45}" x2="${VB.cx}" y2="${VB.lowerY + VB.ry - 45}"/>
    <line class="midline" x1="${VB.cx - VB.rx + 45}" y1="${mid}" x2="${VB.cx + VB.rx - 45}" y2="${mid}"/>
    <text class="side" x="8" y="${mid}">R</text>
    <text class="side" x="${VB.w - 8}" y="${mid}">L</text>
    <text class="jaw" x="${VB.cx}" y="${VB.upperY - 62}">Upper</text>
    <text class="jaw" x="${VB.cx}" y="${VB.lowerY + 72}">Lower</text>
    ${qlabel('UR', VB.cx - 62, VB.upperY - 22)}${qlabel('UL', VB.cx + 62, VB.upperY - 22)}
    ${qlabel('LR', VB.cx - 62, VB.lowerY + 22)}${qlabel('LL', VB.cx + 62, VB.lowerY + 22)}
    ${archTeeth('upper')}${archTeeth('lower')}
  </svg>`;
}

/**
 * @param $host       container
 * @param workTypes   [{id, name, color}]
 * @param workOf(t)   -> work type for tooth t, or null
 * @param onAssign(teeth, workTypeId | null)   null = clear
 */
export function toothChart($host, { workTypes, workOf, onAssign }) {
  const search = workTypes.length > 12;
  $host.html(`
    <div class="tc-layout">
      <div class="tc-chart">${archSvg()}</div>
      <div class="tc-palette">
        <div class="tc-status"></div>
        ${search ? '<input class="form-control form-control-sm mb-2 wt-q" placeholder="Search work type…">' : ''}
        <div class="wt-grid">
          ${workTypes.map((w) => `
            <button type="button" class="wt-btn" data-id="${w.id}" title="${esc(w.name)}"
              style="background:${wtColor(w)};color:${textOn(wtColor(w))}"><span>${esc(w.name)}</span></button>`).join('')}
        </div>
        ${workTypes.length ? '' : '<div class="text-muted small p-2">No work types yet. Add them under Work Types.</div>'}
      </div>
    </div>`);

  const selected = new Set();
  const $status = $host.find('.tc-status');
  const $palette = $host.find('.tc-palette');

  const paint = () => {
    $host.find('.tooth').each(function () {
      const t = this.dataset.t;
      const w = workOf(t);
      const c = w ? wtColor(w) : '';
      $(this).toggleClass('on', Boolean(w)).toggleClass('sel', selected.has(t));
      $(this).find('.shape').css('fill', c);
      $(this).find('text').css('fill', w ? textOn(c) : '');
      this.querySelector('title').textContent = w ? `${t} · ${w.name}` : t;
    });
    const list = sortTeeth(selected);
    const kinds = new Set(list.map((t) => workOf(t)?.id ?? null));
    const current = kinds.size === 1 ? [...kinds][0] : null;
    $palette.toggleClass('waiting', !list.length);
    $palette.find('.wt-btn').each(function () {
      const on = Number(this.dataset.id) === current;
      $(this).toggleClass('current', on).find('.bi').remove();
      if (on) $(this).prepend('<i class="bi bi-check-lg"></i>');
    });
    $status.toggleClass('active', list.length > 0).html(list.length ? `
      <div class="tc-step"><i class="bi bi-arrow-down-circle-fill"></i> Now pick a work type for
        <b>${list.length === 1 ? 'tooth ' + list[0] : list.length + ' teeth'}</b></div>
      <div class="mt-1">
        ${list.some((t) => workOf(t)) ? '<button type="button" class="btn btn-link btn-sm text-danger p-0 me-3 tc-clear"><i class="bi bi-eraser"></i> Remove work</button>' : ''}
        <button type="button" class="btn btn-link btn-sm p-0 tc-unsel">Cancel selection</button></div>` : `
      <div class="text-muted"><b>1.</b> Click teeth on the chart (or drag across them).<br><b>2.</b> Pick a work type below.</div>`);
  };

  // click / drag to select. The first tooth decides whether the drag selects or deselects, and the drag
  // covers every tooth between where it started and the pointer, so fast moves skip nothing.
  let drag = null;
  $host.on('mousedown', '.tooth', function (e) {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    this.focus();
    const t = this.dataset.t;
    drag = { add: !selected.has(t), base: new Set(selected), from: this, teeth: $(this).closest('.row-teeth').find('.tooth').toArray() };
    drag.add ? selected.add(t) : selected.delete(t);
    paint();
  });
  $host.on('mouseenter', '.tooth', function () {
    if (drag === null) return;
    const i = drag.teeth.indexOf(drag.from), j = drag.teeth.indexOf(this);
    const range = j >= 0 ? drag.teeth.slice(Math.min(i, j), Math.max(i, j) + 1) : [drag.from, this];
    selected.clear();
    drag.base.forEach((x) => selected.add(x));
    range.forEach((el) => (drag.add ? selected.add(el.dataset.t) : selected.delete(el.dataset.t)));
    paint();
  });
  const endDrag = () => { drag = null; };
  document.addEventListener('mouseup', endDrag);

  const toggleQuad = (q) => {
    const all = quadTeeth(q);
    const full = all.every((t) => selected.has(t));
    all.forEach((t) => (full ? selected.delete(t) : selected.add(t)));
    paint();
  };
  $host.on('click', '.qlabel', function () { toggleQuad(this.dataset.q); });
  // keyboard: Enter/Space on a focused tooth or quadrant label
  $host.on('keydown', '.tooth, .qlabel', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (this.dataset.q) return toggleQuad(this.dataset.q);
    const t = this.dataset.t;
    selected.has(t) ? selected.delete(t) : selected.add(t);
    paint();
  });

  const apply = (id) => {
    const list = sortTeeth(selected);
    selected.clear();
    onAssign(list, id);
    paint();
  };
  $palette.on('click', '.wt-btn', function () {
    if (!selected.size) {
      $status.addClass('nudge');
      setTimeout(() => $status.removeClass('nudge'), 600);
      return;
    }
    apply(Number(this.dataset.id));
  });
  $status.on('click', '.tc-clear', () => apply(null));
  $status.on('click', '.tc-unsel', () => { selected.clear(); paint(); });
  $palette.on('input', '.wt-q', function () {
    const q = this.value.toLowerCase();
    $palette.find('.wt-btn').each(function () { $(this).toggle(this.title.toLowerCase().includes(q)); });
  });
  $host.on('keydown', (e) => {
    if (e.key === 'Escape' && selected.size) { e.stopPropagation(); selected.clear(); paint(); }
  });

  paint();
  return {
    paint,
    reset: () => { selected.clear(); paint(); },
    destroy: () => document.removeEventListener('mouseup', endDrag)
  };
}
