// Formatação para leitura rápida no celular.

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const NUM1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const NUM0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const brl = (n: number) => BRL.format(n);

/** R$ 39,5 mi · R$ 845 mil · R$ 980 */
export function brlCurto(n: number) {
  const a = Math.abs(n);
  if (a >= 1e9) return `R$ ${NUM1.format(n / 1e9)} bi`;
  if (a >= 1e6) return `R$ ${NUM1.format(n / 1e6)} mi`;
  if (a >= 1e4) return `R$ ${NUM0.format(n / 1e3)} mil`;
  return BRL.format(n).replace(/,00$/, '');
}

/** "39,5 milhões" para frases */
export function porExtenso(n: number) {
  if (n >= 1e6) return `R$ ${NUM1.format(n / 1e6)} ${n >= 2e6 ? 'milhões' : 'milhão'}`;
  if (n >= 1e4) return `R$ ${NUM0.format(n / 1e3)} mil`;
  return brl(n);
}

export const pct = (n: number) => `${NUM1.format(n)}%`;
export const int = (n: number) => NUM0.format(n);

const dt = (iso: string) => new Date(`${iso}T12:00:00`);
export const dataCurta = (iso: string) => iso.split('-').reverse().join('/');
export const dataLonga = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
export const diaMes = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]}`;
export const nomeMes = (m: number) => MESES[m - 1];

/** Cabeçalho de grupo do extrato, relativo à data de referência dos dados. */
export function rotuloDia(iso: string, ref: string) {
  const dias = Math.round((dt(ref).getTime() - dt(iso).getTime()) / 86400000);
  if (dias === 0) return 'Hoje';
  if (dias === 1) return 'Ontem';
  const sem = dt(iso).toLocaleDateString('pt-BR', { weekday: 'long' });
  return `${sem.charAt(0).toUpperCase()}${sem.slice(1)}, ${diaMes(iso)}`;
}

export function idade(iso: string, ref: string) {
  const meses = Math.round((dt(ref).getTime() - dt(iso).getTime()) / (30.44 * 86400000));
  if (meses < 1) return 'menos de 1 mês';
  if (meses < 24) return `${meses} ${meses === 1 ? 'mês' : 'meses'}`;
  return `${Math.floor(meses / 12)} anos`;
}

export const somaDias = (iso: string, n: number) => {
  const x = dt(iso);
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

export const mesAno = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
export const mesCurto = (iso: string) => `${MESES_CURTOS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(0, 4)}`;

/** Período dos dados abertos: "2026" ou "março de 2026" (dados de um mês: resumo.periodo). */
export const periodo = (r: { ano: number; periodo?: { mes: number } | null }) => (r.periodo ? `${nomeMes(r.periodo.mes)} de ${r.ano}` : String(r.ano));
/** "no ano" ou "no mês", conforme o período aberto. */
export const noPeriodo = (r: { periodo?: { mes: number } | null }) => (r.periodo ? 'no mês' : 'no ano');
export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
