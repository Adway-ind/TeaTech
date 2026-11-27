/** Download rows as a CSV file (opens straight in Excel / Google Sheets). */
export function downloadCsv(filename, header, rows) {
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  // BOM so Excel reads ₹ and other characters correctly
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

/** Several titled tables in one CSV, separated by a blank row (e.g. the whole GST report). */
export function downloadCsvSections(filename, sections) {
  const rows = [];
  for (const [title, header, body] of sections) {
    if (rows.length) rows.push([]);
    rows.push([title], header, ...body);
  }
  downloadCsv(filename, rows[0] || [], rows.slice(1));
}
