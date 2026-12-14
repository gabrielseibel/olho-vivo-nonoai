'use client';
import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Alerta } from '@/lib/types';
import { useDados } from '../Dados';
import { Detalhes, usePilha } from '../Detalhes';
import { brl, brlCurto, dataCurta, int, mesCurto, MESES_CURTOS, pct } from '../format';
import { CATEGORIAS } from '../labels';
import { normalizar } from '../search';
import { Barra, Cartao, Chip, cx, IconeCategoria, SeloSeveridade, Titulo } from '../ui';

function CartaoAlerta({ a, aoVerGastos, aoVerEmpresa }: { a: Alerta; aoVerGastos: () => void; aoVerEmpresa: () => void }) {
  return (
    <Cartao as="article" className={cx('p-4', a.severidade === 'atencao' && 'border-[#F9C2CD]')}>
      <div className="flex items-center justify-between gap-2">
        <SeloSeveridade s={a.severidade} />
        <span className="num text-[13px] text-suave">{dataCurta(a.data)}</span>
      </div>
      <h3 className="mt-2.5 text-[17px] font-bold leading-snug">{a.titulo}</h3>
      <p className="mt-1 text-[15px] leading-relaxed">{a.resumo}</p>
      <details className="group mt-2">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[14px] font-semibold text-suave [&::-webkit-details-marker]:hidden">
          Por que isso aparece <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{a.explicacao}</p>
      </details>
      <div className="mt-3 flex flex-wrap gap-2">
        {a.gastoIds.length > 0 && (
          <button type="button" onClick={aoVerGastos} className="h-10 rounded-xl bg-marca px-4 text-[14px] font-bold text-white active:bg-marca-escuro">
            {a.gastoIds.length === 1 ? 'Ver o gasto' : `Ver os ${a.gastoIds.length} gastos`}
          </button>
        )}
        {a.fornecedorId && (
          <button type="button" onClick={aoVerEmpresa} className="h-10 rounded-xl border border-linha bg-white px-4 text-[14px] font-bold text-marca active:bg-slate-50">
            Ver a empresa
          </button>
        )}
      </div>
    </Cartao>
  );
}

