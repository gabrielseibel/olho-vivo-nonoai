// Prévia sem servidor: as MESMAS telas do app Next, com navegação por #aba.
// Gerada por `npm run preview` em preview-dist/ (index.html + app.js + app.css + dataset.json).

import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../components/App';
import { DadosProvider } from '../components/Dados';
import { NavProvider, type Aba, type LinkProps, type Nav, type Params } from '../components/nav';

const ABAS: Aba[] = ['resumo', 'gastos', 'empresas', 'salarios', 'radar'];
const abaDoHash = (): Aba => {
  const h = window.location.hash.slice(1) as Aba;
  return ABAS.includes(h) ? h : 'resumo';
};

function Previa() {
  const [estado, setEstado] = useState<{ aba: Aba; params: Params; n: number }>({ aba: abaDoHash(), params: {}, n: 0 });
  const atual = useRef(estado.aba);
  atual.current = estado.aba;

  useEffect(() => {
    const aoMudar = () => {
      const a = abaDoHash();
      if (a !== atual.current) setEstado((e) => ({ aba: a, params: {}, n: e.n + 1 }));
    };
    window.addEventListener('hashchange', aoMudar);
    return () => window.removeEventListener('hashchange', aoMudar);
  }, []);

  const nav: Nav = useMemo(() => {
    const ir = (aba: Aba, params: Params = {}) => {
      setEstado((e) => ({ aba, params, n: e.n + 1 }));
      atual.current = aba;
      try { window.location.hash = aba; } catch { /* moldura sem hash */ }
      window.scrollTo(0, 0);
    };
    const Link = ({ aba, params, children, ...rest }: LinkProps) => (
      <a href={`#${aba}`} onClick={(e) => { e.preventDefault(); ir(aba, params); }} {...rest}>{children}</a>
    );
    return { Link, ir, linkDoGasto: () => null };
  }, []);

  return (
    <NavProvider value={nav}>
      <DadosProvider base="./dados/2026/">
        <App key={estado.n} aba={estado.aba} params={estado.params} />
      </DadosProvider>
    </NavProvider>
  );
}

createRoot(document.getElementById('app')!).render(<Previa />);
