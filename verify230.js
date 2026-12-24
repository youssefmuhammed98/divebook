// Verification harness for v230. Loaded by the CDP driver, never shipped:
// the release uploads only the app's own files.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function hook() {
  window.__keepPrint = true;
  window.__lastPrint = null;
  window.print = function () {
    const a = document.querySelector('#print-area');
    window.__lastPrint = a ? a.outerHTML : 'EMPTY';
  };
}

export async function seed() {
  const db = await import('/js/db.js');
  const day = new Date().toISOString().slice(0, 10);
  const put = async (rec, id) => {
    await db.store.put(Object.assign({ id, tripDate: day, currency: 'EGP', pax: 1, infants: 0, createdAt: new Date().toISOString() }, rec), id);
  };
  for (let t = 0; t < 8; t++) {
    try {
      await put({ serial: 'HRG-N01', tripName: 'Morning Reef', boatName: 'Sea Star', firstName: 'Tom \u{1F42C}', lastName: 'M\u00fcller', price: 45, amountPaid: 20, notes: '\u0645\u0634 \u0645\u0639\u0627\u0647 \u0628\u0627\u0633\u0628\u0648\u0631', kit: ['bcd', 'reg'] }, 'note-1');
      await put({ serial: 'HRG-N02', tripName: 'Morning Reef', boatName: 'Sea Star', firstName: 'Omar', lastName: 'Hassan', price: 45, amountPaid: 45, kit: [] }, 'note-2');
      await put({ serial: 'HRG-N03', tripName: 'Morning Reef', boatName: 'Sea Star', snorkelOnly: true, firstName: 'Nina', lastName: 'Petrova', price: 25, amountPaid: 25 }, 'note-3');
      await put({ serial: 'HRG-L01', tripName: 'Long Reef', boatName: 'Makadi Explorer II Royal Marine Diving', firstName: 'Long', lastName: 'Boat', price: 50, amountPaid: 10 }, 'long-1');
      return 'seeded';
    } catch (e) {
      await wait(1200);
    }
  }
  return 'seed failed';
}

