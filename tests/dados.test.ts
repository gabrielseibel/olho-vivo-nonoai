// Arquivos que o site baixa: o que vai em cada um e o formato compacto do extrato.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compactar, descompactar } from '../lib/compacto';
import { estimarDatas, ancorasDeTexto } from '../ingest/estimate';
import { bundleDeExemplo } from '../ingest/build-mock';
import { paraArquivos, paraDataset } from '../ingest/export';

const ds = paraDataset(bundleDeExemplo(), { origem: 'exemplo', hoje: '2026-12-13' });

test('extrato compacto volta igual (menos o texto original, que não vai para o site)', () => {
  const semOriginal = ds.gastos.map(({ descricaoOriginal, ...g }) => g);
  const ida = JSON.parse(JSON.stringify(descompactar(compactar(ds.resumo.ano, ds.gastos))));
  assert.deepEqual(ida, JSON.parse(JSON.stringify(semOriginal)));
});

test('resumo.json é pequeno e só tem o que a primeira tela usa', () => {
  const a = paraArquivos({ ...ds, pessoal: null });
  const resumo = a['resumo.json'] as Record<string, unknown> & { gastos: unknown[]; fornecedores: unknown[] };
  assert.equal(resumo.parcial, true);
  assert.ok(resumo.gastos.length <= 40);
  assert.ok(resumo.fornecedores.length <= 50);
  assert.ok(!('compras' in resumo) && !('pessoal' in resumo) && !('gastosC' in resumo));
  assert.ok(JSON.stringify(resumo).length < 120_000);
  const extrato = a['extrato.json'] as Record<string, unknown>;
  assert.ok('gastosC' in extrato && !('gastos' in extrato) && !('compras' in extrato) && !('pessoal' in extrato));
  assert.ok('compras' in (a['compras.json'] as object) && 'fotos' in (a['compras.json'] as object));
});

test('toda foto usada nos itens tem crédito e arquivo', () => {
  for (const c of Object.values(ds.compras ?? {})) {
    for (const i of c.itens) {
      if (!i[5]) continue;
      const cr = ds.fotos?.[i[5]];
      assert.ok(cr?.autor !== undefined && cr.licenca && cr.pagina.startsWith('https://commons.wikimedia.org/'), i[5]);
      assert.ok(readFileSync(`public/fotos/${i[5]}.jpg`).length > 1000, i[5]);
    }
  }
});

test('datas estimadas seguem a numeração dos empenhos', () => {
  const emps = Array.from({ length: 24 }, (_, k) => ({
    entidade: 1, ano: 2026, numeroEmpenho: 100 * (k + 1), valor: 1, cpfCnpj: '', fonteRecurso: '',
    descricao: `Diária à Porto Alegre, ${String(2 + k).padStart(2, '0')}/${String(1 + Math.floor(k / 2)).padStart(2, '0')}/2026`,
  }));
  const r = estimarDatas([150, 1250, 2350], ancorasDeTexto(emps as never, 2026), 2026, '2026-12-14');
  assert.ok(r, 'precisa de pelo menos 10 âncoras');
  const d = [150, 1250, 2350].map((n) => r!.datas.get(n)!);
  assert.ok(d[0] < d[1] && d[1] < d[2], d.join(' '));
  assert.ok(d.every((x) => x.startsWith('2026-')));
});

import { nomeVinculo } from '../ingest/sources/sinsoft';
test('recurso vinculado do portal vira nome', () => {
  assert.equal(nomeVinculo(['-40']), 'Saúde: parte dos impostos reservada à saúde (ASPS)');
  assert.equal(nomeVinculo(['', '-1']), 'Recursos livres da prefeitura (impostos e repasses sem destino fixo)');
  assert.equal(nomeVinculo(['4090']), 'Verba com destino definido (recurso vinculado nº 4090)');
  assert.equal(nomeVinculo(['', null]), null);
});
