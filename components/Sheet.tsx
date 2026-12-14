'use client';
// Gaveta que sobe do rodapé (bottom sheet). Fecha com o X, tocando fora, arrastando para baixo, Esc
// ou o botão Voltar do celular (a gaveta aberta ocupa uma entrada no histórico do navegador).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { MarcaDagua } from './MarcaDagua';

export function Sheet({ aberto, aoFechar, titulo, children, rodape }: { aberto: boolean; aoFechar: () => void; titulo: string; children: ReactNode; rodape?: ReactNode }) {
  const [montado, setMontado] = useState(aberto);
  const [visivel, setVisivel] = useState(false);
  const [arrasto, setArrasto] = useState(0);
  const inicioY = useRef<number | null>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  const corpo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (aberto) {
      setMontado(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setVisivel(true)));
      return () => cancelAnimationFrame(id);
    }
    setVisivel(false);
    const t = setTimeout(() => setMontado(false), 220);
    return () => clearTimeout(t);
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const antes = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    fechar.current?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar();
    window.addEventListener('keydown', tecla);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', tecla);
      antes?.focus?.({ preventScroll: true });
    };
  }, [aberto, aoFechar]);

  // Voltar do celular fecha a gaveta em vez de sair da página
  const empurrou = useRef(false);
  const fecharAtual = useRef(aoFechar);
  fecharAtual.current = aoFechar;
  useEffect(() => {
    if (!aberto) {
      if (empurrou.current) {
        empurrou.current = false;
        try { window.history.back(); } catch { /* sem histórico */ }
      }
      return;
    }
    if (!empurrou.current) {
      try {
        window.history.pushState({ ...(window.history.state ?? {}), __folha: true }, '');
        empurrou.current = true;
      } catch { /* moldura sem histórico */ }
    }
    const aoVoltar = () => {
      if (!empurrou.current) return;
      empurrou.current = false;
      fecharAtual.current();
    };
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, [aberto]);

  // conteúdo novo dentro da mesma gaveta (ex.: empresa → gasto) volta ao topo
  useEffect(() => { corpo.current?.scrollTo({ top: 0 }); }, [titulo]);

  if (!montado) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={titulo}>
      <button type="button" aria-label="Fechar" onClick={aoFechar}
        className={`absolute inset-0 bg-slate-900/40 transition-opacity duration-200 ${visivel ? 'opacity-100' : 'opacity-0'}`} />
      <div
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] max-w-[520px] flex-col rounded-t-[22px] bg-white shadow-folha transition-transform duration-200 ease-out"
        style={{ transform: visivel ? `translateY(${arrasto}px)` : 'translateY(100%)', transitionDuration: arrasto ? '0ms' : undefined }}
      >
        <div
          className="flex shrink-0 cursor-grab items-center gap-2 px-4 pb-2 pt-2.5 touch-none"
          onPointerDown={(e) => { inicioY.current = e.clientY; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
          onPointerMove={(e) => { if (inicioY.current !== null) setArrasto(Math.max(0, e.clientY - inicioY.current)); }}
          onPointerUp={() => { if (arrasto > 110) aoFechar(); setArrasto(0); inicioY.current = null; }}
          onPointerCancel={() => { setArrasto(0); inicioY.current = null; }}
        >
          <span className="absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-slate-300" aria-hidden />
          <p className="mt-3 flex-1 truncate text-[15px] font-semibold text-suave">{titulo}</p>
          <button ref={fechar} type="button" onClick={aoFechar} aria-label="Fechar"
            className="mt-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-tinta active:bg-slate-200">
            <X size={20} aria-hidden />
          </button>
        </div>
        <div ref={corpo} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">{children}</div>
        {rodape && <div className="shrink-0 border-t border-linha px-5 pb-2 pt-3">{rodape}</div>}
        <MarcaDagua />
      </div>
    </div>
  );
}
