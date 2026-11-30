// Rodada 3 (revisão de QA). Tudo com Firestore, login e Melhor Envio FALSOS: nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../servidor/worker.js';
import { comBanco, env, pedido } from './apoio.mjs';
import { readFileSync } from 'node:fs';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const { STATUS_LIBERAR } = await import('../assets/data.js');

/* ---------- etiqueta do Melhor Envio só para "pago" ou "enviado" ---------- */
const pedidoTransp = (id, status) => ({
  ...pedido(id), status,
  frete: { id: 'me-1', tipo: 'transportadora', servicoId: 1, nome: 'PAC', empresa: 'Correios', preco: 20 },
  endereco: { cep: '45830432', rua: 'Rua A', numero: '1', bairro: 'Centro', cidade: 'Eunápolis', uf: 'BA' }
});
// chama /etiqueta como lojista logado; o login (identitytoolkit) e o Melhor Envio são falsos
async function etiqueta(db, id) {
  db.por('admins/uid-loja', { ok: true });
  const meChamadas = [];
  const tratar = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = new URL(url);
    if (u.hostname === 'identitytoolkit.googleapis.com') return Response.json({ users: [{ localId: 'uid-loja' }] });
    if (u.hostname.endsWith('melhorenvio.com.br')) { meChamadas.push(u.pathname); return Response.json({ error: 'parou aqui no teste' }, { status: 400 }); }
    return tratar(url, init);
  };
  try {
    const r = await worker.fetch(new Request('https://worker.teste/etiqueta', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://loja.teste', Authorization: 'Bearer tk' },
      body: JSON.stringify({ pedido: id })
    }), { ...env, FIREBASE_API_KEY: 'k', MELHOR_ENVIO_TOKEN: 'me' }, { waitUntil() {} });
    return { status: r.status, corpo: await r.json(), meChamadas };
  } finally { globalThis.fetch = tratar; }
}

for (const [status, frase] of [['pago_sem_estoque', /faltou estoque/], ['pago_meio_divergente', /Pix pago no cartão/]]) {
  test(`etiqueta bloqueada no servidor para "${status}" (nem chega no Melhor Envio)`, () => comBanco(async (db) => {
    db.por('pedidos/E', pedidoTransp('E', status));
    const r = await etiqueta(db, 'E');
    assert.equal(r.status, 400);
    assert.match(r.corpo.erro, frase);
    assert.deepEqual(r.meChamadas, []);
    assert.equal(db.ler('pedidos/E').etiqueta, undefined, 'não marca a etiqueta como "criando"');
  }));
}

test('etiqueta bloqueada para pedido aguardando pagamento', () => comBanco(async (db) => {
  db.por('pedidos/E', pedidoTransp('E', 'aguardando'));
  const r = await etiqueta(db, 'E');
  assert.equal(r.status, 400);
  assert.match(r.corpo.erro, /pagamento aprovado/);
  assert.deepEqual(r.meChamadas, []);
}));

for (const status of ['pago', 'enviado']) {
  test(`etiqueta liberada para "${status}" (passa da trava de status)`, () => comBanco(async (db) => {
    db.por('pedidos/E', pedidoTransp('E', status));
    const r = await etiqueta(db, 'E');
    // sem remetente cadastrado ela para no passo seguinte, o que prova que a trava de status deixou passar
    assert.doesNotMatch(r.corpo.erro || '', /pagamento aprovado|faltou estoque|Pix pago no cartão/);
    assert.match(r.corpo.erro || '', /remetente/);
  }));
}

/* ---------- "Resolvido: liberar para envio" vale para sem estoque e para Pix pago no cartão ---------- */

test('painel mostra "Resolvido: liberar para envio" para pago_sem_estoque e pago_meio_divergente', () => {
  assert.deepEqual([...STATUS_LIBERAR].sort(), ['pago_meio_divergente', 'pago_sem_estoque']);
  const adm = readFileSync(new URL('../assets/admin.js', import.meta.url), 'utf8');
  assert.match(adm, /\$\{STATUS_LIBERAR\.includes\(p\.status\) \? '<button class="btn sec" data-x="liberar"/);
  assert.match(adm, /if \(x === 'liberar' && STATUS_LIBERAR\.includes\(p\.status\)\) campos = \{ status: 'pago' \}/);
  // o aviso de sem estoque explica o botão
  assert.match(adm, /Pago, mas faltou estoque<small>[^<]*Resolvido: liberar para envio[^<]*volta para "Pago, a enviar"/);
});

for (const status of ['pago_sem_estoque', 'pago_meio_divergente']) {
  test(`"${status}" liberado no painel (status vira "pago"): etiqueta passa da trava`, () => comBanco(async (db) => {
    db.por('pedidos/E', { ...pedidoTransp('E', status), obs: 'Pago, mas sem estoque: Camisa M.' });
    // o que o botão faz: só o status volta para "pago" (a obs fica como histórico)
    db.por('pedidos/E', { ...db.ler('pedidos/E'), status: 'pago' });
    const r = await etiqueta(db, 'E');
    assert.doesNotMatch(r.corpo.erro || '', /pagamento aprovado|faltou estoque|Pix pago no cartão/);
    assert.match(r.corpo.erro || '', /remetente/);
    assert.equal(db.ler('pedidos/E').obs, 'Pago, mas sem estoque: Camisa M.');
  }));
}
