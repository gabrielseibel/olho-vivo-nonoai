#!/usr/bin/env python3
"""Coleta os dados públicos de Nonoai/RS no Portal da Transparência (Sinsoft).

Uso:
  python3 scripts/coletar_sinsoft.py --ano 2026            # coleta o ano (troca o ano no cabeçalho do portal)
  python3 scripts/coletar_sinsoft.py --ano 2026 --teste    # poucas linhas de cada fonte, com diagnóstico
  python3 scripts/coletar_sinsoft.py --ano 2025 --so movimento,licitacoes

Grava em ingest/cache/sinsoft/<ano>/:
  meta.json          até quando vão os dados ("Base de dados atualizada até …") e quando foi a coleta
  fornecedores.json  credores do ano (código, nome, empenhado, liquidado, pago)
  deptos.json        secretarias/departamentos (código → nome)
  movimento.json     cada empenho, liquidação e pagamento do ano, com função, secretaria, rubrica e
                     projeto/atividade ("Despesa por função" → ficha de cada função, exportada em CSV)
  licitacoes.json    licitações e dispensas do ano, com itens homologados, vencedores e empenhos ligados
  diarias.json       diárias (sem o nome do servidor; nomes de pacientes omitidos)
  pessoal/*.pdf      folha publicada (Informações dos Servidores) do mês de referência
e em ingest/cache/sinsoft/contratos.json os contratos e aditivos (todos os anos, com CNPJ).

O portal é ASP.NET com grades DevExpress sem callbacks: os detalhes vêm por postback com a "linha focada"
(DXFocusedRowInput) e as listas completas pelos botões de exportar TXT/CSV. Grades com várias páginas são
paginadas por postback (__EVENTTARGET = grade).

Privacidade: CPF de pessoa física nunca é gravado completo (fica ***.123.456-**); nomes de pacientes em
motivos de diária e objetos são trocados por "(nome omitido)"; o nome do servidor da diária não é gravado.
"""
import argparse, csv, datetime as dt, http.cookiejar, io, json, re, ssl, subprocess, sys, time, unicodedata, urllib.parse, urllib.request
from pathlib import Path
from bs4 import BeautifulSoup

BASE = 'https://sistema.sinsoft.com.br/portal.nonoai-rs/'
PORTAIS = {'prefeitura': 'https://sistema.sinsoft.com.br/portal.nonoai-rs/',
           'camara': 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/'}
UA = 'Mozilla/5.0 (X11; Linux x86_64) OlhoVivoNonoai/1.0 (+https://github.com/gabrielseibel/olho-vivo-nonoai)'
PRE = 'ctl00$MainContent$ASPxPageControl1$'
ANO_SEL = 'ctl00$ASPxFormLayout1$WebUserMesAno2$Dp_Ano'
MES_SEL = 'ctl00$ASPxFormLayout1$WebUserMesAno2$Dp_mes'

# ----------------------------------------------------------------------------- utilidades
CPF = re.compile(r'(?<!\d)(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})(?!\d)')
CNPJ = re.compile(r'(?<!\d)\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}(?!\d)')


def mascarar_cpf(t):
    """Mascara CPFs (11 dígitos) e deixa CNPJs (14) como estão."""
    if not t:
        return t
    partes, pos = [], 0
    for m in CNPJ.finditer(t):
        partes.append(CPF.sub(lambda c: f'***.{c.group(2)}.{c.group(3)}-**', t[pos:m.start()]))
        partes.append(m.group(0))
        pos = m.end()
    partes.append(CPF.sub(lambda c: f'***.{c.group(2)}.{c.group(3)}-**', t[pos:]))
    return ''.join(partes)


def documento(v):
    d = re.sub(r'\D', '', v or '')
    if len(d) == 14:
        return d
    if len(d) == 11:
        return f'***.{d[3:6]}.{d[6:9]}-**'
    return None


PACIENTES = re.compile(
    r'(?<![A-ZÀ-Ý])(PACIENTES?|GESTANTES?|PARTURIENTES?|CRIAN[ÇC]AS?|IDOSOS?|IDOSAS?|MUN[IÍ]CIPES?|ACOMPANHANTES?|SRA?\.|SRA?(?=\s)|SENHORA?|MENOR(?:ES)?)(?![A-ZÀ-Ý])'
    r'(\s*:?\s+)(?!PARA\b|AO?\b|À\b|NA?\b|NO\b|DO\b|DA\b|E\b|COM\b|EM\b|DE\b)([A-ZÀ-Ý][A-ZÀ-Ý.\' ]*?(?:\s*,\s*[A-ZÀ-Ý][A-ZÀ-Ý.\' ]*?|\s+E\s+[A-ZÀ-Ý][A-ZÀ-Ý.\' ]*?)*)'
    r'(?=\s*(?:\bPARA\b|\bP/|\bAO\b|\bÀ\b|\bA\s+SERVI|\bEM\s|\bNO\s|\bNA\s|\bCOM\s|\bQUE\s|\bDO\s+MUNIC|\bAT[ÉE]\b|\bE\s+ACOMP|[.;:()\-]|$))',
    re.I)


def ocultar_pacientes(t):
    if not t:
        return t
    return PACIENTES.sub(lambda m: f'{m.group(1)}{m.group(2)}(nome omitido)', t)


def limpo(t):
    return ocultar_pacientes(mascarar_cpf(espacos(t)))


def num(v):
    """'1.234,56' | '1234,56' | 'R$1.234,56' | '1234.56' | 'None' -> float"""
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip()
    if not s or s.lower() == 'none':
        return 0.0
    neg = s.startswith('-') or (s.startswith('(') and s.endswith(')'))
    s = re.sub(r'[^\d,.]', '', s)
    if ',' in s:
        s = s.replace('.', '').replace(',', '.')
    try:
        x = float(s)
    except ValueError:
        return 0.0
    return -x if neg else x


def data_iso(v):
    m = re.match(r'(\d{2})/(\d{2})/(\d{4})', (v or '').strip())
    if m:
        return f'{m.group(3)}-{m.group(2)}-{m.group(1)}'
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})', (v or '').strip())
    return m.group(0) if m else None


def espacos(t):
    return re.sub(r'\s+', ' ', (t or '').replace('\xa0', ' ')).strip()


def sem_acento(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t or '') if unicodedata.category(c) != 'Mn')


