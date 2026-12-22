'use client';
// Emendas parlamentares: o dinheiro de deputados, senadores, bancadas e comissões que chegou à cidade, para que é,
// e, para os deputados, como participaram das votações do Plenário da Câmara.
import { ChevronDown, ExternalLink } from 'lucide-react';
import type { AutorEmenda, RecebimentoEmenda, VotoDeputado } from '../../lib/types';
import { useDados } from '../Dados';
import { brl, brlCurto, int, nomeMes } from '../format';
import { Barra, Cartao, cx, Titulo } from '../ui';

const TIPO: Record<RecebimentoEmenda['tipo'], string> = {
  pix: 'Emenda Pix',
  definida: 'Com destino definido',
  bancada: 'Emenda de bancada',
  comissao: 'Emenda de comissão',
  relator: 'Emenda de relator',
  outra: 'Emenda',
};

const COR_VOTO: Record<string, string> = {
  Sim: 'bg-ok-fundo text-ok',
  Não: 'bg-alerta-fundo text-alerta',
};

const mesCurtoBr = (m: string) => `${nomeMes(Number(m.slice(5, 7)))} de ${m.slice(0, 4)}`;
const dataBr = (d: string) => d.split('-').reverse().join('/');

function Voto({ v }: { v: VotoDeputado }) {
  return (
    <li className="py-2">
      <p className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="text-suave">{dataBr(v.data)}</span>
        <span className={cx('rounded-full px-2 py-0.5 text-[12px] font-bold', COR_VOTO[v.voto] ?? 'bg-slate-100 text-slate-700')}>{v.voto}</span>
      </p>
      <p className="mt-0.5 text-[13.5px] leading-snug">{v.votacao}</p>
      {v.proposicao && <p className="mt-0.5 text-[12.5px] leading-snug text-suave">{v.proposicao}</p>}
    </li>
  );
}

function Autor({ a, ano, votacoes }: { a: AutorEmenda; ano: number; votacoes: number | null }) {
  const p = a.parlamentar;
  const link = p
    ? p.cargo === 'deputado'
      ? `https://www.camara.leg.br/deputados/${p.id}`
      : `https://www25.senado.leg.br/web/senadores/senador/-/perfil/${p.id}`
    : null;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 active:bg-slate-50 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-snug">{a.autor}</span>
            <span className="block text-[12.5px] leading-snug text-suave">{a.rotulo}</span>
          </span>
          <span className="num shrink-0 pt-0.5 text-[15px] font-bold">{brlCurto(a.total)}</span>
          <ChevronDown size={18} className="mt-0.5 shrink-0 text-suave transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-3 px-4 pb-4">
          <ul className="space-y-2.5">
            {a.itens.map((i, k) => (
              <li key={`${i.emenda}-${i.mes}-${k}`} className="rounded-xl bg-slate-50 px-3 py-2.5">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-semibold text-suave">
                    {mesCurtoBr(i.mes)}
                    <span className={cx('rounded-md px-1.5 py-0.5 text-[11.5px] font-bold', i.tipo === 'pix' ? 'bg-pink-50 text-pink-800' : 'bg-white text-slate-600')}>{TIPO[i.tipo]}</span>
                  </span>
                  <span className="num shrink-0 text-[14px] font-bold">{brl(i.valor)}</span>
                </p>
                {i.objeto && <p className="mt-1 text-[14px] leading-snug">{i.objeto}</p>}
                <p className="mt-1 text-[12.5px] leading-snug text-suave">
                  Para: {i.favorecido}
                  {i.area ? `. Área: ${i.area}` : ''}
                  {i.anoEmenda && i.anoEmenda !== Number(i.mes.slice(0, 4)) ? `. Emenda do orçamento de ${i.anoEmenda}` : ''}.
                </p>
              </li>
            ))}
          </ul>
          {p?.cargo === 'deputado' && p.votou !== undefined && votacoes ? (
            <div className="rounded-xl border border-linha px-3 py-2.5">
              <p className="text-[14px] font-semibold">Votações no Plenário da Câmara em {ano}</p>
              <p className="text-[13px] leading-snug text-suave">
                Votou em {int(p.votou)} de {int(votacoes)} votações nominais. Quem assumiu ou se licenciou durante o ano aparece com menos.
              </p>
              <div className="mt-2">
                <Barra valor={p.votou / votacoes} cor="#0E3B57" fundo="#F1F5F9" altura={6} />
              </div>
              {p.ultimos && p.ultimos.length > 0 && (
                <>
                  <p className="mt-3 text-[12.5px] font-semibold text-suave">Últimos votos</p>
                  <ul className="divide-y divide-linha">{p.ultimos.map((v, k) => <Voto key={k} v={v} />)}</ul>
                </>
              )}
            </div>
          ) : null}
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-marca">
              {p?.cargo === 'deputado' ? 'Ver na Câmara dos Deputados' : 'Ver no Senado'} <ExternalLink size={14} aria-hidden />
            </a>
          )}
        </div>
      </details>
    </li>
  );
}

