#!/usr/bin/env python3
"""Testes de ponta a ponta no celular: abre o site compilado (out/) num Chrome com tela de celular.

Uso:  NEXT_PUBLIC_BASE_PATH=/olho-vivo-nonoai npm run build && npm run test:e2e
Precisa de: pip install playwright (e o Chrome em CHROME_PATH ou o Chromium do Playwright).

Confere, em várias larguras de tela: nada vaza para os lados, sem erros no console nem arquivos faltando,
botões com tamanho de toque, campos que não dão zoom no iPhone, marca d'água de teste visível,
conteúdo já no HTML (sem JavaScript) e os fluxos principais de cada aba.
"""
import gzip, http.server, io, json, os, socketserver, sys, threading, time, urllib.parse
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('NEXT_PUBLIC_BASE_PATH', '/olho-vivo-nonoai')
OUT = os.environ.get('OUT_DIR', 'out')
CHROME = os.environ.get('CHROME_PATH', '/usr/bin/google-chrome')
LARGURAS = [320, 360, 390, 414, 768]
ROTAS = ['/', '/gastos/', '/empresas/', '/salarios/', '/radar/']
_ANOS = json.load(open('public/dados/anos.json'))
ROTAS += [f'/{a["ano"]}{r}' for a in _ANOS['anos'] if a['ano'] != _ANOS['padrao'] for r in ('/', '/gastos/', '/salarios/')]
# páginas de um mês (seletor de mês): o primeiro e o último mês do ano padrão, em todas as abas do último
_MESES = next((a.get('meses') or [] for a in _ANOS['anos'] if a['ano'] == _ANOS['padrao']), [])
if _MESES:
    ROTAS += [f'/{_ANOS["padrao"]}/{_MESES[0]:02d}/'] + [f'/{_ANOS["padrao"]}/{_MESES[-1]:02d}{r}' for r in ('/', '/gastos/', '/empresas/', '/salarios/', '/radar/')]
falhas, ok = [], 0


def conferir(cond, msg):
    global ok
    if cond:
        ok += 1
    else:
        falhas.append(msg)
        print('  ✖', msg, flush=True)


# ---------------------------------------------------------------- servidor estático com gzip (como o GitHub Pages)
class Servidor(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urllib.parse.unquote(path.split('?', 1)[0])  # chunks das rotas por ano: /_next/…/%5Bano%5D/…
        if path.startswith(BASE):
            path = path[len(BASE):] or '/'
        return os.path.join(os.path.abspath(OUT), path.lstrip('/'))

    def send_head(self):
        p = self.translate_path(self.path)
        if os.path.isdir(p):
            p = os.path.join(p, 'index.html')
        if not os.path.exists(p):
            self.send_error(404)
            return None
        dados = open(p, 'rb').read()
        tipo = self.guess_type(p)
        if 'gzip' in self.headers.get('Accept-Encoding', '') and any(t in tipo for t in ('text', 'javascript', 'json', 'svg', 'css')):
            dados = gzip.compress(dados, 6)
            gz = True
        else:
            gz = False
        self.send_response(200)
        self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(len(dados)))
        if gz:
            self.send_header('Content-Encoding', 'gzip')
        self.end_headers()
        return io.BytesIO(dados)

    def log_message(self, *a):
        pass


srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), Servidor)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}{BASE}'

