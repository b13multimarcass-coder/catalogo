// Rodada 4 (interface e conversão). Só funções puras e leitura dos arquivos: nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const { freteInicial, opcoesLocais } = await import('../assets/data.js');
const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* ---------- 1. opção de entrega marcada no checkout ---------- */
const cfg = { retirada: true, entregaLocal: true, cepsLocais: '45820-001;45833-999', valorEntregaLocal: 10, cidade: 'Eunápolis' };
const transp = [
  { id: 'me-2', tipo: 'transportadora', nome: 'SEDEX', preco: 45.9 },
  { id: 'me-1', tipo: 'transportadora', nome: 'PAC', preco: 22.9 },
  { id: 'me-3', tipo: 'transportadora', nome: '.Package', preco: 30.5 }
];

test('CEP com entrega local: vem marcada a entrega local de R$ 10, nunca a transportadora', () => {
  const ops = [...opcoesLocais(cfg, '45830432', 100), ...transp];
  assert.equal(ops.find((o) => o.id === 'local').preco, 10);
  assert.equal(freteInicial(ops), 'local');
  // a transportadora mais cara vindo antes na lista não muda nada
  assert.equal(freteInicial([transp[0], ...opcoesLocais(cfg, '45830432', 100)]), 'local');
});

test('fora da cidade: a transportadora mais barata, não a primeira nem a mais cara', () => {
  const ops = [...opcoesLocais(cfg, '01001000', 100), ...transp];
  assert.equal(ops.some((o) => o.id === 'local'), false);
  assert.equal(freteInicial(ops), 'me-1');
});

test('sem transportadora e sem entrega local: retirada; lista vazia: nada', () => {
  assert.equal(freteInicial(opcoesLocais(cfg, '01001000', 100)), 'retirada');
  assert.equal(freteInicial([]), '');
  assert.equal(freteInicial(undefined), '');
});

test('o checkout usa freteInicial e refaz a escolha quando o CEP muda', () => {
  const v = ler('assets/vitrine.js');
  assert.match(v, /ck\.freteCep !== cep\) ck\.freteId = freteInicial\(r\.opcoes\)/);
  assert.doesNotMatch(v, /find\(\(o\) => o\.tipo === 'transportadora'\) \|\| r\.opcoes\[0\]/);
});
