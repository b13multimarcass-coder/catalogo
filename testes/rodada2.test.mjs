// Rodada 2 (decisões do cliente): desconto Pix só no Pix, parcelas 3x/12x, Turnstile e limite por IP.
// Tudo com Firestore, InfinitePay e Turnstile FALSOS (testes/apoio.mjs). Nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comBanco, chamar, pedido } from './apoio.mjs';
import { readFileSync } from 'node:fs';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const { ajustarJuros, TXT_PARC, PARC_SEM_JUROS, PARC_MAX, STATUS_PAGOS } = await import('../assets/data.js');

const produto = { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 5 }], vendidos: 0 };
const pedidoPix = (id) => ({ ...pedido(id), total: 95, descontoPix: 5, itens: [{ id: 'p1', nome: 'Camisa X', tam: 'M', qtd: 1, preco: 95 }] });

/* ---------- 1. desconto Pix só no Pix ---------- */
// Rodada 5: sem a chave, /pagar não cria mais pedido com desconto Pix (testes/rodada5.test.mjs).
// Estes testes ficam como reserva para pedido antigo (criado antes) que ainda tenha descontoPix.
test('pediu Pix com desconto e pagou no cartão: vira pago_meio_divergente, baixa o estoque e avisa', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoPix('A'));
  db.meio = 'credit_card'; db.parcelas = 3;
  const r = await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const d = await r.json();
  assert.equal(d.status, 'pago_meio_divergente');
  assert.equal(d.pago, true, 'para o cliente o pagamento foi aprovado');
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago_meio_divergente');
  assert.equal(p.meioDivergente, true);
  assert.match(p.obs, /Pix.*cartão/);
  assert.equal(p.pagamento.metodo, 'credit_card');
  assert.equal(p.pagamento.parcelas, 3);
  assert.equal(db.ler('produtos/p1').variacoes[0].qtd, 4, 'o estoque baixa: o dinheiro entrou');
}));

test('pediu Pix com desconto e a InfinitePay não informou o meio: também fica para conferir', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoPix('A'));
  db.meio = undefined;
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  assert.equal(db.ler('pedidos/A').status, 'pago_meio_divergente');
}));

test('pediu Pix e pagou no Pix: pago normal', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoPix('A'));
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago');
  assert.equal(p.meioDivergente, undefined);
}));

test('pediu cartão (sem desconto) e pagou no Pix: pago normal', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', { ...pedido('A'), metodo: 'cartao' });
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  assert.equal(db.ler('pedidos/A').status, 'pago');
}));

test('Pix divergente e sem estoque ao mesmo tempo: fica pago_sem_estoque, com as duas observações', () => comBanco(async (db) => {
  db.por('produtos/p1', { ...produto, variacoes: [{ tam: 'M', qtd: 0 }] });
  db.por('pedidos/A', pedidoPix('A'));
  db.meio = 'credit_card';
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago_sem_estoque');
  assert.equal(p.meioDivergente, true);
  assert.match(p.obs, /cartão/);
  assert.match(p.obs, /sem estoque/);
}));

const CHAVE = { env: { INFINITEPAY_API_KEY: 'inchk_teste' } };
const corpoPagar = (metodo, x = {}) => ({ itens: [{ id: 'p1', tam: 'M', qtd: 1 }], cep: '45830432', freteId: 'retirada', metodo, cliente: { nome: 'Fulano', telefone: '73999999999' }, ...x });

test('/pagar com chave: link a preço de cartão, desconto do Pix pela InfinitePay e opções da documentação', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5, parcelasSemJuros: 10 });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', corpoPagar('pix'), CHAVE);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const { corpo: link, headers } = db.links[0];
  assert.equal(headers['X-Api-Key'], 'inchk_teste');
  assert.deepEqual(link.options, {
    assured_installments: 3, // sempre 3, mesmo com outro valor antigo no painel
    single_payment: true,
    payment_methods_enabled: ['credit_card', 'pix'],
    discounts: { pix: 5 }
  });
  assert.equal(link.items[0].price, 10000, 'o link sai a R$ 100,00 (cartão); a InfinitePay tira os 5% no Pix');
  const ped = db.ler(`pedidos/${(await r.json()).pedido}`);
  assert.equal(ped.metodo, 'pix');
  assert.equal(ped.total, 95, 'o site mostra o preço do Pix que ele escolheu');
  assert.equal(ped.descontoPix, 5);
  assert.deepEqual(ped.precos, { pct: 5, cartao: { total: 100, itens: [100] }, pix: { total: 95, minimo: 95, descontoPix: 5, itens: [95] } });
}));

test('/pagar com chave e sem desconto Pix configurado: não manda discounts', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true });
  db.por('produtos/p1', produto);
  assert.equal((await chamar('/pagar', corpoPagar('cartao'), CHAVE)).status, 200);
  assert.equal(db.links[0].corpo.options.discounts, undefined);
  assert.equal(db.links[0].corpo.options.single_payment, true);
}));

