// API da PropSell: conta, trial, sessão e anúncios (cada anúncio pertence a um utilizador).
import { q, tx } from '../lib/db.mjs';
import * as C from '../lib/config.mjs';
import { json, erro, sha256, ipHash, hashPassword, verifyPassword, emailValido, criarSessao, sessaoDe, perfil, registo, validarRegisto } from '../lib/auth.mjs';
import { validarImagemDataUrl, validarAudioDataUrl } from '../lib/validar.mjs';
import { validarAd, splitAd, joinAd, idValido } from '../lib/anuncios.mjs';

const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');
const lerJSON = async (req) => { try { return await req.json(); } catch { return null; } };

async function criarTrial(req) {
  const ip = ipHash(req);
  const r = await q(`select count(*)::int as n from trial where ip_hash = $1 and inicio > now() - interval '24 hours'`, [ip]);
  if (r[0].n >= C.TRIALS_POR_IP_DIA) return erro(429, 'trial_limite', 'Já foram criados demasiados testes a partir desta ligação. Crie uma conta para continuar.');
  const [u] = await q(`insert into utilizador (tipo) values ('trial') returning id`);
  await q(`insert into trial (utilizador_id, expira_em, geracoes_max, ip_hash) values ($1, now() + ($2 || ' days')::interval, $3, $4)`, [u.id, String(C.TRIAL_DIAS), C.TRIAL_GERACOES, ip]);
  const token = await criarSessao(u.id, C.TRIAL_DIAS);
  await registo(u.id, 'trial_criado');
  const s = await sessaoDe(new Request('http://x', { headers: { authorization: 'Bearer ' + token } }));
  return json({ token, perfil: await perfil(s) }, 201);
}

async function registar(req, sess) {
  const b = await lerJSON(req);
  if (!b || !emailValido(b.email)) return erro(400, 'email', 'Email inválido.');
  if (typeof b.password !== 'string' || b.password.length < C.PASS_MIN || b.password.length > 200) return erro(400, 'password', `A palavra-passe precisa de pelo menos ${C.PASS_MIN} caracteres.`);
  const v = validarRegisto(b);
  if (v.erro) return erro(400, v.erro.campo, v.erro.msg);
  const d = v.dados;
  const email = b.email.trim().toLowerCase();
  const hash = await hashPassword(b.password);
  try {
    let id;
    if (sess && sess.tipo === 'trial') {   // conversão: o trial passa a conta e os anúncios ficam ligados à conta
      await tx((t) => [
        t(`update utilizador set email = $2, password_hash = $3, tipo = 'conta', primeiro_nome = $4, ultimo_nome = $5, username = $6, telefone = $7 where id = $1`, [sess.id, email, hash, d.primeiro, d.ultimo, d.username, d.telefone]),
        t(`update trial set estado = 'Convertido' where utilizador_id = $1`, [sess.id]),
      ]);
      id = sess.id;
    } else {
      const r = await q(`insert into utilizador (email, password_hash, tipo, primeiro_nome, ultimo_nome, username, telefone) values ($1, $2, 'conta', $3, $4, $5, $6) returning id`, [email, hash, d.primeiro, d.ultimo, d.username, d.telefone]);
      id = r[0].id;
    }
    const token = await criarSessao(id);
    await registo(id, sess && sess.tipo === 'trial' ? 'trial_convertido' : 'conta_criada');
    if (sess) await q('delete from sessao where token_hash = $1', [sess.token_hash]);
    const s = await sessaoDe(new Request('http://x', { headers: { authorization: 'Bearer ' + token } }));
    return json({ token, perfil: await perfil(s) }, 201);
  } catch (e) {
    const m = String(e && e.message);
    if (/utilizador_username_uq/.test(m)) return erro(409, 'username_existe', 'Esse nome de utilizador já está em uso.');
    if (/utilizador_email_uq|duplicate key/.test(m)) return erro(409, 'email_existe', 'Já existe uma conta com este email.');
    throw e;
  }
}

