'use client';
// As contas da prefeitura pelos relatórios fiscais entregues ao Tesouro Nacional (RREO e RGF, no Siconfi):
// mínimos de saúde e educação, limite de gasto com pessoal, investimentos em obras e gasto por área. Só no ano inteiro.
import { Check, ChevronDown, ChevronRight, CircleAlert, Clock3 } from 'lucide-react';
import type { Contas, IndicadorConta } from '../../lib/types';
import { useDados } from '../Dados';
import { brl, brlCurto, pct } from '../format';
import { useNav } from '../nav';
import { Barra, Cartao, cx, Titulo } from '../ui';

const TOM: Record<IndicadorConta['situacao'], { cor: string; texto: string; fundo: string; Icone: typeof Check }> = {
  ok: { cor: '#15803D', texto: 'text-ok', fundo: 'bg-ok-fundo', Icone: Check },
  parcial: { cor: '#B45309', texto: 'text-atencao', fundo: 'bg-atencao-fundo', Icone: Clock3 },
  atencao: { cor: '#B45309', texto: 'text-atencao', fundo: 'bg-atencao-fundo', Icone: CircleAlert },
  fora: { cor: '#BE123C', texto: 'text-alerta', fundo: 'bg-alerta-fundo', Icone: CircleAlert },
};

/** escala da barra: o mínimo ou o limite fica perto do meio, sem cortar valores altos */
function escala(i: IndicadorConta) {
  const base = i.tipo === 'maximo' ? i.referencia * 1.15 : i.referencia * 2;
  return Math.min(100, Math.max(base, i.pct * 1.1));
}

function Indicador({ i }: { i: IndicadorConta }) {
  const t = TOM[i.situacao];
  const max = escala(i);
  return (
    <li className="px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-semibold leading-snug">{i.nome}</p>
        <p className="num shrink-0 text-[20px] font-extrabold tracking-[-0.02em]">{pct(i.pct)}</p>
      </div>
      <p className="text-[13.5px] leading-snug text-suave">{i.regra}</p>
      <div className="mt-2.5">
        <Barra valor={i.pct / max} cor={t.cor} fundo="#F1F5F9" altura={8} marca={i.referencia / max} />
      </div>
      <p className={cx('mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] font-semibold', t.fundo, t.texto)}>
        <t.Icone size={13} aria-hidden /> {i.texto}
      </p>
      <p className="mt-1 text-[12.5px] leading-snug text-suave">
        {i.valor !== null ? `${brl(i.valor)} ${i.tipo === 'maximo' ? 'gastos' : 'aplicados'} ` : ''}{i.periodo}
      </p>
    </li>
  );
}

function Orcamento({ c }: { c: Contas }) {
  const o = c.orcamento;
  if (!o) return null;
  const sobra = (o.resultado ?? 0) >= 0;
  return (
    <li className="px-4 py-3.5">
      <p className="text-[15px] font-semibold leading-snug">Arrecadado e gasto {o.periodo}</p>
      {o.resultado === null && <p className="text-[13px] leading-snug text-suave">O ano ainda não fechou: parte do que foi reservado só será paga nos próximos meses.</p>}
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
        <div>
          <dt className="text-[12.5px] text-suave">Arrecadou</dt>
          <dd className="num text-[16px] font-bold">{brlCurto(o.arrecadado)}</dd>
        </div>
        <div>
          <dt className="text-[12.5px] text-suave">Reservou para gastar</dt>
          <dd className="num text-[16px] font-bold">{brlCurto(o.empenhado)}</dd>
        </div>
        <div>
          <dt className="text-[12.5px] text-suave">Já pagou</dt>
          <dd className="num text-[16px] font-bold">{brlCurto(o.pago)}</dd>
        </div>
        {o.resultado !== null ? (
          <div>
            <dt className="text-[12.5px] text-suave">{sobra ? 'Arrecadou a mais' : 'Reservou a mais'}</dt>
            <dd className={cx('num text-[16px] font-bold', sobra ? 'text-ok' : 'text-alerta')}>{brlCurto(Math.abs(o.resultado))}</dd>
          </div>
        ) : (
          <div>
            <dt className="text-[12.5px] text-suave">Previsão para o ano</dt>
            <dd className="num text-[16px] font-bold">{brlCurto(o.previsto)}</dd>
          </div>
        )}
      </dl>
      {o.restosAPagar !== null && o.restosAPagar > 0.5 && (
        <p className="mt-2.5 text-[13px] leading-snug text-suave">
          Contas de anos anteriores que ainda faltava pagar: <span className="num font-semibold text-tinta">{brl(o.restosAPagar)}</span>.
        </p>
      )}
    </li>
  );
}

