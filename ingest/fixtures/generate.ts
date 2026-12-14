// Gera dados de EXEMPLO nos formatos exatos das fontes reais:
//   sys523-empenhos-2026.json      → igual a /webresources/api/consultar-empenhos
//   sys523-licitacoes-{ano}.json   → igual a /webresources/api/consultar-licitacoes
//   tce-empenhos-2026.csv          → layout PRESUMIDO do SIAPC/TCE-RS (ver sources/tce-rs.ts)
//   cnpj.json                      → igual à BrasilAPI /api/cnpj/v1/{cnpj}
//   contratos-2026.json, diarias-2026.csv, historico-2025.json
//
// Empresas, CNPJs, CPFs e valores são FICTÍCIOS. Os CNPJs têm dígito verificador
// propositalmente inválido para nunca coincidirem com uma empresa real.
// Uso: npm run fixtures

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join(process.cwd(), 'ingest/fixtures/data');
const ANO = 2026;
const HOJE = '2026-12-12'; // último dia com movimento no exemplo

// ---------------------------------------------------------------- aleatório determinístico
let seed = 20261214;
const rnd = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const entre = (a: number, b: number) => a + (b - a) * rnd();
const int = (a: number, b: number) => Math.floor(entre(a, b + 1));
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const r2 = (n: number) => Math.round(n * 100) / 100;
const varia = (v: number, p = 0.12) => r2(v * entre(1 - p, 1 + p));

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
const somaDias = (s: string, n: number) => iso(new Date(d(s).getTime() + n * 86400000));
const util = (s: string) => { let x = s; while ([0, 6].includes(d(x).getUTCDay())) x = somaDias(x, 1); return x; };
const diaDoMes = (m: number, dia: number) => util(`${ANO}-${String(m).padStart(2, '0')}-${String(Math.min(dia, 28)).padStart(2, '0')}`);
const br = (s: string) => s.split('-').reverse().join('/');
const num = (n: number) => n.toFixed(2).replace('.', ',');
const ateHoje = (s: string) => s <= HOJE;

