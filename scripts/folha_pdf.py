#!/usr/bin/env python3
"""Lê a folha publicada em PDF no portal de Nonoai ("Relação de servidores e remuneração", Sinsoft)
e grava ingest/cache/sinsoft/<ano>/pessoal.json no formato que ingest/pessoal.ts entende.

  python3 scripts/folha_pdf.py --ano 2025

O PDF traz, por matrícula: nome, cargo, horas, admissão, padrão (valor da tabela), vencimento, outros
(adicionais, gratificações, horas extras…) e descontos legais. Os descontos nunca são lidos.
Salário bruto do mês = vencimento + outros.

Vínculo (o PDF não diz o regime):
  - cargo em comissão: o padrão é exatamente um dos valores CC da tabela salarial do mesmo mês (PLANILHA_*.pdf);
  - prefeito, vice e secretários: agentes políticos;
  - cargos "EST"/"ESTATUTÁRIO" ou com padrão da tabela de carreira: efetivos (concurso);
  - "CLT", conselho tutelar e o resto: outros vínculos.
Aposentados e pensionistas não entram na lista nominal, só no total.
A área (setor) é deduzida do cargo (professor → Educação, enfermeiro → Saúde…), porque o PDF não traz a lotação.
"""
import argparse, datetime as dt, json, re, subprocess, sys, unicodedata
from pathlib import Path

LINHA = re.compile(r'^\s*(\d+)\s{2,}(.+?)\s{2,}(.+?)\s{2,}(\d+)\s+(\d{2}/\d{2}/\d{4})\s+(-?[\d.,]+)\s+(-?[\d.,]+)\s+(-?[\d.,]+)\s+(-?[\d.,]+)\s*(.*)$')
VALOR = re.compile(r'\d{1,3}(?:\.\d{3})*,\d{2}')


def sem_acento(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t or '') if unicodedata.category(c) != 'Mn')


def num(v):
    s = (v or '').strip()
    neg = s.startswith('-')
    s = s.replace('-', '').replace('.', '').replace(',', '.')
    try:
        x = float(s)
    except ValueError:
        return 0.0
    return -x if neg else x


def texto(pdf):
    return subprocess.run(['pdftotext', '-layout', str(pdf), '-'], capture_output=True, text=True, check=True).stdout


def tabela_salarial(pdf):
    """Valores da PLANILHA do mês: {'CC 04': 2535.69, …} e o conjunto de valores das tabelas de carreira."""
    cc, carreira = {}, set()
    if not pdf or not Path(pdf).exists():
        return cc, carreira
    t = texto(pdf)
    for m in re.finditer(r'\bCC\s*0?(\d+)\s+([\d.,]+)', t):
        cc[f'CC{int(m.group(1))}'] = num(m.group(2))
    for l in t.splitlines():
        if re.match(r'^\s*\d{1,2}\s{3,}\d', l):  # linhas das tabelas de padrão/nível × classe
            for v in VALOR.findall(l):
                carreira.add(num(v))
    return cc, carreira


AREAS = [
    ('Educação', r'PROFESSOR|CRECHE|ESCOLA|MERENDEIR|MONITOR|PEDAGOG|EDUCACAO|SECRETARIO DE ESCOLA'),
    ('Saúde', r'SAUDE|ENFERM|DENTISTA|MEDIC|FISIOTERAP|FARMAC|NUTRICION|ENDEMIAS|PSF|SANITARIO|PSICOLOG|BIOLOG'),
    ('Assistência Social', r'ASSISTENTE SOCIAL|TRABALHOS SOCIAIS|PROTECAO|SOCIAL'),
    ('Conselho Tutelar', r'CONSELHO TUTELAR'),
    ('Agricultura', r'AGRICOL|AGRICULTURA|TECNICO RURAL'),
    ('Obras e serviços urbanos', r'MOTORISTA|OPERADOR|OPERARIO|ELETRICISTA|SERVICOS GERAIS|S\. GERAIS|OBRAS|PAVIMENTACAO|POLITICA URBANA|ENGENHEIRO|DEFESA CIVIL|VIGILANTE$|ALMOXARIF'),
    ('Gabinete e governo', r'PREFEIT|SECRETARIOS|IMPRENSA|GABINETE|COMUNICACAO|DILIGENCIA'),
    ('Esporte, cultura e turismo', r'DESPORT|ESPORT|CULTURAL|TURISMO|ARTISTIC'),
    ('Fazenda e controle', r'TESOURARIA|TRIBUTAR|FISCAL|CONTROLE INTERNO|COMPRAS'),
]


