// Apoio dos testes do servidor: Firestore, InfinitePay e Turnstile FALSOS, tudo na memória.
import { generateKeyPairSync } from 'node:crypto';
import worker from '../servidor/worker.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const env = {
  SITE_URL: 'https://loja.teste/', FIREBASE_PROJECT_ID: 'demo-b13', FIREBASE_CLIENT_EMAIL: 'teste@demo',
  FIREBASE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), INFINITEPAY_HANDLE: 'teste'
};

// ---- Firestore falso (REST) ----
export function bancoFalso() {
  const docs = new Map();
  // meio: o que a InfinitePay "responde" no payment_check; links: corpos enviados ao /links;
  // turnstile: resposta do siteverify; siteverify: o que o servidor mandou para lá
  const falso = { docs, meio: 'pix', parcelas: 1, links: [], turnstile: { success: true }, siteverify: [], me: [], meResposta: null };
  Object.assign(falso, { por: (...a) => por(...a), tratar: (...a) => tratar(...a), ler: (...a) => ler(...a) });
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
      const pedido = docs.get(`pedidos/${String(b.order_nsu).replace(/-(P|C)$/, "")}`); // Pix + cartão: pedido-P / pedido-C
      // falso.check: campos que o teste quer forçar na resposta (ex.: amount, paid_amount)
      return Response.json({ success: true, paid: true, amount: Math.round(Number(pedido.fields.total.doubleValue ?? pedido.fields.total.integerValue) * 100), capture_method: falso.meio, installments: falso.parcelas, ...(falso.check || {}) });
    }
    if (u.hostname === 'api.checkout.infinitepay.io' && u.pathname === '/links') {
      falso.links.push({ corpo: JSON.parse(init.body), headers: init.headers || {} });
      return Response.json({ url: 'https://checkout.infinitepay.io/teste/abc' });
    }
    // login do painel FALSO: só o token 'tk-admin' vira a conta 'uid-loja' (o teste cria admins/uid-loja)
    if (u.hostname === 'identitytoolkit.googleapis.com') {
      const { idToken } = JSON.parse(init.body || '{}');
      return Response.json(idToken === 'tk-admin' ? { users: [{ localId: 'uid-loja' }] } : { error: { message: 'INVALID_ID_TOKEN' } }, { status: idToken === 'tk-admin' ? 200 : 400 });
    }
    // Melhor Envio FALSO (nunca a API real): guarda cada chamada em falso.me e responde com falso.meResposta
    // (função (caminho, metodo, corpo) => Response). Sem resposta definida, dá erro 500 para o teste notar.
    if (u.hostname.endsWith('melhorenvio.com.br')) {
      const caminho = u.pathname.replace(/^\/api\/v2\/me/, '');
      const metodo = init.method || 'GET';
      const corpo = init.body ? JSON.parse(init.body) : null;
      falso.me.push({ caminho, metodo, corpo, headers: init.headers || {} });
      return falso.meResposta ? falso.meResposta(caminho, metodo, corpo) : Response.json({ message: 'sem resposta no teste' }, { status: 500 });
    }
    if (u.hostname === 'challenges.cloudflare.com') {
      falso.siteverify.push(Object.fromEntries(new URLSearchParams(String(init.body))));
      return Response.json(falso.turnstile);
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
  return falso;
}

// opcoes: { env: variáveis extras do Worker, ip: CF-Connecting-IP, headers: cabeçalhos extras (ex.: Authorization) }
export const chamar = (caminho, corpo, opcoes = {}) => worker.fetch(new Request('https://worker.teste' + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://loja.teste', ...(opcoes.ip ? { 'CF-Connecting-IP': opcoes.ip } : {}), ...(opcoes.headers || {}) }, body: JSON.stringify(corpo) }), { ...env, ...(opcoes.env || {}) }, { waitUntil() {} });
// troca o fetch global pelo falso só durante o teste
export async function comBanco(fn) {
  const db = bancoFalso();
  const antes = globalThis.fetch;
  globalThis.fetch = db.tratar;
  try { return await fn(db); } finally { globalThis.fetch = antes; }
}
export const pedido = (id, qtd = 1) => ({ id, criadoEm: Date.now(), status: 'aguardando', itens: [{ id: 'p1', nome: 'Camisa X', tam: 'M', qtd, preco: 100 }], subtotal: 100 * qtd, total: 100 * qtd, metodo: 'pix', frete: { id: 'retirada', tipo: 'retirada', nome: 'Retirar', preco: 0 }, cliente: { nome: 'Fulano', telefone: '5573999999999' }, pagamento: {} });