# ----------------------------------------------------------------------------- sessão HTTP
class Portal:
    def __init__(self, intervalo=0.3, log=print):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar),
                                              urllib.request.HTTPSHandler(context=ssl.create_default_context()))
        self.intervalo = intervalo
        self.log = log
        self.n = 0
        self.fmt_pagina = None

    def req(self, pag, dados=None, tentativas=3, timeout=300):
        url = pag if pag.startswith('http') else BASE + pag
        corpo = urllib.parse.urlencode(dados).encode() if dados is not None else None
        h = {'User-Agent': UA, 'Referer': url}
        if corpo:
            h['Content-Type'] = 'application/x-www-form-urlencoded'
        for t in range(tentativas):
            try:
                time.sleep(self.intervalo)
                with self.op.open(urllib.request.Request(url, corpo, h), timeout=timeout) as r:
                    self.n += 1
                    cd = r.headers.get('Content-Disposition', '')
                    try:
                        cd = cd.encode('latin-1').decode('utf-8')
                    except UnicodeError:
                        pass
                    return r.read(), r.headers.get('Content-Type', ''), cd
            except Exception as e:  # noqa: BLE001
                if t == tentativas - 1:
                    raise
                self.log(f'    ↻ {pag[:50]}: {repr(e)[:120]} (nova tentativa)')
                time.sleep(4 * (t + 1))

    def html(self, pag, dados=None, **k):
        b, ct, _ = self.req(pag, dados, **k)
        return b.decode('utf-8', 'replace')


def campos(html):
    s = BeautifulSoup(html, 'html.parser')
    f = s.find('form')
    d = {}
    for el in f.find_all(['input', 'select', 'textarea']):
        n = el.get('name')
        if not n or el.get('type') in ('submit', 'button', 'image', 'reset', 'file', 'checkbox', 'radio'):
            continue
        if el.name == 'select':
            o = el.find('option', selected=True) or el.find('option')
            d[n] = o.get('value', '') if o else ''
        else:
            d[n] = el.get('value', '')
    d['__EVENTTARGET'] = ''
    d['__EVENTARGUMENT'] = ''
    return d


def clique(html, botao, focado=None, grade=None, extra=None, imagem=True):
    d = campos(html)
    if imagem:
        d[botao + '.x'] = '9'
        d[botao + '.y'] = '9'
    else:
        d[botao] = 'x'
    if focado is not None and grade:
        d[grade + '$DXFocusedRowInput'] = str(focado)
    if extra:
        d.update(extra)
    return d


def id_da_grade(uid):
    return uid.replace('ctl00$', '').replace('$', '_')


def estado_grade(html, uid):
    """(página, páginas, primeira linha visível) da grade, lido do script de criação do cliente DevExpress."""
    gid = id_da_grade(uid)
    m = re.search(r"window\['" + re.escape(gid) + r"'\] = dxo;.*?dxo\.pageIndex=(-?\d+);.*?dxo\.pageCount=(\d+);.*?dxo\.visibleStartIndex=(\d+);", html, re.S)
    return tuple(int(x) for x in m.groups()) if m else (0, 1, 0)


PAGINACAO = ['12|PAGERONCLICK3|PN{n}', '12|PAGERONCLICK3|PN{n};', 'PAGERONCLICK|PN{n}', 'GB|20;12|PAGERONCLICK3|PN{n};', 'PN{n}']


def ir_para_pagina(p, pag, html, uid, n):
    """Muda a página da grade por postback (o formato do argumento é descoberto na primeira vez)."""
    if estado_grade(html, uid)[0] == n:
        return html
    for fmt in ([p.fmt_pagina] if p.fmt_pagina else PAGINACAO):
        d = campos(html)
        d['__EVENTTARGET'] = uid
        d['__EVENTARGUMENT'] = fmt.format(n=n)
        try:
            h = p.html(pag, d, tentativas=1)
        except Exception:  # noqa: BLE001
            continue
        if estado_grade(h, uid)[0] == n:
            if not p.fmt_pagina:
                p.log(f'    paginação por postback: "{fmt}"')
            p.fmt_pagina = fmt
            return h
    raise RuntimeError(f'não consegui ir para a página {n + 1} da grade {uid[-30:]}')


def linhas_grade(html, sufixo_id):
    """Linhas de uma ASPxGridView (inclui a linha focada), como listas de textos por coluna."""
    s = BeautifulSoup(html, 'html.parser') if isinstance(html, str) else html
    g = s.find('table', id=re.compile(re.escape(sufixo_id) + '$'))
    if not g:
        return None, None
    pager = g.find(class_=re.compile('dxp-summary|dxpSummary'))
    rows = g.find_all('tr', id=re.compile(r'DXDataRow\d+$'))
    out = [[espacos(td.get_text(' ', strip=True)) for td in r.find_all('td', recursive=False)] for r in rows]
    return out, (pager.get_text(' ', strip=True) if pager else None)


def ler_csv(b):
    """Arquivos 'txt/csv' do portal: utf-8 ou latin-1, ';', com cabeçalho antes da tabela."""
    try:
        t = b.decode('utf-8')
    except UnicodeDecodeError:
        t = b.decode('latin-1')
    t = t.replace('\r\n', '\n').replace('\r', '\n')
    return list(csv.reader(io.StringIO(t), delimiter=';', quotechar='"'))


def tabela(linhas, primeira_coluna, exigir=()):
    """Acha o cabeçalho (1ª coluna = `primeira_coluna`, com as colunas `exigir`) e devolve
    (cabeçalho, linhas como dicts). Repetições de nome viram NOME, NOME#2…; nomes sem acento, maiúsculos."""
    alvo = sem_acento(primeira_coluna).upper()
    for i, l in enumerate(linhas):
        if not l or sem_acento(l[0]).strip().upper() != alvo:
            continue
        cab0 = [sem_acento(c).strip().upper() for c in l]
        if not all(sem_acento(x).upper() in cab0 for x in exigir):
            continue
        vistos, cab = {}, []
        for c in cab0:
            if c:
                vistos[c] = vistos.get(c, 0) + 1
                cab.append(c if vistos[c] == 1 else f'{c}#{vistos[c]}')
            else:
                cab.append('')
        out = []
        for r in linhas[i + 1:]:
            if not any(c.strip() for c in r) or (not r[0].strip() and any('R$' in c or ' of ' in c for c in r)):
                continue
            out.append({cab[j]: espacos(r[j]) if j < len(r) else '' for j in range(len(cab)) if cab[j]})
        return cab, out
    return None, []


