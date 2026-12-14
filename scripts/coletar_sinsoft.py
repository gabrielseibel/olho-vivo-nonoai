#!/usr/bin/env python3
"""Coleta os dados públicos de Nonoai/RS no Portal da Transparência (Sinsoft) e na API de dados abertos.

Uso:
  python3 scripts/coletar_sinsoft.py --ano 2026                 # coleta tudo (incremental)
  python3 scripts/coletar_sinsoft.py --ano 2026 --teste         # só algumas linhas de cada fonte, com diagnóstico
  python3 scripts/coletar_sinsoft.py --ano 2026 --max-credores 50

Grava em ingest/cache/sinsoft/<ano>/:
  fornecedores.json   lista de credores do ano (código, nome, empenhado, liquidado, pago)
  credores/<código>.json   lançamentos de cada credor (empenho, liquidação, pagamento) e secretarias
  licitacoes.json     licitações/dispensas do ano, com itens homologados, vencedores e empenhos ligados
  contratos.json      contratos e aditivos (com CNPJ)
  diarias.json        diárias (sem o nome do servidor; nomes de pacientes omitidos)
  api-<ano>.json      pagamentos efetuados (API de dados abertos), ano e anterior

O portal é ASP.NET (DevExpress). As grades são lidas por postback com a "linha focada" (DXFocusedRowInput)
e as listas completas pelo botão de exportar TXT/CSV. Um credor só é baixado de novo quando os totais mudam.

Privacidade: CPF de pessoa física nunca é gravado completo (fica ***.123.456-**); nomes de pacientes em
motivos de diária e objetos são trocados por "(nome omitido)"; o nome do servidor da diária não é gravado.
"""
import argparse, csv, http.cookiejar, io, json, os, re, ssl, sys, time, urllib.parse, urllib.request
from bs4 import BeautifulSoup

BASE = 'https://sistema.sinsoft.com.br/portal.nonoai-rs/'
API = 'https://solucoes.sinsoft.com.br/api/pagamentos-efetuados/porAno/{ano}?banco=NONOAI&numero=1'
UA = 'Mozilla/5.0 (X11; Linux x86_64) OlhoVivoNonoai/1.0 (+https://github.com/gabrielseibel/olho-vivo-nonoai)'
PRE = 'ctl00$MainContent$ASPxPageControl1$'

# ----------------------------------------------------------------------------- utilidades
CPF = re.compile(r'(?<!\d)(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})(?!\d)')
CNPJ = re.compile(r'(?<!\d)\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}(?!\d)')


def mascarar_cpf(t):
    """Mascara CPFs (11 dígitos) e deixa CNPJs (14) como estão."""
    if not t:
        return t
    partes = []
    pos = 0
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


def num(v):
    """'1.234,56' | '1234,56' | '1234.56' | 'None' -> float"""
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


# ----------------------------------------------------------------------------- sessão HTTP
class Portal:
    def __init__(self, intervalo=0.4, log=print):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar),
                                              urllib.request.HTTPSHandler(context=ssl.create_default_context()))
        self.intervalo = intervalo
        self.log = log
        self.n = 0

    def req(self, pag, dados=None, tentativas=3, timeout=120):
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
                    return r.read(), r.headers.get('Content-Type', ''), r.headers.get('Content-Disposition', '')
            except Exception as e:  # noqa: BLE001
                if t == tentativas - 1:
                    raise
                self.log(f'    ↻ {pag[:50]}: {repr(e)[:120]} (nova tentativa)')
                time.sleep(5 * (t + 1))

    def html(self, pag, dados=None):
        b, ct, _ = self.req(pag, dados)
        return b.decode('utf-8', 'replace')

    def iniciar(self):
        self.req('Inicio.aspx')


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


def ler_csv_exportado(b):
    """Arquivos 'txt/csv' do portal: latin-1 ou utf-8, ';', com cabeçalho de 2-4 linhas antes da tabela."""
    try:
        t = b.decode('utf-8')
    except UnicodeDecodeError:
        t = b.decode('latin-1')
    linhas = list(csv.reader(io.StringIO(t), delimiter=';', quotechar='"'))
    return linhas


def tabela(linhas, primeira_coluna):
    """Acha a linha de cabeçalho (cuja 1ª coluna é `primeira_coluna`) e devolve dicts."""
    for i, l in enumerate(linhas):
        if l and l[0].strip().upper() == primeira_coluna.upper():
            cab = [c.strip() for c in l]
            out = []
            for r in linhas[i + 1:]:
                if not any(c.strip() for c in r):
                    continue
                out.append({(cab[j] or f'_{j}'): espacos(r[j]) if j < len(r) else '' for j in range(len(cab))})
            return cab, out
    return None, []


