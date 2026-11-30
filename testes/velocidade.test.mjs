// Rodada 5 · velocidade de abertura da vitrine. Só funções puras, navegador falso e leitura dos arquivos:
// nada sai do computador e nada toca o Firestore de produção.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const data = await import('../assets/data.js');
const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* ---------- item 1: capa leve em capas/{produtoId} ---------- */
const gerar = async (src) => 'data:image/webp;base64,CAPA(' + src.split(',')[1] + ')';
const agora = () => 1764460000000;

test('capa: cadastro novo com foto gera a capa e o capaV, sem thumb', async () => {
  const c = await data.capaDoCadastro(null, [{ full: 'data:image/jpeg;base64,FULL', thumb: 'data:image/jpeg;base64,THUMB' }], gerar, agora);
  assert.deepEqual(c, { v: 1764460000000, img: 'data:image/webp;base64,CAPA(THUMB)' });
});
test('capa: mesma 1ª foto e já com capaV mantém a capa (não regrava)', async () => {
  const c = await data.capaDoCadastro({ fotoIds: ['f1', 'f2'], capaV: 111 }, [{ id: 'f1', full: '', thumb: '' }, { id: 'f2' }], gerar, agora);
  assert.deepEqual(c, { v: 111 });
});
test('capa: trocou a 1ª foto gera capa nova', async () => {
  const c = await data.capaDoCadastro({ fotoIds: ['f1', 'f2'], capaV: 111 }, [{ id: 'f2', full: 'x', thumb: 'data:image/jpeg;base64,DOIS' }, { id: 'f1' }], gerar, agora);
  assert.equal(c.v, 1764460000000);
  assert.match(c.img, /^data:image\/webp/);
});
test('capa: produto antigo (sem capaV) ganha a capa ao ser salvo', async () => {
  const c = await data.capaDoCadastro({ fotoIds: ['f1'], thumb: 'data:image/jpeg;base64,VELHA' }, [{ id: 'f1', full: 'data:image/jpeg;base64,FULL', thumb: 'data:image/jpeg;base64,VELH' }], gerar, agora);
  assert.equal(c.v, 1764460000000);
  assert.ok(c.img);
});
test('capa: sem foto devolve vazio (o salvarProduto apaga capas/{id})', async () => {
  assert.deepEqual(await data.capaDoCadastro({ fotoIds: ['f1'], capaV: 1 }, [], gerar, agora), {});
});
test('capa: se não der para gerar, guarda a miniatura como antes (o site novo continua mostrando)', async () => {
  const falha = async () => { throw new Error('canvas'); };
  assert.deepEqual(await data.capaDoCadastro(null, [{ full: 'f', thumb: 'data:image/jpeg;base64,T' }], falha, agora), { thumb: 'data:image/jpeg;base64,T' });
  // foto antiga ainda carregando no painel (full/thumb vazios): mantém o thumb que o produto já tinha
  assert.deepEqual(await data.capaDoCadastro({ fotoIds: ['f1'], thumb: 'data:image/jpeg;base64,OLD' }, [{ id: 'f1', full: '', thumb: '' }], gerar, agora), { thumb: 'data:image/jpeg;base64,OLD' });
});

// navegador falso: Image decodifica na hora; o canvas devolve PNG quando pedem WebP (como o Safari)
function navegadorFalso(webp) {
  const pedidos = [];
  globalThis.Image = class { set src(v) { this._src = v; this.width = 1200; this.height = 900; queueMicrotask(() => this.onload()); } get src() { return this._src; } };
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL(tipo, q) { pedidos.push([tipo, q, this.width, this.height]); return tipo === 'image/webp' && !webp ? 'data:image/png;base64,XX' : `data:${tipo};base64,XX`; } }) };
  globalThis.URL.revokeObjectURL = () => {};
  return pedidos;
}
test('comprimir: aceita data: URL e gera WebP 400 px qualidade 0,7 (capaDe)', async () => {
  const pedidos = navegadorFalso(true);
  const url = await data.capaDe('data:image/jpeg;base64,AAAA');
  assert.match(url, /^data:image\/webp/);
  assert.deepEqual(pedidos, [['image/webp', 0.7, 400, 300]]);
});
test('comprimir: Safari (WebP vira PNG) cai para JPEG 0,7 com 400 px', async () => {
  const pedidos = navegadorFalso(false);
  const url = await data.capaDe('data:image/jpeg;base64,AAAA');
  assert.match(url, /^data:image\/jpeg/);
  assert.deepEqual(pedidos.at(-1), ['image/jpeg', 0.7, 400, 300]);
});
test('comprimir: sem tipo continua JPEG (fotos grandes do cadastro)', async () => {
  const pedidos = navegadorFalso(true);
  assert.match(await data.comprimir('data:image/png;base64,AAAA', 1200, 0.8), /^data:image\/jpeg/);
  assert.deepEqual(pedidos, [['image/jpeg', 0.8, 1200, 900]]);
});

test('salvarProduto grava capas/{id} no mesmo lote e não grava mais thumb; excluirProduto apaga a capa', () => {
  const d = ler('assets/data.js');
  const fb = d.slice(d.indexOf('async function firebaseApi'));
  const salvar = fb.slice(fb.indexOf('async salvarProduto'), fb.indexOf('async excluirProduto'));
  assert.match(salvar, /capaDoCadastro\(antes, fotos\)/);
  assert.match(salvar, /b\.set\(doc\(db, 'capas', ref\.id\), \{ img: capa\.img, v: capa\.v \}\)/);
  assert.doesNotMatch(salvar, /thumb: fotos\[0\]/, 'cadastro novo não recebe thumb');
  assert.match(salvar, /await b\.commit\(\)/);
  const excluir = fb.slice(fb.indexOf('async excluirProduto'), fb.indexOf('async registrar'));
  assert.match(excluir, /'capas'/);
});
test('regras: capas/{id} público lê e só o lojista grava', () => {
  assert.match(ler('firestore.rules'), /match \/capas\/\{id\}\s+\{ allow read: if true; allow write: if admin\(\); \}/);
});
