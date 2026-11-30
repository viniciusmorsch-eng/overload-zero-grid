// Testes da página no navegador (Playwright + Chromium).
// Uso: npm run test:ui   (na primeira vez: npm install && npx playwright install chromium)
// Para usar um Chrome já instalado: defina CHROME_PATH com o caminho do executável.
import { chromium } from 'playwright';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('..', import.meta.url));
const PAGE = pathToFileURL(root + 'index.html').href;
const OUT = root + 'test-output/';
mkdirSync(OUT, { recursive: true });
// As bibliotecas do PDF vêm do jsDelivr no site; no teste, servimos as cópias do node_modules.
const LIBS = { 'jspdf@2.5.1': root + 'node_modules/jspdf/dist/jspdf.umd.min.js', 'jspdf-autotable@3.8.2': root + 'node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js' };

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let ok = 0;
async function nova(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.w || 1400, height: 1000 }, colorScheme: o.dark ? 'dark' : 'light', acceptDownloads: true });
  const pg = await ctx.newPage(); const erros = [];
  pg.on('pageerror', e => erros.push(String(e)));
  await pg.route('https://cdn.jsdelivr.net/**', r => { const k = Object.keys(LIBS).find(k => r.request().url().includes(k)); return k ? r.fulfill({ path: LIBS[k], contentType: 'application/javascript' }) : r.abort(); });
  await pg.goto(PAGE); await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(700);
  return { pg, ctx, erros };
}
const t = async (nome, fn) => { await fn(); ok++; console.log('ok -', nome); };
const set = (pg, id, v) => pg.evaluate(([id, v]) => { document.querySelectorAll('details').forEach(d => d.open = true); const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);
const vivo = async pg => { await pg.waitForTimeout(450); return Promise.race([pg.evaluate(() => document.getElementById('cmpT').textContent), new Promise((_, no) => setTimeout(() => no(new Error('página travou')), 5000))]); };

await t('abre sem erros e mostra o comparativo do exemplo', async () => {
  const { pg, ctx, erros } = await nova();
  assert.match(await vivo(pg), /\+22\.950 kWh\/ano/);
  assert.deepEqual(erros, []); await pg.screenshot({ path: OUT + 'desktop.png', fullPage: true }); await ctx.close();
});

await t('nenhuma largura de tela gera rolagem lateral (390, 760, 1400)', async () => {
  for (const w of [390, 760, 1400]) {
    const { pg, ctx } = await nova({ w, dark: w === 390 });
    assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth), w, `largura ${w}`);
    if (w === 390) await pg.screenshot({ path: OUT + 'celular.png', fullPage: true });
    await ctx.close();
  }
});

await t('valores extremos em qualquer campo não travam a página', async () => {
  const campos = ['on-inv-0', 'on-mq-0', 'on-mw-0', 'zg-inv-0', 'zg-mq-0', 'zg-mw-0', 'cm', 'acx', 'pk', 'wd', 'wePct', 'margin', 'tilt', 'az', 'fB', 'lossDC', 'eta', 'mI', 'va', 'vi', 'cost', 'lat', 'hsp0', 'temp0', 'h12', 'sz0'];
  const { pg, ctx, erros } = await nova();
  for (const modo of ['det', 'med']) {
    await set(pg, 'lmode', modo);
    for (const c of campos) for (const v of ['0', '1', '5', '0,5', '99999']) { await set(pg, c, v); await vivo(pg); }
    await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(500);
  }
  assert.deepEqual(erros, []); await ctx.close();
});

await t('adicionar e remover inversores e módulos', async () => {
  const { pg, ctx, erros } = await nova();
  await pg.click('[data-add="zg:inv"]'); await set(pg, 'zg-inv-1', '25');
  await pg.click('[data-add="zg:mod"]'); await set(pg, 'zg-mq-1', '20'); await set(pg, 'zg-mw-1', '550');
  await vivo(pg);
  assert.match(await pg.textContent('#tot-zg'), /102 módulos · 61,0 kWp em 75,0 kW/);
  await pg.click('[data-del="zg:mod:1"]'); await pg.click('[data-del="zg:inv:1"]');
  assert.match(await vivo(pg), /\+22\.950/);
  assert.deepEqual(erros, []); await ctx.close();
});

await t('dados salvos no formato antigo são convertidos', async () => {
  const { pg, ctx } = await nova();
  await pg.evaluate(() => localStorage.setItem('ovzg1', JSON.stringify({ wp: 640, n: 234, nz: 82, invA: 75, qA: 1, invB: 75, qB: 1, invZ: 50, qZ: 1 })));
  await pg.reload(); await pg.waitForTimeout(700);
  assert.match(await pg.textContent('#tot-on'), /152 módulos · 97,3 kWp/);
  assert.match(await pg.textContent('#tot-zg'), /82 módulos · 52,5 kWp/);
  await ctx.close();
});

await t('Salvar PDF gera o relatório com 4 páginas', async () => {
  const { pg, ctx, erros } = await nova();
  await set(pg, 'titulo', 'Teste automático'); await vivo(pg);
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), pg.click('#bPdf')]);
  assert.match(dl.suggestedFilename(), /^teste-automatico-\d{4}-\d{2}-\d{2}\.pdf$/);
  const file = OUT + 'relatorio.pdf'; await dl.saveAs(file);
  const pdf = (await import('node:fs')).readFileSync(file, 'latin1');
  assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, 4);
  assert.deepEqual(erros, []); await ctx.close();
});

await browser.close();
writeFileSync(OUT + 'ok.txt', `${ok} testes de interface passaram\n`);
console.log(`\n${ok} testes de interface passaram (capturas e PDF em test-output/)`);
