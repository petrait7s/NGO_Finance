// Renders the MicroFlow brand mark (SVG) to every icon size needed (desktop, Android, web) using Playwright.
// Run: node scripts/make-icons.cjs   (requires Playwright + Chromium; icons are committed, so CI does not run this)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const mark = (bg = true, pad = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A6F77"/><stop offset="1" stop-color="#043E43"/></linearGradient>
<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#F3E6C8"/></linearGradient></defs>
${bg ? '<rect x="0" y="0" width="512" height="512" rx="112" fill="url(#g)"/>' : ''}
<g transform="translate(${256 - (256 - pad) } ${pad}) scale(${(512 - 2 * pad) / 512})">
<path d="M112 360 V170 c0-14 17-21 27-11 l85 85 c9 9 23 9 32 0 l85-85 c10-10 27-3 27 11 v190" fill="none" stroke="url(#w)" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="256" cy="388" r="26" fill="#C6A15B"/></g></svg>`;

async function render(page, svg, size, out, transparent = false) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${transparent ? 'transparent' : '#fff'}">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out, omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  return fs.readFileSync(out);
}

function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e); header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6); header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const page = await b.newPage();
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mf-icons-'));
  await render(page, mark(), 1024, 'apps/desktop/build/icon.png', true);
  await render(page, mark(), 512, 'apps/web-shell/public/icon.png', true);
  const pngs = [];
  for (const s of [16, 24, 32, 48, 64, 128, 256]) pngs.push({ size: s, data: await render(page, mark(), s, path.join(tmp, `i${s}.png`), true) });
  fs.writeFileSync('apps/desktop/build/icon.ico', ico(pngs));
  const res = 'apps/mobile/android/app/src/main/res';
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    await render(page, mark(), Math.round(48 * k), `${res}/mipmap-${d}/ic_launcher.png`, true);
    await render(page, mark(), Math.round(48 * k), `${res}/mipmap-${d}/ic_launcher_round.png`, true);
    await render(page, mark(false, 120), Math.round(108 * k), `${res}/mipmap-${d}/ic_launcher_foreground.png`, true);
  }
  fs.writeFileSync(`${res}/values/ic_launcher_background.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#075B62</color>\n</resources>\n');
  // splash screens: brand gradient with centred mark
  const splash = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#075B62"/><stop offset="1" stop-color="#252525"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#s)"/><g transform="translate(${w / 2 - 128} ${h / 2 - 128}) scale(.5)">${mark(false).replace(/<\/?svg[^>]*>/g, '')}</g></svg>`;
  for (const dir of fs.readdirSync(res).filter((x) => x.startsWith('drawable'))) {
    const f = `${res}/${dir}/splash.png`;
    if (!fs.existsSync(f)) continue;
    const land = dir.includes('land');
    const [w, h] = land ? [1280, 720] : [720, 1280];
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><body style="margin:0">${splash(w, h).replace('<svg ', `<svg width="${w}" height="${h}" `)}</body></html>`);
    await page.screenshot({ path: f });
  }
  await b.close();
  console.log('icons generated');
})();