function Comparador() {
  const { radar } = useDados();
  const [i, setI] = useState(0);
  const [local, setLocal] = useState('');
  const item = radar.precos[i];
  if (!item) return null;
  const max = Math.max(...item.compras.map((c) => c.valor));
  const ultimo = item.compras[item.compras.length - 1];
  const ref = Number(local.replace(/\./g, '').replace(',', '.'));
  const dif = ref > 0 ? (100 * (ultimo.valor - ref)) / ref : null;
  return (
    <section aria-labelledby="precos">
      <Titulo id="precos">Preço pago por unidade</Titulo>
      <Cartao className="p-4">
        <div className="sem-barra -mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Item">
          {radar.precos.map((p, k) => <Chip key={p.item} ativo={k === i} onClick={() => { setI(k); setLocal(''); }}>{p.item}</Chip>)}
        </div>
        <p className="mt-4 text-[14px] text-suave">Mediana das compras da prefeitura</p>
        <p className="num text-[28px] font-extrabold tracking-[-0.02em]">{brl(item.mediana)}<span className="text-[16px] font-semibold text-suave"> por {item.unidade}</span></p>
        <ul className="mt-3 space-y-3">
          {item.compras.map((c) => (
            <li key={`${c.licitacao}-${c.data}`}>
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="min-w-0 font-medium leading-snug">{c.licitacao}</span>
                <span className={cx('num shrink-0 font-bold', c.acimaDaMediana >= 20 && 'text-alerta')}>{brl(c.valor)}</span>
              </div>
              <div className="mt-1"><Barra valor={c.valor / max} cor={c.acimaDaMediana >= 20 ? '#BE123C' : '#0E3B57'} altura={7} marca={item.mediana / max} /></div>
              <p className="mt-0.5 truncate text-[12.5px] text-suave"><span className="num">{dataCurta(c.data)}</span>{c.fornecedor ? `, ${c.fornecedor}` : ''}</p>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12.5px] text-suave">A linha escura marca a mediana. Preços de referência de cada licitação.</p>
        <label className="mt-4 block rounded-2xl bg-fundo p-3.5">
          <span className="text-[14px] font-semibold">Quanto custa na cidade hoje? (R$ por {item.unidade})</span>
          <input inputMode="decimal" value={local} onChange={(e) => setLocal(e.target.value.replace(/[^\d,.]/g, ''))} placeholder="Ex.: 6,29"
            className="mt-2 h-12 w-full rounded-xl border border-linha bg-white px-3.5 text-[16px] focus:border-marca focus:outline-none focus:ring-2 focus:ring-marca/20" />
          {dif !== null && (
            <span className={cx('mt-2 block text-[14px] font-semibold', dif > 10 ? 'text-alerta' : dif < -5 ? 'text-ok' : 'text-tinta')}>
              A compra mais recente ({brl(ultimo.valor)}) ficou {pct(Math.abs(dif))} {dif >= 0 ? 'acima' : 'abaixo'} do preço que você informou.
            </span>
          )}
        </label>
      </Cartao>
    </section>
  );
}

export function TelaRadar() {
  const ds = useDados();
  const pilha = usePilha();
  const [todasDiarias, setTodasDiarias] = useState(false);
  const { diarias, combustivel, aditivos, concentracao } = ds.radar;
  const maxSec = diarias.porSecretaria[0]?.valor ?? 1;
  const maxComb = Math.max(1, ...combustivel.porMes.map((m) => m.valor));
  const frotaTotal = useMemo(() => ds.radar.frotaTotal ?? ds.gastos.filter((g) =>
    /pecas|pneus|manutencao (corretiva )?d[aeo]s? (frota|ambulancia|motoniveladora|retroescavadeira|veiculos)|manutencao da frota/.test(normalizar(g.descricao)))
    .reduce((s, g) => s + g.reservado, 0), [ds.radar.frotaTotal, ds.gastos]);

  return (
    <div className="space-y-7 px-4 pt-5">
      <div>
        <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.02em]">Radar dos gastos</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-suave">
          Avisos gerados automaticamente a partir dos dados oficiais. Cada um descreve um fato, com os números e o empenho para conferir.
          Nenhum aviso é acusação: muitas situações têm justificativa na lei. Use para saber o que perguntar.
        </p>
      </div>

      <section aria-labelledby="avisos" className="space-y-3">
        <Titulo id="avisos">Avisos ({ds.alertas.length})</Titulo>
        {ds.alertas.map((a) => (
          <CartaoAlerta key={a.id} a={a}
            aoVerGastos={() => pilha.abrir(a.gastoIds.length === 1 ? { tipo: 'gasto', id: a.gastoIds[0] } : { tipo: 'lista', titulo: a.titulo, ids: a.gastoIds })}
            aoVerEmpresa={() => a.fornecedorId && pilha.abrir({ tipo: 'empresa', id: a.fornecedorId })} />
        ))}
      </section>

      <Comparador />

      <section aria-labelledby="diarias">
        <Titulo id="diarias">Diárias de viagem</Titulo>
        <Cartao className="p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="num text-[28px] font-extrabold tracking-[-0.02em]">{brl(diarias.total)}</p>
            <p className="text-[14px] text-suave">{int(diarias.qtd)} viagens</p>
          </div>
          {diarias.porSecretaria.length > 0 && <>
          <h3 className="mt-4 text-[14px] font-semibold text-suave">Por secretaria</h3>
          <ul className="mt-2 space-y-2.5">
            {diarias.porSecretaria.map((s) => (
              <li key={s.secretaria}>
                <div className="flex items-baseline justify-between gap-3 text-[14px]">
                  <span className="truncate">{s.secretaria.replace(/^Secretaria (de |da |do )?/i, '')}</span>
                  <span className="num shrink-0 font-semibold">{brl(s.valor)}</span>
                </div>
                <div className="mt-1"><Barra valor={s.valor / maxSec} cor="#0369A1" altura={6} /></div>
              </li>
            ))}
          </ul>
          </>}
          {diarias.porDestino.length > 0 && <h3 className="mt-5 text-[14px] font-semibold text-suave">Destinos mais frequentes</h3>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {diarias.porDestino.map((d) => (
              <span key={d.destino} className="rounded-full border border-linha px-3 py-1 text-[13.5px]">
                {d.destino} <b className="num">{d.qtd}</b>
              </span>
            ))}
          </div>
          <h3 className="mt-5 text-[14px] font-semibold text-suave">Viagens mais recentes</h3>
          <ul className="mt-1 divide-y divide-linha">
            {diarias.lista.slice(0, todasDiarias ? 60 : 6).map((d) => (
              <li key={d.id} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14.5px] font-semibold">{d.destino}</span>
                  <span className="num text-[14.5px] font-bold">{brl(d.valor)}</span>
                </div>
                <p className="text-[13.5px] leading-snug text-suave">
                  {d.cargo ? `${d.cargo.toLowerCase().replace(/^./, (c) => c.toUpperCase())}, ${dataCurta(d.data)}. ` : ds.qualidade.datas === 'aproximadas' ? `${mesCurto(d.data)}, aprox. ` : `${dataCurta(d.data)}. `}{d.motivo}.
                </p>
              </li>
            ))}
          </ul>
          {!todasDiarias && diarias.lista.length > 6 && (
            <button type="button" onClick={() => setTodasDiarias(true)} className="mt-2 h-11 w-full rounded-xl border border-linha text-[14px] font-bold text-marca">
              Mostrar as últimas {diarias.lista.length}
            </button>
          )}
        </Cartao>
      </section>

      <section aria-labelledby="combustivel">
        <Titulo id="combustivel">Combustível e frota</Titulo>
        <Cartao className="p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[14px] text-suave">Combustível</p>
              <p className="num text-[22px] font-extrabold">{brlCurto(combustivel.total)}</p>
            </div>
            <div>
              <p className="text-[14px] text-suave">Peças e manutenção</p>
              <p className="num text-[22px] font-extrabold">{brlCurto(frotaTotal)}</p>
            </div>
          </div>
          {combustivel.porMes.length > 1 && (<>
          <div className="mt-4 flex h-20 items-end gap-1" role="img" aria-label="Combustível por mês">
            {combustivel.porMes.map((m) => (
              <div key={m.mes} className="flex-1 rounded-t-[4px] bg-[#334155]" style={{ height: `${Math.max(3, (100 * m.valor) / maxComb)}%` }} title={`${MESES_CURTOS[m.mes - 1]}: ${brl(m.valor)}`} />
            ))}
          </div>
          <div className="mt-1 flex gap-1">{combustivel.porMes.map((m) => <span key={m.mes} className="flex-1 text-center text-[11px] text-suave">{MESES_CURTOS[m.mes - 1].slice(0, 1).toUpperCase()}</span>)}</div>
          </>)}
          <h3 className="mt-4 text-[14px] font-semibold text-suave">Quem vendeu combustível</h3>
          <ul className="mt-2 space-y-2.5">
            {combustivel.fornecedores.map((f) => (
              <li key={f.nome}>
                <button type="button" disabled={!f.fornecedorId} onClick={() => f.fornecedorId && pilha.abrir({ tipo: 'empresa', id: f.fornecedorId })} className="w-full text-left">
                  <span className="flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="truncate font-medium">{f.nome}</span>
                    <span className="num shrink-0 font-semibold">{pct(f.pct)}</span>
                  </span>
                  <span className="mt-1 block"><Barra valor={f.pct / 100} cor="#334155" altura={6} /></span>
                </button>
              </li>
            ))}
          </ul>
        </Cartao>
      </section>

      {aditivos.length > 0 && <section aria-labelledby="aditivos">
        <Titulo id="aditivos">Aditivos de contrato</Titulo>
        <Cartao as="div">
          <ul className="divide-y divide-linha">
            {aditivos.map((a) => (
              <li key={a.contrato} className="p-4">
                <p className="text-[15px] font-semibold leading-snug">{a.objeto}</p>
                <p className="mt-0.5 text-[13.5px] text-suave">{a.contrato}, {a.fornecedor}</p>
                <div className="mt-3 flex items-baseline justify-between text-[14px]">
                  <span className="text-suave">Inicial <b className="num text-tinta">{brlCurto(a.valorInicial)}</b></span>
                  <span className={cx('num font-bold', a.pct > 25 ? 'text-alerta' : 'text-tinta')}>{a.acrescimos ? `+${brlCurto(a.acrescimos)} (${pct(a.pct)})` : 'Só prazo'}</span>
                </div>
                <div className="mt-1.5"><Barra valor={Math.min(1, a.pct / 50)} cor={a.pct > 25 ? '#BE123C' : '#0E3B57'} altura={7} marca={0.5} /></div>
                <p className="mt-1 text-[12.5px] text-suave">A linha marca 25%, limite geral de acréscimo da Lei 14.133. {a.qtd} {a.qtd === 1 ? 'aditivo' : 'aditivos'}.</p>
              </li>
            ))}
          </ul>
        </Cartao>
      </section>}

      <section aria-labelledby="concentracao">
        <Titulo id="concentracao">Quanto do gasto de cada área foi para uma só empresa</Titulo>
        <Cartao as="div">
          <ul className="divide-y divide-linha">
            {concentracao.map((c) => (
              <li key={c.categoria}>
                <button type="button" onClick={() => pilha.abrir({ tipo: 'empresa', id: c.fornecedorId })} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50">
                  <IconeCategoria categoria={c.categoria} tamanho={34} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2 text-[14px]">
                      <span className="font-semibold">{CATEGORIAS[c.categoria].curto}</span>
                      <span className={cx('num font-bold', c.pct >= 60 && 'text-atencao')}>{pct(c.pct)}</span>
                    </span>
                    <span className="block truncate text-[13px] text-suave">{c.nome}</span>
                    <span className="mt-1.5 block"><Barra valor={c.pct / 100} cor={CATEGORIAS[c.categoria].cor} altura={6} /></span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Cartao>
      </section>

      <p className="px-1 pb-4 text-[13px] leading-relaxed text-suave">
        Limites de dispensa em {ds.limitesDispensa.ano}: {brl(ds.limitesDispensa.compras)} para compras e serviços e {brl(ds.limitesDispensa.obras)} para obras e
        serviços de engenharia ({ds.limitesDispensa.fonte}). Viu algo que merece explicação? Pergunte pelo Serviço de Informação ao Cidadão (SIC) da prefeitura.
      </p>

      <Detalhes p={pilha} />
    </div>
  );
}