test('/pagar com chave: frete entra no mínimo do Pix (a InfinitePay pode descontar sobre o link todo)', () => comBanco(async (db) => {
  db.por('config/loja', { entregaLocal: true, valorEntregaLocal: 10, cepsLocais: '45830', pixDesconto: 10 });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', corpoPagar('pix', { freteId: 'local', endereco: { rua: 'Rua A', numero: '1', bairro: 'Centro', cidade: 'Eunápolis', uf: 'BA' } }), CHAVE);
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const ped = db.ler(`pedidos/${(await r.json()).pedido}`);
  // site: R$ 90 (camisa com 10%) + R$ 10 de frete = R$ 100; link: R$ 110 → com 10% sobre tudo, R$ 99
  assert.equal(ped.precos.cartao.total, 110);
  assert.equal(ped.precos.pix.total, 100);
  assert.equal(ped.precos.pix.minimo, 99);
}));

/* ---------- verificar() com a chave: link a preço de cartão ---------- */
// pedido criado com a chave: escolheu Pix (R$ 95), link de R$ 100, InfinitePay dá 5% no Pix
const pedidoChave = (id, metodo = 'pix') => ({
  ...pedidoPix(id), metodo, ...(metodo === 'cartao' ? { total: 100, descontoPix: 0, itens: [{ id: 'p1', nome: 'Camisa X', tam: 'M', qtd: 1, preco: 100 }] } : {}),
  precos: { pct: 5, cartao: { total: 100, itens: [100] }, pix: { total: 95, minimo: 95, descontoPix: 5, itens: [95] } }
});

test('com chave: pagou no Pix com paid_amount >= total do Pix → pago com preço de Pix', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A'));
  db.meio = 'pix'; db.check = { amount: 10000, paid_amount: 9500 };
  const d = await (await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' })).json();
  assert.equal(d.status, 'pago');
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago');
  assert.equal(p.total, 95);
  assert.equal(p.descontoPix, 5);
  assert.equal(p.itens[0].preco, 95);
  assert.equal(p.pagamento.valorPago, 95);
  assert.equal(db.ler('produtos/p1').variacoes[0].qtd, 4);
}));

test('com chave: escolheu Pix mas pagou no cartão o preço cheio → pago normal, pedido passa a preço de cartão', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A'));
  db.meio = 'credit_card'; db.parcelas = 6; db.check = { amount: 10000, paid_amount: 10890 };
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago', 'pagou o preço de cartão: não é divergente');
  assert.equal(p.meioDivergente, undefined);
  assert.equal(p.total, 100);
  assert.equal(p.descontoPix, 0);
  assert.equal(p.itens[0].preco, 100);
  const mov = [...db.docs.keys()].filter((k) => k.startsWith('movimentos/')).map((k) => db.ler(k));
  assert.equal(mov[0].preco, 100, 'o lucro do painel usa o preço pago');
}));

test('com chave: cartão abaixo do total do cartão (mas com o preço do Pix) cai na reserva pago_meio_divergente', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A'));
  db.meio = 'credit_card'; db.check = { amount: 9500, paid_amount: 9500 };
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago_meio_divergente');
  assert.match(p.obs, /cartão/);
}));

test('com chave: cartão abaixo até do preço do Pix não confirma', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A'));
  db.meio = 'credit_card'; db.check = { amount: 5000, paid_amount: 5000 };
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  assert.equal(db.ler('pedidos/A').status, 'aguardando');
}));

test('com chave: Pix com paid_amount abaixo do total do Pix não confirma', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A'));
  db.meio = 'pix'; db.check = { amount: 10000, paid_amount: 9000 };
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  assert.equal(db.ler('pedidos/A').status, 'aguardando');
  assert.equal(db.ler('produtos/p1').variacoes[0].qtd, 5);
}));

test('com chave: meio não informado (reserva) → pago_meio_divergente', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A'));
  db.meio = undefined; db.check = { amount: 10000, paid_amount: 9500 };
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago_meio_divergente');
  assert.match(p.obs, /não informou o meio/);
}));

test('com chave: escolheu cartão e pagou no Pix com desconto → pago com preço de Pix', () => comBanco(async (db) => {
  db.por('produtos/p1', produto);
  db.por('pedidos/A', pedidoChave('A', 'cartao'));
  db.meio = 'pix'; db.check = { amount: 10000, paid_amount: 9500 };
  await chamar('/confirmar', { pedido: 'A', transaction_nsu: 't', slug: 's' });
  const p = db.ler('pedidos/A');
  assert.equal(p.status, 'pago');
  assert.equal(p.total, 95);
}));

test('/pagar no cartão: sem desconto', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5 });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', { itens: [{ id: 'p1', tam: 'M', qtd: 1 }], cep: '45830432', freteId: 'retirada', metodo: 'cartao', cliente: { nome: 'Fulano', telefone: '73999999999' } });
  assert.equal(r.status, 200);
  assert.equal(db.links[0].corpo.items[0].price, 10000);
  assert.equal(db.links[0].corpo.options, undefined, 'sem chave de API não manda options');
}));

