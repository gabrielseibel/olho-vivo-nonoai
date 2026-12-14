#!/usr/bin/env python3
"""Folha da Câmara de Vereadores de Nonoai, lida no portal da Câmara com um navegador (Playwright).

A página "Informações dos servidores" da Câmara (Pessoal_Legislativo.ASPX) é uma grade DevExpress que
troca de período e de página por callbacks do próprio navegador; por isso aqui se usa o Chromium.

  python3 scripts/camara_folha.py --anos 2026,2025,2024 [--limite-min 25]

Para cada mês publicado pela Câmara nesses anos, lê a grade (nome, admissão, função, padrão, setor,
valor contratual, total de proventos) e abre o detalhe de cada pessoa ("Detalhamento Nominal da Folha"):
- proventos separados em salário, adicionais, horas extras, função gratificada (FG) e outros;
- descontos legais = imposto de renda + previdência. Os outros descontos (empréstimos, pensão etc.)
  não são lidos, e o nome das rubricas só é guardado no caso das FG.
Grava em "camara" de ingest/cache/sinsoft/<ano>/folha/<mm>.json. Meses já lidos (com o detalhe) não são
relidos, exceto os dois mais recentes do ano corrente. Para no limite de tempo e continua na próxima vez.
"""
import argparse, datetime as dt, json, re, sys, time, unicodedata
from pathlib import Path

URL = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/WebPessoal.aspx'
VERSAO = 2  # sobe quando a leitura do detalhe muda: os meses lidos com versão menor são relidos
GRADE = 'table[id$="ASPxGridView1_DXMainTable"]'
LINHAS = f'{GRADE} tr[id*="DXDataRow"]'

PARTES = [  # a primeira que casar vale; nomes que revelam a vida pessoal (maternidade, doença…) caem em "outros"
    ('outros', r'MATERNIDADE|DOENCA|FAMILIA|NATALIDADE|FUNERAL|ANIVERSARIO|PENSAO'),
    ('gratificacoes', r'FUNCAO GRATIF|\bF\.?G\.?\b|\bFG ?\d|GRATIFICA|\bGRAT\b'),
    ('salario', r'^(VENCIMENTO|SUBSIDIO|SALARIO|PROVENTO|REMUNERACAO|CARGO EM COMISS|C\.?C\.? ?\d|CC\b)'),
    ('adicionais', r'ANUENIO|TRIENIO|QUINQUENIO|INSALUBRIDADE|PERICULOSIDADE|ADICIONAL|ASSIDUIDADE|QUEBRA DE CAIXA|AVANCO'),
    ('extras', r'HORA[S]? EXTRA|CONVOCA|PLANTAO|SOBREAVISO|SESSAO EXTRA'),
]
LEGAIS = re.compile(r'I\.?\s?R\.?\s?R\.?\s?F|IMPOSTO DE RENDA|\bINSS\b|PREVID|FUNDO MUNICIPAL|RPPS|REGIME PROPRIO')


def sem_acento(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t or '') if unicodedata.category(c) != 'Mn')


def num(v):
    s = str(v or '').strip()
    neg = '-' in s
    s = re.sub(r'[^\d,.]', '', s)
    if ',' in s:
        s = s.replace('.', '').replace(',', '.')
    try:
        x = float(s)
    except ValueError:
        return 0.0
    return -x if neg else x


# ----------------------------------------------------------------------------- página
def campo_periodo(page):
    for el in page.locator('input[type="text"]').all():
        v = (el.input_value() or '').strip()
        if re.fullmatch(r'\d{2}/\d{4}', v):
            return el, (el.get_attribute('id') or '')[:-2]
    raise RuntimeError('não achei o campo Período')


def periodos(page):
    _, pre = campo_periodo(page)
    page.locator(f'#{pre}_B-1').click()
    page.wait_for_timeout(600)
    itens = page.locator(f'#{pre}_DDD_L td').all_inner_texts()
    page.keyboard.press('Escape')
    vistos, out = set(), []
    for x in (i.strip() for i in itens):
        if re.fullmatch(r'\d{2}/\d{4}', x) and x not in vistos:  # 12/AAAA aparece duas vezes (13º): vale a folha mensal, a primeira
            vistos.add(x)
            out.append(x)
    return out


def esperar_grade(page):
    page.wait_for_selector(LINHAS, timeout=45000)
    page.wait_for_timeout(300)


