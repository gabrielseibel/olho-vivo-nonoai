// Formato que o frontend consome. Gerado por ingest/export.ts
// (a partir dos dados oficiais ou dos fixtures de exemplo).

export type Categoria =
  | 'obras' | 'saude' | 'educacao' | 'eventos'
  | 'combustivel' | 'diarias' | 'folha' | 'outros';

export type TipoCredor = 'PJ' | 'PF' | 'ORGAO' | 'FOLHA';
export type StatusGasto = 'reservado' | 'entregue' | 'pago';
export type Severidade = 'info' | 'atencao';
export type Regra =
  | 'sem_licitacao_alto_valor' | 'compras_seguidas' | 'empresa_recente'
  | 'aditivos_valor' | 'preco_unitario' | 'concentracao';

export interface Gasto {
  id: string;                 // "2026-1234" (ano-número)
  ano: number;
  numero: number;
  data: string;               // AAAA-MM-DD
  quemRecebeu: string;
  documento: string | null;   // CNPJ formatado, CPF mascarado ou null (folha)
  fornecedorId: number | null;
  tipoCredor: TipoCredor;
  descricao: string;          // descrição limpa
  descricaoOriginal?: string; // como veio do sistema (omitido no arquivo compacto)
  secretaria: string;
  categoria: Categoria;
  modalidade: string | null;  // "Pregão Eletrônico", "Dispensa"...
  semLicitacao: boolean;
  licitacao: string | null;   // "Pregão Eletrônico nº 4/2026"
  reservado: number;          // empenhado
  entregue: number;           // liquidado
  transferido: number;        // pago
  status: StatusGasto;
  fonteRecurso: string;
  alertas: number[];
  compraId?: string | null;   // licitação/dispensa ligada (itens em Dataset.compras)
}

/** [descrição, quantidade, unidade, valor unitário, valor total, foto ilustrativa?] — como vêm da API de licitações. */
export type ItemCompra = [string, number | null, string | null, number | null, number | null, (string | null)?];

/** Crédito de uma foto ilustrativa (Wikimedia Commons). */
export interface FotoCredito { nome: string; titulo: string; autor: string; licenca: string; licencaUrl: string; pagina: string }

export interface Compra {
  rotulo: string;             // "Dispensa por pequeno valor nº 1312/2026"
  itens: ItemCompra[];
}

export interface Fornecedor {
  id: number;
  nome: string;
  documento: string | null;
  tipo: TipoCredor;
  abertura: string | null;    // data de abertura do CNPJ
  atividade: string | null;   // CNAE principal
  cidade: string | null;
  total: number;              // reservado no ano
  transferido: number;
  qtd: number;
  semLicitacao: number;       // valor sem licitação
  primeira: string;
  ultima: string;
  categorias: Categoria[];
  posicao: number;
  alertas: number[];
}

export interface Alerta {
  id: number;
  regra: Regra;
  severidade: Severidade;
  titulo: string;
  resumo: string;
  explicacao: string;
  valor: number | null;
  fornecedorId: number | null;
  gastoIds: string[];
  data: string;
}

export interface PrecoCompra {
  data: string;
  valor: number;
  licitacao: string;
  fornecedor: string | null;
  acimaDaMediana: number;     // % (positivo = acima)
}

export interface PrecoItem {
  item: string;               // "Óleo diesel S10"
  unidade: string;            // "litro"
  mediana: number;
  compras: PrecoCompra[];
}

export interface Diaria {
  id: string;
  data: string;
  cargo: string;
  secretaria: string;
  destino: string;
  motivo: string;
  quantidade: number;
  valor: number;
}

export interface Aditivo {
  contrato: string;
  objeto: string;
  fornecedorId: number | null;
  fornecedor: string;
  valorInicial: number;
  acrescimos: number;
  pct: number;
  qtd: number;
  alertaId: number | null;
}

