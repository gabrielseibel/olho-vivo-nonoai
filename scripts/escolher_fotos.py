#!/usr/bin/env python3
"""Grava as fotos ilustrativas escolhidas à mão (uma por tipo de produto).

Uso: python3 scripts/escolher_fotos.py <pasta-das-candidatas> id=n [id=n ...]
A pasta é a coleta/fotos da branch `coleta` (candidatos.json + <id>__<n>.jpg).
Saída: public/fotos/<id>.jpg (240 px, sem metadados) e ingest/fotos-escolhidas.json (créditos).
"""
import json, os, sys
from PIL import Image

pasta, escolhas = sys.argv[1], dict(a.split('=') for a in sys.argv[2:])
cand = json.load(open(f'{pasta}/candidatos.json', encoding='utf-8'))
nomes = {c['id']: c.get('nome') for c in json.load(open('ingest/fotos-categorias.json', encoding='utf-8')) if c['id']}
arq = 'ingest/fotos-escolhidas.json'
creditos = json.load(open(arq, encoding='utf-8')) if os.path.exists(arq) else {}
os.makedirs('public/fotos', exist_ok=True)
for id_, n in escolhas.items():
    op = next(o for o in cand[id_]['opcoes'] if o['n'] == int(n))
    im = Image.open(f'{pasta}/{id_}__{n}.jpg').convert('RGB')
    lado = min(im.size)  # recorte quadrado central: a miniatura é quadrada
    x, y = (im.width - lado) // 2, (im.height - lado) // 2
    im.crop((x, y, x + lado, y + lado)).resize((240, 240), Image.LANCZOS).save(f'public/fotos/{id_}.jpg', 'JPEG', quality=80, optimize=False, progressive=True)
    creditos[id_] = {'nome': nomes[id_], 'titulo': op['titulo'].removeprefix('File:'), 'autor': op['autor'], 'licenca': op['licenca'],
                     'licencaUrl': op['licencaUrl'], 'pagina': op['pagina']}
json.dump(dict(sorted(creditos.items())), open(arq, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(escolhas), 'gravadas;', len(creditos), 'no total')
