'use client';
import { useState, type ReactNode } from 'react';
import { BookOpen, Building2, ChevronDown, IdCard, Radar, ReceiptText, WalletCards } from 'lucide-react';
import type { Dataset } from '@/lib/types';
import { dataCurta, maiuscula, nomeMes, periodo } from './format';
import { GLOSSARIO } from './labels';
import { useNav, type Aba, type Params } from './nav';
import { Sheet } from './Sheet';
import { cx } from './ui';
import { MarcaDagua } from './MarcaDagua';

const ABAS: { aba: Aba; nome: string; Icone: typeof Radar }[] = [
  { aba: 'resumo', nome: 'Resumo', Icone: WalletCards },
  { aba: 'gastos', nome: 'Gastos', Icone: ReceiptText },
  { aba: 'empresas', nome: 'Empresas', Icone: Building2 },
  { aba: 'salarios', nome: 'Salários', Icone: IdCard },
  { aba: 'radar', nome: 'Radar', Icone: Radar },
];

function Marca() {
  // Olho estilizado: a íris é uma moeda.
  return (
    <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden>
      <rect width="40" height="40" rx="12" fill="#0E3B57" />
      <path d="M6.5 20c3.6-6 8.2-9 13.5-9s9.9 3 13.5 9c-3.6 6-8.2 9-13.5 9s-9.9-3-13.5-9Z" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="20" cy="20" r="5.6" fill="#FCD34D" />
      <path d="M20 17.2v5.6M18.4 18.6c0-.8.7-1.2 1.6-1.2s1.7.4 1.7 1.1c0 1.6-3.3 1-3.3 2.6 0 .7.7 1.2 1.6 1.2s1.7-.4 1.7-1.2" stroke="#0E3B57" strokeWidth="1.1" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** "14/12/2026 às 06:20" (com a hora quando a coleta registrou) ou "14/12/2026" */
export function quandoAtualizou(ds: Pick<Dataset, 'geradoEm' | 'resumo'>) {
  const g = ds.geradoEm ?? '';
  return /T\d{2}:\d{2}/.test(g) ? `${dataCurta(g.slice(0, 10))} às ${g.slice(11, 16)}` : dataCurta(ds.resumo.atualizadoEm);
}

/**
 * Seletor de ano e de mês + data dos dados, logo abaixo do nome do site. Trocar o ano ou o mês abre a mesma aba
 * com os dados daquele período (cada um tem as suas páginas: /2025/gastos/, /2026/03/gastos/…).
 */
function FaixaDoAno({ aba, params, ds }: { aba: Aba; params?: Params; ds: Pick<Dataset, 'geradoEm' | 'resumo' | 'dadosAte'> }) {
  const { ano: anoNav, anos, irAno, mes = null, irPeriodo } = useNav();
  const ano = anoNav ?? ds.resumo.ano;
  const [carregando, setCarregando] = useState<{ ano: number; mes: number | null } | null>(null);
  const lista = anos?.length ? anos.map((a) => a.ano) : [ano];
  const info = anos?.find((a) => a.ano === ano);
  const meses = info?.meses ?? [];
  const completo = info?.completo ?? ano < Number(ds.resumo.atualizadoEm.slice(0, 4));
  const ir = (novoAno: number, novoMes: number | null) => {
    if (novoAno === ano && novoMes === mes) return;
    setCarregando({ ano: novoAno, mes: novoMes });
    if (irPeriodo) irPeriodo(novoAno, novoMes, aba, params);
    else irAno?.(novoAno, aba, params);
  };
  // trocar o ano mantém o mês, se o outro ano tiver dados daquele mês
  const mudarAno = (novo: number) => ir(novo, mes && anos?.find((a) => a.ano === novo)?.meses?.includes(mes) ? mes : null);
  const pill = 'num h-10 appearance-none rounded-full border border-marca/30 bg-marca-claro pl-3.5 pr-8 text-[16px] font-extrabold text-marca outline-none focus-visible:ring-2 focus-visible:ring-marca';
  const fechado = mes ? (ds.resumo.periodo?.fechado ?? completo) : completo;
  const ate = ds.dadosAte ?? ds.resumo.ultimoGasto;
  return (
    <div className="px-4 pb-2.5">
      <div className="flex items-center gap-2">
        {lista.length > 1 && (irPeriodo || irAno) ? (
          <label className="relative inline-flex shrink-0">
            <span className="sr-only">Ano dos dados</span>
            <select value={carregando?.ano ?? ano} onChange={(e) => mudarAno(Number(e.target.value))} className={pill}>
              {lista.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <ChevronDown size={16} strokeWidth={2.6} aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-marca" />
          </label>
        ) : (
          <span className="num inline-flex h-10 shrink-0 items-center rounded-full border border-linha bg-white px-3.5 text-[16px] font-extrabold">{ano}</span>
        )}
        {meses.length > 0 && irPeriodo && (
          <label className="relative inline-flex min-w-0 shrink">
            <span className="sr-only">Mês dos dados</span>
            <select value={String((carregando ? carregando.mes : mes) ?? '')} onChange={(e) => ir(ano, e.target.value ? Number(e.target.value) : null)}
              className={cx(pill, 'max-w-full font-bold', !mes && 'border-linha bg-white text-tinta')}>
              <option value="">Ano todo</option>
              {meses.map((m) => <option key={m} value={m}>{maiuscula(nomeMes(m))}</option>)}
            </select>
            <ChevronDown size={16} strokeWidth={2.6} aria-hidden className={cx('pointer-events-none absolute right-3 top-1/2 -translate-y-1/2', mes ? 'text-marca' : 'text-suave')} />
          </label>
        )}
      </div>
      <p className="mt-1.5 text-[12.5px] leading-snug text-suave" aria-live="polite">
        {carregando ? <>Carregando os dados de <b className="text-tinta">{carregando.mes ? `${nomeMes(carregando.mes)} de ${carregando.ano}` : carregando.ano}</b>…</> : (
          <>
            {mes
              ? (fechado ? <>{maiuscula(nomeMes(mes))} completo</> : <>{maiuscula(nomeMes(mes))} até o dia <b className="num font-semibold text-tinta">{Number(ate.slice(8, 10))}</b></>)
              : (completo ? <>Ano completo, de janeiro a dezembro</> : <>Dados até <b className="num font-semibold text-tinta">{dataCurta(ate)}</b></>)}
            {'. '}Atualizado em <b className="num whitespace-nowrap font-semibold text-tinta">{quandoAtualizou(ds)}</b>.
          </>
        )}
      </p>
    </div>
  );
}

export function Shell({ aba, ds, params, children }: { aba: Aba; ds: Pick<Dataset, 'origem' | 'municipio' | 'resumo' | 'geradoEm' | 'dadosAte'>; params?: Params; children: ReactNode }) {
  const { Link } = useNav();
  const [glossario, setGlossario] = useState(false);
  return (
    <div className="mx-auto min-h-dvh max-w-[520px] bg-fundo">
      <header className="sticky top-0 z-30 border-b border-linha/80 bg-fundo/95 backdrop-blur supports-[backdrop-filter]:bg-fundo/85" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex items-center gap-3 px-4 pb-2 pt-3">
          <Marca />
          <div className="min-w-0 flex-1">
            <p className="text-[17px] font-extrabold leading-tight tracking-[-0.02em]">Olho Vivo {ds.municipio.nome}</p>
            <p className="truncate text-[13px] text-suave">Prefeitura de {ds.municipio.nome}/{ds.municipio.uf}</p>
          </div>
          <button type="button" onClick={() => setGlossario(true)} className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-linha bg-white px-3 text-[13px] font-semibold active:bg-slate-50">
            <BookOpen size={16} aria-hidden /> <span className="sr-only min-[360px]:not-sr-only">Termos</span>
          </button>
        </div>
        <FaixaDoAno aba={aba} params={params} ds={ds} />
        {ds.origem === 'exemplo' && (
          <p className="bg-atencao-fundo px-4 py-1.5 text-[12.5px] font-medium leading-snug text-[#7A3E06]">
            Dados de exemplo: empresas, CNPJs e valores fictícios. Os números oficiais entram ao ligar a API da prefeitura.
          </p>
        )}
      </header>

      <main className="pb-nav">{children}</main>

      <nav aria-label="Seções" className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[520px] border-t border-linha bg-white/95 backdrop-blur" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <MarcaDagua faixa />
        <ul className="grid grid-cols-5">
          {ABAS.map(({ aba: a, nome, Icone }) => {
            const ativo = a === aba;
            return (
              <li key={a}>
                <Link aba={a} aria-current={ativo ? 'page' : undefined}
                  className={cx('flex h-[64px] flex-col items-center justify-center gap-1 text-[11.5px] font-semibold', ativo ? 'text-marca' : 'text-suave')}>
                  <span className={cx('inline-flex h-8 w-12 items-center justify-center rounded-full transition-colors', ativo && 'bg-marca-claro')}>
                    <Icone size={21} strokeWidth={ativo ? 2.4 : 2} aria-hidden />
                  </span>
                  {nome}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <Sheet aberto={glossario} aoFechar={() => setGlossario(false)} titulo="Termos explicados">
        <p className="text-[15px] leading-relaxed text-suave">
          O sistema da prefeitura usa termos de contabilidade pública. Aqui eles aparecem assim:
        </p>
        <dl className="mt-4 space-y-4">
          {GLOSSARIO.map((t) => (
            <div key={t.termo} className="rounded-2xl border border-linha p-4">
              <dt className="text-[16px] font-bold">{t.termo}</dt>
              <dd className="mt-0.5 text-[13px] font-semibold text-suave">No sistema oficial: {t.tecnico}</dd>
              <dd className="mt-2 text-[15px] leading-relaxed">{t.explicacao}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 text-[13px] text-suave">Dados de {periodo(ds.resumo)} atualizados em {quandoAtualizou(ds)}.</p>
      </Sheet>
    </div>
  );
}
