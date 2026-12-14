// Nomes e datas de abertura das empresas (cadastro público de CNPJ da Receita Federal).
// Tenta vários serviços gratuitos em ordem; se um recusar seguidamente, passa ao próximo.
// O cache fica no repositório (ingest/cache/cnpj.json): o que foi encontrado não é consultado de novo
// por 90 dias, e cada execução tem tempo máximo — os maiores fornecedores são consultados primeiro.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CNPJ_API } from '../config';
import type { CnpjInfo } from '../types';

const ARQ = CNPJ_API.cacheArquivo;
const DIAG = join(dirname(ARQ), 'cnpj-diagnostico.json');
const UA = 'OlhoVivoGaurama/1.0 (+https://github.com/gabrielseibel/olho-vivo-gaurama)';
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = (s?: string | null) => {
  if (!s) return null;
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10);
};

type Provedor = { nome: string; intervaloMs: number; url: (c: string) => string; ler: (j: any) => CnpjInfo | null };
const PROVEDORES: Provedor[] = [
  {
    nome: 'brasilapi', intervaloMs: 350,
    url: (c) => `${CNPJ_API.base}/${c}`,
    ler: (j) => (j?.razao_social ? j : null),
  },
  {
    nome: 'minhareceita', intervaloMs: 350,
    url: (c) => `https://minhareceita.org/${c}`,
    ler: (j) => (j?.razao_social ? j : null),
  },
  {
    nome: 'cnpjws', intervaloMs: 21000, // 3 consultas por minuto
    url: (c) => `https://publica.cnpj.ws/cnpj/${c}`,
    ler: (j) => (j?.razao_social ? {
      cnpj: j.estabelecimento?.cnpj, razao_social: j.razao_social, nome_fantasia: j.estabelecimento?.nome_fantasia,
      data_inicio_atividade: iso(j.estabelecimento?.data_inicio_atividade), cnae_fiscal_descricao: j.estabelecimento?.atividade_principal?.descricao,
      municipio: j.estabelecimento?.cidade?.nome, uf: j.estabelecimento?.estado?.sigla, descricao_situacao_cadastral: j.estabelecimento?.situacao_cadastral,
    } : null),
  },
  {
    nome: 'receitaws', intervaloMs: 21000, // 3 consultas por minuto
    url: (c) => `https://receitaws.com.br/v1/cnpj/${c}`,
    ler: (j) => (j?.nome && j.status !== 'ERROR' ? {
      cnpj: j.cnpj, razao_social: j.nome, nome_fantasia: j.fantasia, data_inicio_atividade: iso(j.abertura),
      cnae_fiscal_descricao: j.atividade_principal?.[0]?.text, municipio: j.municipio, uf: j.uf, descricao_situacao_cadastral: j.situacao,
    } : null),
  },
];

/** cnpjs: em ordem de prioridade (maiores valores primeiro). */
export async function enriquecerCnpjs(cnpjs: string[], maxIdadeDias = 90): Promise<Map<string, CnpjInfo | null>> {
  const cache: Record<string, { em: string; dado: CnpjInfo | null }> = existsSync(ARQ) ? JSON.parse(readFileSync(ARQ, 'utf8')) : {};
  const limite = Date.now() - maxIdadeDias * 86400000;
  const unicos = [...new Set(cnpjs.filter((c) => c.length === 14))];
  const faltam = process.env.CNPJ_OFFLINE ? [] : unicos.filter((c) => !cache[c] || Date.parse(cache[c].em) < limite);
  const prazo = Date.now() + Number(process.env.CNPJ_TEMPO_MAX_S ?? 600) * 1000;
  const diag: Record<string, Record<string, number> & { exemplo?: string }> = {};
  const nota = (p: string, k: string, ex?: string) => {
    diag[p] ??= {};
    diag[p][k] = (diag[p][k] ?? 0) + 1;
    if (ex && !diag[p].exemplo) diag[p].exemplo = ex.slice(0, 200);
  };
  const recusas: Record<string, number> = {};
  const ativo = (p: Provedor) => (recusas[p.nome] ?? 0) < 6;
  const salvar = () => {
    mkdirSync(dirname(ARQ), { recursive: true });
    writeFileSync(ARQ, JSON.stringify(cache));
    writeFileSync(DIAG, JSON.stringify({ em: new Date().toISOString(), consultados: unicos.length, faltavam: faltam.length, provedores: diag }, null, 1));
  };

  let feitos = 0;
  for (const cnpj of faltam) {
    if (Date.now() > prazo) { console.log(`  … tempo máximo atingido; ${faltam.length - feitos} CNPJs ficam para a próxima execução`); break; }
    for (const p of PROVEDORES.filter(ativo)) {
      try {
        const res = await fetch(p.url(cnpj), { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
        nota(p.nome, String(res.status));
        if (res.status === 404) { cache[cnpj] = { em: new Date().toISOString(), dado: null }; recusas[p.nome] = 0; break; }
        if (!res.ok) { recusas[p.nome] = (recusas[p.nome] ?? 0) + 1; nota(p.nome, 'falha', `${res.status} ${(await res.text()).slice(0, 150)}`); continue; }
        const dado = p.ler(await res.json());
        if (dado) { cache[cnpj] = { em: new Date().toISOString(), dado }; recusas[p.nome] = 0; await dormir(p.intervaloMs); break; }
        nota(p.nome, 'sem_dado');
      } catch (e) {
        recusas[p.nome] = (recusas[p.nome] ?? 0) + 1;
        nota(p.nome, 'erro', String((e as Error).cause ?? (e as Error).message));
      }
    }
    if (!PROVEDORES.some(ativo)) { console.log('  ⚠ todos os serviços de CNPJ recusaram; tentando de novo na próxima execução'); break; }
    if (++feitos % 50 === 0) { console.log(`  … ${feitos}/${faltam.length} CNPJs`); salvar(); }
  }
  salvar();
  console.log(`  CNPJs com nome: ${Object.values(cache).filter((v) => v.dado).length} de ${unicos.length}. Serviços: ${JSON.stringify(diag)}`);
  return new Map(Object.entries(cache).map(([k, v]) => [k, v.dado]));
}
