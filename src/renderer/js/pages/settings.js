import { api, esc, toast, toastError, formData, can, state, openModal, confirmBox } from '../core.js';
import { refreshLabName } from '../app.js';
import { renderActivation } from '../control.js';

const $ = window.jQuery;

export default async function settings($page) {
  const s = await api('getSettings');
  // locked by the vendor from the control server: they change these from their dashboard
  const vendorLocked = Boolean(state.control?.settingsLocked);
  const ro = can('settings.edit') && !vendorLocked ? '' : 'disabled';

  $page.html(`
    <div class="page-head"><h2><i class="bi bi-gear me-2 text-primary"></i>Lab Settings</h2></div>
    <div class="row g-4">
      <div class="col-lg-7">
        <form class="card-box" id="set-form">
          ${vendorLocked ? '<div class="alert alert-info py-2 small"><i class="bi bi-lock me-1"></i>These settings are managed by your vendor. Ask them for any change.</div>' : ''}
          <h6 class="fw-bold mb-3">Lab information <small class="text-muted fw-normal">(printed on challans and invoices)</small></h6>
          <fieldset ${ro}>
          <div class="row g-3">
            <div class="col-12"><label class="form-label">Lab name *</label>
              <input class="form-control form-control-lg fw-bold text-primary" name="lab_name" value="${esc(s.lab_name)}" required></div>
            <div class="col-12"><label class="form-label">Address</label>
              <textarea class="form-control" name="address" rows="2">${esc(s.address)}</textarea></div>
            <div class="col-md-6"><label class="form-label">Contact name</label>
              <input class="form-control" name="contact_name" value="${esc(s.contact_name)}"></div>
            <div class="col-md-6"><label class="form-label">Phone</label>
              <input class="form-control" name="phone" value="${esc(s.phone)}"></div>
            <div class="col-12"><label class="form-label">Email</label>
              <input class="form-control" name="email" type="email" value="${esc(s.email)}"></div>
          </div>
          <hr>
          <h6 class="fw-bold mb-3">Delivery challan numbering</h6>
          <div class="row g-3 align-items-end">
            <div class="col-md-4"><label class="form-label">Prefix</label>
              <input class="form-control" name="challan_prefix" value="${esc(s.challan_prefix)}" placeholder="e.g. DC-"></div>
            <div class="col-md-4"><label class="form-label">Next number</label>
              <input class="form-control" name="challan_next" type="number" min="1" step="1" value="${esc(s.challan_next)}"></div>
            <div class="col-md-4"><div class="form-text mb-2">Next challan: <b id="ch-preview"></b></div></div>
          </div>
          <hr>
          <h6 class="fw-bold mb-3">Production</h6>
          <div class="row g-3 align-items-end">
            <div class="col-md-4"><label class="form-label">Default due in (days)</label>
              <input class="form-control" name="default_due_days" type="number" min="0" max="60" step="1" value="${esc(s.default_due_days ?? 5)}"></div>
            <div class="col-md-8"><div class="form-text mb-2">New cases get a due date this many days after the case date. Stages are edited on the Production page.</div></div>
          </div>
          <hr>
          <h6 class="fw-bold mb-3">Invoices & GST</h6>
          <div class="row g-3 align-items-end">
            <div class="col-md-4"><label class="form-label">Invoice prefix</label>
              <input class="form-control" name="invoice_prefix" value="${esc(s.invoice_prefix)}" placeholder="e.g. INV-"></div>
            <div class="col-md-4"><label class="form-label">Next invoice number</label>
              <input class="form-control" name="invoice_next" type="number" min="1" step="1" value="${esc(s.invoice_next)}"></div>
            <div class="col-md-4"><div class="form-text mb-2">Next invoice: <b id="iv-preview"></b></div></div>
            <div class="col-md-6"><label class="form-label">Lab GSTIN</label>
              <input class="form-control text-uppercase" name="gstin" value="${esc(s.gstin)}" maxlength="15" placeholder="Leave empty if not registered"></div>
            <div class="col-md-6"><label class="form-label">Default GST on invoices</label>
              <select class="form-select" name="gst_percent">
                ${[0, 5, 12, 18].map((g) => `<option value="${g}" ${Number(s.gst_percent) === g ? 'selected' : ''}>${g ? g + '%' : 'No GST'}</option>`).join('')}
              </select></div>
            <div class="col-md-8"><label class="form-label">Bank details <span class="text-muted small">(statements)</span></label>
              <textarea class="form-control" name="bank_details" rows="2" placeholder="Bank, A/c no., IFSC">${esc(s.bank_details)}</textarea>
              <div class="form-text">Used on statements. Bills use the letterhead's own UPI and bank details (below).</div></div>
            <div class="col-md-4"><label class="form-label">UPI ID</label>
              <input class="form-control" name="upi_id" value="${esc(s.upi_id)}" placeholder="name@bank"></div>
          </div>
          <hr>
          <h6 class="fw-bold mb-3"><i class="bi bi-file-earmark-lock me-1"></i>PDF password <small class="text-muted fw-normal">(challan and invoice PDFs, also when sent on WhatsApp)</small></h6>
          <div class="row g-3 align-items-end">
            <div class="col-md-6"><label class="form-label">Protect PDFs</label>
              <select class="form-select" name="pdf_lock">
                <option value="off" ${s.pdf_lock === 'lab' || s.pdf_lock === 'phone' ? '' : 'selected'}>Off — PDFs open without a password</option>
                <option value="phone" ${s.pdf_lock === 'phone' ? 'selected' : ''}>Doctor's 10-digit mobile number</option>
                <option value="lab" ${s.pdf_lock === 'lab' ? 'selected' : ''}>One lab password (below)</option>
              </select></div>
            <div class="col-md-6"><label class="form-label">Lab PDF password <span class="text-muted small" id="pdf-pw-hint"></span></label>
              <div class="input-group">
                <input class="form-control" type="password" name="pdf_password" value="${esc(s.pdf_password ?? '')}" autocomplete="new-password">
                <button class="btn btn-outline-secondary" type="button" id="pdf-pw-eye" title="Show / hide"><i class="bi bi-eye"></i></button>
              </div></div>
            <div class="col-12"><div class="form-text">Protected PDFs can be opened and printed with the password, but not edited.
              Change the PDF password here at any time; PDFs saved earlier keep their old password.</div></div>
          </div>
          <hr>
          <h6 class="fw-bold mb-1"><i class="bi bi-layout-text-window me-1"></i>Invoice letterheads</h6>
          <div class="form-text mb-3">Each invoice is printed as a <b>Cash / Credit Memo</b> on the <b>Lab</b> or <b>Studio</b> letterhead, chosen on the invoice.
            With a UPI ID, the bill carries a <b>scan-to-pay QR</b> for the total balance, paid into that letterhead's account.</div>
          <div class="row g-3">
            ${['lab', 'studio'].map((b) => {
              const v = (f) => esc(s[`brand_${b}_${f}`] ?? '');
              return `<div class="col-md-6"><div class="border rounded p-2 h-100">
                <div class="fw-semibold mb-2">${b === 'lab' ? 'Lab' : 'Studio'}</div>
                <div class="row g-2">
                  <div class="col-7"><label class="form-label small mb-0">Name (black banner) *</label>
                    <input class="form-control form-control-sm" name="brand_${b}_name" value="${v('name')}"></div>
                  <div class="col-5"><label class="form-label small mb-0">Second line</label>
                    <input class="form-control form-control-sm" name="brand_${b}_sub" value="${v('sub')}"></div>
                  <div class="col-7"><label class="form-label small mb-0">Contact person</label>
                    <input class="form-control form-control-sm" name="brand_${b}_person" value="${v('person')}"></div>
                  <div class="col-5"><label class="form-label small mb-0">Cell (one per line)</label>
                    <textarea class="form-control form-control-sm" rows="2" name="brand_${b}_phones">${v('phones')}</textarea></div>
                  <div class="col-12"><label class="form-label small mb-0">Address</label>
                    <input class="form-control form-control-sm" name="brand_${b}_address" value="${v('address')}"></div>
                  <div class="col-12"><label class="form-label small mb-0">E-mail</label>
                    <input class="form-control form-control-sm" name="brand_${b}_email" value="${v('email')}"></div>
                  <div class="col-12"><label class="form-label small mb-0">UPI ID for the payment QR <span class="text-muted">(empty = no QR on the bill)</span></label>
                    <input class="form-control form-control-sm" name="brand_${b}_upi" value="${v('upi')}" placeholder="name@bank"></div>
                  <div class="col-12"><label class="form-label small mb-0">Bank details on the bill</label>
                    <textarea class="form-control form-control-sm" rows="3" name="brand_${b}_bank" placeholder="Bank name, A/c no., IFSC">${v('bank')}</textarea></div>
                  <div class="col-12"><label class="form-label small mb-0">Logo image <span class="text-muted">(optional — replaces the black banner)</span></label>
                    <input type="hidden" name="brand_${b}_logo" value="${v('logo')}">
                    <div class="d-flex align-items-center gap-2">
                      <img class="logo-prev border rounded" data-brand="${b}" style="max-height:40px;max-width:160px;${s[`brand_${b}_logo`] ? '' : 'display:none'}" src="${v('logo')}" alt="">
                      <input type="file" class="form-control form-control-sm logo-file" data-brand="${b}" accept="image/png,image/jpeg,image/webp,image/svg+xml">
                      <button type="button" class="btn btn-sm btn-outline-secondary logo-clear" data-brand="${b}" title="Remove logo"><i class="bi bi-x-lg"></i></button>
                    </div></div>
                </div></div></div>`;
            }).join('')}
          </div>
          ${can('settings.edit') && !vendorLocked ? '<div class="mt-4"><button class="btn btn-primary"><i class="bi bi-check2 me-1"></i>Save settings</button></div>' : ''}
          </fieldset>
        </form>
      </div>
      <div class="col-lg-5">
        <form class="card-box mb-4" id="pw-form">
          <h6 class="fw-bold mb-3">Change password · ${esc(state.user.username)}</h6>
          <div class="mb-2"><input class="form-control" type="password" name="current" placeholder="Current password" required></div>
          <div class="mb-3"><input class="form-control" type="password" name="next" placeholder="New password (min 6)" required></div>
          <button class="btn btn-outline-primary btn-sm">Update password</button>
        </form>
        <div class="card-box mb-4" id="folders-box"></div>
        <div class="card-box" id="activation-box"></div>
      </div>
    </div>`);

  const preview = () => {
    $('#ch-preview').text(($('[name=challan_prefix]').val() || '') + ($('[name=challan_next]').val() || ''));
    $('#iv-preview').text(($('[name=invoice_prefix]').val() || '') + ($('[name=invoice_next]').val() || ''));
  };
  preview();
  const pdfHint = () => $('#pdf-pw-hint').text({
    lab: '(required)', phone: '(used when a doctor has no mobile number)', off: '(not used)'
  }[$('[name=pdf_lock]').val()]);
  pdfHint();
  $('[name=pdf_lock]').on('change', pdfHint);
  $('#pdf-pw-eye').on('click', () => {
    const $i = $('[name=pdf_password]');
    $i.attr('type', $i.attr('type') === 'password' ? 'text' : 'password');
  });
  const setLogo = (b, url) => {
    $(`[name=brand_${b}_logo]`).val(url);
    $(`.logo-prev[data-brand=${b}]`).attr('src', url).toggle(Boolean(url));
  };
  $('.logo-file').on('change', function () {
    const f = this.files[0];
    if (!f) return;
    if (f.size > 1024 * 1024) { toastError(new Error('Logo image is too large (max 1 MB).')); this.value = ''; return; }
    const rd = new FileReader();
    rd.onload = () => setLogo(this.dataset.brand, rd.result);
    rd.readAsDataURL(f);
  });
  $('.logo-clear').on('click', function () { setLogo(this.dataset.brand, ''); $(`.logo-file[data-brand=${this.dataset.brand}]`).val(''); });
  $('#set-form').on('input', preview).on('submit', async function (e) {
    e.preventDefault();
    try { await api('saveSettings', formData($(this))); await refreshLabName(); toast('Settings saved'); }
    catch (err) { toastError(err); }
  });
  $('#pw-form').on('submit', async function (e) {
    e.preventDefault();
    try { await api('changePassword', formData($(this))); this.reset(); toast('Password updated'); }
    catch (err) { toastError(err); }
  });
  await renderFolders($('#folders-box'));
  await renderActivation($('#activation-box'));
}

