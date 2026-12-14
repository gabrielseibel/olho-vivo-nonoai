// Uma aba de um ano: o resumo daquele ano vai embutido no HTML (servidor, na compilação).
import type { Aba } from '@/components/nav';
import { AppNext } from './AppNext';
import { lerAnos, pessoalInicial, resumoInicial } from './dados-iniciais';

export function Pagina({ aba, ano }: { aba: Aba; ano?: number }) {
  const anos = lerAnos();
  const a = ano ?? anos.padrao;
  return (
    <AppNext aba={aba} ano={a} anos={anos} inicial={resumoInicial(aba, a)}
      arquivos={aba === 'salarios' ? { pessoal: pessoalInicial(a) } : undefined} />
  );
}

export async function paginaDoAno(aba: Aba, params: Promise<{ ano: string }>) {
  const { ano } = await params;
  return <Pagina aba={aba} ano={Number(ano)} />;
}