def exportar(p, pag, html, botao, extra=None):
    b, ct, cd = p.req(pag, clique(html, botao, extra=extra))
    if 'html' in ct:
        raise RuntimeError(f'o botão {botao[-14:]} não devolveu arquivo')
    return b, cd


# ----------------------------------------------------------------------------- ano
def trocar_ano(p, ano):
    """Muda o período do portal (cabeçalho "PERÍODO") para dezembro do ano pedido. Vale para a sessão."""
    h = p.html('Inicio.aspx')
    d = campos(h)
    d[ANO_SEL] = str(ano)
    d[MES_SEL] = '12'
    d['__EVENTTARGET'] = ANO_SEL
    h2 = p.html('Inicio.aspx', d)
    s = BeautifulSoup(h2, 'html.parser')
    sel = s.find('select', attrs={'name': ANO_SEL})
    opc = sel.find('option', selected=True) if sel else None
    escolhido = opc.get('value') if opc else None
    if str(escolhido) != str(ano):
        raise RuntimeError(f'o portal ficou em {escolhido} (pedido {ano})')
    return h2


def base_ate(html):
    m = re.search(r'Base de dados atualizada at\S*\s*(\d{2}/\d{2}/\d{4})', html)
    return data_iso(m.group(1)) if m else None


def periodo(b):
    t = b.decode('latin-1', 'replace')
    m = re.search(r'(\d{2}/\d{2}/\d{4})\s*(?:at\S*|e)\s*(\d{2}/\d{2}/\d{4})', t)
    return (data_iso(m.group(1)), data_iso(m.group(2))) if m else (None, None)


# ----------------------------------------------------------------------------- fontes
def coletar_fornecedores(p, ano):
    html = p.html('Emp_Empresas.aspx')
    b, cd = exportar(p, 'Emp_Empresas.aspx', html, PRE + 'ImageButton6')
    ini, fim = periodo(b)
    if ini and ini[:4] != str(ano):
        raise RuntimeError(f'lista de credores de outro período: {ini} a {fim}')
    _, rows = tabela(ler_csv(b), 'NOME', ('CODIGO',))
    return [{'codigo': r['CODIGO'], 'nome': limpo(r['NOME']), 'empenhado': num(r.get('EMPENHADO')), 'liquidado': num(r.get('LIQUIDADO')),
             'pago': num(r.get('PAGO')), 'restos': num(r.get('PGTO RESTOS'))} for r in rows if r.get('CODIGO')], (ini, fim)


def coletar_deptos(p):
    pag = 'Emp_Desp_OrgaoDeptoSubdepto.aspx'
    html = p.html(pag)
    b, cd = exportar(p, pag, html, PRE + 'ImageButton16')
    _, rows = tabela(ler_csv(b), 'INDICE', ('DEPTO',))
    return [{'codigo': r['INDICE'], 'nome': r['DEPTO'], 'empenhado': num(r.get('EMPENHADO')), 'liquidado': num(r.get('LIQUIDADO')), 'pago': num(r.get('PAGO'))}
            for r in rows if r.get('INDICE')]


MOV_COLS = {'ORGAO': 'orgao', 'RUBRICA': 'rubrica', 'DESCRICAO': 'rubricaDesc', 'P.ATIV': 'proj', 'DESCRICAO#2': 'projDesc',
            'FORNECEDOR': 'fornecedor', 'EMPENHO': 'empenho', 'DATA': 'data', 'VINCULO': 'vinculo',
            'EMPENHADO': 'empenhado', 'LIQUIDADO': 'liquidado', 'PAGO': 'pago'}


def ler_movimento(b):
    linhas = ler_csv(b)
    cab, rows = tabela(linhas, 'ORGAO', ('RUBRICA', 'EMPENHO'))
    if not cab:
        cab, rows = tabela(linhas, 'RUBRICA', ('EMPENHO',))
    out = []
    for r in rows:
        x = {v: r.get(k, '') for k, v in MOV_COLS.items()}
        if not re.sub(r'\D', '', x['empenho']):
            continue
        out.append({**x, 'empenho': int(re.sub(r'\D', '', x['empenho'])), 'data': data_iso(x['data']), 'fornecedor': limpo(x['fornecedor']),
                    'empenhado': num(x['empenhado']), 'liquidado': num(x['liquidado']), 'pago': num(x['pago'])})
    return cab, out


def resposta(b, ct):
    """Resumo de uma resposta que deveria ser arquivo (para o log)."""
    if 'html' not in ct:
        return f'arquivo {len(b)}b'
    t = b.decode('utf-8', 'replace')
    m = re.search(r'<title>(.*?)</title>', t, re.S)
    erro = re.search(r'(Exception|Erro|Error)[^<]{0,160}', t)
    return f'HTML {len(b)}b título={espacos(m.group(1)) if m else None} {erro.group(0)[:160] if erro else ""}'


def coletar_movimento_deptos(p, ano, log, teste=False):
    """Despesa por departamento → ficha (todos os lançamentos) de cada departamento, exportada em CSV."""
    pag = 'Emp_Desp_OrgaoDeptoSubdepto.aspx'
    html = p.html(pag)
    b, cd = exportar(p, pag, html, PRE + 'ImageButton16')
    _, deptos = tabela(ler_csv(b), 'INDICE', ('DEPTO',))
    deptos = [d for d in deptos if re.fullmatch(r'\d+', d.get('INDICE', ''))]
    g1 = PRE + 'ASPxGridView1'
    vis0, _ = linhas_grade(html, 'ASPxGridView1')
    por_pagina = len(vis0 or []) or 20
    movimento, resumo = [], []
    pagina_atual, base = 0, html
    for i, d in enumerate(deptos):
        cod, emp = d['INDICE'], num(d.get('EMPENHADO'))
        if emp == 0 and num(d.get('LIQUIDADO')) == 0 and num(d.get('PAGO')) == 0:
            continue
        pg = i // por_pagina
        if pg != pagina_atual:
            base = ir_para_pagina(p, pag, html, g1, pg)
            pagina_atual = pg
        h = p.html(pag, clique(base, g1 + f'$cell{i}_5$TC$ImageButton20', focado=i, grade=g1))
        b, ct, cd = p.req(pag, clique(h, PRE + 'ImageButton10'))
        if 'html' in ct:
            log(f'    ⚠ depto {cod}: {resposta(b, ct)}')
            resumo.append({'orgao': cod, 'nome': d.get('DEPTO'), 'empenhado': emp, 'linhas': 0, 'erro': resposta(b, ct)})
            continue
        cab, mov = ler_movimento(b)
        soma = round(sum(x['empenhado'] for x in mov), 2)
        resumo.append({'orgao': cod, 'nome': d.get('DEPTO'), 'empenhado': emp, 'linhas': len(mov), 'somaEmpenhado': soma})
        if abs(soma - emp) > 1:
            log(f'    ⚠ depto {cod} {d.get("DEPTO")}: soma {soma:,.2f} ≠ total {emp:,.2f} ({len(mov)} linhas; colunas: {cab})')
        for x in mov:
            x['orgao'] = x.get('orgao') or cod
            x['funcao'] = x.get('funcao', '')
        movimento.extend(mov)
        if teste:
            log(f'    depto {cod} {d.get("DEPTO")}: {len(mov)} lançamentos; colunas: {cab}')
            log('      ', json.dumps(mov[:2], ensure_ascii=False)[:700])
            if i >= 1 and i < len(deptos) - 1:
                # no teste: os dois primeiros e o último (que fica na 2ª página da grade)
                continue
    return movimento, resumo


