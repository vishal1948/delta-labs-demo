/* Guide: how the lab's work flows through the app, step by step. Static, no API calls. */
import { go } from '../app.js';

const $ = window.jQuery;

/* Main sequence: every case travels left to right. */
const FLOW = [
  { icon: 'journal-medical', page: 'cases', title: 'Case', sub: 'Work received' },
  { icon: 'kanban', page: 'production', title: 'Production', sub: 'Work in the lab' },
  { icon: 'truck', page: 'challans', title: 'Challan', sub: 'Work delivered' },
  { icon: 'receipt', page: 'invoices', title: 'Invoice', sub: 'Work billed' },
  { icon: 'wallet2', page: 'payments', title: 'Payment', sub: 'Money received' },
  { icon: 'bar-chart-line', page: 'reports', title: 'Reports', sub: 'Review' }
];

/* Step-by-step operations, in the order they are done. */
const STEPS = [
  {
    id: 'setup', icon: 'gear', page: 'settings', title: 'One-time setup',
    when: 'Before the first case',
    body: `
      <ol>
        <li><b>Lab Settings</b>: enter lab name, address, phone, email, GSTIN and default GST %.
          Set the <b>challan prefix / next number</b> and <b>invoice prefix / next number</b>
          (carry on from your paper books if you had them). Add bank details and UPI ID so they print on invoices.</li>
        <li><b>Change the admin password</b> (default is <code>admin@123</code>).</li>
        <li><b>Work Types</b>: check the 13 seeded types, set each <b>default rate</b> and <b>warranty months</b>.</li>
        <li><b>Doctors</b>: add each doctor with clinic, phone (used for WhatsApp), GSTIN and any
          <b>opening balance</b> they already owe.</li>
        <li>Optional: <b>Doctors → Rates</b> to give a doctor custom per-work-type rates. Leave a rate empty to use the default.</li>
      </ol>
      <div class="guide-note"><i class="bi bi-info-circle"></i>
        Set rates <b>before</b> entering cases. A case keeps the rate it was saved with; changing a rate later never alters old cases.</div>`
  },
  {
    id: 'case', icon: 'journal-medical', page: 'cases', title: 'Enter a case',
    when: 'When work arrives from a doctor',
    body: `
      <ol>
        <li>Open <b>Cases</b> and press <kbd>F2</kbd> (or <b>New case</b>).</li>
        <li>Pick the <b>date</b>, <b>doctor</b> and type the <b>patient</b> name. The <b>Model No.</b> is given automatically (restarts at 1 each month).</li>
        <li>Add a <b>work-type row</b> for each kind of work. Click teeth on the chart (click a quadrant label UR/UL/LR/LL to select the whole quadrant).
          Qty = number of teeth; type it by hand for items like dentures.</li>
        <li>Check the rate (doctor's custom rate, otherwise the default) and save.
          Use <b>Save &amp; New</b> to keep the date and doctor for the next case from the same doctor.</li>
      </ol>
      <div class="guide-note"><i class="bi bi-info-circle"></i>
        A new case is <b>Pending</b> until it is put on a challan.</div>`
  },
  {
    id: 'production', icon: 'kanban', page: 'production', title: 'Track production',
    when: 'While the work is in the lab',
    body: `
      <ol>
        <li>Every new case starts at the first stage (<b>Received</b>) with a <b>due date</b> (case date + default days from Lab Settings — change it in the case form).</li>
        <li>Tick <b>Print QR job slip after saving</b> in the case form (or use <i class="bi bi-qr-code"></i> on a case) and put the slip in the case box.
          Two slips print per A4 sheet.</li>
        <li>As work moves on, open <b>Production</b> and drag the card to the next column, or click <i class="bi bi-chevron-right"></i>.</li>
        <li>With a scanner: press <kbd>F4</kbd> (or use the scan box on Production), scan the slip, press <kbd>Enter</kbd> to move it on.
          Switch on <b>Move to the next stage as soon as a code is scanned</b> to scan box after box.</li>
        <li>Watch the <b>Late</b> / <b>Due today</b> counts on the Dashboard and Production page.</li>
      </ol>
      <div class="guide-note"><i class="bi bi-info-circle"></i>
        Give each technician their own login with the <b>Staff</b> role (Staff &amp; Users). Staff only see production — no money — and the history records who did each stage. Make your own roles (e.g. Accountant) on the <b>Roles &amp; permissions</b> tab; use <b>Switch user</b> when someone else sits down at the PC.
        Making a challan puts the case at the last stage and marks it delivered.</div>`
  },
  {
    id: 'challan', icon: 'truck', page: 'challans', title: 'Deliver with a challan',
    when: 'When finished work goes out',
    body: `
      <ol>
        <li>Open <b>Delivery Challans</b> and pick the <b>doctor</b>.</li>
        <li>Tick the <b>pending cases</b> being delivered.</li>
        <li>Create the challan. It gets the next challan number and sets the cases' <b>delivery date</b>.</li>
        <li><b>Print</b> (A4), save as <b>PDF</b>, or send by <b>WhatsApp</b> (the PDF is copied — press <kbd>Ctrl</kbd>+<kbd>V</kbd> in the chat).</li>
      </ol>
      <div class="guide-note"><i class="bi bi-info-circle"></i>
        Warranty starts from the delivery date set here. Admin can <b>Edit</b> a challan (number, date, add or remove cases)
        after entering their password; invoiced cases cannot be removed.</div>`
  },
  {
    id: 'invoice', icon: 'receipt', page: 'invoices', title: 'Bill with an invoice',
    when: 'Weekly / monthly, or per delivery',
    body: `
      <ol>
        <li>Open <b>Invoices</b> and pick the <b>doctor</b>.</li>
        <li>Tick the <b>delivered, not-yet-invoiced</b> cases. Only cases on a challan appear.</li>
        <li>Choose <b>Lab</b> or <b>Studio</b> — the letterhead the memo is printed on (remembered per doctor).</li>
        <li>Choose <b>GST</b> 0 / 5 / 12 / 18 % (CGST+SGST within the state, or IGST), any <b>discount</b> and round-off.</li>
        <li>Create the invoice. Its PDF is <b>saved automatically</b> as <b>Dr name - Month Year</b> (the month of the work,
          from the challan dates) in the <b>Invoices</b> sub-folder of the main folder. Then Print / PDF / WhatsApp it. Status starts as <b>Unpaid</b>.</li>
        <li>Admin can <b>Edit</b> an invoice (number, date, cases, GST, discount, notes) after entering their password; totals are recalculated and the PDF is saved again.</li>
      </ol>
      <div class="guide-note warn"><i class="bi bi-lock"></i>
        Invoiced cases are <b>locked</b>: they cannot be edited or deleted until they are removed from the invoice (Edit invoice) or the invoice is deleted.
        Challan and invoice PDFs can be <b>password protected</b> in Lab Settings.</div>`
  },
  {
    id: 'payment', icon: 'wallet2', page: 'payments', title: 'Record a payment',
    when: 'When a doctor pays',
    body: `
      <ol>
        <li>Open <b>Payments &amp; Balances</b> and record the payment against the <b>doctor</b>
          (Cash / UPI / Bank / Cheque…), with date and reference.</li>
        <li>The payment settles the <b>opening balance first</b>, then <b>invoices oldest-first</b>.
          Invoice status updates to <b>Paid</b> / <b>Part paid</b> by itself.</li>
        <li>Use <b>Ledger</b> for a statement of account with running balance — Print / PDF / WhatsApp it to the doctor.</li>
      </ol>`
  },
  {
    id: 'remake', icon: 'arrow-repeat', page: 'remakes', title: 'Handle a remake',
    when: 'When work comes back',
    body: `
      <ol>
        <li>Open <b>Remakes &amp; Warranty</b> and use the <b>warranty check</b> to find the original delivered case.</li>
        <li>Click <b>Remake</b>. Enter the <b>reason</b> and choose <b>free</b> (saved at rate 0) or <b>charged</b>.</li>
        <li>The remake is a new case linked to the original — it then follows the same sequence:
          <b>challan → invoice</b> (a free remake bills at ₹0).</li>
      </ol>`
  },
  {
    id: 'reports', icon: 'bar-chart-line', page: 'reports', title: 'Review &amp; close the month',
    when: 'Month end / financial year end',
    body: `
      <ol>
        <li>On <b>Dashboard</b>, check <b>Pending delivery</b> and <b>Delivered, not invoiced</b> — both should be what you expect.</li>
        <li>Invoice any remaining delivered work.</li>
        <li><b>Reports</b>: pick a period (this month, last month, financial year) and review doctor-wise, work types,
          12-month trend, <b>outstanding &amp; ageing</b> (0–30 / 31–60 / 61–90 / 90+) and remakes. Print or PDF.</li>
        <li>Send statements (Ledger) to doctors with old balances.</li>
        <li>Check <b>Lab Settings → Folders &amp; backup</b> shows a recent <b>Last backup</b> (choose a Google Drive folder there once; backups then run by themselves).</li>
      </ol>`
  }
];

