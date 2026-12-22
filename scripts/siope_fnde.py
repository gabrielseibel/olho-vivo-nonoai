#!/usr/bin/env python3
"""Indicadores de educação que a prefeitura declara ao SIOPE (FNDE/MEC): percentual dos impostos aplicado em
educação (mínimo de 25%), FUNDEB nos salários dos profissionais (mínimo de 70%) e quanto se investe por aluno.

API de dados abertos do FNDE (OData): https://www.fnde.gov.br/olinda-ide/servico/DADOS_ABERTOS_SIOPE/versao/v1/odata/
Grava ingest/cache/siope/AAAA.json com o último período declarado do ano (6 = ano inteiro).
Uso: python3 scripts/siope_fnde.py --anos 2024 2025 2026
"""
import argparse, json, re, sys, time, urllib.parse, urllib.request
from datetime import date
from pathlib import Path

API = 'https://www.fnde.gov.br/olinda-ide/servico/DADOS_ABERTOS_SIOPE/versao/v1/odata'
FONTE = 'SIOPE, Sistema de Informações sobre Orçamentos Públicos em Educação (FNDE/MEC), dados declarados pela prefeitura'


def do_config():
    t = Path('ingest/config.ts').read_text(encoding='utf-8')
    return re.search(r"nome:\s*'([^']+)'", t)[1], re.search(r"uf:\s*'([A-Z]{2})'", t)[1]


def indicadores(ano, periodo, uf, nome):
    filtro = urllib.parse.quote(f"NOM_MUNI eq '{nome}'")
    u = (f"{API}/Indicadores_Siope(Ano_Consulta=@Ano_Consulta,Num_Peri=@Num_Peri,Sig_UF=@Sig_UF)"
         f"?@Ano_Consulta={ano}&@Num_Peri={periodo}&@Sig_UF='{uf}'&$filter={filtro}&$format=json")
    for t in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'Accept': 'application/json'}), timeout=60) as r:
                return [x for x in json.load(r).get('value', []) if x.get('TIPO', 'Municipal') == 'Municipal']
        except Exception as e:
            if t == 1:
                raise
            print(f'   {ano}/{periodo}: {e}; tentando de novo', flush=True)
            time.sleep(5 * (t + 1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--anos', nargs='+', type=int, default=[date.today().year - 1, date.today().year])
    ap.add_argument('--saida', default='ingest/cache/siope')
    ap.add_argument('--municipio')
    ap.add_argument('--uf')
    a = ap.parse_args()
    nome, uf = (a.municipio, a.uf) if a.municipio else do_config()
    out = Path(a.saida)
    out.mkdir(parents=True, exist_ok=True)
    for ano in a.anos:
        achado = None
        try:
            # ano fechado: só o período 6; ano corrente: do mais recente para trás
            for per in ([6] if ano < date.today().year else range(6, 0, -1)):
                v = indicadores(ano, per, uf, nome)
                if v:
                    achado = (per, v)
                    break
        except Exception as e:
            print(f'{ano}: SIOPE não respondeu ({e}); fica o que já foi baixado')
            continue
        if not achado:
            print(f'{ano}: nada declarado ao SIOPE ainda')
            continue
        per, v = achado
        d = {'versao': 1, 'ano': ano, 'periodo': per, 'fonte': FONTE, 'baixadoEm': date.today().isoformat(),
             'indicadores': [{'codigo': x['COD_EXIB'], 'nome': x['NOM_INDI'], 'valor': float(x['VAL_INDI'])} for x in v]}
        (out / f'{ano}.json').write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
        mde = next((x['valor'] for x in d['indicadores'] if x['codigo'] == '1.1'), None)
        print(f'{ano}: período {per}, {len(v)} indicadores; educação {mde}% dos impostos')


if __name__ == '__main__':
    main()