# ----------------------------------------------------------------------------- fontes
def coletar_fornecedores(p, pasta):
    html = p.html('Emp_Empresas.aspx')
    b, ct, cd = p.req('Emp_Empresas.aspx', clique(html, PRE + 'ImageButton6'))
    if 'html' in ct:
        raise RuntimeError('exportação de fornecedores não devolveu arquivo')
    _, rows = tabela(ler_csv_exportado(b), 'NOME')
    forn = [{'indice': i, 'codigo': r['CODIGO'], 'nome': r['NOME'], 'empenhado': num(r['EMPENHADO']), 'liquidado': num(r['LIQUIDADO']),
             'pago': num(r['PAGO']), 'restos': num(r['PGTO RESTOS'])} for i, r in enumerate(rows) if r.get('CODIGO')]
    periodo = re.search(r'de (\d{2}/\d{2}/\d{4}) at\S* (\d{2}/\d{2}/\d{4})', b.decode('latin-1'))
    meta = {'ate': data_iso(periodo.group(2)) if periodo else None}
    gravar(pasta / 'fornecedores.json', {'meta': meta, 'fornecedores': forn})
    return html, forn, meta


COLS3 = ['rubrica', 'rubricaDesc', 'proj', 'projDesc', 'vinculo', 'carPeculiar', 'empenho', 'data', 'empenhado', 'liquidado', 'pago', 'restos', 'historico']


def linhas_lancamentos(html):
    rows, pager = linhas_grade(html, 'ASPxGridView3')
    out = []
    for r in rows or []:
        if len(r) < 13:
            continue
        d = dict(zip(COLS3, r[:13]))
        out.append({
            'rubrica': d['rubrica'], 'rubricaDesc': d['rubricaDesc'], 'proj': d['proj'], 'projDesc': d['projDesc'],
            'vinculo': d['vinculo'], 'empenho': int(re.sub(r'\D', '', d['empenho']) or 0), 'data': data_iso(d['data']),
            'empenhado': num(d['empenhado']), 'liquidado': num(d['liquidado']), 'pago': num(d['pago']), 'restos': num(d['restos']),
            'historico': ocultar_pacientes(mascarar_cpf(d['historico'])),
        })
    return out, pager


def coletar_credor(p, html_base, f, log):
    """Detalhe do credor na posição f['indice'] da lista: secretarias e lançamentos."""
    g1 = PRE + 'ASPxGridView1'
    d = clique(html_base, g1 + '$cell0_7$TC$ImageButton18', focado=f['indice'], grade=g1)
    det = p.html('Emp_Empresas.aspx', d)
    # secretarias (grade 2) pelo arquivo exportado: o nome do arquivo confirma o credor
    b, ct, cd = p.req('Emp_Empresas.aspx', clique(det, PRE + 'ImageButton10'))
    nome_arq = urllib.parse.unquote(re.search(r'filename="?([^";]*)', cd).group(1)) if 'filename' in cd else ''
    _, org = tabela(ler_csv_exportado(b), 'Orgão - Departamento/Sub Departamento') if 'html' not in ct else (None, [])
    orgaos = [{'orgao': r['Orgão - Departamento/Sub Departamento'], 'empenhado': num(r['Empenhado']), 'liquidado': num(r['Liquidado']),
               'pago': num(r['Pago']), 'restos': num(r['Pgto Restos'])} for r in org if r.get('Orgão - Departamento/Sub Departamento')]
    lanc, pager = linhas_lancamentos(det)
    confere = bool(nome_arq) and espacos(nome_arq.rsplit('_', 1)[0]).upper()[:30] == espacos(f['nome']).upper()[:30]
    aviso = None
    if pager:
        aviso = f'grade de lançamentos paginada: {pager}'
    # credor com mais de uma secretaria: clicar em cada uma para saber de qual é cada empenho
    por_orgao = {}
    if len(orgaos) > 1:
        g2rows, _ = linhas_grade(det, 'ASPxGridView2')
        for k in range(len(orgaos)):
            try:
                h3 = p.html('Emp_Empresas.aspx', clique(det, PRE + f'ASPxGridView2$cell{k}_6$TC$ImageButton19', focado=k, grade=PRE + 'ASPxGridView2'))
                l3, _ = linhas_lancamentos(h3)
                for x in l3:
                    if x['empenho']:
                        por_orgao.setdefault(str(x['empenho']), orgaos[k]['orgao'])
            except Exception as e:  # noqa: BLE001
                log(f'    ⚠ secretaria {k} do credor {f["codigo"]}: {e}')
    return {
        'codigo': f['codigo'], 'nome': f['nome'],
        'assinatura': [f['empenhado'], f['liquidado'], f['pago'], f['restos']],
        'confere': confere, 'arquivo': nome_arq, 'aviso': aviso,
        'orgaos': orgaos, 'empenhoOrgao': por_orgao, 'lancamentos': lanc,
    }