def escolher(page, alvo):
    el, pre = campo_periodo(page)
    if el.input_value().strip() == alvo:
        return
    page.locator(f'#{pre}_B-1').click()
    page.wait_for_timeout(500)
    page.locator(f'#{pre}_DDD_L td', has_text=re.compile(rf'^\s*{re.escape(alvo)}\s*$')).first.click()
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(1200)
    el, _ = campo_periodo(page)
    if el.input_value().strip() != alvo:
        raise RuntimeError(f'o período ficou em {el.input_value()} (pedido {alvo})')
    esperar_grade(page)


def resumo_pager(page):
    t = page.locator('.dxp-summary').first.inner_text() if page.locator('.dxp-summary').count() else ''
    m = re.search(r'Page (\d+) of (\d+) \((\d+) items\)', t)
    return tuple(int(x) for x in m.groups()) if m else (1, 1, None)


def ir_pagina(page, n):
    if resumo_pager(page)[0] == n:
        return
    page.locator('.dxp-num', has_text=re.compile(rf'^\s*{n}\s*$')).first.click()
    page.wait_for_function(f"() => /Page {n} of/.test(document.querySelector('.dxp-summary')?.innerText || '')", timeout=30000)
    page.wait_for_timeout(400)


def celulas(tr):
    return [x.strip() for x in tr.locator(':scope > td').all_inner_texts()]


DETALHE = '#MainContent_ASPxPageControl1_C1'  # aba "Informações do Funcionário"


def voltar(page):
    """Volta para a aba da grade (no próprio navegador, sem recarregar: fica a mesma página e o mesmo período)."""
    page.evaluate("() => { const pc = window['MainContent_ASPxPageControl1']; if (pc && pc.SetActiveTabIndex) pc.SetActiveTabIndex(0); }")
    try:
        page.wait_for_selector(LINHAS, state='visible', timeout=6000)
    except Exception:  # noqa: BLE001
        page.evaluate("""() => { const v = [...document.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.trim() === 'Voltar' && e.offsetParent);
                                 if (v) v.click(); }""")
        esperar_grade(page)


def detalhe(page, i):
    """Abre o detalhe da i-ésima linha da página atual; devolve [(descrição, valor)] e volta para a grade."""
    page.evaluate(f"() => document.querySelectorAll('{DETALHE} tr').forEach(t => t.setAttribute('data-velho', '1'))")
    page.locator(LINHAS).nth(i).locator('img').last.click(force=True)
    page.wait_for_function(
        f"""() => {{ const c = document.querySelector('{DETALHE}');
                     return !!c && c.offsetParent !== null && /Detalhamento Nominal/.test(c.innerText)
                       && [...c.querySelectorAll('tr:not([data-velho])')].some(t => /R\\$/.test(t.innerText)); }}""", timeout=30000)
    texto = page.locator(DETALHE).inner_text()
    itens = []
    for l in texto.splitlines():
        m = re.match(r'^\s*(.+?)\t\s*[-\d.,]*\s*\t.*?\t\s*(-?\s*R\$\s*-?[\d.,]+)\s*$', l)
        if m:
            itens.append((m.group(1).strip(), num(m.group(2))))
    voltar(page)
    return itens


def ler_mes(page, alvo, com_detalhe=True):
    escolher(page, alvo)
    _, paginas, itens = resumo_pager(page)
    pessoas = []
    for n in range(1, paginas + 1):
        ir_pagina(page, n)
        qtd = page.locator(LINHAS).count()
        for i in range(qtd):
            ir_pagina(page, n)  # depois do "Voltar" a grade pode ter voltado para a primeira página
            c = celulas(page.locator(LINHAS).nth(i))
            if len(c) < 8 or not c[0]:
                continue
            nome, admissao, funcao, _h, padrao, setor, contratual, proventos = c[:8]  # c[8]: total de descontos, não usado
            x = {'nome': nome, 'admissao': admissao, 'funcao': funcao, 'padrao': padrao, 'setor': setor,
                 'contratual': num(contratual), 'proventos': num(proventos), 'rubricas': None}
            if com_detalhe:
                try:
                    x['rubricas'] = detalhe(page, i)
                except Exception as e:  # noqa: BLE001
                    print(f'    detalhe de {nome[:20]} falhou: {str(e)[:80]}')
                    page.goto(URL, wait_until='networkidle')
                    escolher(page, alvo)
            pessoas.append(x)
    if itens is not None and len(pessoas) != itens:
        raise RuntimeError(f'li {len(pessoas)} de {itens} linhas')
    return pessoas