with sync_playwright() as p:
    nav = p.chromium.launch(executable_path=CHROME if os.path.exists(CHROME) else None, args=['--no-sandbox'])

    def nova(largura, js=True):
        ctx = nav.new_context(viewport={'width': largura, 'height': 760}, device_scale_factor=2, is_mobile=True, has_touch=True, java_script_enabled=js, locale='pt-BR', accept_downloads=True)
        pg = ctx.new_page()
        pg.erros = []
        pg.on('pageerror', lambda e: pg.erros.append(f'pageerror: {e}'))
        pg.on('console', lambda m: m.type == 'error' and pg.erros.append(f'console: {m.text[:160]}'))
        pg.on('response', lambda r: r.status >= 400 and pg.erros.append(f'{r.status} {r.url}'))
        return ctx, pg

    # ------------------------------------------------------------ 1. todas as telas, todas as larguras
    print('== telas em várias larguras')
    for w in LARGURAS:
        ctx, pg = nova(w)
        for rota in ROTAS:
            pg.goto(URL + rota, wait_until='networkidle')
            pg.wait_for_timeout(400)
            onde = f'{rota} @{w}px'
            larg = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
            conferir(larg[0] <= larg[1] + 1, f'{onde}: conteúdo vaza para o lado ({larg[0]} > {larg[1]})')
            marca = pg.locator('nav[aria-label="Seções"] [role=note]')
            conferir(marca.is_visible() and 'Em teste' in marca.inner_text(), f'{onde}: marca d\'água de teste não aparece')
            caixa = marca.bounding_box()
            conferir(caixa and caixa['y'] + caixa['height'] <= 760, f'{onde}: marca d\'água fora da tela')
            abas = pg.locator('nav[aria-label="Seções"] a')
            conferir(abas.count() == 5, f'{onde}: navegação com {abas.count()} abas')
            for i in range(abas.count()):
                b = abas.nth(i).bounding_box()
                conferir(b['height'] >= 44 and b['width'] >= 44, f'{onde}: aba {i} pequena para o dedo ({b["width"]:.0f}x{b["height"]:.0f})')
            pequenos = pg.evaluate('''() => [...document.querySelectorAll('main button, main input, header button')]
              .filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden')
              .map(e => { const r = e.getBoundingClientRect(); return [e.innerText.trim().slice(0, 30) || e.getAttribute('aria-label') || e.tagName, Math.round(r.width), Math.round(r.height)]; })
              .filter(([, w, h]) => w < 24 || h < 24)''')
            conferir(not pequenos, f'{onde}: alvos de toque menores que 24px: {pequenos[:4]}')
            zoom = pg.evaluate('''() => [...document.querySelectorAll('input, select, textarea')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).length''')
            conferir(zoom == 0, f'{onde}: {zoom} campo(s) com letra < 16px (o iPhone dá zoom)')
            miudo = pg.evaluate('''() => [...document.querySelectorAll('main *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 10.5).map(e => e.textContent.trim().slice(0, 30))''')
            conferir(not miudo, f'{onde}: texto menor que 10,5px: {miudo[:3]}')
        conferir(not pg.erros, f'@{w}px: erros: {pg.erros[:4]}')
        ctx.close()

    # ------------------------------------------------------------ 2. sem JavaScript: o conteúdo já vem no HTML
    print('== sem JavaScript')
    ctx, pg = nova(390, js=False)
    for rota, texto in [('/', 'A prefeitura reservou'), ('/gastos/', 'gastos somando'), ('/empresas/', 'Quem recebeu dinheiro'), ('/salarios/', 'Quem recebe quanto'), ('/radar/', 'Radar dos gastos')]:
        pg.goto(URL + rota)
        corpo = pg.locator('body').inner_text()
        conferir(texto in corpo, f'sem JS {rota}: falta "{texto}"')
        conferir('Em teste' in corpo, f'sem JS {rota}: falta a marca d\'água')
    ctx.close()

    # ------------------------------------------------------------ 3. fluxos
    print('== fluxos')
    ctx, pg = nova(390)
    dialogo = pg.locator('[role=dialog]')

    # Resumo: abre um gasto, Voltar do celular fecha, X fecha
    pg.goto(URL + '/', wait_until='networkidle')
    pg.get_by_role('heading', name='Últimos gastos').scroll_into_view_if_needed()
    pg.locator('section[aria-labelledby="ultimos"] li button').first.click()
    expect(dialogo).to_be_visible()
    expect(dialogo.get_by_role('button', name='WhatsApp').or_(dialogo.get_by_text('WhatsApp'))).to_be_visible(timeout=8000)
    conferir(dialogo.locator('[role=note]').is_visible(), 'gaveta sem marca d\'água')
    pg.go_back()
    expect(dialogo).to_have_count(0, timeout=3000)
    conferir(pg.url.rstrip('/').endswith(BASE), f'Voltar saiu da página: {pg.url}')
    pg.locator('section[aria-labelledby="ultimos"] li button').first.click()
    expect(dialogo).to_be_visible()
    dialogo.get_by_role('button', name='Fechar').last.click()
    expect(dialogo).to_have_count(0, timeout=3000)
    pg.go_back()  # depois de fechar pelo X, Voltar não deve "reabrir" nada nem quebrar
    pg.wait_for_timeout(500)
    conferir(dialogo.count() == 0, 'Voltar depois de fechar pelo X reabriu a gaveta')

    # De onde vem o dinheiro (receitas do Tesouro): abre um grupo e mostra os itens
    pg.goto(URL + '/', wait_until='networkidle')
    _rec = json.load(open(f'public/dados/{_ANOS["padrao"]}/resumo.json')).get('receitas')
    if _rec:
        expect(pg.get_by_role('heading', name='De onde vem o dinheiro')).to_be_visible(timeout=10000)
        _g = _rec['grupos'][0]
        pg.locator('details summary', has_text=_g['nome']).first.click()
        expect(pg.locator('details[open]').get_by_text(_g['itens'][0]['nome'], exact=True).first).to_be_visible()

    # O que a lei exige e gasto por área (relatórios fiscais do Tesouro): só no ano inteiro
    _con = json.load(open(f'public/dados/{_ANOS["padrao"]}/resumo.json')).get('contas')
    if _con:
        pg.goto(URL + '/', wait_until='networkidle')
        if _con['indicadores']:
            expect(pg.get_by_role('heading', name='O que a lei exige')).to_be_visible(timeout=10000)
            expect(pg.get_by_text(_con['indicadores'][0]['regra'], exact=True).first).to_be_visible()
        if _con['areas']:
            expect(pg.get_by_role('heading', name='Orçamento e gasto por área')).to_be_visible()
            expect(pg.get_by_text(_con['areas'][0]['nome'], exact=True).first).to_be_visible()
        if _con['investimentos']:
            pg.get_by_role('link', name='Obras, máquinas e equipamentos').first.click()
            pg.wait_for_url('**/gastos/**')
            conferir('c=obras' in pg.url, f'link de obras não filtrou os gastos: {pg.url}')
        if _MESES:
            pg.goto(URL + f'/{_ANOS["padrao"]}/{_MESES[-1]:02d}/', wait_until='networkidle')
            conferir(pg.get_by_role('heading', name='O que a lei exige').count() == 0, 'as regras da lei apareceram na tela de um mês')

    # Emendas parlamentares (Portal da Transparência) e votações dos deputados (Câmara)
    _emd = json.load(open(f'public/dados/{_ANOS["padrao"]}/resumo.json')).get('emendas')
    if _emd and _emd['autores']:
        pg.goto(URL + '/', wait_until='networkidle')
        expect(pg.get_by_role('heading', name='Emendas parlamentares')).to_be_visible(timeout=10000)
        _a = _emd['autores'][0]
        _sum = pg.locator('section[aria-labelledby="emendas"] summary').filter(has_text=_a['autor']).first
        _sum.click()
        _it = _a['itens'][0]
        if _it['objeto']:
            expect(pg.locator('section[aria-labelledby="emendas"]').get_by_text(_it['objeto'][:30]).first).to_be_visible()
        _dep = next((x for x in _emd['autores'] if (x.get('parlamentar') or {}).get('cargo') == 'deputado' and x['parlamentar'].get('votou') is not None), None)
        if _dep and _emd.get('votacoesPlenario'):
            if _dep['autor'] != _a['autor']:
                pg.locator('section[aria-labelledby="emendas"] summary').filter(has_text=_dep['autor']).first.click()
            expect(pg.get_by_text(f"de {_emd['votacoesPlenario']:,}".replace(',', '.') + ' votações nominais').first).to_be_visible()

    # Quem foi eleito (TSE): prefeito, vice e vereadores, só no ano inteiro
    _ele = json.load(open(f'public/dados/{_ANOS["padrao"]}/resumo.json')).get('eleitos')
    if _ele:
        pg.goto(URL + '/', wait_until='networkidle')
        expect(pg.get_by_role('heading', name='Quem foi eleito')).to_be_visible(timeout=10000)
        _pref = next(p for p in _ele['prefeitos'] if p['eleito'])
        expect(pg.get_by_text(_pref['nomeUrna'], exact=True).first).to_be_visible()
        if len(_ele['vereadores']) > 5:
            _ult = _ele['vereadores'][-1]['nomeUrna']
            pg.get_by_text(f'Ver os outros {len(_ele["vereadores"]) - 5}').click()
            expect(pg.get_by_text(_ult).first).to_be_visible()
        if _MESES:
            pg.goto(URL + f'/{_ANOS["padrao"]}/{_MESES[-1]:02d}/', wait_until='networkidle')
            conferir(pg.get_by_role('heading', name='Quem foi eleito').count() == 0, 'os eleitos apareceram na tela de um mês')

    # Navegação pela barra de baixo
    pg.goto(URL + '/', wait_until='networkidle')
    pg.locator('nav[aria-label="Seções"] a', has_text='Gastos').click()
    pg.wait_for_url('**/gastos/')
    busca = pg.get_by_placeholder('Buscar gasto ou empresa')
    expect(busca).to_be_enabled(timeout=10000)

    # Gastos: busca e detalhe
    busca.fill('asfalto')
    pg.wait_for_timeout(700)
    linhas = pg.locator('main li.linha-lista')
    conferir(linhas.count() > 0, 'busca "asfalto" sem resultado')
    linhas.first.locator('button').click()
    expect(dialogo).to_be_visible()
    pg.go_back()
    expect(dialogo).to_have_count(0, timeout=3000)
    conferir(busca.input_value() == 'asfalto', 'Voltar apagou a busca')

    # Link compartilhado de um gasto com itens e foto (só quando a fonte traz os itens das compras)
    _compras = json.load(open(f'public/dados/{_ANOS["padrao"]}/compras.json')).get('compras') or {}
    if _compras:
        # um gasto ligado a uma compra com itens (de preferência com foto); os dados mudam a cada coleta
        _ext = json.load(open(f'public/dados/{_ANOS["padrao"]}/extrato.json'))['gastosC']
        _ic, _in = _ext['chaves'].index('compraId'), _ext['chaves'].index('numero')
        _cands = [(l[_in], _ext['dic']['compraId'][l[_ic]]) for l in _ext['linhas'] if l[_ic] is not None and _ext['dic']['compraId'][l[_ic]] in _compras]
        _cands.sort(key=lambda c: not any(len(i) > 5 and i[5] for i in _compras[c[1]]['itens']))
        _num, _cid = _cands[0]
        pg.goto(URL + f'/gastos/?e={_ANOS["padrao"]}-{_num}', wait_until='networkidle')
        expect(dialogo.get_by_text('Itens comprados')).to_be_visible(timeout=10000)
        expect(dialogo.get_by_text(_compras[_cid]['itens'][0][0][:40]).first).to_be_visible()
        foto = dialogo.locator('img[alt^="Imagem ilustrativa"]').first
        if foto.count():
            foto.scroll_into_view_if_needed()
            pg.wait_for_timeout(500)
            conferir(foto.evaluate('i => i.complete && i.naturalWidth > 0'), 'foto ilustrativa não carregou')
            conferir(dialogo.get_by_text('Fotos ilustrativas do tipo de produto').is_visible(), 'sem aviso/crédito das fotos')
    else:
        print('  (sem itens de compras nos dados: pulando o teste da foto ilustrativa)')

    # Cópia do gasto em PDF (montada no celular)
    pg.goto(URL + '/gastos/', wait_until='networkidle')
    pg.locator('main li.linha-lista button').first.click()
    expect(dialogo).to_be_visible()
    with pg.expect_download(timeout=20000) as baixa:
        dialogo.get_by_role('button', name='Baixar cópia em PDF').click()
    arq = baixa.value.path()
    conferir(baixa.value.suggested_filename.startswith('empenho-') and baixa.value.suggested_filename.endswith('.pdf'), f'nome do PDF: {baixa.value.suggested_filename}')
    conferir(open(arq, 'rb').read(5) == b'%PDF-' and os.path.getsize(arq) > 2000, 'o PDF do gasto não é um PDF válido')
    pg.go_back()
    expect(dialogo).to_have_count(0, timeout=3000)

    # Empresas: detalhe, gasto dentro, botão Voltar interno
    pg.goto(URL + '/empresas/', wait_until='networkidle')
    expect(pg.get_by_placeholder('Nome da empresa ou CNPJ')).to_be_enabled(timeout=10000)
    conferir(pg.locator('main li.linha-lista').count() == 50, 'Empresas não está paginando em 50')
    pg.get_by_role('button', name='Mostrar mais').click()
    conferir(pg.locator('main li.linha-lista').count() == 100, 'Mostrar mais não trouxe mais 50 empresas')
    pg.locator('main li.linha-lista button').first.click()
    expect(dialogo.get_by_text('Todos os gastos')).to_be_visible()
    dialogo.locator('li.linha-lista button').first.click()
    expect(dialogo.get_by_role('button', name='Voltar')).to_be_visible()
    dialogo.get_by_role('button', name='Voltar').click()
    expect(dialogo.get_by_text('Todos os gastos')).to_be_visible()
    pg.go_back()
    expect(dialogo).to_have_count(0, timeout=3000)

    # Salários: Prefeitura, filtros, Câmara, detalhe, link direto
    pg.goto(URL + '/salarios/', wait_until='networkidle')
    lista = pg.locator('section[aria-labelledby="ranking"] li.linha-lista')
    conferir(lista.count() == 50, f'Salários: {lista.count()} linhas na 1ª página (esperado 50)')
    pg.get_by_role('button', name='CC', exact=True).click()
    textos = lista.evaluate_all('els => els.map(e => e.textContent)')  # linhas fora da tela não são desenhadas (content-visibility)
    conferir(textos and all('CC' in t for t in textos), 'filtro CC mostrou quem não é CC')
    pg.get_by_role('button', name='Câmara de Vereadores').click()
    expect(pg.get_by_text('Câmara de Vereadores, na folha')).to_be_visible()
    conferir(lista.count() >= 9, f'Câmara com {lista.count()} pessoas')
    _cam = (json.load(open(f'public/dados/{_ANOS["padrao"]}/pessoal.json')) or {}).get('camara') or {}
    _ver = [x for x in _cam.get('servidores', []) if x['vinculos'][0]['vinculo'] == 'politico']
    conferir(pg.get_by_text('Vereador,').count() + pg.get_by_text('(vereador),').count() >= len(_ver), 'vereadores não aparecem como "Vereador"')
    lista.first.locator('button').click()
    expect(dialogo.get_by_text('Salário bruto em')).to_be_visible()
    pg.go_back()
    expect(dialogo).to_have_count(0, timeout=3000)
    pg.goto(URL + f'/salarios/?s={_ver[0]["id"] if _ver else 10002}', wait_until='networkidle')
    expect(dialogo.get_by_text('Vereador eleito')).to_be_visible(timeout=5000)

    # Seletor de ano no cabeçalho: padrão é o ano mais recente; trocar carrega a mesma aba no outro ano
    anos = json.load(open('public/dados/anos.json'))
    seletor = pg.get_by_label('Ano dos dados')
    pg.goto(URL + '/gastos/?c=obras', wait_until='networkidle')
    cab = pg.locator('header').inner_text()
    conferir('Atualizado em' in cab, 'cabeçalho sem a data da última atualização')
    conferir('Dados até' in cab or 'Ano completo' in cab, 'cabeçalho sem até quando vão os dados')
    if len(anos['anos']) > 1:
        conferir(seletor.input_value() == str(anos['padrao']), f'ano padrão {seletor.input_value()} (esperado {anos["padrao"]})')
        outro = next(a['ano'] for a in anos['anos'] if a['ano'] != anos['padrao'])
        seletor.select_option(str(outro))
        pg.wait_for_url(f'**/{outro}/gastos/?c=obras', timeout=15000)
        pg.wait_for_load_state('networkidle')
        conferir(seletor.input_value() == str(outro), f'seletor não mostra {outro} depois de trocar')
        pg.locator('nav[aria-label="Seções"] a', has_text='Resumo').click()
        pg.wait_for_url(f'**/{outro}/')
        expect(pg.locator('#destaque')).to_contain_text(str(outro))
        pg.goto(URL + f'/{outro}/salarios/', wait_until='networkidle')
        conferir('Quem recebe quanto' in pg.locator('main').inner_text(), f'/{outro}/salarios/ não abre')
        seletor.select_option(str(anos['padrao']))
        pg.wait_for_url(URL + '/salarios/')
        expect(pg.locator('header')).to_contain_text('Dados até' if not next(a for a in anos['anos'] if a['ano'] == anos['padrao'])['completo'] else 'Ano completo')
    else:
        conferir(seletor.count() == 0, 'um ano só: não deveria haver seletor')

    # Seletor de mês: abre a mesma aba só com aquele mês; trocar o ano mantém o mês; "Ano todo" volta ao ano
    padrao = next(a for a in anos['anos'] if a['ano'] == anos['padrao'])
    if padrao.get('meses'):
        mes_sel = pg.get_by_label('Mês dos dados')
        m = padrao['meses'][min(2, len(padrao['meses']) - 1)]
        pg.goto(URL + '/gastos/?c=obras', wait_until='networkidle')
        conferir(mes_sel.input_value() == '', f'mês deveria começar em "Ano todo" ({mes_sel.input_value()!r})')
        mes_sel.select_option(str(m))
        pg.wait_for_url(f'**/{anos["padrao"]}/{m:02d}/gastos/?c=obras', timeout=15000)
        pg.wait_for_load_state('networkidle')
        conferir(mes_sel.input_value() == str(m), f'seletor de mês não mostra {m}')
        pg.locator('nav[aria-label="Seções"] a', has_text='Resumo').click()
        pg.wait_for_url(f'**/{anos["padrao"]}/{m:02d}/')
        nome = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][m - 1]
        expect(pg.locator('#destaque')).to_contain_text(f'{nome} de {anos["padrao"]}')
        conferir(pg.get_by_text('Dezembro costuma subir').count() == 0, 'gráfico mês a mês não deveria aparecer num mês só')
        outro = next((a for a in anos['anos'] if a['ano'] != anos['padrao'] and m in (a.get('meses') or [])), None)
        if outro:
            seletor.select_option(str(outro['ano']))
            pg.wait_for_url(f'**/{outro["ano"]}/{m:02d}/', timeout=15000)
            pg.wait_for_load_state('networkidle')
            expect(pg.locator('#destaque')).to_contain_text(f'{nome} de {outro["ano"]}')
            mes_sel.select_option('')
            pg.wait_for_url(f'**/{outro["ano"]}/', timeout=15000)
        # Salários num mês: a folha daquele mês, ou o aviso de que não foi publicada
        for mm in (padrao['meses'][0], padrao['meses'][-1]):
            pg.goto(URL + f'/{anos["padrao"]}/{mm:02d}/salarios/', wait_until='networkidle')
            corpo = pg.locator('main').inner_text()
            conferir('Quem recebe quanto' in corpo or 'ainda não está no site' in corpo, f'salários de {mm:02d}/{anos["padrao"]}: nem folha nem aviso')

    # Radar
    pg.goto(URL + '/radar/', wait_until='networkidle')
    expect(pg.get_by_role('heading', name='Avisos (')).to_be_visible()

    # Instalação na tela inicial
    man = pg.request.get(URL + '/manifest.webmanifest')
    conferir(man.ok, 'manifest não abre')
    icones = man.json().get('icons', [])
    conferir(len(icones) >= 2 and all(pg.request.get(f'http://{URL.split("/")[2]}{i["src"]}').ok for i in icones), 'ícones do manifest faltando')
    conferir(not pg.erros, f'fluxos: erros: {pg.erros[:4]}')
    ctx.close()
    nav.close()

srv.shutdown()
print(f'\n{ok} verificações ok, {len(falhas)} falha(s)')
sys.exit(1 if falhas else 0)
