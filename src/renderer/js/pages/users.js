import { api, esc, fmtDate, openModal, confirmBox, toast, toastError, emptyRow, formData, state } from '../core.js';
import { avatar } from '../auth.js';
import { MODULES, ALL_PERMS, normalizePerms } from '../../../shared/permissions.js';

const $ = window.jQuery;

const roleBadge = (r) => `<span class="badge ${r.is_admin ? 'text-bg-danger' : 'text-bg-primary'}">${esc(r.name ?? r.role ?? 'No role')}</span>`;

/** Short summary of a role: the pages it opens, with what it can do there. */
function permSummary(r) {
  if (r.is_admin) return '<span class="text-muted">Full access to everything. Cannot be changed.</span>';
  const parts = MODULES.filter((m) => Object.keys(m.actions).some((a) => r.perms.includes(`${m.key}.${a}`))).map((m) => {
    const extra = Object.keys(m.actions).filter((a) => a !== 'view' && r.perms.includes(`${m.key}.${a}`));
    return `<span class="badge text-bg-light border me-1 mb-1"><i class="bi bi-${m.icon} me-1"></i>${esc(m.label)}${
      extra.length ? ` <span class="text-primary">+ ${extra.map((a) => esc(m.actions[a].toLowerCase())).join(', ')}</span>` : ''}</span>`;
  });
  return parts.length ? `<div class="perm-chips">${parts.join('')}</div>` : '<span class="text-danger">No access to any page.</span>';
}