async function entrar(req) {
  const b = await lerJSON(req);
  // Aceita email ou nome de utilizador (campo `identificador`; `email` mantém-se por compatibilidade).
  const ident = String((b && (b.identificador ?? b.email)) ?? '').trim().toLowerCase();
  if (!b || !ident || ident.length > 254 || typeof b.password !== 'string') return erro(400, 'pedido', 'Indique o email (ou nome de utilizador) e a palavra-passe.');
  const kE = 'e:' + sha256(ident), kI = 'i:' + ipHash(req);
  const f = await q(`select chave, count(*)::int as n from tentativa_login where chave in ($1, $2) and criada_em > now() - interval '15 minutes' group by chave`, [kE, kI]);
  const n = (k) => (f.find((x) => x.chave === k) || { n: 0 }).n;
  if (n(kE) >= C.LOGIN_FALHAS_MAX || n(kI) >= C.LOGIN_FALHAS_IP_MAX) return erro(429, 'tentativas', 'Demasiadas tentativas falhadas. Tente de novo dentro de 15 minutos.');
  const rows = await q(`select id, password_hash from utilizador where (lower(email) = $1 or lower(username) = $1) and tipo = 'conta' and estado = 'Ativo'`, [ident]);
  const ok = await verifyPassword(b.password, rows[0] ? rows[0].password_hash : DUMMY_HASH);
  if (!rows[0] || !ok) {
    await q('insert into tentativa_login (chave) values ($1), ($2)', [kE, kI]);
    await registo(rows[0] ? rows[0].id : null, 'login_falhou', null, { ip: kI.slice(2, 14) });
    return erro(401, 'credenciais', 'Email, nome de utilizador ou palavra-passe incorretos.');
  }
  await q('delete from tentativa_login where chave = $1', [kE]);
  const token = await criarSessao(rows[0].id);
  await registo(rows[0].id, 'login_ok');
  const s = await sessaoDe(new Request('http://x', { headers: { authorization: 'Bearer ' + token } }));
  return json({ token, perfil: await perfil(s) });
}

async function listar(u) {
  const [ads, fotos, decs, auds, cars, discs, exps] = await Promise.all([
    q('select * from anuncio where utilizador_id = $1 order by atualizado_em desc', [u.id]),
    q(`select f.anuncio_id, f.ext_id, f.nome, f.largura, f.altura, f.dados, f.conteudo <> '' as tem from fotografia f join anuncio a on a.id = f.anuncio_id where a.utilizador_id = $1 order by f.anuncio_id, f.ordem`, [u.id]),
    q(`select d.anuncio_id, d.ext_id, d.estilo, d.origem_ext_id, d.dados from imagem_decorada d join anuncio a on a.id = d.anuncio_id where a.utilizador_id = $1 order by d.anuncio_id, d.ordem`, [u.id]),
    q(`select n.anuncio_id, n.nome, n.duracao_s, n.dados, n.conteudo is not null as tem from nota_audio n join anuncio a on a.id = n.anuncio_id where a.utilizador_id = $1`, [u.id]),
    q(`select c.* from caracteristica c join anuncio a on a.id = c.anuncio_id where a.utilizador_id = $1 order by c.anuncio_id, c.ordem`, [u.id]),
    q(`select d.* from discrepancia d join anuncio a on a.id = d.anuncio_id where a.utilizador_id = $1 order by d.anuncio_id, d.ordem`, [u.id]),
    q(`select e.* from exportacao_canal e join anuncio a on a.id = e.anuncio_id where a.utilizador_id = $1 order by e.anuncio_id, e.id`, [u.id]),
  ]);
  const por = (l, id) => l.filter((x) => x.anuncio_id === id);
  return json({ anuncios: ads.map((a) => joinAd(a, por(fotos, a.id), por(decs, a.id), por(auds, a.id)[0], por(cars, a.id), por(discs, a.id), por(exps, a.id))),
    semConteudo: { fotos: fotos.filter((f) => !f.tem).map((f) => [f.anuncio_id, f.ext_id]) } });
}

