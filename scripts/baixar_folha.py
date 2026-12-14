#!/usr/bin/env python3
"""Baixa os PDFs da folha (Informações dos Servidores) direto pelo endereço do arquivo,
sem passar pelas páginas do portal (que podem estar fora do ar):
  PESSOAL/<ano>/<MÊS>/FOLHA_EXECUTIVO_<mm>_<ano>.pdf e PLANILHA_<mm>_<ano>.pdf
Grava em ingest/cache/sinsoft/<ano>/pessoal/ (pasta fora do git: só a leitura, folha/<mm>.json, é guardada).

Baixa só os meses que ainda não foram lidos (sem ingest/cache/sinsoft/<ano>/folha/<mm>.json) e, no ano
corrente, sempre os dois últimos meses (a prefeitura pode republicar).

Uso: python3 scripts/baixar_folha.py --anos 2026,2025,2024
"""
import argparse, datetime as dt, json, ssl, sys, time, urllib.parse, urllib.request
from pathlib import Path

BASE = 'https://sistema.sinsoft.com.br/portal.nonoai-rs/'
MESES = ['JANEIRO', 'FEVEREIRO', ['MARCO', 'MARÇO'], 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']
NOMES = ['FOLHA_EXECUTIVO_{mm}_{ano}.pdf', 'PLANILHA_{mm}_{ano}.pdf']
UA = 'Mozilla/5.0 (X11; Linux x86_64) OlhoVivoNonoai/1.0'


def baixar(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=120, context=ssl.create_default_context()) as r:
            b = r.read()
            return b if b[:4] == b'%PDF' else None
    except Exception as e:  # noqa: BLE001
        if getattr(e, 'code', None) != 404:
            print('   ', getattr(e, 'code', ''), url.rsplit('/', 3)[-3:], repr(e)[:80])
        return None


def ja_lido(dir_, ano, mes):
    arq = Path(dir_) / str(ano) / 'folha' / f'{mes:02d}.json'
    try:
        return bool(json.loads(arq.read_text(encoding='utf-8')).get('pessoas'))
    except Exception:  # noqa: BLE001
        return False


def main():
    ap = argparse.ArgumentParser()
    hoje = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    ap.add_argument('--anos', default=str(hoje.year))
    ap.add_argument('--saida', default='ingest/cache/sinsoft')
    a = ap.parse_args()
    baixados = 0
    for ano in [int(x) for x in a.anos.split(',') if x]:
        ultimo = hoje.month if ano == hoje.year else 12
        for mes in range(ultimo, 0, -1):
            recente = ano == hoje.year and mes >= hoje.month - 1
            if ja_lido(a.saida, ano, mes) and not recente:
                continue
            pastas = MESES[mes - 1] if isinstance(MESES[mes - 1], list) else [MESES[mes - 1]]
            for nome in NOMES:
                n = nome.format(mm=f'{mes:02d}', ano=ano)
                destino = Path(a.saida) / str(ano) / 'pessoal' / n
                if destino.exists() and not recente:
                    continue
                for pasta in pastas:
                    b = baixar(BASE + urllib.parse.quote(f'PESSOAL/{ano}/{pasta}/{n}'))
                    time.sleep(0.2)
                    if b:
                        destino.parent.mkdir(parents=True, exist_ok=True)
                        destino.write_bytes(b)
                        print(f'  ✓ {ano}/{pasta}/{n}: {len(b)} bytes')
                        baixados += 1
                        break
    print(f'fim: {baixados} arquivo(s) baixado(s)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
