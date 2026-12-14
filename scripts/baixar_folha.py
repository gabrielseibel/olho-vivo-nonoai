#!/usr/bin/env python3
"""Baixa os PDFs da folha (Informações dos Servidores) direto pelo endereço do arquivo,
sem passar pelas páginas do portal (que podem estar fora do ar):
  PESSOAL/<ano>/<MÊS>/FOLHA_EXECUTIVO_<mm>_<ano>.pdf e PLANILHA_<mm>_<ano>.pdf
Grava em ingest/cache/sinsoft/<ano>/pessoal/.

Uso: python3 scripts/baixar_folha.py [--ano 2026] [--meses 11,10] [--anteriores 2025,2024]
"""
import argparse, datetime as dt, ssl, sys, time, urllib.parse, urllib.request
from pathlib import Path

BASE = 'https://sistema.sinsoft.com.br/portal.nonoai-rs/'
MESES = ['JANEIRO', 'FEVEREIRO', ['MARCO', 'MARÇO'], 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']
NOMES = ['FOLHA_EXECUTIVO_{mm}_{ano}.pdf', 'PLANILHA_{mm}_{ano}.pdf', 'FOLHA_LEGISLATIVO_{mm}_{ano}.pdf', 'FOLHA_CAMARA_{mm}_{ano}.pdf']
UA = 'Mozilla/5.0 (X11; Linux x86_64) OlhoVivoNonoai/1.0'


def baixar(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=120, context=ssl.create_default_context()) as r:
            b = r.read()
            return b if b[:4] == b'%PDF' else None
    except Exception as e:  # noqa: BLE001
        print('   ', getattr(e, 'code', ''), url.rsplit('/', 3)[-3:], repr(e)[:80])
        return None


def main():
    ap = argparse.ArgumentParser()
    hoje = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    ap.add_argument('--ano', type=int, default=hoje.year)
    ap.add_argument('--meses', default='')
    ap.add_argument('--anteriores', default='')
    ap.add_argument('--saida', default='ingest/cache/sinsoft')
    a = ap.parse_args()
    alvos = []
    if a.meses:
        alvos += [(a.ano, int(m)) for m in a.meses.split(',')]
    else:
        m = hoje.month if a.ano == hoje.year else 12
        alvos += [(a.ano, x) for x in range(m, max(0, m - 4), -1)]
    alvos += [(int(x), 11) for x in a.anteriores.split(',') if x]
    achou = 0
    feitos = set()
    for ano, mes in alvos:
        if ano in feitos:
            continue
        pastas = MESES[mes - 1] if isinstance(MESES[mes - 1], list) else [MESES[mes - 1]]
        ok = False
        for pasta in pastas:
            for nome in NOMES:
                n = nome.format(mm=f'{mes:02d}', ano=ano)
                destino = Path(a.saida) / str(ano) / 'pessoal' / n
                if destino.exists() and not (ano == hoje.year and mes >= hoje.month - 1):
                    ok = ok or n.startswith('FOLHA_EXECUTIVO')
                    continue
                url = BASE + urllib.parse.quote(f'PESSOAL/{ano}/{pasta}/{n}')
                b = baixar(url)
                time.sleep(0.3)
                if b:
                    destino.parent.mkdir(parents=True, exist_ok=True)
                    destino.write_bytes(b)
                    print(f'  ✓ {ano}/{pasta}/{n}: {len(b)} bytes')
                    ok = ok or n.startswith('FOLHA_EXECUTIVO')
                    achou += 1
        if ok:
            feitos.add(ano)  # o mês mais recente com a folha basta
    print(f'fim: {achou} arquivo(s)')
    return 0 if achou else 1


if __name__ == '__main__':
    sys.exit(main())
