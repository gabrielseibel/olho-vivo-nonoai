'use client';
import { Check, ExternalLink, FileDown, FileJson, Share2, Store } from 'lucide-react';
import type { Alerta, Compra, DadosCompras, Dataset, FotoCredito, Gasto, ItemCompra } from '@/lib/types';
import { useState } from 'react';
import { conciliar, quantidade } from '@/lib/itens';
import { brl, dataCurta, dataLonga, mesAno, mesCurto } from './format';
import { useArquivo, useDados } from './Dados';
import { CATEGORIAS, STATUS } from './labels';
import { useNav } from './nav';
import { cx, IconeCategoria, Selo, SeloSeveridade } from './ui';

export function LinhaGasto({ g, aoAbrir, mostrarData = false }: { g: Gasto; aoAbrir: (g: Gasto) => void; mostrarData?: boolean }) {
  const st = STATUS[g.status];
  const { qualidade } = useDados();
  const aprox = qualidade.datas === 'aproximadas';
  return (
    <li className="linha-lista">
      <button type="button" onClick={() => aoAbrir(g)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-slate-50">
        <IconeCategoria categoria={g.categoria} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-snug">{g.quemRecebeu}</span>
          <span className="mt-0.5 line-clamp-2 block text-[14px] leading-snug text-suave">{g.descricao}</span>
          {(g.semLicitacao || g.alertas.length > 0 || mostrarData) && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {mostrarData && <Selo>{aprox ? `${mesCurto(g.data)}, aprox.` : dataCurta(g.data)}</Selo>}
              {g.semLicitacao && <Selo tom="atencao">Sem licitação</Selo>}
              {g.alertas.length > 0 && <Selo tom="alerta">{g.alertas.length === 1 ? '1 aviso' : `${g.alertas.length} avisos`}</Selo>}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <span className="num block text-[15px] font-bold">{brl(g.reservado)}</span>
          {qualidade.pagamentos
            ? <span className={cx('mt-1 inline-block rounded-full px-2 py-0.5 text-[11.5px] font-semibold', st.classe)}>{st.curto}</span>
            : <span className="num mt-1 block text-[12px] text-suave">nº {g.numero}</span>}
        </span>
      </button>
    </li>
  );
}

export function ItensDaCompra({ c, valor, fotos, base = '' }: { c: Compra; valor: number; fotos?: Record<string, FotoCredito>; base?: string }) {
  const [todos, setTodos] = useState(false);
  const { itens, modo } = conciliar(c, valor);
  const visiveis = todos ? itens : itens.slice(0, 6);
  const creditos = [...new Set(visiveis.map((i) => i[5]).filter((f): f is string => !!f && !!fotos?.[f]))].map((f) => fotos![f]);
  return (
    <section className="mt-5" aria-labelledby="itens">
      <h3 id="itens" className="text-[13px] font-semibold text-suave">Itens comprados</h3>
      <ul className="mt-2 divide-y divide-linha rounded-2xl border border-linha">
        {visiveis.map(([d, q, u, vu, vt, foto], k) => (
          <li key={k} className="flex items-start gap-3 px-4 py-3">
            {foto && fotos?.[foto] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${base}fotos/${foto}.jpg`} alt={`Imagem ilustrativa: ${fotos[foto].nome}`} loading="lazy" decoding="async" width={56} height={56}
                className="h-14 w-14 shrink-0 rounded-xl bg-slate-100 object-cover" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[15px] font-semibold leading-snug">{d}</span>
              <span className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="num text-[13.5px] text-suave">{quantidade(q, u)}{vu != null && vu > 0 ? ` × ${brl(vu)}` : ''}</span>
                {vt != null && vt > 0 && modo !== 'parte' && <span className="num ml-auto text-[15px] font-bold">{brl(vt)}</span>}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {itens.length > 6 && !todos && (
        <button type="button" onClick={() => setTodos(true)} className="mt-2 h-10 w-full rounded-xl border border-linha text-[14px] font-bold text-marca">
          Ver os {itens.length} itens
        </button>
      )}
      <p className="mt-2 text-[12.5px] leading-relaxed text-suave">
        {modo === 'confere' && `Itens da ${c.rotulo}. A soma confere com o valor deste gasto.`}
        {modo === 'calculado' && `Itens da ${c.rotulo}. O sistema da prefeitura registrou o valor total no campo do preço unitário; o preço por unidade foi calculado dividindo o total pela quantidade.`}
        {modo === 'parte' && `Itens e preços de referência da ${c.rotulo}. Este gasto pode ser só uma parte dessa compra.`}
      </p>
      {creditos.length > 0 && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-suave">
          Fotos ilustrativas do tipo de produto, não do item comprado. Créditos (Wikimedia Commons; fotos recortadas e reduzidas):{' '}
          {creditos.map((f, i) => (
            <span key={f.pagina}>
              {i > 0 && '; '}
              <a href={f.pagina} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{f.nome}</a>, {f.autor || 'autor no link'}, {f.licenca}
            </span>
          ))}.
        </p>
      )}
    </section>
  );
}

/** Itens da compra ligada ao gasto: o arquivo compras.json só é baixado aqui, na primeira vez. */
function ItensDoGasto({ g, base }: { g: Gasto; base: string }) {
  const { dados, erro } = useArquivo<DadosCompras>('compras');
  const c = dados?.compras[g.compraId!];
  if (erro) return null;
  if (!dados) {
    return (
      <div className="mt-5 animate-pulse" aria-busy="true" aria-label="Carregando os itens comprados">
        <div className="h-4 w-32 rounded bg-slate-200" />
        <div className="mt-2 h-20 rounded-2xl bg-slate-100" />
      </div>
    );
  }
  return c ? <ItensDaCompra c={c} valor={g.reservado} fotos={dados.fotos} base={base.replace(/dados\/(\d{4}\/)?$/, '')} /> : null;
}

function textoWhatsApp(g: Gasto, link: string | null, municipio: string, aprox: boolean) {
  const linhas = [
    `Gasto da Prefeitura de ${municipio}`,
    `${brl(g.reservado)} para ${g.quemRecebeu}`,
    g.descricao,
    g.semLicitacao ? `Compra sem licitação${g.licitacao ? ` (${g.licitacao})` : ''}` : g.licitacao ? `Comprado por ${g.licitacao}` : '',
    `Empenho nº ${g.numero}/${g.ano}, ${aprox ? `de por volta de ${mesAno(g.data)}` : `de ${dataCurta(g.data)}`}`,
    link ? `Veja: ${link}` : '',
    `Fonte: dados públicos da prefeitura. Olho Vivo ${municipio} é um site em teste, não oficial.`,
  ];
  return linhas.filter(Boolean).join('\n');
}

export function DetalheGasto({ g, alertas, ds, aoVerEmpresa }: { g: Gasto; alertas: Alerta[]; ds: Pick<Dataset, 'links' | 'municipio' | 'origem' | 'qualidade' | 'base'> & { resumo?: Dataset['resumo'] }; aoVerEmpresa?: (id: number) => void }) {
  const cat = CATEGORIAS[g.categoria];
  const q = ds.qualidade;
  const meus = alertas.filter((a) => g.alertas.includes(a.id));
  const etapas = [
    { nome: 'Reservado para pagar', valor: g.reservado, feito: true },
    { nome: 'Serviço ou produto entregue', valor: g.entregue, feito: g.entregue > 0 },
    { nome: 'Dinheiro já transferido', valor: g.transferido, feito: g.transferido > 0 },
  ];
  return (
    <div>
      <div className="flex items-center gap-2 pt-1">
        <IconeCategoria categoria={g.categoria} tamanho={32} />
        <span className="text-[14px] font-semibold" style={{ color: cat.cor }}>{cat.nome}</span>
      </div>
      <p className="num mt-3 text-[34px] font-extrabold leading-none tracking-[-0.03em]">{brl(g.reservado)}</p>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-[14px] text-suave">
        {q.pagamentos
          ? <><span className={cx('rounded-full px-2.5 py-0.5 text-[13px] font-semibold', STATUS[g.status].classe)}>{STATUS[g.status].longo}</span><span>em {dataLonga(g.data)}</span></>
          : <><span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[13px] font-semibold text-slate-700">Reservado para pagar</span>
              <span>{q.datas === 'aproximadas' ? `por volta de ${mesAno(g.data)}` : `em ${dataLonga(g.data)}`}</span></>}
      </p>

      <div className="mt-5 rounded-2xl bg-fundo p-4">
        <p className="text-[13px] font-semibold text-suave">Quem recebeu</p>
        <p className="mt-0.5 text-[18px] font-bold leading-snug">{g.quemRecebeu}</p>
        {g.documento && <p className="num mt-0.5 text-[14px] text-suave">{g.tipoCredor === 'PF' ? 'CPF ' : 'CNPJ '}{g.documento}</p>}
        {g.fornecedorId && aoVerEmpresa && g.tipoCredor !== 'PF' && (
          <button type="button" onClick={() => aoVerEmpresa(g.fornecedorId!)} className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-semibold text-marca">
            <Store size={16} aria-hidden /> Ver tudo o que recebeu {ds.resumo?.periodo ? 'no mês' : 'no ano'}
          </button>
        )}
      </div>

      <h3 className="mt-5 text-[13px] font-semibold text-suave">O que foi comprado</h3>
      <p className="mt-1 text-[16px] leading-relaxed">{g.descricao}</p>
      {g.compraId && <ItensDoGasto g={g} base={ds.base ?? ''} />}

      {meus.map((a) => (
        <div key={a.id} className={cx('mt-4 rounded-2xl p-4', a.severidade === 'atencao' ? 'bg-alerta-fundo/60' : 'bg-atencao-fundo/60')}>
          <SeloSeveridade s={a.severidade} />
          <p className="mt-2 text-[15px] font-bold">{a.titulo}</p>
          <p className="mt-1 text-[14px] leading-relaxed">{a.resumo}</p>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{a.explicacao}</p>
        </div>
      ))}

      {!q.pagamentos && (
        <p className="mt-5 rounded-2xl bg-fundo p-4 text-[14px] leading-relaxed text-slate-600">
          A API da prefeitura informa o valor reservado, mas não a data exata nem se já foi pago.
          {q.datas === 'aproximadas' && ' O mês foi estimado pela numeração dos empenhos.'} O andamento aparece quando os dados do TCE-RS forem ligados.
        </p>
      )}
      {q.pagamentos && <>
      <h3 className="mt-5 text-[13px] font-semibold text-suave">Andamento do pagamento</h3>
      <ol className="mt-2 space-y-0">
        {etapas.map((e, i) => (
          <li key={e.nome} className="relative flex gap-3 pb-3 last:pb-0">
            {i < etapas.length - 1 && <span className={cx('absolute left-[11px] top-6 h-[calc(100%-18px)] w-0.5', etapas[i + 1].feito ? 'bg-ok' : 'bg-linha')} aria-hidden />}
            <span className={cx('z-10 mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full', e.feito ? 'bg-ok text-white' : 'border-2 border-linha bg-white')}>
              {e.feito && <Check size={14} strokeWidth={3} aria-hidden />}
            </span>
            <span className="flex flex-1 items-baseline justify-between gap-2">
              <span className={cx('text-[15px]', e.feito ? 'font-semibold' : 'text-suave')}>{e.nome}</span>
              <span className={cx('num text-[14px]', e.feito ? 'font-semibold' : 'text-suave')}>{e.feito ? brl(e.valor) : 'ainda não'}</span>
            </span>
          </li>
        ))}
      </ol>
      </>}

      <dl className="mt-5 divide-y divide-linha rounded-2xl border border-linha text-[14px]">
        {[
          ['Como foi comprado', (
            <span key="m" className="flex flex-col items-end gap-1">
              <span>{g.licitacao ?? g.modalidade ?? (g.tipoCredor === 'FOLHA' || g.categoria === 'diarias' ? 'Não se aplica' : q.modalidades === 'parciais' ? 'Não identificado nos dados abertos' : 'Não informado')}</span>
              {g.semLicitacao && <Selo tom="atencao">Compra sem licitação</Selo>}
            </span>
          )],
          ...(q.secretarias ? [['Secretaria', g.secretaria]] : []),
          ['De onde veio o dinheiro', g.fonteRecurso || 'Não informado'],
          ['Número do empenho', `${g.numero}/${g.ano}`],
        ].map(([k, v]) => (
          <div key={k as string} className="flex items-start justify-between gap-4 px-4 py-3">
            <dt className="shrink-0 text-suave">{k}</dt>
            <dd className="text-right font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      {g.descricaoOriginal && (
        <details className="mt-4 rounded-2xl bg-fundo px-4 py-3 text-[14px]">
          <summary className="cursor-pointer font-semibold text-suave">Texto original do sistema da prefeitura</summary>
          <p className="mt-2 break-words text-slate-600">{g.descricaoOriginal}</p>
        </details>
      )}
    </div>
  );
}

let comprasDaPagina: { base: string; dados: Promise<DadosCompras | null> } | null = null;

/** Baixa uma cópia do gasto em PDF (montada no celular; a biblioteca só carrega no toque). */
function BotaoPdf({ g, ds }: { g: Gasto; ds: Pick<Dataset, 'links' | 'municipio' | 'qualidade' | 'alertas' | 'base' | 'resumo'> }) {
  const { linkDoGasto } = useNav();
  const [estado, setEstado] = useState<'pronto' | 'gerando' | 'erro'>('pronto');
  const gerar = async () => {
    setEstado('gerando');
    try {
      let compra: Compra | null = null;
      if (g.compraId) {
        const base = ds.base ?? '';
        if (comprasDaPagina?.base !== base) {
          comprasDaPagina = { base, dados: fetch(`${base}compras.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null) };
        }
        compra = (await comprasDaPagina.dados)?.compras?.[g.compraId] ?? null;
      }
      const { baixarPdfDoGasto } = await import('./pdfGasto');
      await baixarPdfDoGasto({ g, ds, alertas: ds.alertas ?? [], compra, link: linkDoGasto(g.id) });
      setEstado('pronto');
    } catch {
      setEstado('erro');
    }
  };
  return (
    <button type="button" onClick={gerar} disabled={estado === 'gerando'} aria-live="polite"
      className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl border border-linha bg-white text-[14.5px] font-bold text-marca active:bg-slate-50 disabled:opacity-60">
      <FileDown size={18} aria-hidden />
      {estado === 'gerando' ? 'Gerando o PDF…' : estado === 'erro' ? 'Não deu certo. Tocar para tentar de novo' : 'Baixar cópia em PDF'}
    </button>
  );
}

export function AcoesGasto({ g, ds }: { g: Gasto; ds: Pick<Dataset, 'links' | 'municipio' | 'qualidade' | 'alertas' | 'base' | 'resumo'> }) {
  const { linkDoGasto } = useNav();
  const texto = textoWhatsApp(g, linkDoGasto(g.id), ds.municipio.nome, ds.qualidade?.datas === 'aproximadas');
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1A9E4B] px-2 text-[14.5px] font-bold text-white active:bg-[#168A41]">
          <Share2 size={18} aria-hidden /> WhatsApp
        </a>
        <a href={ds.links.despesas} target="_blank" rel="noopener noreferrer"
          className="inline-flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-linha bg-white px-2 text-[14.5px] font-bold text-marca active:bg-slate-50">
          <ExternalLink size={17} aria-hidden /> Documento oficial
        </a>
      </div>
      <BotaoPdf g={g} ds={ds} />
      {ds.links.apiEmpenho && (
        <a href={`${ds.links.apiEmpenho}?ano=${g.ano}&numero=${g.numero}`} target="_blank" rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 py-1 text-[13px] font-semibold text-suave">
          <FileJson size={15} aria-hidden /> Registro do empenho nos dados abertos da prefeitura
        </a>
      )}
    </div>
  );
}