async function guardar(req, u, id) {
  const ad = await lerJSON(req);
  if (!ad || ad.id !== id) return erro(400, 'pedido', 'Anúncio inválido.');
  const e = validarAd(ad); if (e) return erro(400, 'anuncio', e);
  const dono = await q('select utilizador_id from anuncio where id = $1', [id]);
  if (dono[0] && dono[0].utilizador_id !== u.id) return erro(404, 'nao_encontrado', 'Anúncio não encontrado.');
  const p = splitAd(ad), b = p.base;
  const antes = await q('select count(*)::int as n from exportacao_canal where anuncio_id = $1', [id]);
  try {
    await tx((t) => {
      const l = [
        t(`insert into anuncio (id, utilizador_id, tipologia, localizacao, area, notas, titulo, descricao, preco, preco_nota, estado, revisado, ja_publicado, coerencia, criado_em, atualizado_em, extra)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           on conflict (id) do update set tipologia=excluded.tipologia, localizacao=excluded.localizacao, area=excluded.area, notas=excluded.notas, titulo=excluded.titulo,
             descricao=excluded.descricao, preco=excluded.preco, preco_nota=excluded.preco_nota, estado=excluded.estado, revisado=excluded.revisado,
             ja_publicado=excluded.ja_publicado, coerencia=excluded.coerencia, atualizado_em=excluded.atualizado_em, extra=excluded.extra
           where anuncio.utilizador_id = excluded.utilizador_id`,
          [b.id, u.id, b.tipologia, b.localizacao, b.area, b.notas, b.titulo, b.descricao, b.preco, b.preco_nota, b.estado, b.revisado, b.ja_publicado, b.coerencia, b.criado_em, b.atualizado_em, JSON.stringify(b.extra)]),
        t('delete from fotografia where anuncio_id = $1 and ext_id <> all($2::text[])', [id, p.fotos.map((f) => f.ext_id)]),
        t('update fotografia set ordem = ordem + 1000 where anuncio_id = $1', [id]),
      ];
      for (const f of p.fotos) l.push(t(`insert into fotografia (anuncio_id, ext_id, ordem, nome, largura, altura, dados) values ($1,$2,$3,$4,$5,$6,$7)
        on conflict (anuncio_id, ext_id) do update set ordem=excluded.ordem, nome=excluded.nome, largura=excluded.largura, altura=excluded.altura, dados=excluded.dados`,
        [id, f.ext_id, f.ordem, f.nome, f.largura, f.altura, JSON.stringify(f.dados)]));
      l.push(t('delete from imagem_decorada where anuncio_id = $1 and ext_id <> all($2::text[])', [id, p.decoradas.map((d) => d.ext_id)]));
      for (const d of p.decoradas) l.push(t(`insert into imagem_decorada (anuncio_id, ext_id, ordem, estilo, origem_ext_id, dados) values ($1,$2,$3,$4,$5,$6)
        on conflict (anuncio_id, ext_id) do update set ordem=excluded.ordem, estilo=excluded.estilo, origem_ext_id=excluded.origem_ext_id, dados=excluded.dados`,
        [id, d.ext_id, d.ordem, d.estilo, d.origem_ext_id, JSON.stringify(d.dados)]));
      if (p.audio) l.push(t(`insert into nota_audio (anuncio_id, nome, duracao_s, dados) values ($1,$2,$3,$4)
        on conflict (anuncio_id) do update set nome=excluded.nome, duracao_s=excluded.duracao_s, dados=excluded.dados,
          conteudo = case when nota_audio.nome = excluded.nome and nota_audio.duracao_s is not distinct from excluded.duracao_s then nota_audio.conteudo else null end`,
        [id, p.audio.nome, p.audio.duracao_s, JSON.stringify(p.audio.dados)]));
      else l.push(t('delete from nota_audio where anuncio_id = $1', [id]));
      l.push(t('delete from caracteristica where anuncio_id = $1', [id]), t('delete from discrepancia where anuncio_id = $1', [id]), t('delete from exportacao_canal where anuncio_id = $1', [id]));
      for (const c of p.caracteristicas) l.push(t('insert into caracteristica (anuncio_id, ordem, nome, confianca, origem, decisao, dados) values ($1,$2,$3,$4,$5,$6,$7)', [id, c.ordem, c.nome, c.confianca, c.origem, c.decisao, JSON.stringify(c.dados)]));
      for (const d of p.discrepancias) l.push(t('insert into discrepancia (anuncio_id, ordem, decisao, dados) values ($1,$2,$3,$4)', [id, d.ordem, d.decisao, JSON.stringify(d.dados)]));
      for (const x of p.exportacoes) l.push(t('insert into exportacao_canal (anuncio_id, data, canal, resultado) values ($1,$2,$3,$4)', [id, x.data, x.canal, x.resultado]));
      return l;
    });
  } catch (err) {
    if (/Limite de 20/.test(String(err && err.message))) return erro(400, 'limite', String(err.message));
    throw err;
  }
  const descartadas = p.discrepancias.filter((d) => d.decisao === 'descartada').length;
  await registo(u.id, 'anuncio_guardado', id, { estado: ad.estado, revisado: ad.revisado === true, descartadas, decoradas: p.decoradas.length });
  if (p.exportacoes.length > antes[0].n) await registo(u.id, 'exportacao', id, { canais: p.exportacoes.slice(antes[0].n).map((x) => x.canal), descartadas });
  const em = await q(`select ext_id from fotografia where anuncio_id = $1 and conteudo = ''`, [id]);
  const emd = await q(`select ext_id from imagem_decorada where anuncio_id = $1 and conteudo = ''`, [id]);
  const ema = await q(`select 1 from nota_audio where anuncio_id = $1 and conteudo is null`, [id]);
  return json({ ok: true, emFalta: { fotos: em.map((r) => r.ext_id), decoradas: emd.map((r) => r.ext_id), audio: ema.length > 0 } });
}