export function SecaoContas() {
  const { contas: c, resumo } = useDados();
  const { Link } = useNav();
  if (!c || resumo.periodo) return null;
  const visiveis = c.areas.filter((a) => a.pct >= 1);
  const primeiras = visiveis.slice(0, 6);
  const demais = c.areas.filter((a) => !primeiras.includes(a));
  const maxArea = c.areas[0]?.valor || 1;
  return (
    <>
      {c.indicadores.length > 0 && (
        <section aria-labelledby="lei">
          <Titulo id="lei">O que a lei exige</Titulo>
          <Cartao as="div">
            <ul className="divide-y divide-linha">
              {c.indicadores.map((i) => <Indicador key={i.id} i={i} />)}
            </ul>
            <div className="space-y-1.5 border-t border-linha px-4 py-3 text-[12.5px] leading-snug text-suave">
              {c.ausentes.length > 0 && (
                <p>
                  Os relatórios de {c.ano} entregues ao Tesouro{c.ausentes.includes('educação') ? ' e ao FNDE' : ''} vieram sem o percentual de {c.ausentes.join(' e ')}.
                </p>
              )}
              <p>
                A Constituição manda aplicar ao menos 15% dos impostos em saúde e 25% em educação. A Lei de Responsabilidade Fiscal limita o gasto com pessoal da prefeitura a 54% da receita corrente líquida. A linha na barra marca a regra.
              </p>
            </div>
          </Cartao>
        </section>
      )}

      {(c.orcamento || c.investimentos || c.areas.length > 0) && (
        <section aria-labelledby="areas">
          <Titulo id="areas">Orçamento e gasto por área</Titulo>
          <Cartao as="div">
            <ul className="divide-y divide-linha">
              <Orcamento c={c} />
              {c.investimentos && (
                <li>
                  <Link aba="gastos" params={{ categoria: 'obras' }} className="flex items-center gap-3 px-4 py-3.5 active:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold leading-snug">Obras, máquinas e equipamentos</span>
                      <span className="num mt-0.5 block text-[20px] font-extrabold tracking-[-0.02em]">{brl(c.investimentos.empenhado)}</span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-suave">
                        {pct(c.investimentos.pct)} de tudo o que foi reservado para gastar {c.investimentos.periodo}. Já executado: {brlCurto(c.investimentos.liquidado)}. Toque para ver os gastos com obras.
                      </span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-suave" aria-hidden />
                  </Link>
                </li>
              )}
              {primeiras.map((a) => (
                <li key={a.oficial} className="px-4 py-3">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-[15px] font-semibold leading-snug">{a.nome}</span>
                    <span className="num shrink-0 text-[15px] font-bold">{brlCurto(a.valor)}</span>
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <Barra valor={a.valor / maxArea} cor="#0E3B57" fundo="#F1F5F9" altura={6} />
                    <span className="num w-11 shrink-0 text-right text-[12.5px] text-suave">{pct(a.pct)}</span>
                  </span>
                </li>
              ))}
              {demais.length > 0 && (
                <li>
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[14px] font-semibold text-marca active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                      Mais {demais.length} {demais.length === 1 ? 'área' : 'áreas'}
                      <ChevronDown size={18} className="transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <ul className="space-y-2 px-4 pb-4">
                      {demais.map((a) => (
                        <li key={a.oficial} className="flex items-baseline justify-between gap-3 text-[14.5px]">
                          <span>{a.nome}</span>
                          <span className="num shrink-0 font-semibold">{brl(a.valor)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              )}
            </ul>
            <p className="border-t border-linha px-4 py-3 text-[12.5px] leading-snug text-suave">
              Valores reservados (empenhados) por área de governo, com salários incluídos. Fonte: {c.fonte}.
              {c.bimestre !== null && c.bimestre < 6 ? ' Os relatórios são entregues a cada dois meses, por isso os dados mais recentes demoram a aparecer.' : ''}
            </p>
          </Cartao>
        </section>
      )}
    </>
  );
}
