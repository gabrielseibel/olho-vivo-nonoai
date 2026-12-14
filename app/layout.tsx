import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

// Fonte servida pelo próprio site, só o alfabeto latino (cobre o português), com pré-carregamento
// e fonte de reserva ajustada para o texto não "pular" quando ela chega.
const jakarta = localFont({
  src: '../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
  weight: '200 800',
  display: 'swap',
  variable: '--fonte',
  fallback: ['system-ui', 'Arial', 'sans-serif'],
  adjustFontFallback: 'Arial',
});

export const metadata: Metadata = {
  title: 'Olho Vivo Nonoai: os gastos da prefeitura em linguagem simples (versão de teste)',
  description: 'Quanto a Prefeitura de Nonoai/RS gastou, com quem, salários dos servidores e avisos automáticos para conferir. Site em teste, feito com dados públicos; não é canal oficial da prefeitura.',
  applicationName: 'Olho Vivo Nonoai',
  openGraph: { title: 'Olho Vivo Nonoai (em teste)', description: 'Os gastos da prefeitura de Nonoai/RS em linguagem simples, com dados públicos.', locale: 'pt_BR', type: 'website' },
  appleWebApp: { capable: true, title: 'Olho Vivo', statusBarStyle: 'default' },
  icons: { icon: [{ url: `${BASE}/icon.svg`, type: 'image/svg+xml' }], apple: `${BASE}/icones/apple-touch-icon.png` },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#F8FAFC' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={jakarta.variable}>
      <body>{children}</body>
    </html>
  );
}
