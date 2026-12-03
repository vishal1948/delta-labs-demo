/*
 * Permission catalogue, shared by the main process (checks) and the renderer (menus, buttons, role editor).
 * A role holds a list of permission keys such as "cases.edit". The Admin role always has every permission.
 * No Node or browser imports here: this file is loaded by both sides.
 */
export const MODULES = [
  { key: 'dashboard', label: 'Dashboard', icon: 'speedometer2', actions: { view: 'Open' } },
  { key: 'cases', label: 'Cases', icon: 'journal-medical', actions: { view: 'View', edit: 'Add / edit / remake', delete: 'Delete' } },
  { key: 'production', label: 'Production', icon: 'kanban', actions: { view: 'View board', move: 'Move cases / scan', stages: 'Manage stages' } },
  { key: 'challans', label: 'Delivery Challans', icon: 'truck', actions: { view: 'View / print', edit: 'Create / edit', delete: 'Delete' } },
  { key: 'invoices', label: 'Invoices', icon: 'receipt', actions: { view: 'View / print', edit: 'Create / edit', delete: 'Delete' } },
  { key: 'payments', label: 'Payments & Balances', icon: 'wallet2', actions: { view: 'View / ledger', edit: 'Record / edit', delete: 'Delete' } },
  { key: 'remakes', label: 'Remakes & Warranty', icon: 'arrow-repeat', actions: { view: 'View' } },
  { key: 'reports', label: 'Reports', icon: 'bar-chart-line', actions: { view: 'View / print' } },
  { key: 'worktypes', label: 'Work Types', icon: 'tags', actions: { view: 'View', edit: 'Add / edit', delete: 'Delete' } },
  { key: 'doctors', label: 'Doctors', icon: 'person-vcard', actions: { view: 'View', edit: 'Add / edit / rates', delete: 'Delete' } },
  { key: 'money', label: 'Money & rates', icon: 'currency-rupee', actions: { view: 'See amounts, rates and balances' } },
  { key: 'settings', label: 'Lab Settings', icon: 'gear', actions: { view: 'Open', edit: 'Change settings, folders, backup' } },
  { key: 'users', label: 'Staff & Users', icon: 'people', actions: { manage: 'Manage users and roles' } }
];

export const ALL_PERMS = MODULES.flatMap((m) => Object.keys(m.actions).map((a) => `${m.key}.${a}`));

// Billing pages and editing doctors / work types work with money, so they switch "Money & rates" on.
const NEEDS_MONEY = ['invoices.', 'payments.', 'doctors.edit', 'worktypes.edit'];

/** Clean a list of permission keys: drop unknown ones, any action switches on "view" of its module, billing needs money. */
export function normalizePerms(list) {
  const set = new Set((Array.isArray(list) ? list : []).filter((p) => ALL_PERMS.includes(p)));
  for (const p of [...set]) {
    const [mod] = p.split('.');
    if (ALL_PERMS.includes(`${mod}.view`)) set.add(`${mod}.view`);
    if (NEEDS_MONEY.some((n) => p.startsWith(n))) set.add('money.view');
  }
  return ALL_PERMS.filter((p) => set.has(p));
}

/** Roles created on first run (same access as the old fixed Staff / Viewer roles). */
export const DEFAULT_ROLES = [
  { name: 'Admin', is_admin: 1, perms: [] },
  { name: 'Staff', is_admin: 0, perms: ['dashboard.view', 'cases.view', 'production.view', 'production.move', 'remakes.view'] },
  { name: 'Viewer', is_admin: 0, perms: ['dashboard.view', 'cases.view', 'production.view', 'challans.view', 'invoices.view',
    'payments.view', 'remakes.view', 'reports.view', 'worktypes.view', 'doctors.view', 'money.view', 'settings.view'] }
];