def area(cargo):
    c = sem_acento(cargo.upper())
    return next((a for a, re_ in AREAS if re.search(re_, c)), 'Administração e outros')


def vinculo(cargo, padrao, cc, carreira):
    c = sem_acento(cargo.upper())
    nivel = next((k for k, v in cc.items() if abs(v - padrao) < 0.005), None)
    if re.search(r'PREFEIT|^SECRETARIOS?$|SECRETARIO MUNICIPAL', c):
        return 'Agente político', None
    if nivel and not re.search(r'\bEST\b|ESTATUTARIO|-EST', c):
        return 'Cargo em comissão', nivel
    if re.search(r'CONSELHO TUTELAR|COORDENADOR DO CONSELHO', c):
        return 'Conselho tutelar (mandato)', None
    if re.search(r'\bCLT\b', c):
        return 'Emprego público (CLT)', None
    if re.search(r'(\bEST\b|-EST\b|ESTATUTARIO)', c) or any(abs(v - padrao) < 0.005 for v in carreira):
        return 'Efetivo (cargo de carreira)', None
    return 'Não informado no PDF', None


def ler_folha(pdf, cc, carreira, camara=False):
    t = texto(pdf)
    m = re.search(r'Periodo:\s*(\d{2})/(\d{4})', t)
    referencia = f'{m.group(2)}-{m.group(1)}' if m else None
    pessoas, fora = [], {'aposentadosPensionistas': {'n': 0, 'total': 0.0}, 'estagiariosAprendizes': {'n': 0, 'total': 0.0}}
    lidas = 0
    for l in t.splitlines():
        x = LINHA.match(l)
        if not x:
            continue
        lidas += 1
        _mat, nome, cargo, _horas, admissao, padrao, venc, outros, _descontos, obs = x.groups()  # descontos: não usados
        nome, cargo = re.sub(r'\s+', ' ', nome).strip(), re.sub(r'\s+', ' ', cargo).strip()
        venc_v, outros_v, padrao_v = num(venc), num(outros), num(padrao)
        bruto = round(venc_v + outros_v, 2)
        c = sem_acento(cargo.upper())
        if re.search(r'APOSENTAD|PENSIONIST', c):
            fora['aposentadosPensionistas']['n'] += 1
            fora['aposentadosPensionistas']['total'] += bruto
            continue
        if re.search(r'ESTAGI|APRENDIZ', c):
            fora['estagiariosAprendizes']['n'] += 1
            fora['estagiariosAprendizes']['total'] += bruto
            continue
        if bruto <= 0:
            continue
        regime, nivel = vinculo(cargo, padrao_v, cc, carreira)
        cargo_limpo = re.sub(r'\s*-?\s*(LEI\s*)?\d{3,4}/\d{2,4}$', '', cargo).strip(' -')
        if camara and re.search(r'VEREADOR|PRESIDENTE', c):
            regime, nivel = 'Agente político', None
            cargo_limpo = 'Vereadores' if re.fullmatch(r'VEREADOR(ES|A)?', c) else cargo_limpo
        partes = {'salario': round(venc_v, 2)}
        if outros_v:
            partes['outros'] = round(outros_v, 2)
        pessoas.append({
            'nome': nome, 'funcao': f'{nivel} - {cargo_limpo}' if nivel else cargo_limpo,
            'lotacao': 'PODER LEGISLATIVO/Câmara Municipal de Vereadores' if camara else area(cargo).upper(),
            'regime': regime, 'admissao': admissao, 'rescisao': '', 'bruto': bruto, 'partes': partes, 'fg': [],
        })
    for g in fora.values():
        g['total'] = round(g['total'], 2)
    return referencia, pessoas, fora, lidas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ano', type=int, required=True)
    ap.add_argument('--dir', default='ingest/cache/sinsoft')
    ap.add_argument('--orgao', default='prefeitura', choices=['prefeitura', 'camara'])
    a = ap.parse_args()
    camara = a.orgao == 'camara'
    pasta = Path(a.dir) / str(a.ano) / ('camara' if camara else '') / 'pessoal'
    mes_ano = lambda p: (re.search(r'_(\d{2})_(\d{4})\.pdf$', p.name) or re.search(r'()()$', '')).groups()  # noqa: E731
    folhas = [p for p in pasta.glob('*.pdf') if not p.name.upper().startswith('PLANILHA') and re.search(r'_\d{2}_\d{4}\.pdf$', p.name)]
    folhas = [p for p in folhas if camara or p.name.startswith('FOLHA_EXECUTIVO')]
    folhas.sort(key=lambda p: (mes_ano(p)[1], mes_ano(p)[0]), reverse=True)
    if not folhas:
        print(f'sem PDF de folha em {pasta}')
        return 1
    pdf = folhas[0]
    mm = mes_ano(pdf)[0]
    planilha = pasta / f'PLANILHA_{mm}_{a.ano}.pdf'
    if camara and not planilha.exists():
        planilha = Path(a.dir) / str(a.ano) / 'pessoal' / f'PLANILHA_{mm}_{a.ano}.pdf'
    cc, carreira = tabela_salarial(planilha)
    referencia, pessoas, fora, lidas = ler_folha(pdf, cc, carreira, camara=camara)
    if len(pessoas) < (5 if camara else 50):
        print(f'✖ só {len(pessoas)} pessoas lidas de {lidas} linhas em {pdf.name}: formato mudou?')
        print(texto(pdf)[:2500])
        return 1
    saida = Path(a.dir) / str(a.ano) / 'pessoal.json'
    atual = json.loads(saida.read_text(encoding='utf-8')) if saida.exists() else {}
    if camara:
        if not atual.get('pessoas'):
            print('✖ grave a folha da prefeitura antes da Câmara')
            return 1
        atual['camara'] = {'referencia': referencia, 'pessoas': pessoas, 'fora': fora}
        saida.write_text(json.dumps(atual, ensure_ascii=False, indent=0), encoding='utf-8')
        from collections import Counter
        print(f'✔ {saida} (Câmara): folha {referencia}, {len(pessoas)} pessoas ({lidas} linhas em {pdf.name}); vínculos:', dict(Counter(p['regime'] for p in pessoas)))
        return 0
    saida.write_text(json.dumps({
        'referencia': referencia, 'pessoas': pessoas, 'fora': fora,
        'coletadoEm': dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).isoformat(timespec='seconds'),
        'fonte': 'https://sistema.sinsoft.com.br/portal.nonoai-rs/WebPessoal.aspx', 'camara': atual.get('camara'),
        'nota': ('Em Nonoai a folha sai em PDF sem o tipo de vínculo e sem a secretaria. Aqui, cargo em comissão (CC) '
                 'é quem tem o salário-base igual a um dos valores de CC da tabela salarial do mês; efetivo é o cargo de carreira '
                 '("EST", "estatutário" ou valor da tabela de carreira); o setor foi deduzido pelo cargo. "Outros valores do mês" '
                 'juntam adicionais, gratificações, horas extras e férias. A Câmara de Vereadores tem folha própria, no botão acima.'),
    }, ensure_ascii=False, indent=0), encoding='utf-8')
    from collections import Counter
    print(f'✔ {saida}: folha {referencia}, {len(pessoas)} pessoas na lista ({lidas} linhas no PDF), fora da lista: {fora}')
    print('  vínculos:', dict(Counter(p['regime'] for p in pessoas)), '| CC na tabela:', cc)
    return 0


if __name__ == '__main__':
    sys.exit(main())
