#!/usr/bin/env python3
"""Sonda (diagnóstico): abre o detalhe de uma pessoa na grade de servidores da Câmara e imprime o texto,
para ver se o portal mostra as rubricas (FG, previdência, imposto de renda). Não grava nada."""
import re, sys
from playwright.sync_api import sync_playwright

URL = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/WebPessoal.aspx'
with sync_playwright() as p:
    nav = p.chromium.launch()
    ctx = nav.new_context(locale='pt-BR', viewport={'width': 1600, 'height': 1000})
    page = ctx.new_page()
    page.set_default_timeout(45000)
    page.goto(URL, wait_until='networkidle')
    linhas = page.locator('table[id$="ASPxGridView1_DXMainTable"] tr[id*="DXDataRow"]')
    alvo = None
    for i in range(linhas.count()):
        t = linhas.nth(i).inner_text()
        if 'CLAIRIANE' in t or 'AGENTE LEGISLATIVO' in t:
            alvo = linhas.nth(i); break
    alvo = alvo or linhas.first
    print('linha:', alvo.inner_text().replace('\n', ' | ')[:200])
    btn = alvo.locator('input, img, a').last
    print('botão:', btn.evaluate('e => e.outerHTML')[:400])
    novas = []
    ctx.on('page', lambda pg: novas.append(pg))
    antes = page.content()
    btn.click(force=True)
    page.wait_for_timeout(6000)
    try: page.wait_for_load_state('networkidle', timeout=15000)
    except Exception: pass
    alvo_pg = novas[-1] if novas else page
    if novas:
        try: alvo_pg.wait_for_load_state('networkidle', timeout=20000)
        except Exception: pass
    print('URL depois:', alvo_pg.url, '| abas novas:', len(novas))
    corpo = alvo_pg.inner_text('body')
    i = max(corpo.find('PROVENTO'), corpo.find('Provento'), corpo.find('RUBRICA'), corpo.find('Rubrica'), 0)
    print('=== texto (trecho) ===')
    print(corpo[max(0, i - 1500): i + 4000])
    for fr in alvo_pg.frames[1:]:
        try: print('=== frame', fr.url, '===\n', fr.inner_text('body')[:3000])
        except Exception as e: print('frame', fr.url, e)
    # popups DevExpress dentro da mesma página
    for sel in ['.dxpc-content', '.dxpcLite', '[id*="PopupControl"]', '[id*="ASPxPopup"]']:
        for el in alvo_pg.locator(sel).all()[:3]:
            try:
                txt = el.inner_text()
                if txt.strip(): print('=== popup', sel, '===\n', txt[:3000])
            except Exception: pass
    nav.close()