def coletar_movimento(p, ano, log, teste=False):
    """Despesa por função → ficha (todos os lançamentos) de cada função, exportada em CSV."""
    pag = 'Emp_DespFuncao.aspx'
    html = p.html(pag)
    b, cd = exportar(p, pag, html, PRE + 'ImageButton20')
    _, funcoes = tabela(ler_csv(b), 'FUNCAO', ('DESCRICAO',))
    funcoes = [f for f in funcoes if re.fullmatch(r'\d+', f.get('FUNCAO', ''))]
    g1 = PRE + 'ASPxGridView1'
    linhas_html, _ = linhas_grade(html, 'ASPxGridView1')
    ordem = [r[0] for r in (linhas_html or [])]
    movimento, resumo = [], []
    for f in funcoes:
        cod, emp = f['FUNCAO'], num(f.get('EMPENHADO'))
        if emp == 0 and num(f.get('LIQUIDADO')) == 0 and num(f.get('PAGO')) == 0:
            continue
        if cod not in ordem:
            log(f'    ⚠ função {cod} não está na grade da página')
            continue
        k = ordem.index(cod)
        h = p.html(pag, clique(html, g1 + f'$cell{k}_6$TC$btnDetalhes', focado=k, grade=g1))
        _, pg = linhas_grade(h, 'ASPxGridViewMovimento')
        b = None
        for bt in ('ImageButton10', 'ImageButton8'):
            b0, ct, cd = p.req(pag, clique(h, PRE + bt))
            if 'html' not in ct:
                b = b0
                break
            log(f'    ⚠ função {cod} ({bt}): {resposta(b0, ct)} | grade: {pg}')
        if b is None:
            resumo.append({'funcao': cod, 'nome': f.get('DESCRICAO'), 'empenhado': emp, 'linhas': 0, 'erro': 'sem arquivo'})
            continue
        cab, mov = ler_movimento(b)
        soma = round(sum(x['empenhado'] for x in mov), 2)
        info = {'funcao': cod, 'nome': f.get('DESCRICAO'), 'empenhado': emp, 'linhas': len(mov), 'somaEmpenhado': soma, 'grade': pg}
        resumo.append(info)
        if abs(soma - emp) > 1:
            log(f'    ⚠ função {cod} {f.get("DESCRICAO")}: soma {soma:,.2f} ≠ total {emp:,.2f} ({len(mov)} linhas; grade: {pg}; colunas: {cab})')
        for x in mov:
            x['funcao'] = cod
        movimento.extend(mov)
        if teste:
            log(f'    função {cod} {f.get("DESCRICAO")}: {len(mov)} lançamentos (grade: {pg}); colunas: {cab}')
            log('      ', json.dumps(mov[:3], ensure_ascii=False)[:900])
            if len(resumo) >= 2:
                break
    return movimento, resumo


def coletar_licitacoes(p, ano, log, limite=None):
    pag = 'Licitacoes.aspx'
    html = p.html(pag)
    b, cd = exportar(p, pag, html, PRE + 'ImageButton16')
    _, rows = tabela(ler_csv(b), 'CODIGO', ('OBJETIVO',))
    rows = [r for r in rows if re.sub(r'\D', '', r.get('CODIGO', ''))]
    g1 = PRE + 'ASPxGridView1'
    pagina_atual, base = 0, html
    _, paginas, _ = estado_grade(html, g1)
    vis0, _ = linhas_grade(html, 'ASPxGridView1')
    por_pagina = len(vis0 or []) or 20
    lics = []
    for i, r in enumerate(rows):
        if limite is not None and len(lics) >= limite:
            break
        anoc = re.sub(r'\D', '', r.get('ANO', ''))
        lic = {
            'codigo': int(re.sub(r'\D', '', r['CODIGO']) or 0), 'ano': (2000 + int(anoc)) if len(anoc) <= 2 and anoc else int(anoc or ano),
            'situacao': r.get('SITUACAO'), 'abertura': data_iso(r.get('DATA_ABERTURA')), 'objetivo': limpo(r.get('OBJETIVO')),
            'modalidade': r.get('MODALIDADE'), 'vencedores': [], 'itens': [], 'empenhos': [],
        }
        try:
            pg = i // por_pagina
            if pg != pagina_atual:
                base = ir_para_pagina(p, pag, html, g1, pg)
                pagina_atual = pg
            k = i  # índice visível (global) = posição na lista exportada (mesma ordem)
            vis, _ = linhas_grade(base, 'ASPxGridView1')
            j = i - pg * por_pagina
            if vis and j < len(vis) and vis[j] and vis[j][0].lstrip('0') != r['CODIGO'].lstrip('0'):
                log(f'    ⚠ licitação {r["CODIGO"]}: a grade mostra {vis[j][0]} nessa posição')
            h = p.html(pag, clique(base, g1 + f'$cell{k}_8$TC$btnLicita', focado=k, grade=g1))
            ven, _ = linhas_grade(h, 'ASPxGridView2')
            lic['vencedores'] = [{'data': data_iso(v[0]), 'vencedor': limpo(v[1]), 'documento': documento(v[2]), 'valor': num(v[3])} for v in (ven or []) if len(v) >= 4 and v[1]]
            itens, pgi = linhas_grade(h, 'ASPxGridViewItens')
            if not itens:
                h2 = p.html(pag, clique(h, PRE + 'ASPxButton12', imagem=False))
                itens, pgi = linhas_grade(h2, 'ASPxGridViewItens')
            if pgi and re.search(r'of (\d+)', pgi) and int(re.search(r'of (\d+)', pgi).group(1)) > 1:
                lic['avisoItens'] = pgi
            lic['itens'] = [{'item': x[0], 'descricao': limpo(x[1]), 'quantidade': num(x[2]) or None, 'unidade': x[3] or None,
                             'vencedor': limpo(x[4]) or None, 'documento': documento(x[5]), 'homologacao': data_iso(x[6]), 'valor': num(x[7]) or None}
                            for x in (itens or []) if len(x) >= 8 and x[1]]
            h = p.html(pag, clique(base, g1 + f'$cell{k}_10$TC$ASPxButton17', focado=k, grade=g1, imagem=False))
            mov, pgm = linhas_grade(h, 'ASPxGridViewMovimento')
            lic['empenhos'] = sorted({int(re.sub(r'\D', '', x[6])) for x in (mov or []) if len(x) >= 11 and re.sub(r'\D', '', x[6])})
            if pgm and re.search(r'of (\d+)', pgm) and int(re.search(r'of (\d+)', pgm).group(1)) > 1:
                lic['avisoEmpenhos'] = pgm
        except Exception as e:  # noqa: BLE001
            log(f'    ⚠ licitação {lic["codigo"]}/{lic["ano"]}: {e}')
        lics.append(lic)
        if (i + 1) % 20 == 0:
            log(f'    {i + 1}/{len(rows)} licitações')
    return lics