/* ---------- Folders & backup card ---------- */
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

async function renderFolders($box, f = null) {
  f = f ?? await api('folders');
  const admin = can('settings.edit');
  const btn = (id, icon, text, cls = 'btn-outline-secondary') =>
    `<button type="button" class="btn ${cls} btn-sm" id="${id}"><i class="bi bi-${icon} me-1"></i>${text}</button>`;
  $box.html(`
    <h6 class="fw-bold mb-3"><i class="bi bi-folder2-open me-1"></i>Folders &amp; backup</h6>

    <div class="mb-1 small fw-semibold">Main folder for PDFs</div>
    <code class="small d-block text-break mb-1">${esc(f.pdfRoot)}</code>
    <div class="small text-muted mb-2">Sub-folders inside it: ${f.subfolders.map((x) => `<b>${esc(x)}</b>`).join(', ')}.</div>
    <div class="d-flex flex-wrap gap-1 mb-3">
      ${admin ? btn('fd-open-pdf', 'box-arrow-up-right', 'Open') : ''}
      ${admin ? btn('fd-pick-pdf', 'folder-check', 'Change…', 'btn-outline-primary') : ''}
      ${admin && f.pdfRoot !== f.defaultPdfRoot ? btn('fd-reset-pdf', 'arrow-counterclockwise', 'Use default') : ''}
    </div>

    <hr>
    <div class="mb-1 small fw-semibold"><i class="bi bi-google me-1"></i>Backup folder <span class="text-muted fw-normal">(e.g. Google Drive)</span></div>
    ${f.backupDir ? `<code class="small d-block text-break mb-1">${esc(f.backupDir)}</code>
      <div class="small text-muted mb-1">Backed up automatically once a day when the app opens, and again when it is closed.
        The last ${30} daily copies are kept (<code>delta-labs-YYYY-MM-DD.db</code>).</div>`
      : `<div class="small text-muted mb-1">Not set. Choose a folder inside <b>Google Drive</b>${f.driveGuess ? ` (found: <code>${esc(f.driveGuess)}</code>)` : ''}
        so every backup is also saved online.</div>`}
    ${f.lastBackupAt ? `<div class="small mb-1"><i class="bi bi-check-circle text-success me-1"></i>Last backup: <b>${esc(when(f.lastBackupAt))}</b></div>` : ''}
    ${f.lastBackupError ? `<div class="small text-danger mb-1"><i class="bi bi-exclamation-triangle me-1"></i>${esc(f.lastBackupError)}</div>` : ''}
    <div class="d-flex flex-wrap gap-1 mb-3">
      ${admin ? btn('fd-pick-bk', 'folder-plus', f.backupDir ? 'Change…' : 'Choose folder…', 'btn-outline-primary') : ''}
      ${admin && f.backupDir ? btn('fd-backup-now', 'cloud-arrow-up', 'Backup now', 'btn-success') : ''}
      ${admin && f.backupDir ? btn('fd-open-bk', 'box-arrow-up-right', 'Open') : ''}
      ${admin && f.backupDir ? btn('fd-off-bk', 'x-lg', 'Turn off') : ''}
      ${admin && !f.backupDir ? btn('fd-save-as', 'download', 'Save a copy…', 'btn-outline-success') : ''}
    </div>

    <hr>
    <div class="small text-muted mb-1">All data is stored offline on this computer:</div>
    <code class="small d-block text-break">${esc(f.dbFile)}</code>`);

  const run = (sel, fn) => $box.find(sel).on('click', async function () {
    const $b = $(this).prop('disabled', true);
    try { await fn(); } catch (e) { toastError(e); } finally { $b.prop('disabled', false); }
  });
  const refresh = (info) => renderFolders($box, info);

  run('#fd-open-pdf', () => api('openFolder', 'pdf'));
  run('#fd-open-bk', () => api('openFolder', 'backup'));
  run('#fd-pick-pdf', async () => {
    const dir = await api('chooseFolder', { title: 'Choose the main folder for PDFs', defaultPath: f.pdfRoot });
    if (!dir) return;
    const move = await askMove(f.pdfRoot, dir, f.subfolders);
    if (move === null) return;
    const res = await api('setPdfRoot', { dir, move });
    toast(move && res.moved ? `Moved ${res.moved} sub-folder(s) to ${res.pdfRoot}` : `PDFs will be saved in ${res.pdfRoot}`);
    await refresh(res);
  });
  run('#fd-reset-pdf', async () => {
    const move = await askMove(f.pdfRoot, f.defaultPdfRoot, f.subfolders);
    if (move === null) return;
    const res = await api('setPdfRoot', { dir: '', move });
    toast(`PDFs will be saved in ${res.pdfRoot}`);
    await refresh(res);
  });
  run('#fd-pick-bk', async () => {
    const dir = await api('chooseFolder', { title: 'Choose the backup folder (Google Drive)', defaultPath: f.backupDir, drive: true });
    if (!dir) return;
    const res = await api('setBackupDir', { dir });
    toast(`Backup saved: ${res.file}`);
    await refresh(res);
  });
  run('#fd-backup-now', async () => { toast('Backup saved: ' + await api('backupNow')); await refresh(); });
  run('#fd-off-bk', async () => {
    const ok = await confirmBox('Stop automatic backups? Backups already in the folder are kept.', { okText: 'Turn off', okClass: 'btn-warning' });
    if (ok) await refresh(await api('setBackupDir', { dir: '' }));
  });
  run('#fd-save-as', async () => { const p = await api('backup'); if (p) toast('Backup saved: ' + p); });
}

/** Ask whether existing PDFs move with the main folder. Resolves true (move), false (leave), or null (cancel). */
function askMove(from, to, subs) {
  return new Promise((resolve) => {
    let answer = null;
    const { $m } = openModal({
      title: 'Change main folder', footer: false,
      body: `<p class="mb-2">New main folder:<br><code class="text-break">${esc(to)}</code></p>
        <p class="mb-3">Move the existing sub-folders (${subs.map(esc).join(', ')}) with all their PDFs from
          <code class="text-break">${esc(from)}</code> to the new folder?</p>
        <div class="d-flex justify-content-end flex-wrap gap-2">
          <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
          <button type="button" class="btn btn-outline-secondary" data-a="leave">Leave old PDFs there</button>
          <button type="button" class="btn btn-primary" data-a="move"><i class="bi bi-arrow-right-square me-1"></i>Move PDFs</button>
        </div>`
    });
    $m.find('[data-a]').on('click', function () { answer = this.dataset.a === 'move'; bootstrap.Modal.getInstance($m[0]).hide(); });
    $m.on('hidden.bs.modal', () => resolve(answer));
  });
}