async function apagar(u, id) {
  const r = await q('delete from anuncio where id = $1 and utilizador_id = $2 returning id', [id, u.id]);
  if (r.length) await registo(u.id, 'anuncio_eliminado', id);
  return r.length ? json({ ok: true }) : erro(404, 'nao_encontrado', 'Anúncio não encontrado.');
}

// Imagens e áudio (conteúdo) são enviados e pedidos um a um, por causa do limite de 6 MB por pedido.
async function imagem(req, u, id, tipo, iid) {
  const dono = await q('select 1 from anuncio where id = $1 and utilizador_id = $2', [id, u.id]);
  if (!dono.length) return erro(404, 'nao_encontrado', 'Anúncio não encontrado.');
  const tab = tipo === 'decorada' ? 'imagem_decorada' : tipo === 'foto' ? 'fotografia' : null;
  if (!tab || !idValido(iid)) return erro(400, 'pedido', 'Pedido inválido.');
  if (req.method === 'GET') {
    const r = await q(`select conteudo from ${tab} where anuncio_id = $1 and ext_id = $2`, [id, iid]);
    return r.length ? json({ data: r[0].conteudo }) : erro(404, 'nao_encontrado', 'Imagem não encontrada.');
  }
  const b = await lerJSON(req);
  // R-08: valida-se o CONTEÚDO (primeiros bytes), não o tipo declarado.
  if (!b || !validarImagemDataUrl(b.data)) {
    await registo(u.id, 'ficheiro_recusado', id, { tipo: 'imagem', tamanho: typeof (b && b.data) === 'string' ? b.data.length : 0 });
    return erro(400, 'imagem', 'O ficheiro não é uma imagem válida (JPEG, PNG ou WebP) ou é demasiado grande.');
  }
  let hash = null, aviso = null;
  if (tab === 'fotografia') {
    // R-06: a mesma fotografia já usada noutra conta é registada e sinalizada ao agente (declaração de direitos na revisão).
    hash = sha256(b.data.slice(b.data.indexOf(',') + 1));
    const dup = await q(`select 1 from fotografia f join anuncio a on a.id = f.anuncio_id where f.sha256 = $1 and a.utilizador_id <> $2 limit 1`, [hash, u.id]);
    if (dup.length) {
      aviso = 'repetida';
      await registo(u.id, 'foto_repetida_outra_conta', id, { ext_id: iid });
    }
  }
  const r = tab === 'fotografia'
    ? await q(`update fotografia set conteudo = $3, sha256 = $4 where anuncio_id = $1 and ext_id = $2 returning ext_id`, [id, iid, b.data, hash])
    : await q(`update imagem_decorada set conteudo = $3 where anuncio_id = $1 and ext_id = $2 returning ext_id`, [id, iid, b.data]);
  return r.length ? json({ ok: true, ...(aviso ? { aviso } : {}) }) : erro(404, 'nao_encontrado', 'Imagem não registada neste anúncio.');
}