def coletar_contratos(p):
    html = p.html('Contratosweb.aspx')
    b, cd = exportar(p, 'Contratosweb.aspx', html, 'ctl00$MainContent$ImageButton16')
    _, rows = tabela(ler_csv(b), 'TERMO', ('OBJETO',))
    return [{
        'termo': r.get('TERMO'), 'numero': r.get('Nº') or r.get('NO'), 'assinatura': data_iso(r.get('ASSINATURA')), 'inicio': data_iso(r.get('INICIO')),
        'fim': data_iso(r.get('FINAL')), 'modalidade': r.get('MODALIDADE'), 'edital': r.get('EDITAL'), 'objeto': limpo(r.get('OBJETO')),
        'contratado': limpo(r.get('DESCRICAO')), 'cnpj': documento(r.get('CNPJ')), 'cpf': documento(r.get('CPF')), 'valor': num(r.get('VALOR')),
        'contratoId': r.get('CONTRATOID'), 'aditivoId': r.get('ADITIVOID'),
    } for r in rows if r.get('TERMO')]


def coletar_diarias(p, ano):
    html = p.html('Diarias.aspx')
    b, cd = exportar(p, 'Diarias.aspx', html, 'ctl00$MainContent$ImageButton16')
    _, rows = tabela(ler_csv(b), 'IDENTIFICACAO', ('MOTIVO',))
    out = [{
        'cargo': r.get('CARGO / BENEFICIADO'), 'dataInicial': data_iso(r.get('DATA INICIAL')), 'dataFinal': data_iso(r.get('DATA FINAL')),
        'motivo': limpo(r.get('MOTIVO')), 'quantidade': num(r.get('NUM. DIARIAS')), 'destino': espacos(r.get('DESTINO')), 'valor': num(r.get('VALOR')),
    } for r in rows if r.get('DATA INICIAL')]
    return [d for d in out if (d['dataInicial'] or '')[:4] == str(ano)], len(out)


def coletar_pessoal(p, pasta, ano, mes, log):
    """Arquivos da página Informações dos Servidores do mês (PDFs). Se o mês não tiver, tenta os anteriores.
    O endereço de cada PDF (PESSOAL/<ano>/<MÊS>/<arquivo>.pdf) aparece na resposta do botão "Abrir"."""
    g = 'ctl00$MainContent$ASPxGridView1'
    linhas, h = [], ''
    for _ in range(4):
        html = p.html('WebPessoal.aspx')
        d = campos(html)
        d['ctl00$MainContent$Dp_mes'] = str(mes)
        d['ctl00$MainContent$Dp_Ano'] = str(ano)
        d['ctl00$MainContent$Confirma'] = 'Confirma'
        h = p.html('WebPessoal.aspx', d)
        linhas = [r for r in (linhas_grade(h, 'ASPxGridView1')[0] or []) if r and r[0].lower().endswith('.pdf')]
        if linhas:
            break
        log(f'    sem arquivos de pessoal em {mes:02d}/{ano}; tentando o mês anterior')
        mes, ano = (mes - 1, ano) if mes > 1 else (12, ano - 1)
    out = []
    (pasta / 'pessoal').mkdir(parents=True, exist_ok=True)
    for k, r in enumerate(linhas):
        nome = r[0]
        h2 = p.html('WebPessoal.aspx', clique(h, g + f'$cell{k}_0$TC$ASPxButton2', focado=k, grade=g, extra={g + f'$cell{k}_0$TC$ASPxButton2': 'Abrir'}, imagem=False))
        cam = next(iter(re.findall(r'PESSOAL/\d{4}/[^\'"\s<>]+?/' + re.escape(nome), h2)), None)
        if not cam:
            log(f'    ⚠ {nome}: endereço do arquivo não apareceu')
            continue
        b, ct, cd = p.req(urllib.parse.quote(cam))
        if b[:4] != b'%PDF':
            log(f'    ⚠ {cam}: não é PDF ({ct})')
            continue
        (pasta / 'pessoal' / nome).write_bytes(b)
        out.append({'arquivo': nome, 'caminho': cam, 'bytes': len(b), 'modificado': r[2] if len(r) > 2 else None})
    return {'referencia': f'{ano}-{mes:02d}', 'arquivos': out}


API = 'https://solucoes.sinsoft.com.br/api/pagamentos-efetuados/porAno/{ano}?banco=NONOAI&numero=1'


