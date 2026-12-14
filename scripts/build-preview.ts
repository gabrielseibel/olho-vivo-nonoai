// Monta a prévia estática em preview-dist/ (abre em qualquer navegador, sem Next).
// Uso: npm run mock && npm run preview

import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = 'preview-dist';
mkdirSync(OUT, { recursive: true });

await build({
  entryPoints: ['preview/main.tsx'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  outfile: `${OUT}/app.js`,
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_BASE_PATH': '""', 'process.env.NEXT_PUBLIC_SITE_URL': '""' },
  logLevel: 'warning',
  logOverride: { 'unsupported-directive': 'silent' },
});

execSync(`npx tailwindcss -i app/globals.css -o ${OUT}/app.css --minify`, { stdio: 'inherit' });
cpSync('public/dados', `${OUT}/dados`, { recursive: true });

writeFileSync(`${OUT}/index.html`, `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Olho Vivo Gaurama</title>
<meta name="claude:search" content="Prévia de um app de transparência pública que mostra os gastos de uma prefeitura em linguagem simples, como um extrato bancário. A pessoa navega por resumo, extrato de gastos com busca e filtros, ranking de empresas e um radar de avisos automáticos. Visual claro de aplicativo de banco, com cards brancos e navegação inferior. Também chamado de portal da transparência cidadão ou painel de gastos públicos.">
<meta name="theme-color" content="#F8FAFC">
<link rel="icon" href="data:,">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&display=swap">
<link rel="stylesheet" href="./app.css">
<style>:root{color-scheme:light}</style>
</head>
<body>
<div id="app"><p style="font:600 16px/1.5 system-ui,sans-serif;color:#64748B;text-align:center;padding:96px 24px">Carregando os gastos de Gaurama…</p></div>
<script src="./app.js"></script>
</body>
</html>
`);
console.log(`Prévia pronta em ${OUT}/`);
