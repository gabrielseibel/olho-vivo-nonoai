-- =============================================================================
-- Olho Vivo Gaurama — schema Supabase / PostgreSQL 15+
-- Prefeitura Municipal de Gaurama/RS · IBGE 4308706
--
-- Fontes:
--   sys523 (API da prefeitura): consultar-empenhos, consultar-licitacoes
--   TCE-RS (dados abertos SIAPC): datas, credor, liquidação e pagamento
--   BrasilAPI (CNPJ): razão social, data de abertura, CNAE
--
-- Escrita: só a rotina de ingestão (service_role, ignora RLS).
-- Leitura: pública (anon) via views e views materializadas.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm  with schema extensions;
create extension if not exists unaccent with schema extensions;

-- unaccent() não é IMMUTABLE; este wrapper permite usá-lo em índices e colunas geradas.
create or replace function public.f_unaccent(text)
returns text
language sql immutable parallel safe strict
as $$ select extensions.unaccent('extensions.unaccent'::regdictionary, $1) $$;

-- Busca em português que ignora acentos ("merenda" acha "MERENDA", "combustivel" acha "combustível").
do $$
begin
  if not exists (select 1 from pg_ts_config where cfgname = 'pt_unaccent') then
    create text search configuration public.pt_unaccent (copy = pg_catalog.portuguese);
    alter text search configuration public.pt_unaccent
      alter mapping for hword, hword_part, word
      with extensions.unaccent, portuguese_stem;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'categoria_gasto') then
    create type public.categoria_gasto as enum
      ('obras','saude','educacao','eventos','combustivel','diarias','folha','outros');
  end if;
  if not exists (select 1 from pg_type where typname = 'tipo_credor') then
    create type public.tipo_credor as enum ('PJ','PF','ORGAO','FOLHA');
  end if;
  if not exists (select 1 from pg_type where typname = 'severidade_alerta') then
    create type public.severidade_alerta as enum ('info','atencao');
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Parâmetros (limites legais, população, etc.) — versionados por ano
-- -----------------------------------------------------------------------------
create table if not exists public.parametros (
  chave       text not null,
  ano         int  not null,
  valor       jsonb not null,
  fonte       text,
  primary key (chave, ano)
);

insert into public.parametros (chave, ano, valor, fonte) values
  ('populacao', 2026, '{"habitantes": 5665, "referencia": "Censo 2022"}', 'IBGE Censo 2022'),
  ('limite_dispensa', 2026, '{"obras_engenharia": 130984.20, "compras_servicos": 65492.11}', 'Decreto 12.807/2025 (Lei 14.133, art. 75, I e II)'),
  ('limite_dispensa', 2025, '{"obras_engenharia": 125451.15, "compras_servicos": 62725.59}', 'Decreto 12.343/2024 (Lei 14.133, art. 75, I e II)')
on conflict (chave, ano) do nothing;