# ----------------------------------------------------------------------------- conversão
SIGLAS = {'FUNPREV', 'FG', 'CC', 'IPE', 'INSS', 'RPPS'}
OUTRAS = set()  # nomes de rubricas que caíram em "outros" (só os nomes, para o log)


def nome_rubrica(desc):
    """'FUNÇAO GRATIFICADA' → 'Função gratificada'; 'GRATIFICAÇÃO MEMBRO CONSELHO FUNPREV' → 'Gratificação membro conselho FUNPREV'."""
    s0 = re.sub(r'^grat\.\s*', 'gratificação ', re.sub(r'\s+', ' ', desc).strip().lower())
    ps = s0.replace('funçao', 'função').replace('funcao', 'função').split(' ')
    ps = [w.upper() if re.sub(r'\d', '', w.upper()) in SIGLAS else w for w in ps]
    s = ' '.join(ps)
    return s[:1].upper() + s[1:]


def classificar(rubricas, bruto):
    """Rubricas do detalhe → partes do salário, nomes das FG e descontos legais."""
    partes, fg, legais = {}, [], 0.0
    for desc, valor in rubricas:
        d = sem_acento(desc.upper())
        if valor < 0:
            if LEGAIS.search(d):
                legais += -valor
            continue
        parte = next((p for p, r in PARTES if re.search(r, d)), None)
        if parte is None:
            OUTRAS.add(d)
            parte = 'outros'
        partes[parte] = round(partes.get(parte, 0) + valor, 2)
        if parte == 'gratificacoes':
            fg.append(nome_rubrica(desc))
    soma = sum(partes.values())
    if abs(soma - bruto) > 0.05:  # o total da grade manda; a diferença vai para "outros"
        partes['outros'] = round(partes.get('outros', 0) + bruto - soma, 2)
        if partes['outros'] <= 0.004:
            partes.pop('outros')
    return partes, fg, round(legais, 2)


def para_bruto(pessoas, ano, mes):
    out, fora = [], {'aposentadosPensionistas': {'n': 0, 'total': 0.0}, 'estagiariosAprendizes': {'n': 0, 'total': 0.0}}
    for x in pessoas:
        s, f, pd = sem_acento(x['setor'].upper()), sem_acento(x['funcao'].upper()), x['padrao'].upper().replace(' ', '')
        bruto = round(x['proventos'], 2)
        if re.search(r'ESTAGI|APRENDIZ', s + ' ' + f):
            fora['estagiariosAprendizes']['n'] += 1
            fora['estagiariosAprendizes']['total'] += bruto
            continue
        if bruto <= 0:
            continue
        cc = re.match(r'CC0?(\d+)', pd)
        lotacao = 'PODER LEGISLATIVO/Câmara Municipal de Vereadores'
        if re.search(r'APOSENTAD|PENSIONIST|INATIV', s + ' ' + f):
            pens = 'PENSION' in s + f
            regime, funcao, lotacao = ('Pensionista' if pens else 'Aposentado'), ('Pensionista' if pens else 'Aposentado(a)'), 'APOSENTADOS E PENSIONISTAS'
        elif re.search(r'VEREADOR', s + ' ' + f):
            regime = 'Agente político'
            funcao = 'Vereadores' if re.fullmatch(r'VEREADOR(ES|A)?', f) else 'Presidente da Câmara (vereador)' if 'PRESIDENTE' in f else x['funcao']
        elif cc:
            regime, funcao = 'Cargo em comissão', f'CC{int(cc.group(1))} - {x["funcao"]}'
        elif re.search(r'EFETIV|CONCURSAD|PADRAO', s + ' ' + pd):
            regime, funcao = 'Efetivo', x['funcao']
        else:
            regime, funcao = 'Não informado no portal', x['funcao']
        if x.get('rubricas'):
            partes, fg, legais = classificar(x['rubricas'], bruto)
        else:
            partes = {'salario': round(min(x['contratual'], bruto), 2)}
            if bruto - partes['salario'] > 0.004:
                partes['outros'] = round(bruto - partes['salario'], 2)
            fg, legais = [], None
        out.append({'nome': x['nome'], 'funcao': funcao, 'lotacao': lotacao, 'regime': regime, 'admissao': x['admissao'],
                    'rescisao': '', 'bruto': bruto, 'descontos': legais, 'partes': partes, 'fg': fg})
    for g in fora.values():
        g['total'] = round(g['total'], 2)
    return {'referencia': f'{ano}-{mes:02d}', 'pessoas': out, 'fora': fora, 'detalhe': all(x.get('rubricas') for x in pessoas), 'versao': VERSAO}


