import Link from 'next/link';

export default function NaoEncontrado() {
  return (
    <main className="mx-auto max-w-[520px] px-6 py-24 text-center">
      <p className="text-[20px] font-extrabold">Página não encontrada</p>
      <p className="mt-2 text-[15px] text-suave">O endereço pode ter mudado. Os gastos continuam no resumo.</p>
      <Link href="/" className="mt-6 inline-flex h-12 items-center rounded-xl bg-marca px-6 text-[15px] font-bold text-white">
        Ir para o resumo
      </Link>
    </main>
  );
}
