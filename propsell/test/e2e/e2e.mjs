import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const B = 'http://127.0.0.1:8899';
const b = await chromium.launch(); const out = [];
const ok = (c, m) => { out.push((c ? 'OK   ' : 'FALHA ') + m); };
const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, extraHTTPHeaders: { 'x-nf-client-connection-ip': '5.5.5.5' } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(B); await p.waitForSelector('.welcome');
ok(await p.locator('text=Experimentar sem conta').count() === 1, 'ecrã de entrada com 3 opções');
await p.screenshot({ path: '/tmp/s1-welcome.png' });
await p.click('text=Experimentar sem conta'); await p.waitForSelector('.tabs');
ok(await p.locator('text=Modo de teste').count() >= 1, 'trial iniciado com aviso de teste');
// cria anúncio por código e espera que chegue ao servidor
await p.evaluate(() => { const n = newAd(); n.tipologia = 'T2'; n.localizacao = 'Porto'; n.area = '85'; n.titulo = 'Anúncio E2E'; n.fotos.push({ id: 'fotoe2e01', nome: 'x.jpg', w: 1000, h: 800, bytes: 1, data: 'data:image/jpeg;base64,/9j/4AAQ' }); S.ads.push(n); touch(n); });
await p.waitForTimeout(3500);
const tk = await p.evaluate(() => localStorage.getItem('propsell_token'));
let lista = await (await fetch(B + '/api/anuncios', { headers: { authorization: 'Bearer ' + tk } })).json();
ok(lista.anuncios.length === 1 && lista.anuncios[0].titulo === 'Anúncio E2E', 'anúncio criado no browser chegou à base de dados');
const img = await (await fetch(B + '/api/anuncios/' + lista.anuncios[0].id + '/imagem/foto/fotoe2e01', { headers: { authorization: 'Bearer ' + tk } })).json();
ok(img.data && img.data.startsWith('data:image/jpeg'), 'conteúdo da fotografia enviado à parte');
// recarregar: sessão mantém-se
await p.reload(); await p.waitForSelector('.tabs');
ok(await p.locator('text=Anúncio E2E').count() >= 1, 'após recarregar, a sessão e o anúncio mantêm-se');
await p.screenshot({ path: '/tmp/s2-lista-trial.png' });
// converter trial em conta
await p.click('[data-act="auth-upgrade"]'); await p.waitForSelector('#auth-email');
const email = 'e2e' + Date.now() + '@teste.pt';
await p.fill('#auth-nome', 'Ana'); await p.fill('#auth-apelido', 'Silva'); await p.fill('#auth-user', 'ana' + Date.now().toString(36)); await p.fill('#auth-tel', '912345678'); await p.fill('#auth-pass2', 'palavra-passe-1'); await p.fill('#auth-email', email); await p.fill('#auth-pass', 'palavra-passe-1'); await p.press('#auth-pass2', 'Enter');
await p.waitForSelector('.tabs'); await p.waitForTimeout(500);
ok(await p.locator('text=Olá, Ana').count() >= 1 || (await p.textContent('header.bar')).includes('Ana'), 'o nome próprio aparece no cabeçalho depois do registo');
ok(await p.locator('text=Modo de teste').count() === 0, 'após criar conta, aviso de teste desaparece');
ok(await p.locator('text=Anúncio E2E').count() >= 1, 'anúncios do trial mantidos na conta');
// terminar sessão
await p.click('[data-act="tab"][data-tab="profile"]'); await p.click('[data-act="logout"]'); await p.waitForSelector('.welcome');
ok(await p.evaluate(() => S.ads.length) === 0, 'terminar sessão limpa a cópia local');
// novo dispositivo: entrar com a conta
const ctx2 = await b.newContext({ viewport: { width: 390, height: 800 }, extraHTTPHeaders: { 'x-nf-client-connection-ip': '6.6.6.6' } });
const q = await ctx2.newPage(); await q.goto(B); await q.waitForSelector('.welcome');
await q.click('text=Entrar'); await q.fill('#auth-email', email); await q.fill('#auth-pass', 'errada-errada'); await q.click('[data-act="auth-login"]');
await q.waitForSelector('.banner.bad'); ok((await q.textContent('.banner.bad')).includes('incorretos'), 'palavra-passe errada mostra erro');
await q.fill('#auth-pass', 'palavra-passe-1'); await q.click('[data-act="auth-login"]'); await q.waitForSelector('.tabs');
await q.waitForTimeout(1200);
ok(await q.locator('text=Anúncio E2E').count() >= 1, 'noutro dispositivo, o login traz os anúncios');
ok(await q.evaluate(() => S.ads[0].fotos[0].data.startsWith('data:image')), 'fotografias descarregadas em segundo plano');
await q.screenshot({ path: '/tmp/s3-lista-conta.png' });
// apagar anúncio sincroniza
await q.evaluate(() => dropAd(S.ads[0].id)); await q.waitForTimeout(2000);
const tk2 = await q.evaluate(() => localStorage.getItem('propsell_token'));
lista = await (await fetch(B + '/api/anuncios', { headers: { authorization: 'Bearer ' + tk2 } })).json();
ok(lista.anuncios.length === 0, 'apagar no browser apaga na base de dados');
// verificação CA01–CA13 continua a passar
await q.evaluate(() => { V.tab = 'notes'; render(); }); await q.click('[data-act="run-tests"]'); await q.waitForTimeout(2500);
const res = await q.evaluate(() => (V.tests || []).map(t => t.id + ':' + t.r));
ok(res.length > 0 && !res.some(x => x.endsWith('Falhou')), 'verificação automática da app: ' + res.filter(x=>x.endsWith('Passou')).length + ' passam, ' + res.filter(x=>x.endsWith('Falhou')).length + ' falham, ' + res.filter(x=>!x.endsWith('Passou') && !x.endsWith('Falhou')).length + ' por validar');
const errs2 = errs.filter(e => !/ERR_TUNNEL|Failed to load resource/.test(e)); ok(errs2.length === 0, 'sem erros na consola' + (errs2.length ? ': ' + errs2.slice(0, 3).join(' | ') : ''));
console.log(out.join('\n')); await b.close();
