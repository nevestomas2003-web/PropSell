// Servidor local para testes de ponta a ponta: serve a app e as funções /api (com Postgres local) e uma «IA» falsa.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8899), AI_PORT = PORT + 1, GEM_PORT = PORT + 2;
process.env.DATABASE_URL = 'local'; process.env.ANTHROPIC_API_KEY = 'teste'; process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${AI_PORT}`;
process.env.GEMINI_API_KEY = 'teste-gemini'; process.env.GOOGLE_GEMINI_BASE_URL = `http://127.0.0.1:${GEM_PORT}`;
const api = (await import('../netlify/functions/api.mjs')).default;
const ai = (await import('../netlify/functions/ai.mjs')).default;
const transcrever = (await import('../netlify/functions/transcrever.mjs')).default;
const decorar = (await import('../netlify/functions/decorar.mjs')).default;
const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)));
let aiCalls = 0, lastSystem = '', lastGemini = null;

// Gemini falso (transcrição): guarda o último pedido e devolve um texto fixo
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const j = JSON.parse(b);
    if (j.contents[0].parts[0].text && /Imagem 1/.test(j.contents[0].parts[0].text)) {   // verificação da estrutura no Virtual Staging
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: process.env.TESTE_ESTRUTURA_ALTERADA ? '{"alterada":true,"motivo":"O corredor foi tapado."}' : '{"alterada":false,"motivo":""}' }] } }] })); return;
    }
    const part = j.contents[0].parts[0].inline_data;
    lastGemini = { path: req.url, key: req.headers['x-goog-api-key'], mime: part.mime_type, bytes: part.data.length, system: j.systemInstruction.parts[0].text };
    if (j.generationConfig && j.generationConfig.responseModalities) {   // edição de imagem (Virtual Staging): devolve a imagem recebida
      lastGemini.prompt = j.contents[0].parts[1].text;
      if (/nano-banana-2\.1/.test(req.url) && process.env.TESTE_MODELO_INDISPONIVEL) { res.statusCode = 404; res.end('model not found'); return; }
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }, { inlineData: { mimeType: part.mime_type, data: part.data } }] } }] })); return;
    }
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'A cozinha foi remodelada em 2021 e tem uma varanda virada a sul.' }] } }] }));
  });
}).listen(GEM_PORT);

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
  if (url.pathname === '/__lastgemini') { res.end(JSON.stringify(lastGemini)); return; }
  if (url.pathname === '/__lastsystem') { res.end(lastSystem); return; }
  if (url.pathname === '/' || url.pathname === '/index.html') { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); return; }
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
    const r = new Request(url, { method: req.method, headers: req.headers, body });
    const fn = url.pathname === '/api/ai' ? ai : url.pathname === '/api/transcrever' ? transcrever : url.pathname === '/api/decorar' ? decorar : api;
    const out = await fn(r);
    res.statusCode = out.status; out.headers.forEach((v, k) => res.setHeader(k, v)); res.end(Buffer.from(await out.arrayBuffer())); return;
  }
  res.statusCode = 404; res.end();
}).listen(PORT, () => console.log('pronto na porta', PORT));
