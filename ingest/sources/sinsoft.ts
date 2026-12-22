// Portal da Transparência de Nonoai (Sinsoft) → modelo normalizado (Bundle).
//
// Lê o que scripts/coletar_sinsoft.py gravou em ingest/cache/sinsoft/<ano>/:
//   movimento.json   cada empenho, liquidação e pagamento, com secretaria, rubrica e projeto/atividade
//   licitacoes.json  licitações/dispensas com itens, vencedores (CNPJ) e os empenhos ligados
//   fornecedores.json, deptos.json, diarias.json, meta.json; e ../contratos.json (com CNPJ)
//
// O portal não traz o CNPJ do credor nem a descrição do empenho: o CNPJ vem dos contratos e das
// licitações (pelo nome), e a descrição é o objeto da licitação ligada ou, sem ela, o tipo de despesa
// (rubrica) e o programa/atividade.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Categoria, Qualidade, TipoCredor } from '../../lib/types';
import type { Bundle, CnpjInfo, ComparacaoEntregue, Contrato, Diaria, Empenho, Fornecedor, Item, Licitacao } from '../types';
import { categorizar, itemComparavel } from '../categorize';
import { centavos, hashCurto, limparDescricao, nomeEmpresa, ocultarPacientes, onlyDigits, semAcento } from '../normalize';
import { detectarAlertas } from '../rules';

export const DIR_SINSOFT = 'ingest/cache/sinsoft';

interface MovArquivo {
  colunas: string[];
  fornecedores: string[];
  rubricas: Record<string, string>;
  projetos: Record<string, string>;
  linhas: [string, string, string, string, number, number, string | null, string, number, number, number][];
}
interface Lanc { funcao: string; orgao: string; rubrica: string; proj: string; fornecedor: string; empenho: number; data: string | null; vinculo: string; empenhado: number; liquidado: number; pago: number }
interface LicArquivo {
  codigo: number; ano: number; situacao: string | null; abertura: string | null; objetivo: string; modalidade: string | null;
  vencedores: { data: string | null; vencedor: string; documento: string | null; valor: number }[];
  itens: { item: string; descricao: string; quantidade: number | null; unidade: string | null; vencedor: string | null; documento: string | null; homologacao: string | null; valor: number | null }[];
  empenhos: number[];
}
interface ContratoArq { termo: string; numero: string; assinatura: string | null; inicio: string | null; fim: string | null; modalidade: string | null; objeto: string; contratado: string; cnpj: string | null; cpf: string | null; valor: number }
interface DiariaArq { cargo: string; dataInicial: string; dataFinal: string | null; motivo: string; quantidade: number; destino: string; valor: number }
export interface MetaSinsoft { ano: number; ate: string | null; coletadoEm: string; pessoal?: { referencia: string; arquivos: { arquivo: string }[] } }

const ler = <T,>(arq: string): T | null => (existsSync(arq) ? (JSON.parse(readFileSync(arq, 'utf8')) as T) : null);

export function lerMovimento(ano: number, dir = DIR_SINSOFT): Lanc[] {
  const m = ler<MovArquivo>(join(dir, String(ano), 'movimento.json'));
  if (!m) return [];
  return m.linhas.map(([funcao, orgao, rubrica, proj, fi, empenho, data, vinculo, empenhado, liquidado, pago]) => ({
    funcao, orgao, rubrica, proj, fornecedor: m.fornecedores[fi], empenho, data, vinculo, empenhado, liquidado, pago,
    rubricaDesc: m.rubricas[rubrica], projDesc: m.projetos[proj],
  })) as (Lanc & { rubricaDesc: string; projDesc: string })[];
}

/** Anos em que as páginas de despesa do portal não abrem: a API de pagamentos vira lançamentos
 *  (sem secretaria e rubrica; a data é a da primeira liquidação, por isso marcada como aproximada). */
export function lerApiComoMovimento(ano: number, dir = DIR_SINSOFT) {
  const a = ler<{ linhas: [number, string, string | null, string | null, number, number, number][] }>(join(dir, String(ano), 'api.json'));
  if (!a?.linhas.length) return [];
  const out: (Lanc & { rubricaDesc: string; projDesc: string })[] = [];
  for (const [empenho, fornecedor, dl, dp, emp, liq, pago] of a.linhas) {
    const base = { funcao: '', orgao: '', rubrica: '', proj: '', fornecedor, empenho, vinculo: '', rubricaDesc: '', projDesc: '' };
    out.push({ ...base, data: dl, empenhado: emp, liquidado: liq, pago: 0 });
    if (pago) out.push({ ...base, data: dp ?? dl, empenhado: 0, liquidado: 0, pago });
  }
  return out;
}

