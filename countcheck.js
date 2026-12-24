export async function countsEn() {
  const p = await import('/js/print.js?v=' + Date.now());
  const out = {};
  const mk = (n) => Array.from({ length: n }, (_, i) => ({
    serial: 'HRG-' + (i + 1), guest: 'Guest ' + (i + 1), trip: 'Morning Reef', boat: 'Sea Star',
    place: '204 / Sunrise', pax: 1, total: 45, paid: 45, due: 0, cur: 'EGP', method: 'cash',
  }));
  window.__keepPrint = true;
  for (const n of [1, 2, 5]) {
    window.__lastPrint = null;
    window.print = function () {
      const a = document.querySelector('#print-area');
      window.__lastPrint = a ? a.outerHTML : 'EMPTY';
    };
    p.printDayClose({
      centre: { name: 'Red Sea Divers' }, dateLabel: '24/12/2026', sellerName: 'Youssef', printTime: '16:30',
      live: mk(n), cancelled: [], refunds: [],
      sums: { total: [{ total: 45 * n, cur: 'EGP' }], paid: [{ total: 45 * n, cur: 'EGP' }], due: [], refunded: [] },
      cash: [], currency: 'EGP',
    });
    await new Promise((r) => setTimeout(r, 1200));
    const d = document.createElement('div');
    d.innerHTML = window.__lastPrint || '';
    const foot = d.querySelector('.dc-table tfoot td');
    out['paper_' + n] = foot ? foot.textContent.trim() : 'none';
  }
  return out;
}
