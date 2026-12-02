// Pix + cartão (2 formas de pagamento no checkout): duas cobranças, pedido-P e pedido-C.
// Firestore e InfinitePay FALSOS (testes/apoio.mjs). Nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comBanco, chamar } from './apoio.mjs';

const produto = { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 5 }], vendidos: 0 };
const CHAVE = { env: { INFINITEPAY_API_KEY: 'inchk_teste' } };
const corpo = (x = {}) => ({ itens: [{ id: 'p1', tam: 'M', qtd: 2 }], cep: '45830432', freteId: 'retirada', metodo: 'misto', valorCartao: 80, cliente: { nome: 'Fulano', telefone: '73999999999' }, ...x });

test('/pagar Pix + cartão com chave: dois links, cada um só com o seu meio, desconto só na parte do Pix', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 10 });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', corpo(), CHAVE);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const { pedido: id } = await r.json();
  assert.equal(db.links.length, 2);
  const [lp, lc] = db.links.map((l) => l.corpo);
  assert.equal(lp.order_nsu, `${id}-P`);
  assert.equal(lc.order_nsu, `${id}-C`);
  // R$ 200: R$ 80 no cartão, R$ 120 no Pix com 10% (R$ 12) = R$ 108
  assert.equal(lp.items[0].price, 10800);
  assert.equal(lc.items[0].price, 8000);
  assert.deepEqual(lp.options.payment_methods_enabled, ['pix']);
  assert.deepEqual(lc.options.payment_methods_enabled, ['credit_card']);
  assert.equal(lp.options.discounts, undefined, 'o desconto já está no valor da parte do Pix');
  assert.match(lp.redirect_url, /parte=P$/);
  const p = db.ler(`pedidos/${id}`);
  assert.equal(p.metodo, 'misto');
  assert.equal(p.total, 188);
  assert.equal(p.descontoPix, 12);
  assert.equal(p.precos, undefined);
  assert.equal(p.itens[0].preco, 94, 'o desconto do Pix vai espalhado no preço das peças (2 x 94 = 188)');
  assert.deepEqual(p.partes.map((x) => [x.p, x.valor, x.pago]), [['P', 108, false], ['C', 80, false]]);
}));

test('Pix + cartão: só o pedido pago nas duas partes baixa o estoque e lança a venda', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 10 });
  db.por('produtos/p1', produto);
  const { pedido: id } = await (await chamar('/pagar', corpo(), CHAVE)).json();
  db.meio = 'pix'; db.check = { amount: 10800, paid_amount: 10800 };
  let d = await (await chamar('/confirmar', { pedido: id, parte: 'P', transaction_nsu: 't1', slug: 's1' })).json();
  assert.equal(d.pago, false);
  assert.deepEqual(d.partes.map((x) => x.pago), [true, false]);
  assert.ok(d.partes[1].link, 'o site recebe o link da parte que falta');
  assert.equal(db.ler('produtos/p1').variacoes[0].qtd, 5, 'ainda não baixou');
  // a mesma parte de novo não muda nada
  await chamar('/confirmar', { pedido: id, parte: 'P', transaction_nsu: 't1', slug: 's1' });
  // a parte do cartão chega pelo webhook (order_nsu com -C)
  db.meio = 'credit_card'; db.parcelas = 2; db.check = { amount: 8000, paid_amount: 8000 };
  d = await (await chamar('/confirmar', { pedido: `${id}-C`, transaction_nsu: 't2', slug: 's2' })).json();
  assert.equal(d.pago, true);
  const p = db.ler(`pedidos/${id}`);
  assert.equal(p.status, 'pago');
  assert.equal(p.pagamento.metodo, 'misto');
  assert.deepEqual(p.pagamento.partes.map((x) => [x.metodo, x.valor]), [['pix', 108], ['credit_card', 80]]);
  assert.equal(db.ler('produtos/p1').variacoes[0].qtd, 3);
  const movs = [...db.docs.keys()].filter((k) => k.startsWith('movimentos/'));
  assert.equal(movs.length, 1);
}));

test('Pix + cartão: parte paga com valor menor não conta', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 10 });
  db.por('produtos/p1', produto);
  const { pedido: id } = await (await chamar('/pagar', corpo(), CHAVE)).json();
  db.meio = 'pix'; db.check = { amount: 5000, paid_amount: 5000 };
  const d = await (await chamar('/confirmar', { pedido: id, parte: 'P', transaction_nsu: 't1', slug: 's1' })).json();
  assert.deepEqual(d.partes.map((x) => x.pago), [false, false]);
}));

test('Pix + cartão: parte menor que R$ 5 é recusada; sem a chave não há desconto do Pix', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 10 });
  db.por('produtos/p1', produto);
  assert.equal((await chamar('/pagar', corpo({ valorCartao: 197 }), CHAVE)).status, 400);
  assert.equal((await chamar('/pagar', corpo({ valorCartao: 2 }), CHAVE)).status, 400);
  const r = await chamar('/pagar', corpo());
  assert.equal(r.status, 200);
  const p = db.ler(`pedidos/${(await r.json()).pedido}`);
  assert.equal(p.total, 200);
  assert.deepEqual(p.partes.map((x) => x.valor), [120, 80]);
  assert.equal(db.links[0].corpo.options, undefined);
}));
