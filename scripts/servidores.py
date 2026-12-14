#!/usr/bin/env python3
"""Servidores e salários da Prefeitura de Gaurama (Portal da Transparência, Relação de Servidores/Remunerações).

Roda no GitHub Actions antes do `npm run ingest`. Lê a folha do mês mais recente publicado:
nome, função, lotação, regime, admissão e total de proventos (bruto), mais o detalhe de cada linha
para separar salário, adicionais, horas extras e funções gratificadas (FG).

Privacidade, decidida aqui na coleta (nada além disto é gravado):
- descontos (pensão alimentícia, empréstimos, IR...) não são lidos;
- parcelas que revelam vida pessoal (salário-maternidade, abono de aniversário etc.) entram somadas em "outros";
- aposentados, pensionistas, estagiários e menores aprendizes não são listados por nome, só em totais;
- CPF nunca é gravado.

Coleta a Prefeitura e a Câmara de Vereadores (mesma página, campo "Entidade").
Saída: ingest/cache/servidores.json. Se a coleta falhar ou vier incompleta, mantém o arquivo anterior.
Testes: --somente camara --saida arquivo.json --forcar
"""
import datetime as dt, http.cookiejar, json, os, re, ssl, sys, time, urllib.parse, urllib.request
from bs4 import BeautifulSoup

URL = 'https://sistema.gaurama.rs.gov.br:8181/sys523/publico/remuneracao.xhtml'
SAIDA = 'ingest/cache/servidores.json'
UA = 'Mozilla/5.0 (X11; Linux x86_64) OlhoVivoGaurama/1.0 (+https://github.com/gabrielseibel/olho-vivo-gaurama)'
MAX_DIAS = int(os.environ.get('SERVIDORES_MAX_DIAS', '6'))  # recoleta o mesmo mês depois de N dias
MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

PARTES = [  # (parte, regex sobre o nome do evento); a primeira que casar vale
    ('gratificacoes', re.compile(r'fun[cç][aã]o gratif|\bfg ?\d|\bfg\b|dire[cç][aã]o de escola|coordena|gratifica[cç][aã]o', re.I)),
    ('salario', re.compile(r'^(sal[aá]rio normal|subs[ií]dio|vencimento)', re.I)),
    ('adicionais', re.compile(r'anu[eê]nio|tri[eê]nio|qui[nq][uü]?[eê]nio|insalubridade|periculosidade|adicional noturno|quebra de caixa|assiduidade', re.I)),
    ('extras', re.compile(r'hora extra|convoca[cç][aã]o|plant[aã]o|sobreaviso', re.I)),
]
FORA_APOSENTADOS = re.compile(r'inativ|pensionist', re.I)
FORA_ESTUDANTES = re.compile(r'estagi|aprendiz', re.I)


def log(*a):
    print(*a, flush=True)


jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), urllib.request.HTTPSHandler(context=ssl.create_default_context()))


