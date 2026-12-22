'use client';
// De onde vem o dinheiro: receitas da prefeitura (Tesouro Nacional, Siconfi), no Resumo.
import { ChevronDown } from 'lucide-react';
import type { GrupoReceita, Receitas } from '../../lib/types';
import { useDados } from '../Dados';
import { brl, brlCurto, nomeMes, pct } from '../format';
import { Barra, Cartao, Titulo } from '../ui';

const COR: Record<GrupoReceita['id'], string> = {
  federal: '#1F6FB2',
  estadual: '#0F8A6A',
  fundeb: '#7A4FC2',
  proprios: '#C2410C',
  emendas: '#BE185D',
  obras: '#A16207',
  previdencia: '#475569',
  emprestimos: '#9F1239',
  outras: '#94A3B8',
};

function periodoReceitas(r: Receitas, mes?: number | null) {
  if (mes) return `em ${nomeMes(mes)} de ${r.ano}`;
  const ult = r.meses[r.meses.length - 1];
  if (r.meses.length === 12) return `em ${r.ano}`;
  return ult === 1 ? `em janeiro de ${r.ano}` : `de janeiro a ${nomeMes(ult)} de ${r.ano}`;
}

export function SecaoReceitas() {
  const { receitas: r, resumo } = useDados();
  const mes = resumo.periodo?.mes ?? null;
  if (r === undefined) return null;
  return (
    <section aria-labelledby="receitas">
      <Titulo id="receitas">De onde vem o dinheiro</Titulo>
      {!r ? (
        <Cartao as="div" className="p-4">
          <p className="text-[15px] leading-snug text-suave">
            {mes
              ? `As receitas de ${nomeMes(mes)} de ${resumo.ano} ainda não foram entregues ao Tesouro Nacional. A prefeitura entrega cada mês até o fim do mês seguinte.`
              : `As receitas de ${resumo.ano} ainda não estão no Tesouro Nacional.`}
          </p>
        </Cartao>
      ) : (
        <Cartao as="div">
          <div className="px-4 pb-3 pt-4">
            <p className="text-[14px] font-semibold text-suave">A prefeitura recebeu {periodoReceitas(r, mes)}</p>
            <p className="num mt-0.5 text-[26px] font-extrabold tracking-[-0.02em]">{brl(r.total)}</p>
          </div>
          <ul className="divide-y divide-linha border-t border-linha">
            {r.grupos.map((g) => (
              <li key={g.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                    <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: COR[g.id] }} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-[15px] font-semibold leading-snug">{g.nome}</span>
                        <span className="num shrink-0 text-[15px] font-bold">{brlCurto(g.valor)}</span>
                      </span>
                      <span className="mt-1.5 flex items-center gap-2">
                        <Barra valor={g.valor / (r.grupos[0]?.valor || 1)} cor={COR[g.id]} fundo="#F1F5F9" altura={6} />
                        <span className="num w-11 shrink-0 text-right text-[12.5px] text-suave">{pct((100 * g.valor) / (r.bruto || 1))}</span>
                      </span>
                    </span>
                    <ChevronDown size={18} className="shrink-0 text-suave transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <ul className="space-y-2.5 bg-slate-50/70 px-4 pb-4 pt-1">
                    {g.itens.map((i) => (
                      <li key={i.nome} className="pl-4">
                        <p className="flex items-baseline justify-between gap-3 text-[14.5px]">
                          <span className="font-medium">{i.nome}</span>
                          <span className="num shrink-0 font-semibold">{brl(i.valor)}</span>
                        </p>
                        {i.nota && <p className="mt-0.5 text-[13px] leading-snug text-suave">{i.nota}</p>}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
            {r.deducoes > 0.5 && (
              <li className="flex items-start gap-3 px-4 py-3">
                <span className="h-9 w-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-[15px] font-semibold leading-snug">Separado para o FUNDEB</span>
                    <span className="num shrink-0 text-[15px] font-bold">−{brlCurto(r.deducoes)}</span>
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-suave">
                    Por lei, 20% do FPM, do ICMS, do IPVA e de outros repasses vão para o fundo da educação básica do estado. O município recebe de volta pelo FUNDEB, que aparece acima.
                  </span>
                </span>
              </li>
            )}
          </ul>
          <p className="border-t border-linha px-4 py-3 text-[12.5px] leading-snug text-suave">
            Fonte: {r.fonte}. A prefeitura entrega cada mês até o fim do mês seguinte, por isso os meses mais recentes demoram a aparecer.
          </p>
        </Cartao>
      )}
    </section>
  );
}
