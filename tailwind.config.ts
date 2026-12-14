import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './preview/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['var(--fonte)', '"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'] },
      colors: {
        fundo: '#F8FAFC',
        linha: '#E2E8F0',
        tinta: '#0F172A',
        suave: '#64748B',
        marca: { DEFAULT: '#0E3B57', claro: '#E6EEF4', escuro: '#092A3F' },
        ok: { DEFAULT: '#15803D', fundo: '#DCFCE7' },
        atencao: { DEFAULT: '#B45309', fundo: '#FEF3C7' },
        alerta: { DEFAULT: '#BE123C', fundo: '#FFE4E6' },
      },
      boxShadow: { folha: '0 -8px 30px rgba(15, 23, 42, 0.18)' },
    },
  },
  plugins: [],
} satisfies Config;
