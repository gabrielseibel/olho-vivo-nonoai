#!/usr/bin/env python3
"""Prefeito, vice e vereadores eleitos em 2024, pelos dados abertos do TSE (Repositório de Dados Eleitorais):

  consulta_cand_2024.zip               candidaturas (nome, cargo, partido, situação no 1º turno)
  votacao_candidato_munzona_2024.zip   votos de cada candidato por município e zona
  bem_candidato_2024.zip               bens declarados por candidato

Endereço dos arquivos: https://cdn.tse.jus.br/estatistica/sead/odsele/<pasta>/<arquivo>.zip
O TSE bloqueia downloads vindos de servidores (GitHub, nuvem), por isso os arquivos são baixados uma vez num
computador comum e este script roda sobre eles. O resultado não muda até a próxima eleição municipal (2028).

Só entram dados de quem foi candidato a cargo público e que o próprio TSE publica: nome, nome de urna, partido,
cargo, votos, situação e o total de bens declarados. CPF, título de eleitor, e-mail, data de nascimento e afins
ficam de fora.

Uso: python3 scripts/eleitos_tse.py --zips PASTA_COM_OS_ZIPS [--saida ingest/cache/eleitos] [--municipio NOME --uf UF]
"""
import argparse, csv, io, json, re, sys, unicodedata, zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path

ANO = 2024
CARGOS = {'11': 'Prefeito', '12': 'Vice-prefeito', '13': 'Vereador'}
ELEITO = {'ELEITO', 'ELEITO POR QP', 'ELEITO POR MÉDIA', 'ELEITO POR MEDIA'}
SITUACAO = {'ELEITO': 'Eleito', 'ELEITO POR QP': 'Eleito pelo quociente partidário', 'ELEITO POR MÉDIA': 'Eleito pela média',
            'ELEITO POR MEDIA': 'Eleito pela média', 'SUPLENTE': 'Suplente', 'NÃO ELEITO': 'Não eleito', '2º TURNO': 'Segundo turno'}
FONTE = 'Tribunal Superior Eleitoral (TSE), Repositório de Dados Eleitorais: candidaturas, votação por município e bens declarados de 2024'


def sem_acento(s):
    return unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().upper().strip()


def do_config():
    t = Path('ingest/config.ts').read_text(encoding='utf-8')
    nome = re.search(r"nome:\s*'([^']+)'", t)[1]
    uf = re.search(r"uf:\s*'([A-Z]{2})'", t)[1]
    return nome, uf


def linhas(zips, prefixo, uf):
    """Linhas do CSV da UF dentro do zip (o TSE publica um CSV por UF e um _BRASIL; usa o da UF)."""
    arq = next((z for z in zips if z.name.startswith(prefixo)), None)
    if not arq:
        sys.exit(f'falta {prefixo}*.zip')
    with zipfile.ZipFile(arq) as z:
        nomes = [n for n in z.namelist() if n.lower().endswith(f'_{uf.lower()}.csv')]
        if not nomes:
            nomes = [n for n in z.namelist() if n.lower().endswith('_brasil.csv')]
        for n in nomes:
            with z.open(n) as f:
                yield from csv.DictReader(io.TextIOWrapper(f, encoding='latin-1', newline=''), delimiter=';')


def coligacao(v):
    """Nome da coligação, sem os marcadores do TSE e sem os caracteres que se perdem na conversão (travessão, acento)."""
    v = (v or '').strip()
    if v.upper() in ('', '#NULO', '#NULO#', 'PARTIDO ISOLADO', 'FEDERAÇÃO', 'FEDERACAO'):
        return ''
    return re.sub(r'\s+', ' ', v.replace('¿', '–').replace('´', '')).strip()


def numero(v):
    v = (v or '').strip().replace('.', '').replace(',', '.')
    try:
        return float(v)
    except ValueError:
        return 0.0


