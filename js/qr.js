// QR codes for the ticket, generated in the page with no network.
//
// The encoder is vendored (vendor/qrcode.js, qrcode-generator 1.4.4, MIT) so a
// boat with no signal still produces a scannable ticket. The payload is plain
// text: the ticket serial on the first line, then the ticket id, so a manager
// who scans it later can find the booking by serial or by id.

import qrcode from '../vendor/qrcode.js';

// The switch for the guest link. Off until he says go: with it off every ticket
// keeps the two-line text QR it has always had, so nothing changes in his hand.
// A ticket is scanned at the gangway, on a boat with no signal. A link is
// useless there: the guest's phone shows a dead page and the guide learns
// nothing. The QR carries the serial and the id as plain text, so any scanner,
// online or not, answers with the ticket it is. The guest page keeps its own
// link on the ticket's line, printed in full.
export const QR_LINKS = false;

// A random per-ticket key: 32 bytes, base64url, not the serial and not the id.
// The serial counts up and the id is a uuid the app also knows, so neither can
// be the key to somebody else's ticket.
export function newQrToken() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function ticketLink(token) {
  const t = String(token || '');
  return /^[A-Za-z0-9_-]{20,64}$/.test(t) ? `https://tickets.octode.net/t/${t}` : '';
}

export function ticketPayload(b) {
  const serial = (b && b.serial) || '';
  const id = (b && b.id) || '';
  const link = QR_LINKS ? ticketLink(b && b.qrToken) : '';
  if (link) return link;
  return id ? `${serial}\n${id}` : serial;
}

// Row strings of '1'/'0' for the given text, sized automatically.
export function qrMatrix(text, ecLevel = 'M') {
  const q = qrcode(0, ecLevel);
  q.addData(String(text == null ? '' : text));
  q.make();
  const n = q.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) {
    let line = '';
    for (let c = 0; c < n; c++) line += q.isDark(r, c) ? '1' : '0';
    rows.push(line);
  }
  return rows;
}

// Inline SVG: one path of unit squares, crisp at any size.
export function qrSvg(text, { size = 96, margin = 2, dark = '#06182c', light = '#ffffff' } = {}) {
  const rows = qrMatrix(text);
  const n = rows.length;
  const total = n + margin * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (rows[r][c] === '1') d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" aria-label="QR"><rect width="${total}" height="${total}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

// Draw the same code onto a 2D canvas (the ticket image that goes to the guest).
export function drawQr(ctx, text, { x = 0, y = 0, size = 200, margin = 2, dark = '#06182c', light = '#ffffff' } = {}) {
  const rows = qrMatrix(text);
  const n = rows.length;
  const total = n + margin * 2;
  const cell = size / total;
  ctx.fillStyle = light;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = dark;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (rows[r][c] === '1') {
        // Snap to whole pixels so the modules stay sharp when printed.
        const px = Math.round(x + (c + margin) * cell);
        const py = Math.round(y + (r + margin) * cell);
        const pw = Math.round(x + (c + margin + 1) * cell) - px;
        const ph = Math.round(y + (r + margin + 1) * cell) - py;
        ctx.fillRect(px, py, pw, ph);
      }
    }
  }
}
