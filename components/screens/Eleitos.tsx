'use client';
// Quem governa: prefeito, vice e vereadores eleitos na última eleição municipal, com partido, votos e bens declarados
// ao TSE. Só no ano inteiro e só nos anos do mandato.
import { ChevronDown } from 'lucide-react';
import type { Candidato } from '../../lib/types';
import { useDados } from '../Dados';
import { brl, int, pct } from '../format';
import { Cartao, Titulo } from '../ui';

function Partido({ sigla }: { sigla: string }) {
  return <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[12px] font-bold tracking-wide text-slate-700">{sigla}</span>;
}

function Votos({ c }: { c: Candidato }) {
  return (
    <span className="num">
      {int(c.votos)} {c.votos === 1 ? 'voto' : 'votos'}
      {c.pct !== undefined ? ` (${pct(c.pct)})` : ''}
    </span>
  );
}

const bens = (v: number) => (v > 0 ? brl(v) : 'nenhum bem declarado');

export function SecaoEleitos() {
  const { eleitos: e, resumo } = useDados();
  if (!e || resumo.periodo) return null;
  const pref = e.prefeitos.find((p) => p.eleito);
  const outros = e.prefeitos.filter((p) => p !== pref);
  return (
    <section aria-labelledby="eleitos">
      <Titulo id="eleitos">Quem foi eleito</Titulo>
      <Cartao as="div">
        {pref && (
          <div className="px-4 py-4">
            <p className="text-[13px] font-semibold text-suave">
              Prefeitura, mandato {e.mandato[0]} a {e.mandato[1]}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[19px] font-extrabold leading-tight tracking-[-0.01em]">{pref.nomeUrna}</span>
              <Partido sigla={pref.partido} />
            </p>
            <p className="mt-0.5 text-[14px] text-suave">
              {pref.nome !== pref.nomeUrna ? `${pref.nome}. ` : ''}
              <Votos c={pref} /> na eleição de {e.ano}.
            </p>
            {pref.vice && (
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px]">
                <span>
                  Vice: <span className="font-semibold">{pref.vice.nomeUrna}</span>
                </span>
                <Partido sigla={pref.vice.partido} />
              </p>
            )}
            {pref.coligacao && <p className="mt-1 text-[13px] leading-snug text-suave">Coligação: {pref.coligacao}</p>}
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-slate-50 px-3 py-2.5 text-[13px]">
              <dt className="text-suave">Bens declarados</dt>
              <dd className="num text-right font-semibold">{bens(pref.bens)}</dd>
              {pref.vice && (
                <>
                  <dt className="text-suave">Bens do vice</dt>
                  <dd className="num text-right font-semibold">{bens(pref.vice.bens)}</dd>
                </>
              )}
            </dl>
            {outros.length > 0 && (
              <div className="mt-3">
                <p className="text-[13px] font-semibold text-suave">{outros.length === 1 ? 'Outro candidato' : 'Outros candidatos'}</p>
                <ul className="mt-1 space-y-1">
                  {outros.map((o) => (
                    <li key={o.numero} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14.5px]">
                      <span>
                        {o.nomeUrna} <span className="text-[12.5px] text-suave">{o.partido}</span>
                      </span>
                      <span className="text-[13.5px] text-suave">
                        <Votos c={o} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {e.vereadores.length > 0 && (
          <div className="border-t border-linha">
            <div className="px-4 pt-4">
              <p className="text-[15px] font-semibold">Câmara de Vereadores</p>
              <p className="text-[13.5px] leading-snug text-suave">
                {e.vereadores.length} eleitos entre {e.candidatosVereador} candidatos.
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Cadeiras por partido">
                {e.vereadoresPorPartido.map(([p, n]) => (
                  <li key={p} className="rounded-full border border-linha px-2.5 py-0.5 text-[13px]">
                    <span className="font-bold">{p}</span> <span className="num text-suave">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
            <ul className="mt-2 divide-y divide-linha">
              {e.vereadores.slice(0, 5).map((v) => (
                <Vereador key={v.numero} v={v} />
              ))}
            </ul>
            {e.vereadores.length > 5 && (
              <details className="group border-t border-linha">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[14px] font-semibold text-marca active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                  Ver os outros {e.vereadores.length - 5}
                  <ChevronDown size={18} className="transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <ul className="divide-y divide-linha border-t border-linha">
                  {e.vereadores.slice(5).map((v) => (
                    <Vereador key={v.numero} v={v} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <p className="border-t border-linha px-4 py-3 text-[12.5px] leading-snug text-suave">
          Votos do 1º turno. Bens são os valores que cada candidato declarou ao registrar a candidatura em {e.ano}. Fonte: {e.fonte}.
        </p>
      </Cartao>
    </section>
  );
}

function Vereador({ v }: { v: Candidato }) {
  return (
    <li className="px-4 py-2.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-[15px] font-semibold leading-snug">
          {v.nomeUrna} <span className="text-[12.5px] font-bold text-suave">{v.partido}</span>
        </span>
        <span className="shrink-0 text-[13.5px] text-suave">
          <Votos c={v} />
        </span>
      </span>
      <span className="block text-[12.5px] text-suave">Bens declarados: {bens(v.bens)}</span>
    </li>
  );
}