export interface Resumo {
  ano: number;
  atualizadoEm: string;
  ultimoGasto: string;
  populacao: number;
  total: number;
  entregue: number;
  transferido: number;
  qtd: number;
  porHabitante: number;
  anterior: {
    ano: number; mesmoPeriodo: number; variacaoPct: number; total: number; mensal: boolean;
    /** quando os dois anos vêm de fontes diferentes, a comparação (aqui, em `mes` e em `porMes`) usa só o que já foi
     *  entregue (liquidado), pela mesma fonte e até o mesmo dia (`ate`, AAAA-MM-DD) nos dois anos */
    base?: 'entregue'; atual?: number; ate?: string;
  };
  mes: { mes: number; total: number; anteriorMesmoMes: number };
  porMes: { mes: number; atual: number; anterior: number }[];
  porCategoria: { categoria: Categoria; valor: number; pct: number; qtd: number }[];
  semLicitacao: { valor: number; qtd: number; pct: number };
  /** só nos dados de um mês (public/dados/<ano>/<mm>/): o mês escolhido e se ele já terminou */
  periodo?: { mes: number; fechado: boolean } | null;
}

export interface Radar {
  /** peças e manutenção da frota (calculado na exportação, para a aba abrir sem o extrato) */
  frotaTotal?: number;
  diarias: {
    total: number;
    qtd: number;
    porSecretaria: { secretaria: string; valor: number; qtd: number }[];
    porDestino: { destino: string; valor: number; qtd: number }[];
    lista: Diaria[];
  };
  combustivel: {
    total: number;
    porMes: { mes: number; valor: number }[];
    fornecedores: { fornecedorId: number | null; nome: string; valor: number; pct: number }[];
  };
  precos: PrecoItem[];
  aditivos: Aditivo[];
  concentracao: { categoria: Categoria; fornecedorId: number; nome: string; pct: number; valor: number }[];
}

/** O que os dados disponíveis permitem afirmar (o app adapta textos e telas a isto). */
export interface Qualidade {
  datas: 'exatas' | 'aproximadas';   // aproximadas = estimadas pela numeração dos empenhos
  erroMedianoDias: number | null;
  erroP90Dias?: number | null;      // 9 em cada 10 datas testadas ficaram a até N dias da real
  pagamentos: boolean;               // há liquidação/pagamento (TCE-RS)
  secretarias: boolean;
  modalidades: 'completas' | 'parciais';
  /** explicação das datas quando aproximadas (substitui o texto padrão) */
  notaDatas?: string;
  fontes: string[];
}

// ---- servidores e salários (Portal da Transparência: Relação de Servidores/Remunerações) ----
export type Vinculo = 'concursado' | 'contratado' | 'cc' | 'politico' | 'outro' | 'aposentado';
export type ParteSalario = 'salario' | 'adicionais' | 'extras' | 'gratificacoes' | 'outros';

export interface VinculoServidor {
  funcao: string;
  setor: string;              // "Educação, Cultura e Turismo"
  lotacao: string | null;     // complemento técnico da lotação no sistema
  vinculo: Vinculo;
  regime: string;             // como o portal escreve ("Efetivo", "Contrato Temporário"…)
  cc: string | null;          // "CC4"
  admissao: string | null;    // ISO
  rescisao: string | null;    // ISO
  bruto: number;
  partes: Partial<Record<ParteSalario, number>>;
  fg: string[];               // nomes das funções gratificadas/gratificações recebidas
  /** descontos legais do mês (previdência e imposto de renda), quando a fonte publica; null = não publicado */
  descontos?: number | null;
}

export interface Servidor {
  id: number;
  posicao: number;
  nome: string;
  total: number;              // soma dos vínculos no mês
  vinculos: VinculoServidor[];
}

/** Folha publicada. `nota`: como os dados foram lidos, quando a fonte não diz tudo (ex.: PDF sem o vínculo). */
export interface FolhaOrgao {
  referencia: string;         // "2026-11"
  servidores: Servidor[];
  fora: { aposentadosPensionistas: { n: number; total: number }; estagiariosAprendizes: { n: number; total: number } };
}

