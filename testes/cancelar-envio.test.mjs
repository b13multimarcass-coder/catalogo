// Cancelar envio (etiqueta do Melhor Envio) pelo painel. Tudo FALSO: Firestore, login e Melhor Envio
// (testes/apoio.mjs). Nunca chama a API real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comBanco, chamar, pedido } from './apoio.mjs';

const ENV = { FIREBASE_API_KEY: 'chave-falsa', MELHOR_ENVIO_TOKEN: 'token-falso', MELHOR_ENVIO_EMAIL: 'teste@loja.teste' };
const ADMIN = { Authorization: 'Bearer tk-admin' };
const cancelar = (id, headers = ADMIN) => chamar('/cancelar-envio', { pedido: id }, { env: ENV, headers });

// pedido pago, por transportadora, com a etiqueta na etapa pedida
function montar(db, etiqueta, extras = {}) {
  db.por('admins/uid-loja', { email: 'loja@teste' });
  db.por('pedidos/E', {
    ...pedido('E'), status: 'pago', frete: { id: 'me-1', tipo: 'transportadora', servicoId: 1, nome: 'PAC', preco: 20 },
    endereco: { cep: '45600000', rua: 'Rua A', numero: '1', bairro: 'Centro', cidade: 'Itabuna', uf: 'BA' },
    etiqueta, ...extras
  });
}
const respostas = (mapa) => (caminho, metodo) => {
  const r = mapa[`${metodo} ${caminho}`];
  if (!r) return Response.json({ message: `inesperado: ${metodo} ${caminho}` }, { status: 500 });
  return typeof r === 'function' ? r() : r;
};

test('sem login de admin: erro e não chama o Melhor Envio', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf', rastreio: 'ME1' });
  for (const headers of [{}, { Authorization: 'Bearer outro' }]) {
    const r = await cancelar('E', headers);
    assert.equal(r.status, 400);
    assert.match((await r.json()).erro, /Entre no painel|Login vencido/);
  }
  assert.equal(db.me.length, 0);
  assert.equal(db.ler('pedidos/E').etiqueta.status, 'gerada');
}));

test('admin sem cadastro em admins/: erro', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1' });
  db.docs.delete('admins/uid-loja');
  const r = await cancelar('E');
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /não tem acesso/);
  assert.equal(db.me.length, 0);
}));

test('pedido sem etiqueta: erro "Esse pedido não tem etiqueta"', () => comBanco(async (db) => {
  montar(db, undefined);
  const r = await cancelar('E');
  assert.equal(r.status, 400);
  assert.equal((await r.json()).erro, 'Esse pedido não tem etiqueta');
  assert.equal(db.me.length, 0);
}));

test('etiqueta no carrinho: DELETE /cart/{id} (204) e grava cancelada', () => comBanco(async (db) => {
  montar(db, { status: 'carrinho', meId: 'ord-9', em: 1 });
  db.meResposta = respostas({ 'DELETE /cart/ord-9': () => new Response(null, { status: 204 }) });
  const r = await cancelar('E');
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.deepEqual(db.me.map((c) => `${c.metodo} ${c.caminho}`), ['DELETE /cart/ord-9']);
  assert.equal(db.me[0].headers.Authorization, 'Bearer token-falso');
  const p = db.ler('pedidos/E');
  assert.equal(p.etiqueta.status, 'cancelada');
  assert.ok(p.etiqueta.canceladaEm > 0);
  assert.equal(p.envioCancelado, true);
  assert.equal((await r.json()).status, 'cancelada');
}));

test('etiqueta "erro" com meId também sai do carrinho', () => comBanco(async (db) => {
  montar(db, { status: 'erro', meId: 'ord-8' });
  db.meResposta = respostas({ 'DELETE /cart/ord-8': () => new Response(null, { status: 204 }) });
  assert.equal((await cancelar('E')).status, 200);
  assert.equal(db.ler('pedidos/E').etiqueta.status, 'cancelada');
}));

test('gerada e cancellable true: chama /shipment/cancel com reason_id "2", grava cancelada e tira o rastreio da etiqueta', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf', rastreio: 'ME123BR' }, { rastreio: 'ME123BR' });
  db.meResposta = respostas({
    'POST /shipment/cancellable': Response.json({ 'ord-1': { cancellable: true, time: 0 } }),
    'POST /shipment/cancel': Response.json({ 'ord-1': { canceled: true } })
  });
  const r = await cancelar('E');
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.deepEqual(db.me.map((c) => c.caminho), ['/shipment/cancellable', '/shipment/cancel']);
  assert.deepEqual(db.me[0].corpo, { orders: ['ord-1'] });
  assert.deepEqual(db.me[1].corpo, { order: { id: 'ord-1', reason_id: '2', description: 'Pedido E cancelado pela loja' } });
  const p = db.ler('pedidos/E');
  assert.equal(p.etiqueta.status, 'cancelada');
  assert.equal(p.etiqueta.meId, 'ord-1');
  assert.equal(p.envioCancelado, true);
  assert.equal(p.rastreio, '', 'o rastreio veio da etiqueta e sai');
}));

