import { festivalReceiptLine } from '../components/Festival.jsx';
import { formatDateTime, formatWeight, unitLabel } from './format.js';
import { COMPOSITION_NOTE, gstSummary, gstTitle, inclusiveNote, itemColumns, rowValue, taxRows } from './tax.js';
import { assetUrl } from '../services/config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Receipt for a thermal bill printer (58 or 80 mm roll). Printed from the
 * browser, so it works with any printer installed in Windows.
 * `qr` (optional) = { qrDataUrl, kind } -> "Scan to pay" block at the bottom.
 */
export function receiptHtml(bill, settings, money, qr) {
  const width = settings.receiptWidth === '58' ? 58 : 80;
  const festivalLine = festivalReceiptLine(settings);
  const paper = width - 6; // printable width in mm
  const multi = bill.orders.length > 1;
  const row = (l, r, cls = '') => `<div class="row ${cls}"><span>${l}</span><span>${r}</span></div>`;
  const title = gstTitle(settings);
  const gst = gstSummary(bill, settings);
  const incl = inclusiveNote(bill, settings, money);

  // Item | Qty | Rate | Amount, like a shop bill (58 mm paper is too narrow for the Rate column)
  const narrow = width === 58;
  const lines = `<table class="items"><thead><tr><th>Item</th><th>Qty</th>${narrow ? '' : '<th>Rate</th>'}<th>Amount</th></tr></thead><tbody>${bill.orders
    .map((o) => {
      const head = multi
        ? `<tr><td colspan="${narrow ? 3 : 4}" class="sub ord">Order ${esc(o.orderNumber)} · ${o.orderType === 'PARCEL' ? 'Parcel' : 'Dine-in'}</td></tr>`
        : '';
      const items = o.items
        .map((it) => {
          const c = itemColumns(it, { formatWeight, unitLabel });
          return `<tr><td>${esc(it.productName)}</td><td>${esc(c.qty)}</td>${narrow ? '' : `<td>${esc(c.rate)}</td>`}<td>${c.amount}</td></tr>`;
        })
        .join('');
      return head + items;
    })
    .join('')}</tbody></table>`;
  const footer = (settings.billFooter || '').trim();

  const unpaid = bill.paymentStatus !== 'PAID';
  const payBlock =
    unpaid && qr?.qrDataUrl
      ? `<div class="hr"></div>
         <div class="center pay">
           <div class="big">Scan to pay ${money(bill.total)}</div>
           <img src="${qr.qrDataUrl}" alt="" />
           <div class="sub">${qr.kind === 'LINK' ? 'Use your phone camera, then pay by GPay / PhonePe / any UPI' : 'GPay / PhonePe / Paytm / any UPI app'}</div>
         </div>`
      : '';

  return `<!doctype html><html><head><meta charset="utf-8" /><title>${esc(bill.billNumber)}</title>
<style>
  @page { size: ${width}mm auto; margin: 3mm; }
  * { box-sizing: border-box; }
  body { width: ${paper}mm; margin: 0 auto; font: ${width === 58 ? 11 : 12}px/1.35 "Segoe UI", Arial, sans-serif; color: #000; }
  .center { text-align: center; }
  h1 { font-size: ${width === 58 ? 15 : 17}px; margin: 0; }
  .sub { font-size: ${width === 58 ? 9.5 : 10.5}px; color: #333; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .row span:last-child { white-space: nowrap; }
  .total { font-size: ${width === 58 ? 14 : 16}px; font-weight: 700; }
  .hr { border-top: 1px dashed #000; margin: 6px 0; }
  .big { font-weight: 700; font-size: ${width === 58 ? 13 : 15}px; }
  .pay img { width: ${width === 58 ? 40 : 52}mm; height: auto; display: block; margin: 4px auto; image-rendering: pixelated; }
  .bold { font-weight: 700; }
  .title { font-weight: 700; letter-spacing: 1px; margin-top: 3px; }
  .right { text-align: right; }
  .gst { width: 100%; border-collapse: collapse; font-size: ${width === 58 ? 9.5 : 10.5}px; }
  .gst th, .gst td { text-align: right; padding: 0 0 1px; }
  .gst th:first-child, .gst td:first-child { text-align: left; }
  .items { width: 100%; border-collapse: collapse; }
  .items th { font-size: ${width === 58 ? 9.5 : 10.5}px; font-weight: 600; color: #333; text-align: right; padding: 0 0 3px 4px; border-bottom: 1px dashed #000; }
  .items td { text-align: right; padding: 2px 0 0 4px; vertical-align: top; white-space: nowrap; }
  .items th:first-child, .items td:first-child { text-align: left; padding-left: 0; white-space: normal; width: 100%; }
  .items .ord { text-align: left; padding-top: 5px; }
  .foot { white-space: pre-line; margin-top: 3px; }
</style></head><body>
  <div class="center">
    ${settings.logo ? `<img src="${esc(assetUrl(settings.logo))}" alt="" style="width:16mm;height:16mm;object-fit:cover;border-radius:3mm" />` : ''}
    <h1>${esc(settings.cafeName)}</h1>
    ${settings.address ? `<div class="sub">${esc(settings.address)}</div>` : ''}
    ${settings.phone ? `<div class="sub">Ph: ${esc(settings.phone)}</div>` : ''}
    ${settings.gstin ? `<div class="bold">GSTIN: ${esc(settings.gstin)}</div>` : ''}
    ${title ? `<div class="title">${title}</div>` : ''}
  </div>
  <div class="hr"></div>
  ${row(`<span class="bold">${bill.table?.tableNumber === 'Counter' ? 'COUNTER' : `TABLE ${esc(bill.table?.tableNumber)}`}</span>`, `Bill ${esc(bill.billNumber)}`)}
  <div class="sub">${formatDateTime(bill.issuedAt)}${!multi && bill.orders[0] ? ` · ${bill.orders[0].orderType === 'PARCEL' ? 'PARCEL' : 'DINE-IN'}` : ''}</div>
  <div class="hr"></div>
  ${lines}
  <div class="hr"></div>
  ${row('Subtotal', money(bill.subtotal))}
  ${bill.discount > 0 ? row('Discount', `- ${money(bill.discount)}`) : ''}
  ${taxRows(bill, settings).map(([l, v]) => row(esc(l), rowValue([l, v], money))).join('')}
  <div class="hr"></div>
  ${row('TOTAL', money(bill.total), 'total')}
  ${incl ? `<div class="sub right">${esc(incl)}</div>` : ''}
  ${row('Payment', unpaid ? 'NOT PAID' : `PAID${bill.paymentMethod ? ` (${bill.paymentMethod})` : ''}`, 'bold')}
  ${gst ? `<div class="hr"></div>
  <table class="gst"><tr><th>Tax %</th><th>Taxable</th><th>CGST</th><th>SGST</th></tr>
  ${gst.map((g) => `<tr class="${g.total ? 'bold' : ''}"><td>${g.rate}</td><td>${g.taxable.toFixed(2)}</td><td>${g.cgst.toFixed(2)}</td><td>${g.sgst.toFixed(2)}</td></tr>`).join('')}</table>` : ''}
  ${settings.gstMode === 'COMPOSITION' ? `<div class="sub center">${COMPOSITION_NOTE}</div>` : ''}
  ${payBlock}
  <div class="hr"></div>
  ${festivalLine ? `<div class="center big">★ ${esc(festivalLine)} ★</div>` : ''}
  <div class="center">Thank you! Visit again</div>
  ${footer ? `<div class="center sub foot">${esc(footer)}</div>` : ''}
</body></html>`;
}

/** Open the receipt in a small window and print it. Returns false if pop-ups are blocked. */
export function printReceipt(html) {
  const w = window.open('', '_blank', 'width=420,height=720');
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  const go = () => {
    w.focus();
    w.print();
    setTimeout(() => w.close(), 500);
  };
  // wait for the QR / logo images before printing
  const imgs = [...w.document.images];
  if (imgs.every((i) => i.complete)) setTimeout(go, 150);
  else Promise.all(imgs.map((i) => (i.complete ? 0 : new Promise((r) => (i.onload = i.onerror = r))))).then(() => setTimeout(go, 150));
  return true;
}