export const lerMeta = (ano: number, dir = DIR_SINSOFT) => ler<MetaSinsoft>(join(dir, String(ano), 'meta.json'));

// ---------------------------------------------------------------- de onde veio o dinheiro
// O portal publica só o código do recurso vinculado (tabela do TCE-RS; o sinal de menos que aparece em parte
// das linhas não muda o recurso). Os códigos padrão do TCE-RS têm nome; os outros são verbas com destino
// definido (convênios e programas) que o portal não descreve.
const VINCULOS: Record<number, string> = {
  1: 'Recursos livres da prefeitura (impostos e repasses sem destino fixo)',
  20: 'Educação: parte dos impostos reservada ao ensino (MDE)',
  31: 'FUNDEB (fundo da educação básica)',
  40: 'Saúde: parte dos impostos reservada à saúde (ASPS)',
};
export function nomeVinculo(vinculos: (string | null | undefined)[]): string | null {
  // "-40" e "40" são o mesmo recurso 0040; "-1" é o 0001 (recurso livre)
  const v = vinculos.map((x) => Math.abs(Number(String(x ?? '').trim()))).find((n) => Number.isInteger(n) && n > 0);
  if (v === undefined) return null;
  return VINCULOS[v] ?? `Verba com destino definido (recurso vinculado nº ${v})`;
}

// ---------------------------------------------------------------- nomes, CNPJ e tipo do credor
/** Chave de comparação de nomes: sem acento, sem pontuação, sem "LTDA/ME/EPP…", só os 28 primeiros caracteres
 *  (o portal corta os nomes em 40). */
export function chaveNome(n: string) {
  return semAcento((n ?? '').toUpperCase())
    .replace(/[^A-Z0-9& ]+/g, ' ')
    .replace(/\b(LTDA|ME|EPP|EIRELI|MEI|SA|S A|CIA|E CIA)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28)
    .trim();
}