test('rastreio digitado à mão (diferente do da etiqueta) fica no pedido', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', rastreio: 'ME123BR' }, { rastreio: 'AA111111111BR' });
  db.meResposta = respostas({
    'POST /shipment/cancellable': Response.json({ 'ord-1': { cancellable: true, time: 0 } }),
    'POST /shipment/cancel': Response.json({ 'ord-1': { canceled: true } })
  });
  assert.equal((await cancelar('E')).status, 200);
  assert.equal(db.ler('pedidos/E').rastreio, 'AA111111111BR');
}));

test('cancellable false: erro claro, não chama /shipment/cancel e o pedido fica intacto', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf', rastreio: 'ME123BR' }, { rastreio: 'ME123BR' });
  const antes = structuredClone(db.docs.get('pedidos/E'));
  db.meResposta = respostas({ 'POST /shipment/cancellable': Response.json({ 'ord-1': { cancellable: false, time: 0 } }) });
  const r = await cancelar('E');
  assert.equal(r.status, 400);
  assert.equal((await r.json()).erro, 'O Melhor Envio não deixa cancelar esta etiqueta: ela já foi postada ou a coleta já foi avisada. Fale com o suporte do Melhor Envio.');
  assert.deepEqual(db.me.map((c) => c.caminho), ['/shipment/cancellable']);
  assert.deepEqual(db.docs.get('pedidos/E'), antes, 'nada mudou no pedido (nem o updateTime)');
}));

test('cancel sem canceled true: erro e a etiqueta volta como estava', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf' });
  db.meResposta = respostas({
    'POST /shipment/cancellable': Response.json({ 'ord-1': { cancellable: true, time: 0 } }),
    'POST /shipment/cancel': Response.json({ 'ord-1': { canceled: false } })
  });
  const r = await cancelar('E');
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /não confirmou o cancelamento/);
  const p = db.ler('pedidos/E');
  assert.deepEqual(p.etiqueta, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf' });
  assert.equal(p.envioCancelado, undefined);
}));

test('422 do Melhor Envio: mostra a mensagem dele', () => comBanco(async (db) => {
  montar(db, { status: 'paga', meId: 'ord-1' });
  db.meResposta = respostas({
    'POST /shipment/cancellable': Response.json({ 'ord-1': { cancellable: true, time: 0 } }),
    'POST /shipment/cancel': Response.json({ message: 'The given data was invalid.', errors: { 'order.id': ['Etiqueta já postada.'] } }, { status: 422 })
  });
  const r = await cancelar('E');
  assert.equal(r.status, 400);
  assert.equal((await r.json()).erro, 'Melhor Envio: Etiqueta já postada.');
  assert.equal(db.ler('pedidos/E').etiqueta.status, 'paga');
}));

test('segunda chamada (já cancelada) não chama a API de novo', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf' });
  db.meResposta = respostas({
    'POST /shipment/cancellable': Response.json({ 'ord-1': { cancellable: true, time: 0 } }),
    'POST /shipment/cancel': Response.json({ 'ord-1': { canceled: true } })
  });
  assert.equal((await cancelar('E')).status, 200);
  assert.equal(db.me.length, 2);
  const r2 = await cancelar('E');
  assert.equal(r2.status, 200);
  assert.equal((await r2.json()).status, 'cancelada');
  assert.equal(db.me.length, 2, 'nenhuma chamada nova ao Melhor Envio');
}));

test('dois cliques ao mesmo tempo: só um cancela', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1', url: 'https://x/pdf' });
  db.meResposta = respostas({
    'POST /shipment/cancellable': () => Response.json({ 'ord-1': { cancellable: true, time: 0 } }),
    'POST /shipment/cancel': () => Response.json({ 'ord-1': { canceled: true } })
  });
  // o segundo clique ou bate na trava (400) ou já acha a etiqueta cancelada (200); nunca cancela de novo
  const rs = await Promise.all([cancelar('E'), cancelar('E'), cancelar('E')]);
  assert.ok(rs.some((r) => r.status === 200));
  assert.equal(db.me.filter((c) => c.caminho === '/shipment/cancel').length, 1);
  assert.equal(db.ler('pedidos/E').etiqueta.status, 'cancelada');
}));

test('401 do Melhor Envio: mensagem do token/permissão', () => comBanco(async (db) => {
  montar(db, { status: 'gerada', meId: 'ord-1' });
  db.meResposta = () => Response.json({ message: 'Unauthenticated.' }, { status: 401 });
  const r = await cancelar('E');
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /token venceu ou não tem todas as permissões/);
  assert.equal(db.ler('pedidos/E').etiqueta.status, 'gerada');
}));

test('403 ao remover do carrinho: mensagem de permissão e etiqueta volta como estava', () => comBanco(async (db) => {
  montar(db, { status: 'carrinho', meId: 'ord-9' });
  db.meResposta = () => Response.json({ message: 'This action is unauthorized.' }, { status: 403 });
  const r = await cancelar('E');
  assert.match((await r.json()).erro, /permissões/);
  assert.deepEqual(db.ler('pedidos/E').etiqueta, { status: 'carrinho', meId: 'ord-9' });
}));

test('etiqueta cancelada não pode ser "continuada" pelo /etiqueta', () => comBanco(async (db) => {
  montar(db, { status: 'cancelada', meId: 'ord-1', canceladaEm: 1 });
  const r = await chamar('/etiqueta', { pedido: 'E' }, { env: ENV, headers: ADMIN });
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /foi cancelada/);
  assert.equal(db.me.length, 0);
}));
