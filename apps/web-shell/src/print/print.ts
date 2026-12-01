import { desktop } from '../platform/bridge';
import { deliverFile } from '../platform/native';
import { platformKind } from '../platform/client';
import { notify } from '../components/feedback';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface Letterhead { name: string; nameBn?: string; logo?: string; address?: string; phone?: string; reg?: string; header?: string; accent?: string }

const CSS = (accent: string, paper: string) => `
@page { size: ${paper}; margin: 12mm; }
* { box-sizing: border-box; }
body { font-family: "Montserrat", "Tiro Bangla", "Segoe UI", system-ui, sans-serif; color: #1b1b1b; font-size: 11.5px; margin: 0; }
.doc { padding: 0; }
.lh { display: flex; align-items: center; gap: 14px; border-bottom: 3px solid ${accent}; padding-bottom: 10px; margin-bottom: 14px; }
.lh img { width: 54px; height: 54px; object-fit: contain; }
.lh .logo { width: 54px; height: 54px; border-radius: 12px; background: ${accent}; color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 18px; }
.lh h1 { margin: 0; font-size: 18px; color: ${accent}; }
.lh .sub { color: #555; font-size: 10.5px; }
h2 { font-size: 15px; margin: 0 0 6px; } h3 { font-size: 12.5px; margin: 14px 0 6px; color: ${accent}; }
table { width: 100%; border-collapse: collapse; } th, td { padding: 5px 6px; border-bottom: 1px solid #e3e3e3; text-align: left; vertical-align: top; }
th { background: #f3f4f6; font-weight: 600; font-size: 10.5px; text-transform: uppercase; letter-spacing: .02em; color: #444; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
tr.b td { font-weight: 700; background: #fafafa; } tfoot td { font-weight: 700; border-top: 2px solid #999; }
.meta { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px 18px; margin: 8px 0 12px; } .meta div span { color: #666; }
.tot { font-size: 15px; font-weight: 700; } .words { font-style: italic; color: #333; margin-top: 4px; }
.sig { display: flex; justify-content: space-between; margin-top: 46px; } .sig div { border-top: 1px solid #555; padding-top: 4px; min-width: 150px; text-align: center; color: #444; }
.foot { margin-top: 18px; color: #777; font-size: 9.5px; display: flex; justify-content: space-between; border-top: 1px solid #ddd; padding-top: 6px; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 10px; background: #eef; color: ${accent}; font-weight: 600; font-size: 10px; }
.receipt { max-width: 340px; margin: 0 auto; } .receipt .lh { flex-direction: column; text-align: center; gap: 4px; } .receipt td { border: none; padding: 3px 0; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 8px 0; } .kpis div { border: 1px solid #e3e3e3; border-radius: 8px; padding: 8px; } .kpis b { display: block; font-size: 14px; }
`;

export function letterhead(l: Letterhead, center = false) {
  const logo = l.logo ? `<img src="${l.logo}" alt="">` : `<div class="logo">${esc((l.name || 'MF').split(/\s+/).map((w) => w[0]).join('').slice(0, 3))}</div>`;
  return `<div class="lh" ${center ? 'style="flex-direction:column;text-align:center"' : ''}>${logo}<div><h1>${esc(l.name)}</h1>${l.nameBn ? `<div style="font-weight:600">${esc(l.nameBn)}</div>` : ''}<div class="sub">${esc(l.address)}${l.phone ? ' · ' + esc(l.phone) : ''}${l.reg ? ' · Reg. ' + esc(l.reg) : ''}</div>${l.header ? `<div class="sub">${esc(l.header)}</div>` : ''}</div></div>`;
}

export function wrap(body: string, l: Letterhead, opts: { title: string; paper?: string; receipt?: boolean }) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.title)}</title><style>${CSS(l.accent ?? '#075B62', opts.paper ?? 'A4')}</style></head><body><div class="doc ${opts.receipt ? 'receipt' : ''}">${letterhead(l, opts.receipt)}${body}<div class="foot"><span>MicroFlow · printed ${new Date().toLocaleString('en-GB')}</span><span>${esc(opts.title)}</span></div></div></body></html>`;
}

/** Print or export a document. Desktop: native print / printToPDF. Android & web: render → PDF → share/download. */
export async function outputDocument(html: string, opts: { fileName: string; mode: 'print' | 'pdf'; landscape?: boolean }) {
  const d = desktop();
  if (d) {
    const r = await d.print(html, { pdf: opts.mode === 'pdf', fileName: opts.fileName, landscape: opts.landscape });
    if (r.ok && r.path) notify('PDF saved', 'success', r.path);
    else if (!r.ok && r.error) notify(r.error, 'error');
    return;
  }
  if (opts.mode === 'print' && platformKind === 'web') {
    const f = document.createElement('iframe');
    Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(f);
    f.contentDocument!.open();
    f.contentDocument!.write(html);
    f.contentDocument!.close();
    setTimeout(() => {
      f.contentWindow!.focus();
      f.contentWindow!.print();
      setTimeout(() => f.remove(), 2000);
    }, 300);
    return;
  }
  const bytes = await htmlToPdf(html, !!opts.landscape);
  const where = await deliverFile(opts.fileName.endsWith('.pdf') ? opts.fileName : `${opts.fileName}.pdf`, bytes, 'application/pdf');
  notify('PDF ready', 'success', where);
}

/** Render HTML in an off-screen iframe, rasterise pages with html2canvas (correct Bangla shaping) into jsPDF. */
export async function htmlToPdf(html: string, landscape = false): Promise<Uint8Array> {
  const [{ jsPDF }, html2canvas] = await Promise.all([import('jspdf'), import('html2canvas').then((m) => m.default)]);
  const widthPx = landscape ? 1123 : 794;
  const f = document.createElement('iframe');
  Object.assign(f.style, { position: 'fixed', left: '-10000px', top: '0', width: `${widthPx}px`, height: '1200px', border: '0' });
  document.body.appendChild(f);
  try {
    f.contentDocument!.open();
    f.contentDocument!.write(html.replace('<body>', '<body style="padding:36px;background:#fff">'));
    f.contentDocument!.close();
    await new Promise((r) => setTimeout(r, 350));
    await (f.contentDocument as Document & { fonts?: FontFaceSet }).fonts?.ready;
    const body = f.contentDocument!.body;
    const canvas = await html2canvas(body, { scale: 2, backgroundColor: '#ffffff', windowWidth: widthPx, width: widthPx, height: body.scrollHeight });
    const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const pageHpx = (canvas.width * ph) / pw;
    for (let y = 0, page = 0; y < canvas.height; y += pageHpx, page++) {
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.min(pageHpx, canvas.height - y);
      slice.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (page) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pw, (slice.height * pw) / canvas.width);
    }
    return new Uint8Array(pdf.output('arraybuffer'));
  } finally {
    f.remove();
  }
}
