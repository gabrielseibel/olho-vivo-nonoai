'use client';
// Salários dos servidores: folha do mês mais recente do Portal da Transparência, em linguagem simples.
// Valores brutos e, quando a fonte publica, os descontos legais (previdência e imposto de renda) de cada pessoa.
// Estagiários e aprendizes só em totais; aposentados e pensionistas, por nome quando a fonte os lista.

import { useEffect, useMemo, useRef, useState, useDeferredValue } from 'react';
import { ExternalLink, Search, X } from 'lucide-react';
import type { FolhaOrgao, Pessoal, Servidor, Vinculo } from '@/lib/types';
import { Esqueleto, useArquivo, useDados } from '../Dados';
import { brl, brlCurto, dataCurta, idade, int, nomeMes, pct, porExtenso } from '../format';
import { useNav } from '../nav';
import { PARTES, VINCULOS } from '../labels';
import type { Params } from '../nav';
import { normalizar } from '../search';
import { Sheet } from '../Sheet';
import { Barra, Cartao, Chip, cx, Selo, Titulo, Vazio } from '../ui';

type Filtro = 'todos' | Vinculo | 'fg';
type Orgao = 'prefeitura' | 'camara';
const NOME_VINCULO = (v: Vinculo, o: Orgao) => (o === 'camara' && v === 'politico' ? 'Vereadores' : VINCULOS[v].nome);
const ORDEM: Vinculo[] = ['concursado', 'contratado', 'cc', 'politico', 'outro', 'aposentado'];
const ATIVO = (s: Servidor) => s.vinculos[0].vinculo !== 'aposentado';
/** descontos legais da pessoa no mês; null quando a fonte não publica */
const descontosDe = (s: Servidor) => (s.vinculos.some((v) => v.descontos != null) ? s.vinculos.reduce((t, v) => t + (v.descontos ?? 0), 0) : null);
const PAGINA = 50;

const mesRef = (ref: string) => `${nomeMes(Number(ref.slice(5, 7)))} de ${ref.slice(0, 4)}`;
const setorCurto = (s: string) => s.split(/,| e /)[0].trim();
const temFg = (s: Servidor) => s.vinculos.some((v) => v.fg.length > 0);
const somaFg = (s: Servidor) => s.vinculos.reduce((t, v) => t + (v.partes.gratificacoes ?? 0), 0);

function Selos({ s }: { s: Servidor }) {
  const v = s.vinculos[0];
  const fg = [...new Set(s.vinculos.flatMap((x) => x.fg))];
  return (
    <span className="mt-2 flex flex-wrap gap-1.5">
      {v.vinculo !== 'aposentado' && <Selo tom={v.vinculo === 'cc' || v.vinculo === 'politico' ? 'marca' : 'neutro'}>{v.cc ?? VINCULOS[v.vinculo].curto}</Selo>}
      {fg.map((f) => <Selo key={f} tom="atencao">{f}</Selo>)}
      {s.vinculos.length > 1 && <Selo>{s.vinculos.length} vínculos</Selo>}
    </span>
  );
}

