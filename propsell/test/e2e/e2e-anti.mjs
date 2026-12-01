import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const B = 'http://127.0.0.1:8899';
const b = await chromium.launch(); const out = [];
const ok = (c, m) => out.push((c ? 'OK   ' : 'FALHA ') + m);
const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, extraHTTPHeaders: { 'x-nf-client-connection-ip': '6.6.6.' + (Date.now() % 200) } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_NAME|Failed to load resource/.test(m.text())) errs.push(m.text()); });
await p.goto(B); await p.waitForSelector('.welcome'); await p.click('text=Experimentar sem conta'); await p.waitForSelector('.tabs');

// R-09: a etiqueta aparece em baixo, em cima e na diagonal; cortar uma faixa não a remove
const lab = await p.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 1000; c.height = 700; const g = c.getContext('2d'); g.fillStyle = '#7a8a99'; g.fillRect(0, 0, 1000, 700);
  const src = c.toDataURL('image/jpeg', 0.9);
  const out = await renderStaging(src, localStagingPlan(), 'Moderno');
  const im = await loadImage(out); const k = document.createElement('canvas'); k.width = im.naturalWidth; k.height = im.naturalHeight; const x = k.getContext('2d'); x.drawImage(im, 0, 0);
  const dark = (y0, y1) => { const d = x.getImageData(0, y0, k.width, y1 - y0).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i+1] < 60) n++; return n / (d.length / 4); };
  const white = (y0, y1) => { const d = x.getImageData(0, y0, k.width, y1 - y0).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i]-122)+Math.abs(d[i+1]-138)+Math.abs(d[i+2]-153) > 60) n++; return n / (d.length / 4); };
  const H = k.height;
  return { top: dark(0, 30), bottom: dark(H - 30, H), midWhite: white(Math.round(H*0.1), Math.round(H*0.3)), midWhite2: white(Math.round(H*0.3), Math.round(H*0.45)) };
});
ok(lab.top > 0.3 && lab.bottom > 0.3, `faixas escuras em cima (${lab.top.toFixed(2)}) e em baixo (${lab.bottom.toFixed(2)})`);
ok(lab.midWhite + lab.midWhite2 > 0.002, `marca de água visível no meio da imagem, fora das faixas (${(lab.midWhite+lab.midWhite2).toFixed(4)})`);

// R-02: confirmação da revisão e do «Descartar»
await p.evaluate(() => {
  const n = newAd(); n.id = 'antip0001'; n.tipologia = 'T2'; n.localizacao = 'Porto'; n.area = '85'; n.titulo = 'T2 Porto'; n.descricao = 'Apartamento com piscina.';
  n.fotos.push({ id: 'fotoanti1', nome: 'x.jpg', w: 1000, h: 800, bytes: 5, data: 'data:image/jpeg;base64,/9j/4AAQ' });
  n.caracteristicas = [{ id: 'c1', nome: 'varanda', confianca: 90, origem: 'ia', decisao: 'aprovada' }];
  n.discrepancias = [{ id: 'dd1', afirmacao: 'piscina', motivo: 'Sem suporte', trecho: 'piscina', trechoNotas: '', sugestao: '', decisao: null }];
  n.coerenciaVerificada = true; n.fotoRepetida = true; S.ads.unshift(n); V.adId = n.id; V.name = 'edit'; V.step = 3; render();
});
await p.waitForSelector('[data-act="d-drop"]');
await p.click('[data-act="d-drop"]'); await p.waitForSelector('.dialog');
ok((await p.textContent('.dialog')).includes('não tem suporte nas fotografias') && (await p.textContent('.dialog')).includes('responsabilidade'), 'Descartar pede confirmação e explica a consequência');
await p.click('.dialog [data-r="0"]');
ok(await p.evaluate(() => curAd().discrepancias[0].decisao === null), 'Voltar não descarta');
await p.click('[data-act="d-drop"]'); await p.waitForSelector('.dialog'); await p.click('.dialog [data-r="1"]');
ok(await p.evaluate(() => curAd().discrepancias[0].decisao === 'descartada'), 'Confirmar descarta');
await p.click('#p-rev'); await p.waitForSelector('.dialog');
const txt = await p.textContent('.dialog');
ok(txt.includes('Vai assumir 1 afirmação') && txt.includes('piscina') && txt.includes('direitos sobre todas as fotografias'), 'revisão lista afirmações assumidas e declaração de direitos');
await p.click('.dialog [data-r="0"]');
ok(await p.evaluate(() => curAd().revisado === false) && !(await p.isChecked('#p-rev')), 'Voltar a rever não marca como revisto');
await p.click('#p-rev'); await p.waitForSelector('.dialog'); await p.click('.dialog [data-r="1"]');
ok(await p.evaluate(() => curAd().revisado === true), 'Confirmo marca como revisto');

// Aprovar características: «as de 80% ou mais» vs «Aprovar todas»
const feats = () => [{ id: 'c1', nome: 'varanda', confianca: 92, origem: 'ia', decisao: null }, { id: 'c2', nome: 'cozinha', confianca: 78, origem: 'ia', decisao: null }, { id: 'c3', nome: 'chão em madeira', confianca: 76, origem: 'ia', decisao: null }];
await p.evaluate((f) => { const a = curAd(); a.caracteristicas = f; V.step = 2; render(); }, await p.evaluate(feats.toString().replace(/^/, '(') + ')()'));
await p.click('#auto-btn');
ok(await p.evaluate(() => curAd().caracteristicas.every(c => c.decisao === 'aprovada')), '«Aprovar todas (75% ou mais)» aprova todas as sugestões');
ok(await p.locator('#auto-all-btn').count() === 0, 'só existe um botão de aprovar em bloco');
ok(errs.length === 0, 'sem erros na consola ' + errs.join(' | '));
console.log(out.join('\n')); await b.close();
