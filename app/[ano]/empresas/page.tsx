import { paginaDoAno } from '../../Pagina';
import { anosComRota } from '../../dados-iniciais';

// Anos anteriores: páginas próprias (/2025/empresas/), com os dados daquele ano embutidos.
export const dynamicParams = false;
export function generateStaticParams() {
  return anosComRota().map((ano) => ({ ano: String(ano) }));
}

export default function Page({ params }: { params: Promise<{ ano: string }> }) {
  return paginaDoAno('empresas', params);
}
