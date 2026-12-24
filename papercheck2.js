export async function receptionFused() {
  const p = await import('/js/print.js?v=' + Date.now());
  const centre = { name: 'Red Sea Divers', phone: '+20 12 3456 7890' };
  const row = {
    serial: 'HRG-L01', firstName: 'Long', lastName: 'Boat', room: '311', hotel: 'Labranda',
    price: 50, amountPaid: 10, currency: 'EGP', notes: '', tripDate: '2026-12-24',
    boatName: 'MakadiExplorerRoyalMarineDivingCenterBoat', tripName: 'Long Reef',
    guests: [], infantGuests: [],
  };
  const groups = [{ boatName: 'MakadiExplorerRoyalMarineDivingCenterBoat', tripName: 'Long Reef', rows: [row] }];
  window.__keepPrint = true;
  window.__lastPrint = null;
  window.print = function () {
    const a = document.querySelector('#print-area');
    window.__lastPrint = a ? a.outerHTML : 'EMPTY';
  };
  p.printReceptionSheet({ centre, date: '2026-12-24', groups, currency: 'EGP' });
  await new Promise((r) => setTimeout(r, 2200));
  const d = document.createElement('div');
  d.innerHTML = window.__lastPrint || '';
  const head = d.querySelector('.rs-head');
  const sheet = d.querySelector('.ds-page') || d.querySelector('.rs-sheet');
  return {
    headText: head ? head.textContent.replace(/\s+/g, ' ').trim() : 'none',
    headFits: head && sheet ? head.getBoundingClientRect().width <= sheet.getBoundingClientRect().width + 1 : null,
    printed: (window.__lastPrint || '').length,
  };
}