/** Folha da Prefeitura (campos de topo) e, quando publicada, da Câmara de Vereadores. */
export interface Pessoal extends FolhaOrgao {
  coletadoEm: string;
  fonte: string;
  /** como os dados foram lidos, quando a fonte não diz tudo (ex.: folha em PDF sem o vínculo) */
  nota?: string | null;
  camara?: FolhaOrgao | null;
}

export interface PessoalResumo {
  referencia: string;
  n: number;
  total: number;
  camara?: { referencia: string; n: number; total: number } | null;
}

/** Arquivo carregado só quando a pessoa abre um gasto com itens. */
export interface DadosCompras { compras: Record<string, Compra>; fotos: Record<string, FotoCredito> }

// ---- receitas: de onde vem o dinheiro (Tesouro Nacional, Siconfi) ----
export interface ItemReceita {
  nome: string;
  valor: number;
  /** explicação curta do que é */
  nota?: string;
}
export interface GrupoReceita {
  id: 'federal' | 'estadual' | 'fundeb' | 'proprios' | 'emendas' | 'obras' | 'previdencia' | 'emprestimos' | 'outras';
  nome: string;
  valor: number;
  itens: ItemReceita[];
}
export interface Receitas {
  ano: number;
  /** meses somados (1 a 12); no ano todo, de janeiro até o último mês entregue ao Tesouro */
  meses: number[];
  /** receita realizada, antes das deduções */
  bruto: number;
  /** parte retida (principalmente para o FUNDEB, que volta como FUNDEB) */
  deducoes: number;
  /** bruto − deduções: o que ficou com o município */
  total: number;
  grupos: GrupoReceita[];
  mensal: { mes: number; valor: number }[];
  fonte: string;
}

// ---- contas: regras da lei e gasto por área (relatórios fiscais RREO e RGF no Tesouro Nacional) ----
export interface IndicadorConta {
  id: 'saude' | 'educacao' | 'fundeb' | 'pessoal';
  nome: string;
  /** a regra em uma frase ("Pelo menos 15% dos impostos") */
  regra: string;
  /** mínimo a cumprir (saúde, educação, FUNDEB) ou limite máximo (pessoal) */
  tipo: 'minimo' | 'maximo';
  pct: number;
  referencia: number;
  /** pessoal: limites de alerta e prudencial, antes do máximo */
  marcas?: number[];
  valor: number | null;
  /** "de janeiro a outubro de 2026", "nos 12 meses até junho de 2026" */
  periodo: string;
  situacao: 'ok' | 'parcial' | 'atencao' | 'fora';
  texto: string;
}
export interface AreaGasto { nome: string; oficial: string; valor: number; pct: number }
export interface Contas {
  ano: number;
  /** último bimestre do RREO entregue (6 = ano fechado) */
  bimestre: number | null;
  indicadores: IndicadorConta[];
  /** regras que não vieram em nenhum relatório (RREO nem SIOPE): 'saúde', 'educação' */
  ausentes: string[];
  /** resultado: arrecadado − empenhado, só no ano fechado */
  orcamento: { periodo: string; previsto: number; arrecadado: number; empenhado: number; liquidado: number; pago: number; resultado: number | null; restosAPagar: number | null } | null;
  investimentos: { periodo: string; empenhado: number; liquidado: number; pct: number } | null;
  areas: AreaGasto[];
  totalAreas: number;
  fonte: string;
  baixadoEm: string;
}

// ---- eleitos na última eleição municipal (TSE) ----
export interface Candidato {
  nome: string;
  nomeUrna: string;
  partido: string;
  numero: string;
  votos: number;
  eleito: boolean;
  situacao: string;
  /** total de bens declarados ao TSE no registro da candidatura */
  bens: number;
  pct?: number;
  coligacao?: string;
  vice?: { nome: string; nomeUrna: string; partido: string; bens: number } | null;
}
export interface Eleitos {
  ano: number;
  mandato: [number, number];
  fonte: string;
  prefeitos: Candidato[];
  vereadores: Candidato[];
  vereadoresPorPartido: [string, number][];
  candidatosVereador: number;
}

