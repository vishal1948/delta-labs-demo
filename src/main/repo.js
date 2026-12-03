import { hashPassword, verifyPassword, WORK_TYPE_COLORS, BRANDS, BRAND_FIELDS } from './db.js';
import { ALL_PERMS, normalizePerms } from '../shared/permissions.js';

export class AppError extends Error {}
const fail = (msg) => { throw new AppError(msg); };

const QUADRANTS = ['UR', 'UL', 'LR', 'LL'];
const TOOTH_RE = /^(UR|UL|LR|LL)([1-8])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;

const str = (v) => (v ?? '').toString().trim();
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
const money = (n) => Math.round(n * 100) / 100;
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function requireDate(v, label) {
  const s = str(v);
  if (!DATE_RE.test(s) || Number.isNaN(Date.parse(s))) fail(`${label} is invalid.`);
  return s;
}

function normalizeTeeth(list) {
  if (!Array.isArray(list)) return [];
  const set = new Set();
  for (const t of list) {
    const s = str(t).toUpperCase();
    if (!TOOTH_RE.test(s)) fail(`Invalid tooth "${t}".`);
    set.add(s);
  }
  // Order: quadrant order, then tooth number
  return [...set].sort((a, b) =>
    QUADRANTS.indexOf(a.slice(0, 2)) - QUADRANTS.indexOf(b.slice(0, 2)) || a[2] - b[2]);
}

