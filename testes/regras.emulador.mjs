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
  test('item da sacola com campo a mais é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: [item({ html: '<b>x</b>' })] })), 403);
  });
  test('qtd em texto é recusada', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: [item({ qtd: '1<script>' })] })), 403);
  });
  test('nome do item muito grande é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: [item({ nome: 'x'.repeat(200) })] })), 403);
  });
  test('item que não é objeto é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: ['<script>alert(1)</script>'] })), 403);
  });
  test('sacola com mais de 20 peças é recusada; com 20 passa', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: Array.from({ length: 21 }, () => item()) })), 403);
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: Array.from({ length: 20 }, () => item()) })), 200);
  });
  test('item 20 inválido no meio de uma sacola cheia é recusado', async () => {
    const s = Array.from({ length: 20 }, () => item());
    s[19] = item({ qtd: 'x' });
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ sacola: s })), 403);
  });
  test('whats com letras é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ whats: '<b>73</b>' })), 403);
  });
  test('origem/aparelho longos são recusados', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ origem: 'x'.repeat(40) })), 403);
  });
  test('visto com campo a mais é recusado', async () => {
    assert.equal(await gravar(`visitantes/${vid()}`, ficha({ vistos: [{ id: 'a', n: 1, t: 1, x: '<b>' }] })), 403);
  });
}