def coletar_licitacoes(p, pasta, ano, limite=None, log=print):
    html = p.html('Licitacoes.aspx')
    b, ct, cd = p.req('Licitacoes.aspx', clique(html, PRE + 'ImageButton16'))
    linhas = ler_csv_exportado(b)
    _, rows = tabela(linhas, 'CODIGO')
    lics = []
    g1 = PRE + 'ASPxGridView1'
    for i, r in enumerate(rows):
        if limite is not None and i >= limite:
            break
        lic = {
            'indice': i, 'codigo': int(re.sub(r'\D', '', r.get('CODIGO', '')) or 0), 'ano': 2000 + int(re.sub(r'\D', '', r.get('ANO', '')) or 0) if len(re.sub(r'\D', '', r.get('ANO', ''))) <= 2 else int(re.sub(r'\D', '', r.get('ANO', ''))),
            'situacao': r.get('SITUACAO'), 'abertura': data_iso(r.get('DATA_ABERTURA')), 'objetivo': ocultar_pacientes(mascarar_cpf(r.get('OBJETIVO', ''))),
            'modalidade': r.get('MODALIDADE'), 'vencedores': [], 'itens': [], 'empenhos': [],
        }
        try:
            h = p.html('Licitacoes.aspx', clique(html, g1 + '$cell0_8$TC$btnLicita', focado=i, grade=g1))
            ven, _ = linhas_grade(h, 'ASPxGridView2')
            lic['vencedores'] = [{'data': data_iso(v[0]), 'vencedor': v[1], 'documento': documento(v[2]), 'valor': num(v[3])} for v in (ven or []) if len(v) >= 4 and v[1]]
            itens, pg = linhas_grade(h, 'ASPxGridViewItens')
            if not itens:
                h2 = p.html('Licitacoes.aspx', clique(h, PRE + 'ASPxButton12', imagem=False))
                itens, pg = linhas_grade(h2, 'ASPxGridViewItens')
            lic['itens'] = [{'item': x[0], 'descricao': ocultar_pacientes(mascarar_cpf(x[1])), 'quantidade': num(x[2]) or None, 'unidade': x[3] or None,
                             'vencedor': x[4] or None, 'documento': documento(x[5]), 'homologacao': data_iso(x[6]), 'valor': num(x[7]) or None}
                            for x in (itens or []) if len(x) >= 8 and x[1]]
            if pg:
                lic['avisoItens'] = pg
            h = p.html('Licitacoes.aspx', clique(html, g1 + '$cell0_10$TC$ASPxButton17', focado=i, grade=g1, imagem=False))
            mov, pg = linhas_grade(h, 'ASPxGridViewMovimento')
            lic['empenhos'] = [{'orgao': x[0], 'rubrica': x[1], 'rubricaDesc': x[2], 'proj': x[3], 'projDesc': x[4], 'fornecedor': x[5],
                                'empenho': int(re.sub(r'\D', '', x[6]) or 0), 'vinculo': x[7], 'data': data_iso(x[9]), 'empenhado': num(x[10])}
                               for x in (mov or []) if len(x) >= 11]
            if pg:
                lic['avisoEmpenhos'] = pg
        except Exception as e:  # noqa: BLE001
            log(f'    ⚠ licitação {lic["codigo"]}/{lic["ano"]}: {e}')
        lics.append(lic)
        if (i + 1) % 10 == 0:
            log(f'    {i + 1}/{len(rows)} licitações')
    gravar(pasta / 'licitacoes.json', {'licitacoes': lics})
    return lics


def coletar_contratos(p, pasta):
    html = p.html('Contratosweb.aspx')
    b, ct, cd = p.req('Contratosweb.aspx', clique(html, 'ctl00$MainContent$ImageButton16'))
    _, rows = tabela(ler_csv_exportado(b), 'TERMO')
    out = []
    for r in rows:
        out.append({
            'termo': r.get('TERMO'), 'numero': r.get('Nº'), 'assinatura': data_iso(r.get('ASSINATURA')), 'inicio': data_iso(r.get('Inicio')),
            'fim': data_iso(r.get('Final')), 'modalidade': r.get('MODALIDADE'), 'edital': r.get('EDITAL'),
            'objeto': ocultar_pacientes(mascarar_cpf(r.get('OBJETO', ''))), 'contratado': r.get('DESCRICAO'),
            'cnpj': documento(r.get('CNPJ')), 'cpf': documento(r.get('CPF')), 'valor': num(r.get('VALOR')),
            'contratoId': r.get('CONTRATOID'), 'aditivoId': r.get('ADITIVOID'),
        })
    gravar(pasta / 'contratos.json', {'contratos': out})
    return out


