const Database = function (...a) { return new globalThis.__DemoDatabase(...a); };   // demo/shim.js
import crypto from '../../demo/crypto-stub.js';
import { DEFAULT_ROLES } from '../shared/permissions.js';

export const DEFAULT_WORK_TYPES = [
  'Ceramic Metal', 'DMLS PFM', 'Denture', 'Flexible Denture', 'Full Metal',
  'IPS Classic', 'IPS E-Max', 'IPS d.SIGN', 'Implant', 'PFM CAD/CAM',
  'PFM Facing', 'Zircodont Layering', 'Zircodont Monolith'
];

// Work type colours (tooth chart). New work types take the next one in turn.
export const WORK_TYPE_COLORS = [
  '#a020a0', '#2f7a6f', '#a8a800', '#7b2ff7', '#6b7280', '#0a8a0a', '#7a0f2a', '#c0224f',
  '#4ea3dc', '#c06aa8', '#d65a5a', '#2f5a1a', '#1155cc', '#22889a', '#1fbf6f', '#3f3f46',
  '#3a36a0', '#5bb8c8', '#b8a070', '#475a7a', '#b87070', '#a87050', '#0b2a3a', '#f06a00',
  '#f5a800', '#e8141a', '#6b4c0a', '#5a0aa0'
];

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// Ordered migrations; PRAGMA user_version tracks which ran. Append only.
const MIGRATIONS = [
  (db) => {
    db.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

      CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin','viewer')),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );

      CREATE TABLE work_types (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        default_rate REAL NOT NULL DEFAULT 0 CHECK (default_rate >= 0)
      );

      CREATE TABLE doctors (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        clinic TEXT, location TEXT, phone TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );

      CREATE TABLE doctor_rates (
        doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
        work_type_id INTEGER NOT NULL REFERENCES work_types(id) ON DELETE CASCADE,
        rate REAL NOT NULL CHECK (rate >= 0),
        PRIMARY KEY (doctor_id, work_type_id)
      );

      CREATE TABLE challans (
        id INTEGER PRIMARY KEY,
        challan_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        challan_date TEXT NOT NULL,
        doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );

      CREATE TABLE cases (
        id INTEGER PRIMARY KEY,
        case_date TEXT NOT NULL,
        month_key TEXT NOT NULL,
        model_no INTEGER NOT NULL,
        doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
        patient_name TEXT NOT NULL,
        challan_id INTEGER REFERENCES challans(id) ON DELETE SET NULL,
        delivery_date TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        UNIQUE (month_key, model_no)
      );
      CREATE INDEX idx_cases_month ON cases(month_key);
      CREATE INDEX idx_cases_doctor ON cases(doctor_id);
      CREATE INDEX idx_cases_challan ON cases(challan_id);

      CREATE TABLE case_items (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        work_type_id INTEGER NOT NULL REFERENCES work_types(id) ON DELETE RESTRICT,
        teeth TEXT NOT NULL DEFAULT '[]',
        qty INTEGER NOT NULL CHECK (qty > 0),
        rate REAL NOT NULL DEFAULT 0,
        amount REAL NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_items_case ON case_items(case_id);
    `);

    const setting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries({
      lab_name: 'Delta Labs', address: '', email: '', contact_name: '', phone: '',
      challan_prefix: 'DC-', challan_next: '1'
    })) setting.run(k, v);

    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .run('admin', hashPassword('admin@123'), 'admin');

    const wt = db.prepare('INSERT INTO work_types (name, default_rate) VALUES (?, 0)');
    for (const name of DEFAULT_WORK_TYPES) wt.run(name);
  },

  // v2: invoices, payments, doctor ledger, remakes, warranty
  (db) => {
    db.exec(`
      ALTER TABLE doctors ADD COLUMN gstin TEXT;
      ALTER TABLE doctors ADD COLUMN opening_balance REAL NOT NULL DEFAULT 0;
      ALTER TABLE work_types ADD COLUMN warranty_months INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE case_items ADD COLUMN warranty_months INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE invoices (
        id INTEGER PRIMARY KEY,
        invoice_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
        invoice_date TEXT NOT NULL,
        doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
        subtotal REAL NOT NULL DEFAULT 0,
        discount REAL NOT NULL DEFAULT 0,
        gst_percent REAL NOT NULL DEFAULT 0,
        tax_mode TEXT NOT NULL DEFAULT 'intra' CHECK (tax_mode IN ('intra','inter')),
        cgst REAL NOT NULL DEFAULT 0, sgst REAL NOT NULL DEFAULT 0, igst REAL NOT NULL DEFAULT 0,
        round_off REAL NOT NULL DEFAULT 0,
        total REAL NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );
      CREATE INDEX idx_invoices_doctor ON invoices(doctor_id, invoice_date);

      CREATE TABLE payments (
        id INTEGER PRIMARY KEY,
        doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
        pay_date TEXT NOT NULL,
        amount REAL NOT NULL CHECK (amount > 0),
        mode TEXT NOT NULL DEFAULT 'Cash',
        reference TEXT, notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );
      CREATE INDEX idx_payments_doctor ON payments(doctor_id, pay_date);

      ALTER TABLE cases ADD COLUMN invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL;
      ALTER TABLE cases ADD COLUMN remake_of INTEGER REFERENCES cases(id) ON DELETE SET NULL;
      ALTER TABLE cases ADD COLUMN remake_reason TEXT;
      ALTER TABLE cases ADD COLUMN remake_free INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX idx_cases_invoice ON cases(invoice_id);
      CREATE INDEX idx_cases_remake ON cases(remake_of);
    `);
    const setting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries({
      invoice_prefix: 'INV-', invoice_next: '1', gstin: '', gst_percent: '0',
      bank_details: '', upi_id: ''
    })) setting.run(k, v);
  },

  // v3: staff users, production stages, due dates, stage history
  (db) => {
    // Rebuild users to allow the 'staff' role and add name / active
    db.exec(`
      CREATE TABLE users_new (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff','viewer')),
        full_name TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );
      INSERT INTO users_new (id, username, password_hash, role, created_at)
        SELECT id, username, password_hash, role, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;

      CREATE TABLE stages (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      ALTER TABLE cases ADD COLUMN stage_id INTEGER REFERENCES stages(id) ON DELETE SET NULL;
      ALTER TABLE cases ADD COLUMN due_date TEXT;
      ALTER TABLE cases ADD COLUMN stage_at TEXT;
      CREATE INDEX idx_cases_stage ON cases(stage_id);
      CREATE INDEX idx_cases_due ON cases(due_date);

      CREATE TABLE case_stage_log (
        id INTEGER PRIMARY KEY,
        case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        stage_id INTEGER REFERENCES stages(id) ON DELETE SET NULL,
        stage_name TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        user_name TEXT,
        at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        note TEXT
      );
      CREATE INDEX idx_stage_log_case ON case_stage_log(case_id);
      CREATE INDEX idx_stage_log_at ON case_stage_log(at);
    `);
    const ins = db.prepare('INSERT INTO stages (name, sort_order) VALUES (?, ?)');
    DEFAULT_STAGES.forEach((name, i) => ins.run(name, i + 1));
    const first = db.prepare('SELECT id FROM stages ORDER BY sort_order LIMIT 1').pluck().get();
    const last = db.prepare('SELECT id FROM stages ORDER BY sort_order DESC LIMIT 1').pluck().get();
    // Existing work: delivered cases are finished, the rest start at the first stage
    db.prepare('UPDATE cases SET stage_id = CASE WHEN challan_id IS NOT NULL THEN ? ELSE ? END, stage_at = updated_at').run(last, first);
    db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('default_due_days', '5');
  },

  // v4: colour per work type (tooth chart)
  (db) => {
    db.exec('ALTER TABLE work_types ADD COLUMN color TEXT');
    const set = db.prepare('UPDATE work_types SET color = ? WHERE id = ?');
    db.prepare('SELECT id FROM work_types ORDER BY id').pluck().all()
      .forEach((id, i) => set.run(WORK_TYPE_COLORS[i % WORK_TYPE_COLORS.length], id));
  },

  // v5: password-protected challan / invoice PDFs (off | lab = one lab password | phone = doctor's mobile)
  (db) => {
    const setting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    setting.run('pdf_lock', 'off');
    setting.run('pdf_password', '');
  },

  // v6: two letterheads for invoices (cash / credit memo): LAB and STUDIO
  (db) => {
    db.exec(`ALTER TABLE invoices ADD COLUMN brand TEXT NOT NULL DEFAULT 'lab' CHECK (brand IN ('lab','studio'))`);
    const setting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(BRAND_DEFAULTS)) setting.run(k, v);
  },

  // v7: editable roles with permissions. users.role (fixed admin/staff/viewer text) becomes users.role_id.
  // Columns are renamed / dropped instead of rebuilding the table, so case_stage_log.user_id links are kept.
  (db) => {
    db.exec(`
      CREATE TABLE roles (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        is_admin INTEGER NOT NULL DEFAULT 0,
        perms TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );
      ALTER TABLE users ADD COLUMN role_id INTEGER REFERENCES roles(id) ON DELETE RESTRICT;
    `);
    const ins = db.prepare('INSERT INTO roles (name, is_admin, perms) VALUES (?, ?, ?)');
    const setRole = db.prepare('UPDATE users SET role_id = ? WHERE role = ?');
    for (const r of DEFAULT_ROLES) {
      const id = ins.run(r.name, r.is_admin, JSON.stringify(r.perms)).lastInsertRowid;
      setRole.run(id, r.name.toLowerCase());
    }
    db.exec('ALTER TABLE users DROP COLUMN role');
  },

  // v8: "Lab Settings" became a permission (settings.view); before, every role could open it.
  // Roles that had it open keep it, except Staff. Any role with settings.edit gets view through normalizePerms.
  (db) => {
    const upd = db.prepare('UPDATE roles SET perms = ? WHERE id = ?');
    for (const r of db.prepare("SELECT id, perms FROM roles WHERE is_admin = 0 AND name <> 'Staff' COLLATE NOCASE").all()) {
      const perms = JSON.parse(r.perms);
      if (!perms.includes('settings.view')) upd.run(JSON.stringify([...perms, 'settings.view']), r.id);
    }
  },

  // v9: each letterhead (Lab / Studio) gets its own UPI ID and bank details for the payment QR on the bill.
  // Start both from the lab-wide values so nothing printed today goes missing.
  (db) => {
    const get = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').pluck().get(k) ?? '';
    const setting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const b of ['lab', 'studio']) {
      setting.run(`brand_${b}_upi`, get('upi_id'));
      setting.run(`brand_${b}_bank`, get('bank_details'));
    }
  },

  // v10: licence and remote control (src/main/control/). Kept out of `settings` so the lab key and the signed
  // config are never sent to the screens with getSettings.
  (db) => {
    db.exec('CREATE TABLE control_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }
];

export const BRANDS = ['lab', 'studio'];
export const BRAND_FIELDS = ['name', 'sub', 'person', 'phones', 'address', 'email', 'logo', 'upi', 'bank'];
const BRAND_DEFAULTS = Object.fromEntries(['lab', 'studio'].flatMap((b) =>
  ['name', 'sub', 'person', 'phones', 'address', 'email', 'logo'].map((f) => [`brand_${b}_${f}`, f === 'sub' ? b.toUpperCase() : ''])));

export const DEFAULT_STAGES = [
  'Received', 'Model / Die', 'Wax-up / Design', 'Metal / Milling', 'Ceramic / Layering',
  'Finishing', 'Quality check', 'Ready'
];

export function openDatabase(file) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');

  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      MIGRATIONS[v](db);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}