const ORGAO = /\b(MUNICIPIO|PREFEITURA|CAMARA (MUNICIPAL|DE VEREADORES)|FUNDO (MUNICIPAL|NACIONAL|ESTADUAL)|FUNPREV|FNDO PREV|INSS|INST\.? ?NAC|PASEP|RECEITA FEDERAL|PODER JUDICIARIO|JUSTICA|TRIBUNAL|MINISTERIO PUBLICO|ESTADO DO|GOVERNO|SECRETARIA (DA|DE|DO) |CAIXA ECONOMICA|BANCO DO BRASIL|BANRISUL|BADESUL|BNDES|CONSORCIO|CONISA|CONIGEPU|CISA|FAMURS|AMAU|AMZOP|ASSOCIACAO DOS MUNICIPIOS|UNIAO FEDERAL|DEPARTAMENTO ESTADUAL|DETRAN|CORSAN|RGE SUL|CEEE|CORREIOS|EMPRESA BRASILEIRA DE CORREIOS|CARTORIO|TABELIONATO|REGISTRO DE IMOVEIS)\b/;
const PJ = /\b(LTDA|LTD|ME|MEI|EPP|EIRELI|S\/?A|CIA|COM|COMERCIO|IND|INDUSTRIA|SERVICOS?|SERV|TRANSP\w*|CONSTRU\w*|ENGENHARIA|ASSOC\w*|COOP\w*|SINDICATO|FUNDACAO|FUND|INSTITUTO|EMPRESA|DISTRIB\w*|FARMACIA|MERCADO|SUPERMERCADO|AUTO|POSTO|CLINICA|HOSPITAL\w*|LABORATORIO|EDITORA|GRAFICA|RADIO|JORNAL|TELECOM\w*|INFORMATICA|SISTEMAS|SOFTWARE|CONSULT\w*|ASSESSORIA|ADVOGADOS|ADVOCACIA|SOCIEDADE|CENTRO|CLUBE|IGREJA|PAROQUIA|MITRA|ESCOLA|UNIVERSIDADE|FACULDADE|HOTEL|RESTAURANTE|PANIFICADORA|MADEIREIRA|METALURGICA|AGRO\w*|VETERINARIA|ELETRIC\w*|MATERIAIS|MAT|TINTAS|PNEUS|PECAS|MAQUINAS|EQUIPAMENTOS|VEICULOS|TURISMO|EVENTOS|PRODUCOES|PRODUTORA|BANDA|COMUNIC\w*|PUBLICIDADE|ODONTO\w*|MEDIC\w*|SAUDE|GAS|COMBUSTIVEIS|TERRAPLENAGEM|LOCADORA|LOCACOES|TECNOLOGIA|SOLUCOES|GESTAO|EDUCACIONAL|CONTABIL|SEGUROS|SEGURADORA|TORNEARIA|JARDINAGEM|REPRESENTACOES|COMERCIAL|ATACADO|VAREJO|ALIMENTOS|FRIGORIFICO|LATICINIOS|PAPELARIA|LIVRARIA|OTICA|ACADEMIA|ESPORTES|CONFECCOES|UNIFORMES|ART|ARTES|MUSICA|SOM|ILUMINACAO|ESTRUTURAS|ACOS|VIDRACARIA|SERRALHERIA|OFICINA|BORRACHARIA|MECANICA|RETIFICA|HIDRAULICA|AMBIENTAL|RECICLAGEM|LIMPEZA|CONSERVACAO|SEGURANCA|VIGILANCIA|CONTAINERS|CONTEINERS|HOLDING|PARTICIPACOES|NEGOCIOS|EMPREENDIMENTOS|IMOVEIS|IMOBILIARIA|INCORPORADORA|ENERGIA|SOLAR|BOMBEIROS|APAE|ASCAN|LIONS|ROTARY|CTG|CONSEPRO|BRIGADA|CORPO)\b|^\d{2}\.\d{3}\.\d{3}/;
export function tipoDoCredor(nome: string, doc: string | null): TipoCredor {
  const n = semAcento(nome.toUpperCase());
  if (/^FOLHA DE PAGAMENTO/.test(n)) return 'FOLHA';
  if (ORGAO.test(n)) return 'ORGAO';
  if (doc && onlyDigits(doc).length === 14) return 'PJ';
  if (PJ.test(n)) return 'PJ';
  return 'PF';
}

// ---------------------------------------------------------------- textos
const ACENTOS: [RegExp, string][] = [
  [/CAO\b/g, 'ÇÃO'], [/COES\b/g, 'ÇÕES'], [/SAO\b/g, 'SÃO'], [/SOES\b/g, 'SÕES'], [/\bSERVICOS?\b/g, 'SERVIÇOS'], [/\bSERVICO\b/g, 'SERVIÇO'],
  [/\bMAQUINAS\b/g, 'MÁQUINAS'], [/\bVEICULOS\b/g, 'VEÍCULOS'], [/\bGENEROS\b/g, 'GÊNEROS'], [/\bPECAS\b/g, 'PEÇAS'],
  [/\bELETRIC/g, 'ELÉTRIC'], [/\bELETRONIC/g, 'ELETRÔNIC'], [/\bTECNIC/g, 'TÉCNIC'], [/\bMEDIC/g, 'MÉDIC'], [/\bHOSPITALAR/g, 'HOSPITALAR'],
  [/\bAGUA\b/g, 'ÁGUA'], [/\bENERGIA ELETRICA\b/g, 'ENERGIA ELÉTRICA'], [/\bPUBLIC/g, 'PÚBLIC'], [/\bJURIDIC/g, 'JURÍDIC'],
  [/\bCONTRIBUICOES\b/g, 'CONTRIBUIÇÕES'], [/\bAUXILIO\b/g, 'AUXÍLIO'], [/\bPATRIMONIO\b/g, 'PATRIMÔNIO'], [/\bDIVIDA\b/g, 'DÍVIDA'],
  [/\bCONSORCIO/g, 'CONSÓRCIO'], [/\bEXERCICIOS\b/g, 'EXERCÍCIOS'], [/\bPREMIACOES\b/g, 'PREMIAÇÕES'], [/\bCOMBUSTIVEIS\b/g, 'COMBUSTÍVEIS'],
  [/\bGRAFIC/g, 'GRÁFIC'], [/\bMATERIAL DE CONSUMO\b/g, 'MATERIAL DE CONSUMO'], [/\bINFORMATICA\b/g, 'INFORMÁTICA'], [/\bAGRICOLA/g, 'AGRÍCOLA'],
  [/\bDIARIAS\b/g, 'DIÁRIAS'], [/\bVENCIMENTOS\b/g, 'VENCIMENTOS'], [/\bOBRIGACOES\b/g, 'OBRIGAÇÕES'], [/\bINDENIZACOES\b/g, 'INDENIZAÇÕES'],
  [/\bPREVIDENCIA/g, 'PREVIDÊNCIA'], [/\bASSISTENCIA/g, 'ASSISTÊNCIA'], [/\bCONSTRUCAO/g, 'CONSTRUÇÃO'], [/\bLOCACAO/g, 'LOCAÇÃO'],
];
function acentuar(t: string) {
  let s = ` ${(t ?? '').toUpperCase()} `;
  for (const [re, v] of ACENTOS) s = s.replace(re, v);
  return s.trim();
}

