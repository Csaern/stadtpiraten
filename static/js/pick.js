// "Gegenstände raussuchen": Raumansicht mit grün markierten Kisten, Abhaken pro Kiste,
// zum Schluss eine korrigierbare Liste, die die Entnahme bucht.
import { S, api, reload, attempt, h, fill, toast, byId, boxTitle, canBorrow, availableOf, wishOf, statusText, locTag, stepper, openDialog } from './core.js';
import { roomStage } from './stage.js';

export function viewPick(main) {
  const view = roomStage({ onBoxClick: openBox });
  const progress = h('p', { class: 'muted' });
  const lists = h('div', {});

  const entries = () => S.wishlist.map((wish) => ({ wish, item: byId(S.items, wish.item_id) })).filter((entry) => entry.item);
  const marks = () => new Set(entries().filter(({ wish, item }) => wish.picked == null && item.box_id).map(({ item }) => item.box_id));

  function update() {
    const all = entries();
    const open = all.filter(({ wish }) => wish.picked == null);
    const picked = all.filter(({ wish }) => wish.picked != null);
    view.setMarks(marks());
    progress.textContent = all.length
      ? `${picked.length} von ${all.length} eingesammelt. Tippe auf eine grüne Kiste.`
      : 'Deine Merkliste ist leer. Du kannst trotzdem jede Kiste antippen und etwas entnehmen.';
    fill(lists,
      open.length ? [h('h3', {}, 'Noch offen'), h('div', { class: 'list' }, open.map(({ wish, item }) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('button', { class: 'title', type: 'button', onclick: () => (item.box_id ? openBox(item.box_id) : openPick('Ohne Kiste', [item])) }, item.name),
          h('div', { class: 'row-meta' }, locTag(item), h('span', {}, `${wish.quantity} ${item.unit} gewünscht`))))))] : null,
      picked.length ? [h('h3', {}, 'Eingesammelt'), h('div', { class: 'list' }, picked.map(({ wish, item }) => h('div', { class: 'row' },
        h('div', { class: 'row-main' }, h('div', { class: 'title' }, item.name), h('div', { class: 'row-meta' }, locTag(item))),
        h('div', { class: 'row-side' }, h('strong', {}, `${wish.picked} ${item.unit}`)))))] : null,
      picked.length ? h('div', { class: 'sticky-action' }, h('button', { class: 'btn block', type: 'button', onclick: () => openSummary(picked) }, `Entnahme abschließen (${picked.length})`)) : null);
  }

  function openBox(boxId) {
    const items = S.items.filter((item) => item.box_id === boxId && canBorrow(item))
      .sort((a, b) => Boolean(wishOf(b)) - Boolean(wishOf(a)));
    openPick(boxTitle(boxId), items);
  }

  // Inhalt einer Kiste: Menge mit + und − anpassen, mit dem Haken als eingesammelt bestätigen
  function openPick(title, items) {
    const row = (item) => {
      const wish = wishOf(item);
      const available = availableOf(item);
      const isPicked = () => wishOf(item)?.picked != null;
      const amount = stepper({ value: wish?.picked ?? Math.min(wish?.quantity ?? 0, available), min: 0, max: available, label: `Menge ${item.name}` });
      const check = h('button', { class: 'check', type: 'button', disabled: available < 1 && !isPicked(), 'aria-label': `${item.name} eingesammelt` }, '✓');
      const sync = () => { check.setAttribute('aria-pressed', String(isPicked())); amount.lock(isPicked()); };
      check.onclick = async () => {
        if (!isPicked() && amount.get() < 1) return toast('Wähle mit + eine Menge.');
        const quantity = isPicked() ? null : amount.get();
        if (!(await attempt(() => api(`/api/wishlist/${item.id}/pick`, { method: 'POST', body: { quantity } })))) return;
        await reload();
        sync();
        update();
      };
      sync();
      return h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'title' }, item.name),
          h('div', { class: 'row-meta' },
            wish ? h('span', {}, `${wish.quantity} gewünscht`) : null,
            wish && wish.quantity > available ? h('span', { class: 'alert' }, available ? `nur noch ${available} verfügbar` : 'nicht verfügbar') : h('span', {}, statusText(item)))),
        h('div', { class: 'row-side' }, amount, check));
    };
    const dialog = openDialog({
      title,
      body: items.length ? h('div', { class: 'list' }, items.map(row)) : h('p', { class: 'muted' }, 'Diese Kiste ist leer.'),
      actions: [h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Fertig')],
    });
  }

  // Abschluss: alle eingesammelten Gegenstände, Mengen noch korrigierbar
  function openSummary(picked) {
    const lines = picked.map(({ wish, item }) => ({ item, control: stepper({ value: wish.picked, min: 0, max: availableOf(item), label: `Menge ${item.name}` }) }));
    const dialog = openDialog({
      title: 'Entnahme bestätigen',
      body: [
        h('p', { class: 'muted' }, 'Stimmen die Mengen? Nach dem Bestätigen sind die Gegenstände auf dich gebucht, Verbrauchsmaterial wird abgezogen.'),
        h('div', { class: 'list' }, lines.map(({ item, control }) => h('div', { class: 'row' },
          h('div', { class: 'row-main' }, h('div', { class: 'title' }, item.name, item.kind === 'consumable' ? h('span', { class: 'tag' }, 'Verbrauch') : null), h('div', { class: 'row-meta' }, locTag(item))),
          h('div', { class: 'row-side' }, control)))),
      ],
      actions: [h('button', { class: 'btn', type: 'button', onclick: async () => {
        const items = lines.map(({ item, control }) => ({ item_id: item.id, quantity: control.get() }));
        let result = null;
        if (!(await attempt(async () => { result = await api('/api/checkout', { method: 'POST', body: { items } }); }))) return;
        dialog.close();
        await reload();
        update();
        result.notes.length ? toast(result.notes.join(' / '), true) : toast('Entnahme gebucht');
      } }, 'Entnahme bestätigen')],
    });
  }

  main.append(h('h1', {}, 'Gegenstände raussuchen'), h('div', { class: 'bar' }, h('div', { class: 'grow' }, progress), view.switcher), view.stage, lists);
  progress.style.margin = '0';
  update();
  return () => view.dispose();
}
