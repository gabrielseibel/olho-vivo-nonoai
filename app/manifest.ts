import type { MetadataRoute } from 'next';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const dynamic = 'force-static';

// Permite "Adicionar à tela inicial" no celular, abrindo como um aplicativo.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Olho Vivo Nonoai (em teste)',
    short_name: 'Olho Vivo',
    description: 'Os gastos e salários da Prefeitura de Nonoai/RS em linguagem simples, com dados públicos. Site em teste.',
    lang: 'pt-BR',
    start_url: `${BASE}/`,
    scope: `${BASE}/`,
    display: 'standalone',
    background_color: '#F8FAFC',
    theme_color: '#F8FAFC',
    icons: [
      { src: `${BASE}/icones/icone-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${BASE}/icones/icone-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `${BASE}/icones/icone-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
