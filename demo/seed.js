// Sample lab for the browser demo: a made-up lab, doctors, staff and about six weeks of cases, challans, invoices and
// payments, all created through the app's real business code (repo.js), so every number on screen is worked out by it.
// Every name, phone number and address here is invented.
let state = 20261203;
const rand = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };   // same data every load
const pick = (a) => a[Math.floor(rand() * a.length)];
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const plus = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };

const LAB = {
  lab_name: 'Sunrise Dental Lab', address: 'Shop 4, Lotus Plaza, FC Road, Pune 411004', contact_name: 'Anil Gaikwad',
  phone: '98765 40000', email: 'hello@sunrise-lab.example', gstin: '', gst_percent: '0',
  bank_details: 'Sample Bank, A/c 000123456789, IFSC SAMP0000123', upi_id: 'sunriselab@upi',
  challan_prefix: 'DC-', challan_next: '101', invoice_prefix: 'INV-', invoice_next: '51', default_due_days: '5', pdf_lock: 'off',
  ...Object.fromEntries(['lab', 'studio'].flatMap((b) => Object.entries({
    name: 'SUNRISE DENTAL', sub: b === 'lab' ? 'LAB' : 'STUDIO', person: b === 'lab' ? 'ANIL GAIKWAD' : 'SEEMA GAIKWAD',
    phones: b === 'lab' ? '98765 40000\n98765 40001' : '98765 40002', address: 'Shop 4, Lotus Plaza, FC Road, Pune',
    email: 'hello@sunrise-lab.example', upi: `sunrise${b}@upi`, bank: 'Sample Bank\nA/c 000123456789\nIFSC SAMP0000123', logo: '',
  }).map(([f, v]) => [`brand_${b}_${f}`, v]))),
};
// default rate (Rs) and warranty (months) per seeded work type
const RATES = {
  'Ceramic Metal': [900, 12], 'DMLS PFM': [1200, 24], Denture: [2500, 6], 'Flexible Denture': [3500, 6], 'Full Metal': [700, 12],
  'IPS Classic': [2500, 36], 'IPS E-Max': [4500, 60], 'IPS d.SIGN': [3500, 36], Implant: [3000, 24], 'PFM CAD/CAM': [1400, 24],
  'PFM Facing': [800, 12], 'Zircodont Layering': [5500, 60], 'Zircodont Monolith': [4000, 60],
};
const DOCTORS = [
  ['Aditi Kulkarni', 'Smile Care Dental Clinic', 'Kothrud', '9876500201'], ['Rohit Deshpande', 'Deshpande Dental', 'Aundh', '9876500202'],
  ['Sneha Patil', 'Bright Smiles', 'Baner', '9876500203'], ['Kunal Joshi', 'Joshi Dental Hospital', 'Camp', '9876500204'],
  ['Meera Shah', 'Pearl Dental Studio', 'Viman Nagar', '9876500205'], ['Sameer Khan', 'City Dental Care', 'Kondhwa', '9876500206'],
  ['Pooja Naik', 'Naik Dental Clinic', 'Hadapsar', '9876500207'],
];
const PATIENTS = ['Ramesh Pawar', 'Sunita More', 'Vijay Jadhav', 'Kavita Shinde', 'Prakash Bhosale', 'Lata Chavan', 'Nitin Salvi',
  'Asha Kale', 'Deepak Mane', 'Rekha Gokhale', 'Suresh Thorat', 'Manisha Kadam', 'Ajay Sawant', 'Vaishali Lokhande', 'Mahesh Ingle',
  'Shalini Rane', 'Ganesh Pandit', 'Smita Bapat', 'Arun Phadke', 'Neeta Apte', 'Sachin Gore', 'Usha Damle', 'Rahul Karve', 'Jyoti Mhatre'];
const COMMON = ['Ceramic Metal', 'Ceramic Metal', 'PFM CAD/CAM', 'DMLS PFM', 'Zircodont Monolith', 'IPS E-Max', 'Full Metal', 'Zircodont Layering'];
const QUADS = ['UR', 'UL', 'LR', 'LL'];