def coletar_diarias(p, pasta):
    html = p.html('Diarias.aspx')
    b, ct, cd = p.req('Diarias.aspx', clique(html, 'ctl00$MainContent$ImageButton16'))
    _, rows = tabela(ler_csv_exportado(b), 'IDENTIFICAÇÃO')
    out = []
    for r in rows:
        out.append({
            'cargo': r.get('CARGO / BENEFICIADO'), 'dataInicial': data_iso(r.get('DATA INICIAL')), 'dataFinal': data_iso(r.get('DATA FINAL')),
            'motivo': ocultar_pacientes(mascarar_cpf(r.get('MOTIVO', ''))), 'quantidade': num(r.get('NUM. DIARIAS')),
            'destino': r.get('DESTINO'), 'valor': num(r.get('VALOR')),
        })
    gravar(pasta / 'diarias.json', {'diarias': out})
    return out


def coletar_api(p, pasta, ano):
    corpo = json.dumps({'banco': {'banco': 'NONOAI', 'numero': 1}}).encode()
    req = urllib.request.Request(API.format(ano=ano), corpo, {'User-Agent': UA, 'Content-Type': 'application/json', 'Accept': 'application/json'})
    with p.op.open(req, timeout=300) as r:
        dados = json.loads(r.read())
    lista = dados if isinstance(dados, list) else next((v for v in dados.values() if isinstance(v, list)), [])
    out = [[int(re.sub(r'\D', '', str(x.get('empenho'))) or 0), espacos(x.get('credor')), (x.get('data_liquidacao') or '')[:10] if x.get('data_liquidacao') not in (None, 'None') else None,
            (x.get('data_pagamento') or '')[:10] if x.get('data_pagamento') not in (None, 'None') else None,
            num(x.get('empenhado')), num(x.get('liquidado')), num(x.get('pago'))] for x in lista]
    gravar(pasta / f'api-{ano}.json', {'colunas': ['empenho', 'credor', 'dataLiquidacao', 'dataPagamento', 'empenhado', 'liquidado', 'pago'], 'linhas': out})
    return out


def coletar_planilha_pessoal(p, pasta, ano, mes):
    html = p.html('WebPessoal.aspx')
    d = campos(html)
    d['ctl00$MainContent$Dp_mes'] = str(mes)
    d['ctl00$MainContent$Dp_Ano'] = str(ano)
    d['ctl00$MainContent$Confirma'] = 'Confirma'
    h = p.html('WebPessoal.aspx', d)
    rows, _ = linhas_grade(h, 'ASPxGridView1')
    arquivos = [r for r in (rows or []) if r and r[0]]
    out = []
    for k, r in enumerate(arquivos):
        b, ct, cd = p.req('WebPessoal.aspx', clique(h, f'ctl00$MainContent$ASPxGridView1$cell{k}_0$TC$ASPxButton2', focado=k,
                                                     grade='ctl00$MainContent$ASPxGridView1', imagem=False))
        nome = re.sub(r'[^\w.\-]', '_', r[0])
        if b[:4] == b'%PDF':
            (pasta / 'pessoal').mkdir(parents=True, exist_ok=True)
            (pasta / 'pessoal' / nome).write_bytes(b)
        out.append({'arquivo': r[0], 'tamanho': r[1] if len(r) > 1 else None, 'modificado': r[2] if len(r) > 2 else None, 'pdf': b[:4] == b'%PDF', 'bytes': len(b)})
    return out


# ----------------------------------------------------------------------------- execução
def gravar(caminho, obj):
    caminho.parent.mkdir(parents=True, exist_ok=True)
    tmp = caminho.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tmp.replace(caminho)


