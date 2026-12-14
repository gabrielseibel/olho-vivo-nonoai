'use client';
import { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { Search } from 'lucide-react';
import { useCompleto, useDados } from '../Dados';
import { Detalhes, usePilha } from '../Detalhes';
import { periodo, brlCurto, int, pct, porExtenso } from '../format';
import type { Params } from '../nav';
import { normalizar } from '../search';
import { Barra, Cartao, Chip, Selo, Vazio } from '../ui';

type Filtro = 'todas' | 'sem-licitacao' | 'avisos';
const PAGINA = 50;

export function TelaEmpresas({ params }: { params: Params }) {
  const ds = useDados();
  const pilha = usePilha();
  const [q, setQ] = useState('');
  const qAdiado = useDeferredValue(q); // digitar continua fluido em celulares mais lentos
  const [limite, setLimite] = useState(PAGINA);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  useEffect(() => setLimite(PAGINA), [qAdiado, filtro]);
  useEffect(() => { if (params.empresa) pilha.abrir({ tipo: 'empresa', id: params.empresa }); }, [params.empresa, pilha.abrir]);

  // enquanto o extrato não chega, mostra as 50 maiores, que vêm junto com a página
  const parcial = !useCompleto();
  const rf = parcial ? ds.resumoFornecedores : undefined;
  const total = rf ? rf.total : ds.fornecedores.reduce((s, f) => s + f.total, 0);
  const max = ds.fornecedores[0]?.total ?? 1;
  const top5 = ds.fornecedores.slice(0, 5).reduce((s, f) => s + f.total, 0);

  const lista = useMemo(() => {
    const t = normalizar(qAdiado.trim());
    if (parcial) return ds.fornecedores;
    return ds.fornecedores.filter((f) =>
      (filtro === 'todas' || (filtro === 'sem-licitacao' ? f.semLicitacao > 0 : f.alertas.length > 0)) &&
      (!t || normalizar(`${f.nome} ${f.documento ?? ''} ${f.atividade ?? ''}`).includes(t) || (f.documento ?? '').replace(/\D/g, '').includes(t.replace(/\D/g, '') || '#')));
  }, [parcial, ds.fornecedores, qAdiado, filtro]);

  return (
    <div className="px-4 pt-5">
      <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.02em]">Quem recebeu dinheiro da prefeitura</h1>
      <p className="mt-1.5 text-[15px] leading-relaxed text-suave">
        {int(rf ? rf.n : ds.fornecedores.length)} empresas e entidades receberam <b className="num text-tinta">{porExtenso(total)}</b> em {periodo(ds.resumo)}, sem contar salários e diárias.
        As 5 maiores ficaram com <b className="num text-tinta">{pct((100 * top5) / total)}</b>.
      </p>

      <label className="relative mt-4 block">
        <span className="sr-only">Buscar empresa ou CNPJ</span>
        <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-suave" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} disabled={parcial} enterKeyHint="search" autoComplete="off"
          placeholder={parcial ? 'Carregando todas as empresas…' : 'Nome da empresa ou CNPJ'}
          className="h-12 w-full rounded-2xl border border-linha bg-white pl-11 pr-4 text-[16px] placeholder:text-slate-400 focus:border-marca focus:outline-none focus:ring-2 focus:ring-marca/20" />
      </label>
      <div className="sem-barra -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filtrar empresas">
        <Chip ativo={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas</Chip>
        <Chip ativo={filtro === 'sem-licitacao'} onClick={() => setFiltro('sem-licitacao')} contador={rf ? rf.semLicitacao : ds.fornecedores.filter((f) => f.semLicitacao > 0).length}>Com compras sem licitação</Chip>
        <Chip ativo={filtro === 'avisos'} onClick={() => setFiltro('avisos')} contador={rf ? rf.comAvisos : ds.fornecedores.filter((f) => f.alertas.length).length}>Com avisos</Chip>
      </div>

      <Cartao as="div" className="mt-4">
        {lista.length === 0 ? (
          <Vazio titulo="Nenhuma empresa encontrada" texto="Confira a grafia ou busque pelos números do CNPJ." />
        ) : (
          <ol className="divide-y divide-linha">
            {lista.slice(0, limite).map((f) => (
              <li key={f.id} className="linha-lista">
                <button type="button" onClick={() => pilha.abrir({ tipo: 'empresa', id: f.id })} className="w-full px-4 py-3.5 text-left active:bg-slate-50">
                  <span className="flex items-start gap-3">
                    <span className="num mt-0.5 w-7 shrink-0 text-[15px] font-bold text-suave">{f.posicao}º</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-[15px] font-semibold">{f.nome}</span>
                        <span className="num shrink-0 text-[15px] font-bold">{brlCurto(f.total)}</span>
                      </span>
                      <span className="num mt-0.5 block text-[13px] text-suave">
                        {f.tipo === 'ORGAO' ? 'Entidade pública' : f.documento ? `CNPJ ${f.documento}` : ''}{f.qtd > 1 ? `, ${f.qtd} gastos` : ', 1 gasto'}
                      </span>
                      <span className="mt-2 block"><Barra valor={f.total / max} altura={6} /></span>
                      {(f.semLicitacao > 0 || f.alertas.length > 0) && (
                        <span className="mt-2 flex flex-wrap gap-1.5">
                          {f.semLicitacao > 0 && <Selo tom="atencao">Sem licitação: {brlCurto(f.semLicitacao)}</Selo>}
                          {f.alertas.length > 0 && <Selo tom="alerta">{f.alertas.length === 1 ? '1 aviso' : `${f.alertas.length} avisos`}</Selo>}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {parcial && <p className="border-t border-linha py-3 text-center text-[14px] text-suave" aria-busy="true">Carregando as outras empresas…</p>}
        {!parcial && lista.length > limite && (
            <div className="border-t border-linha p-3">
              <button type="button" onClick={() => setLimite((l) => l + PAGINA)} className="h-12 w-full rounded-2xl border border-linha bg-white text-[15px] font-bold text-marca active:bg-slate-50">
                Mostrar mais {Math.min(PAGINA, lista.length - limite)} de {int(lista.length - limite)}
              </button>
            </div>
          )}
      </Cartao>
      <p className="mt-3 px-1 text-[13px] leading-relaxed text-suave">
        Valores reservados (empenhados) em {periodo(ds.resumo)}. Toque numa empresa para ver {ds.qualidade.pagamentos ? 'o que já foi transferido, ' : ''}a data de abertura do CNPJ e cada gasto.
      </p>

      <Detalhes p={pilha} />
    </div>
  );
}
