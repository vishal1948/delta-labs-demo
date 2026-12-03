/* Printable documents (challan, invoice, statement) and Print / PDF / WhatsApp actions. */
import { api, esc, money, fmtDate, teethText, state, printHtml, toast, toastError, openModal } from './core.js';

const $ = window.jQuery;

/* ---------- amount in words (Indian numbering) ---------- */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));
const three = (n) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + two(n % 100) : '') : two(n));
function words(n) {
  const parts = [];
  const cr = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const th = Math.floor(n / 1e3); n %= 1e3;
  if (cr) parts.push(words(cr) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (th) parts.push(two(th) + ' Thousand');
  if (n) parts.push(three(n));
  return parts.join(' ');
}
export function inWords(amount) {
  const neg = amount < 0;
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  let s = (rupees ? words(rupees) : 'Zero') + ' Rupees';
  if (paise) s += ' and ' + two(paise) + ' Paise';
  return (neg ? 'Minus ' : '') + s + ' Only';
}

/* ---------- PDF password + file names ---------- */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const monthName = (key) => MONTHS[Number(key.slice(5, 7)) - 1];
/** "2026-11","2026-11" -> "November 2026"; "2026-10","2026-11" -> "October-November 2026"; across years keeps both years. */
export function periodLabel(from, to) {
  if (!from) return '';
  if (from === to) return `${monthName(from)} ${from.slice(0, 4)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${monthName(from)}-${monthName(to)} ${to.slice(0, 4)}`;
  return `${monthName(from)} ${from.slice(0, 4)}-${monthName(to)} ${to.slice(0, 4)}`;
}
/** Line for the WhatsApp message telling the doctor how to open a locked PDF. */
const lockNote = (phone) => {
  const mode = state.settings.pdf_lock;
  if (mode === 'phone' && String(phone ?? '').replace(/\D/g, '').length >= 10)
    return '\nThe PDF is password protected. Password: your registered 10-digit mobile number.';
  return mode === 'phone' || mode === 'lab' ? '\nThe PDF is password protected. Please use the password shared by the lab.' : '';
};

/* ---------- shared pieces ---------- */
function labHead(title) {
  const s = state.settings;
  return `
    <div class="head">
      <h1>${esc(s.lab_name)}</h1>
      ${s.address ? `<div>${esc(s.address)}</div>` : ''}
      <div>${[s.contact_name, s.phone && 'Ph: ' + s.phone, s.email].filter(Boolean).map(esc).join(' · ')}</div>
      ${s.gstin ? `<div>GSTIN: <b>${esc(s.gstin)}</b></div>` : ''}
      <div class="doc-title">${title}</div>
    </div>`;
}
const toLine = (d) => `<b>Dr. ${esc(d.doctor_name ?? d.name)}</b>${d.clinic ? ', ' + esc(d.clinic) : ''}${d.location ? ', ' + esc(d.location) : ''}
  ${d.doctor_phone ?? d.phone ? `<br>Ph: ${esc(d.doctor_phone ?? d.phone)}` : ''}
  ${d.doctor_gstin ? `<br>GSTIN: ${esc(d.doctor_gstin)}` : ''}`;
const remakeTag = (c) => (c.remake_of ? `<span class="tag">Remake${c.remake_free ? ' · free' : ''}</span>` : '');

/** One row per work item, case columns merged. `extra(c)` adds leading case-level cells. */
function caseLines(cases, { extraHead = '', extra = () => '' } = {}) {
  let sr = 0;
  const body = cases.flatMap((c) => c.items.map((i, k) => {
    const span = `rowspan="${c.items.length}"`;
    return `<tr>
      ${k === 0 ? `<td ${span} class="c">${++sr}</td>${extra(c, span)}
        <td ${span}>${fmtDate(c.case_date)}</td>
        <td ${span} class="c"><b>${c.model_no}</b></td>
        <td ${span}>${esc(c.patient_name)}${remakeTag(c)}</td>` : ''}
      <td>${esc(i.work_type)}</td>
      <td>${esc(teethText(i.teeth)) || '—'}</td>
      <td class="c">${i.qty}</td>
      <td class="r">${money(i.rate)}</td>
      <td class="r">${money(i.amount)}</td>
    </tr>`;
  })).join('');
  const head = `<tr><th>Sr</th>${extraHead}<th>Date</th><th>Model No.</th><th>Patient</th><th>Work Type</th>
    <th>Tooth No.</th><th>Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>`;
  return { head, body };
}

/* ---------- delivery challan ---------- */
export function challanDoc(ch) {
  const { head, body } = caseLines(ch.cases);
  const s = state.settings;
  const html = `
    <div class="doc-print">
      ${labHead('DELIVERY CHALLAN')}
      <table class="meta"><tr>
        <td><b>To:</b> ${toLine(ch)}</td>
        <td class="r"><b>Challan No:</b> ${esc(ch.challan_no)}<br><b>Date:</b> ${fmtDate(ch.challan_date)}</td>
      </tr></table>
      <table>
        <thead>${head}</thead>
        <tbody>${body}</tbody>
        <tfoot><tr><th colspan="6" class="r">Total</th><th class="c">${ch.tooth_qty}</th><th></th>
          <th class="r">${money(ch.total)}</th></tr></tfoot>
      </table>
      <div class="sign"><div>Receiver's signature</div><div>For ${esc(s.lab_name)}</div></div>
    </div>`;
  return {
    html, folder: 'Challans', name: `Challan ${ch.challan_no} - Dr ${ch.doctor_name}`,
    phone: ch.doctor_phone, doctor: ch.doctor_name, doctorId: ch.doctor_id,
    text: `Dear Dr. ${ch.doctor_name},\nPlease find delivery challan ${ch.challan_no} dated ${fmtDate(ch.challan_date)}`
      + ` (${ch.cases.length} case(s), ${ch.tooth_qty} unit(s), ${money(ch.total)}).` + lockNote(ch.doctor_phone) +`\n\n- ${s.lab_name}`
  };
}

/* ---------- invoice as CASH / CREDIT MEMO on the Lab or Studio letterhead ---------- */
export const BRAND_LABELS = { lab: 'Lab', studio: 'Studio' };
/** Letterhead details for 'lab' / 'studio' from Lab Settings. */
export function brandInfo(brand) {
  const s = state.settings;
  const g = (f) => s[`brand_${brand}_${f}`] ?? '';
  return {
    key: brand, name: g('name') || s.lab_name, sub: g('sub'), person: g('person'), address: g('address'), email: g('email'),
    logo: g('logo'), upi: g('upi'), bank: g('bank'), phones: g('phones').split(/[\n,]+/).map((p) => p.trim()).filter(Boolean),
    get full() { return [this.name, this.sub].filter(Boolean).join(' '); }
  };
}

const TOOTH_SVG = `<svg viewBox="0 0 20 22" class="memo-tooth" aria-hidden="true"><path fill="none" stroke="#fff" stroke-width="1.6"
  d="M6 2.5C3.4 2.5 2 4.6 2 7c0 2 .8 3.6 1.5 5.6.6 1.8.8 4 1.3 6 .3 1.3 1.8 1.4 2.1 0l1-4.1c.3-1 1.6-1 1.9 0l1 4.1c.3 1.4 1.8 1.3 2.1 0 .5-2 .7-4.2 1.3-6C15 10.6 15.8 9 15.8 7c0-2.4-1.4-4.5-4-4.5-1.6 0-2.3 1-3.9 1S7.6 2.5 6 2.5z"/></svg>`;

/** Palmer box: UR | UL over LR | LL, digits counted from the midline (UR/LR shown 8→1, UL/LL 1→8). */
function teethBox(items) {
  const all = new Set(items.flatMap((i) => i.teeth));
  const q = (quad, rev) => {
    const n = [1, 2, 3, 4, 5, 6, 7, 8].filter((d) => all.has(quad + d));
    return (rev ? n.reverse() : n).join(' ');
  };
  return `<table class="memo-quad"><tr><td class="ur">${q('UR', true)}</td><td class="ul">${q('UL')}</td></tr>
    <tr><td class="lr">${q('LR', true)}</td><td class="ll">${q('LL')}</td></tr></table>`;
}

const MEMO_ROWS = 12;

/** UPI payment link (NPCI format) to the letterhead's account; the amount is filled in when something is due. */
function upiLink(b, inv) {
  const q = [`pa=${b.upi}`, `pn=${encodeURIComponent(b.full)}`];
  if (inv.balance > 0) q.push(`am=${inv.balance.toFixed(2)}`);
  q.push('cu=INR', `tn=${encodeURIComponent(`Bill ${inv.invoice_no}`)}`);
  return `upi://pay?${q.join('&')}`;
}

/** Bank details + scan-to-pay QR of the chosen letterhead, under the totals on the last page. */
function payBlock(b, inv, qrSvg) {
  if (!b.bank && !qrSvg) return '';
  const due = inv.balance > 0 ? ` <b>₹${inv.balance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b>` : '';
  return `<table class="memo-pay"><tr>
    <td class="memo-bank">
      ${b.bank ? `<div class="memo-pay-h">BANK DETAILS :</div><div class="memo-bank-text">${esc(b.bank)}</div>` : ''}
      ${b.upi ? `<div class="memo-upi">UPI ID : <b>${esc(b.upi)}</b></div>` : ''}
      <div class="memo-pay-note">Please share the payment details after paying.</div>
    </td>
    ${qrSvg ? `<td class="memo-qr">${qrSvg}<div class="memo-qr-cap">Scan &amp; pay${due}</div>
      <div class="memo-qr-apps">GPay · PhonePe · Paytm · any UPI app</div></td>` : ''}
  </tr></table>`;
}

export async function invoiceDoc(inv) {
  const s = state.settings;
  const b = brandInfo(inv.brand || 'lab');
  const qrSvg = b.upi ? (await api('qrSvgs', upiLink(b, inv)))[0] : '';
  const period = periodLabel(inv.period_from, inv.period_to);
  const pending = Math.round((inv.balance - inv.total) * 100) / 100; // other dues, after payments
  const pages = [];
  for (let i = 0; i < Math.max(inv.cases.length, 1); i += MEMO_ROWS) pages.push(inv.cases.slice(i, i + MEMO_ROWS));

  const head = `
    <div class="memo-head">
      <div class="memo-left"><div>CASH/CREDIT MEMO</div><div class="memo-no">No. : <b>${esc(inv.invoice_no)}</b></div></div>
      <div class="memo-center">
        ${b.logo ? `<img class="memo-logo" src="${esc(b.logo)}" alt="">` : `<div class="memo-banner">${TOOTH_SVG}<span>${esc(b.name)}</span></div>`}
        ${b.sub ? `<div class="memo-sub">${esc(b.sub)}</div>` : ''}
        ${b.address ? `<div class="memo-addr">${esc(b.address)}</div>` : ''}
        ${b.email ? `<div class="memo-email">E-mail: ${esc(b.email)}</div>` : ''}
      </div>
      <div class="memo-right">
        ${b.person ? `<div class="memo-person">${esc(b.person)}</div>` : ''}
        ${b.phones.length ? `<div class="memo-cell">CELL: ${b.phones.map(esc).join('<br>')}</div>` : ''}
        <div class="memo-date">Date : <b>${fmtDate(inv.invoice_date)}</b></div>
        <div>Billing Month : <b>${esc(period)}</b></div>
      </div>
    </div>
    <div class="memo-to">To, <span>Dr. ${esc(inv.doctor_name)}${inv.clinic ? ', ' + esc(inv.clinic) : ''}${inv.location ? ', ' + esc(inv.location) : ''}</span></div>`;

  // "Amount Rs." column: plain numbers like the printed memo (no ₹ sign)
  const amt = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const row = (c, n) => c ? `<tr>
      <td class="c">${n}</td><td class="c"><b>${c.model_no}</b></td>
      <td class="c">${esc(c.challan_no ?? '')}</td><td class="c">${fmtDate(c.challan_date)}</td>
      <td class="memo-teeth">${teethBox(c.items)}</td>
      <td>${esc(c.patient_name)}${remakeTag(c)}</td>
      <td>${c.items.map((i) => `<div>${esc(i.work_type)}${i.qty > 1 ? ` × ${i.qty}` : ''}</div>`).join('')}</td>
      <td class="r">${c.items.length > 1 ? c.items.map((i) => `<div>${amt(i.amount)}</div>`).join('') : amt(c.total)}</td></tr>`
    : `<tr><td class="c">${n}</td><td></td><td></td><td></td><td class="memo-teeth">${teethBox([])}</td><td></td><td></td><td></td></tr>`;

  const r2 = (x) => Math.round(x * 100) / 100;
  let before = 0;
  const html = `<div class="doc-print memo">${pages.map((list, p) => {
    const last = p === pages.length - 1;
    const pageTotal = r2(list.reduce((t, c) => t + c.total, 0));
    const tr = (l, v, cls = '') => `<tr class="${cls}"><td class="lbl">${l}</td><td class="r">${v}</td></tr>`;
    const totals = !last ? tr('Page Total', amt(pageTotal)) + tr('Carried forward', amt(r2(before + pageTotal)))
      : tr('Page Total', amt(pageTotal))
        + (before ? tr('Earlier pages', amt(before)) : '')
        + (inv.discount ? tr('Discount', '− ' + amt(inv.discount)) : '')
        + (inv.cgst ? tr(`CGST ${inv.gst_percent / 2}%`, amt(inv.cgst)) + tr(`SGST ${inv.gst_percent / 2}%`, amt(inv.sgst)) : '')
        + (inv.igst ? tr(`IGST ${inv.gst_percent}%`, amt(inv.igst)) : '')
        + (inv.round_off ? tr('Round off', (inv.round_off > 0 ? '+ ' : '− ') + amt(Math.abs(inv.round_off))) : '')
        + (inv.discount || inv.cgst || inv.igst || inv.round_off || before ? tr('Bill amount', amt(inv.total)) : '')
        + tr('Pending', amt(pending))
        + tr('TOTAL', amt(inv.balance), 'grand');
    const rows = Array.from({ length: MEMO_ROWS }, (_, k) => row(list[k], p * MEMO_ROWS + k + 1)).join('');
    before = r2(before + pageTotal);
    return `<div class="memo-page">
      ${head}
      <table class="memo-table">
        <thead><tr><th class="c">No</th><th class="c">Model No</th><th class="c">Delivery Note</th><th class="c">Delivery Date</th>
          <th class="c">Teeth No.</th><th class="c">Patients Name</th><th class="c">Particulars</th><th class="c">Amount Rs.</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <table class="memo-foot"><tr>
        <td class="memo-words">${last ? `Amount (in words) <b>${inWords(inv.balance)}</b>` : `Continued on page ${p + 2} of ${pages.length}`}</td>
        <td class="memo-totals"><table>${totals}</table></td>
      </tr></table>
      ${last && inv.notes ? `<div class="note"><b>Notes:</b> ${esc(inv.notes)}</div>` : ''}
      ${last ? payBlock(b, inv, qrSvg) : ''}
      <div class="memo-sign"><div>For</div><div class="memo-sign-name">${esc(b.full)}</div></div>
      ${pages.length > 1 ? `<div class="memo-pageno">Page ${p + 1} of ${pages.length}</div>` : ''}
    </div>`;
  }).join('')}</div>`;

  return {
    // File name = doctor + billing month, e.g. "Dr Sharma - November 2026" (a 2nd invoice for the same month gets " (2)")
    html, folder: 'Invoices',
    name: `Dr ${inv.doctor_name} - ${period}${inv.period_seq > 1 ? ` (${inv.period_seq})` : ''}`,
    phone: inv.doctor_phone, doctor: inv.doctor_name, doctorId: inv.doctor_id,
    text: `Dear Dr. ${inv.doctor_name},\nPlease find bill ${inv.invoice_no} dated ${fmtDate(inv.invoice_date)}`
      + ` (${period}) for ${money(inv.total)}.`
      + `\nTotal outstanding: ${money(inv.balance)}.`
      + (b.upi ? `\nPay by UPI: ${b.upi} (or scan the QR on the bill)` : '') + lockNote(inv.doctor_phone) + `\n\nThank you,\n${b.full}`
  };
}

/* ---------- statement of account (ledger) ---------- */
export function ledgerDoc(l) {
  const s = state.settings;
  const d = l.doctor;
  const period = l.from || l.to ? `${l.from ? fmtDate(l.from) : 'Start'} to ${l.to ? fmtDate(l.to) : 'Today'}` : 'All time';
  const html = `
    <div class="doc-print">
      ${labHead('STATEMENT OF ACCOUNT')}
      <table class="meta"><tr>
        <td><b>Dr. ${esc(d.name)}</b>${d.clinic ? ', ' + esc(d.clinic) : ''}${d.location ? ', ' + esc(d.location) : ''}</td>
        <td class="r"><b>Period:</b> ${period}</td>
      </tr></table>
      <table>
        <thead><tr><th>Date</th><th>Particulars</th><th>Reference</th><th class="r">Debit (Billed)</th>
          <th class="r">Credit (Received)</th><th class="r">Balance</th></tr></thead>
        <tbody>
          <tr><td></td><td colspan="4"><b>Opening balance</b></td><td class="r"><b>${money(l.opening)}</b></td></tr>
          ${l.rows.map((r) => `<tr><td>${fmtDate(r.date)}</td><td>${r.type}${r.note ? ` <span class="muted">· ${esc(r.note)}</span>` : ''}</td>
            <td>${esc(r.ref)}</td><td class="r">${r.debit ? money(r.debit) : ''}</td>
            <td class="r">${r.credit ? money(r.credit) : ''}</td><td class="r">${money(r.balance)}</td></tr>`).join('')}
        </tbody>
        <tfoot><tr><th colspan="3" class="r">Totals / Closing balance</th><th class="r">${money(l.debit)}</th>
          <th class="r">${money(l.credit)}</th><th class="r">${money(l.closing)}</th></tr></tfoot>
      </table>
      <div class="words"><b>Balance ${l.closing >= 0 ? 'due' : 'in advance'}:</b> ${money(Math.abs(l.closing))} (${inWords(Math.abs(l.closing))})</div>
      ${s.upi_id || s.bank_details ? `<div class="note"><b>Payment details:</b>${s.bank_details ? `<br>${esc(s.bank_details)}` : ''}${s.upi_id ? `<br>UPI: <b>${esc(s.upi_id)}</b>` : ''}</div>` : ''}
    </div>`;
  return {
    html, folder: 'Statements', name: `Statement - Dr ${d.name} - ${(l.to || '').slice(0, 10) || 'all'}`,
    phone: d.phone, doctor: d.name,
    text: `Dear Dr. ${d.name},\nPlease find your statement of account (${period}).`
      + `\nBalance ${l.closing >= 0 ? 'due' : 'in advance'}: ${money(Math.abs(l.closing))}.`
      + (s.upi_id ? `\nUPI: ${s.upi_id}` : '') + `\n\nThank you,\n${s.lab_name}`
  };
}

/** Generic printable report: a title, a subtitle and ready-made HTML sections. */
export function reportDoc(title, subtitle, sectionsHtml, name) {
  return {
    html: `<div class="doc-print">${labHead(esc(title).toUpperCase())}
      <div class="c" style="margin-bottom:8px">${esc(subtitle)}</div>${sectionsHtml}</div>`,
    folder: 'Reports', name
  };
}

/* ---------- actions ---------- */
export const docButtons = (size = 'btn-sm') => `
  <button type="button" class="btn btn-outline-secondary ${size} doc-print-btn" title="Print"><i class="bi bi-printer"></i></button>
  <button type="button" class="btn btn-outline-danger ${size} doc-pdf-btn" title="Save PDF"><i class="bi bi-file-earmark-pdf"></i></button>
  <button type="button" class="btn btn-outline-success ${size} doc-wa-btn" title="Send on WhatsApp"><i class="bi bi-whatsapp"></i></button>`;

export function printDoc(doc) { printHtml(doc.html); }

/** Save the PDF under <main folder>\<folder> (chosen in Lab Settings; locked if Lab Settings say so) and return its path. */
export const savePdf = (doc) => api('exportPdf', { html: doc.html, name: doc.name, folder: doc.folder, doctorId: doc.doctorId });

export async function pdfDoc(doc) {
  const file = await savePdf(doc);
  toast(`PDF saved: ${file}`);
  await api('openFile', file);
  return file;
}

export async function whatsappDoc(doc) {
  const file = await savePdf(doc);
  const res = await api('shareWhatsApp', { file, phone: doc.phone, text: doc.text });
  const { $m } = openModal({
    title: '<i class="bi bi-whatsapp text-success me-2"></i>Send on WhatsApp', footer: false,
    body: `
      <ol class="mb-3 ps-3">
        <li class="mb-1">WhatsApp is opening ${res.phone ? `the chat with <b>Dr. ${esc(doc.doctor)}</b> (+${esc(res.phone)})`
          : '<b>without a number</b> (no phone saved for this doctor) — pick the chat yourself'} with the message typed in.</li>
        ${res.copied
          ? '<li class="mb-1">The PDF is <b>copied</b>. Click in the chat and press <kbd>Ctrl</kbd>+<kbd>V</kbd> to attach it.</li>'
          : '<li class="mb-1">Attach the PDF from the folder (button below) — drag it into the chat.</li>'}
        <li>Press <b>Send</b>.</li>
      </ol>
      <div class="small text-muted text-break mb-3"><i class="bi bi-file-earmark-pdf me-1"></i>${esc(file)}</div>
      <div class="d-flex justify-content-end gap-2">
        <button type="button" class="btn btn-light btn-sm" id="wa-folder"><i class="bi bi-folder2-open me-1"></i>Show in folder</button>
        <button type="button" class="btn btn-success btn-sm" data-bs-dismiss="modal">Done</button>
      </div>`
  });
  $m.find('#wa-folder').on('click', () => api('showInFolder', file).catch(toastError));
}

/**
 * Wire Print / PDF / WhatsApp buttons inside `$root`.
 * `getDoc(el)` returns (or resolves) the doc object for the clicked row.
 */
export function wireDocButtons($root, getDoc) {
  const run = (fn) => async function () {
    const $b = $(this).prop('disabled', true);
    try { await fn(await getDoc(this)); } catch (e) { toastError(e); } finally { $b.prop('disabled', false); }
  };
  $root
    .on('click', '.doc-print-btn', run(printDoc))
    .on('click', '.doc-pdf-btn', run(pdfDoc))
    .on('click', '.doc-wa-btn', run(whatsappDoc));
}