def coletar_api(p, ano):
    """API de dados abertos (pagamentos efetuados): um registro por empenho liquidado, com credor e valores.
    Serve de base nos anos em que as páginas de despesa do portal não abrem."""
    corpo = json.dumps({'banco': {'banco': 'NONOAI', 'numero': 1}}).encode()
    req = urllib.request.Request(API.format(ano=ano), corpo, {'User-Agent': UA, 'Content-Type': 'application/json', 'Accept': 'application/json'})
    with p.op.open(req, timeout=300) as r:
        dados = json.loads(r.read())
    lista = dados if isinstance(dados, list) else next((v for v in dados.values() if isinstance(v, list)), [])
    dia = lambda v: (str(v)[:10] if v not in (None, 'None', '') else None)  # noqa: E731
    return [[int(re.sub(r'\D', '', str(x.get('empenho'))) or 0), limpo(x.get('credor')), dia(x.get('data_liquidacao')), dia(x.get('data_pagamento')),
             num(x.get('empenhado')), num(x.get('liquidado')), num(x.get('pago'))] for x in lista]


def ler_grade_camara(html):
    rows, pg = linhas_grade(html, 'ASPxGridView1')
    out = []
    for r in rows or []:
        if len(r) < 8 or not r[0]:
            continue
        nome, admissao, funcao, _horas, padrao, setor, contratual, proventos = r[:8]  # descontos (r[8]) não são usados
        out.append({'nome': nome, 'admissao': admissao, 'funcao': funcao, 'padrao': padrao, 'setor': setor,
                    'contratual': num(contratual), 'proventos': num(proventos)})
    return out, pg


def periodo_da_pagina(html):
    s = BeautifulSoup(html, 'html.parser')
    sel = lambda n: (s.find('select', attrs={'name': n}) or BeautifulSoup('', 'html.parser')).find('option', selected=True)  # noqa: E731
    m, a = sel(MES_SEL), sel(ANO_SEL)
    return (int(a.get('value')) if a else None, int(m.get('value')) if m else None)


def coletar_folha_camara(p, ano, mes, log):
    """Câmara: a página de servidores é uma grade HTML (nome, admissão, função, padrão, setor, valor contratual,
    total de proventos). Lê todas as páginas da grade no período pedido (mês/ano do cabeçalho)."""
    p.req('Inicio.aspx')
    html = p.html('WebPessoal.aspx')
    if periodo_da_pagina(html) != (ano, mes):
        d = campos(html)
        d[ANO_SEL], d[MES_SEL], d['__EVENTTARGET'] = str(ano), str(mes), ANO_SEL
        html = p.html('WebPessoal.aspx', d)
    if periodo_da_pagina(html) != (ano, mes):
        raise RuntimeError(f'a página ficou em {periodo_da_pagina(html)} (pedido {ano}/{mes})')
    g1 = PRE + 'ASPxGridView1'
    pessoas, pg = ler_grade_camara(html)
    _, paginas, _ = estado_grade(html, g1)
    for n in range(1, paginas):
        h = ir_para_pagina(p, 'WebPessoal.aspx', html, g1, n)
        mais, _ = ler_grade_camara(h)
        pessoas += mais
    total = int(re.search(r'\((\d+) items\)', pg).group(1)) if pg and re.search(r'\((\d+) items\)', pg) else len(pessoas)
    if len(pessoas) < total:
        log(f'    ⚠ Câmara: {len(pessoas)} de {total} linhas')
    return pessoas


def folha_camara_para_bruto(pessoas, ano, mes):
    """Linhas da grade → formato de ingest/pessoal.ts (FolhaBruta)."""
    out, fora = [], {'aposentadosPensionistas': {'n': 0, 'total': 0.0}, 'estagiariosAprendizes': {'n': 0, 'total': 0.0}}
    for x in pessoas:
        s, f, pd = sem_acento(x['setor'].upper()), sem_acento(x['funcao'].upper()), x['padrao'].upper().replace(' ', '')
        bruto = round(x['proventos'], 2)
        if re.search(r'APOSENTAD|PENSIONIST|INATIV', s + ' ' + f):
            fora['aposentadosPensionistas']['n'] += 1
            fora['aposentadosPensionistas']['total'] += bruto
            continue
        if re.search(r'ESTAGI|APRENDIZ', s + ' ' + f):
            fora['estagiariosAprendizes']['n'] += 1
            fora['estagiariosAprendizes']['total'] += bruto
            continue
        if bruto <= 0:
            continue
        cc = re.match(r'CC0?(\d+)', pd)
        if re.search(r'VEREADOR', s + ' ' + f):
            regime = 'Agente político'
            funcao = 'Vereadores' if re.fullmatch(r'VEREADOR(ES|A)?', f) else 'Presidente da Câmara (vereador)' if 'PRESIDENTE' in f else x['funcao']
        elif cc:
            regime, funcao = 'Cargo em comissão', f'CC{int(cc.group(1))} - {x["funcao"]}'
        elif re.search(r'EFETIV|CONCURSAD|PADRAO', s + ' ' + pd):
            regime, funcao = 'Efetivo', x['funcao']
        else:
            regime, funcao = 'Não informado no portal', x['funcao']
        partes = {'salario': round(min(x['contratual'], bruto), 2)}
        if bruto - partes['salario'] > 0.004:
            partes['outros'] = round(bruto - partes['salario'], 2)
        out.append({'nome': x['nome'], 'funcao': funcao, 'lotacao': 'PODER LEGISLATIVO/Câmara Municipal de Vereadores',
                    'regime': regime, 'admissao': x['admissao'], 'rescisao': '', 'bruto': bruto, 'partes': partes, 'fg': []})
    for g in fora.values():
        g['total'] = round(g['total'], 2)
    return {'referencia': f'{ano}-{mes:02d}', 'pessoas': out, 'fora': fora}


# ----------------------------------------------------------------------------- execução
def gravar(caminho, obj):
    caminho.parent.mkdir(parents=True, exist_ok=True)
    tmp = caminho.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(caminho)


def compactar_movimento(mov):
    """Dicionários para nomes repetidos: o arquivo fica bem menor."""
    forn, rub, proj = {}, {}, {}
    linhas = []
    for x in mov:
        fi = forn.setdefault(x['fornecedor'], len(forn))
        rub.setdefault(x['rubrica'], x['rubricaDesc'])
        proj.setdefault(x['proj'], x['projDesc'])
        linhas.append([x['funcao'], x['orgao'], x['rubrica'], x['proj'], fi, x['empenho'], x['data'], x['vinculo'],
                       round(x['empenhado'], 2), round(x['liquidado'], 2), round(x['pago'], 2)])
    return {'colunas': ['funcao', 'orgao', 'rubrica', 'proj', 'fornecedor', 'empenho', 'data', 'vinculo', 'empenhado', 'liquidado', 'pago'],
            'fornecedores': list(forn), 'rubricas': rub, 'projetos': proj, 'linhas': linhas}


