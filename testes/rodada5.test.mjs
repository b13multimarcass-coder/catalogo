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
  // sem desconto no Pix, a opção "Pix" some (Pix + cartão continua, sem desconto na parte do Pix)
  assert.match(tela, /if \(!pixCk\(\) && ck\.metodo === 'pix'\) ck\.metodo = 'cartao'/);
  assert.match(tela, /\$\{pixCk\(\) \? `<label class="op \$\{ck\.metodo === 'pix'/);
  assert.match(v, /pagamentoMisto\(loja, c, frete, numBr\(ck\.valorCartao\), !pixCk\(\)\)/);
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

/* ---------- 3. entrega local em Eunápolis (teste 5 do cliente, CEP 45821-130) ---------- */
// cepsLocais da config de produção, separada por ponto e vírgula (o worker antigo só separava por vírgula)
const CEPS_PROD = Array.from({ length: 14 }, (_, k) => String(45820 + k)).join('; '); // "45820; 45821; ...; 45833"
const cfgProd = { retirada: true, entregaLocal: true, valorEntregaLocal: 10, cidade: 'Eunápolis', cepsLocais: CEPS_PROD };

test('regressão: string de produção "45820; 45821; ...; 45833" (assets/cep.js e worker)', async () => {
  assert.ok(CEPS_PROD.startsWith('45820; 45821; ') && CEPS_PROD.endsWith('; 45833'));
  const site = await import('../assets/cep.js');
  const fonte = ler('servidor/worker.js');
  const worker = new Function(`${fonte.slice(fonte.indexOf('function lerCeps('), fonte.indexOf('// Mesma regra de assets/data.js (opcoesLocais)'))}; return { lerCeps, cepNaLista };`)();
  for (const impl of [site, worker]) {
    assert.equal(impl.lerCeps(CEPS_PROD).erros.length, 0);
    assert.equal(impl.cepNaLista(CEPS_PROD, '45821130'), true);
    assert.equal(impl.cepNaLista(CEPS_PROD, '45821-130'), true);
    assert.equal(impl.cepNaLista(CEPS_PROD, '45810000'), false);
  }
});

test('regressão: no site, 45821-130 tem entrega local de R$ 10 e ela vem pré-selecionada; 45810000 não', async () => {
  globalThis.location ??= { hostname: 'localhost' };
  const { opcoesLocais, freteInicial } = await import('../assets/data.js');
  for (const cep of ['45821130', '45821-130']) {
    const ops = opcoesLocais(cfgProd, cep.replace(/\D/g, ''), 100);
    const local = ops.find((o) => o.tipo === 'local');
    assert.ok(local, cep);
    assert.equal(local.preco, 10);
    const transp = [{ id: 'me-1', tipo: 'transportadora', preco: 8 }];
    assert.equal(freteInicial([...ops, ...transp]), 'local', 'entrega local vem marcada no checkout');
  }
  assert.equal(opcoesLocais(cfgProd, '45810000', 100).some((o) => o.tipo === 'local'), false);
});

test('regressão: /frete do worker com a config de produção dá entrega local para 45821-130', () => comBanco(async (db) => {
  db.por('config/loja', cfgProd);
  db.por('produtos/p1', produto);
  const itens = [{ id: 'p1', tam: 'M', qtd: 1 }];
  for (const cep of ['45821130', '45821-130']) {
    const r = await (await chamar('/frete', { cep, itens })).json();
    const local = r.opcoes.find((o) => o.tipo === 'local');
    assert.ok(local, cep);
    assert.equal(local.preco, 10);
  }
  const fora = await (await chamar('/frete', { cep: '45810000', itens })).json();
  assert.equal(fora.opcoes.some((o) => o.tipo === 'local'), false);
}));