def req(dados=None, ajax=False):
    h = {'User-Agent': UA, 'Accept': '*/*', 'Accept-Language': 'pt-BR', 'Referer': URL}
    if ajax:
        h.update({'Faces-Request': 'partial/ajax', 'X-Requested-With': 'XMLHttpRequest'})
    corpo = urllib.parse.urlencode(dados).encode() if dados is not None else None
    if corpo:
        h['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
    for t in range(4):
        try:
            with op.open(urllib.request.Request(URL, corpo, h), timeout=120) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as e:
            log('  erro:', repr(e))
            time.sleep(5 * (t + 1))
    raise RuntimeError('portal não respondeu')


def campos(html):
    f = BeautifulSoup(html, 'html.parser').find('form', id='form1')
    d = {}
    for el in f.find_all(['input', 'select', 'textarea']):
        n = el.get('name')
        if not n or el.get('type') in ('submit', 'button', 'image', 'reset', 'file'):
            continue
        if el.name == 'select':
            o = el.find('option', selected=True) or el.find('option')
            d[n] = o.get('value', '') if o else ''
        else:
            d[n] = el.get('value', '')
    return d


def referencia(html):
    """Mês e ano selecionados por padrão (o mais recente publicado)."""
    s = BeautifulSoup(html, 'html.parser')
    mes = ano = None
    for sel in s.find_all('select'):
        ops = [o.get_text(strip=True) for o in sel.find_all('option')]
        marcada = sel.find('option', selected=True)
        if not marcada:
            continue
        if 'Janeiro' in ops and 'Dezembro' in ops:
            mes = int(marcada.get('value'))
        elif ops and all(re.fullmatch(r'20\d\d', o) for o in ops):
            ano = int(marcada.get('value'))
    return ano, mes


def ajax(base, evento, extra):
    d = dict(base)
    d.update({'javax.faces.partial.ajax': 'true', 'javax.faces.source': 'form1:tbl', 'javax.faces.partial.execute': 'form1:tbl',
              'javax.faces.partial.render': 'form1:tbl', 'javax.faces.behavior.event': evento, 'javax.faces.partial.event': evento,
              'form1:tbl_encodeFeature': 'true', 'form1:tbl_skipChildren': 'true', 'form1': 'form1'})
    d.update(extra)
    xml = req(d, ajax=True)
    m = re.search(r'<update id="[^"]*ViewState[^"]*"><!\[CDATA\[(.*?)\]\]>', xml, re.S)
    if m:
        base['javax.faces.ViewState'] = m.group(1)
    m = re.search(r'<update id="form1:tbl"><!\[CDATA\[(.*?)\]\]></update>', xml, re.S)
    return BeautifulSoup(m.group(1) if m else '', 'html.parser')


def valor(t):
    t = (t or '').replace('R$', '').replace('\xa0', '').strip()
    return float(t.replace('.', '').replace(',', '.')) if re.fullmatch(r'-?[\d.]+,\d{2}', t) else None


def detalhe(frag):
    """Proventos por evento (só a coluna de proventos) e o texto do cabeçalho (cargo/função)."""
    eventos, modo = [], None
    cab = ' '.join(frag.get_text(' ', strip=True).split())
    cab = cab.split(' Evento Proventos Descontos')[0]
    for tr in frag.find_all('tr'):
        c = [' '.join(td.get_text(' ', strip=True).split()) for td in tr.find_all(['td', 'th'], recursive=False)]
        if c[:3] == ['Evento', 'Proventos', 'Descontos']:
            modo = 'ev'
            continue
        if c[:1] == ['Data Inicial']:
            modo = None
            continue
        if modo == 'ev' and len(c) >= 2 and c[0] and not c[0].startswith('Total'):
            v = valor(c[1])
            if v:
                eventos.append((c[0], v))
    return eventos, cab


def rotulo_do_cabecalho(cab, chave):
    m = re.search(chave + r':\s*(.*?)\s*(?=(Servidor|Cargo|Lota[cç][aã]o|Fun[cç][aã]o|Classe|Padr[aã]o|Carga Hor[aá]ria|Matr[ií]cula|Admiss[aã]o|V[ií]nculo|Regime):|$)', cab)
    return m.group(1).strip()[:80] if m else ''


def selects(html):
    """Nomes dos campos de órgão, mês e ano no formulário (os ids do JSF mudam; procura pelo conteúdo)."""
    s = BeautifulSoup(html, 'html.parser')
    out = {}
    for sel in s.find_all('select'):
        ops = [o.get_text(strip=True) for o in sel.find_all('option')]
        if any('CAMARA' in o.upper() for o in ops):
            out['orgao'] = sel.get('name')
        elif 'Janeiro' in ops and 'Dezembro' in ops:
            out['mes'] = sel.get('name')
        elif ops and all(re.fullmatch(r'20\d\d', o) for o in ops):
            out['ano'] = sel.get('name')
    return out


def pesquisar(filtros):
    """Abre a página de novo (visão nova no servidor) e pesquisa com os filtros dados."""
    html = req()
    if not filtros:
        return html
    nomes = selects(html)
    d = campos(html)
    for k, v in filtros.items():
        d[nomes[k]] = str(v)
    d['form1:btnPesquisar:btnPesquisar'] = 'form1:btnPesquisar:btnPesquisar'
    return req(d)


def coletar_tabela(html):
    m = re.search(r'rowCount:(\d+)', html)
    total = int(m.group(1)) if m else 0
    base = campos(html)
    pessoas, fora = [], {'aposentadosPensionistas': {'n': 0, 'total': 0.0}, 'estagiariosAprendizes': {'n': 0, 'total': 0.0}}
    vistos = set()
    for first in range(0, total, 10):
        tb = ajax(base, 'page', {'form1:tbl_pagination': 'true', 'form1:tbl_first': str(first), 'form1:tbl_rows': '10'})
        for tr in tb.find_all('tr', attrs={'data-ri': True}):
            ri = int(tr['data-ri'])
            c = [' '.join(td.get_text(' ', strip=True).split()) for td in tr.find_all('td', recursive=False)]
            if len(c) < 8 or ri in vistos:
                continue
            vistos.add(ri)
            nome, funcao, lotacao, regime, admissao, rescisao, bruto = c[1], c[2], c[3], c[4], c[5], c[6], valor(c[7]) or 0.0
            eventos, _ = detalhe(ajax(base, 'rowToggle', {'form1:tbl_rowExpansion': 'true', 'form1:tbl_expandedRowIndex': str(ri)}))
            time.sleep(0.15)
            nomes_ev = ' '.join(e for e, _ in eventos)
            if FORA_APOSENTADOS.search(regime) or FORA_APOSENTADOS.search(lotacao) or re.search(r'sal[aá]rio de inativo|^pens[aã]o', nomes_ev, re.I):
                fora['aposentadosPensionistas']['n'] += 1
                fora['aposentadosPensionistas']['total'] += bruto
                continue
            if FORA_ESTUDANTES.search(regime) or FORA_ESTUDANTES.search(funcao) or re.search(r'bolsa (est[aá]gio|menor aprendiz)', nomes_ev, re.I):
                fora['estagiariosAprendizes']['n'] += 1
                fora['estagiariosAprendizes']['total'] += bruto
                continue
            partes = {'salario': 0.0, 'adicionais': 0.0, 'extras': 0.0, 'gratificacoes': 0.0, 'outros': 0.0}
            fg = []
            for ev, v in eventos:
                parte = next((p for p, rx in PARTES if rx.search(ev)), 'outros')
                partes[parte] += v
                if parte == 'gratificacoes':
                    fg.append(ev)
            pessoas.append({'nome': nome, 'funcao': funcao, 'lotacao': lotacao, 'regime': regime, 'admissao': admissao, 'rescisao': rescisao,
                            'bruto': round(bruto, 2), 'partes': {k: round(v, 2) for k, v in partes.items() if v}, 'fg': fg})
        if first % 50 == 0:
            log(f'  {len(vistos)}/{total}')
    if len(vistos) < total * 0.9:
        raise RuntimeError(f'coleta incompleta: {len(vistos)} de {total}')
    for g in fora.values():
        g['total'] = round(g['total'], 2)
    return total, pessoas, fora


def coletar_orgao(nome, valor_orgao):
    """Folha mais recente do órgão; se o mês padrão vier vazio (folha ainda não publicada), tenta os anteriores."""
    html = pesquisar({'orgao': valor_orgao} if valor_orgao != '0' else {})
    ano, mes = referencia(html)
    for _ in range(4):
        if re.search(r'rowCount:[1-9]', html):
            break
        mes, ano = (mes - 1, ano) if mes > 1 else (12, ano - 1)
        log(f'  {nome}: sem folha no mês seguinte; tentando {MESES[mes-1]}/{ano}')
        html = pesquisar({'orgao': valor_orgao, 'mes': mes, 'ano': ano})
    ano, mes = referencia(html)
    log(f'{nome}: folha de {MESES[mes-1]}/{ano}')
    total, pessoas, fora = coletar_tabela(html)
    log(f'  {len(pessoas)} pessoas listadas; fora da lista: {fora}')
    return {'referencia': f'{ano}-{mes:02d}', 'total': total, 'pessoas': pessoas, 'fora': fora}


def arg(nome, padrao=None):
    return sys.argv[sys.argv.index(nome) + 1] if nome in sys.argv else padrao


def main():
    saida = arg('--saida', SAIDA)
    somente = arg('--somente')  # prefeitura | camara (testes)
    html = req()
    ano, mes = referencia(html)
    if not ano or not mes:
        raise RuntimeError('não achei o mês de referência na página')
    ref = f'{ano}-{mes:02d}'
    log(f'Folha mais recente no portal: {MESES[mes-1]}/{ano}')
    ant = json.load(open(saida, encoding='utf-8')) if os.path.exists(saida) else {}
    if ant and '--forcar' not in sys.argv and not somente:
        idade = (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(ant.get('coletadoEm', '2000-01-01T00:00:00+00:00'))).days
        if ant.get('referencia') == ref and ant.get('camara') and idade < MAX_DIAS:
            log(f'Mesma folha já coletada há {idade} dia(s); nada a fazer.')
            return
    orgao = selects(html).get('orgao')
    s = BeautifulSoup(html, 'html.parser').find('select', attrs={'name': orgao}) if orgao else None
    valores = {('camara' if 'CAMARA' in o.get_text().upper() else 'prefeitura'): o.get('value') for o in (s.find_all('option') if s else [])}
    out = dict(ant) if somente else {}
    if somente != 'camara':
        p = coletar_orgao('Prefeitura', valores.get('prefeitura', '0'))
        out.update(p)
    if somente != 'prefeitura':
        if 'camara' in valores:
            try:
                out['camara'] = coletar_orgao('Câmara de Vereadores', valores['camara'])
            except Exception as e:  # a Câmara não pode derrubar a folha da prefeitura
                log('  Câmara: falhou ->', e)
                if ant.get('camara'):
                    out['camara'] = ant['camara']
        else:
            log('  Câmara: opção não encontrada no portal')
    out.update({'coletadoEm': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'), 'fonte': URL})
    os.makedirs(os.path.dirname(saida) or '.', exist_ok=True)
    json.dump(out, open(saida, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    log(f'✔ {saida}')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        log('✖ servidores:', e, '(mantido o arquivo anterior)')
        sys.exit(0)
