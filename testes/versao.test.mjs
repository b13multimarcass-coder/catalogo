// Versão da chuteira (Futsal, Society, Campo): estoque por versão + tamanho. Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const data = await import('../assets/data.js');
const { mesmaVar, modelosDe, estoqueDe, varDe, rotuloVar, ajustesDoCadastro, MODELOS_PADRAO } = data;

const chuteira = {
  nome: 'Chuteira Pro Touch', categoria: 'chuteira', preco: 300, modelos: ['Futsal', 'Society'],
  variacoes: [{ tam: '40', qtd: 2, modelo: 'Futsal' }, { tam: '40', qtd: 5, modelo: 'Society' }, { tam: '41', qtd: 0, modelo: 'Society' }]
};
const camisa = { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 3 }, { tam: 'G', qtd: 1 }] };

/* ---------- 1. dados ---------- */
test('MODELOS_PADRAO da chuteira: Futsal, Society e Campo', () => {
  assert.deepEqual(MODELOS_PADRAO.chuteira, ['Futsal', 'Society', 'Campo']);
});
test('mesmaVar: tamanho e versão iguais; sem versão bate com vazio/undefined', () => {
  assert.equal(mesmaVar({ tam: '40', modelo: 'Society' }, '40', 'Society'), true);
  assert.equal(mesmaVar({ tam: '40', modelo: 'Society' }, '40', 'Futsal'), false);
  assert.equal(mesmaVar({ tam: '40', modelo: 'Society' }, '40'), false, 'variação com versão não bate sem versão');
  assert.equal(mesmaVar({ tam: '40' }, '40', 'Society'), false);
  assert.equal(mesmaVar({ tam: 'M' }, 'M'), true);
  assert.equal(mesmaVar({ tam: 'M' }, 'M', ''), true);
  assert.equal(mesmaVar({ tam: 'M', modelo: '' }, 'M', undefined), true);
  assert.equal(mesmaVar({ tam: 'M' }, 'G'), false);
  assert.equal(mesmaVar(undefined, 'M'), false);
});
test('modelosDe: lista limpa (sem vazio, sem repetir, só texto), produto antigo = []', () => {
  assert.deepEqual(modelosDe(chuteira), ['Futsal', 'Society']);
  assert.deepEqual(modelosDe(camisa), []);
  assert.deepEqual(modelosDe({ modelos: [] }), []);
  assert.deepEqual(modelosDe({ modelos: ' Futsal ' }), [], 'texto solto não é lista');
  assert.deepEqual(modelosDe({ modelos: ['Campo', '', ' ', null, 3, 'Campo', ' Futsal '] }), ['Campo', 'Futsal']);
  assert.deepEqual(modelosDe(null), []);
});
test('estoqueDe e varDe por versão + tamanho; esgotado manual zera', () => {
  assert.equal(estoqueDe(chuteira, '40', 'Futsal'), 2);
  assert.equal(estoqueDe(chuteira, '40', 'Society'), 5);
  assert.equal(estoqueDe(chuteira, '41', 'Society'), 0);
  assert.equal(estoqueDe(chuteira, '41', 'Futsal'), 0, 'tamanho que não existe na versão');
  assert.equal(estoqueDe(chuteira, '40'), 0, 'sem versão num produto com versões: nada');
  assert.equal(estoqueDe(camisa, 'M'), 3, 'produto antigo igual a hoje');
  assert.equal(estoqueDe({ ...camisa, esgotadoManual: true }, 'M'), 0);
  assert.equal(varDe(chuteira, '40', 'Society').qtd, 5);
  assert.equal(varDe(camisa, 'XG'), undefined);
});
test('rotuloVar: "Versão Society · Tamanho 40"; sem versão como hoje', () => {
  assert.equal(rotuloVar('40', 'Society'), 'Versão Society · Tamanho 40');
  assert.equal(rotuloVar('M'), 'Tamanho M');
  assert.equal(rotuloVar('M', ''), 'Tamanho M');
});
test('ajustesDoCadastro: cada versão tem o seu estoque e a movimentação grava modelo', () => {
  const antes = structuredClone(chuteira);
  const depois = structuredClone(chuteira);
  depois.variacoes[1].qtd = 7; // Society 40: +2
  const movs = ajustesDoCadastro(antes, depois, 'p1', 'Chuteira', 100);
  assert.equal(movs.length, 1);
  assert.deepEqual([movs[0].tam, movs[0].modelo, movs[0].tipo, movs[0].qtd], ['40', 'Society', 'entrada', 2]);
  // estoque inicial de um produto novo com versões
  const ini = ajustesDoCadastro(null, chuteira, 'p1', 'Chuteira', 100);
  assert.deepEqual(ini.map((m) => `${m.modelo}/${m.tam}/${m.qtd}`), ['Futsal/40/2', 'Society/40/5']);
  assert.ok(ini.every((m) => m.obs === 'Estoque inicial'));
});
test('ajustesDoCadastro: produto sem versão continua igual (sem modelo, tirar tamanho não lança nada)', () => {
  const depois = { ...camisa, variacoes: [{ tam: 'M', qtd: 4 }] };
  const movs = ajustesDoCadastro(camisa, depois, 'p2', 'Camisa X', 40);
  assert.equal(movs.length, 1);
  assert.equal('modelo' in movs[0], false);
  assert.deepEqual([movs[0].tam, movs[0].tipo, movs[0].qtd], ['M', 'entrada', 1]);
});
test('ajustesDoCadastro: tamanhos sem versão que passam para a 1ª versão fecham o histórico (saída + entrada)', () => {
  const antes = { categoria: 'chuteira', variacoes: [{ tam: '40', qtd: 3 }] };
  const depois = { categoria: 'chuteira', modelos: ['Futsal'], variacoes: [{ tam: '40', qtd: 3, modelo: 'Futsal' }] };
  const movs = ajustesDoCadastro(antes, depois, 'p3', 'Chuteira', 100);
  assert.deepEqual(movs.map((m) => `${m.tipo}/${m.modelo || '-'}/${m.qtd}`).sort(), ['entrada/Futsal/3', 'saida/-/3']);
});