export async function reception() {
  const b = document.querySelector('#p-rs');
  if (!b) return 'no reception button';
  if (b.disabled) return 'reception button disabled (no bookings loaded)';
  hook();
  b.click();
  await wait(3000);
  const h = window.__lastPrint || '';
  const d = document.createElement('div');
  d.innerHTML = h;
  return {
    heads: [...d.querySelectorAll('.rs-head')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
    names: [...d.querySelectorAll('td')].map((c) => c.textContent.trim()).filter((t) => /ller|Hassan|Petrova/.test(t)),
    kit: [...d.querySelectorAll('td.eq')].map((c) => c.textContent.trim()),
    emojiLeft: /\u{1F42C}/u.test(h),
  };
}

export async function daySheet() {
  const b = document.querySelector('#p-ds');
  if (!b) return 'no day sheet button';
  if (b.disabled) return 'day sheet disabled (no bookings loaded)';
  hook();
  b.click();
  await wait(3000);
  const h = window.__lastPrint || '';
  const d = document.createElement('div');
  d.innerHTML = h;
  return {
    notes: [...d.querySelectorAll('td.ds-note')].map((c) => c.textContent.trim()).filter(Boolean),
    names: [...d.querySelectorAll('td')].map((c) => c.textContent.trim()).filter((t) => /ller/.test(t)),
    totals: [...d.querySelectorAll('.ds-money-total')].map((t) => t.textContent.replace(/\s+/g, ' ').trim()),
    heads: [...d.querySelectorAll('.ds-boat-head')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
    headHeights: [...d.querySelectorAll('.ds-boat-head')].map((x) => Math.round(x.getBoundingClientRect().height)),
  };
}

export async function cdws() {
  const p = await import('/js/print.js?v=' + Date.now());
  const rows = [];
  for (let i = 1; i <= 21; i++) {
    rows.push({ serial: 'HRG-C' + String(i).padStart(2, '0'), firstName: 'Guest' + i, lastName: 'Notice', nationality: 'DEU', hotel: 'Sunrise Arabian Beach Resort', room: '2' + i, certLevel: 'Open Water', certOrg: 'PADI', loggedDives: 12, price: 40, amountPaid: 40, pax: 1 });
  }
  for (let i = 1; i <= 3; i++) {
    rows.push({ serial: 'HRG-S' + i, snorkelOnly: true, firstName: 'Snork' + i, lastName: 'Notice', nationality: 'GBR', hotel: 'Sunrise', room: '30' + i, price: 25, amountPaid: 25, pax: 1 });
  }
  hook();
  p.printCdwsNotice({ centre: { name: 'Red Sea Divers' }, date: new Date().toISOString().slice(0, 10), boatName: 'Big Boat', tripName: 'Long Reef', setup: { site1: 'Ras Mohammed' }, rows });
  await wait(2500);
  const d = document.createElement('div');
  d.innerHTML = window.__lastPrint || '';
  return [...d.querySelectorAll('.cdws-sheet')].map((s, i) => ({
    page: i + 1,
    rows: s.querySelectorAll('.cdws-table tbody tr').length,
    foot: s.querySelector('.sf-foot') ? s.querySelector('.sf-foot').textContent.replace(/\s+/g, ' ').trim() : '',
    boat: s.querySelector('.sf-info') ? s.querySelector('.sf-info').textContent.replace(/\s+/g, ' ').trim().slice(0, 46) : '',
  }));
}

export async function dayClose() {
  const p = await import('/js/print.js?v=' + Date.now());
  const live = [
    { serial: 'HRG-L01', guest: 'Long Boat', trip: 'Long Reef', boat: 'Makadi Explorer II Royal Marine Diving', place: 'Ras Mohammed', pax: 1, total: 50, paid: 10, due: 40, cur: 'EGP', method: 'cash' },
    { serial: 'HRG-N01', guest: 'Tom Muller', trip: 'Morning Reef', boat: 'Sea Star', place: 'Ras Mohammed', pax: 1, total: 45, paid: 20, due: 25, cur: 'EGP', method: '' },
  ];
  hook();
  p.printDayClose({ centre: { name: 'Red Sea Divers', phone: '+20 12 3456 7890' }, dateLabel: '24/12/2026', sellerName: 'Youssef', printTime: '16:30', live, cancelled: [], refunds: [], sums: { total: [{ total: 95, cur: 'EGP' }], paid: [{ total: 30, cur: 'EGP' }], due: [{ total: 65, cur: 'EGP' }], refunded: [] }, cash: [], currency: 'EGP' });
  await wait(2500);
  const d = document.createElement('div');
  d.innerHTML = window.__lastPrint || '';
  const boat = d.querySelector('.dc-table td.dc-boat');
  const method = d.querySelector('.dc-table td.dc-method');
  const logo = d.querySelector('.dc-head .doc-logo, .dc-head img, .dc-head .doc-logo-empty');
  return {
    boat: boat ? boat.textContent.trim() : 'none',
    method: method ? method.textContent.trim() + ' | whiteSpace=' + getComputedStyle(method).whiteSpace : 'none',
    logo: logo ? logo.className + ' h=' + getComputedStyle(logo).height : 'none',
  };
}

export async function papers() {
  const p = await import('/js/print.js?v=' + Date.now());
  const centre = { name: 'Red Sea Divers', phone: '+20 12 3456 7890' };
  const out = {};
  hook();
  for (const code of ['SW-RL-01', 'SW-DR-01']) {
    window.__lastPrint = null;
    p.printBlankPaper(code, { centre, copies: 1, lang: 'en' });
    await wait(1800);
    const d = document.createElement('div');
    d.innerHTML = window.__lastPrint || '';
    const wrap = d.querySelector('.rl-sheet, .dr-sheet');
    out[code] = wrap ? 'dir=' + (wrap.getAttribute('dir') || 'none') + ' computed=' + getComputedStyle(wrap).direction : 'no wrapper';
  }
  return out;
}