/** "SECRETARIA MUNICIPAL DA FAZENDA-DEPARTAMENTO DE RECEITAS" → "Secretaria Municipal da Fazenda" */
export function nomeSecretaria(depto: string | undefined) {
  if (!depto) return null;
  const orgao = depto.split(/\s*-\s*/)[0].replace(/^\d+(\.\d+)?\)\s*/, '');
  return nomeEmpresa(acentuar(orgao.replace(/\bSECRET\.\s*MUN\.?\s*/i, 'SECRETARIA MUNICIPAL ').replace(/\bSEC\.\s*/i, 'SECRETARIA ')));
}

/** Descrição de um empenho sem histórico: "Locação de máquinas e equipamentos (Manutenção da Secretaria de Política Urbana)" */
export function descreverLancamento(rubricaDesc: string | undefined, projDesc: string | undefined) {
  const r = limparDescricao(acentuar(rubricaDesc ?? ''));
  const p = projDesc ? limparDescricao(acentuar(projDesc)) : '';
  if (!rubricaDesc && p) return p;
  return p && semAcento(p.toLowerCase()) !== semAcento(r.toLowerCase()) ? `${r} (${p.charAt(0).toLocaleLowerCase('pt-BR') + p.slice(1)})` : r;
}

const SECRETARIA_DA_DIARIA: [RegExp, string][] = [
  [/SAUDE/, 'Saúde'], [/EDUCA/, 'Educação'], [/OBRAS|POLITICA URBANA|URBANISMO/, 'Política Urbana e Obras'], [/AGRICULT/, 'Agricultura'],
  [/ADMINISTR/, 'Administração'], [/ASSIST|DESENV\w* SOCIAL|SOCIAL/, 'Assistência Social'], [/FAZENDA/, 'Fazenda'], [/GABINETE|PREFEIT/, 'Gabinete'],
  [/ESPORT|DESPORT/, 'Esporte'], [/CULTURA|TURISMO/, 'Cultura e Turismo'], [/MEIO AMB/, 'Meio Ambiente'], [/TRANSPORT|RODOVI/, 'Transportes'],
  [/INDUSTRIA|COMERCIO|DESENVOLVIMENTO ECON/, 'Desenvolvimento Econômico'],
];
function secretariaDaDiaria(motivo: string) {
  const m = semAcento(motivo.toUpperCase()).match(/SERVICO D[AOE]S?\s+(.{0,60})/);
  const alvo = m ? m[1] : '';
  return SECRETARIA_DA_DIARIA.find(([re]) => re.test(alvo))?.[1] ?? 'Não informada';
}

/** "PORTO ALEGRE-RS" → "Porto Alegre/RS" */
export function formatarDestino(d: string) {
  const m = (d ?? '').trim().match(/^(.*?)\s*[-/]\s*([A-Za-z]{2})$/);
  return m ? `${nomeEmpresa(m[1])}/${m[2].toUpperCase()}` : nomeEmpresa(d);
}

const SEM_LICITACAO = /dispensa|inexig|chamada p[uú]blica|credenciamento/i;

