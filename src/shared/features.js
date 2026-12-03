/*
 * Parts of the app the vendor can switch off per lab from the control server (control-server/src/app.js, FEATURES).
 * Off = its pages are hidden (renderer) and its methods are refused (main.js). The data itself is never touched.
 * No Node or browser imports here: this file is loaded by both sides.
 */
export const FEATURES = {
  invoices: { label: 'Invoices & GST billing', pages: ['invoices'],
    methods: ['listInvoices', 'getInvoice', 'lastBrand', 'peekInvoiceNo', 'unbilledCases', 'createInvoice', 'updateInvoice', 'deleteInvoice'] },
  payments: { label: 'Payments & balances', pages: ['payments'],
    // balances and ledger stay: Reports (outstanding) and Doctors (ledger) use them too
    methods: ['listPayments', 'savePayment', 'deletePayment'] },
  production: { label: 'Production board & QR scan', pages: ['production'],
    methods: ['production', 'moveCaseStage', 'advanceCase', 'saveStage', 'deleteStage', 'moveStageOrder', 'caseByCode'] },
  reports: { label: 'Reports', pages: ['reports'], methods: ['report', 'monthlyTrend', 'staffReport'] },
  remakes: { label: 'Remakes & warranty', pages: ['remakes'], methods: ['listRemakes', 'warrantyLookup'] },
  whatsapp: { label: 'Send on WhatsApp', pages: [], methods: ['shareWhatsApp'] }
};

/** Feature that owns this method (or page), or null. */
export const featureOfMethod = (m) => Object.keys(FEATURES).find((k) => FEATURES[k].methods.includes(m)) ?? null;
export const featureOfPage = (p) => Object.keys(FEATURES).find((k) => FEATURES[k].pages.includes(p)) ?? null;

/** Methods that save, change or delete lab work: refused while the app is read-only (lock, subscription over...).
 *  Signing in, own password, users, Lab Settings, folders and backups keep working, so the lab can always recover. */
export const WRITE_METHODS = new Set([
  'saveCase', 'deleteCase', 'saveWorkType', 'deleteWorkType', 'saveDoctor', 'deleteDoctor', 'saveDoctorRates',
  'saveStage', 'deleteStage', 'moveStageOrder', 'moveCaseStage', 'advanceCase',
  'createChallan', 'updateChallan', 'deleteChallan', 'createInvoice', 'updateInvoice', 'deleteInvoice',
  'savePayment', 'deletePayment'
]);