// ---- emendas parlamentares (Portal da Transparência) e quem as mandou (Câmara dos Deputados e Senado) ----
export interface VotoDeputado { data: string; voto: string; votacao: string; proposicao: string }
export interface Parlamentar {
  cargo: 'deputado' | 'senador';
  id: number | string;
  nome: string;
  partido: string;
  uf: string;
  /** votações nominais do Plenário da Câmara no ano em que votou */
  votou?: number;
  ultimos?: VotoDeputado[];
}
export interface RecebimentoEmenda {
  emenda: string;
  /** AAAA-MM em que o dinheiro chegou */
  mes: string;
  favorecido: string;
  valor: number;
  tipo: 'pix' | 'definida' | 'bancada' | 'comissao' | 'relator' | 'outra';
  area: string;
  objeto: string;
  anoEmenda: number | null;
}
export interface AutorEmenda { autor: string; rotulo: string; total: number; itens: RecebimentoEmenda[]; parlamentar?: Parlamentar | null }
export interface Emendas {
  ano: number;
  mes: number | null;
  total: number;
  quantidade: number;
  porAno: { ano: number; total: number }[];
  autores: AutorEmenda[];
  favorecidos: { nome: string; total: number }[];
  votacoesPlenario: number | null;
  fonte: string;
  fonteVotacoes: string | null;
  baixadoEm: string;
}

export interface Dataset {
  geradoEm: string;
  /** até quando vão os dados na fonte (ex.: "Base de dados atualizada até" do portal) */
  dadosAte?: string | null;
  origem: 'exemplo' | 'oficial';
  qualidade: Qualidade;
  municipio: { nome: string; uf: string; ibge: string; populacao: number; fontePopulacao: string };
  limitesDispensa: { ano: number; obras: number; compras: number; fonte: string };
  links: { portal: string; despesas: string; licitacoes: string; dadosAbertos: string; apiEmpenho: string; servidores?: string; servidoresCamara?: string };
  resumo: Resumo;
  gastos: Gasto[];
  fornecedores: Fornecedor[];
  alertas: Alerta[];
  radar: Radar;
  /** só na exportação: vão para arquivos separados (compras.json, pessoal.json) */
  compras?: Record<string, Compra>;
  pessoal?: Pessoal | null;
  /** de onde vem o dinheiro (pode faltar em anos sem dados no Tesouro) */
  receitas?: Receitas | null;
  /** regras da lei, investimentos e gasto por área (só no ano inteiro) */
  contas?: Contas | null;
  /** prefeito, vice e vereadores da eleição cujo mandato inclui o ano (só no ano inteiro) */
  eleitos?: Eleitos | null;
  /** emendas parlamentares que chegaram no período */
  emendas?: Emendas | null;
  fotos?: Record<string, FotoCredito>;
  pessoalResumo?: PessoalResumo | null;
  /** no resumo.json (primeira tela): quantas empresas há no total, já que só vêm as 5 maiores */
  totalFornecedores?: number;
  resumoFornecedores?: { n: number; total: number; semLicitacao: number; comAvisos: number };
  /** true enquanto só o resumo carregou */
  parcial?: boolean;
  /** endereço base dos arquivos estáticos (preenchido ao carregar), terminando em / */
  base?: string;
}

// ---- anos disponíveis (public/dados/anos.json, gerado por ingest/anos.ts) ----
export interface InfoAno {
  ano: number;
  atualizadoEm: string;       // AAAA-MM-DD (dia da última coleta)
  geradoEm: string | null;    // ISO com hora, quando houver
  ultimoGasto: string;        // data do gasto mais recente nos dados
  completo: boolean;          // ano já encerrado
  /** meses com dados próprios (public/dados/<ano>/<mm>/), em ordem */
  meses?: number[];
}
export interface Anos { padrao: number; anos: InfoAno[] }
