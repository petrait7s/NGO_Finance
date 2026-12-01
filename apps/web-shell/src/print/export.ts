import { deliverFile } from '../platform/native';
import { notify } from '../components/feedback';
import { outputDocument, wrap, esc, type Letterhead } from './print';

export interface ExportCol { key: string; label: string; type?: string; total?: boolean }
type R = Record<string, unknown>;

const plain = (c: ExportCol, v: unknown, fmt: (c: ExportCol, v: unknown) => string) => (v === null || v === undefined ? '' : fmt(c, v));

export async function exportTable(kind: 'xlsx' | 'pdf' | 'csv', title: string, rows: R[], cols: ExportCol[], fmt: (c: ExportCol, v: unknown) => string, lh: Letterhead, subtitle?: string) {
  const safe = title.replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase();
  if (kind === 'csv') {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [cols.map((c) => q(c.label)).join(','), ...rows.map((r) => cols.map((c) => q(c.type === 'money' ? String(Number(r[c.key] ?? 0) / 100) : String(r[c.key] ?? ''))).join(','))];
    const where = await deliverFile(`${safe}.csv`, new TextEncoder().encode('\ufeff' + lines.join('\r\n')), 'text/csv');
    notify('CSV exported', 'success', where);
    return;
  }
  if (kind === 'xlsx') {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'MicroFlow';
    const ws = wb.addWorksheet(title.slice(0, 30));
    ws.addRow([lh.name]).font = { bold: true, size: 14 };
    ws.addRow([title]).font = { bold: true, size: 12 };
    if (subtitle) ws.addRow([subtitle]);
    ws.addRow([]);
    const head = ws.addRow(cols.map((c) => c.label));
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.eachCell((cell) => (cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF075B62' } }));
    const first = ws.rowCount + 1;
    for (const r of rows) ws.addRow(cols.map((c) => (c.type === 'money' ? Number(r[c.key] ?? 0) / 100 : c.type === 'number' || c.type === 'percent' ? Number(r[c.key] ?? 0) : String(r[c.key] ?? ''))));
    const last = ws.rowCount;
    if (cols.some((c) => c.total) && rows.length) {
      const tr = ws.addRow(cols.map((c, i) => (i === 0 ? 'Total' : c.total ? { formula: `SUM(${ws.getColumn(i + 1).letter}${first}:${ws.getColumn(i + 1).letter}${last})` } : '')));
      tr.font = { bold: true };
    }
    cols.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = Math.min(40, Math.max(12, c.label.length + 4));
      if (c.type === 'money') col.numFmt = '#,##,##0.00';
      if (c.type === 'percent') col.numFmt = '0.00%';
    });
    ws.views = [{ state: 'frozen', ySplit: first - 1 }];
    const buf = await wb.xlsx.writeBuffer();
    const where = await deliverFile(`${safe}.xlsx`, new Uint8Array(buf as ArrayBuffer), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    notify('Excel exported', 'success', where);
    return;
  }
  const isNum = (c: ExportCol) => c.type === 'money' || c.type === 'number' || c.type === 'percent';
  const totals = cols.some((c) => c.total) ? `<tfoot><tr>${cols.map((c, i) => `<td class="${isNum(c) ? 'n' : ''}">${i === 0 ? 'Total' : c.total ? esc(fmt(c, rows.reduce((s, r) => s + Number(r[c.key] ?? 0), 0))) : ''}</td>`).join('')}</tr></tfoot>` : '';
  const body = `<h2>${esc(title)}</h2>${subtitle ? `<div style="color:#666;margin-bottom:8px">${esc(subtitle)}</div>` : ''}<table><thead><tr>${cols.map((c) => `<th class="${isNum(c) ? 'n' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows
    .slice(0, 5000)
    .map((r) => `<tr class="${r._bold ? 'b' : ''}">${cols.map((c) => `<td class="${isNum(c) ? 'n' : ''}">${esc(plain(c, r[c.key], fmt))}</td>`).join('')}</tr>`)
    .join('')}</tbody>${totals}</table>${rows.length > 5000 ? `<p>Showing first 5,000 of ${rows.length} rows – use Excel export for all rows.</p>` : ''}`;
  await outputDocument(wrap(body, lh, { title, paper: cols.length > 7 ? 'A4 landscape' : 'A4' }), { fileName: safe, mode: 'pdf', landscape: cols.length > 7 });
}
