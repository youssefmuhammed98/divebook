// Small DOM and formatting helpers shared by the screens.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function on(root, ev, sel, fn) {
  root.addEventListener(ev, (e) => {
    const t = e.target.closest(sel);
    if (t && root.contains(t)) fn(e, t);
  });
}

const CURRENCY = { EUR: '€', USD: '$', EGP: 'ج.م', GBP: '£' };

export function money(amount, currency = 'EUR') {
  const n = Number(amount || 0);
  const s = n % 1 === 0 ? String(n) : n.toFixed(2);
  return `${s} ${CURRENCY[currency] || currency}`;
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function monthLabel(ym) {
  const [y, m] = ym.split('-');
  const names = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${names[Number(m) - 1]} ${y}`;
}

export function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function toast(msg, kind = 'ok', ms = 3200) {
  let box = $('#toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    document.body.appendChild(box);
  }
  box.textContent = msg;
  box.className = 'toast show ' + kind;
  clearTimeout(box._t);
  box._t = setTimeout(() => (box.className = 'toast'), ms);
}

export function sheet(html, { onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-back';
  wrap.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => {
    wrap.remove();
    onClose && onClose();
  };
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) close();
  });
  return { el: wrap, close };
}

export function busy(text = 'جارٍ…') {
  let b = $('#busy');
  if (!b) {
    b = document.createElement('div');
    b.id = 'busy';
    document.body.appendChild(b);
  }
  b.innerHTML = `<div class="busy-card"><div class="spinner"></div><div>${esc(text)}</div></div>`;
  b.classList.add('show');
  let closed = false;
  return {
    text: (t) => {
      if (closed) return;
      const n = b.querySelector('div div:last-child');
      if (n) n.textContent = t;
    },
    // Safe to call from several exit paths: only the first call does anything.
    done: () => {
      if (closed) return;
      closed = true;
      b.classList.remove('show');
      b.innerHTML = '';
    },
  };
}

export function sum(list, fn) {
  return list.reduce((a, b) => a + (Number(fn(b)) || 0), 0);
}

export function roomCount(rooms) {
  return String(rooms || '')
    .split(/[,،\s]+/)
    .filter(Boolean).length;
}

export function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now();
}

export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}