# ----------------------------------------------------------------------------- execução
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--anos', required=True)
    ap.add_argument('--dir', default='ingest/cache/sinsoft')
    ap.add_argument('--limite-min', type=float, default=25)
    ap.add_argument('--sem-detalhe', action='store_true')
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    t0 = time.time()
    hoje = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3)))
    anos = [int(x) for x in a.anos.split(',') if x]
    falhas = feitos = 0
    with sync_playwright() as p:
        nav = p.chromium.launch()
        page = nav.new_page(locale='pt-BR', viewport={'width': 1600, 'height': 1000})
        page.set_default_timeout(45000)
        page.goto(URL, wait_until='networkidle')
        disponiveis = periodos(page)
        print('períodos publicados pela Câmara:', ', '.join(disponiveis[:16]), '…')
        fila = [x for x in disponiveis if int(x[3:]) in anos]
        for alvo in fila:  # do mais recente para o mais antigo
            mes, ano = int(alvo[:2]), int(alvo[3:])
            arq = Path(a.dir) / str(ano) / 'folha' / f'{mes:02d}.json'
            atual = json.loads(arq.read_text(encoding='utf-8')) if arq.exists() else {}
            recente = ano == hoje.year and mes >= hoje.month - 2
            cam = atual.get('camara') or {}
            if cam.get('detalhe') and cam.get('versao', 1) >= VERSAO and not recente:
                continue
            if (time.time() - t0) / 60 > a.limite_min:
                print(f'  … limite de {a.limite_min:.0f} min: {alvo} e os anteriores ficam para a próxima vez')
                break
            try:
                page.goto(URL, wait_until='networkidle')
                pessoas = ler_mes(page, alvo, com_detalhe=not a.sem_detalhe)
            except Exception as e:  # noqa: BLE001
                print(f'  ✖ {alvo}: {str(e)[:160]}')
                falhas += 1
                continue
            folha = para_bruto(pessoas, ano, mes)
            atual['camara'] = folha
            arq.parent.mkdir(parents=True, exist_ok=True)
            arq.write_text(json.dumps(atual, ensure_ascii=False, indent=0), encoding='utf-8')
            feitos += 1
            from collections import Counter
            print(f'  ✓ {alvo}: {len(folha["pessoas"])} pessoas, R$ {sum(x["bruto"] for x in folha["pessoas"]):,.2f}; '
                  f'vínculos {dict(Counter(x["regime"] for x in folha["pessoas"]))}; '
                  f'FG {sum(1 for x in folha["pessoas"] if x["fg"])}; detalhe {"sim" if folha["detalhe"] else "incompleto"}; '
                  f'{(time.time() - t0) / 60:.1f} min')
        nav.close()
    # pendências (meses ainda sem o detalhe): o workflow roda de novo enquanto este arquivo existir
    pend = Path(a.dir) / 'folha-pendente.txt'
    def lido(x):
        arq = Path(a.dir) / x[3:] / 'folha' / f'{x[:2]}.json'
        cam = (json.loads(arq.read_text(encoding='utf-8')).get('camara') or {}) if arq.exists() else {}
        return bool(cam.get('detalhe')) and cam.get('versao', 1) >= VERSAO
    faltam = [x for x in fila if not lido(x)]
    if faltam:
        pend.write_text('Câmara, meses sem o detalhe: ' + ' '.join(faltam) + '\n', encoding='utf-8')
        print(f'faltam {len(faltam)} mês(es) da Câmara: {" ".join(faltam)}')
    elif pend.exists():
        pend.unlink()
    if OUTRAS:
        print('rubricas em "outros valores":', ', '.join(sorted(OUTRAS)))
    print(f'fim: {feitos} mês(es) lido(s), {falhas} com erro')
    return 1 if falhas and not feitos else 0


if __name__ == '__main__':
    sys.exit(main())
