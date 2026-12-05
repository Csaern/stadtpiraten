// Verwaltung → Personen und Teams.
import { S, api, reload, attempt, h, fill, toast, byId, can, AREA_LABELS, openDialog, field } from '../core.js';
import { openAssign } from './entnommen.js';
import { rowTool } from './shared.js';

const namesOf = (list, ids) => ids.map((id) => byId(list, id)?.name).filter(Boolean).join(', ');

// Liste von Häkchen, z. B. Teams eines Nutzers oder Räume eines Teams
function checkList(options, selected) {
  const boxes = options.map((option) => ({ id: option.id, input: h('input', { type: 'checkbox', checked: selected.includes(option.id) }), label: option.label }));
  const element = h('div', { class: 'check-grid' }, boxes.map(({ input, label }) => h('label', { class: 'check-line' }, input, h('span', {}, label))));
  element.get = () => boxes.filter(({ input }) => input.checked).map(({ id }) => id);
  element.disable = (state) => boxes.forEach(({ input }) => { input.disabled = state; });
  return element;
}

export function tabNutzer(body) {
  const users = h('tbody', {});
  const teams = h('tbody', {});
  const draw = () => {
    fill(users, S.users.map((user) => {
      const held = S.holdings.filter((entry) => entry.user_id === user.id).reduce((sum, entry) => sum + entry.quantity, 0);
      return h('tr', {},
        h('td', { class: 'tools' }, rowTool('edit', `${user.name} bearbeiten`, () => openUserForm(user, draw)),
          can('entnommen') ? rowTool('assign', `${user.name} einen Artikel zuweisen`, () => openAssign({ after: draw, userId: user.id })) : null),
        h('td', {}, h('strong', {}, user.name), h('span', { class: 'sub' }, user.username)),
        h('td', {}, namesOf(S.teams, user.team_ids) || h('span', { class: 'alert' }, 'Kein Team')),
        h('td', { class: 'num' }, held ? h('a', { href: '#verwaltung/entnommen' }, String(held)) : '–'));
    }));
    fill(teams, S.teams.length ? S.teams.map((team) => h('tr', {},
      h('td', { class: 'tools' }, rowTool('edit', `Team ${team.name} bearbeiten`, () => openTeamForm(team, draw))),
      h('td', {}, h('strong', {}, team.name)),
      h('td', {}, team.areas.length ? Object.keys(AREA_LABELS).filter((area) => team.areas.includes(area)).map((area) => AREA_LABELS[area]).join(', ') : '–'),
      h('td', {}, team.all_rooms ? 'Alle' : namesOf(S.rooms, team.room_ids) || h('span', { class: 'alert' }, 'Keine')),
      h('td', {}, team.all_categories ? 'Alle' : namesOf(S.categories, team.category_ids) || 'Nur ohne Kategorie'),
      h('td', { class: 'num' }, String(team.member_ids.length))))
      : h('tr', {}, h('td', { colSpan: 6, class: 'muted' }, 'Noch keine Teams angelegt.')));
  };
  body.append(
    h('div', { class: 'bar' }, h('h2', { class: 'grow' }, 'Personen'), h('button', { class: 'btn compact', type: 'button', onclick: () => openUserForm(null, draw) }, 'Person anlegen')),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Name'), h('th', {}, 'Teams'), h('th', { class: 'num' }, 'Entnommen'))),
      users)),
    h('div', { class: 'bar', style: 'margin-top:2.5rem' }, h('h2', { class: 'grow' }, 'Teams'), h('button', { class: 'btn compact', type: 'button', onclick: () => openTeamForm(null, draw) }, 'Team anlegen')),
    h('p', { class: 'muted small' }, 'Wer in mehreren Teams ist, bekommt alle Rechte zusammen. Ohne Team sieht eine Person keinen Bestand und keine Verwaltung.'),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Team'), h('th', {}, 'Verwaltung'), h('th', {}, 'Räume'), h('th', {}, 'Kategorien'), h('th', { class: 'num' }, 'Mitglieder'))),
      teams)));
  draw();
}

