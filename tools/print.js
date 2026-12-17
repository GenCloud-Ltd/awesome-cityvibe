'use strict';

// Short one-line-per-item output for the tools.

function where(g) {
  if (!g) return 'no geometry';
  const pts = g.type === 'Point' ? [g.coordinates] : g.coordinates;
  const [lng, lat] = pts[0];
  return `${lat.toFixed(4)},${lng.toFixed(4)}${pts.length > 1 ? ` +${pts.length - 1}` : ''}`;
}

function printItems(items, { limit = Infinity } = {}) {
  items.slice(0, limit).forEach((it, i) => {
    const until = it.endAt ? `until ${it.endAt.slice(0, 10)}` : 'open-ended';
    const who = it.authority ? ` · ${it.authority}` : '';
    console.log(`${String(i + 1).padStart(3)}. [${it.category}] ${it.title}`);
    console.log(`     ${where(it.geometry || null)} · ${until}${who} · id ${it.id}`);
  });
  if (items.length > limit) console.log(`     … and ${items.length - limit} more`);
}

module.exports = { printItems };