/* ---------- 4. Turnstile e limite por IP ---------- */
const SECRET = { TURNSTILE_SECRET: 'segredo-teste' };

test('Turnstile ligado: /cupom sem token é recusado e nem consulta o banco', () => comBanco(async (db) => {
  db.por('cupons/B13', { pct: 10 });
  const r = await chamar('/cupom', { codigo: 'B13' }, { env: SECRET, ip: '10.0.0.1' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /robô/);
  assert.equal(db.siteverify.length, 0);
}));

test('Turnstile ligado: token recusado pelo siteverify bloqueia /pagar e não cria pedido', () => comBanco(async (db) => {
  db.turnstile = { success: false, 'error-codes': ['invalid-input-response'] };
  db.por('config/loja', { retirada: true });
  db.por('produtos/p1', produto);
  const r = await chamar('/pagar', { turnstile: 'tk-ruim', itens: [{ id: 'p1', tam: 'M', qtd: 1 }], cep: '45830432', freteId: 'retirada', cliente: { nome: 'Fulano', telefone: '73999999999' } }, { env: SECRET, ip: '10.0.0.2' });
  assert.equal(r.status, 400);
  assert.equal(db.siteverify[0].secret, 'segredo-teste');
  assert.equal(db.siteverify[0].response, 'tk-ruim');
  assert.equal(db.siteverify[0].remoteip, '10.0.0.2');
  assert.equal([...db.docs.keys()].filter((k) => k.startsWith('pedidos/')).length, 0);
  assert.equal(db.links.length, 0);
}));

test('Turnstile ligado: token válido passa', () => comBanco(async (db) => {
  db.por('cupons/B13', { pct: 10 });
  const r = await chamar('/cupom', { codigo: 'B13', turnstile: 'tk-bom' }, { env: SECRET, ip: '10.0.0.3' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { codigo: 'B13', pct: 10 });
}));

test('sem TURNSTILE_SECRET a loja continua vendendo (só avisa no log)', () => comBanco(async (db) => {
  db.por('cupons/B13', { pct: 10 });
  const avisos = []; const warn = console.warn; console.warn = (...a) => avisos.push(a.join(' '));
  try {
    const r = await chamar('/cupom', { codigo: 'B13' }, { ip: '10.0.0.4' });
    assert.equal(r.status, 200);
    assert.equal(db.siteverify.length, 0);
  } finally { console.warn = warn; }
}));

test('limite por IP: a 11ª consulta de cupom no mesmo minuto recebe 429; outro IP segue normal', () => comBanco(async (db) => {
  db.por('cupons/B13', { pct: 10 });
  const st = [];
  for (let i = 0; i < 11; i++) st.push((await chamar('/cupom', { codigo: 'B13' }, { ip: '10.9.9.9' })).status);
  assert.deepEqual(st.slice(0, 10), Array(10).fill(200));
  assert.equal(st[10], 429);
  assert.equal((await chamar('/cupom', { codigo: 'B13' }, { ip: '10.9.9.8' })).status, 200);
}));

test('o webhook da InfinitePay nunca é barrado pelo limite', () => comBanco(async () => {
  for (let i = 0; i < 40; i++) assert.equal((await chamar('/webhook', {}, { ip: '10.7.7.7' })).status, 200);
}));

/* ---------- 2. textos de parcelamento ---------- */
test('regra de parcelas e frases do painel nunca prometem "sem juros" acima de 3x', () => {
  assert.equal(PARC_SEM_JUROS, 3); assert.equal(PARC_MAX, 12);
  assert.equal(TXT_PARC, 'até 3x sem juros ou até 12x com juros');
  assert.equal(ajustarJuros('Parcele em até 12x sem juros'), 'Parcele em até 3x sem juros ou até 12x com juros');
  assert.equal(ajustarJuros('6X SEM JUROS no cartão'), 'até 3x sem juros ou até 12x com juros no cartão');
  assert.equal(ajustarJuros('3x sem juros'), '3x sem juros');
  assert.equal(ajustarJuros('Frete grátis'), 'Frete grátis');
  assert.ok(STATUS_PAGOS.includes('pago_meio_divergente'));
});

test('site e servidor usam o mesmo número de parcelas sem juros e a mesma lista de status pagos', () => {
  const w = readFileSync(new URL('../servidor/worker.js', import.meta.url), 'utf8');
  assert.match(w, new RegExp(`const PARC_SEM_JUROS = ${PARC_SEM_JUROS};`));
  assert.ok(w.includes(`const STATUS_PAGOS = ${JSON.stringify(STATUS_PAGOS).replace(/"/g, "'").replace(/,/g, ', ')};`));
});

test('nenhum texto do site promete "12x sem juros" (ou qualquer coisa acima de 3x)', () => {
  for (const f of ['assets/vitrine.js', 'assets/admin.js', 'index.html', 'servidor/worker.js']) {
    const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    const ruins = [...s.matchAll(/(\d{1,2})\s*x\s*sem\s*juros/gi)].filter((m) => Number(m[1]) > 3);
    assert.deepEqual(ruins.map((m) => m[0]), [], f);
  }
});