// ---------------------------------------------------------------- montagem
export interface EntradaSinsoft {
  ano: number;
  hoje: string;
  dir?: string;
  cnpjs: Map<string, CnpjInfo | null>;
  fontesDescritas: string[];
}

/** CNPJs conhecidos pelo nome (contratos e licitações de todos os anos coletados). */
export function cnpjsPorNome(dir = DIR_SINSOFT, anos: number[] = []): Map<string, string> {
  const m = new Map<string, string>();
  const add = (nome: string | null | undefined, doc: string | null | undefined) => {
    const d = onlyDigits(doc);
    if (nome && d.length === 14) m.set(chaveNome(nome), d);
  };
  for (const c of ler<{ contratos: ContratoArq[] }>(join(dir, 'contratos.json'))?.contratos ?? []) add(c.contratado, c.cnpj);
  for (const a of anos) {
    for (const l of ler<{ licitacoes: LicArquivo[] }>(join(dir, String(a), 'licitacoes.json'))?.licitacoes ?? []) {
      for (const v of l.vencedores) add(v.vencedor, v.documento);
      for (const i of l.itens) add(i.vencedor, i.documento);
    }
  }
  return m;
}

function normalizarLicitacao(l: LicArquivo): Licitacao {
  const homologacao = l.vencedores.map((v) => v.data).concat(l.itens.map((i) => i.homologacao)).filter(Boolean).sort()[0] ?? null;
  const itens: Item[] = l.itens.map((i, k) => ({
    codigo: Number(i.item) || k + 1,
    descricao: limparDescricao(i.descricao),
    descricaoCompleta: null,
    itemNormalizado: itemComparavel(i.descricao, i.unidade),
    quantidade: i.quantidade,
    unidade: i.unidade,
    // o portal mostra o valor total homologado do item
    valorUnitario: i.valor && i.quantidade ? centavos(i.valor / i.quantidade) : null,
    valorTotal: i.valor,
  }));
  const objetivo = ocultarPacientes(l.objetivo ?? '');
  return {
    key: `1-${l.ano}-${l.codigo}`,
    entidade: 1,
    ano: l.ano,
    numero: l.codigo,
    modalidade: (l.modalidade ?? 'Não informada').trim(),
    numeroModalidade: l.codigo,
    situacao: l.situacao,
    abertura: l.abertura,
    homologacao,
    prazoInicial: null,
    prazoFinal: null,
    valorEstimado: null,
    valorHomologado: l.vencedores.length ? centavos(l.vencedores.reduce((s, v) => s + v.valor, 0)) : null,
    objetivo: objetivo || null,
    objetivoLimpo: objetivo ? limparDescricao(objetivo) : null,
    semLicitacao: SEM_LICITACAO.test(l.modalidade ?? ''),
    itens,
    raw: { sinsoft: { codigo: l.codigo, ano: l.ano } },
  };
}

/** Totais mensais (pela data do empenho) de um ano coletado — para a comparação com o ano anterior. */
export function mensalDoAno(ano: number, dir = DIR_SINSOFT) {
  let mov: Lanc[] = lerMovimento(ano, dir);
  if (!mov.length) mov = lerApiComoMovimento(ano, dir);
  if (!mov.length) return { mensal: [] as { mes: number; valor: number }[], total: 0 };
  const porMes = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, valor: 0 }));
  let total = 0;
  for (const x of mov) {
    if (!x.empenhado || !x.data || x.data.slice(0, 4) !== String(ano)) continue;
    porMes[Number(x.data.slice(5, 7)) - 1].valor += x.empenhado;
    total += x.empenhado;
  }
  return { mensal: porMes.map((m) => ({ ...m, valor: centavos(m.valor) })), total: centavos(total) };
}

/**
 * Comparação justa com o ano anterior quando as fontes são diferentes. O ano com lançamentos do portal soma tudo o que
 * foi empenhado (inclusive o que ainda não foi entregue), na data do empenho; o ano que só tem a API soma na data da
 * liquidação. Aí os dois anos são comparados pela API: valor liquidado, até o mesmo dia do ano.
 */