/* Undo / correction order: always reverse the main sequence. */
const UNDO = [
  ['receipt', 'Edit or delete the invoice', 'Removed cases unlock and become “delivered, not invoiced” again. Asks for your password.'],
  ['truck', 'Edit or delete the challan', 'Removed cases go back to Pending (delivery date cleared). Asks for your password.'],
  ['journal-medical', 'Edit or delete the case', 'Now allowed. Moving a case to another month gives it the next Model No. there.'],
  ['arrow-clockwise', 'Re-create forward', 'New challan → new invoice. Payments stay with the doctor and re-settle oldest-first.']
];

const ROUTINE = [
  ['Daily', ['Enter every case as it arrives (F2, Save & New).', 'Create a challan for each delivery and send it.']],
  ['Weekly', ['Create invoices for delivered work.', 'Record payments received.']],
  ['Monthly', ['Clear “Delivered, not invoiced”.', 'Review Outstanding & ageing; send ledgers.', 'Back up the database.']]
];

const SHORTCUTS = [
  ['F2', 'New case (on the Cases page)'],
  ['Ctrl + B', 'Collapse / expand the side menu'],
  ['Ctrl + V', 'Paste the PDF into WhatsApp after “WhatsApp”'],
  ['◀ ▶', 'Previous / next month on Cases']
];

