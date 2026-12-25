#!/usr/bin/env python3
"""Emendas parlamentares que chegaram à cidade, pelo download de dados do Portal da Transparência (CGU).

O arquivo único (https://portaldatransparencia.gov.br/download-de-dados/emendas-parlamentares/UNICO, ~50 MB,
atualizado todo dia) traz, entre outros:
  EmendasParlamentares_PorFavorecido.csv    quanto cada favorecido recebeu de cada emenda, mês a mês
  EmendasParlamentares.csv                  a emenda: autor, tipo, área (função), ação do orçamento
  EmendasParlamentares_Convenios.csv        objeto dos convênios
  EmendasParlamentares_Parcerias.csv        objeto das parcerias (fundo a fundo, Transferegov)
  EmendasParlamentares_PlanodeTrabalhoTransferenciasEspeciais.csv   em que a "emenda Pix" vai ser usada

Entram os favorecidos com sede na cidade que são órgãos públicos ou entidades sem fins lucrativos (prefeitura, fundos
municipais, hospital, associações). Ficam de fora empresas e pessoas físicas: nesses casos o dinheiro é pagamento de
um órgão federal a um fornecedor que tem sede na cidade, e não verba que chegou à cidade.

Grava ingest/cache/emendas/emendas.json. Uso: python3 scripts/emendas_cgu.py [--zip ARQUIVO_JA_BAIXADO]
"""
import argparse, csv, io, json, re, shutil, sys, tempfile, unicodedata, urllib.request, zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path

URL = 'https://portaldatransparencia.gov.br/download-de-dados/emendas-parlamentares/UNICO'
SAIDA = Path('ingest/cache/emendas/emendas.json')
FONTE = 'Portal da Transparência do Governo Federal (CGU): emendas parlamentares, favorecidos, convênios, parcerias e planos de trabalho'


def sem_acento(s):
    return unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().upper().strip()


def do_config():
    t = Path('ingest/config.ts').read_text(encoding='utf-8')
    return re.search(r"nome:\s*'([^']+)'", t)[1], re.search(r"uf:\s*'([A-Z]{2})'", t)[1]


def valor(v):
    v = (v or '').strip().replace('.', '').replace(',', '.')
    try:
        return round(float(v), 2)
    except ValueError:
        return 0.0


def linhas(z, nome):
    with z.open(nome) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding='latin-1', newline=''), delimiter=';')


def texto(s):
    """Texto do governo em maiúsculas vira frase com só a primeira letra maiúscula."""
    s = re.sub(r'\s+', ' ', (s or '').strip()).strip(' .-')
    if not s or s.upper() in ('SEM INFORMAÇÃO', 'SEM INFORMACAO', 'S/I'):
        return ''
    if s.isupper():
        s = s.lower()
    return s[0].upper() + s[1:]


def nome_entidade(s):
    """Nome de órgão ou entidade com iniciais maiúsculas ("Fundo Municipal de Saude de Gaurama"), UF no fim em maiúsculas."""
    s = re.sub(r'\s+', ' ', (s or '').strip())
    minus = {'da', 'de', 'do', 'das', 'dos', 'e', 'a', 'o'}
    p = [w.upper() if len(w) == 2 and w.isalpha() and i == len(s.split()) - 1 else
         (w.capitalize() if i == 0 or w.lower() not in minus else w.lower()) for i, w in enumerate(s.lower().split())]
    return ' '.join(p)


