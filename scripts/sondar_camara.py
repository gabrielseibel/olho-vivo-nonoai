#!/usr/bin/env python3
"""Diagnóstico 3: paginação da grade de servidores da Câmara (callback DevExpress) e botões de exportar."""
import re, urllib.parse, urllib.request, http.cookiejar
from bs4 import BeautifulSoup
B = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/'
UA = {'User-Agent': 'Mozilla/5.0 OlhoVivoNonoai'}
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def req(pag, dados=None):
    corpo = urllib.parse.urlencode(dados).encode() if dados is not None else None
    h = {**UA, **({'Content-Type': 'application/x-www-form-urlencoded'} if corpo else {})}
    try:
        with op.open(urllib.request.Request(B + pag, corpo, h), timeout=90) as r:
            return r.status, r.read(), r.headers.get('Content-Type', ''), r.headers.get('Content-Disposition', '')
    except Exception as e:
        return getattr(e, 'code', 'ERRO'), b'', '', ''
def campos(html):
    s = BeautifulSoup(html, 'html.parser'); d = {}
    for el in s.find('form').find_all(['input', 'select', 'textarea']):
        n = el.get('name')
        if not n or el.get('type') in ('submit', 'button', 'image', 'reset', 'file', 'checkbox', 'radio'): continue
        if el.name == 'select':
            o = el.find('option', selected=True) or el.find('option'); d[n] = o.get('value', '') if o else ''
        else: d[n] = el.get('value', '')
    d['__EVENTTARGET'] = ''; d['__EVENTARGUMENT'] = ''
    return d
def nomes(t):
    return re.findall(r'DXDataRow\d+"[^>]*>\s*<td[^>]*>([^<]{3,40})<', t)[:3]
req('Inicio.aspx')
st, b, ct, cd = req('WebPessoal.aspx'); h = b.decode('utf-8', 'replace')
m = re.search(r"window\['MainContent_ASPxPageControl1_ASPxGridView1'\] = dxo;(.{0,900})", h, re.S)
print('cliente da grade:', re.sub(r'\s+', ' ', m.group(1))[:700] if m else None)
uid = 'ctl00$MainContent$ASPxPageControl1$ASPxGridView1'
print('página 1:', nomes(h))
s = BeautifulSoup(h, 'html.parser')
print('botões:', [((i.get('name') or '')[-45:], i.get('value') or i.get('src'), (i.find_parent('div') or {}).get('id')) for i in s.find_all('input') if i.get('type') in ('submit', 'image') and 'MainContent' in (i.get('name') or '')])
print('textos dos botões:', [x.get_text(' ', strip=True) for x in s.find_all(class_=re.compile('dxb')) if x.get_text(strip=True)][:20])
for bt in ['ImageButton6', 'ImageButton4', 'ImageButton3']:
    d = campos(h); n = 'ctl00$MainContent$ASPxPageControl1$' + bt; d[n + '.x'] = '9'; d[n + '.y'] = '9'
    st, b2, ct, cd = req('WebPessoal.aspx', d)
    print('export', bt, st, len(b2), ct[:40], cd[:90])
    if b2 and 'html' not in ct:
        t = b2.decode('latin-1')
        print('   ', re.sub(r'\d{3}\.?\d{3}\.?\d{3}-?\d{2}', '***', t[:1500]).replace('\r', '').replace('\n', ' ⏎ '))
        break
for banco in ['CAM_B_CANONO']:
    import json
    r = urllib.request.Request(f'https://solucoes.sinsoft.com.br/api/pagamentos-efetuados/porAno/2026?banco={banco}&numero=1', json.dumps({'banco': {'banco': banco, 'numero': 1}}).encode(), {**UA, 'Content-Type': 'application/json'})
    try:
        with op.open(r, timeout=60) as x: t = x.read(); print('api', banco, len(t), t[:400])
    except Exception as e: print('api', banco, e)