function DetalheServidor({ s, p, folha, camara, aoFechar }: { s: Servidor | null; p: Pessoal; folha: FolhaOrgao; camara: boolean; aoFechar: () => void }) {
  const ds = useDados();
  const ref = `${folha.referencia}-28`;
  return (
    <Sheet aberto={!!s} aoFechar={aoFechar} titulo="Servidor"
      rodape={
        <a href={(camara ? ds.links.servidoresCamara : undefined) ?? ds.links.servidores ?? p.fonte} target="_blank" rel="noopener noreferrer"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-linha text-[15px] font-bold text-marca active:bg-slate-50">
          <ExternalLink size={18} aria-hidden /> Ver no portal oficial
        </a>
      }>
      {s && (
        <div>
          <p className="pt-1 text-[22px] font-extrabold leading-tight tracking-[-0.02em]">{s.nome}</p>
          <p className="mt-1 text-[15px] text-suave">{ATIVO(s) ? `${s.vinculos[0].funcao}, ${s.vinculos[0].setor}` : s.vinculos[0].regime}</p>
          <div className="mt-4 rounded-2xl bg-fundo p-4">
            <p className="text-[13px] font-semibold text-suave">{ATIVO(s) ? 'Salário' : 'Valor'} bruto em {mesRef(folha.referencia)}</p>
            <p className="num mt-1 text-[28px] font-extrabold tracking-[-0.02em]">{brl(s.total)}</p>
            <p className="num mt-0.5 text-[13.5px] text-suave">{s.posicao}º maior de {int(folha.servidores.length)} na folha {folha === p ? 'da prefeitura' : 'da Câmara'}</p>
          </div>

          {s.vinculos.map((v, i) => {
            const inativo = v.vinculo === 'aposentado';
            const partes = inativo ? [] : (Object.keys(PARTES) as (keyof typeof PARTES)[]).filter((k) => v.partes[k]);
            return (
              <section key={i} className="mt-5">
                {s.vinculos.length > 1 && <h3 className="mb-2 text-[15px] font-bold">Vínculo {i + 1} de {s.vinculos.length}: {brl(v.bruto)}</h3>}
                <dl className="divide-y divide-linha rounded-2xl border border-linha text-[14px]">
                  {((inativo ? [
                    ['Situação', v.regime],
                    v.admissao ? ['Admissão no cadastro', `${dataCurta(v.admissao)} (${idade(v.admissao, ref)})`] : null,
                  ] : [
                    ['Função', v.funcao],
                    ['Setor', v.setor],
                    v.lotacao ? ['Lotação no sistema', v.lotacao] : null,
                    ['Vínculo', v.cc ? `Cargo em comissão, nível ${v.cc}` : v.vinculo === 'outro' || v.vinculo === 'aposentado' ? v.regime : VINCULOS[v.vinculo].curto],
                    v.admissao ? [v.vinculo === 'aposentado' ? 'Recebe desde' : folha === p ? 'Na prefeitura desde' : 'Na Câmara desde', `${dataCurta(v.admissao)} (${idade(v.admissao, ref)})`] : null,
                    v.rescisao ? ['Desligamento', dataCurta(v.rescisao)] : null,
                  ]).filter(Boolean) as [string, string][]).map(([k, x]) => (
                    <div key={k} className="flex items-start justify-between gap-4 px-4 py-3">
                      <dt className="shrink-0 text-suave">{k}</dt>
                      <dd className="text-right font-medium">{x}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 px-1 text-[13px] leading-relaxed text-suave">{folha !== p && v.vinculo === 'politico' ? 'Vereador eleito pela população. Recebe subsídio fixado em lei.' : VINCULOS[v.vinculo].explicacao}</p>

                {partes.length > 0 && (
                  <>
                    <h4 className="mt-4 text-[13px] font-semibold text-suave">De onde vem o valor</h4>
                    <ul className="mt-2 space-y-3">
                      {partes.map((k) => (
                        <li key={k}>
                          <span className="flex items-baseline justify-between gap-3 text-[14px]">
                            <span>{PARTES[k]}</span>
                            <span className="num shrink-0 font-bold">{brl(v.partes[k]!)}</span>
                          </span>
                          <span className="mt-1.5 block"><Barra valor={v.partes[k]! / v.bruto} altura={6} cor={k === 'gratificacoes' ? '#B45309' : '#0E3B57'} /></span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {v.fg.length > 0 && (
                  <div className="mt-4 rounded-2xl bg-atencao-fundo/60 p-4">
                    <p className="text-[15px] font-bold">Recebe FG ou gratificação</p>
                    <ul className="mt-1 text-[14px] leading-relaxed">{v.fg.map((f) => <li key={f}>{f}</li>)}</ul>
                    <p className="mt-2 text-[13px] leading-relaxed text-[#7A3E06]">Valor a mais pago por assumir uma função de chefia, direção, coordenação ou outra tarefa extra, além do próprio cargo. O nome é o da rubrica na folha.</p>
                  </div>
                )}
              </section>
            );
          })}
          {descontosDe(s) != null && (
            <section className="mt-5">
              <h3 className="text-[13px] font-semibold text-suave">Descontos legais no mês</h3>
              <dl className="mt-2 divide-y divide-linha rounded-2xl border border-linha text-[14px]">
                {([
                  ['Salário bruto', brl(s.total)],
                  ['Descontos legais', `−${brl(descontosDe(s)!)}`],
                  ['Depois dos descontos legais', brl(s.total - descontosDe(s)!)],
                ] as [string, string][]).map(([k, x], i) => (
                  <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-3">
                    <dt className={i === 2 ? 'font-semibold' : 'text-suave'}>{k}</dt>
                    <dd className={cx('num text-right', i === 2 ? 'font-extrabold' : 'font-semibold')}>{x}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 px-1 text-[13px] leading-relaxed text-suave">
                Descontos legais são a previdência e o imposto de renda, como {folha === p ? 'a prefeitura' : 'a Câmara'} publica. Descontos pessoais, como empréstimos, não são publicados, por isso o valor que a pessoa recebe na conta pode ser menor.
              </p>
            </section>
          )}
          <p className="mt-5 text-[13px] leading-relaxed text-suave">
            {descontosDe(s) != null
              ? 'Pode variar de um mês para outro por horas extras, férias e convocações.'
              : 'Valor bruto, antes de INSS, imposto de renda e outros descontos. O valor líquido não aparece aqui porque depende de descontos pessoais. Pode variar de um mês para outro por horas extras, férias e convocações.'}
          </p>
        </div>
      )}
    </Sheet>
  );
}

export function TelaSalarios({ params }: { params: Params }) {
  const { dados: p, erro, pronto } = useArquivo<Pessoal>('pessoal');
  const { mes } = useNav();
  const soCamara = !!p && !p.servidores?.length && !!p.camara?.servidores.length;
  const [orgao, setOrgao] = useState<Orgao>(params.servidor && params.servidor > 10000 ? 'camara' : 'prefeitura');
  useEffect(() => { if ((params.servidor && params.servidor > 10000) || soCamara) setOrgao('camara'); }, [params.servidor, soCamara]);
  if (erro) return <div className="px-4 pt-5"><Vazio titulo="Os salários não carregaram" texto="Confira sua conexão e abra a aba de novo." /></div>;
  if (!p && !pronto) return <Esqueleto dentro />;
  if (!p || (!p.servidores?.length && !p.camara?.servidores.length)) {
    return (
      <div className="px-4 pt-5">
        <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.02em]">Salários</h1>
        {mes
          ? <Vazio titulo={`Folha de ${nomeMes(mes)} ainda não está no site`} texto="A folha deste mês entra numa das próximas atualizações, se o portal já a publicou. Enquanto isso, escolha outro mês no alto da tela ou veja o ano todo." />
          : <Vazio titulo="Salários ainda não carregados" texto="A folha de pagamento entra na próxima atualização automática dos dados." />}
      </div>
    );
  }
  const folha = orgao === 'camara' && p.camara ? p.camara : p;
  return (
    <div className="px-4 pt-5">
      <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.02em]">Salários</h1>
      {p.camara && (
        <div className="mt-3 grid grid-cols-2 rounded-2xl bg-slate-100 p-1" role="group" aria-label="Escolher órgão">
          {(['prefeitura', 'camara'] as Orgao[]).map((o) => (
            <button key={o} type="button" aria-pressed={orgao === o} onClick={() => setOrgao(o)}
              className={cx('h-11 rounded-xl text-[15px] font-bold transition-colors', orgao === o ? 'bg-white text-marca shadow-sm' : 'text-slate-600')}>
              {o === 'prefeitura' ? 'Prefeitura' : 'Câmara de Vereadores'}
            </button>
          ))}
        </div>
      )}
      <Folha key={orgao} p={p} folha={folha} orgao={orgao} params={params} />
    </div>
  );
}

function Folha({ p, folha, orgao, params }: { p: Pessoal; folha: FolhaOrgao; orgao: Orgao; params: Params }) {
  const ds = useDados();
  const [q, setQ] = useState('');
  const qAdiado = useDeferredValue(q); // digitar continua fluido em celulares mais lentos
  const [limite, setLimite] = useState(PAGINA);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [setor, setSetor] = useState<string | null>(null);
  const [aberto, setAberto] = useState<number | null>(params.servidor ?? null);
  const ranking = useRef<HTMLDivElement>(null);
  useEffect(() => { if (params.servidor) setAberto(params.servidor); }, [params.servidor]);

  const lista = folha.servidores;
  const total = lista.reduce((t, s) => t + s.total, 0);
  const ativos = lista.filter(ATIVO);
  const inativos = lista.length - ativos.length;
  const totalAtivos = ativos.reduce((t, s) => t + s.total, 0);
  const comDescontos = lista.some((s) => descontosDe(s) != null);
  const totalDescontos = lista.reduce((t, s) => t + (descontosDe(s) ?? 0), 0);
  const porVinculo = useMemo(() => ORDEM.map((v) => {
    const vs = lista.filter((s) => s.vinculos[0].vinculo === v);
    return { v, n: vs.length, total: vs.reduce((t, s) => t + s.total, 0) };
  }).filter((x) => x.n > 0), [lista]);
  const fg = lista.filter(temFg);
  const totalFg = fg.reduce((t, s) => t + somaFg(s), 0);
  const porSetor = useMemo(() => {
    const m = new Map<string, { n: number; total: number }>();
    for (const s of lista) {
      const k = s.vinculos[0].setor;
      const x = m.get(k) ?? { n: 0, total: 0 };
      m.set(k, { n: x.n + 1, total: x.total + s.total });
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [lista]);

  const filtrada = useMemo(() => {
    const t = normalizar(qAdiado.trim());
    return lista.filter((s) =>
      (filtro === 'todos' || (filtro === 'fg' ? temFg(s) : s.vinculos[0].vinculo === filtro)) &&
      (!setor || s.vinculos.some((v) => v.setor === setor)) &&
      (!t || normalizar(`${s.nome} ${s.vinculos.map((v) => `${v.funcao} ${v.setor} ${v.cc ?? ''} ${v.fg.join(' ')}`).join(' ')}`).includes(t)));
  }, [lista, qAdiado, filtro, setor]);
  useEffect(() => setLimite(PAGINA), [qAdiado, filtro, setor]);

  if (!lista.length) return <Vazio titulo="Folha não publicada" texto="O portal ainda não tem a folha deste órgão." />;

  const max = lista[0].total;
  const irPara = (f: Filtro, s: string | null = null) => {
    setFiltro(f); setSetor(s); setQ('');
    ranking.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const servidor = aberto ? lista.find((s) => s.id === aberto) ?? null : null;
  const { aposentadosPensionistas: ap, estagiariosAprendizes: ea } = folha.fora;
  const chips: [Filtro, string][] = [
    ['todos', 'Todos'],
    ...porVinculo.map(({ v }) => [v, v === 'politico' ? (orgao === 'camara' ? 'Vereadores' : 'Prefeito e secretários') : v === 'cc' ? 'CC' : v === 'concursado' ? 'Concursados' : v === 'contratado' ? 'Contratados' : v === 'aposentado' ? 'Aposentados' : 'Outros'] as [Filtro, string]),
    ...(fg.length ? [['fg', 'FG'] as [Filtro, string]] : []),
  ];

  return (
    <div className="space-y-6 pt-4">
      <p className="text-[15px] leading-relaxed text-suave">
        {orgao === 'camara' ? 'Na Câmara de Vereadores, na' : 'Na'} folha de {mesRef(folha.referencia)},{' '}
        {inativos > 0
          ? <><b className="text-tinta">{int(ativos.length)} {ativos.length === 1 ? 'servidor ativo recebeu' : 'servidores ativos receberam'}</b> <b className="num text-tinta">{porExtenso(totalAtivos)}</b> e <b className="text-tinta">{int(inativos)} {inativos === 1 ? 'aposentado ou pensionista' : 'aposentados e pensionistas'}</b>, <b className="num text-tinta">{porExtenso(total - totalAtivos)}</b>, brutos.</>
          : <><b className="text-tinta">{int(lista.length)} {lista.length === 1 ? 'pessoa recebeu' : 'pessoas receberam'}</b> <b className="num text-tinta">{porExtenso(total)}</b> brutos, antes dos descontos.</>}
        {comDescontos && <> Os descontos legais (previdência e imposto de renda) somaram <b className="num text-tinta">{porExtenso(totalDescontos)}</b>.</>}
      </p>

      <section aria-labelledby="vinculos">
        <Titulo id="vinculos">Por tipo de vínculo</Titulo>
        <Cartao as="div">
          <ul className="divide-y divide-linha">
            {porVinculo.map(({ v, n, total: t }) => (
              <li key={v}>
                <button type="button" onClick={() => irPara(v)} className="w-full px-4 py-3.5 text-left active:bg-slate-50">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[15px] font-semibold">{NOME_VINCULO(v, orgao)}</span>
                    <span className="num shrink-0 text-[15px] font-bold">{brlCurto(t)}</span>
                  </span>
                  <span className="num mt-0.5 flex justify-between gap-3 text-[13px] text-suave">
                    <span>{n} {n === 1 ? 'pessoa' : 'pessoas'}{n > 1 ? `, média de ${brl(t / n).replace(/,\d\d$/, '')}` : ''}</span>
                    <span>{pct((100 * t) / total)}</span>
                  </span>
                  <span className="mt-2 block"><Barra valor={t / total} altura={6} /></span>
                </button>
              </li>
            ))}
            {fg.length > 0 && (
              <li>
                <button type="button" onClick={() => irPara('fg')} className="w-full px-4 py-3.5 text-left active:bg-slate-50">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[15px] font-semibold">Com FG ou gratificação</span>
                    <span className="num shrink-0 text-[15px] font-bold">{brlCurto(totalFg)}</span>
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-suave">
                    {fg.length} servidores recebem função gratificada (FG) ou gratificação por chefia, direção ou coordenação. O valor ao lado é só a parte paga por isso.
                  </span>
                </button>
              </li>
            )}
          </ul>
        </Cartao>
      </section>

      {porSetor.length > 1 && (
        <section aria-labelledby="setores">
          <Titulo id="setores">Por setor</Titulo>
          <Cartao as="div">
            <ul className="divide-y divide-linha">
              {porSetor.map(([nome, x]) => (
                <li key={nome}>
                  <button type="button" onClick={() => irPara('todos', nome)} className="w-full px-4 py-3 text-left active:bg-slate-50">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-[15px] font-semibold">{nome}</span>
                      <span className="num shrink-0 text-[15px] font-bold">{brlCurto(x.total)}</span>
                    </span>
                    <span className="num mt-0.5 block text-[13px] text-suave">{x.n} {x.n === 1 ? 'pessoa' : 'pessoas'}</span>
                    <span className="mt-2 block"><Barra valor={x.total / porSetor[0][1].total} altura={5} cor="#64748B" /></span>
                  </button>
                </li>
              ))}
            </ul>
          </Cartao>
        </section>
      )}

      <section aria-labelledby="ranking" ref={ranking} className="scroll-mt-20">
        <Titulo id="ranking">Quem recebe quanto</Titulo>
        {lista.length > 15 && (
          <label className="relative block">
            <span className="sr-only">Buscar por nome, função ou setor</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-suave" aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, função ou setor" enterKeyHint="search" autoComplete="off"
              className="h-12 w-full rounded-2xl border border-linha bg-white pl-11 pr-4 text-[16px] placeholder:text-slate-400 focus:border-marca focus:outline-none focus:ring-2 focus:ring-marca/20" />
          </label>
        )}
        {chips.length > 2 && (
          <div className="sem-barra -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filtrar por vínculo">
            {chips.map(([f, nome]) => <Chip key={f} ativo={filtro === f} onClick={() => setFiltro(f)}>{nome}</Chip>)}
          </div>
        )}
        {setor && (
          <button type="button" onClick={() => setSetor(null)} className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-full bg-marca-claro px-3.5 text-[14px] font-semibold text-marca">
            Setor: {setorCurto(setor)} <X size={16} aria-label="Tirar filtro de setor" />
          </button>
        )}
        <p className="num mt-3 px-1 text-[13px] text-suave">
          {filtrada.length === lista.length ? `${int(lista.length)} ${lista.length === 1 ? 'pessoa' : 'pessoas'}, do maior para o menor salário bruto` : `${int(filtrada.length)} de ${int(lista.length)} pessoas, somando ${brl(filtrada.reduce((t, s) => t + s.total, 0))}`}
        </p>
        <Cartao as="div" className="mt-2">
          {filtrada.length === 0 ? (
            <Vazio titulo="Ninguém encontrado" texto="Confira a grafia ou tire algum filtro." />
          ) : (
            <ol className="divide-y divide-linha">
              {filtrada.slice(0, limite).map((s) => (
                <li key={s.id} className="linha-lista">
                  <button type="button" onClick={() => setAberto(s.id)} className="w-full px-4 py-3.5 text-left active:bg-slate-50">
                    <span className="flex items-start gap-3">
                      <span className="num mt-0.5 w-8 shrink-0 text-[14px] font-bold text-suave">{s.posicao}º</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="truncate text-[15px] font-semibold">{s.nome}</span>
                          <span className="num shrink-0 text-[15px] font-bold">{brl(s.total)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-suave">{ATIVO(s) ? `${s.vinculos[0].funcao}, ${setorCurto(s.vinculos[0].setor)}` : s.vinculos[0].regime}</span>
                        <span className="mt-2 block"><Barra valor={s.total / max} altura={5} /></span>
                        <span className="flex items-end justify-between gap-3">
                          <Selos s={s} />
                          {descontosDe(s) != null && <span className="num mt-2 shrink-0 text-[12.5px] text-suave">descontos legais {brl(descontosDe(s)!)}</span>}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {filtrada.length > limite && (
            <div className="border-t border-linha p-3">
              <button type="button" onClick={() => setLimite((l) => l + PAGINA)} className="h-12 w-full rounded-2xl border border-linha bg-white text-[15px] font-bold text-marca active:bg-slate-50">
                Mostrar mais {Math.min(PAGINA, filtrada.length - limite)} de {int(filtrada.length - limite)}
              </button>
            </div>
          )}
        </Cartao>
      </section>

      <footer className="space-y-2 px-1 pb-4 text-[13px] leading-relaxed text-suave">
        <p>
          Salário bruto do mês, como publicado no Portal da Transparência (Relação de Servidores/Remunerações{orgao === 'camara' ? ', no portal da própria Câmara' : ''}), sem os descontos.
          Pode variar de um mês para outro por horas extras, férias e convocações.{comDescontos ? ' Os descontos legais (previdência e imposto de renda) aparecem em cada pessoa; descontos pessoais, como empréstimos, não são publicados.' : ''}
        </p>
        {p.nota && orgao !== 'camara' && <p>{p.nota}</p>}
        {(ap.n > 0 || ea.n > 0) && (
          <p>
            Não aparecem por nome:{ap.n > 0 ? ` ${ap.n} ${ap.n === 1 ? 'aposentado ou pensionista' : 'aposentados e pensionistas'} (${porExtenso(ap.total)} no mês)` : ''}{ap.n > 0 && ea.n > 0 ? ' e' : ''}
            {ea.n > 0 ? ` ${ea.n} ${ea.n === 1 ? 'estagiário ou aprendiz' : 'estagiários e aprendizes'} (${porExtenso(ea.total)})` : ''}.
          </p>
        )}
        <p>
          <a className="font-semibold text-marca underline underline-offset-2" href={(orgao === 'camara' ? ds.links.servidoresCamara : undefined) ?? ds.links.servidores ?? p.fonte} target="_blank" rel="noopener noreferrer">{orgao === 'camara' ? 'Servidores da Câmara no portal oficial' : 'Relação de servidores no portal oficial'}</a>.
        </p>
      </footer>

      <DetalheServidor s={servidor} p={p} folha={folha} camara={orgao === 'camara'} aoFechar={() => setAberto(null)} />
    </div>
  );
}
