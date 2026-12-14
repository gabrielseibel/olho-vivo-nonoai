// Uma aba de um ano ou de um mês: o resumo daquele período vai embutido no HTML (servidor, na compilação).
import type { Aba } from '@/components/nav';
import { AppNext } from './AppNext';
import { lerAnos, pessoalInicial, resumoInicial } from './dados-iniciais';

export function Pagina({ aba, ano, mes = null }: { aba: Aba; ano?: number; mes?: number | null }) {
  const anos = lerAnos();
  const a = ano ?? anos.padrao;
  return (
    <AppNext aba={aba} ano={a} mes={mes} anos={anos} inicial={resumoInicial(aba, a, mes)}
      arquivos={aba === 'salarios' ? { pessoal: pessoalInicial(a, mes) } : undefined} />
  );
}

export async function paginaDoAno(aba: Aba, params: Promise<{ ano: string }>) {
  const { ano } = await params;
  return <Pagina aba={aba} ano={Number(ano)} />;
}

export async function paginaDoMes(aba: Aba, params: Promise<{ ano: string; mes: string }>) {
  const { ano, mes } = await params;
  return <Pagina aba={aba} ano={Number(ano)} mes={Number(mes)} />;
}