EMPRESA = re.compile(r'sociedade (empres|an[oô]nima|simples)|empres[aá]ri|eireli|empresa individual|microempreendedor|limitada', re.I)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--zip')
    ap.add_argument('--saida', default=str(SAIDA))
    ap.add_argument('--municipio')
    ap.add_argument('--uf')
    a = ap.parse_args()
    nome, uf = (a.municipio, a.uf) if a.municipio else do_config()
    alvo = sem_acento(nome)

    tmp = None
    if a.zip:
        caminho = a.zip
    else:
        tmp = tempfile.NamedTemporaryFile(suffix='.zip', delete=False)
        req = urllib.request.Request(URL, headers={'User-Agent': 'olho-vivo (projeto civico; github.com/gabrielseibel)'})
        with urllib.request.urlopen(req, timeout=600) as r:
            shutil.copyfileobj(r, tmp)
        tmp.close()
        caminho = tmp.name
    z = zipfile.ZipFile(caminho)

    # 1) quanto chegou a cada favorecido da cidade
    receb, fora = [], defaultdict(float)
    for r in linhas(z, 'EmendasParlamentares_PorFavorecido.csv'):
        if sem_acento(r['Município Favorecido']) != alvo or r['UF Favorecido'].strip() != uf:
            continue
        pf = 'FISICA' in sem_acento(r['Tipo Favorecido'])
        if pf or EMPRESA.search(r['Natureza Jurídica'] or ''):
            fora['pessoa física' if pf else 'empresas'] += valor(r['Valor Recebido'])
            continue
        am = r['Ano/Mês'].strip()
        receb.append({
            'emenda': r['Código da Emenda'].strip(),
            'autor': r['Nome do Autor da Emenda'].strip(),
            'tipo': r['Tipo de Emenda'].strip(),
            'mes': f'{am[:4]}-{am[4:6]}' if len(am) == 6 else am,
            'favorecido': nome_entidade(r['Favorecido']),
            'cnpj': re.sub(r'\D', '', r['Código do Favorecido']),
            'natureza': texto(r['Natureza Jurídica']),
            'valor': valor(r['Valor Recebido']),
        })
    codigos = {x['emenda'] for x in receb}
    cnpjs = {x['cnpj'] for x in receb if x['cnpj']}

    # 2) o que é cada emenda (área e ação do orçamento)
    emendas = {}
    for r in linhas(z, 'EmendasParlamentares.csv'):
        c = r['Código da Emenda'].strip()
        if c in codigos and c not in emendas:
            emendas[c] = {
                'ano': int(r['Ano da Emenda']) if r['Ano da Emenda'].strip().isdigit() else None,
                'area': texto(r['Nome Função']),
                'acao': texto(r['Nome Ação']),
                'objetos': [],
            }

    # 3) para que é o dinheiro: objeto do convênio, da parceria ou do plano de trabalho da emenda Pix
    def objeto(c, s):
        s = texto(s)
        if c in emendas and s and s not in emendas[c]['objetos'] and len(emendas[c]['objetos']) < 3:
            emendas[c]['objetos'].append(s[:240])

    for r in linhas(z, 'EmendasParlamentares_Convenios.csv'):
        c = r['Código da Emenda'].strip()
        if c in emendas and (alvo in sem_acento(r['Convenente']) or sem_acento(r['Localidade do gasto']).startswith(alvo + ' ')):
            objeto(c, r['Objeto Convênio'])
    for r in linhas(z, 'EmendasParlamentares_Parcerias.csv'):
        c = r['Emenda Parlamentar'].strip()
        if c in emendas and (re.sub(r'\D', '', r['CNPJ Beneficiário (Ente Recebedor)']) in cnpjs or sem_acento(r['Município']) == alvo):
            objeto(c, r['Objeto'])
    for r in linhas(z, 'EmendasParlamentares_PlanodeTrabalhoTransferenciasEspeciais.csv'):
        c = r['Emenda Parlamentar'].strip()
        if c in emendas and (re.sub(r'\D', '', r['CNPJ do Beneficiário']) in cnpjs or alvo in sem_acento(r['Beneficiário'])):
            objeto(c, r['Detalhamento do Objeto'])

    if tmp:
        Path(tmp.name).unlink(missing_ok=True)
    receb.sort(key=lambda x: (x['mes'], x['valor']), reverse=True)
    out = Path(a.saida)
    out.parent.mkdir(parents=True, exist_ok=True)
    d = {'versao': 1, 'municipio': nome, 'uf': uf, 'fonte': FONTE, 'baixadoEm': date.today().isoformat(),
         'recebimentos': receb, 'emendas': emendas}
    out.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    anos = defaultdict(float)
    for x in receb:
        anos[x['mes'][:4]] += x['valor']
    if fora:
        print('fora (pagamentos a fornecedores, não verba para a cidade): ' + ', '.join(f'{k} R$ {v:,.0f}' for k, v in fora.items()))
    print(f'{nome}/{uf}: {len(receb)} recebimentos de {len(codigos)} emendas; por ano: '
          + ', '.join(f'{k} R$ {v:,.0f}' for k, v in sorted(anos.items())))
    if not receb:
        sys.exit('nenhum recebimento encontrado: confira o nome da cidade')


if __name__ == '__main__':
    main()
