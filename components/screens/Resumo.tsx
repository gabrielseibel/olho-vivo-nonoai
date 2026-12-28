'use client';
import { ChevronRight, IdCard, TrendingDown, TrendingUp } from 'lucide-react';
import { useDados } from '../Dados';
import { Detalhes, usePilha } from '../Detalhes';
import { LinhaGasto } from '../Gasto';
import { brl, brlCurto, dataLonga, diaMes, int, maiuscula, MESES_CURTOS, nomeMes, pct, periodo, porExtenso } from '../format';
import { CATEGORIAS } from '../labels';
import { useNav } from '../nav';
import { Barra, Cartao, cx, IconeCategoria, Titulo } from '../ui';
import { SecaoContas } from './Contas';
import { SecaoEmendas } from './Emendas';
import { SecaoEleitos } from './Eleitos';
import { SecaoReceitas } from './Receitas';

function Destaque() {
  const { resumo: r, qualidade: q, fornecedores, totalFornecedores } = useDados();
  const aprox = q.datas === 'aproximadas';
  const sobe = r.anterior.variacaoPct >= 0;
  const mes = r.periodo?.mes ?? null;
  const completo = mes ? !!r.periodo?.fechado : r.ano < Number(r.atualizadoEm.slice(0, 4));
  const entregue = r.anterior.base === 'entregue';
  const comparado = mes ? `${nomeMes(mes)} de ${r.anterior.ano}` : String(r.anterior.ano);
  const [inteiro, resto] = (r.total >= 1e6 ? (r.total / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : int(r.total)).split(',');
  return (
    <section aria-labelledby="destaque" className="relative overflow-hidden rounded-[24px] bg-marca p-5 text-white">
      <svg className="pointer-events-none absolute -right-10 -top-12 h-48 w-48 opacity-[0.08]" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="46" fill="none" stroke="#fff" strokeWidth="8" />
        <circle cx="50" cy="50" r="22" fill="#fff" />
      </svg>
      <p id="destaque" className="text-[15px] font-medium text-white/80">A prefeitura reservou em {periodo(r)}</p>
      <p className="num mt-2 flex items-baseline gap-1.5 leading-none">
        <span className="text-[22px] font-bold text-white/85">R$</span>
        <span className="text-[56px] font-extrabold tracking-[-0.045em]">{inteiro}{resto ? <span className="text-[40px]">,{resto}</span> : null}</span>
        {r.total >= 1e6 && <span className="text-[22px] font-bold text-white/85">{r.total >= 2e6 ? 'milhões' : 'milhão'}</span>}
      </p>
      <p className="num mt-1.5 text-[14px] text-white/70">{brl(r.total)} em {int(r.qtd)} gastos</p>
      {!aprox && r.anterior.mesmoPeriodo > 0 && (
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13.5px] font-semibold" style={{ background: 'rgba(255,255,255,.13)' }}>
          {sobe ? <TrendingUp size={16} className="shrink-0" aria-hidden /> : <TrendingDown size={16} className="shrink-0" aria-hidden />}
          {entregue ? <span>Gasto entregue: {sobe ? '+' : ''}{pct(r.anterior.variacaoPct)} {completo ? 'sobre' : 'sobre o mesmo período de'} {comparado}</span>
            : <>{sobe ? '+' : ''}{pct(r.anterior.variacaoPct)} {completo ? 'que em' : 'que no mesmo período de'} {comparado}</>}
        </p>
      )}
      {!aprox && entregue && r.anterior.mesmoPeriodo > 0 && (
        <p className="num mt-2 text-[12.5px] leading-snug text-white/70">
          Entregue{completo ? '' : ` até ${diaMes(r.anterior.ate!)}`}: {brlCurto(r.anterior.atual!)} em {r.ano} e {brlCurto(r.anterior.mesmoPeriodo)} em {r.anterior.ano}. O valor reservado não é comparado porque os dados de {r.anterior.ano} seguem outro critério.
        </p>
      )}
      {aprox && r.anterior.total > 0 && (
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13.5px] font-semibold" style={{ background: 'rgba(255,255,255,.13)' }}>
          Em {comparado} inteiro: {porExtenso(r.anterior.total)}
        </p>
      )}
      <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/15 pt-4">
        {q.pagamentos ? (
          <div>
            <p className="text-[13px] text-white/70">Já transferido</p>
            <p className="num text-[19px] font-bold">{brlCurto(r.transferido)}</p>
          </div>
        ) : (
          <div>
            <p className="text-[13px] text-white/70">Quem recebeu</p>
            <p className="num text-[19px] font-bold">{int(totalFornecedores ?? fornecedores.length)} credores</p>
          </div>
        )}
        <div>
          <p className="text-[13px] text-white/70">Por habitante</p>
          <p className="num text-[19px] font-bold">{brl(r.porHabitante).replace(/,\d\d$/, '')}</p>
        </div>
      </div>
      <p className="mt-3 text-[12.5px] text-white/60">
        {mes
          ? `${completo ? `${maiuscula(nomeMes(mes))} de ${r.ano} completo.` : `Até ${diaMes(r.ultimoGasto)}.`}${aprox ? ' Mês estimado pela numeração dos empenhos.' : ''}`
          : completo ? `Ano de ${r.ano} completo.` : aprox ? `Dados de ${dataLonga(r.atualizadoEm)}.` : `Até ${diaMes(r.ultimoGasto)}.`} {int(r.populacao)} habitantes (IBGE, Censo 2022).
      </p>
    </section>
  );
}

