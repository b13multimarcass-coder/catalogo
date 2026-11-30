// Testa firestore.rules no EMULADOR local (nunca no banco de produção).
// Rodar: firebase emulators:exec --only firestore --project demo-b13 "node --test testes/regras.emulador.mjs"
// O projeto "demo-..." só existe no emulador: nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const host = process.env.FIRESTORE_EMULATOR_HOST;
const projeto = process.env.GCLOUD_PROJECT || 'demo-b13';
if (!host || !projeto.startsWith('demo-')) {
  test('regras (precisa do emulador com projeto demo-*)', { skip: true }, () => {});
} else {
  const base = `http://${host}/v1/projects/${projeto}/databases/(default)/documents`;
  const valor = (v) => {
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
    return { mapValue: { fields: campos(v) } };
  };
  const campos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valor(v)]));
  // grava como visitante anônimo (sem login): passa pelas regras
  const gravar = async (caminho, dados) => (await fetch(`${base}/${caminho}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: campos(dados) }) })).status;
  let n = 0;
  const vid = () => 'teste' + Date.now().toString(36) + (n++).toString().padStart(6, '0') + 'abcdef';
  const item = (x = {}) => ({ id: 'abc123', nome: 'Camisa Flamengo', tam: 'M', qtd: 1, preco: 199.9, ...x });
  const ficha = (x = {}) => ({ ultimo: Date.now(), pagina: 'Início', aparelho: 'celular', ...x });

  test('ficha normal do site passa', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: [item(), item({ id: 'x2', pers: 'JOAO 10' })], valor: 399.8, etapa: 'sacola', vistos: [{ id: 'abc123', n: 2, t: Date.now() }] })), 200);
  });
  test('valor em texto (HTML) é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ valor: '<img src=x onerror=alert(1)>' })), 403);
  });
  test('sacola com mais de 20 peças é recusada; com 20 passa', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: Array.from({ length: 21 }, () => item()) })), 403);
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: Array.from({ length: 20 }, () => item()) })), 200);
  });
  test('ficha com 20 itens + 15 vistos passa', async () => {
    const vistos = Array.from({ length: 15 }, (_, i) => ({ id: 'p' + i, n: 1, t: Date.now() }));
    const sacola = Array.from({ length: 20 }, (_, i) => item({ id: 'p' + i, pers: 'JOAO 10' }));
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola, vistos, valor: 3998, etapa: 'checkout' })), 200);
  });
  test('vistos com mais de 15 são recusados', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ vistos: Array.from({ length: 16 }, (_, i) => ({ id: 'p' + i, n: 1, t: 1 })) })), 403);
  });
  test('sacola em texto é recusada', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: '<script>alert(1)</script>' })), 403);
  });
  test('whats com letras é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ whats: '<b>73</b>' })), 403);
  });
  test('origem/aparelho longos são recusados', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ origem: 'x'.repeat(40) })), 403);
  });

  /* ---------- capas/{produtoId}: público lê, só o lojista grava ---------- */
  // "Bearer owner" passa por cima das regras (só existe no emulador): prepara os dados do teste.
  const comoDono = (caminho, dados) => fetch(`${base}/${caminho}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: campos(dados) }) });
  // token sem assinatura: o emulador aceita e as regras enxergam request.auth.uid
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const tokenDe = (uid) => { const t = Math.floor(Date.now() / 1000); return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${projeto}`, aud: projeto, auth_time: t, user_id: uid, sub: uid, iat: t, exp: t + 3600, firebase: { sign_in_provider: 'password' } })}.`; };
  const comoUsuario = async (uid, metodo, caminho, dados) => (await fetch(`${base}/${caminho}`, { method: metodo, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenDe(uid)}` }, ...(dados ? { body: JSON.stringify({ fields: campos(dados) }) } : {}) })).status;
  const ler = async (caminho) => (await fetch(`${base}/${caminho}`)).status;
  const capa = { img: 'data:image/webp;base64,UklGRg==', v: 1764460000000 };

  test('capas: público (sem login) lê', async () => {
    assert.equal((await comoDono('capas/pTesteLer', capa)).status, 200);
    assert.equal(await ler('capas/pTesteLer'), 200);
  });
  test('capas: visitante sem login não grava nem apaga', async () => {
    assert.equal(await gravar('capas/pTesteVisitante', capa), 403);
    assert.equal((await fetch(`${base}/capas/pTesteLer`, { method: 'DELETE' })).status, 403);
  });
  test('capas: logado sem admins/{uid} não grava', async () => {
    assert.equal(await comoUsuario('naoAdmin1', 'PATCH', 'capas/pTesteNaoAdmin', capa), 403);
  });
  test('capas: lojista (admins/{uid}) grava e apaga', async () => {
    assert.equal((await comoDono('admins/lojistaTeste', { nome: 'B13' })).status, 200);
    assert.equal(await comoUsuario('lojistaTeste', 'PATCH', 'capas/pTesteAdmin', capa), 200);
    assert.equal(await comoUsuario('lojistaTeste', 'DELETE', 'capas/pTesteAdmin'), 200);
  });
  test('produtos: lojista grava capaV e apaga o thumb antigo (migração)', async () => {
    assert.equal((await comoDono('produtos/pTesteMig', { nome: 'Camisa', thumb: 'data:image/jpeg;base64,AAAA' })).status, 200);
    const r = await fetch(`${base}/produtos/pTesteMig?updateMask.fieldPaths=capaV&updateMask.fieldPaths=thumb`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenDe('lojistaTeste')}` }, body: JSON.stringify({ fields: campos({ capaV: 1764460000000 }) }) });
    assert.equal(r.status, 200);
    const d = await (await fetch(`${base}/produtos/pTesteMig`)).json();
    assert.equal(d.fields.thumb, undefined);
    assert.equal(d.fields.capaV.integerValue, '1764460000000');
  });
}
