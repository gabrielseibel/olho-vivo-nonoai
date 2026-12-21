#!/usr/bin/env python3
"""Receitas da prefeitura mês a mês, pela Matriz de Saldos Contábeis (MSC) que o município entrega ao
Tesouro Nacional (Siconfi). Fonte pública e igual para todas as cidades:
https://apidatalake.tesouro.gov.br/ords/siconfi/tt/msc_orcamentaria

Grava ingest/cache/receitas/AAAA-MM.json com a receita realizada de janeiro até o mês (saldo acumulado),
por natureza de receita (contas 6.2.1.2), e as deduções (contas 6.2.1.3, como a parte retida para o FUNDEB).
O valor do mês sai da diferença entre dois meses seguidos. Usa o saldo acumulado porque nem toda prefeitura
preenche certo a movimentação do mês (em Nonoai, 2024 e 2025 vieram acumulados nesse campo).
Meses que o município ainda não entregou ficam de fora e são buscados de novo na próxima rodada.

Uso: python3 scripts/receitas_siconfi.py --anos 2024 2025 2026
"""
import argparse, json, re, sys, time, urllib.parse, urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

API = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/msc_orcamentaria'
DIR = Path('ingest/cache/receitas')
VERSAO = 2


def ibge_do_config():
    m = re.search(r"ibge:\s*'(\d{7})'", Path('ingest/config.ts').read_text(encoding='utf-8'))
    if not m:
        sys.exit('código IBGE não encontrado em ingest/config.ts')
    return int(m[1])


def baixar(ibge, ano, mes):
    itens, off = [], 0
    while True:
        q = urllib.parse.urlencode({'id_ente': ibge, 'an_referencia': ano, 'me_referencia': mes, 'co_tipo_matriz': 'MSCC',
                                    'classe_conta': 6, 'id_tv': 'ending_balance', 'offset': off})
        for tentativa in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(f'{API}?{q}', headers={'Accept': 'application/json'}), timeout=90) as r:
                    d = json.load(r)
                break
            except Exception as e:
                if tentativa == 3:
                    raise
                print(f'   {ano}-{mes:02d}: {e}; tentando de novo', flush=True)
                time.sleep(5 * (tentativa + 1))
        itens += d.get('items', [])
        if not d.get('hasMore'):
            return itens
        off += d.get('limit', 5000)


def resumir(itens):
    """{natureza: [realizada, deducoes]} acumulados no ano, com o sinal contábil já aplicado."""
    nat = defaultdict(lambda: [0.0, 0.0])
    for x in itens:
        conta, n = str(x.get('conta_contabil') or ''), str(x.get('natureza_receita') or '')
        if not n:
            continue
        v = float(x.get('valor') or 0)
        if conta.startswith('6212'):  # receita realizada: saldo credor
            nat[n][0] += v if x.get('natureza_conta') == 'C' else -v
        elif conta.startswith('6213'):  # deduções da receita: saldo devedor
            nat[n][1] += v if x.get('natureza_conta') == 'D' else -v
    return {k: [round(a, 2), round(b, 2)] for k, (a, b) in sorted(nat.items()) if abs(a) >= 0.005 or abs(b) >= 0.005}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--anos', nargs='+', type=int, default=[date.today().year])
    ap.add_argument('--refazer', type=int, default=3, help='meses mais recentes já gravados que são buscados de novo (retificações)')
    a = ap.parse_args()
    ibge = ibge_do_config()
    DIR.mkdir(parents=True, exist_ok=True)
    hoje = date.today()
    recentes = {(hoje.year * 12 + hoje.month - 1 - i) for i in range(1, a.refazer + 2)}
    for ano in a.anos:
        for mes in range(1, 13):
            if (ano, mes) >= (hoje.year, hoje.month):
                break
            arq = DIR / f'{ano}-{mes:02d}.json'
            if arq.exists() and (ano * 12 + mes - 1) not in recentes:
                velho = json.loads(arq.read_text(encoding='utf-8'))
                if velho.get('versao') == VERSAO:
                    continue
            itens = baixar(ibge, ano, mes)
            nat = resumir(itens)
            if not nat:
                print(f'{ano}-{mes:02d}: ainda não entregue ao Tesouro')
                continue
            total = sum(v[0] for k, v in nat.items() if not k.startswith(('7', '8')))
            ded = sum(v[1] for v in nat.values())
            arq.write_text(json.dumps({'versao': VERSAO, 'acumulado': True, 'ibge': ibge, 'ano': ano, 'mes': mes, 'fonte': API,
                                       'naturezas': nat}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            print(f'{ano}-{mes:02d}: {len(nat)} naturezas, acumulado no ano R$ {total:,.2f}, deduções R$ {ded:,.2f}', flush=True)


if __name__ == '__main__':
    main()