def sondar(p, ano, log):
    """Diagnóstico: com quais meses do cabeçalho as páginas de despesa abrem num ano anterior; folha."""
    for mes in ['12', '11', '6', '1', '0']:
        try:
            h = p.html('Inicio.aspx')
            d = campos(h)
            d[ANO_SEL] = str(ano)
            d[MES_SEL] = mes
            d['__EVENTTARGET'] = MES_SEL
            p.html('Inicio.aspx', d)
        except Exception as e:  # noqa: BLE001
            log(f'  mês {mes}: troca falhou {e}')
            continue
        for pag in ['Emp_Desp_OrgaoDeptoSubdepto.aspx', 'Emp_DespFuncao.aspx', 'Emp_Desp_Orgao.aspx', 'Emp_Empresas.aspx']:
            try:
                b, ct, cd = p.req(pag, tentativas=1)
                t = b.decode('utf-8', 'replace')
                per = re.search(r'Per[ií]odo de (\d{2}/\d{2}/\d{4}) at\S* (\d{2}/\d{2}/\d{4})', t)
                log(f'  {ano} mês {mes} {pag}: ok {len(b)}b período={per.groups() if per else None}')
            except Exception as e:  # noqa: BLE001
                log(f'  {ano} mês {mes} {pag}: {repr(e)[:80]}')
    # folha: o que a página devolve
    html = p.html('WebPessoal.aspx')
    d = campos(html)
    d['ctl00$MainContent$Dp_mes'] = '11'
    d['ctl00$MainContent$Dp_Ano'] = str(ano)
    d['ctl00$MainContent$Confirma'] = 'Confirma'
    h = p.html('WebPessoal.aspx', d)
    rows, pg = linhas_grade(h, 'ASPxGridView1')
    log('  folha 11/', ano, 'linhas:', rows, pg, 'selects:', {k: v for k, v in d.items() if 'Dp_' in k})
    s = BeautifulSoup(h, 'html.parser')
    log('  tabelas com Grid:', [t.get('id') for t in s.find_all('table', id=re.compile('Grid'))][:6])
    return 0


def main_camara(a, raiz, hoje):
    """Folha da Câmara (grade HTML do portal da Câmara) → 'camara' em <ano>/pessoal.json."""
    log = lambda *x: print(*x, flush=True)  # noqa: E731
    p = Portal(log=log)
    # mesmo mês da folha da prefeitura (para comparar), e os vizinhos se a Câmara ainda não tiver
    arq0 = raiz / str(a.ano) / 'pessoal.json'
    ref = json.loads(arq0.read_text(encoding='utf-8')).get('referencia') if arq0.exists() else None
    base = int(ref[5:7]) if ref and ref[:4] == str(a.ano) else (hoje.month if a.ano == hoje.year else 11)
    meses = [a.mes_pessoal] if a.mes_pessoal else [base, base - 1, base + 1]
    for mes in [m for m in meses if 1 <= m <= 12]:
        try:
            pessoas = coletar_folha_camara(p, a.ano, mes, log)
        except Exception as e:  # noqa: BLE001
            log(f'  ✖ Câmara {mes:02d}/{a.ano}: {e}')
            p = Portal(log=log)
            continue
        if not pessoas:
            log(f'  Câmara {mes:02d}/{a.ano}: grade vazia')
            continue
        folha = folha_camara_para_bruto(pessoas, a.ano, mes)
        arq = raiz / str(a.ano) / 'pessoal.json'
        if not arq.exists():
            log(f'  ✖ {arq} não existe (leia antes a folha da prefeitura)')
            gravar(raiz / str(a.ano) / 'camara' / 'folha.json', folha)
            return 1
        atual = json.loads(arq.read_text(encoding='utf-8'))
        atual['camara'] = folha
        arq.write_text(json.dumps(atual, ensure_ascii=False, indent=0), encoding='utf-8')
        from collections import Counter
        log(f'  ✓ Câmara {mes:02d}/{a.ano}: {len(folha["pessoas"])} pessoas, R$ {sum(x["bruto"] for x in folha["pessoas"]):,.2f}; '
            f'vínculos {dict(Counter(x["regime"] for x in folha["pessoas"]))}; fora da lista {folha["fora"]}')
        return 0
    return 1


