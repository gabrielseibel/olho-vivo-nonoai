"""Piloto: TimesFM 2.5 (Apache-2.0) contra métodos simples, com dados do Olho Vivo.
Erro = soma dos erros absolutos / soma dos valores reais (WAPE, em %). Menor é melhor."""
import json, sys, numpy as np, timesfm
from series import load
from metodos import M, ser, ix, ym
CIDADES = ('nonoai', 'gaurama', 'cordilheira-alta')
SERIES = ('total', 'folha', 'receita', 'combustivel', 'saude', 'obras')
# Nonoai mudou de fonte em 2026: estas categorias não são comparáveis com 2024/2025.
PULAR = {('nonoai', s) for s in ('combustivel', 'saude', 'obras')}

def modelo(aleatorio=False):
    m = timesfm.TimesFM_2p5_200M_torch(torch_compile=False) if aleatorio else \
        timesfm.TimesFM_2p5_200M_torch.from_pretrained('google/timesfm-2.5-200m-pytorch', torch_compile=False)
    m.compile(timesfm.ForecastConfig(max_context=64, max_horizon=128, normalize_inputs=True, per_core_batch_size=16,
              use_continuous_quantile_head=True, fix_quantile_crossing=True, infer_is_positive=True))
    return m

def main(aleatorio=False):
    m = modelo(aleatorio); res = []; prev = []
    for c in CIDADES:
        S = load(c)
        for k in SERIES:
            if (c, k) in PULAR: continue
            y, a = ser(S, k, min(max(S[k]), '2026-11'))  # dezembro/2026 está incompleto
            for H in (1, 6):
                os_ = list(range(max(24, ix('2025-12') + 1 - a), len(y) - H + 1))
                p, q = m.forecast(horizon=H, inputs=[np.array(y[:o], dtype=np.float32) for o in os_])
                real = np.array([y[o:o+H] for o in os_]); den = real.sum()
                erro = {n: float(np.abs(np.array([f(y[:o], H) for o in os_]) - real).sum() / den * 100) for n, f in M.items()}
                erro['timesfm'] = float(np.abs(p[:, :H] - real).sum() / den * 100)
                # q[..., 1] = decil 10%, q[..., 9] = decil 90%
                cob = float(((real >= q[:, :H, 1]) & (real <= q[:, :H, 9])).mean() * 100)
                res.append(dict(cidade=c, serie=k, horizonte=H, testes=len(os_), erro=erro, cobertura80=cob))
            p, q = m.forecast(horizon=6, inputs=[np.array(y, dtype=np.float32)])
            prev.append(dict(cidade=c, serie=k, meses=[ym(a+len(y)+i) for i in range(6)], previsto=p[0, :6].tolist(),
                             baixo=q[0, :6, 1].tolist(), alto=q[0, :6, 9].tolist()))
    json.dump(dict(aleatorio=aleatorio, testes=res, previsoes=prev), open('resultado.json', 'w'), indent=1)
    for r in res:
        melhor = min((v, n) for n, v in r['erro'].items() if n != 'timesfm')
        print(f"{r['cidade']:17}{r['serie']:12}h={r['horizonte']} timesfm={r['erro']['timesfm']:.1f}% melhor simples={melhor[1]} {melhor[0]:.1f}% cobertura={r['cobertura80']:.0f}%")
if __name__ == '__main__': main('--aleatorio' in sys.argv)