def main():
    from pathlib import Path
    ap = argparse.ArgumentParser()
    ap.add_argument('--ano', type=int, default=int(time.strftime('%Y')))
    ap.add_argument('--saida', default='ingest/cache/sinsoft')
    ap.add_argument('--teste', action='store_true')
    ap.add_argument('--max-credores', type=int, default=None)
    ap.add_argument('--minutos', type=float, default=150, help='tempo máximo para os credores (o resto fica para a próxima)')
    ap.add_argument('--so', default='', help='lista: fornecedores,credores,licitacoes,contratos,diarias,api,pessoal')
    a = ap.parse_args()
    pasta = Path(a.saida) / str(a.ano)
    pasta.mkdir(parents=True, exist_ok=True)
    so = set(filter(None, a.so.split(',')))
    quer = lambda k: not so or k in so  # noqa: E731
    t0 = time.time()
    log = lambda *x: print(*x, flush=True)  # noqa: E731
    p = Portal(log=log)
    p.iniciar()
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

    if quer('api'):
        for an in (a.ano, a.ano - 1):
            r = etapa(f'API pagamentos {an}', lambda an=an: coletar_api(p, pasta if an == a.ano else Path(a.saida) / str(an), an))
            if r is not None:
                log(f'    {len(r)} registros')
    if quer('contratos'):
        r = etapa('contratos', lambda: coletar_contratos(p, pasta))
        if r and a.teste:
            log('    amostra:', json.dumps(r[:2], ensure_ascii=False)[:600])
    if quer('diarias'):
        r = etapa('diárias', lambda: coletar_diarias(p, pasta))
        if r and a.teste:
            log('    amostra:', json.dumps(r[:3], ensure_ascii=False)[:900])
    if quer('pessoal'):
        mes_ref = int(time.strftime('%m')) - 1 or 12
        r = etapa('planilha de pessoal', lambda: coletar_planilha_pessoal(p, pasta, a.ano if mes_ref != 12 or time.strftime('%m') == '12' else a.ano - 1, mes_ref))
        if r is not None:
            log('    ', r)
    if quer('licitacoes'):
        r = etapa('licitações', lambda: coletar_licitacoes(p, pasta, a.ano, limite=3 if a.teste else None, log=log))
        if r and a.teste:
            for l in r:
                log('    amostra:', json.dumps({**l, 'itens': l['itens'][:3], 'empenhos': l['empenhos'][:3]}, ensure_ascii=False)[:1500])
    if quer('credores') or quer('fornecedores'):
        res = etapa('lista de credores', lambda: coletar_fornecedores(p, pasta))
        if res and quer('credores'):
            html, forn, meta = res
            log(f'    {len(forn)} credores, dados até {meta.get("ate")}')
            (pasta / 'credores').mkdir(exist_ok=True)
            if a.teste:
                alvo = [forn[i] for i in sorted({0, 3, 4, len(forn) // 2, len(forn) - 1}) if i < len(forn)]
                alvo += sorted(forn, key=lambda f: -f['empenhado'])[:2]
            else:
                alvo = forn
            feitos = pulados = 0
            for f in alvo:
                if a.max_credores is not None and feitos >= a.max_credores:
                    break
                if time.time() - t0 > a.minutos * 60:
                    log(f'    ⏱ tempo esgotado: {len(alvo) - feitos - pulados} credores ficam para a próxima coleta')
                    break
                arq = pasta / 'credores' / f'{f["codigo"]}.json'
                if not a.teste and arq.exists():
                    try:
                        velho = json.loads(arq.read_text(encoding='utf-8'))
                        if velho.get('assinatura') == [f['empenhado'], f['liquidado'], f['pago'], f['restos']] and velho.get('confere'):
                            pulados += 1
                            continue
                    except Exception:  # noqa: BLE001
                        pass
                try:
                    c = coletar_credor(p, html, f, log)
                except Exception as e:  # noqa: BLE001
                    log(f'    ⚠ credor {f["codigo"]} {f["nome"][:30]}: {e}')
                    continue
                if not c['confere']:
                    log(f'    ⚠ credor {f["codigo"]}: o portal devolveu "{c["arquivo"]}" (esperado "{f["nome"]}")')
                gravar(arq, c)
                feitos += 1
                if a.teste:
                    log(f'    [{f["indice"]}] {f["nome"][:40]} confere={c["confere"]} órgãos={len(c["orgaos"])} lançamentos={len(c["lancamentos"])} aviso={c["aviso"]}')
                    log('      ', json.dumps({**c, 'lancamentos': c['lancamentos'][:4]}, ensure_ascii=False)[:1400])
                elif feitos % 50 == 0:
                    log(f'    {feitos} credores baixados, {pulados} sem mudança ({p.n} requisições, {time.time() - t0:.0f} s)')
            log(f'    credores: {feitos} baixados, {pulados} sem mudança')
    log(f'fim: {p.n} requisições em {time.time() - t0:.0f} s; erros: {erros or "nenhum"}')
    return 1 if erros and not a.teste else 0


if __name__ == '__main__':
    sys.exit(main())