export function createRepo(db) {
  const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?').pluck();
  const setSetting = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

  const rateFor = db.prepare(`
    SELECT COALESCE(dr.rate, wt.default_rate) FROM work_types wt
    LEFT JOIN doctor_rates dr ON dr.work_type_id = wt.id AND dr.doctor_id = ?
    WHERE wt.id = ?`).pluck();

  const nextModelStmt = db.prepare(
    'SELECT COALESCE(MAX(model_no), 0) + 1 FROM cases WHERE month_key = ?').pluck();

  const itemsForCases = (ids) => {
    if (!ids.length) return new Map();
    const rows = db.prepare(`
      SELECT ci.*, wt.name AS work_type FROM case_items ci
      JOIN work_types wt ON wt.id = ci.work_type_id
      WHERE ci.case_id IN (${ids.map(() => '?').join(',')}) ORDER BY ci.id`).all(...ids);
    const map = new Map();
    for (const r of rows) {
      r.teeth = JSON.parse(r.teeth);
      if (!map.has(r.case_id)) map.set(r.case_id, []);
      map.get(r.case_id).push(r);
    }
    return map;
  };

  const attachItems = (cases) => {
    const map = itemsForCases(cases.map((c) => c.id));
    for (const c of cases) {
      c.items = map.get(c.id) ?? [];
      c.tooth_qty = c.items.reduce((s, i) => s + i.qty, 0);
      c.total = money(c.items.reduce((s, i) => s + i.amount, 0));
    }
    return cases;
  };

  const CASE_SELECT = `
    SELECT c.*, d.name AS doctor_name, d.clinic, ch.challan_no, ch.challan_date,
      inv.invoice_no, inv.invoice_date,
      rc.model_no AS remake_of_model, rc.month_key AS remake_of_month, rc.case_date AS remake_of_date,
      (SELECT COUNT(*) FROM cases x WHERE x.remake_of = c.id) AS remake_count,
      st.name AS stage_name, st.sort_order AS stage_order
    FROM cases c
    JOIN doctors d ON d.id = c.doctor_id
    LEFT JOIN challans ch ON ch.id = c.challan_id
    LEFT JOIN invoices inv ON inv.id = c.invoice_id
    LEFT JOIN cases rc ON rc.id = c.remake_of
    LEFT JOIN stages st ON st.id = c.stage_id`;

  /* ---------- production helpers ---------- */
  const stagesStmt = db.prepare('SELECT * FROM stages ORDER BY sort_order, id');
  const firstStage = () => stagesStmt.all()[0] ?? null;
  const userName = (u) => (u ? u.full_name || u.username : null);
  const logStage = db.prepare(`INSERT INTO case_stage_log (case_id, stage_id, stage_name, user_id, user_name, note)
    VALUES (?,?,?,?,?,?)`);
  const activeAdmins = db.prepare(`SELECT COUNT(*) FROM users u JOIN roles r ON r.id = u.role_id
    WHERE r.is_admin = 1 AND u.active = 1`).pluck();

  // Warranty end date of a delivered item: delivery date + warranty months
  const WARRANTY_TILL = `CASE WHEN c.delivery_date IS NOT NULL AND ci.warranty_months > 0
    THEN date(c.delivery_date, '+' || ci.warranty_months || ' months') END`;

  /**
   * Payments are applied to the opening balance first, then to invoices oldest-first.
   * Returns Map(invoiceId -> { paid, due }) for every invoice (optionally one doctor).
   */
  const allocatePayments = (doctorId = null) => {
    const docs = db.prepare(`SELECT d.id, d.opening_balance,
        COALESCE((SELECT SUM(amount) FROM payments p WHERE p.doctor_id = d.id), 0) AS paid
      FROM doctors d ${doctorId ? 'WHERE d.id = ?' : ''}`).all(...(doctorId ? [doctorId] : []));
    const pool = new Map(docs.map((d) => [d.id, d.paid - d.opening_balance]));
    const invs = db.prepare(`SELECT id, doctor_id, total FROM invoices ${doctorId ? 'WHERE doctor_id = ?' : ''}
      ORDER BY invoice_date, id`).all(...(doctorId ? [doctorId] : []));
    const out = new Map();
    for (const inv of invs) {
      const left = pool.get(inv.doctor_id) ?? 0;
      const paid = money(Math.min(Math.max(left, 0), inv.total));
      pool.set(inv.doctor_id, left - paid);
      out.set(inv.id, { paid, due: money(inv.total - paid) });
    }
    return out;
  };
  const invStatus = (a) => (a.due <= 0.004 ? 'paid' : a.paid > 0 ? 'partial' : 'unpaid');

  /* ---------- invoice helpers ---------- */
  const invoiceInput = ({ date, caseIds, discount, gst_percent, tax_mode, brand }) => {
    if (!BRANDS.includes(brand)) fail('Choose Lab or Studio for the invoice.');
    const invDate = requireDate(date, 'Invoice date');
    if (!Array.isArray(caseIds) || !caseIds.length) fail('Select at least one case.');
    const disc = num(discount === '' || discount == null ? 0 : discount);
    if (Number.isNaN(disc) || disc < 0) fail('Discount must be 0 or more.');
    const gst = num(gst_percent === '' || gst_percent == null ? 0 : gst_percent);
    if (Number.isNaN(gst) || gst < 0 || gst > 28) fail('GST % must be between 0 and 28.');
    return { invDate, ids: [...new Set(caseIds.map(Number))], disc, gst, mode: tax_mode === 'inter' ? 'inter' : 'intra', brand };
  };
  /** Cases must exist, be the doctor's, be delivered, and not be on another invoice. */
  const checkInvoiceCases = (ids, doctorId, invoiceId) => {
    const ph = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT id, doctor_id, challan_id, invoice_id FROM cases WHERE id IN (${ph})`).all(...ids);
    if (rows.length !== ids.length) fail('Some cases no longer exist.');
    if (rows.some((r) => r.doctor_id !== doctorId)) fail('All cases must belong to the selected doctor.');
    if (rows.some((r) => r.invoice_id && r.invoice_id !== invoiceId)) fail('Some cases are already invoiced.');
    if (rows.some((r) => !r.challan_id)) fail('Only delivered cases (on a challan) can be invoiced.');
  };
  const invoiceTotals = ({ ids, disc, gst, mode }) => {
    const ph = ids.map(() => '?').join(',');
    const subtotal = money(db.prepare(`SELECT COALESCE(SUM(amount),0) FROM case_items WHERE case_id IN (${ph})`)
      .pluck().get(...ids));
    if (disc > subtotal) fail('Discount cannot be more than the subtotal.');
    const taxable = money(subtotal - disc);
    const half = money(taxable * gst / 200);
    const [cgst, sgst, igst] = mode === 'intra' ? [half, half, 0] : [0, 0, money(taxable * gst / 100)];
    const gross = money(taxable + cgst + sgst + igst);
    const total = Math.round(gross);
    return { subtotal, cgst, sgst, igst, total, roundOff: money(total - gross) };
  };
  /**
   * Month(s) of work an invoice bills, from its cases' challan dates (falls back to the invoice date).
   * period_seq numbers invoices of the same doctor that bill the same period (1, 2, …) so file names stay unique.
   */
  const billingPeriod = (inv) => {
    const rows = db.prepare(`SELECT i.id, COALESCE(MIN(substr(ch.challan_date,1,7)), substr(i.invoice_date,1,7)) AS a,
        COALESCE(MAX(substr(ch.challan_date,1,7)), substr(i.invoice_date,1,7)) AS b
      FROM invoices i LEFT JOIN cases c ON c.invoice_id = i.id LEFT JOIN challans ch ON ch.id = c.challan_id
      WHERE i.doctor_id = ? GROUP BY i.id ORDER BY i.id`).all(inv.doctor_id);
    const me = rows.find((r) => r.id === inv.id);
    const same = rows.filter((r) => r.a === me.a && r.b === me.b);
    return { period_from: me.a, period_to: me.b, period_seq: same.findIndex((r) => r.id === inv.id) + 1 };
  };

  return {
    /** Re-check the signed-in user's password before sensitive changes. */
    checkPassword(userId, password) {
      const u = db.prepare('SELECT password_hash, active FROM users WHERE id = ?').get(userId);
      if (!u || !u.active || !verifyPassword(str(password), u.password_hash)) fail('Wrong password.');
      return true;
    },

    /* ---------- auth ---------- */
    /** Sign in by user id (login tiles) or username. Returns the session user with role and permissions. */
    login({ id, username, password }) {
      const u = id ? db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id))
        : db.prepare('SELECT * FROM users WHERE username = ?').get(str(username));
      if (!u || !verifyPassword(str(password), u.password_hash)) fail(id ? 'Wrong password.' : 'Invalid username or password.');
      if (!u.active) fail('This user is switched off. Ask the admin.');
      return this.sessionUser(u.id);
    },
    /** Fresh session data for a user (null if missing or switched off). Read on every request, so role changes apply at once. */
    sessionUser(id) {
      const u = db.prepare(`SELECT u.id, u.username, u.full_name, u.active, u.role_id, r.name AS role, r.is_admin, r.perms
        FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?`).get(id);
      if (!u || !u.active) return null;
      const isAdmin = Boolean(u.is_admin);
      return {
        id: u.id, username: u.username, full_name: u.full_name, role_id: u.role_id, role: u.role ?? 'No role',
        is_admin: isAdmin, perms: isAdmin ? ALL_PERMS : u.role_id ? normalizePerms(JSON.parse(u.perms)) : []
      };
    },
    /** Active users for the login screen tiles: no passwords, just who can sign in. */
    loginUsers() {
      return db.prepare(`SELECT u.id, u.username, u.full_name, r.name AS role, r.is_admin
        FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.active = 1
        ORDER BY r.is_admin DESC, COALESCE(NULLIF(u.full_name, ''), u.username) COLLATE NOCASE`).all();
    },

    /* ---------- users (staff) ---------- */
    listUsers() {
      return db.prepare(`SELECT u.id, u.username, u.full_name, u.role_id, r.name AS role, r.is_admin, u.active, u.created_at,
          (SELECT COUNT(*) FROM case_stage_log l WHERE l.user_id = u.id) AS moves,
          (SELECT MAX(at) FROM case_stage_log l WHERE l.user_id = u.id) AS last_move
        FROM users u LEFT JOIN roles r ON r.id = u.role_id
        ORDER BY u.active DESC, r.is_admin DESC, r.name, u.username COLLATE NOCASE`).all();
    },
    saveUser({ id, username, full_name, role_id, active, password }, me) {
      const uname = str(username);
      if (!/^[A-Za-z0-9._-]{3,30}$/.test(uname)) fail('Username: 3–30 letters, digits, dot, dash or underscore.');
      const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(Number(role_id));
      if (!role) fail('Choose a role.');
      const isActive = active === false || active === 0 || active === '0' ? 0 : 1;
      if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id IS NOT ?').get(uname, id ?? null)) fail(`Username "${uname}" is taken.`);
      if (id) {
        const old = db.prepare('SELECT u.*, r.is_admin FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?').get(id);
        if (!old) fail('User not found.');
        const losesAdmin = !role.is_admin || !isActive;
        if (Number(id) === me.id && losesAdmin) fail('You cannot remove your own admin access.');
        if (old.is_admin && old.active && losesAdmin && activeAdmins.get() <= 1) fail('Keep at least one active admin.');
        db.prepare('UPDATE users SET username = ?, full_name = ?, role_id = ?, active = ? WHERE id = ?')
          .run(uname, str(full_name), role.id, isActive, id);
        if (str(password)) this.resetUserPassword({ id, password });
      } else {
        if (str(password).length < 6) fail('Password must be at least 6 characters.');
        db.prepare('INSERT INTO users (username, password_hash, role_id, full_name, active) VALUES (?,?,?,?,?)')
          .run(uname, hashPassword(str(password)), role.id, str(full_name), isActive);
      }
      return true;
    },
    resetUserPassword({ id, password }) {
      if (str(password).length < 6) fail('Password must be at least 6 characters.');
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(str(password)), id);
      return true;
    },
    deleteUser(id, me) {
      if (Number(id) === me.id) fail('You cannot delete yourself.');
      const u = db.prepare('SELECT u.*, r.is_admin FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE u.id = ?').get(id);
      if (!u) fail('User not found.');
      if (u.is_admin && u.active && activeAdmins.get() <= 1) fail('Keep at least one active admin.');
      const moves = db.prepare('SELECT COUNT(*) FROM case_stage_log WHERE user_id = ?').pluck().get(id);
      if (moves) fail(`${u.username} has ${moves} production record(s). Switch the user off instead of deleting.`);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      return true;
    },

    /* ---------- roles & permissions ---------- */
    listRoles() {
      return db.prepare(`SELECT r.id, r.name, r.is_admin, r.perms,
          (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users,
          (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.active = 1) AS active_users
        FROM roles r ORDER BY r.is_admin DESC, r.name COLLATE NOCASE`).all()
        .map((r) => ({ ...r, is_admin: Boolean(r.is_admin), perms: r.is_admin ? ALL_PERMS : normalizePerms(JSON.parse(r.perms)) }));
    },
    /** Add or change a role. The Admin role always has full access: only its name can change. */
    saveRole({ id, name, perms }) {
      const n = str(name);
      if (!n || n.length > 40) fail('Role name: 1–40 characters.');
      if (db.prepare('SELECT 1 FROM roles WHERE name = ? AND id IS NOT ?').get(n, id ?? null)) fail(`Role "${n}" already exists.`);
      const clean = JSON.stringify(normalizePerms(perms));
      if (id) {
        const old = db.prepare('SELECT * FROM roles WHERE id = ?').get(id);
        if (!old) fail('Role not found.');
        if (old.is_admin) db.prepare('UPDATE roles SET name = ? WHERE id = ?').run(n, id);
        else db.prepare('UPDATE roles SET name = ?, perms = ? WHERE id = ?').run(n, clean, id);
        return Number(id);
      }
      return Number(db.prepare('INSERT INTO roles (name, perms) VALUES (?, ?)').run(n, clean).lastInsertRowid);
    },
    deleteRole(id) {
      const r = db.prepare('SELECT * FROM roles WHERE id = ?').get(id);
      if (!r) fail('Role not found.');
      if (r.is_admin) fail('The Admin role cannot be deleted.');
      const n = db.prepare('SELECT COUNT(*) FROM users WHERE role_id = ?').pluck().get(id);
      if (n) fail(`${n} user(s) have the role "${r.name}". Give them another role first.`);
      db.prepare('DELETE FROM roles WHERE id = ?').run(id);
      return true;
    },

    /* ---------- production stages ---------- */
    listStages() {
      return db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM cases c WHERE c.stage_id = s.id AND c.challan_id IS NULL) AS active_cases
        FROM stages s ORDER BY s.sort_order, s.id`).all();
    },
    saveStage({ id, name }) {
      const n = str(name);
      if (!n) fail('Stage name is required.');
      if (db.prepare('SELECT 1 FROM stages WHERE name = ? AND id IS NOT ?').get(n, id ?? null)) fail(`"${n}" already exists.`);
      if (id) db.prepare('UPDATE stages SET name = ? WHERE id = ?').run(n, id);
      else db.prepare('INSERT INTO stages (name, sort_order) VALUES (?, (SELECT COALESCE(MAX(sort_order),0) + 1 FROM stages))').run(n);
      return true;
    },
    deleteStage(id) {
      if (db.prepare('SELECT COUNT(*) FROM stages').pluck().get() <= 2) fail('Keep at least two stages.');
      const n = db.prepare('SELECT COUNT(*) FROM cases WHERE stage_id = ? AND challan_id IS NULL').pluck().get(id);
      if (n) fail(`${n} case(s) are at this stage. Move them first.`);
      db.prepare('DELETE FROM stages WHERE id = ?').run(id);
      return true;
    },
    moveStageOrder({ id, dir }) {
      const list = stagesStmt.all();
      const i = list.findIndex((s) => s.id === Number(id));
      const j = i + (dir < 0 ? -1 : 1);
      if (i < 0 || j < 0 || j >= list.length) return true;
      [list[i], list[j]] = [list[j], list[i]];
      const up = db.prepare('UPDATE stages SET sort_order = ? WHERE id = ?');
      db.transaction(() => list.forEach((s, k) => up.run(k + 1, s.id)))();
      return true;
    },

    /** Put a case at a stage (any stage), recording who and when. */
    moveCaseStage({ caseId, stageId, note }, user) {
      const c = db.prepare('SELECT id, stage_id, challan_id FROM cases WHERE id = ?').get(caseId);
      if (!c) fail('Case not found.');
      if (c.challan_id) fail('This case is already delivered.');
      const st = db.prepare('SELECT * FROM stages WHERE id = ?').get(stageId);
      if (!st) fail('Stage not found.');
      if (c.stage_id === st.id) return this.getCase(c.id);
      db.transaction(() => {
        db.prepare("UPDATE cases SET stage_id = ?, stage_at = datetime('now','localtime') WHERE id = ?").run(st.id, c.id);
        logStage.run(c.id, st.id, st.name, user?.id ?? null, userName(user), str(note) || null);
      })();
      return this.getCase(c.id);
    },
    /** Move a case to the next stage in order. */
    advanceCase({ caseId, note }, user) {
      const c = db.prepare('SELECT stage_id FROM cases WHERE id = ?').get(caseId);
      if (!c) fail('Case not found.');
      const list = stagesStmt.all();
      const i = list.findIndex((s) => s.id === c.stage_id);
      if (i === list.length - 1) fail(`Already at the last stage (${list[i].name}). Make a delivery challan next.`);
      return this.moveCaseStage({ caseId, stageId: list[i + 1].id, note }, user);
    },
    caseHistory(caseId) {
      return db.prepare('SELECT * FROM case_stage_log WHERE case_id = ? ORDER BY at, id').all(caseId);
    },
    /** Case from a scanned code "DLC:<id>" (or the raw id). */
    caseByCode(code) {
      const m = /^(?:DLC[:\-])?(\d{1,9})$/i.exec(str(code));
      if (!m) fail(`"${str(code)}" is not a Delta Labs case code.`);
      const c = db.prepare(`${CASE_SELECT} WHERE c.id = ?`).get(Number(m[1]));
      if (!c) fail('Case not found for this code.');
      const out = attachItems([c])[0];
      const list = stagesStmt.all();
      const i = list.findIndex((s) => s.id === c.stage_id);
      out.next_stage = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
      out.stages = list;
      return out;
    },
    /** Undelivered cases for the production board. */
    production({ doctorId, search } = {}) {
      const where = ['c.challan_id IS NULL'], args = [];
      if (doctorId) { where.push('c.doctor_id = ?'); args.push(doctorId); }
      if (str(search)) {
        where.push('(c.patient_name LIKE ? OR d.name LIKE ? OR CAST(c.model_no AS TEXT) = ?)');
        args.push(`%${str(search)}%`, `%${str(search)}%`, str(search));
      }
      const cases = attachItems(db.prepare(`${CASE_SELECT} WHERE ${where.join(' AND ')}
        ORDER BY c.due_date IS NULL, c.due_date, c.case_date, c.id`).all(...args));
      return { stages: stagesStmt.all(), cases };
    },
    /** Cases by id (for printing job slips). */
    casesByIds(ids) {
      if (!Array.isArray(ids) || !ids.length) return [];
      return attachItems(db.prepare(`${CASE_SELECT} WHERE c.id IN (${ids.map(() => '?').join(',')})
        ORDER BY c.month_key, c.model_no`).all(...ids.map(Number)));
    },
    changePassword(userId, { current, next }) {
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      if (!verifyPassword(str(current), u.password_hash)) fail('Current password is wrong.');
      if (str(next).length < 6) fail('New password must be at least 6 characters.');
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(str(next)), userId);
      return true;
    },

    /* ---------- settings ---------- */
    /** Single setting written by the main process (folder paths, backup status). Not exposed over IPC. */
    setSetting(key, value) {
      setSetting.run(key, String(value ?? ''));
    },
    getSettings() {
      return Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
    },
    saveSettings(s) {
      const labName = str(s.lab_name);
      if (!labName) fail('Lab name is required.');
      const next = num(s.challan_next);
      if (!Number.isInteger(next) || next < 1) fail('Next challan number must be a whole number ≥ 1.');
      const prefix = str(s.challan_prefix);
      const clash = db.prepare('SELECT 1 FROM challans WHERE challan_no = ?').get(prefix + next);
      if (clash) fail(`Challan ${prefix}${next} already exists. Choose a higher number.`);
      const invNext = num(s.invoice_next);
      if (!Number.isInteger(invNext) || invNext < 1) fail('Next invoice number must be a whole number ≥ 1.');
      const invPrefix = str(s.invoice_prefix);
      if (db.prepare('SELECT 1 FROM invoices WHERE invoice_no = ?').get(invPrefix + invNext))
        fail(`Invoice ${invPrefix}${invNext} already exists. Choose a higher number.`);
      const gst = num(s.gst_percent === '' || s.gst_percent == null ? 0 : s.gst_percent);
      if (Number.isNaN(gst) || gst < 0 || gst > 28) fail('GST % must be between 0 and 28.');
      const gstin = str(s.gstin).toUpperCase();
      if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) fail('Lab GSTIN must be 15 letters/digits.');
      const dueDays = num(s.default_due_days === '' || s.default_due_days == null ? 5 : s.default_due_days);
      if (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 60) fail('Default due days must be 0–60.');
      const pdfLock = ['off', 'lab', 'phone'].includes(s.pdf_lock) ? s.pdf_lock : 'off';
      const pdfPassword = str(s.pdf_password);
      if ((pdfLock === 'lab' || pdfPassword) && pdfPassword.length < 4) fail('PDF password must be at least 4 characters.');
      // Invoice letterheads (Lab / Studio). Logo is an optional image data URL.
      const brandValues = {};
      for (const b of BRANDS) {
        for (const f of BRAND_FIELDS) {
          const key = `brand_${b}_${f}`;
          if (!(key in s)) continue; // not sent: keep what is stored
          const v = f === 'logo' ? String(s[key] ?? '') : str(s[key]);
          if (f === 'logo' && v && !/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/.test(v)) fail('Logo must be a PNG, JPG, WEBP, GIF or SVG image.');
          if (f === 'logo' && v.length > 1_500_000) fail('Logo image is too large (max about 1 MB).');
          if (f === 'upi' && v && !UPI_RE.test(v)) fail(`${b === 'lab' ? 'Lab' : 'Studio'} UPI ID looks wrong. It should look like name@bank.`);
          brandValues[key] = v;
        }
        if (`brand_${b}_name` in brandValues && !brandValues[`brand_${b}_name`]) fail(`${b === 'lab' ? 'Lab' : 'Studio'} letterhead name is required.`);
      }
      db.transaction(() => {
        for (const [k, v] of Object.entries(brandValues)) setSetting.run(k, v);
        setSetting.run('pdf_lock', pdfLock);
        setSetting.run('pdf_password', pdfPassword);
        for (const k of ['lab_name', 'address', 'email', 'contact_name', 'phone', 'challan_prefix',
          'invoice_prefix', 'bank_details', 'upi_id'])
          setSetting.run(k, str(s[k]));
        setSetting.run('gstin', gstin);
        setSetting.run('challan_next', String(next));
        setSetting.run('invoice_next', String(invNext));
        setSetting.run('gst_percent', String(gst));
        setSetting.run('default_due_days', String(dueDays));
      })();
      return this.getSettings();
    },

    /* ---------- work types ---------- */
    listWorkTypes() {
      return db.prepare(`
        SELECT wt.*, (SELECT COUNT(*) FROM case_items ci WHERE ci.work_type_id = wt.id) AS used
        FROM work_types wt ORDER BY wt.name COLLATE NOCASE`).all();
    },
    saveWorkType({ id, name, default_rate, warranty_months, color }) {
      const n = str(name);
      const rate = num(default_rate === '' || default_rate == null ? 0 : default_rate);
      const wm = num(warranty_months === '' || warranty_months == null ? 0 : warranty_months);
      if (!n) fail('Work type name is required.');
      if (Number.isNaN(rate) || rate < 0) fail('Rate must be 0 or more.');
      if (!Number.isInteger(wm) || wm < 0 || wm > 240) fail('Warranty must be 0–240 months.');
      const dup = db.prepare('SELECT id FROM work_types WHERE name = ? AND id IS NOT ?').get(n, id ?? null);
      if (dup) fail(`"${n}" already exists.`);
      let col = str(color).toLowerCase();
      if (col && !/^#[0-9a-f]{6}$/.test(col)) fail('Invalid colour.');
      if (!col) {
        const count = db.prepare('SELECT COUNT(*) FROM work_types').pluck().get();
        col = WORK_TYPE_COLORS[count % WORK_TYPE_COLORS.length];
      }
      if (id) db.prepare('UPDATE work_types SET name = ?, default_rate = ?, warranty_months = ?, color = ? WHERE id = ?').run(n, rate, wm, col, id);
      else db.prepare('INSERT INTO work_types (name, default_rate, warranty_months, color) VALUES (?, ?, ?, ?)').run(n, rate, wm, col);
      return true;
    },
    deleteWorkType(id) {
      const used = db.prepare('SELECT COUNT(*) FROM case_items WHERE work_type_id = ?').pluck().get(id);
      if (used) fail(`Cannot delete: used in ${used} case item(s).`);
      db.prepare('DELETE FROM work_types WHERE id = ?').run(id);
      return true;
    },

    /* ---------- doctors ---------- */
    listDoctors() {
      return db.prepare(`
        SELECT d.*, (SELECT COUNT(*) FROM cases c WHERE c.doctor_id = d.id) AS case_count,
               (SELECT COUNT(*) FROM doctor_rates r WHERE r.doctor_id = d.id) AS custom_rates,
               d.opening_balance
                 + COALESCE((SELECT SUM(total) FROM invoices i WHERE i.doctor_id = d.id), 0)
                 - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.doctor_id = d.id), 0) AS balance
        FROM doctors d ORDER BY d.name COLLATE NOCASE`).all();
    },
    saveDoctor({ id, name, clinic, location, phone, gstin, opening_balance }) {
      const n = str(name);
      if (!n) fail('Doctor name is required.');
      const p = str(phone);
      if (p && !/^[0-9+\-\s]{6,15}$/.test(p)) fail('Phone number looks invalid.');
      const g = str(gstin).toUpperCase();
      if (g && !/^[0-9A-Z]{15}$/.test(g)) fail('GSTIN must be 15 letters/digits.');
      const ob = num(opening_balance === '' || opening_balance == null ? 0 : opening_balance);
      if (Number.isNaN(ob)) fail('Opening balance must be a number.');
      const vals = [n, str(clinic), str(location), p, g, money(ob)];
      if (id) db.prepare('UPDATE doctors SET name=?, clinic=?, location=?, phone=?, gstin=?, opening_balance=? WHERE id=?').run(...vals, id);
      else db.prepare('INSERT INTO doctors (name, clinic, location, phone, gstin, opening_balance) VALUES (?,?,?,?,?,?)').run(...vals);
      return true;
    },
    deleteDoctor(id) {
      const used = db.prepare('SELECT COUNT(*) FROM cases WHERE doctor_id = ?').pluck().get(id);
      if (used) fail(`Cannot delete: doctor has ${used} case(s).`);
      const pays = db.prepare('SELECT COUNT(*) FROM payments WHERE doctor_id = ?').pluck().get(id);
      if (pays) fail(`Cannot delete: doctor has ${pays} payment(s).`);
      db.prepare('DELETE FROM doctors WHERE id = ?').run(id);
      return true;
    },
    getDoctorRates(doctorId) {
      return db.prepare(`
        SELECT wt.id AS work_type_id, wt.name, wt.default_rate, dr.rate AS custom_rate
        FROM work_types wt
        LEFT JOIN doctor_rates dr ON dr.work_type_id = wt.id AND dr.doctor_id = ?
        ORDER BY wt.name COLLATE NOCASE`).all(doctorId);
    },
    saveDoctorRates(doctorId, rates) {
      const del = db.prepare('DELETE FROM doctor_rates WHERE doctor_id = ? AND work_type_id = ?');
      const up = db.prepare(`INSERT INTO doctor_rates (doctor_id, work_type_id, rate) VALUES (?,?,?)
        ON CONFLICT(doctor_id, work_type_id) DO UPDATE SET rate = excluded.rate`);
      db.transaction(() => {
        for (const r of rates) {
          if (r.rate === '' || r.rate == null) { del.run(doctorId, r.work_type_id); continue; }
          const rate = num(r.rate);
          if (Number.isNaN(rate) || rate < 0) fail('Rates must be 0 or more.');
          up.run(doctorId, r.work_type_id, rate);
        }
      })();
      return true;
    },

    /* ---------- cases ---------- */
    nextModelNo(date) {
      return nextModelStmt.get(requireDate(date, 'Date').slice(0, 7));
    },
    listCases({ month, doctorId, search, status } = {}) {
      const where = [], args = [];
      if (month) { where.push('c.month_key = ?'); args.push(month); }
      if (doctorId) { where.push('c.doctor_id = ?'); args.push(doctorId); }
      if (status === 'pending') where.push('c.challan_id IS NULL');
      if (status === 'delivered') where.push('c.challan_id IS NOT NULL');
      if (str(search)) {
        where.push('(c.patient_name LIKE ? OR d.name LIKE ? OR ch.challan_no LIKE ? OR CAST(c.model_no AS TEXT) = ?)');
        const q = `%${str(search)}%`;
        args.push(q, q, q, str(search));
      }
      const sql = `${CASE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY c.month_key DESC, c.model_no ASC`;
      return attachItems(db.prepare(sql).all(...args));
    },
    getCase(id) {
      const c = db.prepare(`${CASE_SELECT} WHERE c.id = ?`).get(id);
      if (!c) fail('Case not found.');
      return attachItems([c])[0];
    },
    saveCase(input, user) {
      const date = requireDate(input.case_date, 'Date');
      const monthKey = date.slice(0, 7);
      const doctorId = Number(input.doctor_id);
      if (!db.prepare('SELECT 1 FROM doctors WHERE id = ?').get(doctorId)) fail('Select a doctor.');
      const patient = str(input.patient_name);
      if (!patient) fail('Patient name is required.');
      const delivery = str(input.delivery_date) ? requireDate(input.delivery_date, 'Delivery date') : null;
      const due = str(input.due_date) ? requireDate(input.due_date, 'Due date') : null;
      if (due && due < date) fail('Due date cannot be before the case date.');
      if (!Array.isArray(input.items) || !input.items.length) fail('Add at least one work type.');

      // Remake: link to the original case; a free remake is billed at 0
      const remakeOf = input.remake_of ? Number(input.remake_of) : null;
      if (remakeOf) {
        if (input.id && remakeOf === Number(input.id)) fail('A case cannot be a remake of itself.');
        if (!db.prepare('SELECT 1 FROM cases WHERE id = ?').get(remakeOf)) fail('Original case not found.');
      }
      const remakeReason = remakeOf ? str(input.remake_reason) : '';
      if (remakeOf && !remakeReason) fail('Enter the remake reason.');
      const remakeFree = remakeOf && input.remake_free ? 1 : 0;

      const items = input.items.map((it, i) => {
        const wtId = Number(it.work_type_id);
        const wt = db.prepare('SELECT warranty_months FROM work_types WHERE id = ?').get(wtId);
        if (!wt) fail(`Row ${i + 1}: select a work type.`);
        const teeth = normalizeTeeth(it.teeth);
        const qty = teeth.length || Number(it.qty);
        if (!Number.isInteger(qty) || qty < 1) fail(`Row ${i + 1}: select teeth or enter quantity.`);
        let rate = it.rate === '' || it.rate == null ? rateFor.get(doctorId, wtId) : num(it.rate);
        if (Number.isNaN(rate) || rate < 0) fail(`Row ${i + 1}: invalid rate.`);
        if (remakeFree) rate = 0;
        return { wtId, teeth: JSON.stringify(teeth), qty, rate, amount: money(qty * rate), warranty: wt.warranty_months };
      });

      return db.transaction(() => {
        let id = input.id ? Number(input.id) : null;
        const extra = [remakeOf, remakeReason || null, remakeFree];
        if (id) {
          const old = db.prepare('SELECT * FROM cases WHERE id = ?').get(id);
          if (!old) fail('Case not found.');
          if (old.invoice_id) fail('This case is on an invoice. Remove it from the invoice (Edit invoice) first.');
          // Changing month moves the case to the end of the new month's sequence
          const modelNo = old.month_key === monthKey ? old.model_no : nextModelStmt.get(monthKey);
          db.prepare(`UPDATE cases SET case_date=?, month_key=?, model_no=?, doctor_id=?, patient_name=?,
            delivery_date=?, due_date=?, notes=?, remake_of=?, remake_reason=?, remake_free=?,
            updated_at=datetime('now','localtime') WHERE id=?`)
            .run(date, monthKey, modelNo, doctorId, patient, delivery, due, str(input.notes), ...extra, id);
          db.prepare('DELETE FROM case_items WHERE case_id = ?').run(id);
        } else {
          const st = firstStage();
          id = db.prepare(`INSERT INTO cases (case_date, month_key, model_no, doctor_id, patient_name, delivery_date, due_date,
              notes, remake_of, remake_reason, remake_free, stage_id, stage_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','localtime'))`)
            .run(date, monthKey, nextModelStmt.get(monthKey), doctorId, patient, delivery, due, str(input.notes), ...extra,
              st?.id ?? null)
            .lastInsertRowid;
          if (st) logStage.run(id, st.id, st.name, user?.id ?? null, userName(user), null);
        }
        const ins = db.prepare(`INSERT INTO case_items (case_id, work_type_id, teeth, qty, rate, amount, warranty_months)
          VALUES (?,?,?,?,?,?,?)`);
        for (const it of items) ins.run(id, it.wtId, it.teeth, it.qty, it.rate, it.amount, it.warranty);
        return this.getCase(id);
      })();
    },
    deleteCase(id) {
      const c = db.prepare('SELECT invoice_id FROM cases WHERE id = ?').get(id);
      if (c?.invoice_id) fail('This case is on an invoice. Remove it from the invoice (Edit invoice) first.');
      db.prepare('DELETE FROM cases WHERE id = ?').run(id);
      return true;
    },

    /** Original case + its items with warranty status (for the remake form and warranty lookup). */
    caseWarranty(id) {
      const c = this.getCase(id);
      const on = localToday();
      for (const it of c.items) {
        it.warranty_till = it.warranty_months > 0 && c.delivery_date
          ? db.prepare(`SELECT date(?, '+' || ? || ' months')`).pluck().get(c.delivery_date, it.warranty_months) : null;
        it.in_warranty = Boolean(it.warranty_till && it.warranty_till >= on);
      }
      c.in_warranty = c.items.some((i) => i.in_warranty);
      return c;
    },

    /** Delivered items with warranty info, searched by patient / doctor / model no. */
    warrantyLookup({ search, doctorId } = {}) {
      const where = ['c.delivery_date IS NOT NULL'], args = [];
      if (doctorId) { where.push('c.doctor_id = ?'); args.push(doctorId); }
      if (str(search)) {
        where.push('(c.patient_name LIKE ? OR d.name LIKE ? OR CAST(c.model_no AS TEXT) = ?)');
        args.push(`%${str(search)}%`, `%${str(search)}%`, str(search));
      }
      return db.prepare(`
        SELECT c.id AS case_id, c.case_date, c.month_key, c.model_no, c.patient_name, c.delivery_date,
          d.name AS doctor_name, wt.name AS work_type, ci.teeth, ci.qty, ci.warranty_months,
          ${WARRANTY_TILL} AS warranty_till,
          (SELECT COUNT(*) FROM cases x WHERE x.remake_of = c.id) AS remake_count
        FROM case_items ci JOIN cases c ON c.id = ci.case_id
        JOIN doctors d ON d.id = c.doctor_id JOIN work_types wt ON wt.id = ci.work_type_id
        WHERE ${where.join(' AND ')}
        ORDER BY c.delivery_date DESC, c.id DESC LIMIT 300`).all(...args)
        .map((r) => ({ ...r, teeth: JSON.parse(r.teeth) }));
    },

    listRemakes({ from, to, doctorId } = {}) {
      const where = ['c.remake_of IS NOT NULL'], args = [];
      if (from) { where.push('c.case_date >= ?'); args.push(requireDate(from, 'From date')); }
      if (to) { where.push('c.case_date <= ?'); args.push(requireDate(to, 'To date')); }
      if (doctorId) { where.push('c.doctor_id = ?'); args.push(doctorId); }
      return attachItems(db.prepare(`${CASE_SELECT} WHERE ${where.join(' AND ')}
        ORDER BY c.case_date DESC, c.id DESC`).all(...args));
    },

    /* ---------- challans ---------- */
    peekChallanNo() {
      return getSetting.get('challan_prefix') + getSetting.get('challan_next');
    },
    createChallan({ doctorId, date, caseIds }, user) {
      const challanDate = requireDate(date, 'Challan date');
      if (!Array.isArray(caseIds) || !caseIds.length) fail('Select at least one case.');
      return db.transaction(() => {
        const ph = caseIds.map(() => '?').join(',');
        const rows = db.prepare(`SELECT id, doctor_id, challan_id FROM cases WHERE id IN (${ph})`).all(...caseIds);
        if (rows.length !== caseIds.length) fail('Some cases no longer exist.');
        if (rows.some((r) => r.doctor_id !== Number(doctorId))) fail('All cases must belong to the selected doctor.');
        if (rows.some((r) => r.challan_id)) fail('Some cases are already on a challan.');

        const prefix = getSetting.get('challan_prefix');
        let next = Number(getSetting.get('challan_next'));
        while (db.prepare('SELECT 1 FROM challans WHERE challan_no = ?').get(prefix + next)) next++;
        const challanNo = prefix + next;
        const challanId = db.prepare('INSERT INTO challans (challan_no, challan_date, doctor_id) VALUES (?,?,?)')
          .run(challanNo, challanDate, doctorId).lastInsertRowid;
        db.prepare(`UPDATE cases SET challan_id = ?, delivery_date = COALESCE(delivery_date, ?),
          updated_at = datetime('now','localtime') WHERE id IN (${ph})`).run(challanId, challanDate, ...caseIds);
        // Delivered cases finish production: last stage + a "Delivered" history line
        const last = stagesStmt.all().at(-1);
        if (last) db.prepare(`UPDATE cases SET stage_id = ?, stage_at = datetime('now','localtime') WHERE id IN (${ph})`)
          .run(last.id, ...caseIds);
        for (const cid of caseIds) logStage.run(cid, null, `Delivered · ${challanNo}`, user?.id ?? null, userName(user), null);
        setSetting.run('challan_next', String(next + 1));
        return this.getChallan(challanId);
      })();
    },
    listChallans({ month, doctorId } = {}) {
      const where = [], args = [];
      if (month) { where.push("substr(ch.challan_date,1,7) = ?"); args.push(month); }
      if (doctorId) { where.push('ch.doctor_id = ?'); args.push(doctorId); }
      return db.prepare(`
        SELECT ch.*, d.name AS doctor_name, d.clinic,
          COUNT(DISTINCT c.id) AS case_count, COALESCE(SUM(ci.qty),0) AS tooth_qty, COALESCE(SUM(ci.amount),0) AS total
        FROM challans ch JOIN doctors d ON d.id = ch.doctor_id
        LEFT JOIN cases c ON c.challan_id = ch.id
        LEFT JOIN case_items ci ON ci.case_id = c.id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        GROUP BY ch.id ORDER BY ch.challan_date DESC, ch.id DESC`).all(...args);
    },
    getChallan(id) {
      const ch = db.prepare(`SELECT ch.*, d.name AS doctor_name, d.clinic, d.location, d.phone AS doctor_phone
        FROM challans ch JOIN doctors d ON d.id = ch.doctor_id WHERE ch.id = ?`).get(id);
      if (!ch) fail('Challan not found.');
      ch.cases = attachItems(db.prepare(`${CASE_SELECT} WHERE c.challan_id = ? ORDER BY c.month_key, c.model_no`).all(id));
      ch.tooth_qty = ch.cases.reduce((s, c) => s + c.tooth_qty, 0);
      ch.total = money(ch.cases.reduce((s, c) => s + c.total, 0));
      return ch;
    },
    /**
     * Admin edit: challan no., date, and which cases are on it.
     * Invoiced cases cannot be removed; added cases must be the same doctor's pending cases.
     */
    updateChallan({ id, challan_no, date, caseIds }, user) {
      const challanDate = requireDate(date, 'Challan date');
      const no = str(challan_no);
      if (!no) fail('Challan number is required.');
      if (!Array.isArray(caseIds) || !caseIds.length) fail('Keep at least one case on the challan (or delete it).');
      const ids = [...new Set(caseIds.map(Number))];
      return db.transaction(() => {
        const ch = db.prepare('SELECT * FROM challans WHERE id = ?').get(id);
        if (!ch) fail('Challan not found.');
        if (db.prepare('SELECT 1 FROM challans WHERE challan_no = ? AND id <> ?').get(no, ch.id))
          fail(`Challan ${no} already exists.`);
        const current = db.prepare('SELECT id, invoice_id, delivery_date FROM cases WHERE challan_id = ?').all(ch.id);
        const keep = new Set(ids);
        const removed = current.filter((c) => !keep.has(c.id));
        if (removed.some((c) => c.invoice_id)) fail('Invoiced cases cannot be removed from the challan. Edit the invoice first.');
        const currentIds = new Set(current.map((c) => c.id));
        const added = ids.filter((cid) => !currentIds.has(cid));
        if (added.length) {
          const ph = added.map(() => '?').join(',');
          const rows = db.prepare(`SELECT id, doctor_id, challan_id FROM cases WHERE id IN (${ph})`).all(...added);
          if (rows.length !== added.length) fail('Some cases no longer exist.');
          if (rows.some((r) => r.doctor_id !== ch.doctor_id)) fail('All cases must belong to the challan\'s doctor.');
          if (rows.some((r) => r.challan_id)) fail('Some cases are already on another challan.');
        }

        db.prepare('UPDATE challans SET challan_no = ?, challan_date = ? WHERE id = ?').run(no, challanDate, ch.id);
        // Cases that took their delivery date from the challan follow the new date
        db.prepare(`UPDATE cases SET delivery_date = ? WHERE challan_id = ? AND delivery_date = ?`)
          .run(challanDate, ch.id, ch.challan_date);
        const unlink = db.prepare(`UPDATE cases SET challan_id = NULL, delivery_date = NULL,
          updated_at = datetime('now','localtime') WHERE id = ?`);
        for (const c of removed) unlink.run(c.id);
        const last = stagesStmt.all().at(-1);
        const link = db.prepare(`UPDATE cases SET challan_id = ?, delivery_date = COALESCE(delivery_date, ?),
          stage_id = COALESCE(?, stage_id), stage_at = datetime('now','localtime'),
          updated_at = datetime('now','localtime') WHERE id = ?`);
        for (const cid of added) {
          link.run(ch.id, challanDate, last?.id ?? null, cid);
          logStage.run(cid, null, `Delivered · ${no}`, user?.id ?? null, userName(user), null);
        }
        return this.getChallan(ch.id);
      })();
    },
    deleteChallan(id) {
      const billed = db.prepare('SELECT COUNT(*) FROM cases WHERE challan_id = ? AND invoice_id IS NOT NULL').pluck().get(id);
      if (billed) fail(`${billed} case(s) on this challan are invoiced. Delete the invoice first.`);
      db.transaction(() => {
        db.prepare('UPDATE cases SET challan_id = NULL, delivery_date = NULL WHERE challan_id = ?').run(id);
        db.prepare('DELETE FROM challans WHERE id = ?').run(id);
      })();
      return true;
    },

    /* ---------- invoices ---------- */
    peekInvoiceNo() {
      return getSetting.get('invoice_prefix') + getSetting.get('invoice_next');
    },
    /** Delivered (on a challan) cases not yet invoiced, optionally limited by challan date. */
    unbilledCases({ doctorId, from, to }) {
      const where = ['c.doctor_id = ?', 'c.challan_id IS NOT NULL', 'c.invoice_id IS NULL'], args = [doctorId];
      if (from) { where.push('ch.challan_date >= ?'); args.push(requireDate(from, 'From date')); }
      if (to) { where.push('ch.challan_date <= ?'); args.push(requireDate(to, 'To date')); }
      return attachItems(db.prepare(`${CASE_SELECT} WHERE ${where.join(' AND ')}
        ORDER BY ch.challan_date, c.month_key, c.model_no`).all(...args));
    },
    /** Letterhead used on this doctor's latest invoice (default for the next one). */
    lastBrand(doctorId) {
      return db.prepare('SELECT brand FROM invoices WHERE doctor_id = ? ORDER BY invoice_date DESC, id DESC LIMIT 1')
        .pluck().get(doctorId) ?? 'lab';
    },
    createInvoice({ doctorId, date, caseIds, discount, gst_percent, tax_mode, notes, brand }) {
      const input = invoiceInput({ date, caseIds, discount, gst_percent, tax_mode, brand });
      return db.transaction(() => {
        checkInvoiceCases(input.ids, Number(doctorId), null);
        const t = invoiceTotals(input);
        const prefix = getSetting.get('invoice_prefix');
        let next = Number(getSetting.get('invoice_next'));
        while (db.prepare('SELECT 1 FROM invoices WHERE invoice_no = ?').get(prefix + next)) next++;
        const id = db.prepare(`INSERT INTO invoices (invoice_no, invoice_date, doctor_id, subtotal, discount, gst_percent,
            tax_mode, cgst, sgst, igst, round_off, total, notes, brand) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(prefix + next, input.invDate, doctorId, t.subtotal, input.disc, input.gst, input.mode,
            t.cgst, t.sgst, t.igst, t.roundOff, t.total, str(notes), input.brand)
          .lastInsertRowid;
        const ph = input.ids.map(() => '?').join(',');
        db.prepare(`UPDATE cases SET invoice_id = ? WHERE id IN (${ph})`).run(id, ...input.ids);
        setSetting.run('invoice_next', String(next + 1));
        return this.getInvoice(id);
      })();
    },
    /** Admin edit: invoice no., date, cases, GST, discount, notes. Totals are recalculated. */
    updateInvoice({ id, invoice_no, date, caseIds, discount, gst_percent, tax_mode, notes, brand }) {
      const input = invoiceInput({ date, caseIds, discount, gst_percent, tax_mode, brand });
      const no = str(invoice_no);
      if (!no) fail('Invoice number is required.');
      return db.transaction(() => {
        const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
        if (!inv) fail('Invoice not found.');
        if (db.prepare('SELECT 1 FROM invoices WHERE invoice_no = ? AND id <> ?').get(no, inv.id))
          fail(`Invoice ${no} already exists.`);
        checkInvoiceCases(input.ids, inv.doctor_id, inv.id);
        const t = invoiceTotals(input);
        db.prepare(`UPDATE invoices SET invoice_no=?, invoice_date=?, subtotal=?, discount=?, gst_percent=?, tax_mode=?,
            cgst=?, sgst=?, igst=?, round_off=?, total=?, notes=?, brand=? WHERE id=?`)
          .run(no, input.invDate, t.subtotal, input.disc, input.gst, input.mode, t.cgst, t.sgst, t.igst,
            t.roundOff, t.total, str(notes), input.brand, inv.id);
        const ph = input.ids.map(() => '?').join(',');
        db.prepare(`UPDATE cases SET invoice_id = NULL WHERE invoice_id = ? AND id NOT IN (${ph})`).run(inv.id, ...input.ids);
        db.prepare(`UPDATE cases SET invoice_id = ? WHERE id IN (${ph})`).run(inv.id, ...input.ids);
        return this.getInvoice(inv.id);
      })();
    },
    listInvoices({ month, doctorId, status } = {}) {
      const where = [], args = [];
      if (month) { where.push('substr(i.invoice_date,1,7) = ?'); args.push(month); }
      if (doctorId) { where.push('i.doctor_id = ?'); args.push(doctorId); }
      const rows = db.prepare(`
        SELECT i.*, d.name AS doctor_name, d.clinic, d.phone AS doctor_phone,
          (SELECT COUNT(*) FROM cases c WHERE c.invoice_id = i.id) AS case_count
        FROM invoices i JOIN doctors d ON d.id = i.doctor_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY i.invoice_date DESC, i.id DESC`).all(...args);
      const alloc = allocatePayments(doctorId || null);
      for (const r of rows) Object.assign(r, alloc.get(r.id), { status: invStatus(alloc.get(r.id)) });
      return status ? rows.filter((r) => (status === 'due' ? r.status !== 'paid' : r.status === status)) : rows;
    },
    getInvoice(id) {
      const inv = db.prepare(`SELECT i.*, d.name AS doctor_name, d.clinic, d.location, d.phone AS doctor_phone,
          d.gstin AS doctor_gstin
        FROM invoices i JOIN doctors d ON d.id = i.doctor_id WHERE i.id = ?`).get(id);
      if (!inv) fail('Invoice not found.');
      inv.cases = attachItems(db.prepare(`${CASE_SELECT} WHERE c.invoice_id = ?
        ORDER BY ch.challan_date, c.month_key, c.model_no`).all(id));
      inv.tooth_qty = inv.cases.reduce((s, c) => s + c.tooth_qty, 0);
      Object.assign(inv, billingPeriod(inv));
      const a = allocatePayments(inv.doctor_id);
      Object.assign(inv, a.get(inv.id), { status: invStatus(a.get(inv.id)) });
      inv.balance = this.doctorBalance(inv.doctor_id);
      return inv;
    },
    deleteInvoice(id) {
      db.transaction(() => {
        db.prepare('UPDATE cases SET invoice_id = NULL WHERE invoice_id = ?').run(id);
        db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
      })();
      return true;
    },

    /* ---------- payments & ledger ---------- */
    doctorBalance(doctorId) {
      return money(db.prepare(`SELECT d.opening_balance
        + COALESCE((SELECT SUM(total) FROM invoices WHERE doctor_id = d.id), 0)
        - COALESCE((SELECT SUM(amount) FROM payments WHERE doctor_id = d.id), 0)
        FROM doctors d WHERE d.id = ?`).pluck().get(doctorId) ?? 0);
    },
    listPayments({ from, to, doctorId } = {}) {
      const where = [], args = [];
      if (from) { where.push('p.pay_date >= ?'); args.push(requireDate(from, 'From date')); }
      if (to) { where.push('p.pay_date <= ?'); args.push(requireDate(to, 'To date')); }
      if (doctorId) { where.push('p.doctor_id = ?'); args.push(doctorId); }
      return db.prepare(`SELECT p.*, d.name AS doctor_name, d.clinic FROM payments p
        JOIN doctors d ON d.id = p.doctor_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY p.pay_date DESC, p.id DESC`).all(...args);
    },
    savePayment({ id, doctor_id, pay_date, amount, mode, reference, notes }) {
      const doctorId = Number(doctor_id);
      if (!db.prepare('SELECT 1 FROM doctors WHERE id = ?').get(doctorId)) fail('Select a doctor.');
      const date = requireDate(pay_date, 'Payment date');
      const amt = num(amount);
      if (Number.isNaN(amt) || amt <= 0) fail('Amount must be more than 0.');
      const m = ['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Card', 'Other'].includes(mode) ? mode : 'Other';
      const vals = [doctorId, date, money(amt), m, str(reference), str(notes)];
      if (id) db.prepare('UPDATE payments SET doctor_id=?, pay_date=?, amount=?, mode=?, reference=?, notes=? WHERE id=?').run(...vals, id);
      else db.prepare('INSERT INTO payments (doctor_id, pay_date, amount, mode, reference, notes) VALUES (?,?,?,?,?,?)').run(...vals);
      return true;
    },
    deletePayment(id) {
      db.prepare('DELETE FROM payments WHERE id = ?').run(id);
      return true;
    },
    /** Every doctor's money position: balance, unbilled work, ageing of unpaid invoices. */
    balances() {
      const today = localToday();
      const docs = db.prepare(`SELECT d.id, d.name, d.clinic, d.phone, d.opening_balance,
          COALESCE((SELECT SUM(total) FROM invoices WHERE doctor_id = d.id), 0) AS invoiced,
          COALESCE((SELECT SUM(amount) FROM payments WHERE doctor_id = d.id), 0) AS received,
          (SELECT MAX(pay_date) FROM payments WHERE doctor_id = d.id) AS last_payment,
          COALESCE((SELECT SUM(ci.amount) FROM case_items ci JOIN cases c ON c.id = ci.case_id
            WHERE c.doctor_id = d.id AND c.challan_id IS NOT NULL AND c.invoice_id IS NULL), 0) AS unbilled
        FROM doctors d ORDER BY d.name COLLATE NOCASE`).all();
      const alloc = allocatePayments();
      const invs = db.prepare('SELECT id, doctor_id, invoice_date FROM invoices').all();
      const age = new Map(docs.map((d) => [d.id, { a30: 0, a60: 0, a90: 0, a90p: 0 }]));
      for (const inv of invs) {
        const due = alloc.get(inv.id).due;
        if (due <= 0) continue;
        const days = Math.floor((Date.parse(today) - Date.parse(inv.invoice_date)) / 864e5);
        const b = age.get(inv.doctor_id);
        if (days <= 30) b.a30 += due; else if (days <= 60) b.a60 += due; else if (days <= 90) b.a90 += due; else b.a90p += due;
      }
      return docs.map((d) => {
        const balance = money(d.opening_balance + d.invoiced - d.received);
        const b = age.get(d.id);
        // Unpaid part of the opening balance counts as oldest
        const openingDue = Math.max(0, d.opening_balance - d.received);
        b.a90p += openingDue;
        for (const k of Object.keys(b)) b[k] = money(b[k]);
        return { ...d, balance, ...b };
      });
    },
    /** Doctor statement: opening, invoices (debit), payments (credit), running balance. */
    ledger({ doctorId, from, to }) {
      const doc = db.prepare('SELECT id, name, clinic, location, phone, opening_balance FROM doctors WHERE id = ?').get(doctorId);
      if (!doc) fail('Doctor not found.');
      const f = from ? requireDate(from, 'From date') : '0000-01-01';
      const t = to ? requireDate(to, 'To date') : '9999-12-31';
      const before = db.prepare(`SELECT
          COALESCE((SELECT SUM(total) FROM invoices WHERE doctor_id = ? AND invoice_date < ?), 0)
        - COALESCE((SELECT SUM(amount) FROM payments WHERE doctor_id = ? AND pay_date < ?), 0)`)
        .pluck().get(doctorId, f, doctorId, f);
      const opening = money(doc.opening_balance + before);
      const rows = db.prepare(`
        SELECT invoice_date AS date, 'Invoice' AS type, invoice_no AS ref, total AS debit, 0 AS credit, '' AS note, id AS sort_id
          FROM invoices WHERE doctor_id = ? AND invoice_date BETWEEN ? AND ?
        UNION ALL
        SELECT pay_date, 'Payment', mode || CASE WHEN reference <> '' THEN ' · ' || reference ELSE '' END, 0, amount, notes, id
          FROM payments WHERE doctor_id = ? AND pay_date BETWEEN ? AND ?
        ORDER BY date, type, sort_id`).all(doctorId, f, t, doctorId, f, t);
      let bal = opening;
      for (const r of rows) { bal = money(bal + r.debit - r.credit); r.balance = bal; }
      return {
        doctor: doc, from: from || null, to: to || null, opening, rows, closing: bal,
        debit: money(rows.reduce((s, r) => s + r.debit, 0)),
        credit: money(rows.reduce((s, r) => s + r.credit, 0))
      };
    },

    /* ---------- reports ---------- */
    report({ from, to }) {
      const f = requireDate(from, 'From date'), t = requireDate(to, 'To date');
      if (f > t) fail('From date must be before To date.');
      const all = (sql, ...a) => db.prepare(sql).all(...a);
      const one = (sql, ...a) => db.prepare(sql).pluck().get(...a);

      const doctors = all(`
        SELECT d.id, d.name, d.clinic,
          (SELECT COUNT(*) FROM cases c WHERE c.doctor_id = d.id AND c.case_date BETWEEN ? AND ?) AS cases,
          (SELECT COALESCE(SUM(ci.qty),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id
            WHERE c.doctor_id = d.id AND c.case_date BETWEEN ? AND ?) AS units,
          (SELECT COALESCE(SUM(ci.amount),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id
            WHERE c.doctor_id = d.id AND c.case_date BETWEEN ? AND ?) AS value,
          (SELECT COUNT(*) FROM cases c WHERE c.doctor_id = d.id AND c.remake_of IS NOT NULL AND c.case_date BETWEEN ? AND ?) AS remakes,
          (SELECT COALESCE(SUM(total),0) FROM invoices i WHERE i.doctor_id = d.id AND i.invoice_date BETWEEN ? AND ?) AS invoiced,
          (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.doctor_id = d.id AND p.pay_date BETWEEN ? AND ?) AS received
        FROM doctors d ORDER BY value DESC, d.name COLLATE NOCASE`, ...Array(6).fill([f, t]).flat());
      const bal = new Map(this.balances().map((b) => [b.id, b.balance]));
      for (const d of doctors) d.balance = bal.get(d.id) ?? 0;

      const workTypes = all(`
        SELECT wt.id, wt.name, COUNT(DISTINCT c.id) AS cases, COALESCE(SUM(ci.qty),0) AS units,
          COALESCE(SUM(ci.amount),0) AS value,
          COALESCE(SUM(CASE WHEN c.remake_of IS NOT NULL THEN ci.qty END),0) AS remake_units
        FROM case_items ci JOIN cases c ON c.id = ci.case_id JOIN work_types wt ON wt.id = ci.work_type_id
        WHERE c.case_date BETWEEN ? AND ? GROUP BY wt.id ORDER BY units DESC`, f, t);
      for (const w of workTypes) {
        const paidUnits = one(`SELECT COALESCE(SUM(ci.qty),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id
          WHERE ci.work_type_id = ? AND c.case_date BETWEEN ? AND ? AND ci.amount > 0`, w.id, f, t);
        w.avg_rate = paidUnits ? money(w.value / paidUnits) : 0;
      }

      const remakeTotal = one('SELECT COUNT(*) FROM cases WHERE remake_of IS NOT NULL AND case_date BETWEEN ? AND ?', f, t);
      const caseTotal = one('SELECT COUNT(*) FROM cases WHERE case_date BETWEEN ? AND ?', f, t);
      const remakes = {
        total: remakeTotal, cases: caseTotal,
        free: one('SELECT COUNT(*) FROM cases WHERE remake_of IS NOT NULL AND remake_free = 1 AND case_date BETWEEN ? AND ?', f, t),
        byReason: all(`SELECT remake_reason AS name, COUNT(*) AS n FROM cases
          WHERE remake_of IS NOT NULL AND case_date BETWEEN ? AND ? GROUP BY remake_reason COLLATE NOCASE ORDER BY n DESC`, f, t),
        byWorkType: all(`SELECT wt.name, COUNT(DISTINCT c.id) AS n, SUM(ci.qty) AS units FROM cases c
          JOIN case_items ci ON ci.case_id = c.id JOIN work_types wt ON wt.id = ci.work_type_id
          WHERE c.remake_of IS NOT NULL AND c.case_date BETWEEN ? AND ? GROUP BY wt.id ORDER BY n DESC`, f, t),
        byDoctor: all(`SELECT d.name, COUNT(*) AS n,
            (SELECT COUNT(*) FROM cases x WHERE x.doctor_id = d.id AND x.case_date BETWEEN ? AND ?) AS cases
          FROM cases c JOIN doctors d ON d.id = c.doctor_id
          WHERE c.remake_of IS NOT NULL AND c.case_date BETWEEN ? AND ? GROUP BY d.id ORDER BY n DESC`, f, t, f, t)
      };

      const totals = {
        cases: caseTotal,
        units: one(`SELECT COALESCE(SUM(ci.qty),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id WHERE c.case_date BETWEEN ? AND ?`, f, t),
        value: one(`SELECT COALESCE(SUM(ci.amount),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id WHERE c.case_date BETWEEN ? AND ?`, f, t),
        invoiced: one('SELECT COALESCE(SUM(total),0) FROM invoices WHERE invoice_date BETWEEN ? AND ?', f, t),
        received: one('SELECT COALESCE(SUM(amount),0) FROM payments WHERE pay_date BETWEEN ? AND ?', f, t),
        outstanding: money([...bal.values()].reduce((s, v) => s + v, 0))
      };
      return { from: f, to: t, totals, doctors, workTypes, remakes };
    },
    /** Month-by-month figures for the 12 months ending at `month` (YYYY-MM). */
    monthlyTrend(month) {
      const [y, m] = str(month).split('-').map(Number);
      if (!y || !m) fail('Month is invalid.');
      const out = [];
      for (let k = 11; k >= 0; k--) {
        const dt = new Date(y, m - 1 - k, 1);
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        const one = (sql) => db.prepare(sql).pluck().get(key);
        out.push({
          month: key,
          cases: one('SELECT COUNT(*) FROM cases WHERE month_key = ?'),
          units: one('SELECT COALESCE(SUM(ci.qty),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id WHERE c.month_key = ?'),
          value: one('SELECT COALESCE(SUM(ci.amount),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id WHERE c.month_key = ?'),
          remakes: one('SELECT COUNT(*) FROM cases WHERE remake_of IS NOT NULL AND month_key = ?'),
          invoiced: one('SELECT COALESCE(SUM(total),0) FROM invoices WHERE substr(invoice_date,1,7) = ?'),
          received: one('SELECT COALESCE(SUM(amount),0) FROM payments WHERE substr(pay_date,1,7) = ?')
        });
      }
      return out;
    },

    /* ---------- dashboard ---------- */
    dashboard(month) {
      const one = (sql, ...a) => db.prepare(sql).pluck().get(...a);
      return {
        monthCases: one('SELECT COUNT(*) FROM cases WHERE month_key = ?', month),
        monthTeeth: one(`SELECT COALESCE(SUM(ci.qty),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id WHERE c.month_key = ?`, month),
        monthAmount: one(`SELECT COALESCE(SUM(ci.amount),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id WHERE c.month_key = ?`, month),
        pending: one('SELECT COUNT(*) FROM cases WHERE challan_id IS NULL'),
        doctors: one('SELECT COUNT(*) FROM doctors'),
        monthReceived: one(`SELECT COALESCE(SUM(amount),0) FROM payments WHERE substr(pay_date,1,7) = ?`, month),
        monthRemakes: one('SELECT COUNT(*) FROM cases WHERE remake_of IS NOT NULL AND month_key = ?', month),
        outstanding: one(`SELECT COALESCE(SUM(opening_balance),0) FROM doctors`)
          + one('SELECT COALESCE(SUM(total),0) FROM invoices') - one('SELECT COALESCE(SUM(amount),0) FROM payments'),
        unbilled: one(`SELECT COALESCE(SUM(ci.amount),0) FROM case_items ci JOIN cases c ON c.id = ci.case_id
          WHERE c.challan_id IS NOT NULL AND c.invoice_id IS NULL`),
        byWorkType: db.prepare(`SELECT wt.name, SUM(ci.qty) AS qty FROM case_items ci
          JOIN cases c ON c.id = ci.case_id JOIN work_types wt ON wt.id = ci.work_type_id
          WHERE c.month_key = ? GROUP BY wt.id ORDER BY qty DESC`).all(month),
        ...this.productionSummary()
      };
    },
    /** Overdue / due-soon counts and the late list (undelivered cases only). */
    productionSummary() {
      const t = localToday();
      const tomorrow = db.prepare("SELECT date(?, '+1 day')").pluck().get(t);
      const one = (sql, ...a) => db.prepare(sql).pluck().get(...a);
      return {
        inProduction: one('SELECT COUNT(*) FROM cases WHERE challan_id IS NULL'),
        overdue: one('SELECT COUNT(*) FROM cases WHERE challan_id IS NULL AND due_date < ?', t),
        dueToday: one('SELECT COUNT(*) FROM cases WHERE challan_id IS NULL AND due_date = ?', t),
        dueTomorrow: one('SELECT COUNT(*) FROM cases WHERE challan_id IS NULL AND due_date = ?', tomorrow),
        lateList: attachItems(db.prepare(`${CASE_SELECT} WHERE c.challan_id IS NULL AND c.due_date <= ?
          ORDER BY c.due_date, c.id LIMIT 15`).all(tomorrow))
      };
    },

    /** Who did what: stage moves per user, and delivery timeliness, in a date range. */
    staffReport({ from, to }) {
      const f = requireDate(from, 'From date'), t = requireDate(to, 'To date');
      const stages = stagesStmt.all();
      const rows = db.prepare(`
        SELECT COALESCE(l.user_name, '(unknown)') AS user_name, l.user_id, l.stage_id, COUNT(*) AS moves,
          SUM((SELECT COALESCE(SUM(qty),0) FROM case_items ci WHERE ci.case_id = l.case_id)) AS units
        FROM case_stage_log l
        WHERE l.stage_id IS NOT NULL AND substr(l.at,1,10) BETWEEN ? AND ?
        GROUP BY l.user_id, l.user_name, l.stage_id`).all(f, t);
      const users = new Map();
      for (const r of rows) {
        const key = r.user_id ?? r.user_name;
        if (!users.has(key)) users.set(key, { name: r.user_name, moves: 0, units: 0, byStage: {} });
        const u = users.get(key);
        u.moves += r.moves; u.units += r.units;
        u.byStage[r.stage_id] = (u.byStage[r.stage_id] ?? 0) + r.units;
      }
      const delivered = db.prepare(`SELECT c.case_date, c.delivery_date, c.due_date FROM cases c
        WHERE c.challan_id IS NOT NULL AND c.delivery_date BETWEEN ? AND ?`).all(f, t);
      const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
      const withDue = delivered.filter((d) => d.due_date);
      return {
        from: f, to: t, stages,
        users: [...users.values()].sort((a, b) => b.units - a.units),
        delivered: delivered.length,
        avgDays: delivered.length ? Math.round(delivered.reduce((s, d) => s + days(d.case_date, d.delivery_date), 0) / delivered.length * 10) / 10 : null,
        withDue: withDue.length,
        onTime: withDue.filter((d) => d.delivery_date <= d.due_date).length,
        ...this.productionSummary()
      };
    }
  };
}
