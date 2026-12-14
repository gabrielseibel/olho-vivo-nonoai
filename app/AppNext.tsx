'use client';
// Cola entre as telas e o Next.js: rotas reais (/gastos/?c=obras) e next/link.

import { Suspense, useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Anos, Dataset } from '@/lib/types';
import { App } from '@/components/App';
import { DadosProvider, type Arquivos } from '@/components/Dados';
import { NavProvider, paramsParaQuery, queryParaParams, type Aba, type LinkProps, type Nav, type Params } from '@/components/nav';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
/** /gastos/?c=obras no ano padrão; /2025/gastos/?c=obras nos outros; /2026/03/gastos/ num mês */
const rota = (aba: Aba, p: Params | undefined, prefixo: string) => `${prefixo}${aba === 'resumo' ? '/' : `/${aba}/`}${paramsParaQuery(p)}`;
const mm = (m: number) => String(m).padStart(2, '0');
const SEM_PARAMS: Params = {};

/**
 * Lê ?e=, ?c=… da URL e avisa o App. Fica sozinho dentro do <Suspense>: assim a tela pré-desenhada
 * na compilação é só "acordada" pelo React (não redesenhada), e aparece de imediato no celular.
 */
function LeitorParams({ aoMudar }: { aoMudar: (p: Params) => void }) {
  const chave = useSearchParams().toString();
  useEffect(() => { aoMudar(chave ? queryParaParams(new URLSearchParams(chave)) : SEM_PARAMS); }, [chave, aoMudar]);
  return null;
}

export function AppNext({ aba, ano, mes = null, anos, inicial, arquivos }: { aba: Aba; ano: number; mes?: number | null; anos: Anos; inicial?: Dataset | null; arquivos?: Arquivos }) {
  const router = useRouter();
  const [params, setParams] = useState<Params>(SEM_PARAMS);
  const nav: Nav = useMemo(() => {
    const prefixo = (a: number, m: number | null = null) => (m ? `/${a}/${mm(m)}` : a === anos.padrao ? '' : `/${a}`);
    const Link = ({ aba: destino, params: p, children, ...rest }: LinkProps) => (
      <NextLink href={rota(destino, p, prefixo(ano, mes))} {...rest}>{children}</NextLink>
    );
    // ao trocar de período ficam só os filtros; os números de gasto, empresa e servidor mudam de um período para outro
    const filtros = (p?: Params): Params => ({ categoria: p?.categoria, filtro: p?.filtro, q: p?.q });
    return {
      Link,
      ir: (a, p) => router.push(rota(a, p, prefixo(ano, mes))),
      linkDoGasto: (id) => {
        const site = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin + BASE : '');
        return site ? `${site}${prefixo(Number(id.slice(0, 4)) || ano)}/gastos/?e=${encodeURIComponent(id)}` : null;
      },
      ano,
      anos: anos.anos,
      // troca de ano: abre a mesma aba no outro ano (os números de gasto, empresa e servidor mudam de um ano para outro)
      irAno: (novo, a, p) => router.push(rota(a, filtros(p), prefixo(novo))),
      mes,
      irPeriodo: (novoAno, novoMes, a, p) => router.push(rota(a, filtros(p), prefixo(novoAno, novoMes))),
    };
  }, [router, ano, mes, anos]);

  return (
    <NavProvider value={nav}>
      <DadosProvider key={`${ano}-${mes ?? ''}`} base={`${BASE}/dados/${ano}/${mes ? `${mm(mes)}/` : ''}`} inicial={inicial ?? undefined} arquivos={arquivos}>
        <Suspense fallback={null}><LeitorParams aoMudar={setParams} /></Suspense>
        <App aba={aba} params={params} />
      </DadosProvider>
    </NavProvider>
  );
}