export default async function users($page) {
  const tab = sessionStorage.getItem('usersTab') || 'users';
  $page.html(`
    <div class="page-head">
      <h2><i class="bi bi-people me-2 text-primary"></i>Staff & Users</h2>
      <button class="btn btn-primary btn-sm ms-auto" id="us-add"></button>
    </div>
    <ul class="nav nav-tabs mb-3">
      <li class="nav-item"><a class="nav-link" role="button" data-tab="users"><i class="bi bi-person-lines-fill me-1"></i>Users</a></li>
      <li class="nav-item"><a class="nav-link" role="button" data-tab="roles"><i class="bi bi-shield-lock me-1"></i>Roles & permissions</a></li>
    </ul>
    <div data-pane="users">
      <div class="table-wrap">
        <table class="table table-sm data">
          <thead><tr><th>User</th><th>Role</th><th>Status</th>
            <th class="text-center">Production moves</th><th>Last activity</th><th>Actions</th></tr></thead>
          <tbody id="us-body"></tbody>
        </table>
      </div>
      <p class="small text-muted mt-2 mb-0"><i class="bi bi-info-circle me-1"></i>Give each technician their own login so the
        production history shows who did each stage. A user with history cannot be deleted — switch them off instead.
        Active users appear as tiles on the sign-in screen and in <b>Switch user</b>.</p>
    </div>
    <div data-pane="roles">
      <div class="table-wrap">
        <table class="table table-sm data">
          <thead><tr><th style="width:170px">Role</th><th>Access</th><th class="text-center" style="width:90px">Users</th><th style="width:150px">Actions</th></tr></thead>
          <tbody id="ro-body"></tbody>
        </table>
      </div>
      <p class="small text-muted mt-2 mb-0"><i class="bi bi-info-circle me-1"></i>Changes apply at once, also to users who are signed in.
        A role in use cannot be deleted — give its users another role first.</p>
    </div>`);

  let rows = [], roles = [];
  const loadRoles = async () => {
    roles = await api('listRoles');
    $('#ro-body').html(roles.map((r) => `
      <tr data-id="${r.id}">
        <td>${roleBadge(r)}</td>
        <td class="small">${permSummary(r)}</td>
        <td class="text-center">${r.active_users}${r.users > r.active_users ? ` <span class="text-muted small">(+${r.users - r.active_users} off)</span>` : ''}</td>
        <td class="actions">
          <button class="btn btn-outline-primary btn-sm act-edit"><i class="bi bi-pencil"></i> ${r.is_admin ? 'Rename' : 'Edit'}</button>
          ${r.is_admin ? '' : `<button class="btn btn-outline-secondary btn-sm act-copy" title="Copy into a new role"><i class="bi bi-copy"></i></button>
            <button class="btn btn-outline-danger btn-sm act-del" title="Delete" ${r.users ? 'disabled' : ''}><i class="bi bi-trash"></i></button>`}
        </td>
      </tr>`).join(''));
  };
  const loadUsers = async () => {
    rows = await api('listUsers');
    $('#us-body').html(rows.length ? rows.map((u) => `
      <tr data-id="${u.id}" class="${u.active ? '' : 'text-muted'}">
        <td><div class="d-flex align-items-center gap-2">${avatar(u, 'sm')}<div>
          <div class="fw-semibold">${esc(u.full_name || u.username)}${u.id === state.user.id ? ' <span class="badge text-bg-light border">you</span>' : ''}</div>
          ${u.full_name ? `<div class="small text-muted">${esc(u.username)}</div>` : ''}</div></div></td>
        <td>${roleBadge(u)}</td>
        <td>${u.active ? '<span class="badge text-bg-success">Active</span>' : '<span class="badge text-bg-light border">Switched off</span>'}</td>
        <td class="text-center">${u.moves || ''}</td>
        <td>${u.last_move ? fmtDate(u.last_move.slice(0, 10)) : '—'}</td>
        <td class="actions">
          <button class="btn btn-outline-primary btn-sm act-edit"><i class="bi bi-pencil"></i> Edit</button>
          <button class="btn btn-outline-secondary btn-sm act-pw"><i class="bi bi-key"></i> Password</button>
          ${u.id !== state.user.id ? '<button class="btn btn-outline-danger btn-sm act-del"><i class="bi bi-trash"></i></button>' : ''}
        </td>
      </tr>`).join('') : emptyRow(6));
  };
  const load = () => Promise.all([loadRoles(), loadUsers()]);

  const showTab = (t) => {
    sessionStorage.setItem('usersTab', t);
    $page.find('[data-tab]').removeClass('active').filter(`[data-tab=${t}]`).addClass('active');
    $page.find('[data-pane]').addClass('d-none').filter(`[data-pane=${t}]`).removeClass('d-none');
    $('#us-add').html(t === 'users' ? '<i class="bi bi-person-plus me-1"></i>Add user' : '<i class="bi bi-plus-lg me-1"></i>Add role');
  };
  $page.find('[data-tab]').on('click', function () { showTab(this.dataset.tab); });
  $('#us-add').on('click', () => (sessionStorage.getItem('usersTab') === 'roles' ? editRole() : editUser()));

  /* ---- users ---- */
  const byRow = (el) => rows.find((u) => u.id === $(el).closest('tr').data('id'));
  const editUser = (u = {}) => {
    const def = u.role_id ?? roles.find((r) => r.name.toLowerCase() === 'staff')?.id ?? roles.find((r) => !r.is_admin)?.id;
    openModal({
      title: u.id ? `Edit user · ${esc(u.username)}` : 'Add user', guard: true,
      body: `
        <div class="row g-3">
          <div class="col-6"><label class="form-label">Username *</label>
            <input class="form-control" name="username" value="${esc(u.username)}" required autocomplete="off"></div>
          <div class="col-6"><label class="form-label">Full name</label>
            <input class="form-control" name="full_name" value="${esc(u.full_name)}" placeholder="Shown on tiles and in history"></div>
          <div class="col-6"><label class="form-label">Role *</label>
            <select class="form-select" name="role_id">${roles.map((r) =>
              `<option value="${r.id}" ${r.id === def ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
          <div class="col-6"><label class="form-label">${u.id ? 'New password' : 'Password *'}</label>
            <input class="form-control" name="password" type="password" autocomplete="new-password" placeholder="${u.id ? 'Leave empty to keep' : 'Min 6 characters'}"></div>
          <div class="col-12"><div class="form-check form-switch">
            <input class="form-check-input" type="checkbox" id="us-active" ${u.active === 0 ? '' : 'checked'}>
            <label class="form-check-label" for="us-active">Active (can sign in)</label></div></div>
          <div class="col-12 small" id="us-help"></div>
        </div>`,
      onShown: ($m) => {
        const help = () => $m.find('#us-help').html(permSummary(roles.find((r) => r.id === Number($m.find('[name=role_id]').val()))));
        $m.find('[name=role_id]').on('change', help); help();
      },
      onSubmit: async ($m) => {
        await api('saveUser', { id: u.id, ...formData($m), active: $m.find('#us-active').prop('checked') });
        toast('User saved');
        await load();
      }
    });
  };

  $('#us-body')
    .on('click', '.act-edit', function () { editUser(byRow(this)); })
    .on('click', '.act-pw', function () {
      const u = byRow(this);
      openModal({
        title: `Reset password · ${esc(u.username)}`, size: 'modal-sm', submitText: 'Set password',
        body: '<input class="form-control" name="password" type="password" placeholder="New password (min 6)" autocomplete="new-password">',
        onSubmit: async ($m) => { await api('resetUserPassword', { id: u.id, password: $m.find('[name=password]').val() }); toast('Password changed'); }
      });
    })
    .on('click', '.act-del', async function () {
      const u = byRow(this);
      if (!(await confirmBox(`Delete user <b>${esc(u.username)}</b>?`))) return;
      try { await api('deleteUser', u.id); toast('User deleted'); await load(); } catch (e) { toastError(e); }
    });

  /* ---- roles ---- */
  const roleRow = (el) => roles.find((r) => r.id === $(el).closest('tr').data('id'));
  const editRole = (r = { perms: [] }, copy = false) => {
    const isAdminRole = Boolean(r.is_admin);
    const name = copy ? `${r.name} copy` : r.name ?? '';
    const grid = MODULES.map((m) => `
      <tr data-mod="${m.key}">
        <td class="fw-semibold text-nowrap"><i class="bi bi-${m.icon} me-2 text-muted"></i>${esc(m.label)}</td>
        <td><div class="d-flex flex-wrap gap-3">${Object.entries(m.actions).map(([a, label]) => `
          <div class="form-check"><input class="form-check-input" type="checkbox" id="pm-${m.key}-${a}" value="${m.key}.${a}"
            ${r.perms.includes(`${m.key}.${a}`) ? 'checked' : ''} ${isAdminRole ? 'disabled' : ''}>
            <label class="form-check-label" for="pm-${m.key}-${a}">${esc(label)}</label></div>`).join('')}</div></td>
        <td class="text-end">${isAdminRole ? '' : `<button type="button" class="btn btn-link btn-sm p-0 pm-row">all</button>`}</td>
      </tr>`).join('');
    openModal({
      title: r.id && !copy ? `Edit role · ${esc(r.name)}` : 'Add role', size: 'modal-lg', guard: true,
      body: `
        <div class="row g-3 mb-3 align-items-end">
          <div class="col-md-6"><label class="form-label">Role name *</label>
            <input class="form-control" name="name" value="${esc(name)}" required maxlength="40" placeholder="e.g. Accountant, Reception"></div>
          <div class="col-md-6 text-md-end">${isAdminRole ? '' : `
            <div class="btn-group btn-group-sm">
              <button type="button" class="btn btn-outline-secondary" id="pm-viewall">View everything</button>
              <button type="button" class="btn btn-outline-secondary" id="pm-none">Clear</button></div>`}</div>
        </div>
        ${isAdminRole ? '<div class="alert alert-info py-2 small"><i class="bi bi-info-circle me-1"></i>Admin always has full access, so at least one person can manage the lab. Only the name can be changed.</div>' : ''}
        <table class="table table-sm perm-grid mb-2"><tbody>${grid}</tbody></table>
        <p class="small text-muted mb-0"><i class="bi bi-lightbulb me-1"></i>Ticking any action also ticks <b>View</b> for that page.
          Invoices, Payments and editing Doctors / Work types also need <b>Money & rates</b>, so it is ticked for you.
          Everyone can change their own password from <b>Switch user</b> (or by clicking their name in the top bar).</p>`,
      onShown: ($m) => {
        const $boxes = $m.find('.perm-grid input');
        // Keep the ticks consistent with what the server will save
        const sync = () => {
          const perms = normalizePerms($boxes.filter(':checked').toArray().map((el) => el.value));
          $boxes.each(function () { this.checked = perms.includes(this.value); });
        };
        $boxes.on('change', function () {
          // Unticking "view" unticks the module's other actions
          if (!this.checked && this.value.endsWith('.view')) {
            const mod = this.value.split('.')[0];
            $boxes.filter((_, el) => el.value.startsWith(mod + '.')).prop('checked', false);
            if (mod === 'money') $boxes.filter((_, el) => /^(invoices|payments)\.|^(doctors|worktypes)\.edit$/.test(el.value)).prop('checked', false);
          }
          sync();
        });
        $m.on('click', '.pm-row', function () {
          const $in = $(this).closest('tr').find('input');
          $in.prop('checked', !$in.toArray().every((el) => el.checked));
          sync();
        });
        $m.find('#pm-viewall').on('click', () => {
          $boxes.filter((_, el) => el.value.endsWith('.view') && el.value !== 'users.manage').prop('checked', true); sync();
        });
        $m.find('#pm-none').on('click', () => $boxes.prop('checked', false));
      },
      onSubmit: async ($m) => {
        const perms = $m.find('.perm-grid input:checked').toArray().map((el) => el.value).filter((p) => ALL_PERMS.includes(p));
        await api('saveRole', { id: copy ? undefined : r.id, name: $m.find('[name=name]').val(), perms });
        toast('Role saved');
        await load();
        // Editing your own role changes what you may do: refresh the menu
        if (r.id === state.user.role_id) location.reload();
      }
    });
  };

  $('#ro-body')
    .on('click', '.act-edit', function () { editRole(roleRow(this)); })
    .on('click', '.act-copy', function () { editRole(roleRow(this), true); })
    .on('click', '.act-del', async function () {
      const r = roleRow(this);
      if (!(await confirmBox(`Delete role <b>${esc(r.name)}</b>?`))) return;
      try { await api('deleteRole', r.id); toast('Role deleted'); await load(); } catch (e) { toastError(e); }
    });

  showTab(tab);
  await load();
}
