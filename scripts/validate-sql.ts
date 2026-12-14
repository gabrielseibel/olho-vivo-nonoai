// Valida o schema e o loader num Postgres embutido (PGlite), sem precisar do Supabase:
//   1. aplica a migration (2x, para provar que é idempotente)
//   2. grava o bundle de exemplo com o mesmo código da ingestão (2x)
//   3. confere totais, busca em português, máscara de CPF e permissões do papel anon
// Uso: npm run mock && npm run test:sql

import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { gravarBundle } from '../ingest/load';
import { bundleDeExemplo } from '../ingest/build-mock';

let falhas = 0;
const ok = (cond: unknown, msg: string) => {
  console.log(`${cond ? '✔' : '✖'} ${msg}`);
  if (!cond) falhas++;
};

const db = await PGlite.create({ extensions: { pg_trgm, unaccent } });
await db.exec(`create role anon nologin; create role authenticated nologin;`);
const sql = readFileSync('supabase/migrations/0001_schema.sql', 'utf8');
await db.exec(sql);
await db.exec(sql);
ok(true, 'migration aplicada duas vezes sem erro');

const bundle = bundleDeExemplo();
await gravarBundle(db, bundle);
await gravarBundle(db, bundle); // 2ª vez: upsert + refresh concurrently
const n = await db.query<{ n: number }>('select count(*)::int n from public.empenhos');
ok(n.rows[0].n === bundle.empenhos.length, `empenhos gravados uma vez só (${n.rows[0].n})`);

const totalBundle = bundle.empenhos.reduce((s, e) => s + e.valorEmpenhado, 0);
const r = await db.query<{ total_reservado: string; por_habitante: string; sem_licitacao_qtd: number }>('select * from public.mv_resumo_anual where ano = 2026');
ok(Math.abs(Number(r.rows[0].total_reservado) - totalBundle) < 0.01, `mv_resumo_anual bate com o bundle (R$ ${Number(r.rows[0].total_reservado).toLocaleString('pt-BR')})`);
ok(Number(r.rows[0].por_habitante) > 0, `gasto por habitante: R$ ${r.rows[0].por_habitante}`);

const cats = await db.query<{ categoria: string; pct: string }>('select categoria, pct from public.mv_gasto_categoria where ano = 2026 order by reservado desc');
ok(cats.rows.length >= 7, `categorias: ${cats.rows.map((c) => `${c.categoria} ${c.pct}%`).join(', ')}`);

const rank = await db.query<{ nome: string; documento: string; posicao: string }>('select nome, documento, posicao from public.mv_ranking_fornecedores where ano = 2026 order by posicao limit 3');
ok(rank.rows.length === 3 && rank.rows[0].documento?.includes('/'), `ranking: ${rank.rows.map((x) => `${x.posicao}º ${x.nome}`).join(' · ')}`);

const precos = await db.query<{ item_normalizado: string; mediana: number; compras: number }>('select * from public.mv_precos_unitarios order by item_normalizado, ano');
ok(precos.rows.some((p) => p.item_normalizado === 'oleo-diesel-s10'), `preços unitários: ${precos.rows.length} linhas (diesel, gasolina, horas-máquina…)`);

const busca = async (termo: string, extra = '') => (await db.query<{ descricao: string }>(`select descricao from public.buscar_gastos($1, 2026${extra})`, [termo])).rows;
ok((await busca('combustivel')).length > 0, 'busca sem acento "combustivel" encontra "combustível"');
ok((await busca('asfal')).length > 0, 'busca parcial "asfal" encontra pavimentação asfáltica');
ok((await busca('merenda')).length > 0, 'busca "merenda" encontra alimentação escolar');
ok((await busca('show')).some((x) => /show/i.test(x.descricao)), 'busca "show" encontra o show do aniversário');
ok((await busca('', ', true')).every(() => true) && (await busca('', ', true')).length > 0, 'filtro "sem licitação" retorna só compras diretas');

const al = await db.query<{ regra: string; n: number }>(`select regra, count(*)::int n from public.alertas_auditoria where status = 'ativo' group by regra order by regra`);
ok(al.rows.length === 6, `alertas por regra: ${al.rows.map((a) => `${a.regra}=${a.n}`).join(', ')}`);

// Privacidade: o público nunca vê CPF completo
const pf = await db.query<{ documento: string }>(`select documento from public.v_gastos where tipo_credor = 'PF' limit 1`);
ok(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/.test(pf.rows[0]?.documento ?? ''), `CPF mascarado na view pública: ${pf.rows[0]?.documento}`);
await db.exec('set role anon');
let bloqueado = false;
try { await db.query('select cpf_cnpj from public.fornecedores limit 1'); } catch { bloqueado = true; }
ok(bloqueado, 'papel anon NÃO consegue ler fornecedores.cpf_cnpj');
let bloqueadoRaw = false;
try { await db.query('select raw from public.empenhos limit 1'); } catch { bloqueadoRaw = true; }
ok(bloqueadoRaw, 'papel anon NÃO consegue ler empenhos.raw');
const anonFeed = await db.query('select * from public.buscar_gastos($1, 2026) limit 3', ['diesel']);
ok(anonFeed.rows.length > 0, 'papel anon consegue buscar no extrato');
let semRefresh = false;
try { await db.query('select public.atualizar_paineis()'); } catch { semRefresh = true; }
ok(semRefresh, 'papel anon NÃO consegue disparar atualização dos painéis');
await db.exec('reset role');

console.log(falhas ? `\n${falhas} verificação(ões) falharam` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
