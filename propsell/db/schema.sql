-- PropSell: esquema da base de dados (Postgres / Neon)
-- Modelo do Lab 10 (6 classes) + Utilizador, Trial, Sessão e registo de uso de IA.
-- Os limites (20 fotografias, estados válidos, 5 min / 30 MB de áudio) vivem aqui como restrições,
-- a par das validações da app (DC/RI do Lab 10).

-- ---------- Conta, trial e sessão ----------
create table utilizador (
  id            uuid primary key default gen_random_uuid(),
  email         text,
  primeiro_nome text,
  ultimo_nome   text,
  username      text,
  telefone      text,
  password_hash text,
  tipo          text not null default 'trial' check (tipo in ('trial','conta')),
  estado        text not null default 'Ativo' check (estado in ('Ativo','Eliminado')),
  criado_em     timestamptz not null default now(),
  constraint conta_tem_credenciais check (tipo = 'trial' or (email is not null and password_hash is not null))
);
create unique index utilizador_email_uq on utilizador (lower(email)) where email is not null;
create unique index utilizador_username_uq on utilizador (lower(username)) where username is not null;

create table trial (
  utilizador_id uuid primary key references utilizador(id) on delete cascade,
  estado        text not null default 'Ativo' check (estado in ('Ativo','Esgotado','Convertido')),
  inicio        timestamptz not null default now(),
  expira_em     timestamptz not null,
  geracoes_max  int not null default 5 check (geracoes_max >= 0),
  ip_hash       text
);
create index trial_ip_idx on trial (ip_hash, inicio);

create table sessao (
  token_hash    text primary key,           -- SHA-256 do token; o token em si nunca é guardado
  utilizador_id uuid not null references utilizador(id) on delete cascade,
  criada_em     timestamptz not null default now(),
  expira_em     timestamptz not null
);
create index sessao_utilizador_idx on sessao (utilizador_id);

create table tentativa_login (
  id        bigserial primary key,
  chave     text not null,                  -- hash do email ou do IP
  criada_em timestamptz not null default now()
);
create index tentativa_login_idx on tentativa_login (chave, criada_em);

-- ---------- Modelo do Lab 10 ----------
create table anuncio (
  id             text primary key,           -- gerado pela app
  utilizador_id  uuid not null references utilizador(id) on delete cascade,
  tipologia      text not null default '',
  localizacao    text not null default '',
  area           text not null default '',
  notas          text not null default '',
  titulo         text not null default '',
  descricao      text not null default '',
  preco          text not null default '',
  preco_nota     text not null default '',
  estado         text not null default 'Rascunho' check (estado in ('Rascunho','Concluído','Publicado')),
  revisado       boolean not null default false,
  ja_publicado   boolean not null default false,
  coerencia      text check (coerencia in ('Validada','Pendente','Não aplicável')),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  extra          jsonb not null default '{}'::jsonb   -- restante estado da app (staging, dados legais, canais...)
);
create index anuncio_utilizador_idx on anuncio (utilizador_id, atualizado_em desc);

create table fotografia (
  id         bigserial primary key,
  anuncio_id text not null references anuncio(id) on delete cascade,
  ext_id     text not null,                  -- id atribuído pela app
  ordem      int  not null,
  nome       text not null default '',
  largura    int,
  altura     int,
  conteudo   text not null default '',       -- imagem reduzida (data URL); vazio até ser enviada
  dados      jsonb not null default '{}'::jsonb,
  unique (anuncio_id, ordem),
  unique (anuncio_id, ext_id)
);

-- Imagens decoradas (Virtual Staging): máximo de 20 por anúncio
create table imagem_decorada (
  id            bigserial primary key,
  anuncio_id    text not null references anuncio(id) on delete cascade,
  ext_id        text not null,
  ordem         int  not null,
  estilo        text not null default '',
  origem_ext_id text,
  conteudo      text not null default '',
  dados         jsonb not null default '{}'::jsonb,
  unique (anuncio_id, ext_id)
);

create table nota_audio (
  anuncio_id    text primary key references anuncio(id) on delete cascade,  -- no máximo uma por anúncio
  nome          text not null default '',
  duracao_s     numeric check (duracao_s is null or duracao_s <= 300),
  tamanho_bytes bigint  check (tamanho_bytes is null or tamanho_bytes <= 31457280),
  conteudo      text,
  dados         jsonb not null default '{}'::jsonb
);

create table caracteristica (
  id         bigserial primary key,
  anuncio_id text not null references anuncio(id) on delete cascade,
  ordem      int  not null,
  nome       text not null,
  confianca  int  not null check (confianca between 0 and 100),
  origem     text not null check (origem in ('ia','editada','manual')),
  decisao    text,
  dados      jsonb not null default '{}'::jsonb
);
create index caracteristica_anuncio_idx on caracteristica (anuncio_id);

create table discrepancia (
  id         bigserial primary key,
  anuncio_id text not null references anuncio(id) on delete cascade,
  ordem      int  not null,
  decisao    text,
  dados      jsonb not null default '{}'::jsonb
);
create index discrepancia_anuncio_idx on discrepancia (anuncio_id);

create table exportacao_canal (
  id         bigserial primary key,
  anuncio_id text not null references anuncio(id) on delete cascade,
  data       timestamptz not null default now(),
  canal      text not null,
  resultado  text not null
);
create index exportacao_anuncio_idx on exportacao_canal (anuncio_id);

-- RI: máximo de 20 fotografias por anúncio
create function limite_fotografias() returns trigger language plpgsql as $$
begin
  if (select count(*) from fotografia where anuncio_id = new.anuncio_id) >= 20 then
    raise exception 'Limite de 20 fotografias por anúncio atingido';
  end if;
  return new;
end $$;
create trigger fotografia_limite before insert on fotografia
  for each row execute function limite_fotografias();

create function limite_decoradas() returns trigger language plpgsql as $$
begin
  if (select count(*) from imagem_decorada where anuncio_id = new.anuncio_id) >= 20 then
    raise exception 'Limite de 20 imagens decoradas por anúncio atingido';
  end if;
  return new;
end $$;
create trigger decorada_limite before insert on imagem_decorada
  for each row execute function limite_decoradas();

-- ---------- Uso de IA (quotas aplicadas no servidor, SEG-04) ----------
create table uso_ia (
  id            bigserial primary key,
  utilizador_id uuid not null references utilizador(id) on delete cascade,
  anuncio_id    text,                         -- sem FK: o registo de uso sobrevive ao apagar do anúncio
  tipo          text not null,
  criado_em     timestamptz not null default now()
);
create index uso_ia_dia_idx on uso_ia (utilizador_id, criado_em);
create index uso_ia_anuncio_idx on uso_ia (utilizador_id, anuncio_id, tipo);

-- ---------------------------------------------------------------------------
-- Antipersonas (Lab 11): registo de ações (QUA-02, R-06) e deteção de fotografias repetidas
-- ---------------------------------------------------------------------------
create table if not exists registo_acao (
  id           bigserial primary key,
  utilizador_id uuid references utilizador(id) on delete set null,
  anuncio_id   text,
  acao         text not null,
  detalhe      jsonb not null default '{}'::jsonb,
  criado_em    timestamptz not null default now()
);
create index if not exists registo_acao_util_idx on registo_acao (utilizador_id, criado_em desc);
create index if not exists registo_acao_acao_idx on registo_acao (acao, criado_em desc);

alter table fotografia add column if not exists sha256 text;
create index if not exists fotografia_sha256_idx on fotografia (sha256) where sha256 is not null;