def main():
    ap = argparse.ArgumentParser()
    hoje = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    ap.add_argument('--ano', type=int, default=hoje.year)
    ap.add_argument('--saida', default='ingest/cache/sinsoft')
    ap.add_argument('--teste', action='store_true')
    ap.add_argument('--so', default='', help='lista: fornecedores,deptos,movimento,api,licitacoes,contratos,diarias,pessoal')
    ap.add_argument('--portal', default='prefeitura', choices=list(PORTAIS), help='camara: portal da Câmara de Vereadores (só a folha)')
    ap.add_argument('--sondar', action='store_true', help='diagnóstico: páginas de despesa em anos anteriores e folha')
    ap.add_argument('--mes-pessoal', type=int, default=None, help='mês da folha (padrão: o mais recente; anos anteriores: 11)')
    a = ap.parse_args()
    global BASE
    BASE = PORTAIS[a.portal]
    raiz = Path(a.saida)
    pasta = raiz / str(a.ano) / 'camara' if a.portal == 'camara' else raiz / str(a.ano)
    if a.portal == 'camara':
        return main_camara(a, raiz, hoje)
    pasta.mkdir(parents=True, exist_ok=True)
    so = set(filter(None, a.so.split(',')))
    quer = lambda k: not so or k in so  # noqa: E731
    t0 = time.time()
    log = lambda *x: print(*x, flush=True)  # noqa: E731
    p = Portal(log=log)
    erros = []

    def etapa(nome, fn):
        try:
            t = time.time()
            r = fn()
            log(f'  ✓ {nome} ({time.time() - t:.0f} s)')
            return r
        except Exception as e:  # noqa: BLE001
            erros.append(f'{nome}: {e}')
            log(f'  ✖ {nome}: {e}')
            return None

    if a.sondar:
        return sondar(p, a.ano, log)
    h = etapa(f'portal no ano {a.ano}', lambda: trocar_ano(p, a.ano))
    if h is None and a.portal == 'camara':
        h = ''  # a página da folha tem os próprios campos de mês e ano
    if h is None:
        # portal fora do ar: guarda ao menos a API de dados abertos (outro servidor), para o site sair com o resumo
        if quer('api') and not a.teste:
            r = etapa('API de pagamentos', lambda: coletar_api(p, a.ano))
            if r:
                gravar(pasta / 'api.json', {'colunas': ['empenho', 'credor', 'dataLiquidacao', 'dataPagamento', 'empenhado', 'liquidado', 'pago'], 'linhas': r})
                arq_meta = pasta / 'meta.json'
                meta = json.loads(arq_meta.read_text(encoding='utf-8')) if arq_meta.exists() else {}
                if not (pasta / 'movimento.json').exists():
                    meta.update({'ano': a.ano, 'ate': None, 'coletadoEm': hoje.isoformat(timespec='seconds'), 'fonte': 'API de dados abertos (portal fora do ar)'})
                gravar(arq_meta, meta)
                log(f'    {len(r)} empenhos na API, empenhado {sum(x[4] for x in r):,.2f}')
        return 1
    arq_meta = pasta / 'meta.json'
    meta = json.loads(arq_meta.read_text(encoding='utf-8')) if arq_meta.exists() else {}
    meta.update({'ano': a.ano, 'ate': base_ate(h), 'coletadoEm': hoje.isoformat(timespec='seconds'), 'fonte': BASE})
    log(f'    base de dados do portal atualizada até {meta["ate"]}')

    if quer('fornecedores'):
        r = etapa('credores', lambda: coletar_fornecedores(p, a.ano))
        if r:
            gravar(pasta / 'fornecedores.json', {'fornecedores': r[0], 'periodo': r[1]})
            log(f'    {len(r[0])} credores de {r[1][0]} a {r[1][1]}, empenhado {sum(x["empenhado"] for x in r[0]):,.2f}')
    if quer('deptos'):
        r = etapa('secretarias', lambda: coletar_deptos(p))
        if r:
            gravar(pasta / 'deptos.json', {'deptos': r})
            log(f'    {len(r)} secretarias/departamentos, empenhado {sum(x["empenhado"] for x in r):,.2f}')
    if quer('movimento'):
        r = etapa('lançamentos por departamento', lambda: coletar_movimento_deptos(p, a.ano, log, teste=a.teste))
        if not r or any(x.get('erro') for x in r[1]) or a.teste:
            r2 = etapa('lançamentos por função', lambda: coletar_movimento(p, a.ano, log, teste=a.teste))
            if r2 and (not r or sum(x['empenhado'] for x in r2[0]) > sum(x['empenhado'] for x in r[0]) + 1):
                r = r2
        if r:
            mov, resumo = r
            log(f'    {len(mov)} lançamentos; empenhado {sum(x["empenhado"] for x in mov):,.2f}; {len({x["empenho"] for x in mov})} empenhos')
            if not a.teste:
                gravar(pasta / 'movimento.json', {**compactar_movimento(mov), 'funcoes': resumo})
    if quer('api'):
        r = etapa('API de pagamentos', lambda: coletar_api(p, a.ano))
        if r:
            gravar(pasta / 'api.json', {'colunas': ['empenho', 'credor', 'dataLiquidacao', 'dataPagamento', 'empenhado', 'liquidado', 'pago'], 'linhas': r})
            log(f'    {len(r)} empenhos na API, empenhado {sum(x[4] for x in r):,.2f}')
    if quer('licitacoes'):
        r = etapa('licitações', lambda: coletar_licitacoes(p, a.ano, log, limite=3 if a.teste else None))
        if r is not None:
            if a.teste:
                for l in r:
                    log('    amostra:', json.dumps({**l, 'itens': l['itens'][:2]}, ensure_ascii=False)[:900])
                try:
                    html = p.html('Licitacoes.aspx')
                    h2 = ir_para_pagina(p, 'Licitacoes.aspx', html, PRE + 'ASPxGridView1', 1)
                    log('    página 2 da grade de licitações:', estado_grade(h2, PRE + 'ASPxGridView1'), (linhas_grade(h2, 'ASPxGridView1')[0] or [[]])[0][:6])
                except Exception as e:  # noqa: BLE001
                    log('    ⚠ paginação:', e)
            else:
                gravar(pasta / 'licitacoes.json', {'licitacoes': r})
            log(f'    {len(r)} licitações; {sum(len(l["itens"]) for l in r)} itens; {sum(len(l["empenhos"]) for l in r)} empenhos ligados')
    if quer('diarias'):
        r = etapa('diárias', lambda: coletar_diarias(p, a.ano))
        if r is not None:
            gravar(pasta / 'diarias.json', {'diarias': r[0]})
            log(f'    {len(r[0])} diárias do ano (de {r[1]} na lista)' + (f'; amostra: {json.dumps(r[0][:1], ensure_ascii=False)[:300]}' if a.teste else ''))
    if quer('contratos'):
        r = etapa('contratos', lambda: coletar_contratos(p))
        if r is not None:
            gravar(raiz / 'contratos.json', {'contratos': r})
            log(f'    {len(r)} contratos e aditivos, {len({c["cnpj"] for c in r if c["cnpj"]})} CNPJs')
    if quer('pessoal'):
        corrente = a.ano == hoje.year
        mes = a.mes_pessoal or (hoje.month if corrente else 11)
        r = etapa('folha (arquivos)', lambda: coletar_pessoal(p, pasta, a.ano, mes, log))
        if r:
            meta['pessoal'] = r
            log(f'    folha {r["referencia"]}: {[x["arquivo"] for x in r["arquivos"]]}')
            if a.teste:
                for x in r['arquivos']:
                    try:
                        t = subprocess.run(['pdftotext', '-layout', str(pasta / 'pessoal' / x['arquivo']), '-'], capture_output=True, text=True).stdout
                        ls = t.splitlines()
                        log(f'    == {x["arquivo"]}: {len(ls)} linhas')
                        for l in ls[:30]:
                            log('     |', mascarar_cpf(l)[:200])
                    except Exception as e:  # noqa: BLE001
                        log('    pdftotext:', e)
    if not a.teste:
        gravar(arq_meta, meta)
    log(f'fim: {p.n} requisições em {time.time() - t0:.0f} s; erros: {erros or "nenhum"}')
    return 1 if erros and not a.teste else 0


if __name__ == '__main__':
    sys.exit(main())
