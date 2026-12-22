// Sincronização com o Portal da Transparência de Nonoai (Sinsoft).
//
//   python3 scripts/coletar_sinsoft.py --ano 2026     # baixa do portal para ingest/cache/sinsoft/2026/
//   npm run ingest -- --ano 2026                      # monta public/dados/2026/ (o site) a partir do cache
//
// Variáveis: veja .env.example

import { MUNICIPIO } from './config';
import { enriquecerCnpjs } from './sources/cnpj';
import { DIR_SINSOFT, cnpjsPorNome, lerMeta, montarBundleSinsoft } from './sources/sinsoft';
import { gravarArquivos, idsDosFornecedores, mesesComGastos, paraDataset } from './export';
import { lerPessoalSinsoft } from './pessoal-sinsoft';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { lerContas } from './contas';
import { lerEleitos } from './eleitos';
import { lerEmendas } from './emendas';
import { lerReceitas } from './receitas';
import { gravarAnos } from './anos';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const valor = (n: string) => args[args.indexOf(`--${n}`) + 1];
const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const ano = Number(flag('ano') ? valor('ano') : hoje.slice(0, 4));
const saida = flag('saida') ? valor('saida') : `public/dados/${ano}`;

async function main() {
  const t0 = Date.now();
  console.log(`▶ Olho Vivo ${MUNICIPIO.nome} — montagem ${ano}`);
  const meta = lerMeta(ano);
  if (!meta) throw new Error(`sem coleta em ${DIR_SINSOFT}/${ano} (rode scripts/coletar_sinsoft.py --ano ${ano})`);
  const geradoEm = meta.coletadoEm;

  console.log('1/3 CNPJs (BrasilAPI, com cache no repositório)…');
  const docs = cnpjsPorNome(DIR_SINSOFT, [ano, ano - 1]);
  const cnpjs = await enriquecerCnpjs([...new Set(docs.values())]);

  console.log('2/3 Montando gastos, empresas e avisos…');
  const bundle = montarBundleSinsoft({
    ano,
    hoje: geradoEm.slice(0, 10),
    cnpjs,
    fontesDescritas: [
      'Portal da Transparência da Prefeitura de Nonoai (lançamentos de despesa, licitações, contratos e diárias)',
      'Cadastro de CNPJ da Receita Federal (via BrasilAPI)',
    ],
  });
  console.log(`    ${bundle.empenhos.length} gastos · ${bundle.fornecedores.length} credores · ${bundle.licitacoes.length} licitações · ${bundle.alertas.length} avisos`);

  console.log('3/3 Gravando…');
  const hojeIso = geradoEm.slice(0, 10);
  const ids = idsDosFornecedores(bundle);
  const ds = paraDataset(bundle, { origem: 'oficial', hoje: hojeIso, idsFornecedor: ids });
  ds.geradoEm = geradoEm;
  ds.dadosAte = meta.ate && meta.ate.slice(0, 4) === String(ano) ? meta.ate : null;
  ds.pessoal = lerPessoalSinsoft(ano, undefined, undefined, hojeIso);
  ds.receitas = lerReceitas(ano);
  ds.contas = lerContas(ano);
  ds.eleitos = lerEleitos(ano);
  ds.emendas = lerEmendas(ano);
  console.log(ds.receitas ? `    receitas: ${ds.receitas.meses.length} meses, R$ ${ds.receitas.total.toLocaleString('pt-BR')}` : '    receitas: sem dados');
  console.log(ds.pessoal ? `    servidores: ${ds.pessoal.servidores.length} pessoas (folha ${ds.pessoal.referencia})` : '    servidores: sem dados');
  if (ds.gastos.length < 100) {
    console.error(`✖ Só ${ds.gastos.length} gastos com data. ${saida} mantido como estava.`);
    process.exit(2);
  }
  const tamanhos = gravarArquivos(ds, saida);

  // Um conjunto de arquivos por mês (seletor de mês do cabeçalho): public/dados/<ano>/<mm>/
  const meses = mesesComGastos(bundle);
  for (const n of existsSync(saida) ? readdirSync(saida) : []) {
    if (/^\d{2}$/.test(n) && !meses.includes(Number(n))) rmSync(`${saida}/${n}`, { recursive: true, force: true });
  }
  for (const m of meses) {
    const dm = paraDataset(bundle, { origem: 'oficial', hoje: hojeIso, idsFornecedor: ids, mes: m });
    dm.geradoEm = geradoEm;
    dm.dadosAte = m === meses.at(-1) ? ds.dadosAte : null;
    dm.pessoal = lerPessoalSinsoft(ano, m);
    dm.receitas = lerReceitas(ano, m);
    dm.emendas = lerEmendas(ano, m);
    gravarArquivos(dm, `${saida}/${String(m).padStart(2, '0')}`);
  }
  console.log(`    meses: ${meses.length} (${meses.map((m) => String(m).padStart(2, '0')).join(' ')})`);
  const anos = gravarAnos();
  console.log(`✔ ${saida} (${tamanhos}); anos no site: ${anos.anos.map((a) => a.ano).join(', ')}`);
  console.log(`✔ ${ds.gastos.length} gastos, ${ds.alertas.length} avisos, em ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

main().catch((e) => {
  console.error('✖', e.message);
  process.exit(1);
});
