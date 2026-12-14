#!/usr/bin/env python3
"""Diagnóstico 2: página de servidores da Câmara (HTML) e PDFs PLANILHA_* da Câmara."""
import re, urllib.parse, urllib.request, http.cookiejar
from pathlib import Path
from bs4 import BeautifulSoup
B = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/'
UA = {'User-Agent': 'Mozilla/5.0 OlhoVivoNonoai'}
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
CPF = re.compile(r'\b(\d{3})[.\s]?(\d{3})[.\s]?(\d{3})-?(\d{2})\b')
masc = lambda t: CPF.sub(lambda m: f'***.{m.group(2)}.{m.group(3)}-**', t)
def get(u, corpo=None):
    try:
        with op.open(urllib.request.Request(u, corpo, {**UA, **({'Content-Type': 'application/x-www-form-urlencoded'} if corpo else {})}), timeout=90) as r:
            return r.status, r.read()
    except Exception as e:
        return getattr(e, 'code', 'ERRO'), b''
get(B + 'Inicio.aspx')
st, b = get(B + 'WebPessoal.aspx'); h = b.decode('utf-8', 'replace'); s = BeautifulSoup(h, 'html.parser')
print('WebPessoal', st, len(b))
main = s.find(id=re.compile('MainContent'))
print('texto:', masc(' '.join((main or s).get_text(' ', strip=True).split()))[:1500])
for g in s.find_all('table', id=re.compile('Grid', re.I)):
    hdr = [c.get_text(' ', strip=True) for c in g.find_all(['td', 'th'], class_=re.compile('dxgvHeader'))]
    rows = g.find_all('tr', id=re.compile(r'DXDataRow\d+$'))
    pg = g.find(class_=re.compile('dxp-summary'))
    if hdr or rows:
        print('GRADE', g.get('id'), hdr, len(rows), pg.get_text(strip=True) if pg else None)
        for r in rows[:4]: print('   ', masc(' | '.join(c.get_text(' ', strip=True)[:40] for c in r.find_all('td', recursive=False))))
print('selects:', [(x.get('name'), [o.get_text(strip=True) for o in x.find_all('option')][:5]) for x in s.find_all('select')])
print('botões:', [((i.get('name') or '')[-40:], i.get('value') or i.get('src')) for i in s.find_all('input') if i.get('type') in ('submit', 'image')][:15])
MESES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']
for ano, meses in [(2026, range(12, 6, -1)), (2025, [11, 12]), (2024, [11])]:
    for m in meses:
        for n in [f'PLANILHA_{m:02d}_{ano}.pdf', f'FOLHA_LEGISLATIVO_{m:02d}_{ano}.pdf']:
            st, b = get(B + urllib.parse.quote(f'PESSOAL/{ano}/{MESES[m-1]}/{n}'))
            if st == 200 and b[:4] == b'%PDF':
                d = Path(f'ingest/cache/sinsoft/{ano}/camara/pessoal'); d.mkdir(parents=True, exist_ok=True); (d / n).write_bytes(b)
                print('  ✓', ano, MESES[m-1], n, len(b))