export function compararEntregue(ano: number, hoje: string, dir = DIR_SINSOFT): ComparacaoEntregue | null {
  const tem = (a: number, arq: string) => existsSync(join(dir, String(a), arq));
  if (!tem(ano, 'movimento.json') || !tem(ano, 'api.json') || tem(ano - 1, 'movimento.json') || !tem(ano - 1, 'api.json')) return null;
  const liquidacoes = (a: number) => lerApiComoMovimento(a, dir).filter((x) => x.liquidado && x.data?.startsWith(String(a)));
  const doAno = liquidacoes(ano);
  const doAnterior = liquidacoes(ano - 1);
  if (!doAno.length || !doAnterior.length) return null;
  const ultima = (datas: (string | null)[]) => datas.filter((d) => d?.startsWith(String(ano))).sort().at(-1)!;
  // último dia presente nas duas coletas do ano (se uma delas atrasar, o corte recua junto)
  const ate = ano < Number(hoje.slice(0, 4)) ? `${ano}-12-31`
    : [ultima(doAno.map((x) => x.data)), ultima(lerMovimento(ano, dir).map((x) => x.data))].sort()[0];
  const somar = (ls: Lanc[], fim: string) => {
    const m = Array<number>(12).fill(0);
    for (const x of ls) if (x.data!.slice(5) <= fim) m[Number(x.data!.slice(5, 7)) - 1] += x.liquidado;
    return m.map(centavos);
  };
  return { ate, atual: somar(doAno, ate.slice(5)), anterior: somar(doAnterior, ate.slice(5)), anteriorInteiro: somar(doAnterior, '12-31') };
}

