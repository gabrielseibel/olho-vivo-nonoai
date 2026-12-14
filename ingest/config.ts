// Configuração central. Tudo que pode variar fica em variáveis de ambiente.

const env = (k: string, d = '') => (process.env[k] ?? d).trim();

export const MUNICIPIO = {
  nome: 'Nonoai',
  uf: 'RS',
  ibge: '4312708',
  // Censo 2022 (IBGE).
  populacao: 13719,
  cnpj: env('MUNICIPIO_CNPJ', ''),
  fontePopulacao: 'IBGE, Censo 2022',
};

// Limites de dispensa por valor (Lei 14.133, art. 75, I e II), atualizados todo ano por decreto.
// 2027: conferir o decreto publicado no fim de dezembro/2026 e acrescentar aqui.
export const LIMITES_DISPENSA: Record<number, { obras: number; compras: number; fonte: string }> = {
  2025: { obras: 125451.15, compras: 62725.59, fonte: 'Decreto 12.343/2024' },
  2026: { obras: 130984.2, compras: 65492.11, fonte: 'Decreto 12.807/2025' },
};
export function limitesDoAno(ano: number) {
  const anos = Object.keys(LIMITES_DISPENSA).map(Number).sort((a, b) => a - b);
  const ref = anos.filter((a) => a <= ano).pop() ?? anos[0];
  return { ano: ref, ...LIMITES_DISPENSA[ref] };
}

export const SYS523 = {
  // Portal: https://sistema.gaurama.rs.gov.br:8181/sys523/publico/index.xhtml
  base: env('SYS523_BASE', 'https://sistema.gaurama.rs.gov.br:8181/sys523'),
  // Documentação oficial: "No máximo uma chamada a cada 60 segundos".
  intervaloMs: Number(env('SYS523_INTERVALO_MS', '61000')),
  timeoutMs: Number(env('SYS523_TIMEOUT_MS', '120000')),
  tentativas: Number(env('SYS523_TENTATIVAS', '4')),
  // Se o servidor :8181 não envia a cadeia completa do certificado, salve a
  // cadeia (intermediário) num .pem e aponte aqui. Não desligue a verificação TLS.
  caFile: env('SYS523_CA_FILE'),
  // Entidades em Gaurama (página "Consulta Automatizada Dados Públicos"): 1 = Município, 2 = Câmara de Vereadores.
  entidades: env('SYS523_ENTIDADES', '1').split(',').filter(Boolean).map(Number),
};

// Portal da Transparência de Nonoai (Sinsoft). Não há endereço por empenho: o "documento oficial"
// leva à página de despesas por favorecido, onde o gasto aparece no credor.
const PORTAL = 'https://sistema.sinsoft.com.br/portal.nonoai-rs';
export const LINKS = {
  portal: `${PORTAL}/Inicio.aspx`,
  despesas: `${PORTAL}/Emp_Empresas.aspx`,
  licitacoes: `${PORTAL}/Licitacoes.aspx`,
  dadosAbertos: 'https://solucoes.sinsoft.com.br/dados-abertos-por-api/NONOAI',
  apiEmpenho: '',
  servidores: `${PORTAL}/WebPessoal.aspx`,
  servidoresCamara: 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/WebPessoal.aspx',
};

export const TCE = {
  // dados.tce.rs.gov.br é um CKAN: cada órgão/ano tem um conjunto "Balancete de despesa".
  // Cole aqui a URL do CSV de Gaurama do ano (ou use {ano} como marcador).
  empenhosCsvUrl: env('TCE_EMPENHOS_CSV_URL'),
  contratosJsonUrl: env('TCE_CONTRATOS_URL'),
  // Código do órgão no TCE-RS (texto original indicava PM 48600 — confirmar no portal do TCE).
  codigoOrgao: env('TCE_CODIGO_ORGAO', '48600'),
};

export const CNPJ_API = {
  base: env('CNPJ_API_BASE', 'https://brasilapi.com.br/api/cnpj/v1'),
  // Fica no repositório (dados cadastrais públicos de empresas) para não repetir consultas todo dia.
  cacheArquivo: env('CNPJ_CACHE_FILE', 'ingest/cache/cnpj.json'),
  intervaloMs: Number(env('CNPJ_API_INTERVALO_MS', '400')),
};

export const DB = {
  url: env('DATABASE_URL'), // string de conexão do Supabase (Settings → Database), role postgres/service
};

export const CACHE_DIR = env('INGEST_CACHE_DIR', 'ingest/.cache');

// Regras de alerta — limiares em um lugar só.
export const REGRAS = {
  comprasSeguidas: { janelaDias: 30, minCompras: 3 },
  empresaRecente: { diasMax: 180, minValor: 10000 }, // abaixo disso é ruído (e costuma ser MEI de pessoa comum)
  aditivos: { limitePct: 25, limiteReformaPct: 50 },  // Lei 14.133, art. 125
  precoUnitario: { acimaPct: 20, minCompras: 3 },
  concentracao: { minPct: 60, minValor: 100000 },
  semLicitacaoAltoValor: { usarLimiteCompras: true },
};
