// Conversão entre o objeto «anúncio» da app e as tabelas do modelo (Lab 10).
const BASE = new Set(['id','tipologia','localizacao','area','notas','titulo','descricao','preco','precoNota','estado','revisado','jaPublicado',
  'criado','atualizado','fotos','audio','caracteristicas','discrepancias','exportacoes','decoradas']);
const ESTADOS = ['Rascunho', 'Concluído', 'Publicado'];
const ORIGENS = ['ia', 'editada', 'manual'];
const str = (v, max = 20000) => String(v ?? '').slice(0, max);
const arr = (v) => (Array.isArray(v) ? v : []);
const iso = (v) => { const d = new Date(v); return isNaN(d) ? new Date().toISOString() : d.toISOString(); };

export const idValido = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{4,40}$/.test(id);

export function validarAd(ad) {
  if (!ad || typeof ad !== 'object') return 'Anúncio inválido.';
  if (!idValido(ad.id)) return 'Identificador de anúncio inválido.';
  if (!ESTADOS.includes(ad.estado)) return 'Estado do anúncio inválido.';
  if (arr(ad.fotos).length > 20) return 'Máximo de 20 fotografias por anúncio.';
  if (arr(ad.decoradas).length > 20) return 'Máximo de 20 imagens decoradas por anúncio.';
  // R-02: o servidor não aceita «Concluído» sem a revisão expressa do agente nem com discrepâncias por decidir.
  if (ad.estado === 'Concluído') {
    if (ad.revisado !== true) return 'Um anúncio só fica Concluído depois de o agente confirmar a revisão.';
    if (arr(ad.discrepancias).some((d) => !d || !d.decisao)) return 'Há discrepâncias por resolver.';
  }
  for (const f of [...arr(ad.fotos), ...arr(ad.decoradas)]) if (!idValido(f && f.id)) return 'Imagem sem identificador válido.';
  return null;
}

function coerenciaDe(ad) {
  if (!arr(ad.fotos).length) return 'Não aplicável';
  const resolvidas = arr(ad.discrepancias).every((d) => d && d.decisao);
  return ad.coerenciaVerificada === true && resolvidas ? 'Validada' : 'Pendente';
}

export function splitAd(ad) {
  const extra = {};
  for (const k of Object.keys(ad)) if (!BASE.has(k)) extra[k] = ad[k];
  const sub = (o) => { const { data, ...resto } = o || {}; return resto; };
  const aud = ad.audio && typeof ad.audio === 'object' ? ad.audio : null;
  return {
    base: {
      id: ad.id, tipologia: str(ad.tipologia, 200), localizacao: str(ad.localizacao, 500), area: str(ad.area, 50), notas: str(ad.notas),
      titulo: str(ad.titulo, 500), descricao: str(ad.descricao), preco: str(ad.preco, 100), preco_nota: str(ad.precoNota, 1000),
      estado: ad.estado, revisado: !!ad.revisado, ja_publicado: !!ad.jaPublicado, coerencia: coerenciaDe(ad),
      criado_em: iso(ad.criado), atualizado_em: iso(ad.atualizado), extra,
    },
    fotos: arr(ad.fotos).map((f, i) => ({ ext_id: f.id, ordem: i, nome: str(f.nome, 300), largura: Number.isFinite(+f.w) ? Math.round(+f.w) : null, altura: Number.isFinite(+f.h) ? Math.round(+f.h) : null, dados: sub(f) })),
    decoradas: arr(ad.decoradas).map((d, i) => ({ ext_id: d.id, ordem: i, estilo: str(d.estilo, 100), origem_ext_id: d.origemId ? str(d.origemId, 40) : null, dados: sub(d) })),
    audio: aud ? { nome: str(aud.nome, 300), duracao_s: Number.isFinite(+aud.dur) ? +aud.dur : null, dados: sub(aud) } : null,
    caracteristicas: arr(ad.caracteristicas).map((c, i) => ({
      ordem: i, nome: str(c && c.nome, 300) || '—', confianca: Math.max(0, Math.min(100, Math.round(Number(c && c.confianca) || 0))),
      origem: ORIGENS.includes(c && c.origem) ? c.origem : 'manual', decisao: c && c.decisao ? str(c.decisao, 40) : null, dados: c || {} })),
    discrepancias: arr(ad.discrepancias).map((d, i) => ({ ordem: i, decisao: d && d.decisao ? str(d.decisao, 40) : null, dados: d || {} })),
    exportacoes: arr(ad.exportacoes).map((e) => ({ data: iso(e && e.data), canal: str(e && e.canal, 200) || '—', resultado: str(e && e.resultado, 500) || '—' })),
  };
}

// Reconstrói o anúncio da app. As imagens vêm sem conteúdo (data vazio) e são pedidas à parte.
export function joinAd(a, fotos, decoradas, audio, caracs, discs, exps) {
  return {
    ...(a.extra || {}),
    id: a.id, criado: new Date(a.criado_em).toISOString(), atualizado: new Date(a.atualizado_em).toISOString(),
    tipologia: a.tipologia, localizacao: a.localizacao, area: a.area, notas: a.notas, titulo: a.titulo, descricao: a.descricao,
    preco: a.preco, precoNota: a.preco_nota, estado: a.estado, revisado: a.revisado, jaPublicado: a.ja_publicado,
    fotos: fotos.map((f) => ({ ...(f.dados || {}), id: f.ext_id, nome: f.nome, w: f.largura, h: f.altura, data: '' })),
    decoradas: decoradas.map((d) => ({ ...(d.dados || {}), id: d.ext_id, estilo: d.estilo, origemId: d.origem_ext_id, data: '' })),
    audio: audio ? { ...(audio.dados || {}), nome: audio.nome, dur: audio.duracao_s == null ? null : Number(audio.duracao_s), data: '' } : null,
    caracteristicas: caracs.map((c) => ({ ...(c.dados || {}), nome: c.nome, confianca: c.confianca, origem: c.origem, decisao: c.decisao ?? undefined })),
    discrepancias: discs.map((d) => ({ ...(d.dados || {}), decisao: d.decisao ?? undefined })),
    exportacoes: exps.map((e) => ({ data: new Date(e.data).toISOString(), canal: e.canal, resultado: e.resultado })),
  };
}
