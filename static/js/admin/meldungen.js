// Verwaltung → Meldungen: Schadensmeldungen und unterschrittene Mindestbestände.
import { S, api, reload, attempt, h, fill, toast, byId, lowStock, locTag } from '../core.js';
import { openItemForm } from './artikel.js';

export function tabMeldungen(body) {
  const host = h('div', {});
  const day = (stamp) => new Date(stamp.replace(' ', 'T') + 'Z').toLocaleDateString('de-DE');
  const resolve = async (report, action) => {
    const item = byId(S.items, report.item_id);
    if (action === 'remove' && !confirm(`${report.quantity} × „${item.name}“ endgültig aus dem Bestand entfernen?`)) return;
    if (await attempt(() => api(`/api/reports/${report.id}/resolve`, { method: 'POST', body: { action } }))) toast(action === 'remove' ? 'Aus dem Bestand entfernt' : 'Meldung verworfen');
    await reload();
    draw();
  };
  const draw = () => {
    const low = lowStock();
    fill(host,
      h('h2', { class: 'section' }, 'Schadensmeldungen'),
      S.reports.length ? h('div', { class: 'list' }, S.reports.map((report) => {
        const item = byId(S.items, report.item_id);
        // Liegt der gemeldete Gegenstand noch beim Melder oder schon wieder im Lager?
        const held = S.holdings.find((entry) => entry.item_id === report.item_id && entry.user_id === report.user_id);
        const where = !item ? null : held
          ? h('span', { class: 'alert' }, `Nicht zurückgegeben: ${held.quantity} ${item.unit} noch bei ${report.user_name}`)
          : h('span', {}, 'Liegt im Lager');
        return h('div', { class: 'row', style: 'flex-wrap:wrap' },
          h('div', { class: 'row-main' },
            h('div', { class: 'title' }, `${report.quantity} × ${item?.name ?? 'Gelöschter Artikel'}`),
            h('div', { class: 'row-meta' }, item ? locTag(item) : null, h('span', {}, `gemeldet von ${report.user_name} am ${day(report.created_at)}`)),
            where ? h('div', { class: 'row-meta' }, where) : null,
            report.note ? h('p', { style: 'margin:0.5rem 0 0' }, report.note) : null),
          h('div', { class: 'row-side' },
            h('button', { class: 'btn ghost compact', type: 'button', onclick: () => resolve(report, 'dismiss') }, 'Verwerfen'),
            h('button', { class: 'btn compact', type: 'button', onclick: () => resolve(report, 'remove') }, 'Aus Bestand entfernen')));
      })) : h('p', { class: 'muted' }, 'Keine offenen Schadensmeldungen.'),
      h('h2', { class: 'section' }, 'Mindestbestand unterschritten'),
      low.length ? h('div', { class: 'list' }, low.map((item) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'title' }, item.name),
          h('div', { class: 'row-meta' }, locTag(item), h('span', { class: 'alert' }, `${item.quantity} von mindestens ${item.min_stock} ${item.unit}`))),
        h('div', { class: 'row-side' }, h('button', { class: 'btn ghost compact', type: 'button', onclick: () => openItemForm(item, draw) }, 'Bestand anpassen'))))) : h('p', { class: 'muted' }, 'Der Vorrat an Verbrauchsmaterial reicht überall.'));
  };
  body.append(host);
  draw();
}
