#!/usr/bin/env python3
"""Quem mandou emendas para a cidade e como votou: dados abertos da Câmara dos Deputados e do Senado Federal.

Lê os autores em ingest/cache/emendas/emendas.json (scripts/emendas_cgu.py) e, para cada ano pedido:
  - identifica deputados federais (API da Câmara, legislatura atual) e senadores (API do Senado), com partido e UF;
  - baixa os arquivos anuais de votações da Câmara (votacoes-AAAA.csv, votacoesVotos-AAAA.csv, votacoesObjetos-AAAA.csv)
    e conta, para cada deputado, de quantas votações nominais do Plenário participou e quais foram os últimos votos.
Só fatos: quantas votações, como votou e o que estava em votação. Nenhuma nota ou juízo.

Grava ingest/cache/camara/AAAA.json. Uso: python3 scripts/camara_votacoes.py --anos 2025 2026
"""
import argparse, csv, io, json, re, sys, time, unicodedata, urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path

CAMARA = 'https://dadosabertos.camara.leg.br'
SENADO = 'https://legis.senado.leg.br/dadosabertos/senador/lista/atual.json'
H = {'Accept': 'application/json', 'User-Agent': 'olho-vivo (projeto civico; github.com/gabrielseibel)'}
FONTE = 'Câmara dos Deputados (dados abertos: deputados e votações do Plenário) e Senado Federal (senadores em exercício)'
ULTIMOS = 5


def chave(s):
    return re.sub(r'[^A-Z ]', '', unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().upper()).strip()


def baixar(u, timeout=300):
    for t in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=timeout) as r:
                return r.read()
        except Exception as e:
            if t == 4:
                raise
            print(f'   {u}: {e}; tentando de novo', flush=True)
            time.sleep(20 * (t + 1))


def csv_camara(tipo, ano):
    t = time.time()
    b = baixar(f'{CAMARA}/arquivos/{tipo}/csv/{tipo}-{ano}.csv')
    print(f'   {tipo}-{ano}.csv: {len(b) / 1e6:.1f} MB em {time.time() - t:.0f}s', flush=True)
    return csv.DictReader(io.StringIO(b.decode('utf-8-sig')), delimiter=';')


def deputados():
    """Todos os deputados que exerceram mandato na legislatura atual (o nome parlamentar é o que aparece nas emendas)."""
    leg = json.loads(baixar(f'{CAMARA}/api/v2/legislaturas?ordem=DESC&ordenarPor=id&itens=1'))['dados'][0]['id']
    out = {}
    for pagina in range(1, 10):
        d = json.loads(baixar(f'{CAMARA}/api/v2/deputados?idLegislatura={leg}&itens=100&pagina={pagina}&ordem=ASC&ordenarPor=nome'))
        for x in d['dados']:
            out.setdefault(chave(x['nome']), {'id': x['id'], 'nome': x['nome'], 'partido': x['siglaPartido'], 'uf': x['siglaUf']})
        if not any(l['rel'] == 'next' for l in d.get('links', [])):
            break
    return out


def senadores():
    d = json.loads(baixar(SENADO))
    out = {}
    for p in d['ListaParlamentarEmExercicio']['Parlamentares']['Parlamentar']:
        i = p['IdentificacaoParlamentar']
        out[chave(i['NomeParlamentar'])] = {'id': i['CodigoParlamentar'], 'nome': i['NomeParlamentar'],
                                            'partido': i.get('SiglaPartidoParlamentar', ''), 'uf': i.get('UfParlamentar', '')}
    return out


