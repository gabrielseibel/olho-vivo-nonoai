import time
from playwright.sync_api import sync_playwright
URL = 'https://sistema.sinsoft.com.br/portal.camara.nonoai-rs/WebPessoal.aspx'
with sync_playwright() as p:
    nav = p.chromium.launch(); page = nav.new_page(viewport={'width': 1600, 'height': 1000}); page.set_default_timeout(30000)
    page.goto(URL, wait_until='networkidle')
    t = time.time()
    page.locator('table[id$="ASPxGridView1_DXMainTable"] tr[id*="DXDataRow"]').nth(4).locator('img').last.click(force=True)
    page.wait_for_selector('text=Detalhamento Nominal'); print('detalhe em', round(time.time() - t, 1), 's; url', page.url)
    for h in page.evaluate("""() => [...document.querySelectorAll('*')].filter(e => e.children.length < 3 && /Voltar/.test(e.textContent || e.value || '')).slice(0, 8).map(e => e.outerHTML.slice(0, 300))"""): print('VOLTAR:', h)
    for h in page.evaluate("""() => [...document.querySelectorAll('[id*=ASPxPageControl1_T]')].slice(0, 12).map(e => e.id + ' | ' + (e.offsetParent ? 'visível' : 'oculto') + ' | ' + e.textContent.trim().slice(0, 40))"""): print('ABA:', h)
    print('linhas da grade visíveis:', page.locator('table[id$="ASPxGridView1_DXMainTable"] tr[id*="DXDataRow"]').first.is_visible())
    nav.close()
