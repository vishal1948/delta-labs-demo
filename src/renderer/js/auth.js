/* Sign-in screen (user tiles + password) and the "Switch user" dialog. */
import { api, esc, state, openModal, toast } from './core.js';

const $ = window.jQuery;

const COLORS = ['#0d6efd', '#6f42c1', '#d63384', '#dc3545', '#fd7e14', '#198754', '#20c997', '#0dcaf0', '#6610f2', '#b8860b'];
const displayName = (u) => u.full_name || u.username;
const initials = (u) => displayName(u).split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

export const avatar = (u, size = '') =>
  `<span class="avatar ${size}" style="background:${COLORS[u.id % COLORS.length]}">${esc(initials(u))}</span>`;

const roleBadge = (u) => `<span class="badge ${u.is_admin ? 'text-bg-danger' : 'text-bg-secondary'}">${esc(u.role ?? 'No role')}</span>`;

function tilesHtml(users, currentId) {
  return `<div class="user-tiles">${users.map((u) => `
    <button type="button" class="user-tile ${u.id === currentId ? 'current' : ''}" data-id="${u.id}"
      ${u.id === currentId ? 'disabled title="Signed in now"' : ''}>
      ${avatar(u)}
      <span class="nm">${esc(displayName(u))}</span>
      ${u.full_name ? `<span class="un">${esc(u.username)}</span>` : ''}
      ${u.id === currentId ? '<span class="badge text-bg-light border">signed in</span>' : roleBadge(u)}
    </button>`).join('')}</div>`;
}

function passwordHtml(u, { canGoBack, submitText }) {
  return `
    <div class="login-who mb-3">
      ${avatar(u, 'lg')}
      <div class="min-w-0"><div class="fw-bold fs-5 text-truncate">${esc(displayName(u))}</div>
        <div class="small text-muted">${esc(u.username)} · ${roleBadge(u)}</div></div>
    </div>
    <label class="form-label" for="au-pw">Password</label>
    <div class="input-group mb-1">
      <input class="form-control" id="au-pw" type="password" autocomplete="current-password" required>
      <button class="btn btn-outline-secondary" type="button" id="au-eye" title="Show / hide password"><i class="bi bi-eye"></i></button>
    </div>
    <div class="caps-warn d-none mb-1" id="au-caps"><i class="bi bi-capslock-fill me-1"></i>Caps Lock is on</div>
    <div class="alert alert-danger py-2 small d-none mt-2 mb-0" id="au-error"></div>
    <button class="btn btn-primary w-100 mt-3" type="button" id="au-go"><i class="bi bi-box-arrow-in-right me-1"></i>${submitText}</button>
    ${canGoBack ? '<button type="button" class="btn btn-link w-100 mt-1" id="au-back"><i class="bi bi-arrow-left me-1"></i>Choose another user</button>' : ''}`;
}

/**
 * Two steps inside `$box`: pick a tile, then type the password. `onDone(sessionUser)` runs after a correct password.
 * `currentId`: the signed-in user (shown, not pickable) when switching.
 */
function mountPicker($box, { users, currentId = null, submitText, onDone }) {
  const pickable = users.filter((u) => u.id !== currentId);

  const showTiles = () => {
    $box.html(`<p class="text-muted text-center mb-3">${currentId ? 'Switch to which user?' : 'Who is signing in?'}</p>
      ${tilesHtml(users, currentId)}`);
    $box.find('.user-tile:not([disabled])').first().trigger('focus');
  };

  const showPassword = (u) => {
    // A <div>, not a <form>: in the Switch dialog this sits inside the modal's own form.
    $box.html(`<div>${passwordHtml(u, { canGoBack: pickable.length > 1 || currentId, submitText })}</div>`);
    const $pw = $box.find('#au-pw').trigger('focus');
    $box.find('#au-eye').on('click', function () {
      const show = $pw.attr('type') === 'password';
      $pw.attr('type', show ? 'text' : 'password').trigger('focus');
      $(this).find('i').attr('class', `bi bi-eye${show ? '-slash' : ''}`);
    });
    $pw.on('keydown keyup', (e) => $box.find('#au-caps').toggleClass('d-none', !e.originalEvent.getModifierState?.('CapsLock')));
    $box.find('#au-back').on('click', showTiles);
    const submit = async () => {
      const password = $pw.val();
      if (!password) { $pw.trigger('focus'); return; }
      const $go = $box.find('#au-go').prop('disabled', true);
      $box.find('#au-error').addClass('d-none');
      try {
        await onDone(await api('login', { id: u.id, password }));
      } catch (err) {
        $box.find('#au-error').text(err.message).removeClass('d-none');
        $pw.val('').trigger('focus');
        $go.prop('disabled', false);
      }
    };
    $box.find('#au-go').on('click', submit);
    $pw.on('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  };

  $box.on('click', '.user-tile:not([disabled])', function () {
    showPassword(users.find((u) => u.id === Number(this.dataset.id)));
  });
  // Only one user who can sign in: skip the tiles.
  if (!currentId && pickable.length === 1) showPassword(pickable[0]);
  else showTiles();
}

/** Fill the login screen. `onSignedIn` runs once the password is right (state.user is set). */
export async function mountLogin(onSignedIn) {
  const users = await api('loginUsers');
  const $box = $('#login-body').off();
  mountPicker($box, {
    users, submitText: 'Sign in',
    onDone: async (user) => { state.user = user; await onSignedIn(); }
  });
}

/** Any signed-in user can change their own password (Lab Settings may be closed to their role). */
export function changeMyPassword() {
  openModal({
    title: `<i class="bi bi-key me-2 text-primary"></i>Change password · ${esc(state.user?.username)}`, size: 'modal-sm',
    submitText: 'Update password',
    body: `<div class="mb-2"><input class="form-control" type="password" name="current" placeholder="Current password" required autocomplete="current-password"></div>
      <input class="form-control" type="password" name="next" placeholder="New password (min 6)" required autocomplete="new-password">`,
    onSubmit: async ($m) => {
      await api('changePassword', { current: $m.find('[name=current]').val(), next: $m.find('[name=next]').val() });
      toast('Password updated');
    }
  });
}

/** "Switch user": sign another user in without logging out first. A wrong password keeps the current user. */
export async function openSwitchUser(onSwitched) {
  const users = await api('loginUsers');
  const { $m, close } = openModal({
    title: '<i class="bi bi-people-fill me-2 text-primary"></i>Switch user', footer: false,
    body: `<div id="sw-body"></div>
      <div class="border-top mt-3 pt-2 text-center">
        <button type="button" class="btn btn-link btn-sm" id="sw-pw"><i class="bi bi-key me-1"></i>Change my password
          (${esc(state.user ? displayName(state.user) : '')})</button></div>`
  });
  $m.find('#sw-pw').on('click', () => { close(); changeMyPassword(); });
  mountPicker($m.find('#sw-body'), {
    users, currentId: state.user?.id, submitText: 'Switch',
    onDone: async (user) => {
      state.user = user;
      close();
      toast(`Signed in as ${displayName(user)}`);
      await onSwitched();
    }
  });
  if (users.length < 2) $m.find('#sw-body').html('<p class="text-muted mb-0">No other active users. Add users in <b>Staff & Users</b>.</p>');
}
