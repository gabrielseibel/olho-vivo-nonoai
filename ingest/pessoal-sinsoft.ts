// Folha publicada no portal de Nonoai (PDFs em ingest/cache/sinsoft/<ano>/pessoal/) → Dataset.pessoal.
// O formato do PDF é lido por scripts/folha_pdf.py, que grava pessoal.json ao lado dos PDFs.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as F from '../lib/types';
import { paraPessoal } from './pessoal';
import { DIR_SINSOFT } from './sources/sinsoft';

export function lerPessoalSinsoft(ano: number, dir = DIR_SINSOFT): F.Pessoal | null {
  const arq = join(dir, String(ano), 'pessoal.json');
  if (!existsSync(arq)) return null;
  try {
    const b = JSON.parse(readFileSync(arq, 'utf8'));
    return b.pessoas?.length ? paraPessoal(b) : null;
  } catch (e) {
    console.warn('    pessoal.json ilegível:', (e as Error).message);
    return null;
  }
}