// ---------------------------------------------------------------- documentos fictícios
function dvCnpj(base12: string) {
  const calc = (b: string, pesos: number[]) => {
    const s = b.split('').reduce((acc, c, i) => acc + Number(c) * pesos[i], 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(base12 + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${d1}${d2}`;
}
const usados = new Set<string>();
function cnpjFicticio() {
  for (;;) {
    const raiz = String(int(11, 98)) + String(int(100000, 999999));
    const base = `${raiz}0001`;
    const dv = dvCnpj(base);
    const invalido = `${dv[0]}${(Number(dv[1]) + 1 + int(0, 7)) % 10}`; // nunca bate com o DV real
    const c = base + invalido;
    if (!usados.has(c)) { usados.add(c); return c; }
  }
}
const cpfFicticio = () => `${int(100, 999)}${int(100, 999)}${int(100, 999)}${int(10, 99)}`;

// ---------------------------------------------------------------- fornecedores fictícios
interface Sup { cnpj: string; razao: string; fantasia?: string; abertura: string; cnae: string; cidade: string; uf?: string }
const S = (razao: string, abertura: string, cnae: string, cidade: string, fantasia?: string, uf = 'RS'): Sup =>
  ({ cnpj: cnpjFicticio(), razao, abertura, cnae, cidade, uf, fantasia });

const F = {
  posto1: S('AUTO POSTO BRISAVERDE LTDA', '2009-03-11', 'Comércio varejista de combustíveis para veículos automotores', 'Gaurama', 'POSTO BRISAVERDE'),
  posto2: S('COMERCIO DE COMBUSTIVEIS TREVO NORTE LTDA', '2014-06-02', 'Comércio varejista de combustíveis para veículos automotores', 'Erechim'),
  posto3: S('POSTO DE SERVICOS COLMEIA LTDA', '2017-09-20', 'Comércio varejista de combustíveis para veículos automotores', 'Getúlio Vargas'),
  construtora: S('CONSTRUTORA VALMORBI LTDA', '2006-02-14', 'Construção de rodovias e ferrovias', 'Erechim'),
  calcamento: S('PAVIMENTADORA ZANETRIN LTDA', '2012-08-30', 'Obras de urbanização - ruas, praças e calçadas', 'Passo Fundo'),
  pedreira: S('MINERACAO PEDRA ALTA SERRANA LTDA', '1998-05-04', 'Extração de basalto e beneficiamento associado', 'Gaurama'),
  maquinas: S('TERRAPLENAGEM IRMAOS DOVIGI LTDA', '2011-04-19', 'Obras de terraplenagem', 'Gaurama'),
  reformas: S('CONSTRUTORA E REFORMAS LUMIARA LTDA', '2015-10-07', 'Construção de edifícios', 'Erechim'),
  farma1: S('PHARMAVITA DISTRIBUIDORA DE MEDICAMENTOS LTDA', '2003-07-21', 'Comércio atacadista de medicamentos e drogas de uso humano', 'Porto Alegre'),
  farma2: S('DISTRIMED ALTAVISTA LTDA', '2010-01-12', 'Comércio atacadista de medicamentos e drogas de uso humano', 'Passo Fundo'),
  farma3: S('CIRURGICA BELLAFONTE LTDA', '2008-11-03', 'Comércio atacadista de instrumentos e materiais para uso médico, cirúrgico, hospitalar e de laboratórios', 'Caxias do Sul'),
  clinica: S('CLINICA MEDICA SANVITALE LTDA', '2016-03-15', 'Atividade médica ambulatorial restrita a consultas', 'Erechim'),
  hospital: S('ASSOCIACAO HOSPITALAR BENEFICENTE VIDA PLENA', '1972-06-10', 'Atividades de atendimento hospitalar', 'Getúlio Vargas'),
  consorcio: S('CONSORCIO INTERMUNICIPAL DE SAUDE DA REGIAO NORTE', '2001-09-01', 'Administração pública em geral', 'Erechim'),
  vans: S('TRANSPORTES SAUDEMOVEL LTDA', '2013-02-25', 'Transporte rodoviário coletivo de passageiros, sob regime de fretamento, intermunicipal', 'Gaurama'),
  merenda1: S('NUTRIBEM COMERCIO DE ALIMENTOS LTDA', '2007-05-18', 'Comércio atacadista de produtos alimentícios em geral', 'Erechim'),
  merenda2: S('MERCADO BOA COLHEITA LTDA', '1996-12-02', 'Comércio varejista de mercadorias em geral - supermercados', 'Gaurama'),
  coop: S('COOPERATIVA DOS AGRICULTORES FAMILIARES TERRA VIVA', '2012-04-09', 'Comércio atacadista de frutas, verduras, raízes, tubérculos, hortaliças e legumes frescos', 'Gaurama'),
  transpEscolar: S('TRANSPORTE ESCOLAR CAMINHO CERTO LTDA', '2004-01-26', 'Transporte escolar', 'Gaurama'),
  uniformes: S('MALHARIA FIOBELO LTDA', '2009-08-14', 'Confecção de peças do vestuário', 'Erechim'),
  papelaria: S('LIVRARIA E PAPELARIA PAGINA NOVA LTDA', '2011-03-01', 'Comércio varejista de artigos de papelaria', 'Passo Fundo'),
  som: S('SONORA EVENTOS E PRODUCOES LTDA', '2018-07-23', 'Aluguel de palcos, coberturas e outras estruturas de uso temporário, exceto andaimes', 'Erechim'),
  show: S('ESTRELA DO PAMPA PRODUCOES ARTISTICAS LTDA', '2015-04-30', 'Produção musical', 'Porto Alegre'),
  palco: S('ESTRUTURAS PARA EVENTOS MONTAFORTE LTDA', '2016-10-11', 'Aluguel de palcos, coberturas e outras estruturas de uso temporário, exceto andaimes', 'Passo Fundo'),
  decor: S('DECORLUZ ILUMINACAO DECORATIVA LTDA', '2012-09-17', 'Comércio varejista de artigos de iluminação', 'Caxias do Sul'),
  vitalis: S('VITALIS DISTRIBUIDORA DE ALIMENTOS LTDA', '2026-08-03', 'Comércio atacadista de produtos alimentícios em geral', 'Erechim'),
  energia: S('COMPANHIA DE ENERGIA NORTE GAUCHO S.A.', '1997-11-20', 'Distribuição de energia elétrica', 'Passo Fundo'),
  software: S('SISTEMAS DE GESTAO PUBLICA INTEGRADA LTDA', '2002-02-08', 'Desenvolvimento e licenciamento de programas de computador não-customizáveis', 'Erechim'),
  advocacia: S('MOREIRA & PASQUALI ADVOGADOS ASSOCIADOS', '2010-06-21', 'Serviços advocatícios', 'Passo Fundo'),
  lixo: S('ECOVALE COLETA E TRANSPORTE DE RESIDUOS LTDA', '2009-04-03', 'Coleta de resíduos não-perigosos', 'Erechim'),
  expediente: S('PAPELARIA E INFORMATICA PONTO MAIS LTDA', '2014-11-12', 'Comércio varejista de artigos de papelaria', 'Gaurama'),
  pecas: S('AUTO PECAS E MECANICA ENGRENAGEM LTDA', '2005-08-08', 'Serviços de manutenção e reparação mecânica de veículos automotores', 'Gaurama'),
  agro: S('AGROCOMERCIAL CAMPO FORTE LTDA', '2003-03-27', 'Comércio atacadista de defensivos agrícolas, adubos, fertilizantes e corretivos do solo', 'Getúlio Vargas'),
  telecom: S('TELECOM SUL CONECTA S.A.', '1999-05-05', 'Telefonia fixa comutada - STFC', 'Porto Alegre'),
  veiculos: S('COMERCIAL DE VEICULOS PESADOS RODOSUL LTDA', '2001-10-15', 'Comércio a varejo de caminhões novos', 'Passo Fundo'),
  ambulancias: S('AUTOMOTIVA SERRA GAUCHA VEICULOS LTDA', '2007-03-19', 'Comércio a varejo de automóveis, camionetas e utilitários novos', 'Caxias do Sul'),
  tratores: S('MAQUINAS AGRICOLAS E RODOVIARIAS TRATORSUL LTDA', '1994-08-22', 'Comércio atacadista de máquinas e equipamentos para uso agropecuário', 'Erechim'),
};

// ---------------------------------------------------------------- licitações (formato sys523)
type Modal = 'Pregão Eletrônico' | 'Concorrência Eletrônica' | 'Dispensa Pequeno Valor' | 'Dispensa Exceto Pequeno Valor' | 'Inexigibilidade';
interface LicIn { proc: number; modal: Modal; nm: number; abertura: string; homolog: string; objetivo: string; valor: number; itens?: [string, number, string, number][]; ano?: number; situacao?: string }
const licitacoes: LicIn[] = [];
const L = (x: LicIn) => { licitacoes.push(x); return x.proc; };

const lic = {
  juridico: L({ proc: 1, modal: 'Inexigibilidade', nm: 1, abertura: '2026-01-06', homolog: '2026-01-09', objetivo: 'CONTRATAÇÃO DE ASSESSORIA JURÍDICA ESPECIALIZADA EM DIREITO PÚBLICO MUNICIPAL', valor: 84000 }),
  plantoes: L({ proc: 2, modal: 'Inexigibilidade', nm: 2, abertura: '2026-01-08', homolog: '2026-01-14', objetivo: 'CREDENCIAMENTO DE PESSOA JURÍDICA PARA PRESTAÇÃO DE PLANTÕES MÉDICOS NA UNIDADE BÁSICA DE SAÚDE', valor: 912000 }),
  medicamentos: L({ proc: 3, modal: 'Pregão Eletrônico', nm: 1, abertura: '2026-01-20', homolog: '2026-02-03', objetivo: 'REGISTRO DE PREÇOS PARA AQUISIÇÃO DE MEDICAMENTOS DA FARMÁCIA BÁSICA MUNICIPAL', valor: 948500,
    itens: [['DIPIRONA SÓDICA 500MG COMPRIMIDO', 60000, 'CP', 0.11], ['LOSARTANA POTÁSSICA 50MG', 90000, 'CP', 0.07], ['METFORMINA 850MG', 80000, 'CP', 0.09], ['AMOXICILINA 500MG CÁPSULA', 30000, 'CP', 0.29]] }),
  transpEscolar: L({ proc: 4, modal: 'Pregão Eletrônico', nm: 2, abertura: '2026-01-22', homolog: '2026-02-06', objetivo: 'CONTRATAÇÃO DE TRANSPORTE ESCOLAR PARA ALUNOS DA REDE MUNICIPAL E ESTADUAL - ROTAS 1 A 6', valor: 1639000 }),
  combustivel1: L({ proc: 6, modal: 'Pregão Eletrônico', nm: 3, abertura: '2026-01-28', homolog: '2026-02-12', objetivo: 'REGISTRO DE PREÇOS PARA AQUISIÇÃO DE COMBUSTÍVEIS PARA A FROTA MUNICIPAL', valor: 1035000,
    itens: [['ÓLEO DIESEL S10', 120000, 'LT', 6.19], ['GASOLINA COMUM', 45000, 'LT', 6.49]] }),
  merenda: L({ proc: 7, modal: 'Pregão Eletrônico', nm: 4, abertura: '2026-02-02', homolog: '2026-02-19', objetivo: 'REGISTRO DE PREÇOS PARA AQUISIÇÃO DE GÊNEROS ALIMENTÍCIOS PARA A MERENDA ESCOLAR', valor: 312000,
    itens: [['ARROZ PARBOILIZADO TIPO 1 PCT 5KG', 900, 'PCT', 24.9], ['FEIJÃO PRETO TIPO 1 KG', 1600, 'KG', 7.8], ['CARNE BOVINA MOÍDA KG', 2400, 'KG', 36.5]] }),
  agriFamiliar: L({ proc: 8, modal: 'Dispensa Exceto Pequeno Valor', nm: 1, abertura: '2026-02-05', homolog: '2026-02-20', objetivo: 'CHAMADA PÚBLICA PARA AQUISIÇÃO DE GÊNEROS DA AGRICULTURA FAMILIAR PARA A ALIMENTAÇÃO ESCOLAR (PNAE)', valor: 61200 }),
  pavimentacao: L({ proc: 9, modal: 'Concorrência Eletrônica', nm: 1, abertura: '2026-02-24', homolog: '2026-03-18', objetivo: 'EXECUÇÃO DE PAVIMENTAÇÃO ASFÁLTICA EM CBUQ NA ESTRADA DA LINHA 04 E ACESSOS, COM DRENAGEM E SINALIZAÇÃO', valor: 1480000 }),
  brita: L({ proc: 10, modal: 'Pregão Eletrônico', nm: 5, abertura: '2026-02-26', homolog: '2026-03-10', objetivo: 'REGISTRO DE PREÇOS PARA AQUISIÇÃO DE BRITA E PEDRA IRREGULAR PARA MANUTENÇÃO DE ESTRADAS E CALÇAMENTOS', valor: 642000,
    itens: [['BRITA Nº 1', 3200, 'M3', 118.0], ['PEDRA IRREGULAR DE BASALTO PARA CALÇAMENTO', 6000, 'M2', 38.5]] }),
  maquinas: L({ proc: 11, modal: 'Pregão Eletrônico', nm: 6, abertura: '2026-03-03', homolog: '2026-03-17', objetivo: 'REGISTRO DE PREÇOS PARA CONTRATAÇÃO DE HORAS-MÁQUINA DE RETROESCAVADEIRA E ESCAVADEIRA HIDRÁULICA', valor: 468000,
    itens: [['HORA MÁQUINA RETROESCAVADEIRA COM OPERADOR', 1200, 'HR', 215.0], ['HORA MÁQUINA ESCAVADEIRA HIDRÁULICA COM OPERADOR', 620, 'HR', 340.0]] }),
  matEscolar: L({ proc: 12, modal: 'Pregão Eletrônico', nm: 7, abertura: '2026-01-12', homolog: '2026-01-27', objetivo: 'AQUISIÇÃO DE MATERIAL ESCOLAR E DIDÁTICO PARA AS ESCOLAS MUNICIPAIS', valor: 118400 }),
  calcamento: L({ proc: 14, modal: 'Concorrência Eletrônica', nm: 2, abertura: '2026-04-07', homolog: '2026-04-30', objetivo: 'EXECUÇÃO DE CALÇAMENTO COM PEDRAS BASÁLTICAS IRREGULARES EM ESTRADAS DE 17 COMUNIDADES DO INTERIOR', valor: 1118000 }),
  uniformes: L({ proc: 15, modal: 'Pregão Eletrônico', nm: 8, abertura: '2026-03-09', homolog: '2026-03-24', objetivo: 'AQUISIÇÃO DE UNIFORMES ESCOLARES', valor: 86900 }),
  capela: L({ proc: 18, modal: 'Concorrência Eletrônica', nm: 3, abertura: '2026-05-12', homolog: '2026-06-02', objetivo: 'REFORMA E MODERNIZAÇÃO DA CAPELA ECUMÊNICA MUNICIPAL', valor: 185400 }),
  lixo: L({ proc: 5, modal: 'Concorrência Eletrônica', nm: 4, abertura: '2025-12-02', homolog: '2026-01-05', objetivo: 'COLETA, TRANSPORTE E DESTINAÇÃO FINAL DE RESÍDUOS SÓLIDOS URBANOS', valor: 720000 }),
  pecas: L({ proc: 13, modal: 'Pregão Eletrônico', nm: 9, abertura: '2026-02-10', homolog: '2026-02-25', objetivo: 'REGISTRO DE PREÇOS PARA PEÇAS E SERVIÇOS DE MANUTENÇÃO DA FROTA MUNICIPAL', valor: 410000 }),
  software: L({ proc: 16, modal: 'Pregão Eletrônico', nm: 10, abertura: '2026-01-05', homolog: '2026-01-19', objetivo: 'LOCAÇÃO DE SISTEMAS INTEGRADOS DE GESTÃO PÚBLICA', valor: 264000 }),
  expediente: L({ proc: 17, modal: 'Pregão Eletrônico', nm: 11, abertura: '2026-02-16', homolog: '2026-03-02', objetivo: 'AQUISIÇÃO DE MATERIAL DE EXPEDIENTE E SUPRIMENTOS DE INFORMÁTICA', valor: 74800 }),
  agro: L({ proc: 19, modal: 'Pregão Eletrônico', nm: 12, abertura: '2026-04-14', homolog: '2026-04-28', objetivo: 'AQUISIÇÃO DE CALCÁRIO E SEMENTES PARA O PROGRAMA MUNICIPAL DE INCENTIVO À AGRICULTURA', valor: 228000 }),
  vans: L({ proc: 20, modal: 'Pregão Eletrônico', nm: 13, abertura: '2026-01-15', homolog: '2026-01-30', objetivo: 'TRANSPORTE DE PACIENTES PARA CONSULTAS E EXAMES ESPECIALIZADOS', valor: 336000 }),
  combustivel2: L({ proc: 21, modal: 'Pregão Eletrônico', nm: 14, abertura: '2026-07-21', homolog: '2026-08-10', objetivo: 'REGISTRO DE PREÇOS COMPLEMENTAR PARA AQUISIÇÃO DE COMBUSTÍVEIS - 2º SEMESTRE', valor: 402000,
    itens: [['ÓLEO DIESEL S10', 48000, 'LT', 6.05], ['GASOLINA COMUM', 18000, 'LT', 6.39]] }),
  dieselEmerg: L({ proc: 24, modal: 'Dispensa Exceto Pequeno Valor', nm: 2, abertura: '2026-09-11', homolog: '2026-09-15', objetivo: 'AQUISIÇÃO EMERGENCIAL DE ÓLEO DIESEL S10 PARA A FROTA DE MÁQUINAS - ESGOTAMENTO DA ATA VIGENTE', valor: 59920,
    itens: [['ÓLEO DIESEL S10', 8000, 'LT', 7.49]] }),
  palco: L({ proc: 26, modal: 'Pregão Eletrônico', nm: 15, abertura: '2026-10-06', homolog: '2026-10-20', objetivo: 'LOCAÇÃO DE ESTRUTURA DE PALCO, TENDAS E GERADOR PARA EVENTOS DO CALENDÁRIO MUNICIPAL', valor: 46200 }),
  cestas: L({ proc: 27, modal: 'Dispensa Exceto Pequeno Valor', nm: 3, abertura: '2026-09-29', homolog: '2026-10-02', objetivo: 'AQUISIÇÃO DE CESTAS BÁSICAS PARA FAMÍLIAS EM SITUAÇÃO DE VULNERABILIDADE SOCIAL', valor: 58900 }),
  cestas2: L({ proc: 30, modal: 'Dispensa Pequeno Valor', nm: 4, abertura: '2026-11-05', homolog: '2026-11-09', objetivo: 'AQUISIÇÃO DE CESTAS BÁSICAS - COMPLEMENTAÇÃO', valor: 12400 }),
  som1: L({ proc: 31, modal: 'Dispensa Pequeno Valor', nm: 5, abertura: '2026-11-17', homolog: '2026-11-18', objetivo: 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O ENCONTRO MUNICIPAL DE CORAIS', valor: 18400 }),
  som2: L({ proc: 32, modal: 'Dispensa Pequeno Valor', nm: 6, abertura: '2026-11-24', homolog: '2026-11-25', objetivo: 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O NATAL ILUMINADO', valor: 17950 }),
  som3: L({ proc: 33, modal: 'Dispensa Pequeno Valor', nm: 7, abertura: '2026-12-01', homolog: '2026-12-02', objetivo: 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O FESTIVAL LITERÁRIO (FLAG)', valor: 19300 }),
  som4: L({ proc: 34, modal: 'Dispensa Pequeno Valor', nm: 8, abertura: '2026-12-08', homolog: '2026-12-09', objetivo: 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O ANIVERSÁRIO DO MUNICÍPIO', valor: 16800 }),
  decor: L({ proc: 29, modal: 'Dispensa Pequeno Valor', nm: 9, abertura: '2026-11-03', homolog: '2026-11-05', objetivo: 'AQUISIÇÃO DE DECORAÇÃO NATALINA COM ILUMINAÇÃO DE LED PARA PRAÇAS E PRÉDIOS PÚBLICOS', valor: 38600 }),
  show: L({ proc: 35, modal: 'Inexigibilidade', nm: 3, abertura: '2026-11-10', homolog: '2026-11-16', objetivo: 'CONTRATAÇÃO DE SHOW ARTÍSTICO PARA A COMEMORAÇÃO DO ANIVERSÁRIO DO MUNICÍPIO EM 15 DE DEZEMBRO', valor: 98000 }),
  caminhao: L({ proc: 22, modal: 'Pregão Eletrônico', nm: 16, abertura: '2026-05-19', homolog: '2026-06-03', objetivo: 'AQUISIÇÃO DE CAMINHÃO BASCULANTE 0 KM PARA A SECRETARIA DE OBRAS (EMENDA PARLAMENTAR)', valor: 685000 }),
  ambulanciaNova: L({ proc: 23, modal: 'Pregão Eletrônico', nm: 17, abertura: '2026-06-09', homolog: '2026-06-24', objetivo: 'AQUISIÇÃO DE AMBULÂNCIA TIPO A - SIMPLES REMOÇÃO', valor: 289000 }),
  retro: L({ proc: 25, modal: 'Pregão Eletrônico', nm: 18, abertura: '2026-07-07', homolog: '2026-07-22', objetivo: 'AQUISIÇÃO DE RETROESCAVADEIRA 4X4 0 HORA', valor: 598000 }),
  microonibus: L({ proc: 36, modal: 'Pregão Eletrônico', nm: 19, abertura: '2026-03-16', homolog: '2026-03-31', objetivo: 'AQUISIÇÃO DE MICRO-ÔNIBUS ESCOLAR COM ACESSIBILIDADE', valor: 410000 }),
  escola: L({ proc: 37, modal: 'Concorrência Eletrônica', nm: 5, abertura: '2026-06-16', homolog: '2026-07-08', objetivo: 'AMPLIAÇÃO DE ESCOLA MUNICIPAL DE ENSINO FUNDAMENTAL - QUATRO SALAS DE AULA E SANITÁRIOS', valor: 1158000 }),
  ambulancia: L({ proc: 28, modal: 'Dispensa Pequeno Valor', nm: 10, abertura: '2026-10-14', homolog: '2026-10-15', objetivo: 'MANUTENÇÃO CORRETIVA DA AMBULÂNCIA DA SECRETARIA DE SAÚDE', valor: 14650 }),
};
// Licitações do ano anterior (histórico de preço unitário)
const licitacoes2025: LicIn[] = [
  { ano: 2025, proc: 7, modal: 'Pregão Eletrônico', nm: 3, abertura: '2025-02-03', homolog: '2025-02-17', objetivo: 'REGISTRO DE PREÇOS PARA AQUISIÇÃO DE COMBUSTÍVEIS PARA A FROTA MUNICIPAL', valor: 940000,
    itens: [['ÓLEO DIESEL S10', 115000, 'LT', 5.98], ['GASOLINA COMUM', 42000, 'LT', 6.29]] },
  { ano: 2025, proc: 12, modal: 'Pregão Eletrônico', nm: 6, abertura: '2025-03-10', homolog: '2025-03-24', objetivo: 'REGISTRO DE PREÇOS PARA CONTRATAÇÃO DE HORAS-MÁQUINA', valor: 402000,
    itens: [['HORA MÁQUINA RETROESCAVADEIRA COM OPERADOR', 1100, 'HR', 198.0], ['HORA MÁQUINA ESCAVADEIRA HIDRÁULICA COM OPERADOR', 600, 'HR', 322.0]] },
  { ano: 2025, proc: 9, modal: 'Pregão Eletrônico', nm: 4, abertura: '2025-02-20', homolog: '2025-03-06', objetivo: 'REGISTRO DE PREÇOS PARA AQUISIÇÃO DE BRITA E PEDRA IRREGULAR', valor: 590000,
    itens: [['BRITA Nº 1', 3000, 'M3', 109.0], ['PEDRA IRREGULAR DE BASALTO PARA CALÇAMENTO', 5800, 'M2', 36.2]] },
];

// ---------------------------------------------------------------- empenhos
interface Emp {
  data: string; entidade: number; doc: string; credorTce: string; valor: number; desc: string; fonte: string;
  secretaria: string; elemento: string; proc: number | null; modalTce?: string;
}
const emps: Emp[] = [];
const SEC = {
  gab: 'GABINETE DO PREFEITO', adm: 'SECRETARIA DE ADMINISTRAÇÃO', faz: 'SECRETARIA DA FAZENDA, INDÚSTRIA E COMÉRCIO',
  agr: 'SECRETARIA DE AGRICULTURA E MEIO AMBIENTE', ass: 'SECRETARIA DE ASSISTÊNCIA SOCIAL, TRABALHO E HABITAÇÃO',
  edu: 'SECRETARIA DE EDUCAÇÃO, CULTURA, DESPORTO E TURISMO', obr: 'SECRETARIA DE OBRAS PÚBLICAS E DE TRÂNSITO', sau: 'SECRETARIA DE SAÚDE',
};
const FONTE = {
  livre: 'Recursos não Vinculados de Impostos', saude: 'Receita de Impostos e Transferência de Impostos - Saúde',
  educ: 'Receita de Impostos e Transferência de Impostos - Educação', fundeb: 'Transferências do FUNDEB - 70%',
  sus: 'Transferências Fundo a Fundo de Recursos do SUS - Manutenção', pnae: 'Transferências do Salário-Educação e do PNAE',
  convenio: 'Transferências de Convênios - Estado - Pavimentação', emenda: 'Transferências da União - Emendas Individuais',
  rpps: 'Recursos não Vinculados de Impostos',
};
const E = (x: Omit<Emp, 'credorTce'> & { credorTce?: string }) => {
  if (!ateHoje(x.data)) return;
  emps.push({ credorTce: x.credorTce ?? '', ...x });
};
const sup = (s: Sup, data: string, valor: number, desc: string, o: Partial<Emp>) =>
  E({ data, doc: s.cnpj, credorTce: s.razao, valor: r2(valor), desc, entidade: 1, fonte: FONTE.livre, secretaria: SEC.adm, elemento: '3.3.90.39', proc: null, ...o });
const MESES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MES_TXT = ['', 'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];

// Folha de pagamento (credor sem CPF/CNPJ na API — vem vazio)
for (const m of MESES) {
  const comp = `${String(m).padStart(2, '0')}/${ANO}`;
  E({ data: diaDoMes(m, 24), entidade: 1, doc: '', credorTce: 'FOLHA DE PAGAMENTO', valor: varia(1102000, 0.03), desc: `FOLHA DE PAGAMENTO DOS SERVIDORES MUNICIPAIS - COMPETÊNCIA ${comp}`, fonte: FONTE.livre, secretaria: SEC.adm, elemento: '3.1.90.11', proc: null, modalTce: 'Não se aplica' });
  E({ data: diaDoMes(m, 24), entidade: 3, doc: '', credorTce: 'FOLHA DE PAGAMENTO', valor: varia(331000, 0.03), desc: `FOLHA DE PAGAMENTO DOS SERVIDORES DA SAÚDE - COMPETÊNCIA ${comp}`, fonte: FONTE.saude, secretaria: SEC.sau, elemento: '3.1.90.11', proc: null, modalTce: 'Não se aplica' });
  E({ data: diaDoMes(m, 26), entidade: 1, doc: '', credorTce: 'ENCARGOS PATRONAIS', valor: varia(221000, 0.03), desc: `ENCARGOS PATRONAIS SOBRE A FOLHA - COMPETÊNCIA ${comp}`, fonte: FONTE.rpps, secretaria: SEC.adm, elemento: '3.1.91.13', proc: null, modalTce: 'Não se aplica' });
}
E({ data: '2026-12-10', entidade: 1, doc: '', credorTce: 'FOLHA DE PAGAMENTO', valor: 1086300, desc: '13º SALÁRIO DOS SERVIDORES MUNICIPAIS - EXERCÍCIO 2026', fonte: FONTE.livre, secretaria: SEC.adm, elemento: '3.1.90.11', proc: null, modalTce: 'Não se aplica' });
E({ data: '2026-12-10', entidade: 3, doc: '', credorTce: 'FOLHA DE PAGAMENTO', valor: 324900, desc: '13º SALÁRIO DOS SERVIDORES DA SAÚDE - EXERCÍCIO 2026', fonte: FONTE.saude, secretaria: SEC.sau, elemento: '3.1.90.11', proc: null, modalTce: 'Não se aplica' });

// Saúde
for (const m of MESES) {
  sup(F.consorcio, diaDoMes(m, 5), varia(148000, 0.1), `EMPENHO REF. RATEIO DE CONSULTAS E EXAMES ESPECIALIZADOS - CONSÓRCIO INTERMUNICIPAL - ${MES_TXT[m]}/${ANO}`, { entidade: 3, fonte: FONTE.sus, secretaria: SEC.sau, elemento: '3.3.71.70', modalTce: 'Não se aplica' });
  sup(F.hospital, diaDoMes(m, 8), varia(214000, 0.04), `CONTRATUALIZAÇÃO HOSPITALAR - ATENDIMENTOS DE URGÊNCIA E INTERNAÇÕES DE MUNÍCIPES - ${MES_TXT[m]}/${ANO}`, { entidade: 3, fonte: FONTE.saude, secretaria: SEC.sau, elemento: '3.3.50.43', modalTce: 'Não se aplica' });
  sup(F.clinica, diaDoMes(m, 12), varia(76000, 0.06), `Empenho ref. plantões médicos na UBS central conforme credenciamento - ${MES_TXT[m].toLowerCase()}`, { entidade: 3, fonte: FONTE.saude, secretaria: SEC.sau, proc: lic.plantoes });
  sup(F.vans, diaDoMes(m, 15), varia(27800, 0.08), `TRANSPORTE DE PACIENTES PARA CONSULTAS E EXAMES EM ERECHIM, PASSO FUNDO E PORTO ALEGRE - ${MES_TXT[m]}`, { entidade: 3, fonte: FONTE.sus, secretaria: SEC.sau, proc: lic.vans });
  sup(F.posto1, diaDoMes(m, 18), varia(9800, 0.15), 'Empenho ref. aquisição de Óleo Díesel  S10 para Secretaria da Saúde.', { entidade: 3, fonte: FONTE.saude, secretaria: SEC.sau, elemento: '3.3.90.30.01', proc: lic.combustivel1 });
}
for (let i = 0; i < 16; i++) {
  const data = util(somaDias('2026-02-05', i * 20 + int(0, 6)));
  const s = pick([F.farma1, F.farma1, F.farma2, F.farma3]);
  sup(s, data, entre(14000, 46000), pick(['AQUISIÇÃO DE MEDICAMENTOS PARA A FARMÁCIA BÁSICA MUNICIPAL', 'AQUISIÇÃO DE MEDICAMENTOS CONFORME ATA DE REGISTRO DE PREÇOS', 'AQUISIÇÃO DE MATERIAL HOSPITALAR E INSUMOS PARA A UBS']), { entidade: 3, fonte: pick([FONTE.sus, FONTE.saude]), secretaria: SEC.sau, elemento: '3.3.90.30', proc: lic.medicamentos });
}
sup(F.pecas, '2026-10-16', 14650, 'MANUTENÇÃO CORRETIVA DA AMBULÂNCIA DA SECRETARIA DE SAÚDE - TROCA DE EMBREAGEM E FREIOS', { entidade: 3, fonte: FONTE.saude, secretaria: SEC.sau, proc: lic.ambulancia });

// Educação
for (const m of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
  sup(F.transpEscolar, diaDoMes(m, 6), varia(149000, 0.03), `TRANSPORTE ESCOLAR DOS ALUNOS DA REDE PÚBLICA - ROTAS 1 A 6 - ${MES_TXT[m]}`, { fonte: FONTE.fundeb, secretaria: SEC.edu, proc: lic.transpEscolar });
  for (const dia of [3, 17]) {
    sup(pick([F.merenda1, F.merenda1, F.merenda2]), diaDoMes(m, dia), entre(8800, 16500), 'AQUISIÇÃO DE GÊNEROS ALIMENTÍCIOS PARA A MERENDA ESCOLAR', { fonte: FONTE.pnae, secretaria: SEC.edu, elemento: '3.3.90.30', proc: lic.merenda });
  }
  if (m % 2 === 0) sup(F.coop, diaDoMes(m, 10), 61200 / 6, 'AQUISIÇÃO DE HORTIFRUTIGRANJEIROS DA AGRICULTURA FAMILIAR - PNAE', { fonte: FONTE.pnae, secretaria: SEC.edu, elemento: '3.3.90.30', proc: lic.agriFamiliar });
}
sup(F.papelaria, '2026-02-02', 72600, 'AQUISIÇÃO DE MATERIAL ESCOLAR E DIDÁTICO PARA AS ESCOLAS MUNICIPAIS', { fonte: FONTE.educ, secretaria: SEC.edu, elemento: '3.3.90.30', proc: lic.matEscolar });
sup(F.papelaria, '2026-07-20', 38900, 'AQUISIÇÃO DE MATERIAL DIDÁTICO - 2º SEMESTRE', { fonte: FONTE.educ, secretaria: SEC.edu, elemento: '3.3.90.30', proc: lic.matEscolar });
sup(F.uniformes, '2026-03-30', 86900, 'AQUISIÇÃO DE UNIFORMES ESCOLARES PARA ALUNOS DA EDUCAÇÃO INFANTIL E ENSINO FUNDAMENTAL', { fonte: FONTE.educ, secretaria: SEC.edu, elemento: '3.3.90.30', proc: lic.uniformes });

// Obras
for (const [data, valor, n] of [['2026-04-28', 410000, 1], ['2026-06-23', 520300, 2], ['2026-08-25', 381700, 3], ['2026-10-27', 349900, 4], ['2026-11-30', 218400, 5]] as const) {
  sup(F.construtora, data, valor, `PAVIMENTAÇÃO ASFÁLTICA EM CBUQ NA ESTRADA DA LINHA 04 - ${n}ª MEDIÇÃO - CONTRATO 12/2026`, { fonte: n <= 3 ? FONTE.convenio : FONTE.livre, secretaria: SEC.obr, elemento: '4.4.90.51', proc: lic.pavimentacao });
}
for (const [data, valor, n] of [['2026-05-26', 248000, 1], ['2026-07-07', 291500, 2], ['2026-08-31', 262400, 3], ['2026-10-13', 301200, 4], ['2026-11-24', 174600, 5]] as const) {
  sup(F.calcamento, data, valor, `EXECUÇÃO DE CALÇAMENTO COM PEDRAS IRREGULARES EM COMUNIDADES DO INTERIOR - ${n}ª MEDIÇÃO`, { fonte: n % 2 ? FONTE.emenda : FONTE.livre, secretaria: SEC.obr, elemento: '4.4.90.51', proc: lic.calcamento });
}
sup(F.reformas, '2026-07-14', 92700, 'REFORMA E MODERNIZAÇÃO DA CAPELA ECUMÊNICA MUNICIPAL - 1ª MEDIÇÃO', { secretaria: SEC.obr, elemento: '4.4.90.51', proc: lic.capela });
sup(F.reformas, '2026-09-08', 120000, 'REFORMA E MODERNIZAÇÃO DA CAPELA ECUMÊNICA MUNICIPAL - 2ª MEDIÇÃO E ADITIVO', { secretaria: SEC.obr, elemento: '4.4.90.51', proc: lic.capela });
for (let i = 0; i < 26; i++) {
  const data = util(somaDias('2026-03-12', i * 10 + int(0, 4)));
  sup(F.pedreira, data, entre(9000, 38000), pick(['AQUISIÇÃO DE BRITA Nº 1 PARA MANUTENÇÃO DE ESTRADAS VICINAIS', 'AQUISIÇÃO DE PEDRA IRREGULAR PARA CALÇAMENTO', 'AQUISIÇÃO DE BRITA PARA CASCALHAMENTO DE ESTRADAS DO INTERIOR']), { secretaria: SEC.obr, elemento: '3.3.90.30', proc: lic.brita });
}
for (let i = 0; i < 18; i++) {
  const data = util(somaDias('2026-03-20', i * 14 + int(0, 5)));
  sup(F.maquinas, data, entre(12000, 34000), pick(['HORAS-MÁQUINA DE RETROESCAVADEIRA PARA ABERTURA DE VALAS E BUEIROS', 'HORAS-MÁQUINA DE ESCAVADEIRA HIDRÁULICA PARA RECUPERAÇÃO DE ESTRADAS', 'HORAS-MÁQUINA PARA SERVIÇOS NAS PROPRIEDADES RURAIS (PROGRAMA PATRULHA AGRÍCOLA)']), { secretaria: pick([SEC.obr, SEC.obr, SEC.agr]), proc: lic.maquinas });
}

sup(F.veiculos, '2026-06-16', 685000, 'AQUISIÇÃO DE CAMINHÃO BASCULANTE 0 KM PARA A SECRETARIA DE OBRAS', { fonte: FONTE.emenda, secretaria: SEC.obr, elemento: '4.4.90.52', proc: lic.caminhao });
sup(F.ambulancias, '2026-07-02', 289000, 'AQUISIÇÃO DE AMBULÂNCIA TIPO A PARA SIMPLES REMOÇÃO DE PACIENTES', { entidade: 3, fonte: FONTE.emenda, secretaria: SEC.sau, elemento: '4.4.90.52', proc: lic.ambulanciaNova });
sup(F.tratores, '2026-08-04', 598000, 'AQUISIÇÃO DE RETROESCAVADEIRA 4X4 0 HORA', { fonte: FONTE.convenio, secretaria: SEC.obr, elemento: '4.4.90.52', proc: lic.retro });
sup(F.veiculos, '2026-04-14', 410000, 'AQUISIÇÃO DE MICRO-ÔNIBUS ESCOLAR COM ACESSIBILIDADE', { fonte: FONTE.fundeb, secretaria: SEC.edu, elemento: '4.4.90.52', proc: lic.microonibus });
for (const [data, valor, n] of [['2026-08-27', 384600, 1], ['2026-10-20', 421300, 2], ['2026-11-26', 352100, 3]] as const) {
  sup(F.reformas, data, valor, `AMPLIAÇÃO DE ESCOLA MUNICIPAL DE ENSINO FUNDAMENTAL - ${n}ª MEDIÇÃO`, { fonte: FONTE.educ, secretaria: SEC.edu, elemento: '4.4.90.51', proc: lic.escola });
}

// Combustível (frota geral)
for (let i = 0; i < 44; i++) {
  const data = util(somaDias('2026-02-16', i * 7 + int(0, 2)));
  const segundo = data >= '2026-08-12';
  const s = segundo && i % 3 === 0 ? F.posto2 : F.posto1;
  const proc = segundo && s === F.posto2 ? lic.combustivel2 : lic.combustivel1;
  sup(s, data, entre(14000, 32000), pick(['EMPENHO REF. AQUISIÇÃO DE ÓLEO DIESEL S10 PARA MÁQUINAS E CAMINHÕES DA SECRETARIA DE OBRAS', 'AQUISIÇÃO DE COMBUSTÍVEIS PARA A FROTA MUNICIPAL CONFORME ATA DE REGISTRO DE PREÇOS', 'AQUISIÇÃO DE GASOLINA COMUM PARA OS VEÍCULOS LEVES DA ADMINISTRAÇÃO']), { secretaria: pick([SEC.obr, SEC.obr, SEC.adm, SEC.agr]), elemento: '3.3.90.30.01', proc });
}
sup(F.posto3, '2026-09-16', 59920, 'AQUISIÇÃO EMERGENCIAL DE ÓLEO DIESEL S10 PARA A FROTA DE MÁQUINAS', { secretaria: SEC.obr, elemento: '3.3.90.30.01', proc: lic.dieselEmerg });
for (const m of [1, 2]) sup(F.posto1, diaDoMes(m, m === 1 ? 14 : 4), entre(12000, 19000), 'AQUISIÇÃO DE ÓLEO DIESEL S10 - SALDO DA ATA DE REGISTRO DE PREÇOS 2025', { secretaria: SEC.obr, elemento: '3.3.90.30.01', proc: null, modalTce: 'Pregão Eletrônico' });

// Eventos
sup(F.som, '2026-11-18', 18400, 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O ENCONTRO MUNICIPAL DE CORAIS', { secretaria: SEC.edu, proc: lic.som1 });
sup(F.som, '2026-11-25', 17950, 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O NATAL ILUMINADO', { secretaria: SEC.edu, proc: lic.som2 });
sup(F.som, '2026-12-02', 19300, 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O FESTIVAL LITERÁRIO (FLAG)', { secretaria: SEC.edu, proc: lic.som3 });
sup(F.som, '2026-12-09', 16800, 'LOCAÇÃO DE SONORIZAÇÃO E ILUMINAÇÃO PARA O ANIVERSÁRIO DO MUNICÍPIO', { secretaria: SEC.gab, proc: lic.som4 });
sup(F.show, '2026-11-17', 98000, 'CONTRATAÇÃO DE SHOW ARTÍSTICO PARA A COMEMORAÇÃO DO ANIVERSÁRIO DO MUNICÍPIO', { secretaria: SEC.gab, proc: lic.show });
sup(F.decor, '2026-11-06', 38600, 'AQUISIÇÃO DE DECORAÇÃO NATALINA COM ILUMINAÇÃO DE LED', { secretaria: SEC.gab, elemento: '3.3.90.30', proc: lic.decor });
sup(F.palco, '2026-10-22', 46200, 'LOCAÇÃO DE ESTRUTURA DE PALCO, TENDAS E GERADOR PARA EVENTOS DO CALENDÁRIO MUNICIPAL', { secretaria: SEC.gab, proc: lic.palco });
sup(F.palco, '2026-04-08', 12800, 'LOCAÇÃO DE TENDAS PARA A FESTA DO COLONO E DO MOTORISTA', { secretaria: SEC.agr, proc: null, modalTce: 'Dispensa Pequeno Valor' });

// Outros
for (const m of MESES) {
  sup(F.energia, diaDoMes(m, 9), varia(78500, 0.12), `FORNECIMENTO DE ENERGIA ELÉTRICA PARA PRÉDIOS PÚBLICOS E ILUMINAÇÃO PÚBLICA - ${MES_TXT[m]}`, { secretaria: SEC.adm, modalTce: 'Não se aplica' });
  sup(F.software, diaDoMes(m, 7), 22000, `LOCAÇÃO DOS SISTEMAS INTEGRADOS DE GESTÃO PÚBLICA - ${MES_TXT[m]}`, { secretaria: SEC.adm, elemento: '3.3.90.40', proc: lic.software });
  sup(F.advocacia, diaDoMes(m, 11), 7000, `ASSESSORIA JURÍDICA ESPECIALIZADA - ${MES_TXT[m]}/${ANO}`, { secretaria: SEC.gab, proc: lic.juridico });
  sup(F.telecom, diaDoMes(m, 13), varia(3900, 0.1), `SERVIÇOS DE TELEFONIA FIXA E INTERNET - ${MES_TXT[m]}`, { secretaria: SEC.adm, modalTce: 'Não se aplica' });
}
// coleta de lixo: empenho global no início do ano, liquidado mês a mês
sup(F.lixo, '2026-01-07', 720000, 'EMPENHO GLOBAL - COLETA, TRANSPORTE E DESTINAÇÃO FINAL DE RESÍDUOS SÓLIDOS URBANOS - EXERCÍCIO 2026', { secretaria: SEC.agr, proc: lic.lixo });
for (let i = 0; i < 14; i++) {
  sup(F.pecas, util(somaDias('2026-02-26', i * 20 + int(0, 6))), entre(6000, 27000), pick(['AQUISIÇÃO DE PEÇAS E SERVIÇOS DE MANUTENÇÃO PARA A FROTA MUNICIPAL', 'MANUTENÇÃO DA MOTONIVELADORA E DA RETROESCAVADEIRA DA SECRETARIA DE OBRAS', 'AQUISIÇÃO DE PNEUS PARA O CAMINHÃO DA COLETA']), { secretaria: pick([SEC.obr, SEC.adm, SEC.agr]), elemento: '3.3.90.30', proc: lic.pecas });
}
for (let i = 0; i < 7; i++) sup(F.expediente, util(somaDias('2026-03-05', i * 40 + int(0, 8))), entre(4200, 14000), 'AQUISIÇÃO DE MATERIAL DE EXPEDIENTE E SUPRIMENTOS DE INFORMÁTICA', { secretaria: pick([SEC.adm, SEC.faz, SEC.edu]), elemento: '3.3.90.30', proc: lic.expediente });
sup(F.agro, '2026-05-06', 132000, 'AQUISIÇÃO DE CALCÁRIO PARA O PROGRAMA MUNICIPAL DE CORREÇÃO DE SOLO', { secretaria: SEC.agr, elemento: '3.3.90.32', proc: lic.agro });
sup(F.agro, '2026-08-19', 96000, 'AQUISIÇÃO DE SEMENTES DE MILHO PARA O PROGRAMA TROCA-TROCA', { secretaria: SEC.agr, elemento: '3.3.90.32', proc: lic.agro });
sup(F.vitalis, '2026-10-05', 58900, 'AQUISIÇÃO DE CESTAS BÁSICAS PARA FAMÍLIAS EM SITUAÇÃO DE VULNERABILIDADE SOCIAL', { entidade: 4, secretaria: SEC.ass, elemento: '3.3.90.32', proc: lic.cestas });
sup(F.vitalis, '2026-11-10', 12400, 'AQUISIÇÃO DE CESTAS BÁSICAS - COMPLEMENTAÇÃO', { entidade: 4, secretaria: SEC.ass, elemento: '3.3.90.32', proc: lic.cestas2 });

// Diárias de viagem (credor: servidor — CPF fictício)
const CARGOS: [string, string][] = [
  ['MOTORISTA', SEC.sau], ['MOTORISTA', SEC.sau], ['MOTORISTA', SEC.sau], ['ENFERMEIRA', SEC.sau], ['SECRETÁRIO MUNICIPAL', SEC.adm],
  ['PREFEITO MUNICIPAL', SEC.gab], ['VICE-PREFEITO', SEC.gab], ['CONTADOR', SEC.faz], ['PROFESSORA', SEC.edu], ['ENGENHEIRO CIVIL', SEC.obr],
  ['TÉCNICO AGRÍCOLA', SEC.agr], ['ASSISTENTE SOCIAL', SEC.ass], ['AGENTE ADMINISTRATIVO', SEC.adm], ['MOTORISTA', SEC.edu],
];
const servidores = CARGOS.map(([cargo, sec], i) => ({ cargo, sec, cpf: cpfFicticio(), nome: `SERVIDOR ${String(i + 1).padStart(3, '0')} - ${cargo}` }));
const DESTINOS: [string, number, number, string[]][] = [
  ['PORTO ALEGRE', 390, 0.28, ['Transporte de paciente para consulta especializada', 'Reunião na Secretaria Estadual da Saúde', 'Entrega de documentos e audiência no TCE-RS', 'Curso de capacitação em contabilidade pública']],
  ['PASSO FUNDO', 180, 0.3, ['Transporte de paciente para exame de imagem', 'Transporte de paciente para tratamento oncológico', 'Capacitação regional de professores']],
  ['ERECHIM', 120, 0.26, ['Transporte de pacientes para consultas no consórcio', 'Reunião na associação regional de municípios', 'Retirada de peças para máquinas']],
  ['BRASÍLIA', 690, 0.06, ['Agenda em ministérios para captação de recursos e emendas', 'Marcha dos municípios']],
  ['CAXIAS DO SUL', 260, 0.06, ['Visita técnica e capacitação em gestão de obras']],
  ['CHAPECÓ', 210, 0.04, ['Feira agropecuária - visita técnica com produtores']],
];
const diariasCsv: string[] = ['Data Saída;Data Retorno;Servidor;Cargo;Secretaria;Destino;Motivo;Qtd Diárias;Valor Unitário;Valor Total;Empenho'];
const diariasPend: { e: Emp; row: (n: number) => string }[] = [];
for (let i = 0; i < 132; i++) {
  const data = util(somaDias('2026-01-12', Math.floor(i * 2.55) + int(0, 1)));
  if (!ateHoje(data)) break;
  const r = rnd();
  let acc = 0;
  const dest = DESTINOS.find((x) => (acc += x[2]) >= r) ?? DESTINOS[0];
  const sv = dest[0] === 'BRASÍLIA' ? pick(servidores.filter((s) => /PREFEITO|SECRET/.test(s.cargo))) : dest[0].startsWith('PASSO') || dest[0] === 'ERECHIM' ? pick(servidores.filter((s) => /MOTORISTA|ENFERM/.test(s.cargo)).concat(pick(servidores))) : pick(servidores);
  const qtd = dest[0] === 'BRASÍLIA' ? pick([2, 3]) : dest[0] === 'PORTO ALEGRE' ? pick([1, 1, 2]) : pick([1, 1, 1, 0.5]);
  const valor = r2(dest[1] * qtd);
  const motivo = pick(dest[3]);
  const retorno = somaDias(data, Math.ceil(qtd));
  const e: Emp = { data, entidade: sv.sec === SEC.sau ? 3 : 1, doc: sv.cpf, credorTce: sv.nome, valor, desc: `PAGAMENTO DE ${qtd.toLocaleString('pt-BR')} DIÁRIA(S) PARA ${dest[0]} - ${motivo.toUpperCase()}`, fonte: sv.sec === SEC.sau ? FONTE.saude : FONTE.livre, secretaria: sv.sec, elemento: '3.3.90.14', proc: null, modalTce: 'Não se aplica' };
  emps.push(e);
  diariasPend.push({ e, row: (n) => [br(data), br(retorno), sv.nome, sv.cargo, sv.sec, dest[0], motivo, num(qtd), num(dest[1]), num(valor), String(n)].join(';') });
}

// ---------------------------------------------------------------- numeração e saída
emps.sort((a, b) => a.data.localeCompare(b.data));
const numero = new Map<Emp, number>();
emps.forEach((e, i) => numero.set(e, i + 1));

const sysEmpenhos = emps.map((e) => ({
  entidade: e.entidade,
  ano: ANO,
  numeroEmpenho: numero.get(e)!,
  valor: e.valor,
  cpfCnpj: e.doc,
  fonteRecurso: e.fonte,
  descricao: e.desc,
}));

const procPorNum = new Map(licitacoes.map((l) => [l.proc, l]));
const situacaoPag = (e: Emp) => {
  const idade = (d(HOJE).getTime() - d(e.data).getTime()) / 86400000;
  if (e.desc.startsWith('EMPENHO GLOBAL')) {
    const meses = Number(HOJE.slice(5, 7)) - 1;
    return { liq: r2((e.valor * meses) / 12), pag: r2((e.valor * (meses - 1)) / 12), dataPag: somaDias(HOJE, -20) };
  }
  if (idade > 28) return { liq: e.valor, pag: e.valor, dataPag: util(somaDias(e.data, int(5, 20))) };
  if (idade > 12) return rnd() < 0.55 ? { liq: e.valor, pag: e.valor, dataPag: util(somaDias(e.data, int(4, 10))) } : { liq: e.valor, pag: 0, dataPag: null };
  return rnd() < 0.35 ? { liq: e.valor, pag: 0, dataPag: null } : { liq: 0, pag: 0, dataPag: null };
};
const tceLinhas = ['ANO_EMPENHO;NR_EMPENHO;CD_ORGAO;NOME_ORGAO;DT_EMPENHO;DS_UNIDADE_ORCAMENTARIA;CD_ELEMENTO;NM_CREDOR;CNPJ_CPF;VL_EMPENHO;VL_LIQUIDACAO;VL_PAGAMENTO;DT_PAGAMENTO;DS_MODALIDADE_LICITACAO;NR_LICITACAO'];
for (const e of emps) {
  const s = situacaoPag(e);
  const l = e.proc ? procPorNum.get(e.proc) : undefined;
  tceLinhas.push([ANO, numero.get(e), 48600, 'PM DE GAURAMA', br(e.data), e.secretaria, e.elemento, e.credorTce, e.doc, num(e.valor), num(s.liq), num(s.pag), s.dataPag ? br(s.dataPag) : '', l?.modal ?? e.modalTce ?? '', l?.proc ?? ''].join(';'));
}
for (const p of diariasPend) diariasCsv.push(p.row(numero.get(p.e)!));

const sysLic = (arr: LicIn[]) => arr.map((l) => ({
  entidade: 1,
  ano: l.ano ?? ANO,
  numeroLicitacao: l.proc,
  abertura: l.abertura,
  homologacao: l.homolog,
  prazoInicial: somaDias(l.abertura, -8),
  prazoFinal: l.abertura,
  modalidade: l.modal,
  numeroModalidade: l.nm,
  situacao: l.situacao ?? 'Encerrada',
  valorEstimado: Number((l.valor * 1.08).toFixed(4)),
  valorHomologado: Number(l.valor.toFixed(4)),
  objetivo: l.objetivo,
  listaItensxLicitacoes: (l.itens ?? [[l.objetivo, 1, 'SV', l.valor]]).map(([desc, qtd, un, vu], i) => ({
    codigo: i + 1,
    descricao: desc,
    quantidade: Number(qtd.toFixed(4)),
    unidade: un,
    valorUnitarioEstimado: Number(vu.toFixed(4)),
    valorTotalEstimado: Number((qtd * vu).toFixed(4)),
  })),
}));

const cnpjs = Object.fromEntries(Object.values(F).map((s) => [s.cnpj, {
  cnpj: s.cnpj, razao_social: s.razao, nome_fantasia: s.fantasia ?? '', data_inicio_atividade: s.abertura,
  cnae_fiscal_descricao: s.cnae, municipio: s.cidade.toUpperCase(), uf: s.uf ?? 'RS', descricao_situacao_cadastral: 'ATIVA',
}]));

const contratos = [
  { ano: ANO, numero: '12/2026', cnpj: F.construtora.cnpj, objeto: 'PAVIMENTAÇÃO ASFÁLTICA EM CBUQ NA ESTRADA DA LINHA 04 E ACESSOS', valorInicial: 1480000, dataAssinatura: '2026-03-25', numeroLicitacao: lic.pavimentacao,
    aditivos: [
      { numero: 1, data: '2026-07-14', tipo: 'valor', valor: 212000, justificativa: 'Acréscimo de 1.150 m² de pavimentação no acesso à comunidade' },
      { numero: 2, data: '2026-10-09', tipo: 'valor_prazo', valor: 168500, justificativa: 'Acréscimo de drenagem pluvial e prorrogação do prazo por 60 dias' },
    ] },
  { ano: ANO, numero: '15/2026', cnpj: F.calcamento.cnpj, objeto: 'EXECUÇÃO DE CALÇAMENTO COM PEDRAS IRREGULARES EM 17 COMUNIDADES DO INTERIOR', valorInicial: 1118000, dataAssinatura: '2026-05-06', numeroLicitacao: lic.calcamento,
    aditivos: [
      { numero: 1, data: '2026-08-18', tipo: 'valor', valor: 96000, justificativa: 'Inclusão de trecho na comunidade de São Roque' },
      { numero: 2, data: '2026-10-29', tipo: 'valor', valor: 88400, justificativa: 'Acréscimo de meio-fio e sarjetas' },
    ] },
  { ano: ANO, numero: '21/2026', cnpj: F.reformas.cnpj, objeto: 'REFORMA E MODERNIZAÇÃO DA CAPELA ECUMÊNICA MUNICIPAL', valorInicial: 185400, dataAssinatura: '2026-06-08', numeroLicitacao: lic.capela,
    aditivos: [{ numero: 1, data: '2026-08-27', tipo: 'valor', valor: 27300, justificativa: 'Substituição do telhado danificado identificado durante a obra' }] },
  { ano: ANO, numero: '8/2026', cnpj: F.transpEscolar.cnpj, objeto: 'TRANSPORTE ESCOLAR - ROTAS 1 A 6', valorInicial: 1639000, dataAssinatura: '2026-02-09', numeroLicitacao: lic.transpEscolar,
    aditivos: [{ numero: 1, data: '2026-07-01', tipo: 'prazo', valor: 0, justificativa: 'Ajuste de itinerário da rota 4 sem alteração de valor' }] },
];

// Totais mensais do ano anterior (para o comparativo). Na produção vêm do CSV do TCE-RS de 2025.
const porMes = Array.from({ length: 12 }, (_, i) => emps.filter((e) => Number(e.data.slice(5, 7)) === i + 1).reduce((s, e) => s + e.valor, 0));
const mediaJanNov = porMes.slice(0, 11).reduce((a, b) => a + b, 0) / 11;
const historico2025 = porMes.map((v, i) => ({ mes: i + 1, valor: r2(i < 11 ? v * entre(0.88, 0.97) : mediaJanNov * 0.93 + 1580000) }));

mkdirSync(OUT, { recursive: true });
const w = (f: string, c: unknown) => writeFileSync(join(OUT, f), typeof c === 'string' ? c : JSON.stringify(c, null, 1));
w(`sys523-empenhos-${ANO}.json`, sysEmpenhos);
w(`sys523-licitacoes-${ANO}.json`, sysLic(licitacoes));
w(`sys523-licitacoes-${ANO - 1}.json`, sysLic(licitacoes2025));
w(`tce-empenhos-${ANO}.csv`, tceLinhas.join('\n') + '\n');
w('cnpj.json', cnpjs);
w(`contratos-${ANO}.json`, contratos);
w(`diarias-${ANO}.csv`, diariasCsv.join('\n') + '\n');
w(`historico-${ANO - 1}.json`, historico2025);

const total = emps.reduce((s, e) => s + e.valor, 0);
console.log(`Fixtures gerados em ${OUT}`);
console.log(`  ${emps.length} empenhos · R$ ${total.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} · ${licitacoes.length} licitações · ${diariasPend.length} diárias`);