def resumir_proposicao(o):
    if not o:
        return ''
    sig = f"{o['proposicao_siglaTipo']} {o['proposicao_numero']}/{o['proposicao_ano']}".strip()
    em = re.sub(r'\s+', ' ', o.get('proposicao_ementa') or '').strip()
    if len(em) > 220:
        em = em[:217].rsplit(' ', 1)[0] + '…'
    return f'{sig}: {em}' if em else sig


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--anos', nargs='+', type=int, default=[date.today().year - 1, date.today().year])
    ap.add_argument('--emendas', default='ingest/cache/emendas/emendas.json')
    ap.add_argument('--saida', default='ingest/cache/camara')
    a = ap.parse_args()
    autores = set()
    for arq in a.emendas.split(','):
        em = json.loads(Path(arq).read_text(encoding='utf-8'))
        autores |= {x['autor'] for x in em['recebimentos']}
    autores = sorted(autores)
    try:
        sens = senadores()
    except Exception as e:
        print(f'   Senado indisponível ({e})', flush=True)
        sens = {}
    try:
        deps = deputados()
    except Exception as e:
        print(f'   API de deputados indisponível ({e}); usando os nomes dos arquivos de votos', flush=True)
        deps = {}
        for ano in sorted(a.anos, reverse=True):
            try:
                for r in csv_camara('votacoesVotos', ano):
                    deps.setdefault(chave(r['deputado_nome']), {'id': int(r['deputado_id']), 'nome': r['deputado_nome'],
                                                                'partido': r['deputado_siglaPartido'], 'uf': r['deputado_siglaUf']})
                break
            except Exception as e2:
                print(f'   votos de {ano} indisponíveis ({e2})', flush=True)
    ident = {}
    for au in autores:
        k = chave(au)
        if k in deps:
            ident[au] = {'cargo': 'deputado', **deps[k]}
        elif k in sens:
            ident[au] = {'cargo': 'senador', **sens[k]}
    print(f'{len(autores)} autores; {sum(1 for v in ident.values() if v["cargo"] == "deputado")} deputados e '
          f'{sum(1 for v in ident.values() if v["cargo"] == "senador")} senadores identificados', flush=True)
    ids = {str(v['id']): au for au, v in ident.items() if v['cargo'] == 'deputado'}

    out_dir = Path(a.saida)
    out_dir.mkdir(parents=True, exist_ok=True)
    for ano in a.anos:
        try:
            plen = {r['id']: r for r in csv_camara('votacoes', ano) if r['siglaOrgao'] == 'PLEN'}
            # a proposição principal em votação (projeto, PEC, MP); se não houver, o primeiro objeto da votação
            objetos, outros = {}, {}
            for r in csv_camara('votacoesObjetos', ano):
                v = r['idVotacao']
                if v not in plen:
                    continue
                if r['proposicao_siglaTipo'] in ('PL', 'PLP', 'PEC', 'MPV', 'PDL', 'PLV', 'PRC'):
                    objetos.setdefault(v, r)
                elif r['proposicao_ementa']:
                    outros.setdefault(v, r)
            for v, r in outros.items():
                objetos.setdefault(v, r)
            nominais = set()
            votos = defaultdict(list)
            for r in csv_camara('votacoesVotos', ano):
                v = r['idVotacao']
                if v not in plen:
                    continue
                nominais.add(v)
                if r['deputado_id'] in ids:
                    votos[r['deputado_id']].append((r['dataHoraVoto'] or plen[v]['dataHoraRegistro'], v, r['voto']))
        except Exception as e:
            print(f'{ano}: votações da Câmara indisponíveis ({e})', flush=True)
            plen, nominais, votos, objetos = {}, set(), {}, {}
        res = {}
        for au, v in ident.items():
            item = {'cargo': v['cargo'], 'id': v['id'], 'nome': v['nome'], 'partido': v['partido'], 'uf': v['uf']}
            if v['cargo'] == 'deputado' and nominais:
                vs = sorted(votos.get(str(v['id']), []), reverse=True)
                item['votou'] = len({x[1] for x in vs})
                item['ultimos'] = [{
                    'data': x[0][:10], 'voto': x[2], 'votacao': plen[x[1]]['descricao'][:240],
                    'proposicao': resumir_proposicao(objetos.get(x[1])),
                } for x in vs[:ULTIMOS]]
            res[au] = item
        arq = out_dir / f'{ano}.json'
        if not nominais and arq.exists():
            print(f'{ano}: sem votações novas; mantido o arquivo anterior', flush=True)
            continue
        d = {'versao': 1, 'ano': ano, 'fonte': FONTE, 'baixadoEm': date.today().isoformat(),
             'votacoesPlenario': len(nominais), 'parlamentares': res}
        arq.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
        print(f'{ano}: {len(nominais)} votações nominais no Plenário; '
              + '; '.join(f"{x['nome']} {x.get('votou', '—')}" for x in res.values() if x['cargo'] == 'deputado'), flush=True)


if __name__ == '__main__':
    main()