export function montarBundleSinsoft(e: EntradaSinsoft): Bundle {
  const dir = e.dir ?? DIR_SINSOFT;
  const pasta = join(dir, String(e.ano));
  let mov = lerMovimento(e.ano, dir) as (Lanc & { rubricaDesc: string; projDesc: string })[];
  const soApi = !mov.length;
  // Sem os lançamentos do portal (fora do ar, ou anos em que as páginas de despesa não abrem): só a API.
  const SEM_DETALHE = 'Despesa sem detalhe nos dados abertos da prefeitura';
  if (soApi) mov = lerApiComoMovimento(e.ano, dir);
  if (!mov.length) throw new Error(`sem lançamentos em ${pasta}/movimento.json (rode scripts/coletar_sinsoft.py --ano ${e.ano})`);
  const deptos = new Map((ler<{ deptos: { codigo: string; nome: string }[] }>(join(pasta, 'deptos.json'))?.deptos ?? []).map((d) => [d.codigo, d.nome]));
  const codigos = new Map((ler<{ fornecedores: { codigo: string; nome: string }[] }>(join(pasta, 'fornecedores.json'))?.fornecedores ?? []).map((f) => [chaveNome(f.nome), f.codigo]));
  const licsArq = ler<{ licitacoes: LicArquivo[] }>(join(pasta, 'licitacoes.json'))?.licitacoes ?? [];
  const contratosArq = ler<{ contratos: ContratoArq[] }>(join(dir, 'contratos.json'))?.contratos ?? [];
  const diariasArq = ler<{ diarias: DiariaArq[] }>(join(pasta, 'diarias.json'))?.diarias ?? [];
  const docs = cnpjsPorNome(dir, [e.ano, e.ano - 1]);

  const licitacoes = licsArq.map(normalizarLicitacao);
  const licDoEmpenho = new Map<number, Licitacao>();
  licsArq.forEach((l, i) => { for (const n of l.empenhos) if (!licDoEmpenho.has(n)) licDoEmpenho.set(n, licitacoes[i]); });

  // ---- empenhos: agrega os lançamentos (empenho, liquidações, pagamentos, anulações) por número
  const porNumero = new Map<number, typeof mov>();
  for (const x of mov) porNumero.set(x.empenho, [...(porNumero.get(x.empenho) ?? []), x]);

  const fornecedores = new Map<string, Fornecedor>();
  const empenhos: Empenho[] = [];
  for (const [numero, ls] of porNumero) {
    const comValor = ls.filter((x) => x.empenhado > 0);
    const base = comValor[0] ?? ls[0];
    const datasEmp = comValor.map((x) => x.data).filter(Boolean).sort() as string[];
    const dataEmpenho = datasEmp[0] ?? (ls.map((x) => x.data).filter(Boolean).sort()[0] as string | undefined) ?? null;
    if (dataEmpenho && dataEmpenho.slice(0, 4) !== String(e.ano)) continue; // lançamentos de restos de anos anteriores
    const nomeBruto = base.fornecedor;
    const k = chaveNome(nomeBruto);
    const cnpj = docs.get(k) ?? null;
    // salários, férias e encargos (elemento 3.1) saem em nome de cada servidor: entram como folha, sem nome
    // (só com a API, sem rubrica: previdência e encargos da folha pelo nome do credor)
    const tipo = /^31/.test(base.rubrica ?? '') || (soApi && /^(FUNPREV|FNDO PREV|INSS\b|PASEP\b)/.test(semAcento(nomeBruto.toUpperCase())))
      ? 'FOLHA' : tipoDoCredor(nomeBruto, cnpj);
    const id = tipo === 'FOLHA' ? 'FOLHA' : cnpj ?? `S${codigos.get(k) ?? hashCurto(k)}`;
    const credorNome = tipo === 'FOLHA' ? 'Servidores municipais (folha e encargos)' : tipo === 'PF' ? 'Pessoa física' : nomeEmpresa(nomeBruto);
    if (!fornecedores.has(id)) {
      const info = cnpj ? e.cnpjs.get(cnpj) : null;
      fornecedores.set(id, {
        cpfCnpj: id,
        tipo,
        nome: info?.razao_social && tipo === 'PJ' ? nomeEmpresa(info.razao_social) : credorNome,
        nomeFantasia: info?.nome_fantasia ? nomeEmpresa(info.nome_fantasia) : null,
        dataAbertura: info?.data_inicio_atividade ?? null,
        cnae: info?.cnae_fiscal_descricao ?? null,
        municipio: info?.municipio ? nomeEmpresa(info.municipio) : null,
        uf: info?.uf ?? null,
        situacao: info?.descricao_situacao_cadastral ?? null,
      });
    }
    const lic = licDoEmpenho.get(numero);
    const descricaoOriginal = [base.rubricaDesc, base.projDesc].filter(Boolean).join(' / ');
    const descricao = lic?.objetivoLimpo ?? (soApi ? SEM_DETALHE : descreverLancamento(base.rubricaDesc, base.projDesc));
    const secretaria = nomeSecretaria(deptos.get(base.orgao)) ?? null;
    const categoria: Categoria = tipo === 'FOLHA' ? 'folha' : categorizar(soApi ? `${lic?.objetivo ?? ''} ${nomeBruto}` : `${descricao} ${descricaoOriginal}`, base.rubrica, secretaria);
    const soma = (c: 'empenhado' | 'liquidado' | 'pago') => centavos(ls.reduce((s, x) => s + x[c], 0));
    const pagos = ls.filter((x) => x.pago > 0 && x.data).map((x) => x.data!).sort();
    const aplica = tipo === 'PJ' || tipo === 'PF';
    empenhos.push({
      key: `${e.ano}-${numero}`,
      entidade: 1,
      ano: e.ano,
      numero,
      dataEmpenho,
      dataAproximada: soApi,
      dataLicitacao: lic?.homologacao ?? null,
      cpfCnpj: id,
      tipoCredor: tipo,
      credorNome: fornecedores.get(id)!.nome,
      descricaoOriginal,
      descricao,
      fonteRecurso: nomeVinculo(ls.map((x) => x.vinculo)),
      secretaria,
      elemento: base.rubrica,
      categoria,
      modalidade: lic?.modalidade ?? null,
      numeroLicitacao: lic?.numero ?? null,
      licitacaoKey: lic?.key ?? null,
      semLicitacao: aplica && categoria !== 'diarias' && !!lic?.semLicitacao,
      valorEmpenhado: soma('empenhado'),
      valorLiquidado: soma('liquidado'),
      valorPago: soma('pago'),
      dataUltimoPagamento: pagos.at(-1) ?? null,
      origem: ['sinsoft'],
      raw: {},
    });
  }

  // ---- contratos: aditivos de valor dentro da mesma vigência (o portal mostra o valor atualizado do contrato)
  const contratos: Contrato[] = [];
  const porNumeroContrato = new Map<string, ContratoArq[]>();
  for (const c of contratosArq) porNumeroContrato.set(c.numero, [...(porNumeroContrato.get(c.numero) ?? []), c]);
  for (const [numero, cs] of porNumeroContrato) {
    const originais = cs.filter((c) => /^CONTRATO$/i.test(c.termo.trim()));
    if (originais.length !== 1 || !originais[0].cnpj) continue;
    // (o.cnpj abaixo é sempre string)
    const o = originais[0];
    const cnpjO = o.cnpj as string;
    const anoC = Number(numero.split('/')[1]) || Number(o.assinatura?.slice(0, 4));
    const deValor = cs.filter((c) => /ADITIVO.*VALOR|ADIIVO.*VALOR|ADTIVO.*VALOR/i.test(c.termo) && !/_/.test(c.termo) && c.fim === o.fim && c.valor > o.valor)
      .sort((a, b) => (a.assinatura ?? '').localeCompare(b.assinatura ?? ''));
    const ultimo = deValor.at(-1);
    contratos.push({
      key: `${anoC}-${numero}`,
      ano: anoC,
      numero,
      cpfCnpj: cnpjO,
      objeto: limparDescricao(o.objeto),
      valorInicial: o.valor,
      dataAssinatura: o.assinatura,
      licitacaoKey: null,
      aditivos: ultimo ? [{ numero: deValor.length, data: ultimo.assinatura ?? o.assinatura ?? '', tipo: 'valor', valor: centavos(ultimo.valor - o.valor), justificativa: `${deValor.length} aditivo(s) de valor na mesma vigência` }] : [],
    });
    if (!fornecedores.has(cnpjO)) {
      const info = e.cnpjs.get(cnpjO);
      fornecedores.set(cnpjO, {
        cpfCnpj: cnpjO, tipo: 'PJ', nome: nomeEmpresa(info?.razao_social ?? o.contratado), nomeFantasia: null,
        dataAbertura: info?.data_inicio_atividade ?? null, cnae: info?.cnae_fiscal_descricao ?? null,
        municipio: info?.municipio ? nomeEmpresa(info.municipio) : null, uf: info?.uf ?? null, situacao: info?.descricao_situacao_cadastral ?? null,
      });
    }
  }

  // ---- diárias
  const diarias: Diaria[] = diariasArq.filter((d) => d.dataInicial?.startsWith(String(e.ano))).map((d) => ({
    dataSaida: d.dataInicial,
    dataRetorno: d.dataFinal,
    servidor: null,
    cargo: nomeEmpresa(d.cargo),
    secretaria: secretariaDaDiaria(d.motivo),
    destino: formatarDestino(d.destino),
    motivo: limparDescricao(ocultarPacientes(d.motivo)),
    quantidade: d.quantidade,
    valorUnitario: d.quantidade ? centavos(d.valor / d.quantidade) : null,
    valorTotal: d.valor,
    numeroEmpenho: null,
    ano: e.ano,
    chave: hashCurto(`${d.dataInicial}|${d.cargo}|${d.destino}|${d.valor}|${d.motivo.slice(0, 40)}`),
  }));

  const anterior = mensalDoAno(e.ano - 1, dir);
  const qualidade: Qualidade = {
    datas: soApi ? 'aproximadas' : 'exatas',
    erroMedianoDias: soApi ? null : 0,
    erroP90Dias: soApi ? null : 0,
    pagamentos: true,
    secretarias: !soApi,
    modalidades: 'parciais',
    fontes: soApi ? ['API de dados abertos da Prefeitura de Nonoai (pagamentos por empenho)', ...e.fontesDescritas.slice(1)] : e.fontesDescritas,
    ...(soApi ? { notaDatas: 'Datas aproximadas: os dados abertos trazem a data em que cada despesa foi liquidada (serviço ou produto entregue), não a do empenho. O detalhe completo entra quando o portal da prefeitura voltar a responder.' } : {}),
  };
  const listaFornecedores = [...fornecedores.values()];
  const alertas = detectarAlertas({ ano: e.ano, empenhos, fornecedores: listaFornecedores, licitacoes, contratos });
  return {
    ano: e.ano,
    empenhos,
    fornecedores: listaFornecedores,
    licitacoes,
    contratos,
    diarias,
    alertas,
    historicoAnterior: anterior.mensal,
    comparacaoEntregue: compararEntregue(e.ano, e.hoje, dir),
    anteriorTotal: anterior.total,
    qualidade,
  };
}
