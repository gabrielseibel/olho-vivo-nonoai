// Roda o pipeline completo sobre os fixtures (formato idêntico às fontes reais)
// e grava o dataset que o frontend usa: public/dados/<ano>/ (⚠ substitui os dados oficiais daquele ano)
// Uso: npm run mock

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lerCsvTce } from './sources/tce-rs';
import { lerDiariasCsv } from './sources/portal';
import { montarBundle } from './merge';
import { gravarArquivos, paraDataset } from './export';
import type { CnpjInfo } from './types';
import { gravarAnos } from './anos';

const DIR = join(process.cwd(), 'ingest/fixtures/data');
const ANO = 2026;
const ler = (f: string) => readFileSync(join(DIR, f), 'utf8');
const json = <T,>(f: string): T => JSON.parse(ler(f));

export function bundleDeExemplo() {
  const cnpjs = json<Record<string, CnpjInfo>>('cnpj.json');
  return montarBundle({
    ano: ANO,
    hoje: '2026-12-13',
    fontesDescritas: ['Dados de exemplo no formato da API sys523 e do TCE-RS'],
    sysEmpenhos: json(`sys523-empenhos-${ANO}.json`),
    sysLicitacoes: [...json<never[]>(`sys523-licitacoes-${ANO}.json`), ...json<never[]>(`sys523-licitacoes-${ANO - 1}.json`)],
    tce: lerCsvTce(readFileSync(join(DIR, `tce-empenhos-${ANO}.csv`))),
    cnpjs: new Map(Object.entries(cnpjs)),
    contratos: json(`contratos-${ANO}.json`),
    diarias: lerDiariasCsv(ler(`diarias-${ANO}.csv`)),
    historicoAnterior: json(`historico-${ANO - 1}.json`),
  });
}

if (process.argv[1]?.endsWith('build-mock.ts')) {
  const bundle = bundleDeExemplo();
  const ds = paraDataset(bundle, { origem: 'exemplo', hoje: '2026-12-13' });
  const tamanhos = gravarArquivos(ds);
  gravarAnos();
  mkdirSync('ingest/.cache', { recursive: true });
  writeFileSync('ingest/.cache/bundle-exemplo.json', JSON.stringify(bundle));
  console.log(`public/dados/${ANO} (${tamanhos}): ${ds.gastos.length} gastos, ${ds.fornecedores.length} fornecedores, ${ds.alertas.length} alertas`);
  for (const a of ds.alertas) console.log(`  [${a.severidade}] ${a.titulo}: ${a.resumo}`);
}
