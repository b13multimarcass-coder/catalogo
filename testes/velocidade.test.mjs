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
/* ---------- item 2: capa só quando o card chega perto da tela ---------- */
const capas = await import('../assets/capas.js');
test('capaImg: com capaV nasce vazio com data-capa/data-v; sem capaV usa o thumb antigo', () => {
  const novo = capas.capaImg({ id: 'p1', capaV: 123, thumb: 'nao-usar' }, 'alt="" loading="lazy"');
  assert.match(novo, /data-capa="p1"/);
  assert.match(novo, /data-v="123"/);
  assert.match(novo, new RegExp(`src="${capas.CAPA_VAZIA.replace(/[+/]/g, '\\$&')}"`));
  assert.doesNotMatch(novo, /nao-usar/);
  assert.match(novo, /loading="lazy"/);
  const antigo = capas.capaImg({ id: 'p2', thumb: 'data:image/jpeg;base64,AAA"x' });
  assert.equal(antigo, '<img src="data:image/jpeg;base64,AAA&quot;x" alt="">');
  assert.equal(capas.capaImg(undefined), '<img src="" alt="">');
});
test('urlCapa: busca no Firestore uma vez só e depois o capaImg já sai pronto (sem piscar ao redesenhar)', async () => {
  let n = 0;
  delete globalThis.document; // sem página: só a busca (o navegador falso dos testes de cima fica de fora)
  capas.ligarCapas(async (id) => { n++; return 'data:image/webp;base64,' + id; });
  const [a, b] = await Promise.all([capas.urlCapa('p9', 7), capas.urlCapa('p9', 7)]);
  assert.equal(a, 'data:image/webp;base64,p9');
  assert.equal(b, a);
  assert.equal(n, 1);
  const html = capas.capaImg({ id: 'p9', capaV: 7 });
  assert.match(html, /src="data:image\/webp;base64,p9"/);
  assert.match(html, /data-ok="1"/);
});
test('capas.js: um único IntersectionObserver com 300px; ordem memória → IndexedDB (id:v) → Firestore', () => {
  const c = ler('assets/capas.js');
  assert.equal((c.match(/new IntersectionObserver/g) || []).length, 1);
  assert.match(c, /rootMargin: '300px'/);
  const u = c.slice(c.indexOf('export function urlCapa'), c.indexOf('async function carregar'));
  assert.ok(u.indexOf('pronto.has') < u.indexOf('lerBanco') && u.indexOf('lerBanco') < u.indexOf('buscar(id)') && u.indexOf('buscar(id)') < u.indexOf('gravarBanco'));
  assert.match(c, /id \+ ':' \+ v/);
});
test('vitrine: nenhuma foto de produto usa mais p.thumb direto (cards, slides, blocos, campanha, times, sacola, galeria)', () => {
  const v = ler('assets/vitrine.js');
  assert.doesNotMatch(v, /esc\((p|promo|capa\(c\.id\)|t\.capa)\.thumb\)/);
  assert.ok((v.match(/capaImg\(/g) || []).length >= 9);
  assert.match(v, /ligarCapas\(\(id\) => api\.capa\(id\)\)/);
  const a = ler('assets/admin.js');
  assert.doesNotMatch(a, /esc\((p|x|r\.p)\.thumb\)|\?\.thumb \|\| ''/);
  assert.match(a, /ligarCapas\(\(id\) => api\.capa\(id\)\)/);
});
test('página do produto: busca a 1ª foto sozinha e as outras depois', () => {
  const v = ler('assets/vitrine.js');
  const pg = v.slice(v.indexOf('async function abrirProduto'), v.indexOf('function abrirAdicionado'));
  const i1 = pg.indexOf('api.fotos({ fotoIds: ids.slice(0, 1) })'), i2 = pg.indexOf('api.fotos({ fotoIds: ids.slice(1) })');
  assert.ok(i1 > 0 && i2 > i1);
  assert.doesNotMatch(pg, /api\.fotos\(p\)/);
});
test('CSS: espaço da capa reservado com fundo cinza claro enquanto carrega', () => {
  assert.match(ler('assets/app.css'), /img\[data-capa\]:not\(\[data-ok\]\) \{ background: #ececec; \}/);
  assert.match(ler('assets/app.css'), /\.card \.ph \{ aspect-ratio: 1;/);
});

test('regras: capas/{id} público lê e só o lojista grava', () => {
  assert.match(ler('firestore.rules'), /match \/capas\/\{id\}\s+\{ allow read: if true; allow write: if admin\(\); \}/);
});
