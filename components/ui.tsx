'use client';
import type { ReactNode } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import type { Categoria, Severidade } from '@/lib/types';
import { CATEGORIAS } from './labels';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Cartao({ children, className, as: Tag = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <Tag className={cx('rounded-2xl border border-linha bg-white', className)}>{children}</Tag>;
}

export function Titulo({ children, acao, id }: { children: ReactNode; acao?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
      <h2 id={id} className="text-[17px] font-bold leading-tight tracking-[-0.01em]">{children}</h2>
      {acao}
    </div>
  );
}

export function IconeCategoria({ categoria, tamanho = 40 }: { categoria: Categoria; tamanho?: number }) {
  const { Icone, cor, fundo, nome } = CATEGORIAS[categoria];
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full" style={{ width: tamanho, height: tamanho, background: fundo, color: cor }} title={nome}>
      <Icone size={tamanho * 0.48} strokeWidth={2} aria-hidden />
    </span>
  );
}

export function Selo({ children, tom = 'neutro', className }: { children: ReactNode; tom?: 'neutro' | 'atencao' | 'alerta' | 'ok' | 'marca'; className?: string }) {
  const t = {
    neutro: 'bg-slate-100 text-slate-700',
    atencao: 'bg-atencao-fundo text-atencao',
    alerta: 'bg-alerta-fundo text-alerta',
    ok: 'bg-ok-fundo text-ok',
    marca: 'bg-marca-claro text-marca',
  }[tom];
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold leading-5', t, className)}>{children}</span>;
}

export function SeloSeveridade({ s }: { s: Severidade }) {
  return s === 'atencao' ? (
    <Selo tom="alerta"><AlertTriangle size={13} aria-hidden /> Vale conferir</Selo>
  ) : (
    <Selo tom="atencao"><Info size={13} aria-hidden /> Para saber</Selo>
  );
}

/** Barra horizontal simples (proporção 0–1). */
export function Barra({ valor, cor = '#0E3B57', fundo = '#EEF2F6', altura = 8, marca }: { valor: number; cor?: string; fundo?: string; altura?: number; marca?: number }) {
  return (
    <div className="relative w-full overflow-hidden rounded-full" style={{ height: altura, background: fundo }}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(1.5, Math.min(100, valor * 100))}%`, background: cor }} />
      {marca !== undefined && <div className="absolute inset-y-0 w-0.5 bg-tinta/70" style={{ left: `${marca * 100}%` }} aria-hidden />}
    </div>
  );
}

export function Vazio({ titulo, texto, acao }: { titulo: string; texto: string; acao?: ReactNode }) {
  return (
    <div className="px-6 py-14 text-center">
      <p className="text-[17px] font-bold">{titulo}</p>
      <p className="mx-auto mt-1 max-w-xs text-[15px] text-suave">{texto}</p>
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

export function Chip({ ativo, onClick, children, contador }: { ativo: boolean; onClick: () => void; children: ReactNode; contador?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={cx(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors',
        ativo ? 'border-marca bg-marca text-white' : 'border-linha bg-white text-tinta active:bg-slate-50',
      )}
    >
      {children}
      {contador !== undefined && <span className={cx('num text-[12px]', ativo ? 'text-white/80' : 'text-suave')}>{contador}</span>}
    </button>
  );
}
