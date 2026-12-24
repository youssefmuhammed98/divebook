export async function dayCloseNoMethod() {
  const p = await import('/js/print.js?v=' + Date.now());
  const live = [
    { serial: 'HRG-L01', guest: 'Long Boat', trip: 'Long Reef', boat: 'MakadiExplorerRoyalMarineDivingCenterBoat', place: '311 / Labranda', pax: 1, total: 50, paid: 10, due: 40, cur: 'EGP', method: '' },
    { serial: 'HRG-N01', guest: 'Tom Muller', trip: 'Morning Reef', boat: 'Sea Star', place: '204 / Sunrise', pax: 1, total: 45, paid: 20, due: 25, cur: 'EGP', method: 'cash' },
  ];
  window.__keepPrint = true;
  window.__lastPrint = null;
  window.print = function () {
    const a = document.querySelector('#print-area');
    window.__lastPrint = a ? a.outerHTML : 'EMPTY';
  };
  p.printDayClose({
    centre: { name: 'Red Sea Divers', phone: '+20 12 3456 7890' },
    dateLabel: '24/12/2026', sellerName: 'Youssef', printTime: '16:30',
    live, cancelled: [], refunds: [],
    sums: { total: [{ total: 95, cur: 'EGP' }], paid: [{ total: 30, cur: 'EGP' }], due: [{ total: 65, cur: 'EGP' }], refunded: [] },
    cash: [], currency: 'EGP',
  });
  await new Promise((r) => setTimeout(r, 2200));
  const d = document.createElement('div');
  d.innerHTML = window.__lastPrint || '';
  const boat = d.querySelector('.dc-table td.dc-boat');
  const method = d.querySelector('.dc-table td.dc-method');
  const cs = method ? getComputedStyle(method) : null;
  return {
    boatText: boat ? boat.textContent.trim() : 'none',
    boatFits: boat ? boat.scrollWidth <= boat.clientWidth + 1 : null,
    methodText: method ? method.textContent.trim() : 'none',
    methodWhiteSpace: cs ? cs.whiteSpace : null,
    methodHeight: method ? Math.round(method.getBoundingClientRect().height) : null,
    methodFits: method ? method.scrollWidth <= method.clientWidth + 1 : null,
  };
}
