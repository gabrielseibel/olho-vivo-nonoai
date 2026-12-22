// Tipos das fontes (como chegam) e do modelo normalizado (como vão ao banco).

import type { Categoria, Regra, Severidade, TipoCredor } from '../lib/types';

// ---------------------------------------------------------------------------
// sys523 — formato real conferido em 14/12/2026 numa instalação do mesmo
// sistema (Carlos Gomes/RS). Campos extras que a versão de Gaurama tenha
// são preservados em `raw`.
// ---------------------------------------------------------------------------
export interface Sys523Empenho {
  entidade: number;
  ano: number;
  numeroEmpenho: number;
  valor: number;
  cpfCnpj: string;
  fonteRecurso: string;
  descricao: string;
  [extra: string]: unknown;
}

export interface Sys523Item {
  codigo: number;
  descricao: string;
  descricaoCompleta?: string;
  quantidade?: number;
  unidade?: string;
  valorUnitarioEstimado?: number;
  valorTotalEstimado?: number;
  [extra: string]: unknown;
}

export interface Sys523Licitacao {
  entidade: number;
  ano: number;
  numeroLicitacao: number;
  abertura?: string | null;
  homologacao?: string | null;
  prazoInicial?: string | null;
  prazoFinal?: string | null;
  modalidade: string;
  numeroModalidade?: number | null;
  situacao?: string | null;
  valorEstimado?: number | null;
  valorHomologado?: number | null;
  objetivo?: string | null;
  listaItensxLicitacoes?: Sys523Item[];
  [extra: string]: unknown;
}

// TCE-RS (SIAPC) — já mapeado a partir do CSV (ver sources/tce-rs.ts).
export interface TceEmpenho {
  ano: number;
  numero: number;
  dataEmpenho: string | null;
  credorNome: string | null;
  cpfCnpj: string | null;
  secretaria: string | null;
  elemento: string | null;
  valorEmpenhado: number;
  valorLiquidado: number;
  valorPago: number;
  dataUltimoPagamento: string | null;
  modalidade: string | null;
  numeroLicitacao: number | null;
}

// BrasilAPI /api/cnpj/v1/{cnpj} (subconjunto usado)
export interface CnpjInfo {
  cnpj: string;
  razao_social: string;
  nome_fantasia?: string | null;
  data_inicio_atividade?: string | null;
  cnae_fiscal_descricao?: string | null;
  municipio?: string | null;
  uf?: string | null;
  descricao_situacao_cadastral?: string | null;
}

export interface ContratoRaw {
  ano: number;
  numero: string;
  cnpj: string;
  objeto: string;
  valorInicial: number;
  dataAssinatura: string;
  numeroLicitacao?: number | null;
  aditivos: { numero: number; data: string; tipo: 'valor' | 'prazo' | 'valor_prazo' | 'supressao'; valor: number; justificativa?: string }[];
}

export interface DiariaRaw {
  dataSaida: string;
  dataRetorno: string | null;
  servidor: string | null;
  cargo: string;
  secretaria: string;
  destino: string;
  motivo: string;
  quantidade: number;
  valorUnitario: number | null;
  valorTotal: number;
  numeroEmpenho: number | null;
}

// ---------------------------------------------------------------------------
// Modelo normalizado
// ---------------------------------------------------------------------------
export interface Fornecedor {
  cpfCnpj: string;          // só dígitos, ou 'FOLHA'
  tipo: TipoCredor;
  nome: string;
  nomeFantasia: string | null;
  dataAbertura: string | null;
  cnae: string | null;
  municipio: string | null;
  uf: string | null;
  situacao: string | null;
}

export interface Item {
  codigo: number;
  descricao: string;
  descricaoCompleta: string | null;
  itemNormalizado: string | null;
  quantidade: number | null;
  unidade: string | null;
  valorUnitario: number | null;
  valorTotal: number | null;
}

export interface Licitacao {
  key: string;              // "entidade-ano-numero"
  entidade: number;
  ano: number;
  numero: number;
  modalidade: string;
  numeroModalidade: number | null;
  situacao: string | null;
  abertura: string | null;
  homologacao: string | null;
  prazoInicial: string | null;
  prazoFinal: string | null;
  valorEstimado: number | null;
  valorHomologado: number | null;
  objetivo: string | null;
  objetivoLimpo: string | null;
  semLicitacao: boolean;
  itens: Item[];
  raw: unknown;
}

export interface Empenho {
  key: string;              // "ano-numero" (+ entidade no raw)
  entidade: number;
  ano: number;
  numero: number;
  dataEmpenho: string | null;
  dataAproximada: boolean;        // estimada pela numeração (sem TCE-RS)
  dataLicitacao: string | null;   // homologação da licitação/dispensa ligada (exata)
  cpfCnpj: string | null;
  tipoCredor: TipoCredor;
  credorNome: string;
  descricaoOriginal: string;
  descricao: string;
  fonteRecurso: string | null;
  secretaria: string | null;
  elemento: string | null;
  categoria: Categoria;
  modalidade: string | null;
  numeroLicitacao: number | null;
  licitacaoKey: string | null;
  semLicitacao: boolean;
  valorEmpenhado: number;
  valorLiquidado: number;
  valorPago: number;
  dataUltimoPagamento: string | null;
  origem: string[];
  raw: { sys523?: Sys523Empenho; tce?: TceEmpenho };
}

export interface Contrato {
  key: string;
  ano: number;
  numero: string;
  cpfCnpj: string;
  objeto: string;
  valorInicial: number;
  dataAssinatura: string | null;
  licitacaoKey: string | null;
  aditivos: ContratoRaw['aditivos'];
}

export interface Diaria extends DiariaRaw {
  ano: number;
  chave: string;
}

export interface Alerta {
  chave: string;
  regra: Regra;
  severidade: Severidade;
  ano: number;
  titulo: string;
  resumo: string;
  explicacao: string;
  valorReferencia: number | null;
  cpfCnpj: string | null;
  empenhoKeys: string[];
  licitacaoKey: string | null;
  contratoKey: string | null;
  evidencias: Record<string, unknown>;
  data: string;
}

export interface Bundle {
  ano: number;
  empenhos: Empenho[];
  fornecedores: Fornecedor[];
  licitacoes: Licitacao[];
  contratos: Contrato[];
  diarias: Diaria[];
  alertas: Alerta[];
  historicoAnterior: { mes: number; valor: number }[]; // totais mensais do ano anterior
  /** valores liquidados por mês nos dois anos, na mesma fonte e até o mesmo dia (só quando os empenhos não são comparáveis) */
  comparacaoEntregue?: ComparacaoEntregue | null;
  anteriorTotal: number;                                // total empenhado no ano anterior
  qualidade: import('../lib/types').Qualidade;
}

export interface ComparacaoEntregue {
  ate: string;                 // AAAA-MM-DD do ano atual; o ano anterior é cortado no mesmo dia e mês
  atual: number[];             // 12 meses
  anterior: number[];          // 12 meses, cortado em `ate`
  anteriorInteiro: number[];   // 12 meses, sem corte
}
