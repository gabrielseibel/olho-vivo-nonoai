import { paginaDoMes } from '../../../Pagina';
import { mesesComRota } from '../../../dados-iniciais';

// Um mês de um ano (/2026/03/gastos/), com os dados daquele mês embutidos.
export const dynamicParams = false;
export function generateStaticParams() {
  return mesesComRota();
}

export default function Page({ params }: { params: Promise<{ ano: string; mes: string }> }) {
  return paginaDoMes('gastos', params);
}