export function seed(repo, db) {
  repo.saveSettings({ ...repo.getSettings(), ...LAB });
  const types = Object.fromEntries(repo.listWorkTypes().map((w) => [w.name, w]));
  for (const [name, [rate, warranty]] of Object.entries(RATES))
    if (types[name]) repo.saveWorkType({ ...types[name], default_rate: rate, warranty_months: warranty });
  for (const [name, clinic, location, phone] of DOCTORS)
    repo.saveDoctor({ name, clinic, location, phone, opening_balance: rand() < 0.3 ? 1000 * Math.ceil(rand() * 8) : 0 });
  const doctors = repo.listDoctors();
  // two doctors have their own rates for the common work
  repo.saveDoctorRates(doctors[0].id, [{ work_type_id: types['Ceramic Metal'].id, rate: 850 }, { work_type_id: types['IPS E-Max'].id, rate: 4200 }]);
  repo.saveDoctorRates(doctors[3].id, [{ work_type_id: types['Zircodont Monolith'].id, rate: 3700 }]);

  const roles = Object.fromEntries(repo.listRoles().map((r) => [r.name, r.id]));
  const admin = repo.sessionUser(repo.loginUsers().find((u) => u.username === 'admin').id);
  repo.saveUser({ username: 'ravi', full_name: 'Ravi (technician)', role_id: roles.Staff, password: 'staff123' }, admin);
  repo.saveUser({ username: 'meena', full_name: 'Meena (accounts)', role_id: roles.Viewer, password: 'viewer123' }, admin);
  const ravi = repo.sessionUser(repo.loginUsers().find((u) => u.username === 'ravi').id);

  // ---- cases over the last 45 days (no Sundays)
  const cases = [];
  for (let day = 45; day >= 0; day--) {
    const d = daysAgo(day);
    if (d.getDay() === 0) continue;
    for (let n = 2 + Math.floor(rand() * 4); n > 0; n--) {
      const date = ymd(d);
      const items = [];
      for (let k = rand() < 0.2 ? 2 : 1; k > 0; k--) {
        const wt = pick(rand() < 0.1 ? ['Denture', 'Flexible Denture', 'Implant'] : COMMON);
        if (items.some((i) => i.work_type_id === types[wt].id)) continue;
        if (wt.includes('Denture')) { items.push({ work_type_id: types[wt].id, teeth: [], qty: 1 }); continue; }
        const q = pick(QUADS), first = 1 + Math.floor(rand() * 6);
        const teeth = Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, i) => `${q}${Math.min(8, first + i)}`);
        items.push({ work_type_id: types[wt].id, teeth: [...new Set(teeth)] });
      }
      const c = repo.saveCase({ case_date: date, due_date: plus(date, 5), doctor_id: pick(doctors).id, patient_name: pick(PATIENTS),
        notes: rand() < 0.15 ? pick(['Shade A2', 'Shade A3, rush', 'Bite registration sent', 'Try-in first']) : '', items }, admin);
      cases.push({ id: c.id, doctor: c.doctor_id, date, age: day });
    }
  }

  // ---- production: recent cases are somewhere in the stages; older ones are delivered on weekly challans
  for (const c of cases.filter((x) => x.age <= 6)) {
    for (let s = Math.min(6, Math.floor((6 - c.age) * rand() * 1.4)); s > 0; s--) repo.advanceCase({ caseId: c.id }, rand() < 0.7 ? ravi : admin);
  }
  const older = cases.filter((x) => x.age > 6);
  const byDoctorWeek = new Map();
  for (const c of older) {
    const key = `${c.doctor}|${Math.floor((c.age - 7) / 7)}`;
    if (!byDoctorWeek.has(key)) byDoctorWeek.set(key, []);
    byDoctorWeek.get(key).push(c);
  }
  const challans = [...byDoctorWeek.values()].map((list) => ({ list, date: plus(list.map((c) => c.date).sort().at(-1), 4) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const { list, date } of challans) {
    const day = date > ymd(new Date()) ? ymd(new Date()) : date;
    repo.createChallan({ doctorId: list[0].doctor, date: day, caseIds: list.map((c) => c.id) }, admin);
  }

  // ---- a remake under warranty (free)
  const delivered = older[3];
  if (delivered) {
    const orig = repo.getCase(delivered.id);
    repo.saveCase({ case_date: ymd(daysAgo(2)), due_date: ymd(daysAgo(-3)), doctor_id: orig.doctor_id, patient_name: orig.patient_name,
      remake_of: orig.id, remake_reason: 'Shade mismatch', remake_free: 1,
      items: orig.items.map((i) => ({ work_type_id: i.work_type_id, teeth: i.teeth, qty: i.qty })) }, admin);
  }

  // ---- monthly invoices for delivered work of each finished month: older months are paid, last month partly
  const now = new Date();
  for (const back of [2, 1]) {
    const end = ymd(new Date(now.getFullYear(), now.getMonth() - back + 1, 0));
    const start = `${end.slice(0, 8)}01`;
    for (const doc of doctors) {
      const open = repo.unbilledCases({ doctorId: doc.id, from: start, to: end });
      if (!open.length) continue;
      const inv = repo.createInvoice({ doctorId: doc.id, date: end, caseIds: open.map((c) => c.id), discount: rand() < 0.3 ? 200 : 0,
        gst_percent: 0, tax_mode: 'intra', notes: '', brand: rand() < 0.75 ? 'lab' : 'studio' });
      const r = rand();
      if (back === 1 && r > 0.75) continue;   // some doctors have not paid last month's bill yet
      const paid = back === 2 || r < 0.45 ? inv.total : Math.round(inv.total * 0.5);
      const payDay = back === 2 ? plus(end, 3 + Math.floor(rand() * 10)) : ymd(daysAgo(Math.floor(rand() * Math.min(10, now.getDate()))));
      repo.savePayment({ doctor_id: doc.id, pay_date: payDay > ymd(now) ? ymd(now) : payDay, amount: paid,
        mode: pick(['UPI', 'UPI', 'Bank transfer', 'Cash', 'Cheque']), reference: inv.invoice_no });
    }
  }
  return db;
}
