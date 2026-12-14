#!/usr/bin/env python3
"""Folha da Câmara de Vereadores de Nonoai, lida no portal da Câmara com um navegador (Playwright).

A página "Informações dos servidores" da Câmara (Pessoal_Legislativo.ASPX) é uma grade DevExpress que
troca de período e de página por callbacks do próprio navegador; por isso aqui se usa o Chromium.

  python3 scripts/camara_folha.py --anos 2026,2025,2024

Para cada ano escolhe o período: o mesmo mês da folha da prefeitura (ingest/cache/sinsoft/<ano>/pessoal.json),
ou o mais recente publicado pela Câmara naquele ano. Lê nome, admissão, função, padrão, setor, valor contratual e
total de proventos (os descontos não são lidos) e grava em "camara" de ingest/cache/sinsoft/<ano>/pessoal.json.
"""
import argparse, json, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from coletar_sinsoft import folha_camara_para_bruto, num  # noqa: E402

URL = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/WebPessoal.aspx'
GRADE = 'table[id$="ASPxGridView1_DXMainTable"]'


def campo_periodo(page):
    """O input do combo "Período" (valor MM/AAAA) e o prefixo do id do controle DevExpress."""
    for el in page.locator('input[type="text"]').all():
        v = (el.input_value() or '').strip()
        if re.fullmatch(r'\d{2}/\d{4}', v):
            return el, (el.get_attribute('id') or '')[:-2]
    raise RuntimeError('não achei o campo Período')


def periodos(page):
    el, pre = campo_periodo(page)
    page.locator(f'#{pre}_B-1').click()
    page.wait_for_timeout(600)
    itens = page.locator(f'#{pre}_DDD_L td').all_inner_texts()
    page.keyboard.press('Escape')
    return [x.strip() for x in itens if re.fullmatch(r'\d{2}/\d{4}', x.strip())]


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


def linhas(page):
    out = []
    for tr in page.locator(f'{GRADE} tr[id*="DXDataRow"]').all():
        c = [x.strip() for x in tr.locator(':scope > td').all_inner_texts()]
        if len(c) >= 8 and c[0]:
            nome, admissao, funcao, _h, padrao, setor, contratual, proventos = c[:8]  # c[8] = descontos: não usado
            out.append({'nome': nome, 'admissao': admissao, 'funcao': funcao, 'padrao': padrao, 'setor': setor,
                        'contratual': num(contratual), 'proventos': num(proventos)})
    return out


def resumo(page):
    t = page.locator('.dxp-summary').first.inner_text() if page.locator('.dxp-summary').count() else ''
    m = re.search(r'Page (\d+) of (\d+) \((\d+) items\)', t)
    return tuple(int(x) for x in m.groups()) if m else (1, 1, None)


def ler_periodo(page):
    pessoas = linhas(page)
    pag, total_pag, itens = resumo(page)
    for n in range(2, total_pag + 1):
        page.locator('.dxp-num', has_text=re.compile(rf'^\s*{n}\s*$')).first.click()
        page.wait_for_function(f"() => /Page {n} of/.test(document.querySelector('.dxp-summary')?.innerText || '')", timeout=20000)
        page.wait_for_timeout(400)
        pessoas += linhas(page)
    if itens is not None and len(pessoas) != itens:
        raise RuntimeError(f'li {len(pessoas)} de {itens} linhas')
    return pessoas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--anos', required=True)
    ap.add_argument('--dir', default='ingest/cache/sinsoft')
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    falhas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch()
        page = nav.new_page(locale='pt-BR')
        page.set_default_timeout(45000)
        page.goto(URL, wait_until='networkidle')
        disponiveis = periodos(page)
        print('períodos publicados pela Câmara:', disponiveis[:14], '…')
        for ano in [int(x) for x in a.anos.split(',') if x]:
            arq = Path(a.dir) / str(ano) / 'pessoal.json'
            if not arq.exists():
                print(f'  ✖ {ano}: {arq} não existe (leia antes a folha da prefeitura)')
                falhas += 1
                continue
            atual = json.loads(arq.read_text(encoding='utf-8'))
            ref = atual.get('referencia') or ''
            do_ano = [x for x in disponiveis if x.endswith(str(ano))]
            preferido = f'{ref[5:7]}/{ano}' if ref[:4] == str(ano) else None
            alvo = preferido if preferido in do_ano else (do_ano[0] if do_ano else None)
            if not alvo:
                print(f'  ✖ {ano}: a Câmara não publicou folha nesse ano')
                continue
            try:
                page.goto(URL, wait_until='networkidle')
                escolher(page, alvo)
                pessoas = ler_periodo(page)
            except Exception as e:  # noqa: BLE001
                print(f'  ✖ {ano} ({alvo}): {e}')
                falhas += 1
                continue
            mes, an = int(alvo[:2]), int(alvo[3:])
            folha = folha_camara_para_bruto(pessoas, an, mes)
            atual['camara'] = folha
            arq.write_text(json.dumps(atual, ensure_ascii=False, indent=0), encoding='utf-8')
            from collections import Counter
            print(f'  ✓ {ano}: folha {alvo} da Câmara, {len(folha["pessoas"])} pessoas na lista, '
                  f'R$ {sum(x["bruto"] for x in folha["pessoas"]):,.2f}; vínculos {dict(Counter(x["regime"] for x in folha["pessoas"]))}; '
                  f'fora da lista {folha["fora"]}')
        nav.close()
    return 1 if falhas else 0


if __name__ == '__main__':
    sys.exit(main())
