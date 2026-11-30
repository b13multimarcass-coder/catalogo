// Rodada 5 (testes do cliente): desconto do Pix só quando pago no Pix e entrega local em Eunápolis.
// Tudo com Firestore e InfinitePay FALSOS (testes/apoio.mjs). Nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comBanco, chamar } from './apoio.mjs';

const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const produto = { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 5 }], vendidos: 0 };
const CHAVE = { env: { INFINITEPAY_API_KEY: 'inchk_teste' } };
const corpoPagar = (metodo, x = {}) => ({ itens: [{ id: 'p1', tam: 'M', qtd: 1 }], cep: '45830432', freteId: 'retirada', metodo, cliente: { nome: 'Fulano', telefone: '73999999999' }, ...x });

/* ---------- 2. desconto do Pix só com a chave da InfinitePay ---------- */
test('/pagar sem chave e metodo pix: pedido sai a preço de cartão, sem descontoPix e sem options', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5 });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', corpoPagar('pix'));
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const ped = db.ler(`pedidos/${(await r.json()).pedido}`);
  assert.equal(ped.metodo, 'cartao');
  assert.equal(ped.descontoPix, undefined);
  assert.equal(ped.total, 100);
  assert.equal(ped.itens[0].preco, 100);
  assert.equal(ped.precos, undefined);
  const { corpo, headers } = db.links[0];
  assert.deepEqual(corpo.items.map((i) => i.price), [10000], 'link a preço cheio');
  assert.equal(corpo.options, undefined);
  assert.equal(headers['X-Api-Key'], undefined);
}));

test('/pagar sem chave, pix + entrega local: frete entra, mas nenhum desconto de Pix', () => comBanco(async (db) => {
  db.por('config/loja', { entregaLocal: true, valorEntregaLocal: 10, cepsLocais: '45830', pixDesconto: 10 });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', corpoPagar('pix', { freteId: 'local', endereco: { rua: 'Rua A', numero: '1', bairro: 'Centro', cidade: 'Eunápolis', uf: 'BA' } }));
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const ped = db.ler(`pedidos/${(await r.json()).pedido}`);
  assert.equal(ped.total, 110);
  assert.equal(ped.metodo, 'cartao');
  assert.deepEqual(db.links[0].corpo.items.map((i) => i.price), [10000, 1000]);
}));

test('/frete devolve pixNoCheckout false sem a chave e true com a chave', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5 });
  db.por('produtos/p1', produto);
  const corpo = { cep: '45830432', itens: [{ id: 'p1', tam: 'M', qtd: 1 }] };
  const sem = await (await chamar('/frete', corpo)).json();
  assert.equal(sem.pixNoCheckout, false);
  const com = await (await chamar('/frete', corpo, CHAVE)).json();
  assert.equal(com.pixNoCheckout, true);
}));

test('com chave: Pix escolhido e pago no cartão (preço de cartão) → pago, pedido a preço de cartão', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5 });
  db.por('produtos/p1', produto);
  const { pedido: id } = await (await chamar('/pagar', corpoPagar('pix'), CHAVE)).json();
  assert.equal(db.links[0].corpo.options.discounts.pix, 5);
  db.meio = 'credit_card'; db.check = { amount: 10000, paid_amount: 10000 };
  await chamar('/confirmar', { pedido: id, transaction_nsu: 't', slug: 's' }, CHAVE);
  const p = db.ler(`pedidos/${id}`);
  assert.equal(p.status, 'pago');
  assert.equal(p.total, 100);
  assert.equal(p.descontoPix, 0);
  assert.equal(p.itens[0].preco, 100);
}));

test('com chave: Pix escolhido e pago no Pix com o desconto → pago, pedido a preço de Pix', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5 });
  db.por('produtos/p1', produto);
  const { pedido: id } = await (await chamar('/pagar', corpoPagar('pix'), CHAVE)).json();
  db.meio = 'pix'; db.check = { amount: 10000, paid_amount: 9500 };
  await chamar('/confirmar', { pedido: id, transaction_nsu: 't', slug: 's' }, CHAVE);
  const p = db.ler(`pedidos/${id}`);
  assert.equal(p.status, 'pago');
  assert.equal(p.total, 95);
  assert.equal(p.descontoPix, 5);
}));

// trecho real do checkout: decide se oferece Pix com desconto
const v = ler('assets/vitrine.js');
const pixCkDe = (ck, pct) => new Function('ck', 'pixPct', `${v.match(/const pixCk = [^\n]+/)[0]}; return pixCk();`)(ck, () => pct);

test('checkout: Worker com pixNoCheckout false não oferece Pix com desconto (só preço de cartão)', () => {
  assert.equal(pixCkDe({ pixNoCheckout: false }, 5), 0, 'sem chave: comporta como pixPct 0');
  assert.equal(pixCkDe({}, 5), 5, 'demonstração (sem resposta do Worker): mantém o painel');
  assert.equal(pixCkDe({ pixNoCheckout: undefined }, 5), 5);
  // a resposta do /frete é que liga/desliga; só false explícito desliga (worker antigo continua igual)
  assert.match(v, /ck\.pixNoCheckout = r\.pixNoCheckout === false \? false : undefined/);
  const tela = v.slice(v.indexOf('function telaFinalizar'), v.indexOf('const cupomAberto'));
  assert.match(tela, /if \(!pixCk\(\)\) ck\.metodo = 'cartao'/);
  assert.match(tela, /\$\{pixCk\(\) \? `<div class="opcoes metodos">/);
  assert.doesNotMatch(tela, /pixPct\(\)/, 'o checkout só usa pixCk()');
  assert.match(tela, /O desconto do Pix é aplicado na próxima tela, ao pagar no Pix\. No cartão vale o preço de cartão\./);
  // o modo demonstração (assets/servidor.js) não manda pixNoCheckout
  assert.doesNotMatch(ler('assets/servidor.js'), /pixNoCheckout/);
});

test('LEIA-ME: chave de API necessária para desconto no Pix', () => {
  const l = ler('servidor/LEIA-ME.md');
  assert.match(l, /necessária para ter desconto no Pix/);
  assert.match(l, /sem ela o site vende só a preço de cartão/);
});
