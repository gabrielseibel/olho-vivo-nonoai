// Limpeza de texto: transforma "EMPENHO REF. AQUISIÇÃO DE  OLEO DIESEL S10 P/ SEC. SAUDE."
// em "Aquisição de óleo diesel S10 p/ Sec. Saúde".

export const onlyDigits = (s: unknown) => String(s ?? '').replace(/\D+/g, '');

export const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

export function formatarDocumento(doc: string | null, tipo: 'PJ' | 'PF' | 'ORGAO' | 'FOLHA'): string | null {
  if (!doc || tipo === 'FOLHA') return null;
  const d = onlyDigits(doc);
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`; // LGPD: nunca CPF completo
  return null;
}

// Siglas que devem continuar em maiúsculas depois de "desgritar" o texto.
const SIGLAS = [
  'UBS', 'SUS', 'ESF', 'CAPS', 'CRAS', 'CREAS', 'SAMU', 'APAE', 'EMEF', 'EMEI', 'EMEB', 'PNAE', 'PNATE',
  'FUNDEB', 'FPM', 'ICMS', 'IPVA', 'IPTU', 'ISS', 'INSS', 'RPPS', 'FGTS', 'CNPJ', 'CPF', 'RS', 'SC', 'BR',
  'ERS', 'S10', 'S500', 'GLP', 'EPI', 'EPIS', 'TI', 'LED', 'PVC', 'CBUQ', 'TCE', 'FAMURS', 'NF', 'ME', 'EPP',
  'ACS', 'ACE', 'SMS', 'SMED', 'CD', 'DVD', 'GPS', 'HD', 'SSD', 'USB', 'RG', 'CNH', 'DPVAT', 'IPCA', 'CAD',
  'PMG', 'ART', 'RRT', 'TV', 'UTI', 'RX', 'EJA', 'AEE', 'CTG', 'CNAE', 'PAC', 'SRP', 'ATA',
];
const SIGLAS_RE = new RegExp(`\\b(${SIGLAS.join('|')})\\b`, 'gi');

// Nomes próprios frequentes nas descrições.
const NOMES: Record<string, string> = {
  gaurama: 'Gaurama', 'porto alegre': 'Porto Alegre', erechim: 'Erechim', 'passo fundo': 'Passo Fundo',
  'brasília': 'Brasília', brasilia: 'Brasília', 'caxias do sul': 'Caxias do Sul', 'getúlio vargas': 'Getúlio Vargas',
  'chapecó': 'Chapecó', natal: 'Natal', 'rio grande do sul': 'Rio Grande do Sul',
};

// Atenção ao limite de palavra: "REF." é prefixo, "REFORMA" não é.
const PREFIXOS = [
  /^empenho\s+(?=ref\b|refer[eê]nte\b)/i,
  /^(valor|pagamento|despesa)\s+(?=ref\b|refer[eê]nte\b)/i,
  /^(ref\b\.?|refer[eê]nte\b(\s+(a|à|ao|aos|às)\b)?)\s*[:\-–]?\s*/i,
  /^[Rr][Ee][Ff](?=[A-ZÀ-Ý][a-zà-ÿ])/, // "RefEncargos"
];
const CURTAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'A', 'O', 'AS', 'OS', 'EM', 'NO', 'NA', 'NOS', 'NAS', 'AO', 'AOS', 'À', 'ÀS',
  'COM', 'POR', 'SEM', 'UM', 'UMA', 'P/', 'C/', 'S/', 'REF', 'NF', 'Nº']);

/** Proporção de letras maiúsculas — decide se o texto está "gritando". */
function proporcaoMaiusculas(s: string) {
  const letras = s.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (!letras.length) return 0;
  return letras.replace(/[^A-ZÀ-Þ]/g, '').length / letras.length;
}

export function limparEspacos(s: string): string {
  // "Empenho referenteFérias" (palavras coladas no sistema da prefeitura) → "Empenho referente Férias"
  return s.replace(/\b(referente|REFERENTE)(?=[A-ZÀ-Ý][a-zà-ÿ])/g, '$1 ').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
}

export function limparDescricao(original: string): string {
  let s = limparEspacos(original ?? '');
  if (!s) return 'Sem descrição';
  // remove prefixos burocráticos repetidos ("EMPENHO REF. A ...")
  for (let i = 0; i < 4; i++) {
    const antes = s;
    for (const re of PREFIXOS) s = s.replace(re, '');
    if (s === antes) break;
  }
  // Palavra a palavra: só "desgrita" o que está TODO em maiúsculas; palavras já escritas
  // normalmente (Ijuí, Porto Alegre) ficam como estão.
  const tudoCaixaAlta = proporcaoMaiusculas(s) > 0.85;
  s = s.replace(/[A-Za-zÀ-ÿº0-9]+[/]?/g, (w) => {
    const letras = w.replace(/[^A-Za-zÀ-ÿ]/g, '');
    if (letras.length < 1 || letras !== letras.toUpperCase()) return w;
    if (SIGLAS.includes(w.replace('/', '').toUpperCase()) || /\d/.test(w)) return w;
    if (letras.length >= 4 || CURTAS.has(w.toUpperCase()) || tudoCaixaAlta) return w.toLocaleLowerCase('pt-BR');
    return w;
  });
  for (const [k, v] of Object.entries(NOMES)) s = s.replace(new RegExp(`(^|[^\\p{L}])${k}(?![\\p{L}])`, 'gu'), (_m, p) => p + v);
  s = s.replace(/\blinha (\d+)/g, 'Linha $1');
  s = s.replace(/[.;,\s]+$/, '');
  return s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1);
}

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'a', 'o', 'p/']);
const MANTER = new Set(['S.A', 'ME', 'MEI', 'EPP', 'EIRELI', 'S/A', 'SA', 'S.A.', 'II', 'III', 'IV', 'RS', 'SC', 'BR']);

// A Receita Federal guarda razões sociais sem acento; devolve os acentos das palavras comuns.
const ACENTOS: Record<string, string> = Object.fromEntries(
  ('comércio serviços produções distribuição construção construções mineração associação clínica médica médicos cirúrgica ' +
   'artísticas artística peças mecânica gestão pública públicos resíduos informática iluminação combustíveis saúde região ' +
   'irmãos página agrícola agrícolas família famílias alimentação educação terraplenagem indústria máquinas veículos ' +
   'elétrica energética eletrônica técnica técnicos negócios beneficência hospitalar órgão município municipal câmara ' +
   'consórcio previdência gaúcho gaúcha telecomunicações confecções papelaria livraria farmácia laboratório')
    .split(' ').map((w) => [semAcento(w), w]),
);

/** "AUTO POSTO BRISAVERDE LTDA" → "Auto Posto Brisaverde Ltda" */
export function nomeEmpresa(nome: string | null | undefined): string {
  const s = limparEspacos(nome ?? '');
  if (!s) return 'Não informado';
  if (proporcaoMaiusculas(s) < 0.6) return s;
  return s
    .split(' ')
    .map((w, i) => {
      const up = w.toUpperCase();
      if (MANTER.has(up.replace(/[,.]$/, ''))) return up;
      if (up === 'LTDA' || up === 'LTDA.') return 'Ltda';
      const low0 = w.toLocaleLowerCase('pt-BR');
      const low = ACENTOS[low0] ?? low0;
      if (i > 0 && MINUSCULAS.has(low)) return low;
      return low.replace(/(^|[-/(&])(\p{L})/gu, (_m, p, c) => p + c.toLocaleUpperCase('pt-BR'));
    })
    .join(' ')
    .replace(/-(me|mei|epp)$/i, (m) => m.toUpperCase());
}

export function parseNumero(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v ?? '').trim();
  if (!s) return 0;
  // "1.234,56" (pt-BR) ou "1234.56"
  const n = /,\d{1,4}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const x = Number(n);
  return Number.isFinite(x) ? x : 0;
}

export function parseData(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

export const centavos = (n: number) => Math.round(n * 100) / 100;

export function hashCurto(s: string): string {
  // FNV-1a 32 bits — suficiente p/ chave de deduplicação
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Nome da modalidade como o cidadão entende (o original continua no banco). */
export function modalidadeCidada(m: string | null | undefined): string | null {
  if (!m) return null;
  if (/dispensa\s+exceto\s+pequeno\s+valor/i.test(m)) return 'Dispensa de licitação';
  if (/dispensa\s+(por\s+)?pequeno\s+valor|dispensa\s+por\s+valor/i.test(m)) return 'Dispensa por pequeno valor';
  if (/n[aã]o se aplica/i.test(m)) return null;
  return m;
}

// ---------------------------------------------------------------------------
// Privacidade: descrições de diárias e transporte citam pacientes pelo nome
// ("levar a paciente FULANA para consulta"). Isso é dado de saúde de pessoa comum:
// o nome é trocado por "(nome omitido)" antes de qualquer publicação.
const CONECTORES = new Set(['da', 'de', 'do', 'dos', 'das', 'e', 'di', 'del']);
const FIM_DO_NOME = new Set([
  'para', 'pra', 'em', 'no', 'na', 'nos', 'nas', 'com', 'ao', 'aos', 'a', 'à', 'até', 'ate', 'que', 'do', 'da', 'de',
  'consulta', 'consultas', 'exame', 'exames', 'tratamento', 'cirurgia', 'hemodiálise', 'hemodialise', 'sessão', 'sessao',
  'retorno', 'acompanhante', 'acompanhado', 'acompanhada', 'residente', 'internado', 'internada', 'conforme', 'ref',
]);
/** CPF escrito no meio do texto ("CPF 123.456.789-00", "CPF: 12345678900"): mascarado como no resto do site. */
export function ocultarCpfs(texto: string): string {
  return texto
    .replace(/(?<!\d)\d{3}\.(\d{3})\.(\d{3})-\d{2}(?!\d)/g, '***.$1.$2-**')
    .replace(/(\bCPF\b\s*(?:n[º°o.]*\s*)?:?\s*)\d{3}(\d{3})(\d{3})\d{2}(?!\d)/gi, '$1***.$2.$3-**');
}

export function ocultarPacientes(texto: string): string {
  return ocultarCpfs(texto ?? '').replace(/\b(pacientes?|gestantes?)\b(\s*:?\s+)([^\s,.;:()/]+(?:\s+[^\s,.;:()/]+){0,7})/gi, (m, chave: string, sep: string, resto: string) => {
    const toks = resto.split(/\s+/);
    const nome: string[] = [];
    let n = 0;
    for (const t of toks) {
      const low = t.toLowerCase();
      if (n > 0 && CONECTORES.has(low)) { nome.push(t); continue; }
      if (!/^[A-ZÀ-Ý]/.test(t) || FIM_DO_NOME.has(low)) break;
      nome.push(t);
      n++;
    }
    while (nome.length && CONECTORES.has(nome[nome.length - 1].toLowerCase())) nome.pop();
    if (!n) return m;
    const sobra = toks.slice(nome.length).join(' ');
    return `${chave}${sep}(nome omitido)${sobra ? ` ${sobra}` : ''}`;
  });
}
