// Teste do servidor (servidor/worker.js) com Firestore e InfinitePay FALSOS, tudo na memória.
// Nada sai do computador. Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { env, bancoFalso, chamar, pedido } from './apoio.mjs';

test('duas pessoas pagam a última peça ao mesmo tempo: estoque não fica negativo e uma vira pago_sem_estoque', async () => {
  const db = bancoFalso();
  const fetchAntes = globalThis.fetch;
  globalThis.fetch = db.tratar;
  try {
    db.por('produtos/p1', { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 1 }, { tam: 'G', qtd: 3 }], vendidos: 0 });
    db.por('priv/p1', { custo: 40 });
    db.por('pedidos/A', pedido('A'));
    db.por('pedidos/B', pedido('B'));
    const [ra, rb] = await Promise.all([
      chamar('/confirmar', { pedido: 'A', transaction_nsu: 'tA', slug: 'sA' }),
      chamar('/confirmar', { pedido: 'B', transaction_nsu: 'tB', slug: 'sB' })
    ]);
    const a = await ra.json(), b = await rb.json();
    assert.equal(ra.status, 200); assert.equal(rb.status, 200);
    const status = [a.status, b.status].sort();
    assert.deepEqual(status, ['pago', 'pago_sem_estoque']);
    assert.equal(a.pago && b.pago, true, 'para o cliente os dois pagamentos foram aprovados');
    const prod = db.ler('produtos/p1');
    assert.equal(prod.variacoes.find((v) => v.tam === 'M').qtd, 0);
    assert.equal(prod.variacoes.find((v) => v.tam === 'G').qtd, 3);
    assert.equal(prod.vendidos, 1);
    const movs = [...db.docs.keys()].filter((k) => k.startsWith('movimentos/'));
    assert.equal(movs.length, 1, 'só uma venda entra no estoque');
    const semEstoque = db.ler(`pedidos/${a.status === 'pago_sem_estoque' ? 'A' : 'B'}`);
    assert.match(semEstoque.obs, /sem estoque/);
  } finally { globalThis.fetch = fetchAntes; }
});

test('confirmar duas vezes o mesmo pedido não baixa duas vezes', async () => {
  const db = bancoFalso();
  const fetchAntes = globalThis.fetch;
  globalThis.fetch = db.tratar;
  try {
    db.por('produtos/p1', { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 5 }], vendidos: 0 });
    db.por('pedidos/A', pedido('A', 2));
    await Promise.all([chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' }), chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' })]);
    assert.equal(db.ler('produtos/p1').variacoes[0].qtd, 3);
    assert.equal(db.ler('pedidos/A').status, 'pago');
  } finally { globalThis.fetch = fetchAntes; }
});

test('/pagar soma a mesma peça em linhas diferentes antes de aceitar', async () => {
  const db = bancoFalso();
  const fetchAntes = globalThis.fetch;
  globalThis.fetch = db.tratar;
  try {
    db.por('config/loja', { retirada: true, pers: { ativo: true, preco: 30 } });
    db.por('produtos/p1', { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 1 }] });
    const r = await chamar('/pagar', { itens: [{ id: 'p1', tam: 'M', qtd: 1 }, { id: 'p1', tam: 'M', qtd: 1, pers: { nome: 'ZE', numero: '10' } }], cep: '45830432', freteId: 'retirada', cliente: { nome: 'Fulano', telefone: '73999999999' } });
    const d = await r.json();
    assert.equal(r.status, 400);
    assert.match(d.erro, /tem só 1 em estoque/);
    assert.equal([...db.docs.keys()].filter((k) => k.startsWith('pedidos/')).length, 0, 'nenhum pedido criado');
  } finally { globalThis.fetch = fetchAntes; }
});

test('/frete mostra a entrega local para 45830-432 com a config de produção', async () => {
  const db = bancoFalso();
  const fetchAntes = globalThis.fetch;
  globalThis.fetch = db.tratar;
  try {
    db.por('config/loja', { entregaLocal: true, cepsLocais: '45820-001;45833-999', valorEntregaLocal: 10, cidade: 'Eunápolis' });
    db.por('produtos/p1', { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 1 }] });
    const r = await chamar('/frete', { cep: '45830-432', itens: [{ id: 'p1', tam: 'M', qtd: 1 }] });
    const d = await r.json();
    assert.equal(r.status, 200, JSON.stringify(d));
    const local = d.opcoes.find((o) => o.id === 'local');
    assert.ok(local, 'tem entrega local');
    assert.equal(local.preco, 10);
  } finally { globalThis.fetch = fetchAntes; }
});
