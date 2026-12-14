// Sincronização diária com as fontes oficiais.
//
//   npm run ingest -- --ano 2026                 # busca tudo, grava no Supabase (se houver) e exporta public/dataset.json
//   npm run ingest -- --ano 2026 --sem-banco     # só exporta o JSON (site estático sem banco)
//   npm run ingest -- --ano 2026 --usar-cache    # reaproveita as respostas já baixadas da API (testes)
//
// Sem o CSV do TCE-RS, o app funciona só com a API da prefeitura: datas estimadas pela numeração,
// sem andamento do pagamento. Variáveis: veja .env.example

import { mkdirSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { DB, MUNICIPIO, SYS523 } from './config';
import { consultarEmpenhos, consultarLicitacoes } from './sources/sys523';
import { baixarEmpenhosTce } from './sources/tce-rs';
import { enriquecerCnpjs } from './sources/cnpj';
import { lerArquivoOpcional, lerContratosJson, lerDiariasCsv } from './sources/portal';
import { montarBundle } from './merge';
import { gravarArquivos, paraDataset } from './export';
import { lerPessoal } from './pessoal';
import { gravarBundle } from './load';
import { onlyDigits } from './normalize';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const valor = (n: string) => args[args.indexOf(`--${n}`) + 1];
const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const ano = Number(flag('ano') ? valor('ano') : hoje.slice(0, 4));
const usarCache = flag('usar-cache');
const semBanco = flag('sem-banco') || !DB.url;

async function main() {
  const t0 = Date.now();
  console.log(`▶ Olho Vivo Gaurama — sincronização ${ano} (entidades ${SYS523.entidades.join(', ') || 'todas'})`);

  console.log('1/6 Empenhos do ano e do anterior (API da prefeitura, 1 chamada por minuto)…');
  const sysEmpenhos = await consultarEmpenhos(ano, usarCache);
  const sysEmpenhosAnterior = await consultarEmpenhos(ano - 1, true).catch((e) => { console.warn('   ⚠', e.message); return []; });
  console.log(`    ${sysEmpenhos.length} empenhos em ${ano}, ${sysEmpenhosAnterior.length} em ${ano - 1}`);

  console.log('2/6 Licitações do ano e do anterior…');
  const sysLicitacoes = [...(await consultarLicitacoes(ano, usarCache)), ...(await consultarLicitacoes(ano - 1, true).catch(() => []))];
  console.log(`    ${sysLicitacoes.length} licitações`);

  console.log('3/6 TCE-RS (datas, secretarias, pagamentos)…');
  const tce = await baixarEmpenhosTce(ano).catch((e) => { console.warn('   ⚠', e.message); return []; });
  const tceAnterior = tce.length ? await baixarEmpenhosTce(ano - 1).catch(() => []) : [];
  console.log(`    ${tce.length} registros do ano${tce.length ? '' : ' (seguindo só com a API da prefeitura)'}`);

  console.log('4/6 CNPJs (BrasilAPI, com cache no repositório)…');
  // maiores fornecedores do ano primeiro (se o tempo acabar, os nomes que mais importam já estão lá)
  const porValor = new Map<string, number>();
  for (const e of sysEmpenhos.filter((x) => SYS523.entidades.includes(x.entidade))) porValor.set(onlyDigits(e.cpfCnpj), (porValor.get(onlyDigits(e.cpfCnpj)) ?? 0) + e.valor);
  const prioridade = [...porValor.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const cnpjs = await enriquecerCnpjs([...prioridade, ...sysEmpenhosAnterior.map((e) => onlyDigits(e.cpfCnpj))]);

  const historicoAnterior = tceAnterior.length
    ? Array.from({ length: 12 }, (_, i) => ({
        mes: i + 1,
        valor: tceAnterior.filter((t) => Number(t.dataEmpenho?.slice(5, 7)) === i + 1).reduce((s, t) => s + t.valorEmpenhado, 0),
      }))
    : [];

  console.log('5/6 Normalizando e rodando regras de alerta…');
  const bundle = montarBundle({
    ano,
    hoje,
    sysEmpenhos,
    sysEmpenhosAnterior,
    sysLicitacoes,
    tce,
    cnpjs,
    contratos: lerArquivoOpcional(process.env.CONTRATOS_JSON, lerContratosJson, []),
    diarias: lerArquivoOpcional(process.env.DIARIAS_CSV, lerDiariasCsv, []),
    historicoAnterior,
    entidades: SYS523.entidades,
    municipioCnpj: onlyDigits(MUNICIPIO.cnpj) || undefined,
    fontesDescritas: [
      'API de dados públicos da Prefeitura de Gaurama (empenhos e licitações)',
      ...(tce.length ? ['Tribunal de Contas do Estado (datas, secretarias e pagamentos)'] : []),
      'Cadastro de CNPJ da Receita Federal (via BrasilAPI)',
    ],
  });
  console.log(`    ${bundle.empenhos.length} gastos · ${bundle.fornecedores.length} credores · ${bundle.alertas.length} alertas`);

  console.log('6/6 Gravando…');
  let idsFornecedor: Map<string, number> | undefined;
  if (!semBanco) {
    const client = new pg.Client({ connectionString: DB.url, ssl: { rejectUnauthorized: true } });
    await client.connect();
    const run = await client.query(`insert into public.sync_runs (fonte, ano) values ('diaria', $1) returning id`, [ano]);
    try {
      const r = await gravarBundle(client, bundle);
      await client.query(`update public.sync_runs set status = 'ok', finalizado_em = now(), registros = $2 where id = $1`, [run.rows[0].id, r.empenhos]);
      idsFornecedor = new Map((await client.query('select id, cpf_cnpj from public.fornecedores')).rows.map((x) => [x.cpf_cnpj, Number(x.id)]));
      console.log(`    Supabase: ${r.empenhos} empenhos, ${r.alertas} alertas, painéis atualizados`);
    } catch (e) {
      await client.query(`update public.sync_runs set status = 'erro', finalizado_em = now(), erro = $2 where id = $1`, [run.rows[0].id, String(e)]);
      throw e;
    } finally {
      await client.end();
    }
  } else {
    console.log('    (sem DATABASE_URL: pulando o banco)');
  }

  const ds = paraDataset(bundle, { origem: 'oficial', hoje, idsFornecedor });
  ds.pessoal = lerPessoal();
  console.log(ds.pessoal ? `    servidores: ${ds.pessoal.servidores.length} pessoas (folha ${ds.pessoal.referencia})` : '    servidores: sem dados (rode scripts/servidores.py)');
  // Proteção: nunca troca um snapshot bom por um vazio ou quebrado — o site segue com a última versão válida.
  if (ds.gastos.length < 100) {
    console.error(`✖ Só ${ds.gastos.length} gastos com data. public/dados mantido como estava.`);
    process.exit(2);
  }
  const tamanhos = gravarArquivos(ds);
  console.log(`✔ public/dados (${tamanhos}): ${ds.gastos.length} gastos, ${ds.alertas.length} alertas, em ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

main().catch((e) => {
  console.error('✖', e.message);
  process.exit(1);
});
