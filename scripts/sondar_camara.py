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
# callbacks
for arg in ['c0:KV|2;[];GB|20;12|PAGERONCLICK3|PN1;', 'c0:GB|20;12|PAGERONCLICK3|PN1;', 'GB|20;12|PAGERONCLICK3|PN1;', 'c0:KV|' ]:
    d = campos(h); d['__CALLBACKID'] = uid; d['__CALLBACKPARAM'] = arg
    st, b2, ct, cd = req('WebPessoal.aspx', d)
    t = b2.decode('utf-8', 'replace')
    print('callback', repr(arg), st, len(b2), t[:120].replace('\n', ' '), nomes(t))
# postback com tamanho de página
for arg in ['12|PAGERONCLICK3|PN1', '12|PAGERONCLICK6|PSP100', '12|PAGERONCLICK3|PSA']:
    d = campos(h); d['__EVENTTARGET'] = uid; d['__EVENTARGUMENT'] = arg
    st, b2, ct, cd = req('WebPessoal.aspx', d)
    print('postback', arg, st, len(b2), nomes(b2.decode('utf-8', 'replace')))
# botões submit da página: o que cada um devolve
for i in s.find_all('input', type='submit'):
    n = i.get('name') or ''
    if 'MainContent' not in n: continue
    d = campos(h); d[n] = i.get('value') or 'x'
    st, b2, ct, cd = req('WebPessoal.aspx', d)
    print('botão', n[-30:], st, len(b2), ct[:30], cd[:80], b2[:60] if 'html' not in ct else nomes(b2.decode('utf-8', 'replace')))
