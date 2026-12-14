#!/usr/bin/env python3
"""Diagnóstico: onde a Câmara de Nonoai publica a folha (o WebPessoal do portal da Câmara dá erro)."""
import json, re, ssl, urllib.parse, urllib.request, http.cookiejar
B = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/'
UA = {'User-Agent': 'Mozilla/5.0 OlhoVivoNonoai'}
jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def get(u, corpo=None, h=None):
    try:
        with op.open(urllib.request.Request(u, corpo, {**UA, **(h or {})}), timeout=60) as r:
            return r.status, r.read(), r.headers.get('Content-Type', '')
    except Exception as e:
        return getattr(e, 'code', 'ERRO'), b'', repr(e)[:80]
st, b, ct = get(B + 'Inicio.aspx'); print('Inicio', st, len(b))
h = b.decode('utf-8', 'replace')
links = sorted(set(re.findall(r'href="([^"#]+\.aspx[^"]*)"', h)))
print('links:', links)
for pag in ['WebPessoal.aspx', 'Emp_Empresas.aspx', 'Despesas.aspx', 'COTA_INDENIZATORIA.aspx', 'Diarias.aspx', 'WebEstagiario.aspx', 'DadosAbertos.aspx']:
    st, b, ct = get(B + pag); t = b.decode('utf-8', 'replace')
    print(pag, st, len(b), re.findall(r'PESSOAL/[^\'"<>\s]+', t)[:3], [x for x in re.findall(r'(?:https?:)?//[^\'"<>\s]*dados-abertos[^\'"<>\s]*', t)][:2])
nomes = ['FOLHA_LEGISLATIVO', 'FOLHA_CAMARA', 'FOLHA_EXECUTIVO', 'FOLHA', 'FOLHA_PAGAMENTO', 'FOLHA_VEREADORES', 'VEREADORES', 'SERVIDORES',
         'RELACAO_SERVIDORES', 'REMUNERACAO', 'FOLHA_LEGISLATIVA', 'FOLHA_PODER_LEGISLATIVO', 'LEGISLATIVO', 'PLANILHA', 'CAMARA']
achou = []
for ano, mes, nm in [(2026, 'NOVEMBRO', '11'), (2026, 'OUTUBRO', '10'), (2025, 'NOVEMBRO', '11')]:
    st, b, ct = get(B + f'PESSOAL/{ano}/{mes}/'); print('pasta', ano, mes, st, b[:300])
    for n in nomes:
        for f in [f'{n}_{nm}_{ano}.pdf', f'{n}_{nm}{ano}.pdf', f'{n}.pdf']:
            st, b, ct = get(B + urllib.parse.quote(f'PESSOAL/{ano}/{mes}/{f}'))
            if st == 200 and b[:4] == b'%PDF':
                print('  ✓', ano, mes, f, len(b)); achou.append(f)
print('achou:', achou)
for banco in ['CAMARANONOAI', 'CAMARA_NONOAI', 'NONOAICAMARA', 'CAMARA.NONOAI']:
    st, b, ct = get(f'https://solucoes.sinsoft.com.br/api/pagamentos-efetuados/porAno/2026?banco={banco}&numero=1', json.dumps({'banco': {'banco': banco, 'numero': 1}}).encode(), {'Content-Type': 'application/json'})
    print('api', banco, st, len(b), b[:150])
for num in [2, 3]:
    st, b, ct = get(f'https://solucoes.sinsoft.com.br/api/pagamentos-efetuados/porAno/2026?banco=NONOAI&numero={num}', json.dumps({'banco': {'banco': 'NONOAI', 'numero': num}}).encode(), {'Content-Type': 'application/json'})
    print('api NONOAI', num, st, len(b), b[:150])