export default async function guide($page) {
  const flow = FLOW.map((f, i) => `
    ${i ? '<div class="guide-arrow"><i class="bi bi-arrow-right"></i></div>' : ''}
    <div class="guide-flow-step" role="button" data-go="${f.page}" title="Open ${f.title}">
      <div class="num">${i + 1}</div>
      <i class="bi bi-${f.icon}"></i>
      <div class="t">${f.title}</div><div class="s">${f.sub}</div>
    </div>`).join('');

  const steps = STEPS.map((s, i) => `
    <div class="accordion-item" id="g-${s.id}">
      <h2 class="accordion-header">
        <button class="accordion-button ${i ? 'collapsed' : ''}" type="button" data-bs-toggle="collapse" data-bs-target="#gc-${s.id}">
          <span class="guide-step-no">${i}</span>
          <i class="bi bi-${s.icon} me-2 text-primary"></i><b>${s.title}</b>
          <span class="ms-auto me-3 small text-muted">${s.when}</span>
        </button>
      </h2>
      <div id="gc-${s.id}" class="accordion-collapse collapse ${i ? '' : 'show'}" data-bs-parent="#guide-steps">
        <div class="accordion-body">
          ${s.body}
          <button class="btn btn-outline-primary btn-sm mt-2" data-go="${s.page}">
            <i class="bi bi-box-arrow-up-right me-1"></i>Open ${s.title.replace(/&amp;.*/, '').trim()}</button>
        </div>
      </div>
    </div>`).join('');

  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-signpost-split me-2 text-primary"></i>Guide <small class="text-muted fs-6">· operations &amp; sequence</small></h2>
    </div>

    <div class="card-box mb-4">
      <h6 class="fw-bold mb-1">The sequence every case follows</h6>
      <p class="text-muted small mb-3">Each step needs the one before it. Click a step to open that page.</p>
      <div class="guide-flow">${flow}</div>
      <div class="guide-status mt-3 small">
        <span><span class="badge text-bg-warning">Pending</span> case saved, not on a challan</span>
        <span><span class="badge text-bg-info">Delivered</span> on a challan, not invoiced</span>
        <span><span class="badge text-bg-secondary">Invoiced</span> locked · Unpaid → Part paid → Paid</span>
      </div>
    </div>

    <div class="row g-4">
      <div class="col-xl-8">
        <h6 class="fw-bold mb-2">Step by step</h6>
        <div class="accordion guide-steps" id="guide-steps">${steps}</div>
      </div>

      <div class="col-xl-4 d-flex flex-column gap-4">
        <div class="card-box">
          <h6 class="fw-bold mb-1"><i class="bi bi-arrow-counterclockwise me-1 text-danger"></i>Correcting a mistake</h6>
          <p class="text-muted small mb-3">Undo in <b>reverse</b> order — the app blocks anything else.</p>
          <ol class="guide-undo">
            ${UNDO.map(([ic, t, d]) => `<li><i class="bi bi-${ic}"></i><div><b>${t}</b><div class="small text-muted">${d}</div></div></li>`).join('')}
          </ol>
        </div>

        <div class="card-box">
          <h6 class="fw-bold mb-3"><i class="bi bi-calendar-check me-1 text-success"></i>Routine</h6>
          ${ROUTINE.map(([when, items]) => `
            <div class="mb-2"><span class="badge text-bg-light border">${when}</span>
              <ul class="small mb-0 mt-1 ps-3">${items.map((x) => `<li>${x}</li>`).join('')}</ul></div>`).join('')}
        </div>

        <div class="card-box">
          <h6 class="fw-bold mb-3"><i class="bi bi-keyboard me-1"></i>Shortcuts</h6>
          <table class="table table-sm mb-0 small">
            ${SHORTCUTS.map(([k, d]) => `<tr><td class="text-nowrap"><kbd>${k}</kbd></td><td>${d}</td></tr>`).join('')}
          </table>
        </div>

        <div class="card-box">
          <h6 class="fw-bold mb-2"><i class="bi bi-shield-check me-1 text-primary"></i>Good to know</h6>
          <ul class="small mb-0 ps-3">
            <li>Doctors and work types already used in cases cannot be deleted.</li>
            <li>Only <b>admin</b> can create, edit or delete; other users can view.</li>
            <li>PDFs are saved in the main folder chosen in Lab Settings (default <code>Documents\\Delta Labs</code>).</li>
            <li>The database file location is shown in Lab Settings.</li>
          </ul>
        </div>
      </div>
    </div>`);

  $page.find('[data-go]').on('click', function (e) { e.stopPropagation(); go(this.dataset.go); });
}
