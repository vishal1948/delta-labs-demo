/*
 * Every call from the screens (window.api.call(method, payload)) goes through here: sign-in, role permissions,
 * vendor controls (switched-off features, read-only), money scrubbing, then the business code in repo.js.
 * No Electron or Node imports: the desktop app (main.js) and the browser demo (demo/api.js) use this same file.
 * Things only the desktop can do (PDF files, folders, WhatsApp, QR codes...) are passed in as `platform` handlers.
 */
import { AppError } from './repo.js';
import { featureOfMethod, FEATURES, WRITE_METHODS } from '../shared/features.js';

// Methods that work without signing in.
const PUBLIC = new Set(['login', 'me', 'labName', 'loginUsers', 'controlInfo']);
// Method -> permission needed (see src/shared/permissions.js). An array means any one of them.
// Methods not listed only need a signed-in user (lookups used by many pages, own password, opening own PDFs).
const NEEDS = {
  dashboard: 'dashboard.view',
  listCases: 'cases.view', getCase: 'cases.view', saveCase: 'cases.edit', deleteCase: 'cases.delete',
  production: 'production.view', caseHistory: ['production.view', 'cases.view'],
  moveCaseStage: 'production.move', advanceCase: 'production.move',
  saveStage: 'production.stages', deleteStage: 'production.stages', moveStageOrder: 'production.stages',
  listChallans: 'challans.view', getChallan: 'challans.view',
  peekChallanNo: 'challans.edit', createChallan: 'challans.edit', updateChallan: 'challans.edit', deleteChallan: 'challans.delete',
  listInvoices: 'invoices.view', getInvoice: 'invoices.view', lastBrand: 'invoices.view',
  peekInvoiceNo: 'invoices.edit', unbilledCases: 'invoices.edit', createInvoice: 'invoices.edit', updateInvoice: 'invoices.edit',
  deleteInvoice: 'invoices.delete',
  listPayments: 'payments.view', balances: 'payments.view', ledger: 'payments.view',
  savePayment: 'payments.edit', deletePayment: 'payments.delete',
  listRemakes: 'remakes.view', warrantyLookup: 'remakes.view', caseWarranty: ['remakes.view', 'cases.edit'],
  report: 'reports.view', monthlyTrend: 'reports.view', staffReport: 'reports.view',
  saveWorkType: 'worktypes.edit', deleteWorkType: 'worktypes.delete',
  saveDoctor: 'doctors.edit', saveDoctorRates: 'doctors.edit', deleteDoctor: 'doctors.delete', getDoctorRates: 'money.view',
  saveSettings: 'settings.edit', chooseFolder: 'settings.edit', setPdfRoot: 'settings.edit', setBackupDir: 'settings.edit',
  backupNow: 'settings.edit', openFolder: 'settings.edit', backup: 'settings.edit',
  folders: 'settings.view', dbPath: 'settings.view',
  listUsers: 'users.manage', saveUser: 'users.manage', resetUserPassword: 'users.manage', deleteUser: 'users.manage',
  listRoles: 'users.manage', saveRole: 'users.manage', deleteRole: 'users.manage',
  activate: 'settings.edit', downloadUpdate: 'settings.edit', installUpdate: 'settings.edit'
};
// PDFs are saved per folder: the page's view permission decides.
const PDF_FOLDER_PERM = { Challans: 'challans.view', Invoices: 'invoices.view', Statements: 'payments.view', Reports: 'reports.view' };
// Without "Money & rates" these fields are removed from what lookups / cases / dashboard send back.
const MONEY_FIELDS = new Set(['rate', 'amount', 'total', 'balance', 'opening_balance', 'default_rate', 'custom_rate',
  'monthAmount', 'monthReceived', 'outstanding', 'unbilled']);
const SCRUB_MONEY = new Set(['dashboard', 'listCases', 'getCase', 'production', 'casesByIds', 'caseByCode', 'listRemakes',
  'caseWarranty', 'warrantyLookup', 'listDoctors', 'listWorkTypes']);