function MesAMes() {
  const { resumo: r, qualidade: q } = useDados();
  const entregue = r.anterior.base === 'entregue';
  const aprox = q.datas === 'aproximadas';
  const max = Math.max(...r.porMes.flatMap((m) => [m.atual, m.anterior]));
  const parcial = r.mes.total;
  const dif = r.mes.anteriorMesmoMes ? (100 * (parcial - r.mes.anteriorMesmoMes)) / r.mes.anteriorMesmoMes : 0;
  return (
    <Cartao className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-suave">{aprox ? `Em ${nomeMes(r.mes.mes)}, estimado` : r.ano < Number(r.atualizadoEm.slice(0, 4)) ? `Em ${nomeMes(r.mes.mes)} de ${r.ano}` : `Em ${nomeMes(r.mes.mes)}, até o dia ${Number((r.anterior.ate ?? r.ultimoGasto).slice(8, 10))}`}{entregue ? ' (já entregue)' : ''}</p>
          <p className="num mt-0.5 text-[26px] font-extrabold tracking-[-0.02em]">{brl(r.mes.total)}</p>
        </div>
        {!aprox && r.mes.anteriorMesmoMes > 0 && (
          <span className="num mt-1 shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[13px] font-semibold text-slate-700">
            {dif >= 0 ? '+' : ''}{pct(dif)} vs {r.anterior.ano}
          </span>
        )}
      </div>
      <div className="mt-5 flex h-32 items-end gap-[5px]" role="img" aria-label={`Gasto por mês em ${r.ano} comparado com ${r.anterior.ano}`}>
        {r.porMes.map((m) => (
          <div key={m.mes} className="relative flex h-full flex-1 flex-col justify-end">
            <div className="absolute inset-x-0 bottom-0 rounded-t-[5px] bg-slate-200" style={{ height: `${(100 * m.anterior) / max}%` }} />
            <div className={cx('relative mx-[18%] rounded-t-[5px]', m.mes === r.mes.mes ? 'bg-[#2F7FB0]' : 'bg-marca')} style={{ height: `${(100 * m.atual) / max}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-[5px]">
        {r.porMes.map((m) => <span key={m.mes} className="flex-1 text-center text-[11px] text-suave">{MESES_CURTOS[m.mes - 1].slice(0, 1).toUpperCase()}</span>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-suave">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-marca" />{r.ano}</span>
        {r.anterior.mensal && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />{r.anterior.ano}</span>}
        <span>{aprox && q.notaDatas ? q.notaDatas : aprox
          ? `Meses estimados pela numeração dos empenhos e pelas datas das licitações${q.erroP90Dias != null ? ` (em teste, 9 de cada 10 datas ficaram a até ${q.erroP90Dias} ${q.erroP90Dias === 1 ? 'dia' : 'dias'} da real)` : ''}. Janeiro concentra reservas feitas para o ano inteiro, como energia e contratos.`
          : entregue ? `Valores já entregues (liquidados) nos dois anos, com ${r.anterior.ano} inteiro em cinza. Dezembro costuma subir por causa do 13º salário.`
          : 'Dezembro costuma subir por causa do 13º salário.'}</span>
      </div>
    </Cartao>
  );
}

export function TelaResumo() {
  const ds = useDados();
  const { Link } = useNav();
  const pilha = usePilha();
  const r = ds.resumo;
  const maxCat = r.porCategoria[0]?.valor ?? 1;
  const top = ds.fornecedores.slice(0, 5);
  const atencao = ds.alertas.filter((a) => a.severidade === 'atencao').length;

  return (
    <div className="space-y-6 px-4 pt-5">
      <Destaque />
      {!r.periodo && <MesAMes />}

      <SecaoReceitas />

      <SecaoEmendas />

      <section aria-labelledby="categorias">
        <Titulo id="categorias">Para onde vai o dinheiro</Titulo>
        <Cartao as="div">
          <ul className="divide-y divide-linha">
            {r.porCategoria.map((c) => {
              const cat = CATEGORIAS[c.categoria];
              return (
                <li key={c.categoria}>
                  <Link aba="gastos" params={{ categoria: c.categoria }} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
                    <IconeCategoria categoria={c.categoria} tamanho={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[15px] font-semibold">{cat.nome}</span>
                        <span className="num shrink-0 text-[15px] font-bold">{brlCurto(c.valor)}</span>
                      </span>
                      <span className="mt-1.5 flex items-center gap-2">
                        <Barra valor={c.valor / maxCat} cor={cat.cor} fundo="#F1F5F9" altura={6} />
                        <span className="num w-11 shrink-0 text-right text-[12.5px] text-suave">{pct(c.pct)}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Cartao>
      </section>

      <SecaoContas />

      <Link aba="gastos" params={{ filtro: 'sem-licitacao' }} className="block rounded-2xl border border-[#F5D58A] bg-atencao-fundo p-4 active:brightness-95">
        <p className="text-[14px] font-semibold text-[#7A3E06]">Compras sem licitação</p>
        <p className="num mt-0.5 text-[26px] font-extrabold tracking-[-0.02em] text-[#5C2E04]">{brl(r.semLicitacao.valor)}</p>
        <p className="mt-1 text-[14px] leading-snug text-[#7A3E06]">
          {int(r.semLicitacao.qtd)} compras feitas sem disputa entre empresas{ds.qualidade.modalidades === 'parciais' ? ' identificadas nos dados abertos' : ''}, {pct(r.semLicitacao.pct)} de tudo o que foi comprado de empresas.
        </p>
        <span className="mt-3 inline-flex items-center gap-1 text-[14px] font-bold text-[#5C2E04]">Ver essas compras <ChevronRight size={16} aria-hidden /></span>
      </Link>

      <section aria-labelledby="top">
        <Titulo id="top" acao={<Link aba="empresas" className="text-[14px] font-semibold text-marca">Ver ranking</Link>}>Quem mais recebeu</Titulo>
        <Cartao as="div">
          <ol className="divide-y divide-linha">
            {top.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => pilha.abrir({ tipo: 'empresa', id: f.id })} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50">
                  <span className="num w-6 shrink-0 text-[15px] font-bold text-suave">{f.posicao}º</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{f.nome}</span>
                    <span className="block truncate text-[13px] text-suave">{f.categorias.map((c) => CATEGORIAS[c].curto).join(', ')}</span>
                  </span>
                  <span className="num shrink-0 text-[15px] font-bold">{brlCurto(f.total)}</span>
                </button>
              </li>
            ))}
          </ol>
        </Cartao>
      </section>

      {ds.pessoalResumo && (
        <Link aba="salarios" className="flex items-center gap-4 rounded-2xl border border-linha bg-white p-4 active:bg-slate-50">
          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-marca-claro text-marca"><IdCard size={24} aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-bold">Salários dos servidores</span>
            <span className="block text-[14px] leading-snug text-suave">
              Folha de {nomeMes(Number(ds.pessoalResumo.referencia.slice(5, 7)))}: {porExtenso(ds.pessoalResumo.total)} para {int(ds.pessoalResumo.n)} pessoas na prefeitura{ds.pessoalResumo.camara ? ', mais a Câmara de Vereadores' : ''}. Veja quem recebe quanto.
            </span>
          </span>
          <ChevronRight size={20} className="shrink-0 text-suave" aria-hidden />
        </Link>
      )}

      <Link aba="radar" className="flex items-center gap-4 rounded-2xl border border-linha bg-white p-4 active:bg-slate-50">
        <span className="num inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-alerta-fundo text-[20px] font-extrabold text-alerta">{ds.alertas.length}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-bold">Avisos automáticos no Radar</span>
          <span className="block text-[14px] leading-snug text-suave">
            {atencao ? `${atencao} ${atencao === 1 ? 'vale conferir' : 'valem conferir'}. ` : ''}Fatos com números oficiais, sem acusações.
          </span>
        </span>
        <ChevronRight size={20} className="shrink-0 text-suave" aria-hidden />
      </Link>

      <SecaoEleitos />

      <section aria-labelledby="ultimos">
        <Titulo id="ultimos" acao={<Link aba="gastos" className="text-[14px] font-semibold text-marca">Ver extrato</Link>}>Últimos gastos</Titulo>
        <Cartao as="div">
          <ul className="divide-y divide-linha">
            {ds.gastos.slice(0, 5).map((g) => <LinhaGasto key={g.id} g={g} aoAbrir={(x) => pilha.abrir({ tipo: 'gasto', id: x.id })} mostrarData />)}
          </ul>
        </Cartao>
      </section>

      <footer className="space-y-2 px-1 pb-4 text-[13px] leading-relaxed text-suave">
        <p>Fontes: {ds.qualidade.fontes.length ? ds.qualidade.fontes.join('; ') : 'dados de exemplo'}. Atualizado em {dataLonga(r.atualizadoEm)}.</p>
        {!ds.qualidade.pagamentos && (
          <p>
            A API da prefeitura não informa a data exata de cada gasto nem se ele já foi pago. Por isso os meses são estimados
            e o andamento do pagamento não aparece. Isso muda quando os dados do Tribunal de Contas (TCE-RS) forem ligados.
          </p>
        )}
        <p>
          <a className="font-semibold text-marca underline underline-offset-2" href={ds.links.portal} target="_blank" rel="noopener noreferrer">Portal da Transparência oficial</a>
          {' e '}
          <a className="font-semibold text-marca underline underline-offset-2" href={ds.links.dadosAbertos} target="_blank" rel="noopener noreferrer">dados abertos</a>.
        </p>
        <p>O total de {porExtenso(r.total)} é o valor empenhado, ou seja, reservado para pagar. Cada gasto mostra quanto já foi entregue e transferido.</p>
        <p className="pt-1">
          <a className="inline-flex h-11 items-center rounded-xl border border-linha bg-white px-4 text-[15px] font-semibold text-marca" href="https://gabrielseibel.github.io/olho-vivo/">Ver outras cidades</a>
        </p>
      </footer>

      <Detalhes p={pilha} />
    </div>
  );
}