export function SecaoEmendas() {
  const { emendas: e } = useDados();
  if (!e) return null;
  const quando = e.mes ? `em ${nomeMes(e.mes)} de ${e.ano}` : `em ${e.ano}`;
  const primeiros = e.autores.slice(0, 6);
  const demais = e.autores.slice(6);
  const maxAno = Math.max(...e.porAno.map((x) => x.total), 1);
  return (
    <section aria-labelledby="emendas">
      <Titulo id="emendas">Emendas parlamentares</Titulo>
      <Cartao as="div">
        <div className="px-4 pt-4">
          <p className="text-[13px] font-semibold text-suave">Chegou {quando}</p>
          <p className="num text-[24px] font-extrabold tracking-[-0.02em]">{brl(e.total)}</p>
          <p className="text-[13.5px] leading-snug text-suave">
            {e.quantidade === 0
              ? 'Nenhum repasse de emenda registrado no período.'
              : `${e.quantidade} ${e.quantidade === 1 ? 'repasse' : 'repasses'} de ${e.autores.length} ${e.autores.length === 1 ? 'autor' : 'autores'}, para a prefeitura e entidades da cidade.`}
          </p>
          {!e.mes && e.porAno.length > 1 && (
            <ul className="mt-3 space-y-1.5" aria-label="Emendas recebidas por ano">
              {e.porAno.map((x) => (
                <li key={x.ano} className="flex items-center gap-2 text-[12.5px]">
                  <span className={cx('num w-9 shrink-0', x.ano === e.ano ? 'font-bold text-tinta' : 'text-suave')}>{x.ano}</span>
                  <Barra valor={x.total / maxAno} cor={x.ano === e.ano ? '#BE185D' : '#CBD5E1'} fundo="transparent" altura={8} />
                  <span className="num w-[72px] shrink-0 text-right text-suave">{brlCurto(x.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {e.autores.length > 0 && (
          <>
            <p className="mt-4 border-t border-linha px-4 pb-1 pt-3 text-[13px] font-semibold text-suave">Quem mandou</p>
            <ul className="divide-y divide-linha">
              {primeiros.map((a) => <Autor key={a.autor} a={a} ano={e.ano} votacoes={e.votacoesPlenario} />)}
            </ul>
            {demais.length > 0 && (
              <details className="group border-t border-linha">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[14px] font-semibold text-marca active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                  Ver os outros {demais.length}
                  <ChevronDown size={18} className="transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <ul className="divide-y divide-linha border-t border-linha">
                  {demais.map((a) => <Autor key={a.autor} a={a} ano={e.ano} votacoes={e.votacoesPlenario} />)}
                </ul>
              </details>
            )}
          </>
        )}
        <div className="space-y-1.5 border-t border-linha px-4 py-3 text-[12.5px] leading-snug text-suave">
          <p>
            Emenda Pix chega direto na conta da prefeitura, que decide o uso. Com destino definido, o dinheiro já vem para uma finalidade, quase sempre pelo fundo municipal de saúde ou de assistência social. Toque em um nome para ver cada repasse.
          </p>
          <p>
            Fonte: {e.fonte}.{e.fonteVotacoes ? ` Partidos e votações: ${e.fonteVotacoes}.` : ''}
          </p>
        </div>
      </Cartao>
    </section>
  );
}
