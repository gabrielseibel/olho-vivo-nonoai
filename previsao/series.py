import json,sys,glob
import os
R=os.environ.get('REPOS','repos')+'/olho-vivo-%s/public/dados/'
def load(c):
    S={}
    def put(k,m,v): S.setdefault(k,{})[m]=v
    for y in (2024,2025,2026):
        a=json.load(open(R%c+f'{y}/resumo.json'))
        for x in (a.get('receitas') or {}).get('mensal',[]): put('receita',f"{y}-{x['mes']:02d}",x['valor'])
        if y==2024:
            for x in a['resumo']['porMes']:
                if x.get('anterior'): put('total',f"2023-{x['mes']:02d}",x['anterior'])
        for m in range(1,13):
            r=json.load(open(R%c+f'{y}/{m:02d}/resumo.json')); k=f'{y}-{m:02d}'
            put('total',k,r['resumo']['total'])
            for p in r['resumo']['porCategoria']: put(p['categoria'],k,p['valor'])
            put('diarias',k,r['radar']['diarias']['total'])
    return S
if __name__=='__main__':
    for c in ('nonoai','gaurama','cordilheira-alta'):
        print('###',c)
        for k,v in load(c).items(): print(k,len(v),min(v),max(v),[round(v[m]/1e3) for m in sorted(v)])
