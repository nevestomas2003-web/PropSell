// Servidor local para testes de ponta a ponta: serve a app e as funções /api (com Postgres local) e uma «IA» falsa.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8899), AI_PORT = PORT + 1;
process.env.DATABASE_URL = 'local'; process.env.ANTHROPIC_API_KEY = 'teste'; process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${AI_PORT}`;
const api = (await import('../netlify/functions/api.mjs')).default;
const ai = (await import('../netlify/functions/ai.mjs')).default;
const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)));
let aiCalls = 0, lastSystem = '';

// IA falsa: devolve JSON plausível conforme o pedido
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    aiCalls++;
    lastSystem = JSON.parse(b).system || '';
    const p = JSON.parse(b).messages[0].content.map((x) => x.text || '').join(' ');
    let text = 'ok';
    if (/características|caracteristicas/i.test(p) && /confian/i.test(p)) text = JSON.stringify({ caracteristicas: [{ nome: 'piso em madeira', confianca: 92 }, { nome: 'varanda', confianca: 88 }] });
    else if (/título/i.test(p)) text = JSON.stringify({ titulo: 'T2 luminoso', descricao: 'Apartamento com piso em madeira e varanda.', preco: '250000', precoNota: 'Estimativa' });
    else if (/discrep|coer/i.test(p)) text = JSON.stringify({ discrepancias: [] });
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ content: [{ type: 'text', text }] }));
  });
}).listen(AI_PORT);

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/__aicalls') { res.end(String(aiCalls)); return; }
  if (url.pathname === '/__lastsystem') { res.end(lastSystem); return; }
  if (url.pathname === '/' || url.pathname === '/index.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); return; }
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
    const r = new Request(url, { method: req.method, headers: req.headers, body });
    const fn = url.pathname === '/api/ai' ? ai : api;
    const out = await fn(r);
    res.statusCode = out.status; out.headers.forEach((v, k) => res.setHeader(k, v)); res.end(Buffer.from(await out.arrayBuffer())); return;
  }
  res.statusCode = 404; res.end();
}).listen(PORT, () => console.log('pronto na porta', PORT));
