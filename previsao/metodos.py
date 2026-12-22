
from series import load
import statistics as st
def ym(i): return f'{i//12}-{i%12+1:02d}'
def ix(k): y,m=k.split('-'); return int(y)*12+int(m)-1
def sn(h,n): return [h[len(h)-12+i%12] for i in range(n)]
def sng(h,n):
    g=sum(h[-12:])/sum(h[-24:-12]) if len(h)>=24 and sum(h[-24:-12]) else 1
    return [x*g for x in sn(h,n)]
def m12(h,n): return [sum(h[-12:])/12]*n
def m6(h,n): return [st.median(h[-6:])]*n
def mix(h,n): return [(a+b)/2 for a,b in zip(sng(h,n),m12(h,n))]
M=dict(mesmo_mes=sn,mesmo_mes_cresc=sng,media12=m12,mediana6=m6,misto=mix)
def ser(S,k,end):
    v=S[k]; a=ix(min(v)); 
    return [v.get(ym(i),0) for i in range(a,ix(end)+1)],a
if __name__=='__main__':
  for c in('nonoai','gaurama','cordilheira-alta'):
    S=load(c)
    for k in('total','folha','receita','combustivel','saude','obras'):
        end=min(max(S[k]),'2026-11'); y,a=ser(S,k,end)
        for H in(1,6):
            e={m:0 for m in M};den=0;n=0
            for o in range(max(24,ix('2025-12')+1-a),len(y)-H+1):
                den+=sum(y[o:o+H]);n+=1
                for m,f in M.items(): e[m]+=sum(abs(p-q) for p,q in zip(f(y[:o],H),y[o:o+H]))
            print(f'{c:17}{k:12}{end} h={H} n={n} ',{m:round(100*x/den,1) for m,x in e.items()} if den else '-')