def nome_proprio(s):
    minus = {'da', 'de', 'do', 'das', 'dos', 'e'}
    p = [w.capitalize() if i == 0 or w.lower() not in minus else w.lower() for i, w in enumerate(s.strip().lower().split())]
    return ' '.join(p)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--zips', required=True)
    ap.add_argument('--saida', default='ingest/cache/eleitos')
    ap.add_argument('--municipio')
    ap.add_argument('--uf')
    a = ap.parse_args()
    nome, uf = (a.municipio, a.uf) if a.municipio else do_config()
    alvo = sem_acento(nome)
    zips = sorted(Path(a.zips).glob('*.zip'))

    cands, ue = {}, None
    for r in linhas(zips, 'consulta_cand', uf):
        if r['SG_UF'] != uf or sem_acento(r['NM_UE']) != alvo or r['CD_CARGO'] not in CARGOS or r['NR_TURNO'] != '1':
            continue
        ue = r['SG_UE']
        cands[r['SQ_CANDIDATO']] = {
            'sq': r['SQ_CANDIDATO'],
            'cargo': CARGOS[r['CD_CARGO']],
            'numero': r['NR_CANDIDATO'],
            'nome': nome_proprio(r['NM_CANDIDATO']),
            'nomeUrna': nome_proprio(r['NM_URNA_CANDIDATO']),
            'partido': r['SG_PARTIDO'],
            'coligacao': coligacao(r.get('NM_COLIGACAO')),
            # nos arquivos de 2024 a situação da candidatura vem como "#NE"; quem teve a candidatura negada ou
            # renunciou fica sem resultado no turno ("#NULO")
            'apto': r['DS_SITUACAO_CANDIDATURA'].upper() == 'APTO' or r['DS_SIT_TOT_TURNO'] not in ('#NULO', '#NULO#', ''),
            'situacao': r['DS_SIT_TOT_TURNO'],
        }
    if not cands:
        sys.exit(f'nenhuma candidatura de {nome}/{uf} em {ANO}')

    votos = defaultdict(int)
    for r in linhas(zips, 'votacao_candidato_munzona', uf):
        if r['SG_UF'] == uf and r['SG_UE'] == ue and r['NR_TURNO'] == '1' and r['SQ_CANDIDATO'] in cands:
            votos[r['SQ_CANDIDATO']] += int(numero(r['QT_VOTOS_NOMINAIS']))
            sit = r.get('DS_SIT_TOT_TURNO')
            if sit and sit not in ('#NULO#', '#NULO'):
                cands[r['SQ_CANDIDATO']]['situacao'] = sit

    bens = defaultdict(float)
    tem_bens = set()
    for r in linhas(zips, 'bem_candidato', uf):
        if r['SG_UF'] == uf and r['SG_UE'] == ue and r['SQ_CANDIDATO'] in cands:
            bens[r['SQ_CANDIDATO']] += numero(r['VR_BEM_CANDIDATO'])
            tem_bens.add(r['SQ_CANDIDATO'])

    def pessoa(c, total=None):
        v = votos.get(c['sq'], 0)
        p = {
            'nome': c['nome'], 'nomeUrna': c['nomeUrna'], 'partido': c['partido'], 'numero': c['numero'],
            'votos': v, 'eleito': c['situacao'].upper() in ELEITO,
            'situacao': SITUACAO.get(c['situacao'].upper(), c['situacao'].capitalize() if c['situacao'] not in ('#NULO#', '#NULO') else ''),
            'bens': round(bens[c['sq']], 2) if c['sq'] in tem_bens else 0,
        }
        if total:
            p['pct'] = round(100 * v / total, 2)
        return p

    pref = [c for c in cands.values() if c['cargo'] == 'Prefeito' and c['apto']]
    total_pref = sum(votos.get(c['sq'], 0) for c in pref) or None
    prefeitos = sorted((pessoa(c, total_pref) for c in pref), key=lambda p: -p['votos'])
    vices = {c['numero']: c for c in cands.values() if c['cargo'] == 'Vice-prefeito' and c['apto']}
    for p in prefeitos:
        v = vices.get(p['numero'])
        p['vice'] = {'nome': v['nome'], 'nomeUrna': v['nomeUrna'], 'partido': v['partido'],
                     'bens': round(bens[v['sq']], 2) if v['sq'] in tem_bens else 0} if v else None
        c = next(x for x in pref if x['numero'] == p['numero'])
        p['coligacao'] = c['coligacao']
    ver = [pessoa(c) for c in cands.values() if c['cargo'] == 'Vereador' and c['apto']]
    eleitos = sorted((v for v in ver if v['eleito']), key=lambda p: -p['votos'])
    por_partido = defaultdict(int)
    for v in eleitos:
        por_partido[v['partido']] += 1

    d = {
        'ano': ANO, 'municipio': nome, 'uf': uf, 'codigoTse': ue, 'fonte': FONTE, 'baixadoEm': date.today().isoformat(),
        'prefeitos': prefeitos,
        'vereadores': eleitos,
        'vereadoresPorPartido': sorted(por_partido.items(), key=lambda kv: (-kv[1], kv[0])),
        'candidatosVereador': len(ver),
    }
    out = Path(a.saida)
    out.mkdir(parents=True, exist_ok=True)
    (out / f'{ANO}.json').write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
    el = next((p for p in prefeitos if p['eleito']), None)
    print(f'{nome}/{uf} (TSE {ue}): prefeito eleito {el["nomeUrna"] + " (" + el["partido"] + ")" if el else "—"}; '
          f'{len(prefeitos)} candidatos a prefeito; {len(eleitos)} vereadores eleitos de {len(ver)} candidatos')


if __name__ == '__main__':
    main()