async function audio(req, u, id) {
  const dono = await q('select 1 from anuncio where id = $1 and utilizador_id = $2', [id, u.id]);
  if (!dono.length) return erro(404, 'nao_encontrado', 'Anúncio não encontrado.');
  if (req.method === 'GET') {
    const r = await q('select conteudo from nota_audio where anuncio_id = $1', [id]);
    return r.length && r[0].conteudo ? json({ data: r[0].conteudo }) : erro(404, 'nao_encontrado', 'Sem áudio guardado.');
  }
  const b = await lerJSON(req);
  if (!b || !validarAudioDataUrl(b.data)) {
    await registo(u.id, 'ficheiro_recusado', id, { tipo: 'audio' });
    return erro(400, 'audio', 'O ficheiro não é um áudio válido (MP3, M4A, WAV ou OGG).');
  }
  if (b.data.length > C.MAX_AUDIO_B64) return json({ ok: true, guardado: false, motivo: 'Áudio grande: fica só neste dispositivo.' });
  const bytes = Math.floor(b.data.length * 0.75);
  const r = await q('update nota_audio set conteudo = $2, tamanho_bytes = $3 where anuncio_id = $1 returning anuncio_id', [id, b.data, bytes]);
  return r.length ? json({ ok: true, guardado: true }) : erro(404, 'nao_encontrado', 'Anúncio sem nota de voz registada.');
}

export default async (req) => {
  try {
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    const m = req.method;
    if (path === '/api/auth/trial' && m === 'POST') return await criarTrial(req);
    if (path === '/api/auth/entrar' && m === 'POST') return await entrar(req);
    const sess = await sessaoDe(req);
    if (path === '/api/auth/registar' && m === 'POST') return await registar(req, sess);
    if (!sess) return erro(401, 'sessao', 'Sessão inválida ou expirada. Entre de novo.');
    if (path === '/api/auth/sair' && m === 'POST') { await q('delete from sessao where token_hash = $1', [sess.token_hash]); return json({ ok: true }); }
    if (path === '/api/me' && m === 'GET') return json(await perfil(sess));
    if (path === '/api/me' && m === 'DELETE') {   // eliminação de conta: apaga também todos os dados do utilizador (cascata)
      if (sess.tipo === 'conta') {
        const b = await lerJSON(req);
        const r = await q('select password_hash from utilizador where id = $1', [sess.id]);
        if (!b || !(await verifyPassword(String(b.password || ''), r[0].password_hash))) return erro(403, 'credenciais', 'Palavra-passe incorreta.');
      }
      await registo(sess.id, 'conta_eliminada');
      await q('delete from utilizador where id = $1', [sess.id]);
      return json({ ok: true });
    }
    if (path === '/api/anuncios' && m === 'GET') return await listar(sess);
    let r;
    if ((r = /^\/api\/anuncios\/([\w-]+)$/.exec(path))) {
      if (m === 'PUT') return await guardar(req, sess, r[1]);
      if (m === 'DELETE') return await apagar(sess, r[1]);
    }
    if ((r = /^\/api\/anuncios\/([\w-]+)\/imagem\/(foto|decorada)\/([\w-]+)$/.exec(path)) && (m === 'GET' || m === 'PUT')) return await imagem(req, sess, r[1], r[2], r[3]);
    if ((r = /^\/api\/anuncios\/([\w-]+)\/audio$/.exec(path)) && (m === 'GET' || m === 'PUT')) return await audio(req, sess, r[1]);
    return erro(404, 'nao_encontrado', 'Pedido desconhecido.');
  } catch (e) {
    console.error('api', e && e.message);
    return erro(500, 'servidor', 'Erro no servidor. Tente de novo.');
  }
};

export const config = { path: ['/api/auth/*', '/api/me', '/api/anuncios', '/api/anuncios/*'] };
