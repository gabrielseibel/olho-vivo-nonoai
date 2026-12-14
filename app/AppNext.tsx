'use client';
// Cola entre as telas e o Next.js: rotas reais (/gastos/?c=obras) e next/link.

import { Suspense, useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Dataset } from '@/lib/types';
import { App } from '@/components/App';
import { DadosProvider, type Arquivos } from '@/components/Dados';
import { NavProvider, paramsParaQuery, queryParaParams, type Aba, type LinkProps, type Nav, type Params } from '@/components/nav';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const rota = (aba: Aba, p?: Params) => `${aba === 'resumo' ? '/' : `/${aba}/`}${paramsParaQuery(p)}`;
const SEM_PARAMS: Params = {};

function Link({ aba, params, children, ...rest }: LinkProps) {
  return <NextLink href={rota(aba, params)} {...rest}>{children}</NextLink>;
}

/**
 * Lê ?e=, ?c=… da URL e avisa o App. Fica sozinho dentro do <Suspense>: assim a tela pré-desenhada
 * na compilação é só "acordada" pelo React (não redesenhada), e aparece de imediato no celular.
 */
function LeitorParams({ aoMudar }: { aoMudar: (p: Params) => void }) {
  const chave = useSearchParams().toString();
  useEffect(() => { aoMudar(chave ? queryParaParams(new URLSearchParams(chave)) : SEM_PARAMS); }, [chave, aoMudar]);
  return null;
}

export function AppNext({ aba, inicial, arquivos }: { aba: Aba; inicial?: Dataset | null; arquivos?: Arquivos }) {
  const router = useRouter();
  const [params, setParams] = useState<Params>(SEM_PARAMS);
  const nav: Nav = useMemo(() => ({
    Link,
    ir: (a, p) => router.push(rota(a, p)),
    linkDoGasto: (id) => {
      const site = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin + BASE : '');
      return site ? `${site}/gastos/?e=${encodeURIComponent(id)}` : null;
    },
  }), [router]);

  return (
    <NavProvider value={nav}>
      <DadosProvider base={`${BASE}/dados/`} inicial={inicial ?? undefined} arquivos={arquivos}>
        <Suspense fallback={null}><LeitorParams aoMudar={setParams} /></Suspense>
        <App aba={aba} params={params} />
      </DadosProvider>
    </NavProvider>
  );
}
