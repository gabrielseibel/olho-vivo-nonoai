// Folha publicada no portal de Nonoai: um arquivo por mês em ingest/cache/sinsoft/<ano>/folha/<mm>.json.
// A da prefeitura vem do PDF (scripts/folha_pdf.py); a da Câmara, do portal da Câmara (scripts/camara_folha.py),
// na chave "camara" do mesmo arquivo.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as F from '../lib/types';
import { paraPessoal, type Bruto, type FolhaBruta } from './pessoal';
import { DIR_SINSOFT } from './sources/sinsoft';

type Arquivo = Partial<Bruto> & { camara?: FolhaBruta | null };

function lerMes(ano: number, mes: number, dir: string): Arquivo | null {
  const arq = join(dir, String(ano), 'folha', `${String(mes).padStart(2, '0')}.json`);
  if (!existsSync(arq)) return null;
  try {
    return JSON.parse(readFileSync(arq, 'utf8')) as Arquivo;
  } catch (e) {
    console.warn(`    folha ${ano}-${mes} ilegível:`, (e as Error).message);
    return null;
  }
}

const temPref = (a: Arquivo | null) => !!a?.pessoas?.length;
const temCamara = (a: Arquivo | null) => !!a?.camara?.pessoas?.length;

/** Meses do ano com folha publicada (da prefeitura ou da Câmara). */
export function mesesComFolha(ano: number, dir = DIR_SINSOFT): number[] {
  const pasta = join(dir, String(ano), 'folha');
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .map((n) => /^(\d{2})\.json$/.exec(n)?.[1])
    .filter((m): m is string => !!m)
    .map(Number)
    .filter((m) => { const a = lerMes(ano, m, dir); return temPref(a) || temCamara(a); })
    .sort((a, b) => a - b);
}

function montar(pref: Arquivo | null, camara: FolhaBruta | null | undefined, ano: number, mes: number): F.Pessoal | null {
  if (!temPref(pref) && !camara?.pessoas?.length) return null;
  const vazio: F.FolhaOrgao['fora'] = { aposentadosPensionistas: { n: 0, total: 0 }, estagiariosAprendizes: { n: 0, total: 0 } };
  return paraPessoal({
    referencia: pref?.referencia ?? `${ano}-${String(mes).padStart(2, '0')}`,
    pessoas: pref?.pessoas ?? [],
    fora: pref?.fora ?? vazio,
    coletadoEm: pref?.coletadoEm ?? new Date().toISOString(),
    fonte: pref?.fonte ?? 'https://sistema.sinsoft.com.br/portal.nonoai-rs/WebPessoal.aspx',
    nota: pref?.nota ?? null,
    camara: camara?.pessoas?.length ? camara : null,
  });
}

/**
 * Folha de um mês (com `mes`) ou a que aparece no ano todo: a mais recente do ano corrente; num ano já
 * encerrado, a de novembro (dezembro traz o 13º e não se compara com os outros meses). A da Câmara é a do
 * mesmo mês, ou a mais recente que a Câmara publicou naquele ano.
 */
export function lerPessoalSinsoft(ano: number, mes?: number, dir = DIR_SINSOFT, hoje = new Date().toISOString().slice(0, 10)): F.Pessoal | null {
  if (mes) {
    const a = lerMes(ano, mes, dir);
    return montar(a, a?.camara, ano, mes);
  }
  const meses = mesesComFolha(ano, dir);
  const comPref = meses.filter((m) => temPref(lerMes(ano, m, dir)));
  const fechado = ano < Number(hoje.slice(0, 4));
  const mPref = fechado && comPref.includes(11) ? 11 : comPref.at(-1);
  const comCamara = meses.filter((m) => temCamara(lerMes(ano, m, dir)));
  const mCam = mPref && comCamara.includes(mPref) ? mPref : comCamara.at(-1);
  const pref = mPref ? lerMes(ano, mPref, dir) : null;
  return montar(pref, mCam ? lerMes(ano, mCam, dir)?.camara : null, ano, mPref ?? mCam ?? 12);
}
