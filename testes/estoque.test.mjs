// Teste do servidor (servidor/worker.js) com Firestore e InfinitePay FALSOS, tudo na memória.
// Nada sai do computador. Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker from '../servidor/worker.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  SITE_URL: 'https://loja.teste/', FIREBASE_PROJECT_ID: 'demo-b13', FIREBASE_CLIENT_EMAIL: 'teste@demo',
  FIREBASE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), INFINITEPAY_HANDLE: 'teste'
};

// ---- Firestore falso (REST) ----
function bancoFalso() {
  const docs = new Map();
  let relogio = 0, auto = 0;
  const valor = (v) => {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x)])) } };
  };
  const por = (caminho, dados) => docs.set(caminho, { fields: valor(dados).mapValue.fields, updateTime: `t${++relogio}` });
  const espera = () => new Promise((r) => setTimeout(r, Math.random() * 5));
  async function tratar(url, init = {}) {
    const u = new URL(url);
    if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'tk', expires_in: 3600 });
    if (u.hostname === 'api.checkout.infinitepay.io' && u.pathname === '/payment_check') {
      const b = JSON.parse(init.body);
      const pedido = docs.get(`pedidos/${b.order_nsu}`);
      return Response.json({ success: true, paid: true, amount: Math.round(Number(pedido.fields.total.doubleValue ?? pedido.fields.total.integerValue) * 100), capture_method: 'pix' });
    }
    const m = u.pathname.match(/\/documents\/(.+)$/);
    if (!m) throw new Error('fetch inesperado ' + url);
    const caminho = decodeURIComponent(m[1]);
    await espera();
    const metodo = init.method || 'GET';
    if (metodo === 'GET') {
      const d = docs.get(caminho);
      return d ? Response.json({ name: 'x/' + caminho, fields: d.fields, updateTime: d.updateTime }) : new Response('{}', { status: 404 });
    }
    if (metodo === 'POST') { const id = 'auto' + ++auto; docs.set(`${caminho}/${id}`, { fields: JSON.parse(init.body).fields, updateTime: `t${++relogio}` }); return Response.json({}); }
    // PATCH com updateMask e condições
    const atual = docs.get(caminho);
    const quer = u.searchParams.get('currentDocument.updateTime');
    if (quer && (!atual || atual.updateTime !== quer)) return new Response('{}', { status: 400 });
    if (u.searchParams.get('currentDocument.exists') === 'false' && atual) return new Response('{}', { status: 409 });
    const mascara = u.searchParams.getAll('updateMask.fieldPaths');
    const novos = JSON.parse(init.body).fields;
    const fields = mascara.length ? { ...(atual?.fields || {}), ...Object.fromEntries(mascara.map((k) => [k, novos[k]]).filter(([, v]) => v)) } : novos;
    docs.set(caminho, { fields, updateTime: `t${++relogio}` });
    return Response.json({});
  }
  const ler = (caminho) => {
    const d = docs.get(caminho);
    const de = (v) => ('integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue : 'stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(de) : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, de(x)])) : null);
    return d && Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, de(v)]));
  };
  return { docs, por, tratar, ler };
}

const chamar = (caminho, corpo) => worker.fetch(new Request('https://worker.teste' + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://loja.teste' }, body: JSON.stringify(corpo) }), env, { waitUntil() {} });
const pedido = (id, qtd = 1) => ({ id, criadoEm: Date.now(), status: 'aguardando', itens: [{ id: 'p1', nome: 'Camisa X', tam: 'M', qtd, preco: 100 }], subtotal: 100 * qtd, total: 100 * qtd, metodo: 'pix', frete: { id: 'retirada', tipo: 'retirada', nome: 'Retirar', preco: 0 }, cliente: { nome: 'Fulano', telefone: '5573999999999' }, pagamento: {} });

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