-- -----------------------------------------------------------------------------
-- Fornecedores (quem recebeu)
-- -----------------------------------------------------------------------------
create table if not exists public.fornecedores (
  id                  bigint generated always as identity primary key,   -- id público
  cpf_cnpj            text not null unique check (cpf_cnpj ~ '^[0-9]{11}$|^[0-9]{14}$|^FOLHA$'), -- privado p/ PF
  tipo                public.tipo_credor not null,
  documento           text generated always as (                         -- o que o público vê
    case
      when tipo = 'PJ' then substr(cpf_cnpj,1,2)||'.'||substr(cpf_cnpj,3,3)||'.'||substr(cpf_cnpj,6,3)||'/'||substr(cpf_cnpj,9,4)||'-'||substr(cpf_cnpj,13,2)
      when tipo = 'PF' then '***.'||substr(cpf_cnpj,4,3)||'.'||substr(cpf_cnpj,7,3)||'-**'
      else null
    end
  ) stored,
  nome                text not null,
  nome_fantasia       text,
  data_abertura       date,               -- BrasilAPI: data_inicio_atividade
  cnae_principal      text,
  municipio           text,
  uf                  char(2),
  situacao_cadastral  text,
  enriquecido_em      timestamptz,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  busca               tsvector generated always as (
    to_tsvector('public.pt_unaccent'::regconfig,
      coalesce(nome,'') || ' ' || coalesce(nome_fantasia,'') || ' ' || case when tipo = 'PJ' then cpf_cnpj else '' end)
  ) stored
);
create index if not exists fornecedores_busca_idx on public.fornecedores using gin (busca);
create index if not exists fornecedores_nome_trgm_idx
  on public.fornecedores using gin (public.f_unaccent(lower(nome)) extensions.gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- Licitações (inclui dispensas e inexigibilidades) — sys523 consultar-licitacoes
-- -----------------------------------------------------------------------------
create table if not exists public.licitacoes (
  id                  bigint generated always as identity primary key,
  entidade            int  not null,
  ano                 int  not null,
  numero_licitacao    int  not null,
  modalidade          text not null,      -- texto como vem da API ("Pregão Eletrônico", "Dispensa Exceto Pequeno Valor"...)
  numero_modalidade   int,
  situacao            text,
  abertura            date,
  homologacao         date,
  prazo_inicial       date,
  prazo_final         date,
  valor_estimado      numeric(16,4),
  valor_homologado    numeric(16,4),
  objetivo            text,               -- original
  objetivo_limpo      text,               -- tradução cidadã
  sem_licitacao       boolean generated always as (
    modalidade ~* '(dispensa|inexigib|dispensável|dispensavel)'
  ) stored,
  raw                 jsonb not null,
  sincronizado_em     timestamptz not null default now(),
  busca               tsvector generated always as (
    to_tsvector('public.pt_unaccent'::regconfig,
      coalesce(objetivo_limpo, objetivo, '') || ' ' || modalidade)
  ) stored,
  unique (entidade, ano, numero_licitacao)
);
create index if not exists licitacoes_ano_idx on public.licitacoes (ano, homologacao desc);
create index if not exists licitacoes_sem_licitacao_idx on public.licitacoes (ano) where sem_licitacao;
create index if not exists licitacoes_busca_idx on public.licitacoes using gin (busca);

create table if not exists public.licitacao_itens (
  licitacao_id            bigint not null references public.licitacoes(id) on delete cascade,
  codigo                  int    not null,
  descricao               text   not null,
  descricao_completa      text,
  item_normalizado        text,           -- chave p/ comparar preço (ex.: "oleo diesel s10")
  quantidade              numeric(16,4),
  unidade                 text,
  valor_unitario          numeric(16,4),
  valor_total             numeric(16,4),
  primary key (licitacao_id, codigo)
);
create index if not exists licitacao_itens_item_idx on public.licitacao_itens (item_normalizado);

-- -----------------------------------------------------------------------------
-- Empenhos (cada gasto) — chave natural (entidade, ano, numero)
-- -----------------------------------------------------------------------------
create table if not exists public.empenhos (
  id                    bigint generated always as identity primary key,
  entidade              int  not null,
  ano                   int  not null,
  numero                int  not null,
  data_empenho          date,                         -- TCE-RS
  cpf_cnpj              text,                         -- como veio da API (privado)
  fornecedor_id         bigint references public.fornecedores(id),
  credor_nome           text,
  descricao_original    text not null,                -- sys523 "descricao"
  descricao             text not null,                -- limpa / legível
  fonte_recurso         text,                         -- sys523 "fonteRecurso"
  secretaria            text,                         -- TCE-RS unidade orçamentária
  elemento_despesa      text,                         -- ex.: 3.3.90.30
  categoria             public.categoria_gasto not null default 'outros',
  modalidade            text,
  numero_licitacao      int,
  licitacao_id          bigint references public.licitacoes(id),
  sem_licitacao         boolean not null default false,
  valor_empenhado       numeric(16,2) not null check (valor_empenhado >= 0),
  valor_liquidado       numeric(16,2) not null default 0,
  valor_pago            numeric(16,2) not null default 0,
  data_ultimo_pagamento date,
  status                text generated always as (
    case
      when valor_pago > 0 and valor_pago >= valor_empenhado then 'pago'
      when valor_liquidado > 0 then 'entregue'
      else 'reservado'
    end
  ) stored,
  origem                text[] not null default '{sys523}',
  raw                   jsonb not null,
  sincronizado_em       timestamptz not null default now(),
  busca                 tsvector generated always as (
    setweight(to_tsvector('public.pt_unaccent'::regconfig, coalesce(descricao,'')), 'A') ||
    setweight(to_tsvector('public.pt_unaccent'::regconfig, coalesce(credor_nome,'')), 'B') ||
    setweight(to_tsvector('public.pt_unaccent'::regconfig, coalesce(secretaria,'') || ' ' || coalesce(modalidade,'')), 'C')
  ) stored,
  unique (entidade, ano, numero)
);
create index if not exists empenhos_feed_idx      on public.empenhos (ano, data_empenho desc, numero desc);
create index if not exists empenhos_fornecedor_idx on public.empenhos (fornecedor_id, data_empenho);
create index if not exists empenhos_categoria_idx on public.empenhos (ano, categoria);
create index if not exists empenhos_semlic_idx    on public.empenhos (ano, data_empenho desc) where sem_licitacao;
create index if not exists empenhos_valor_idx     on public.empenhos (ano, valor_empenhado desc);
create index if not exists empenhos_busca_idx     on public.empenhos using gin (busca);
create index if not exists empenhos_desc_trgm_idx
  on public.empenhos using gin (public.f_unaccent(lower(descricao)) extensions.gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- Contratos e aditivos (TCE-RS LicitaCon)
-- -----------------------------------------------------------------------------
create table if not exists public.contratos (
  id                bigint generated always as identity primary key,
  ano               int  not null,
  numero            text not null,
  fornecedor_id     bigint references public.fornecedores(id),
  objeto            text,
  valor_inicial     numeric(16,2) not null,
  data_assinatura   date,
  licitacao_id      bigint references public.licitacoes(id),
  raw               jsonb,
  unique (ano, numero)
);

create table if not exists public.aditivos (
  contrato_id   bigint not null references public.contratos(id) on delete cascade,
  numero        int    not null,
  data          date,
  tipo          text   not null check (tipo in ('valor','prazo','valor_prazo','supressao')),
  valor         numeric(16,2) not null default 0,   -- positivo = acréscimo; negativo = supressão
  justificativa text,
  primary key (contrato_id, numero)
);

-- -----------------------------------------------------------------------------
-- Diárias de viagem (portal sys523 /publico/diarias.xhtml — exportação)
-- -----------------------------------------------------------------------------
create table if not exists public.diarias (
  id              bigint generated always as identity primary key,
  ano             int  not null,
  data_saida      date not null,
  data_retorno    date,
  servidor_nome   text,
  cargo           text,
  secretaria      text,
  destino         text not null,
  motivo          text,
  quantidade      numeric(5,1) not null default 1,
  valor_unitario  numeric(12,2),
  valor_total     numeric(12,2) not null,
  empenho_id      bigint references public.empenhos(id),
  chave           text not null unique,              -- hash da linha p/ upsert idempotente
  raw             jsonb
);
create index if not exists diarias_ano_idx on public.diarias (ano, data_saida desc);

-- -----------------------------------------------------------------------------
-- Alertas automáticos (indicadores objetivos, nunca acusações)
-- -----------------------------------------------------------------------------
create table if not exists public.alertas_auditoria (
  id               bigint generated always as identity primary key,
  chave            text not null unique,              -- dedupe: regra + escopo
  regra            text not null check (regra in (
                     'sem_licitacao_alto_valor','compras_seguidas','empresa_recente',
                     'aditivos_valor','preco_unitario','concentracao')),
  severidade       public.severidade_alerta not null default 'info',
  ano              int not null,
  titulo           text not null,                     -- etiqueta neutra: "Várias compras seguidas"
  resumo           text not null,                     -- 1 frase com números
  explicacao       text,                              -- por que isso aparece / ressalvas
  valor_referencia numeric(16,2),
  fornecedor_id    bigint references public.fornecedores(id),
  empenho_ids      bigint[] not null default '{}',
  licitacao_id     bigint references public.licitacoes(id),
  contrato_id      bigint references public.contratos(id),
  evidencias       jsonb not null default '{}',
  status           text not null default 'ativo' check (status in ('ativo','descartado')),
  detectado_em     timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists alertas_ano_idx on public.alertas_auditoria (ano, severidade, detectado_em desc) where status = 'ativo';
create index if not exists alertas_fornecedor_idx on public.alertas_auditoria (fornecedor_id);

-- -----------------------------------------------------------------------------
-- Log de sincronização
-- -----------------------------------------------------------------------------
create table if not exists public.sync_runs (
  id            bigint generated always as identity primary key,
  fonte         text not null,
  ano           int,
  iniciado_em   timestamptz not null default now(),
  finalizado_em timestamptz,
  status        text not null default 'rodando' check (status in ('rodando','ok','erro')),
  registros     int,
  erro          text
);

-- =============================================================================
-- Leitura pública
-- =============================================================================

-- Feed do extrato: mascara CPF de pessoa física (LGPD) e expõe só o necessário.
create or replace view public.v_gastos as
select
  e.id,
  e.entidade, e.ano, e.numero,
  e.data_empenho,
  f.documento,
  e.fornecedor_id,
  coalesce(f.nome, e.credor_nome, 'Não informado') as quem_recebeu,
  f.tipo                                           as tipo_credor,
  e.descricao,
  e.secretaria,
  e.categoria,
  e.modalidade,
  e.sem_licitacao,
  e.licitacao_id,
  e.valor_empenhado  as reservado,
  e.valor_liquidado  as entregue,
  e.valor_pago       as transferido,
  e.status,
  e.fonte_recurso,
  e.busca
from public.empenhos e
left join public.fornecedores f on f.id = e.fornecedor_id;

-- Busca do extrato: frase em português + parcial ("asfal" acha "asfalto").
create or replace function public.buscar_gastos(
  termo       text default null,
  p_ano       int  default extract(year from now())::int,
  so_sem_licitacao boolean default false,
  valor_minimo numeric default 0,
  desde       date default null,
  limite      int  default 40,
  deslocamento int default 0
) returns setof public.v_gastos
language sql stable
as $$
  select g.*
  from public.v_gastos g
  where g.ano = p_ano
    and (not so_sem_licitacao or g.sem_licitacao)
    and g.reservado >= coalesce(valor_minimo, 0)
    and (desde is null or g.data_empenho >= desde)
    and (
      termo is null or btrim(termo) = ''
      or g.busca @@ websearch_to_tsquery('public.pt_unaccent'::regconfig, termo)
      or public.f_unaccent(lower(g.descricao)) like '%' || public.f_unaccent(lower(btrim(termo))) || '%'
      or public.f_unaccent(lower(g.quem_recebeu)) like '%' || public.f_unaccent(lower(btrim(termo))) || '%'
      -- "combustivel" acha a categoria e também "combustíveis" (similaridade de palavra, tolera erro de digitação)
      or g.categoria::text = public.f_unaccent(lower(btrim(termo)))
      or extensions.word_similarity(public.f_unaccent(lower(btrim(termo))), public.f_unaccent(lower(g.descricao))) >= 0.6
    )
  order by g.data_empenho desc nulls last, g.numero desc
  limit least(limite, 200) offset deslocamento;
$$;

-- -----------------------------------------------------------------------------
-- Views materializadas para os cards (atualizadas ao fim de cada ingestão)
-- -----------------------------------------------------------------------------
create materialized view if not exists public.mv_resumo_anual as
select
  e.ano,
  sum(e.valor_empenhado)                                         as total_reservado,
  sum(e.valor_liquidado)                                         as total_entregue,
  sum(e.valor_pago)                                              as total_transferido,
  count(*)                                                       as qtd_gastos,
  sum(e.valor_empenhado) filter (where e.sem_licitacao)          as sem_licitacao_valor,
  count(*) filter (where e.sem_licitacao)                        as sem_licitacao_qtd,
  round(sum(e.valor_empenhado) / nullif((p.valor->>'habitantes')::numeric, 0), 2) as por_habitante,
  max(e.data_empenho)                                            as ultimo_gasto,
  max(e.sincronizado_em)                                         as atualizado_em
from public.empenhos e
left join lateral (
  select valor from public.parametros
  where chave = 'populacao' and ano <= e.ano
  order by ano desc limit 1
) p on true
group by e.ano, p.valor
with no data;
create unique index if not exists mv_resumo_anual_pk on public.mv_resumo_anual (ano);

create materialized view if not exists public.mv_gasto_mensal as
select ano,
       extract(month from data_empenho)::int as mes,
       categoria,
       sum(valor_empenhado) as reservado,
       sum(valor_pago)      as transferido,
       count(*)             as qtd
from public.empenhos
where data_empenho is not null
group by ano, extract(month from data_empenho), categoria
with no data;
create unique index if not exists mv_gasto_mensal_pk on public.mv_gasto_mensal (ano, mes, categoria);

create materialized view if not exists public.mv_gasto_categoria as
select ano, categoria,
       sum(valor_empenhado) as reservado,
       round(100 * sum(valor_empenhado) / nullif(sum(sum(valor_empenhado)) over (partition by ano), 0), 1) as pct,
       count(*) as qtd
from public.empenhos
group by ano, categoria
with no data;
create unique index if not exists mv_gasto_categoria_pk on public.mv_gasto_categoria (ano, categoria);

-- Ranking: só empresas/pessoas que vendem ao município (folha fica de fora).
create materialized view if not exists public.mv_ranking_fornecedores as
select
  e.ano,
  f.id as fornecedor_id,
  f.documento,
  f.nome,
  f.tipo,
  f.data_abertura,
  sum(e.valor_empenhado)                                  as total_reservado,
  sum(e.valor_pago)                                       as total_transferido,
  count(*)                                                as qtd_gastos,
  sum(e.valor_empenhado) filter (where e.sem_licitacao)   as sem_licitacao_valor,
  min(e.data_empenho)                                     as primeira_compra,
  max(e.data_empenho)                                     as ultima_compra,
  array_agg(distinct e.categoria)                         as categorias,
  rank() over (partition by e.ano order by sum(e.valor_empenhado) desc) as posicao
from public.empenhos e
join public.fornecedores f on f.id = e.fornecedor_id
where f.tipo in ('PJ','PF')
group by e.ano, f.id, f.documento, f.nome, f.tipo, f.data_abertura
with no data;
create unique index if not exists mv_ranking_fornecedores_pk on public.mv_ranking_fornecedores (ano, fornecedor_id);

-- Preço unitário por item ao longo das compras (comparador do Radar).
create materialized view if not exists public.mv_precos_unitarios as
select
  i.item_normalizado,
  min(i.unidade)                                                     as unidade,
  l.ano,
  count(*)                                                           as compras,
  percentile_cont(0.5) within group (order by i.valor_unitario)      as mediana,
  min(i.valor_unitario)                                              as minimo,
  max(i.valor_unitario)                                              as maximo
from public.licitacao_itens i
join public.licitacoes l on l.id = i.licitacao_id
where i.item_normalizado is not null and i.valor_unitario > 0
group by i.item_normalizado, l.ano
with no data;
create unique index if not exists mv_precos_unitarios_pk on public.mv_precos_unitarios (item_normalizado, ano);

create or replace function public.atualizar_paineis()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- CONCURRENTLY exige a MV já populada; na 1ª vez faz refresh normal.
  if exists (select 1 from pg_matviews where matviewname = 'mv_resumo_anual' and ispopulated) then
    refresh materialized view concurrently public.mv_resumo_anual;
    refresh materialized view concurrently public.mv_gasto_mensal;
    refresh materialized view concurrently public.mv_gasto_categoria;
    refresh materialized view concurrently public.mv_ranking_fornecedores;
    refresh materialized view concurrently public.mv_precos_unitarios;
  else
    refresh materialized view public.mv_resumo_anual;
    refresh materialized view public.mv_gasto_mensal;
    refresh materialized view public.mv_gasto_categoria;
    refresh materialized view public.mv_ranking_fornecedores;
    refresh materialized view public.mv_precos_unitarios;
  end if;
end $$;

-- =============================================================================
-- Segurança: leitura pública, escrita só pelo service_role (ingestão)
-- =============================================================================
alter table public.parametros        enable row level security;
alter table public.fornecedores      enable row level security;
alter table public.licitacoes        enable row level security;
alter table public.licitacao_itens   enable row level security;
alter table public.empenhos          enable row level security;
alter table public.contratos         enable row level security;
alter table public.aditivos          enable row level security;
alter table public.diarias           enable row level security;
alter table public.alertas_auditoria enable row level security;
alter table public.sync_runs         enable row level security;

do $$
declare t text;
begin
  foreach t in array array['parametros','fornecedores','licitacoes','licitacao_itens','empenhos',
                           'contratos','aditivos','diarias','alertas_auditoria']
  loop
    execute format('drop policy if exists leitura_publica on public.%I', t);
    execute format('create policy leitura_publica on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- As colunas raw (JSON bruto) ficam fora do alcance público por padrão.
-- CPF de pessoa física nunca sai do banco: só "documento" (mascarado) é público.
revoke select on public.empenhos, public.licitacoes, public.fornecedores from anon, authenticated;
grant select (id, tipo, documento, nome, nome_fantasia, data_abertura, cnae_principal, municipio, uf,
              situacao_cadastral, busca)
  on public.fornecedores to anon, authenticated;
grant select (id, entidade, ano, numero, data_empenho, fornecedor_id, credor_nome, descricao, fonte_recurso,
              secretaria, elemento_despesa, categoria, modalidade, numero_licitacao, licitacao_id,
              sem_licitacao, valor_empenhado, valor_liquidado, valor_pago, data_ultimo_pagamento,
              status, sincronizado_em, busca)
  on public.empenhos to anon, authenticated;
grant select (id, entidade, ano, numero_licitacao, modalidade, numero_modalidade, situacao, abertura,
              homologacao, prazo_inicial, prazo_final, valor_estimado, valor_homologado, objetivo,
              objetivo_limpo, sem_licitacao, sincronizado_em, busca)
  on public.licitacoes to anon, authenticated;

-- Supabase já concede isso; fica explícito para outros Postgres.
grant usage on schema extensions to anon, authenticated;

grant select on public.v_gastos, public.mv_resumo_anual, public.mv_gasto_mensal, public.mv_gasto_categoria,
                public.mv_ranking_fornecedores, public.mv_precos_unitarios
  to anon, authenticated;
grant execute on function public.buscar_gastos(text, int, boolean, numeric, date, int, int) to anon, authenticated;
revoke execute on function public.atualizar_paineis() from public, anon, authenticated;