// Editing or deleting a challan / invoice needs the signed-in user's password again.
const PASSWORD_REQUIRED = new Set(['updateChallan', 'updateInvoice', 'deleteChallan', 'deleteInvoice']);

function scrubMoney(v) {
  if (Array.isArray(v)) return v.map(scrubMoney);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !MONEY_FIELDS.has(k)).map(([k, x]) => [k, scrubMoney(x)]));
}

/**
 * @param repo      business code (createRepo)
 * @param control   licence / vendor control: { current(), info(), activate(), syncNow(), popupSeen(), noteError() }
 * @param platform  extra handlers only this platform has (desktop: PDF, folders, WhatsApp, QR codes, backup...)
 * @returns { call(method, payload) -> { ok, data } | { ok: false, error } }
 */
export function createRouter({ repo, control, platform = {} }) {
  let session = null; // { id, username, role, is_admin, perms } — see repo.sessionUser

  const can = (perm) => Boolean(session && (session.is_admin || session.perms.includes(perm)));
  const canAny = (need) => (Array.isArray(need) ? need.some(can) : can(need));
  /**
   * The case form has no rates (nobody types them): each row keeps the rate already saved for that work type on this
   * case, and new rows get the doctor's rate (custom, else the work type's default) in repo.saveCase. Free remake = 0.
   */
  function keepRates(p) {
    if (!p || !Array.isArray(p.items)) return p;
    const old = p.id ? repo.getCase(Number(p.id)).items : [];
    return { ...p, items: p.items.map((it) => ({ ...it, rate: old.find((o) => o.work_type_id === Number(it.work_type_id))?.rate ?? '' })) };
  }

  // Method name -> (payload) => result.
  const handlers = {
    // Also used by "Switch user": a wrong password throws before the current session is replaced.
    login: (p) => (session = repo.login(p)),
    logout: () => { session = null; return true; },
    me: () => session,
    loginUsers: () => repo.loginUsers(),
    labName: () => repo.getSettings().lab_name || 'Delta Labs',
    changePassword: (p) => repo.changePassword(session.id, p),
    checkPassword: (pw) => repo.checkPassword(session.id, pw),

    getSettings: () => {
      const s = repo.getSettings();
      if (!can('settings.edit')) delete s.pdf_password;
      return s;
    },
    saveSettings: (p) => {
      if (control.current().settingsLocked) throw new AppError('Lab Settings are managed by your vendor. Ask them to change these.');
      return repo.saveSettings(p);
    },

    // licence and remote control (src/main/control/monitor.js)
    controlInfo: () => control.info(),
    // its "no" answers (bad key, offline, key on another PC) are messages for the user, not program errors
    activate: (key) => Promise.resolve(control.activate(key)).catch((e) => { throw new AppError(e.message); }),
    syncNow: () => control.syncNow(),
    popupSeen: (id) => control.popupSeen(id),

    listWorkTypes: () => repo.listWorkTypes(),
    saveWorkType: (p) => repo.saveWorkType(p),
    deleteWorkType: (id) => repo.deleteWorkType(id),

    listDoctors: () => repo.listDoctors(),
    saveDoctor: (p) => repo.saveDoctor(p),
    deleteDoctor: (id) => repo.deleteDoctor(id),
    getDoctorRates: (id) => repo.getDoctorRates(id),
    saveDoctorRates: ({ doctorId, rates }) => repo.saveDoctorRates(doctorId, rates),

    nextModelNo: (date) => repo.nextModelNo(date),
    listCases: (p) => repo.listCases(p),
    getCase: (id) => repo.getCase(id),
    saveCase: (p) => repo.saveCase(keepRates(p), session),
    deleteCase: (id) => repo.deleteCase(id),

    listUsers: () => repo.listUsers(),
    saveUser: (p) => repo.saveUser(p, session),
    resetUserPassword: (p) => repo.resetUserPassword(p),
    deleteUser: (id) => repo.deleteUser(id, session),
    listRoles: () => repo.listRoles(),
    saveRole: (p) => repo.saveRole(p),
    deleteRole: (id) => repo.deleteRole(id),

    listStages: () => repo.listStages(),
    saveStage: (p) => repo.saveStage(p),
    deleteStage: (id) => repo.deleteStage(id),
    moveStageOrder: (p) => repo.moveStageOrder(p),
    moveCaseStage: (p) => repo.moveCaseStage(p, session),
    advanceCase: (p) => repo.advanceCase(p, session),
    caseHistory: (id) => repo.caseHistory(id),
    caseByCode: (code) => repo.caseByCode(code),
    production: (p) => repo.production(p),
    casesByIds: (ids) => repo.casesByIds(ids),
    staffReport: (p) => repo.staffReport(p),

    peekChallanNo: () => repo.peekChallanNo(),
    createChallan: (p) => repo.createChallan(p, session),
    listChallans: (p) => repo.listChallans(p),
    getChallan: (id) => repo.getChallan(id),
    updateChallan: (p) => repo.updateChallan(p, session),
    deleteChallan: (p) => repo.deleteChallan(p.id),

    dashboard: (month) => repo.dashboard(month),

    caseWarranty: (id) => repo.caseWarranty(id),
    warrantyLookup: (p) => repo.warrantyLookup(p),
    listRemakes: (p) => repo.listRemakes(p),

    peekInvoiceNo: () => repo.peekInvoiceNo(),
    unbilledCases: (p) => repo.unbilledCases(p),
    createInvoice: (p) => repo.createInvoice(p),
    listInvoices: (p) => repo.listInvoices(p),
    getInvoice: (id) => repo.getInvoice(id),
    updateInvoice: (p) => repo.updateInvoice(p),
    lastBrand: (doctorId) => repo.lastBrand(doctorId),
    deleteInvoice: (p) => repo.deleteInvoice(p.id),

    listPayments: (p) => repo.listPayments(p),
    savePayment: (p) => repo.savePayment(p),
    deletePayment: (id) => repo.deletePayment(id),
    balances: () => repo.balances(),
    ledger: (p) => repo.ledger(p),

    report: (p) => repo.report(p),
    monthlyTrend: (month) => repo.monthlyTrend(month),

    ...platform
  };

  async function call(method, payload) {
    try {
      const fn = handlers[method];
      if (!fn) throw new AppError(`Unknown action: ${method}`);
      // Re-read the user each time: a role change or "switched off" applies at once.
      if (session) session = repo.sessionUser(session.id);
      if (!PUBLIC.has(method) && !session) throw new AppError('Please sign in again.');
      const need = method === 'exportPdf' || method === 'shareWhatsApp'
        ? PDF_FOLDER_PERM[payload?.folder] ?? Object.values(PDF_FOLDER_PERM)
        : NEEDS[method];
      if (need && !canAny(need)) throw new AppError(`Your role (${session.role}) does not allow this.`);
      // vendor controls: a switched-off part of the app, and read-only (lock, subscription or trial over, offline too long)
      const ctl = control.current();
      const feature = featureOfMethod(method);
      if (feature && ctl.features[feature] === false)
        throw new AppError(`${FEATURES[feature].label} is switched off for this lab. Please contact your vendor.`);
      if (WRITE_METHODS.has(method) && ctl.locked) throw new AppError(ctl.message || 'The app is read-only. Please contact your vendor.');
      if (PASSWORD_REQUIRED.has(method)) repo.checkPassword(session.id, payload?.password);
      const data = await fn(payload);
      return { ok: true, data: SCRUB_MONEY.has(method) && !can('money.view') ? scrubMoney(data) : data };
    } catch (err) {
      if (!(err instanceof AppError)) { console.error(err); control.noteError?.(); }
      const msg = err instanceof AppError ? err.message
        : /UNIQUE/.test(err.message) ? 'Duplicate entry.' : 'Unexpected error: ' + err.message;
      return { ok: false, error: msg };
    }
  }

  return { call };
}
