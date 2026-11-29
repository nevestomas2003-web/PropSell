import { sha256, novoToken, hashPassword, verifyPassword } from './crypto.mjs';
export { sha256, novoToken, hashPassword, verifyPassword };
import { q } from './db.mjs';
import * as C from './config.mjs';

export const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export const erro = (status, error, message) => json({ error, message }, status);

// Dados pessoais do registo. Devolve { erro:{campo,msg} } ou { dados }.
const NOME = /^[\p{L}][\p{L}\s'.-]{0,59}$/u;
export function validarRegisto(b) {
  const nome = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
  const primeiro = nome(b.primeiro_nome), ultimo = nome(b.ultimo_nome);
  if (!NOME.test(primeiro)) return { erro: { campo: 'primeiro_nome', msg: 'Indique o primeiro nome.' } };
  if (!NOME.test(ultimo)) return { erro: { campo: 'ultimo_nome', msg: 'Indique o último nome.' } };
  const username = typeof b.username === 'string' ? b.username.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9._]{2,19}$/.test(username)) return { erro: { campo: 'username', msg: 'O nome de utilizador tem de ter 3 a 20 caracteres: letras, números, ponto ou sublinhado.' } };
  let telefone = null;
  if (b.telefone != null && String(b.telefone).trim() !== '') {
    telefone = String(b.telefone).replace(/[\s.-]/g, '');
    if (!/^\+?\d{9,15}$/.test(telefone)) return { erro: { campo: 'telefone', msg: 'Telefone inválido (9 a 15 dígitos, com ou sem +).' } };
  }
  return { dados: { primeiro, ultimo, username, telefone } };
}

export const emailValido = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

export function ipHash(req) {
  const ip = req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconhecido';
  return sha256('ip:' + ip + ':' + (process.env.HASH_SALT || 'propsell'));
}

export async function criarSessao(utilizadorId, dias = C.SESSAO_DIAS) {
  const token = novoToken();
  await q('insert into sessao (token_hash, utilizador_id, expira_em) values ($1, $2, now() + ($3 || \' days\')::interval)', [sha256(token), utilizadorId, String(dias)]);
  return token;
}

// Estado do trial: Ativo | Esgotado | Convertido (ou null para contas normais).
export function estadoTrial(u, geracoesUsadas) {
  if (u.tipo !== 'trial' || !u.t_estado) return null;
  if (u.t_estado === 'Convertido') return 'Convertido';
  if (new Date(u.expira_em) <= new Date() || geracoesUsadas >= u.geracoes_max) return 'Esgotado';
  return 'Ativo';
}

// Devolve o utilizador da sessão (ou null).
export async function sessaoDe(req) {
  const h = req.headers.get('authorization') || '';
  const m = /^Bearer (.{20,100})$/.exec(h);
  if (!m) return null;
  const rows = await q(
    `select u.id, u.email, u.primeiro_nome, u.ultimo_nome, u.username, u.telefone, u.tipo, t.estado as t_estado, t.expira_em, t.geracoes_max, s.token_hash
       from sessao s join utilizador u on u.id = s.utilizador_id
       left join trial t on t.utilizador_id = u.id
      where s.token_hash = $1 and s.expira_em > now() and u.estado = 'Ativo'`, [sha256(m[1])]);
  return rows[0] || null;
}

export async function usoHoje(utilizadorId) {
  const r = await q(`select count(*)::int as n from uso_ia where utilizador_id = $1 and criado_em >= date_trunc('day', now())`, [utilizadorId]);
  return r[0].n;
}
export async function geracoesTrial(utilizadorId) {
  const r = await q(`select count(*)::int as n from uso_ia where utilizador_id = $1 and tipo = 'geracao'`, [utilizadorId]);
  return r[0].n;
}

export async function perfil(u) {
  const [hoje, ger] = await Promise.all([usoHoje(u.id), u.tipo === 'trial' ? geracoesTrial(u.id) : 0]);
  const t = estadoTrial(u, ger);
  return {
    id: u.id, email: u.email, tipo: u.tipo,
    primeiro_nome: u.primeiro_nome || null, ultimo_nome: u.ultimo_nome || null, username: u.username || null, telefone: u.telefone || null,
    trial: u.tipo === 'trial' ? { estado: t, expira_em: u.expira_em, geracoes_usadas: ger, geracoes_max: u.geracoes_max } : null,
    quota: { usados: hoje, max: C.QUOTA_DIA },
  };
}

// Registo de ações (QUA-02, R-06). Nunca interrompe o pedido principal.
export async function registo(utilizadorId, acao, anuncioId = null, detalhe = {}) {
  try { await q('insert into registo_acao (utilizador_id, anuncio_id, acao, detalhe) values ($1, $2, $3, $4)', [utilizadorId, anuncioId, acao, JSON.stringify(detalhe)]); }
  catch (e) { console.error('registo', e && e.message); }
}
