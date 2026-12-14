// Aviso permanente de que o site está em teste: aparece no rodapé de todas as telas e gavetas,
// inclusive em capturas de tela compartilhadas.

export const AVISO_TESTE = 'Site em teste e em desenvolvimento, feito com dados públicos. Não é um canal oficial da prefeitura.';

export function MarcaDagua({ faixa = false }: { faixa?: boolean }) {
  return (
    <p role="note" className={`pointer-events-none flex shrink-0 select-none items-center justify-center gap-1.5 px-3 text-left text-[11px] font-medium leading-tight text-slate-500 ${faixa ? 'border-b border-linha/70 bg-fundo/90 py-1.5' : 'pb-[max(8px,env(safe-area-inset-bottom))] pt-1'}`}>
      <span className="shrink-0 whitespace-nowrap rounded-full bg-atencao-fundo px-1.5 py-px text-[10.5px] font-bold text-[#7A3E06]">Em teste</span>
      <span>Em desenvolvimento, com dados públicos. Não é site oficial.</span>
    </p>
  );
}