function openUserForm(user, after) {
  const name = h('input', { type: 'text', value: user?.name ?? '', maxLength: 80 });
  const username = h('input', { type: 'text', value: user?.username ?? '', maxLength: 40, autocapitalize: 'none', autocomplete: 'off' });
  const password = h('input', { type: 'password', autocomplete: 'new-password' });
  const teams = checkList(S.teams.map((team) => ({ id: team.id, label: team.name })), user?.team_ids ?? []);
  const save = async () => {
    const payload = { name: name.value, username: username.value, password: password.value, team_ids: teams.get() };
    if (!(await attempt(() => api(user ? `/api/users/${user.id}` : '/api/users', { method: user ? 'PUT' : 'POST', body: payload })))) return;
    dialog.close();
    toast(user ? 'Person gespeichert' : 'Person angelegt');
    await reload();
    after();
  };
  const remove = async () => {
    if (!confirm(`${user.name} löschen?`)) return;
    if (!(await attempt(() => api(`/api/users/${user.id}`, { method: 'DELETE' })))) return;
    dialog.close();
    toast('Person gelöscht');
    await reload();
    after();
  };
  const dialog = openDialog({
    title: user ? 'Person bearbeiten' : 'Person anlegen',
    body: [field('Name', name), field('Benutzername', username),
      field(user ? 'Neues Passwort (leer lassen, um es zu behalten)' : 'Passwort (mindestens 4 Zeichen)', password),
      h('p', { class: 'field-label' }, 'Teams'),
      S.teams.length ? teams : h('p', { class: 'muted' }, 'Es gibt noch keine Teams.')],
    actions: [
      user && user.id !== S.me.id ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, 'Löschen') : null,
      h('button', { class: 'btn', type: 'button', onclick: save }, 'Speichern'),
    ],
  });
}

// Team: Verwaltungsbereiche, Räume, Kategorien und Mitglieder
function openTeamForm(team, after) {
  const name = h('input', { type: 'text', value: team?.name ?? '', maxLength: 60 });
  const areas = checkList(Object.entries(AREA_LABELS).map(([id, label]) => ({ id, label })), team?.areas ?? []);
  const allRooms = h('input', { type: 'checkbox', checked: Boolean(team?.all_rooms ?? true) });
  const rooms = checkList(S.rooms.map((room) => ({ id: room.id, label: room.name })), team?.room_ids ?? []);
  const allCategories = h('input', { type: 'checkbox', checked: Boolean(team?.all_categories ?? true) });
  const categories = checkList(S.categories.map((category) => ({ id: category.id, label: category.name })), team?.category_ids ?? []);
  const members = checkList(S.users.map((user) => ({ id: user.id, label: user.name })), team?.member_ids ?? []);
  const sync = () => { rooms.disable(allRooms.checked); categories.disable(allCategories.checked); };
  allRooms.onchange = sync;
  allCategories.onchange = sync;
  sync();

  const save = async () => {
    if (!name.value.trim()) return toast('Das Team braucht einen Namen.', true);
    const payload = { name: name.value, areas: areas.get(), all_rooms: allRooms.checked, room_ids: rooms.get(),
      all_categories: allCategories.checked, category_ids: categories.get(), member_ids: members.get() };
    if (!(await attempt(() => api(team ? `/api/teams/${team.id}` : '/api/teams', { method: team ? 'PUT' : 'POST', body: payload })))) return;
    dialog.close();
    toast(team ? 'Team gespeichert' : 'Team angelegt');
    await reload();
    after();
  };
  const remove = async () => {
    if (!confirm(`Team „${team.name}“ löschen? Die Mitglieder verlieren die Rechte dieses Teams.`)) return;
    if (!(await attempt(() => api(`/api/teams/${team.id}`, { method: 'DELETE' })))) return;
    dialog.close();
    toast('Team gelöscht');
    await reload();
    after();
  };
  const section = (title, ...content) => h('fieldset', { class: 'group' }, h('legend', {}, title), content);
  const dialog = openDialog({
    title: team ? 'Team bearbeiten' : 'Team anlegen',
    wide: true,
    body: [
      field('Name', name),
      section('Verwaltung', h('p', { class: 'muted small' }, 'Welche Reiter der Verwaltung das Team öffnen und bearbeiten darf.'), areas),
      section('Räume', h('p', { class: 'muted small' }, 'Aus welchen Räumen das Team Artikel sieht und ausleihen darf.'),
        h('label', { class: 'check-line' }, allRooms, h('span', {}, h('strong', {}, 'Alle Räume'), ' (auch neu angelegte)')), rooms),
      section('Kategorien', h('p', { class: 'muted small' }, 'Welche Kategorien das Team ausleihen darf. Artikel ohne Kategorie sind für alle mit Raumzugriff sichtbar.'),
        h('label', { class: 'check-line' }, allCategories, h('span', {}, h('strong', {}, 'Alle Kategorien'), ' (auch neu angelegte)')), categories),
      section('Mitglieder', members),
    ],
    actions: [
      team ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, 'Löschen') : null,
      h('button', { class: 'btn', type: 'button', onclick: save }, 'Speichern'),
    ],
  });
}
