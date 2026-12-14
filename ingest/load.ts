// Grava o Bundle no Postgres/Supabase de forma idempotente (upsert por chave natural).
// Funciona com qualquer cliente que tenha .query(sql, params) — pg.Client ou PGlite (testes).

import type { Bundle } from './types';

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

async function emLotes<T>(db: Queryable, linhas: T[], cols: string[], montar: (l: T) => unknown[], sqlFn: (values: string) => string, tamanho = 200) {
  for (let i = 0; i < linhas.length; i += tamanho) {
    const lote = linhas.slice(i, i + tamanho);
    const params: unknown[] = [];
    const values = lote
      .map((l) => {
        const vals = montar(l);
        const ph = vals.map((v) => {
          params.push(v);
          return `$${params.length}`;
        });
        return `(${ph.join(',')})`;
      })
      .join(',');
    if (cols.length) await db.query(sqlFn(values), params);
  }
}

export async function gravarBundle(db: Queryable, b: Bundle): Promise<{ empenhos: number; alertas: number }> {
  await db.query('begin');
  try {
    // fornecedores
    await emLotes(db, b.fornecedores, ['x'],
      (f) => [f.cpfCnpj, f.tipo, f.nome, f.nomeFantasia, f.dataAbertura, f.cnae, f.municipio, f.uf, f.situacao],
      (v) => `insert into public.fornecedores (cpf_cnpj, tipo, nome, nome_fantasia, data_abertura, cnae_principal, municipio, uf, situacao_cadastral)
              values ${v}
              on conflict (cpf_cnpj) do update set tipo = excluded.tipo, nome = excluded.nome, nome_fantasia = excluded.nome_fantasia,
                data_abertura = coalesce(excluded.data_abertura, fornecedores.data_abertura), cnae_principal = coalesce(excluded.cnae_principal, fornecedores.cnae_principal),
                municipio = coalesce(excluded.municipio, fornecedores.municipio), uf = coalesce(excluded.uf, fornecedores.uf),
                situacao_cadastral = coalesce(excluded.situacao_cadastral, fornecedores.situacao_cadastral),
                enriquecido_em = case when excluded.data_abertura is not null then now() else fornecedores.enriquecido_em end,
                atualizado_em = now()`);
    const fornId = new Map((await db.query<{ id: number; cpf_cnpj: string }>('select id, cpf_cnpj from public.fornecedores')).rows.map((r) => [r.cpf_cnpj, Number(r.id)]));

    // licitações + itens
    await emLotes(db, b.licitacoes, ['x'],
      (l) => [l.entidade, l.ano, l.numero, l.modalidade, l.numeroModalidade, l.situacao, l.abertura, l.homologacao, l.prazoInicial, l.prazoFinal,
        l.valorEstimado, l.valorHomologado, l.objetivo, l.objetivoLimpo, JSON.stringify(l.raw)],
      (v) => `insert into public.licitacoes (entidade, ano, numero_licitacao, modalidade, numero_modalidade, situacao, abertura, homologacao,
                prazo_inicial, prazo_final, valor_estimado, valor_homologado, objetivo, objetivo_limpo, raw)
              values ${v}
              on conflict (entidade, ano, numero_licitacao) do update set modalidade = excluded.modalidade, numero_modalidade = excluded.numero_modalidade,
                situacao = excluded.situacao, abertura = excluded.abertura, homologacao = excluded.homologacao, prazo_inicial = excluded.prazo_inicial,
                prazo_final = excluded.prazo_final, valor_estimado = excluded.valor_estimado, valor_homologado = excluded.valor_homologado,
                objetivo = excluded.objetivo, objetivo_limpo = excluded.objetivo_limpo, raw = excluded.raw, sincronizado_em = now()`);
    const licId = new Map((await db.query<{ id: number; entidade: number; ano: number; numero_licitacao: number }>(
      'select id, entidade, ano, numero_licitacao from public.licitacoes')).rows.map((r) => [`${r.entidade}-${r.ano}-${r.numero_licitacao}`, Number(r.id)]));
    const itens = b.licitacoes.flatMap((l) => l.itens.map((i) => ({ lid: licId.get(l.key)!, ...i })));
    if (itens.length) {
      await db.query(`delete from public.licitacao_itens where licitacao_id = any($1::bigint[])`, [[...new Set(itens.map((i) => i.lid))]]);
      await emLotes(db, itens, ['x'],
        (i) => [i.lid, i.codigo, i.descricao, i.descricaoCompleta, i.itemNormalizado, i.quantidade, i.unidade, i.valorUnitario, i.valorTotal],
        (v) => `insert into public.licitacao_itens (licitacao_id, codigo, descricao, descricao_completa, item_normalizado, quantidade, unidade, valor_unitario, valor_total) values ${v}`);
    }

    // empenhos
    await emLotes(db, b.empenhos, ['x'],
      (e) => [e.entidade, e.ano, e.numero, e.dataEmpenho, e.cpfCnpj === 'FOLHA' ? null : e.cpfCnpj, e.cpfCnpj ? fornId.get(e.cpfCnpj) ?? null : null,
        e.credorNome, e.descricaoOriginal, e.descricao, e.fonteRecurso, e.secretaria, e.elemento, e.categoria, e.modalidade, e.numeroLicitacao,
        e.licitacaoKey ? licId.get(e.licitacaoKey) ?? null : null, e.semLicitacao, e.valorEmpenhado, e.valorLiquidado, e.valorPago,
        e.dataUltimoPagamento, `{${e.origem.join(',')}}`, JSON.stringify(e.raw)],
      (v) => `insert into public.empenhos (entidade, ano, numero, data_empenho, cpf_cnpj, fornecedor_id, credor_nome, descricao_original, descricao,
                fonte_recurso, secretaria, elemento_despesa, categoria, modalidade, numero_licitacao, licitacao_id, sem_licitacao,
                valor_empenhado, valor_liquidado, valor_pago, data_ultimo_pagamento, origem, raw)
              values ${v}
              on conflict (entidade, ano, numero) do update set data_empenho = coalesce(excluded.data_empenho, empenhos.data_empenho),
                cpf_cnpj = excluded.cpf_cnpj, fornecedor_id = excluded.fornecedor_id, credor_nome = excluded.credor_nome,
                descricao_original = excluded.descricao_original, descricao = excluded.descricao, fonte_recurso = excluded.fonte_recurso,
                secretaria = coalesce(excluded.secretaria, empenhos.secretaria), elemento_despesa = coalesce(excluded.elemento_despesa, empenhos.elemento_despesa),
                categoria = excluded.categoria, modalidade = coalesce(excluded.modalidade, empenhos.modalidade),
                numero_licitacao = coalesce(excluded.numero_licitacao, empenhos.numero_licitacao), licitacao_id = coalesce(excluded.licitacao_id, empenhos.licitacao_id),
                sem_licitacao = excluded.sem_licitacao, valor_empenhado = excluded.valor_empenhado,
                valor_liquidado = greatest(excluded.valor_liquidado, empenhos.valor_liquidado), valor_pago = greatest(excluded.valor_pago, empenhos.valor_pago),
                data_ultimo_pagamento = coalesce(excluded.data_ultimo_pagamento, empenhos.data_ultimo_pagamento),
                origem = excluded.origem, raw = excluded.raw, sincronizado_em = now()`);
    const empId = new Map((await db.query<{ id: number; ano: number; numero: number }>('select id, ano, numero from public.empenhos where ano = $1', [b.ano]))
      .rows.map((r) => [`${r.ano}-${r.numero}`, Number(r.id)]));

    // contratos + aditivos
    for (const c of b.contratos) {
      const { rows } = await db.query<{ id: number }>(
        `insert into public.contratos (ano, numero, fornecedor_id, objeto, valor_inicial, data_assinatura, licitacao_id, raw)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (ano, numero) do update set fornecedor_id = excluded.fornecedor_id, objeto = excluded.objeto, valor_inicial = excluded.valor_inicial,
           data_assinatura = excluded.data_assinatura, licitacao_id = excluded.licitacao_id, raw = excluded.raw
         returning id`,
        [c.ano, c.numero, fornId.get(c.cpfCnpj) ?? null, c.objeto, c.valorInicial, c.dataAssinatura, c.licitacaoKey ? licId.get(c.licitacaoKey) ?? null : null, JSON.stringify(c)]);
      for (const a of c.aditivos) {
        await db.query(
          `insert into public.aditivos (contrato_id, numero, data, tipo, valor, justificativa) values ($1,$2,$3,$4,$5,$6)
           on conflict (contrato_id, numero) do update set data = excluded.data, tipo = excluded.tipo, valor = excluded.valor, justificativa = excluded.justificativa`,
          [rows[0].id, a.numero, a.data, a.tipo, a.valor, a.justificativa ?? null]);
      }
    }
    const contratoId = new Map((await db.query<{ id: number; ano: number; numero: string }>('select id, ano, numero from public.contratos')).rows.map((r) => [`${r.ano}-${r.numero}`, Number(r.id)]));

    // diárias
    await emLotes(db, b.diarias, ['x'],
      (d) => [d.ano, d.dataSaida, d.dataRetorno, d.servidor, d.cargo, d.secretaria, d.destino, d.motivo, d.quantidade, d.valorUnitario, d.valorTotal,
        d.numeroEmpenho ? empId.get(`${d.ano}-${d.numeroEmpenho}`) ?? null : null, d.chave, JSON.stringify(d)],
      (v) => `insert into public.diarias (ano, data_saida, data_retorno, servidor_nome, cargo, secretaria, destino, motivo, quantidade, valor_unitario,
                valor_total, empenho_id, chave, raw)
              values ${v}
              on conflict (chave) do update set empenho_id = excluded.empenho_id, raw = excluded.raw`);

    // alertas: upsert dos atuais e "descartado" para os que deixaram de valer neste ano
    await emLotes(db, b.alertas, ['x'],
      (a) => [a.chave, a.regra, a.severidade, a.ano, a.titulo, a.resumo, a.explicacao, a.valorReferencia, a.cpfCnpj ? fornId.get(a.cpfCnpj) ?? null : null,
        `{${a.empenhoKeys.map((k) => empId.get(k)).filter(Boolean).join(',')}}`, a.licitacaoKey ? licId.get(a.licitacaoKey) ?? null : null,
        a.contratoKey ? contratoId.get(a.contratoKey) ?? null : null, JSON.stringify(a.evidencias)],
      (v) => `insert into public.alertas_auditoria (chave, regra, severidade, ano, titulo, resumo, explicacao, valor_referencia, fornecedor_id,
                empenho_ids, licitacao_id, contrato_id, evidencias)
              values ${v}
              on conflict (chave) do update set severidade = excluded.severidade, titulo = excluded.titulo, resumo = excluded.resumo,
                explicacao = excluded.explicacao, valor_referencia = excluded.valor_referencia, fornecedor_id = excluded.fornecedor_id,
                empenho_ids = excluded.empenho_ids, licitacao_id = excluded.licitacao_id, contrato_id = excluded.contrato_id,
                evidencias = excluded.evidencias, status = 'ativo', atualizado_em = now()`);
    await db.query(
      `update public.alertas_auditoria set status = 'descartado', atualizado_em = now()
       where ano = $1 and status = 'ativo' and not (chave = any($2::text[]))`,
      [b.ano, b.alertas.map((a) => a.chave)]);

    await db.query('commit');
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
  await db.query('select public.atualizar_paineis()');
  return { empenhos: b.empenhos.length, alertas: b.alertas.length };
}