// modo demonstração (localStorage falso): registrar e desfazer mexem só na versão certa
test('demo: venda e desfazer na versão certa; venda num produto antigo igual a hoje', async () => {
  const guard = new Map();
  globalThis.localStorage = { getItem: (k) => guard.get(k) ?? null, setItem: (k, v) => guard.set(k, String(v)), removeItem: (k) => guard.delete(k) };
  globalThis.sessionStorage = globalThis.localStorage;
  const api = await data.abrir();
  assert.equal(api.modo, 'demo');
  const id = await api.salvarProduto({ dados: structuredClone(chuteira), custo: 100, fotos: [] });
  const ler = async () => (await api.produtos()).find((p) => p.id === id);
  await api.registrar({ produtoId: id, nome: 'Chuteira', tam: '40', modelo: 'Society', tipo: 'venda', qtd: 1, preco: 300, custo: 100, data: Date.now(), obs: '' });
  let p = await ler();
  assert.equal(estoqueDe(p, '40', 'Society'), 4);
  assert.equal(estoqueDe(p, '40', 'Futsal'), 2, 'a outra versão não muda');
  const mov = (await api.movimentos()).find((m) => m.produtoId === id && m.tipo === 'venda');
  assert.equal(mov.modelo, 'Society');
  await api.excluirMovimento(mov.id);
  p = await ler();
  assert.equal(estoqueDe(p, '40', 'Society'), 5, 'desfazer devolve na versão certa');
  assert.equal(estoqueDe(p, '40', 'Futsal'), 2);
  // produto antigo (sem versão)
  const id2 = await api.salvarProduto({ dados: structuredClone(camisa), custo: 40, fotos: [] });
  await api.registrar({ produtoId: id2, nome: 'Camisa X', tam: 'M', tipo: 'venda', qtd: 2, preco: 100, custo: 40, data: Date.now(), obs: '' });
  assert.equal(estoqueDe((await api.produtos()).find((x) => x.id === id2), 'M'), 1);
});

test('data.js: firebase registrar usa mesmaVar (versão + tamanho) na transação', async () => {
  const { readFileSync } = await import('node:fs');
  const d = readFileSync(new URL('../assets/data.js', import.meta.url), 'utf8');
  const reg = d.slice(d.indexOf('async registrar(m, inverter = false)'), d.indexOf('async excluirMovimento(id) {\n      const snap'));
  assert.match(reg, /mesmaVar\(v, m\.tam, m\.modelo\)/);
  assert.doesNotMatch(d, /\.tam === m\.tam/, 'nenhuma comparação só por tamanho sobrou');
});
