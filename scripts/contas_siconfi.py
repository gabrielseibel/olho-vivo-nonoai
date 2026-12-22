#!/usr/bin/env python3
"""Contas da prefeitura pelos relatórios fiscais que o município entrega ao Tesouro Nacional (Siconfi):

- RREO (Relatório Resumido da Execução Orçamentária), a cada dois meses: quanto foi arrecadado e gasto,
  gasto por área (saúde, educação…), investimentos em obras e equipamentos e, no demonstrativo simplificado
  (Anexo 14), os percentuais mínimos aplicados em saúde (15%) e educação (25%).
- RGF (Relatório de Gestão Fiscal), a cada quatro ou seis meses: gasto com pessoal em relação à receita
  corrente líquida, com os limites da Lei de Responsabilidade Fiscal (54% para a prefeitura).

Fonte pública e igual para todas as cidades: https://apidatalake.tesouro.gov.br/ords/siconfi/tt/
Municípios com menos de 50 mil habitantes podem entregar a versão "Simplificado" dos relatórios; o script
tenta as duas.

Grava ingest/cache/contas/AAAA.json com só as linhas usadas pelo site. Anos já fechados (último bimestre
e último período do RGF entregues) não são baixados de novo, a não ser com --tudo.

Uso: python3 scripts/contas_siconfi.py --anos 2024 2025 2026
"""
import argparse, json, re, sys, time, urllib.parse, urllib.request
from datetime import date
from pathlib import Path

API = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt'
DIR = Path('ingest/cache/contas')
VERSAO = 2


def ibge_do_config():
    m = re.search(r"ibge:\s*'(\d{7})'", Path('ingest/config.ts').read_text(encoding='utf-8'))
    if not m:
        sys.exit('código IBGE não encontrado em ingest/config.ts')
    return int(m[1])


def consultar(caminho, **q):
    itens, off = [], 0
    while True:
        u = f'{API}/{caminho}?{urllib.parse.urlencode({**q, "offset": off})}'
        for tentativa in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(u, headers={'Accept': 'application/json'}), timeout=120) as r:
                    d = json.load(r)
                break
            except Exception as e:
                if tentativa == 3:
                    raise
                print(f'   {caminho} {q}: {e}; tentando de novo', flush=True)
                time.sleep(5 * (tentativa + 1))
        itens += d.get('items', [])
        if not d.get('hasMore'):
            return itens
        off += d.get('limit', 5000)


def linha(x):
    return [x.get('anexo'), x.get('cod_conta'), (x.get('conta') or '').strip(), (x.get('coluna') or '').strip(), x.get('valor')]


def ate_o_bimestre(coluna):
    c = coluna.upper()
    return 'ATÉ O BIMESTRE' in c and ('EMPENHADAS' in c or 'LIQUIDADAS' in c or 'PAGAS' in c)


def baixar_rreo(ibge, ano):
    """Último bimestre entregue: anexos 01 (por tipo de despesa), 02 (por área) e 14 (demonstrativo simplificado)."""
    for tipo in ('RREO', 'RREO Simplificado'):
        for bim in range(6, 0, -1):
            a14 = consultar('rreo', an_exercicio=ano, nr_periodo=bim, co_tipo_demonstrativo=tipo, no_anexo='RREO-Anexo 14', id_ente=ibge)
            if not a14:
                continue
            a01 = consultar('rreo', an_exercicio=ano, nr_periodo=bim, co_tipo_demonstrativo=tipo, no_anexo='RREO-Anexo 01', id_ente=ibge)
            a02 = consultar('rreo', an_exercicio=ano, nr_periodo=bim, co_tipo_demonstrativo=tipo, no_anexo='RREO-Anexo 02', id_ente=ibge)
            linhas = [linha(x) for x in a14]
            # despesas até o bimestre e receitas realizadas até o bimestre (com as intraorçamentárias, para poder tirá-las)
            linhas += [linha(x) for x in a01 if ate_o_bimestre(x.get('coluna') or '')
                       or ((x.get('coluna') or '').startswith('Até o Bimestre') and 'Receita' in (x.get('cod_conta') or ''))]
            linhas += [linha(x) for x in a02 if x.get('cod_conta') == 'RREO2TotalDespesas' and ate_o_bimestre(x.get('coluna') or '')]
            return {'tipo': tipo, 'bimestre': bim, 'linhas': linhas}
        # o tipo certo é o que tem algum bimestre; se nenhum tem, tenta o outro
    return None


def baixar_rgf(ibge, ano):
    """Último período entregue do RGF do Poder Executivo: anexo 01 (despesa com pessoal), sem as colunas mês a mês."""
    for tipo, per, ultimo in (('RGF', 'Q', 3), ('RGF Simplificado', 'S', 2), ('RGF', 'S', 2), ('RGF Simplificado', 'Q', 3)):
        for n in range(ultimo, 0, -1):
            it = consultar('rgf', an_exercicio=ano, in_periodicidade=per, nr_periodo=n, co_tipo_demonstrativo=tipo,
                           no_anexo='RGF-Anexo 01', co_esfera='M', co_poder='E', id_ente=ibge)
            if it:
                return {'tipo': tipo, 'periodicidade': per, 'periodo': n, 'ultimo': ultimo,
                        'linhas': [linha(x) for x in it if not (x.get('coluna') or '').startswith('<MR')]}
    return None


def fechado(d):
    return bool(d and d.get('versao') == VERSAO and (d.get('rreo') or {}).get('bimestre') == 6
                and d.get('rgf') and d['rgf']['periodo'] == d['rgf']['ultimo'])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--anos', nargs='+', type=int, default=[date.today().year - 1, date.today().year])
    ap.add_argument('--ibge', type=int, default=None)
    ap.add_argument('--dir', default=str(DIR))
    ap.add_argument('--tudo', action='store_true', help='baixa de novo até os anos já fechados')
    a = ap.parse_args()
    ibge = a.ibge or ibge_do_config()
    pasta = Path(a.dir)
    pasta.mkdir(parents=True, exist_ok=True)
    for ano in a.anos:
        arq = pasta / f'{ano}.json'
        antes = json.loads(arq.read_text(encoding='utf-8')) if arq.exists() else None
        if fechado(antes) and not a.tudo:
            print(f'{ano}: já fechado (bimestre 6 e RGF final), mantido')
            continue
        rreo, rgf = baixar_rreo(ibge, ano), baixar_rgf(ibge, ano)
        if not rreo and not rgf:
            print(f'{ano}: nenhum relatório no Tesouro ainda')
            continue
        d = {'versao': VERSAO, 'ibge': ibge, 'ano': ano, 'baixadoEm': date.today().isoformat(),
             'fonte': 'Tesouro Nacional (Siconfi): RREO e RGF entregues pela prefeitura', 'rreo': rreo, 'rgf': rgf}
        arq.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print(f'{ano}: RREO {rreo["tipo"] + " bimestre " + str(rreo["bimestre"]) if rreo else "—"} ({len(rreo["linhas"]) if rreo else 0} linhas); '
              f'RGF {rgf["tipo"] + " " + rgf["periodicidade"] + str(rgf["periodo"]) if rgf else "—"}', flush=True)


if __name__ == '__main__':
    main()
