// Cliente da API pública da prefeitura (sistema sys523, porta 8181).
// Documentação: /sys523/publico/dadosPublicos.xhtml
//   GET /webresources/api/consultar-empenhos?ano=2026            (também: entidade, numero, cpfCnpj)
//   GET /webresources/api/consultar-licitacoes?ano=2026          (também: entidade, numeroLicitacao, modalidade, situacao...)
//   Regra do servidor: no máximo 1 chamada a cada 60 s. "entidade" precisa vir junto de outro filtro.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rootCertificates } from 'node:tls';
import { join } from 'node:path';
import { Agent, fetch as ufetch } from 'undici';
import { CACHE_DIR, SYS523 } from '../config';
import type { Sys523Empenho, Sys523Licitacao } from '../types';

let ultimaChamada = 0;
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function dispatcher() {
  if (!SYS523.caFile) return undefined;
  // Servidores municipais frequentemente não enviam o certificado intermediário.
  // Em vez de desligar a verificação, acrescentamos a cadeia correta às raízes do Node.
  const extra = readFileSync(SYS523.caFile, 'utf8');
  return new Agent({ connect: { ca: [...rootCertificates, extra] } });
}
const agente = dispatcher();

async function chamar<T>(endpoint: string, params: Record<string, string | number>): Promise<T[]> {
  const url = `${SYS523.base}/webresources/api/${endpoint}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
  for (let tentativa = 1; tentativa <= SYS523.tentativas; tentativa++) {
    const espera = ultimaChamada + SYS523.intervaloMs - Date.now();
    if (espera > 0) {
      process.stdout.write(`  ⏳ aguardando ${Math.ceil(espera / 1000)} s (limite de 1 chamada/min do servidor)\n`);
      await dormir(espera);
    }
    ultimaChamada = Date.now();
    try {
      const res = await ufetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'OlhoVivoGaurama/1.0 (transparencia cidada)' },
        signal: AbortSignal.timeout(SYS523.timeoutMs),
        dispatcher: agente,
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} em ${url} — confira os parâmetros na página de Dados Públicos`);
      const texto = (await res.text()).replace(/^﻿/, '').trim();
      if (!texto) return [];
      if (texto.startsWith('<')) throw new Error('A API respondeu XML/HTML em vez de JSON. Envie o header accept: application/json ou ajuste o parser.');
      const json = JSON.parse(texto);
      return Array.isArray(json) ? json : [json];
    } catch (err) {
      const msg = (err as Error).message;
      const causa = (err as { cause?: { code?: string } }).cause?.code ?? '';
      if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(causa + msg)) {
        throw new Error(
          `Falha de certificado TLS em ${SYS523.base} (${causa || msg}). Baixe a cadeia do certificado (ex.: openssl s_client -showcerts ` +
          `-connect sistema.gaurama.rs.gov.br:8181), salve o intermediário em um .pem e defina SYS523_CA_FILE.`,
        );
      }
      if (tentativa === SYS523.tentativas) throw new Error(`sys523 ${endpoint} falhou após ${tentativa} tentativas: ${msg}`);
      console.warn(`  ↻ ${endpoint}: ${msg} (tentativa ${tentativa}/${SYS523.tentativas})`);
    }
  }
  return [];
}

function cache<T>(nome: string, usar: boolean, buscar: () => Promise<T[]>): Promise<T[]> {
  const dir = join(CACHE_DIR, 'sys523');
  const arq = join(dir, nome);
  if (usar && existsSync(arq)) return Promise.resolve(JSON.parse(readFileSync(arq, 'utf8')));
  return buscar().then((dados) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(arq, JSON.stringify(dados));
    return dados;
  });
}

/** Busca todos os empenhos do ano (uma chamada por entidade configurada, ou uma só com ?ano=). */
export function consultarEmpenhos(ano: number, usarCache = false): Promise<Sys523Empenho[]> {
  return cache(`empenhos-${ano}.json`, usarCache, async () => {
    if (!SYS523.entidades.length) return chamar<Sys523Empenho>('consultar-empenhos', { ano });
    const out: Sys523Empenho[] = [];
    for (const entidade of SYS523.entidades) out.push(...(await chamar<Sys523Empenho>('consultar-empenhos', { entidade, ano })));
    return out;
  });
}

export function consultarLicitacoes(ano: number, usarCache = false): Promise<Sys523Licitacao[]> {
  return cache(`licitacoes-${ano}.json`, usarCache, async () => {
    if (!SYS523.entidades.length) return chamar<Sys523Licitacao>('consultar-licitacoes', { ano });
    const out: Sys523Licitacao[] = [];
    for (const entidade of SYS523.entidades) out.push(...(await chamar<Sys523Licitacao>('consultar-licitacoes', { entidade, ano })));
    return out;
  });
}

/** Link "documento oficial" de um empenho específico (JSON da própria prefeitura). */
export const urlEmpenhoOficial = (ano: number, numero: number) =>
  `${SYS523.base}/webresources/api/consultar-empenhos?ano=${ano}&numero=${numero}`;
