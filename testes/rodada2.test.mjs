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

test('/pagar: Pix aplica o desconto e o link sai com "até 3x sem juros" (assured_installments 3), sem tentar travar o meio', () => comBanco(async (db) => {
  db.por('config/loja', { retirada: true, pixDesconto: 5, parcelasSemJuros: 10 });
  db.por('produtos/p1', produto);
  const corpo = { itens: [{ id: 'p1', tam: 'M', qtd: 1 }], cep: '45830432', freteId: 'retirada', metodo: 'pix', cliente: { nome: 'Fulano', telefone: '73999999999' } };
  const r = await chamar('/pagar', corpo, { env: { INFINITEPAY_API_KEY: 'inchk_teste' } });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const link = db.links[0].corpo;
  assert.deepEqual(link.options, { assured_installments: 3 }, 'sempre 3, mesmo com outro valor antigo no painel');
  assert.equal(link.items[0].price, 9500, 'R$ 95,00 no Pix');
  const ped = db.ler(`pedidos/${(await r.json()).pedido}`);
  assert.equal(ped.metodo, 'pix');
  assert.equal(ped.descontoPix, 5);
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
