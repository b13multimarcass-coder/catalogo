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

/* ---------- item 3: segunda visita abre na hora (cópia do catálogo no aparelho) ---------- */
const cache = await import('../assets/cache.js');
const memoria = (inicial = {}) => { const m = new Map(Object.entries(inicial)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
// rede que só responde quando o teste manda
const redeControlada = (dados) => { let soltar; const p = new Promise((r) => (soltar = () => r(dados))); let chamadas = 0; return { buscar: () => { chamadas++; return p; }, soltar, get chamadas() { return chamadas; } }; };
const prod = (id, x = {}) => ({ id, nome: 'Camisa ' + id, preco: 100, variacoes: [{ tam: 'M', qtd: 1 }], capaV: 1, ...x });

test('com cópia no aparelho, a vitrine desenha ANTES da resposta da rede', async () => {
  const store = memoria({ 'b13-cat-v1': JSON.stringify({ em: 0, d: [prod('a')] }) });
  const rede = redeControlada([prod('a'), prod('b')]);
  const linha = [];
  let mudou = null;
  // mesma sequência da vitrine: pega o catálogo e desenha
  const ps = await cache.comCache({ chave: 'b13-cat-v1', buscar: rede.buscar, store, agora: () => 10 * 60 * 1000, aoMudar: (d) => { mudou = d; linha.push('trocou'); } });
  linha.push('desenhou:' + ps.map((p) => p.id).join(','));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(rede.chamadas, 1, 'cópia com mais de 2 min: busca o fresco por trás');
  assert.deepEqual(linha, ['desenhou:a'], 'desenhou com a cópia e a rede ainda não respondeu');
  rede.soltar();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(linha, ['desenhou:a', 'trocou']);
  assert.deepEqual(mudou.map((p) => p.id), ['a', 'b']);
  assert.deepEqual(JSON.parse(store.getItem('b13-cat-v1')).d.map((p) => p.id), ['a', 'b'], 'cópia atualizada');
});
test('cópia com menos de 2 minutos: não busca de novo (economiza leituras)', async () => {
  const store = memoria({ 'b13-cat-v1': JSON.stringify({ em: 1000, d: [prod('a')] }) });
  const rede = redeControlada([]);
  const ps = await cache.comCache({ chave: 'b13-cat-v1', buscar: rede.buscar, store, agora: () => 1000 + 119000 });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(rede.chamadas, 0);
  assert.equal(ps[0].id, 'a');
});
test('fresco igual à cópia: não redesenha', async () => {
  const store = memoria({ 'b13-cfg-v1': JSON.stringify({ em: 0, d: { nome: 'B13' } }) });
  let chamou = false;
  await cache.comCache({ chave: 'b13-cfg-v1', buscar: async () => ({ nome: 'B13' }), store, agora: () => 999999, aoMudar: () => (chamou = true) });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(chamou, false);
});
test('primeira visita (sem cópia): espera a rede e guarda o catálogo SEM as fotos antigas', async () => {
  const store = memoria();
  const velho = prod('v', { capaV: undefined, thumb: 'data:image/jpeg;base64,' + 'A'.repeat(40000) });
  const ps = await cache.comCache({ chave: 'b13-cat-v1', buscar: async () => [prod('a'), velho], store, limpar: cache.catalogoSemFotos, precisaRede: cache.temSemCapa });
  assert.equal(ps[1].thumb.length > 40000, true, 'a vitrine recebe o thumb na hora');
  const copia = store.getItem('b13-cat-v1');
  assert.ok(copia.length < 2000, 'cópia leve: ' + copia.length);
  assert.equal(JSON.parse(copia).d[1].semCapa, true);
});
test('cópia com produto antigo (sem capa leve): busca de novo mesmo com menos de 2 min e entrega o thumb', async () => {
  const store = memoria({ 'b13-cat-v1': JSON.stringify({ em: 1000, d: [{ id: 'v', nome: 'x', semCapa: true }] }) });
  let recebido = null;
  await cache.comCache({ chave: 'b13-cat-v1', buscar: async () => [{ id: 'v', nome: 'x', thumb: 'T' }], store, agora: () => 1001, limpar: cache.catalogoSemFotos, precisaRede: cache.temSemCapa, aoMudar: (d) => (recebido = d) });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(recebido?.[0].thumb, 'T');
});
test('sem rede com cópia: fica com a cópia, sem erro', async () => {
  const store = memoria({ k: JSON.stringify({ em: 0, d: [1] }) });
  assert.deepEqual(await cache.comCache({ chave: 'k', buscar: async () => { throw new Error('offline'); }, store, agora: () => 1e9 }), [1]);
});
test('vitrine: usa a cópia para config e catálogo; no pagamento só atualiza os dados', () => {
  const v = ler('assets/vitrine.js');
  assert.match(v, /api\.config\(\{ cache: true, aoMudar: quandoPronto\(trocarLoja\) \}\)/);
  assert.match(v, /api\.produtos\(\{ cache: true, aoMudar: quandoPronto\(trocarProdutos\) \}\)/);
  const t = v.slice(v.indexOf('function trocarProdutos'), v.indexOf('function trocarLoja'));
  assert.match(t, /produtos\.splice\(0, produtos\.length/, 'mesmo array (servidor.js enxerga o novo)');
  const iFin = t.indexOf("if (aba === 'finalizar' || aba === 'pedido') return;"), iRender = t.indexOf('render()');
  assert.ok(iFin > 0 && iFin < iRender && t.indexOf('splice') < iFin, 'troca os dados antes e não redesenha no pagamento');
  assert.match(t, /abrirProduto\(decodeURIComponent\(m\[1\]\), true\)/, 'página do produto aberta usa os dados frescos');
  const d = ler('assets/data.js');
  assert.match(d, /chave: 'b13-cat-v1'/);
  assert.match(d, /chave: 'b13-cfg-v1'/);
  assert.doesNotMatch(ler('assets/admin.js'), /cache: true/, 'o painel sempre lê do banco');
});

/* ---------- item 4: cascata de scripts mais curta ---------- */
test('index.html: preconnect do Firebase e modulepreload com a mesma versão dos imports', () => {
  const h = ler('index.html');
  const v = h.match(/assets\/vitrine\.js\?v=(\w+)/)[1];
  assert.match(h, /<link rel="preconnect" href="https:\/\/www\.gstatic\.com" crossorigin>/);
  assert.match(h, /<link rel="preconnect" href="https:\/\/firestore\.googleapis\.com" crossorigin>/);
  for (const f of ['data', 'config', 'cep', 'cache', 'capas']) assert.match(h, new RegExp(`<link rel="modulepreload" href="assets/${f}\\.js\\?v=${v}">`), f);
  for (const f of ['app', 'firestore']) assert.match(h, new RegExp(`modulepreload" href="https://www\\.gstatic\\.com/firebasejs/10\\.12\\.2/firebase-${f}\\.js"`));
  assert.doesNotMatch(h, /href="[^"]*firebase-auth\.js"/, 'a vitrine não baixa o login');
  // a versão do modulepreload é a mesma que o vitrine.js/data.js importam (senão o módulo baixa duas vezes)
  for (const f of ['assets/vitrine.js', 'assets/data.js', 'assets/capas.js']) {
    for (const m of ler(f).matchAll(/from '\.\/[\w-]+\.js\?v=(\w+)'/g)) assert.equal(m[1], v, f);
  }
  assert.match(ler('assets/data.js'), /import\('\.\/seed\.js\?v=(\w+)'\)/);
  assert.equal(ler('assets/data.js').match(/import\('\.\/seed\.js\?v=(\w+)'\)/)[1], v);
});
test('data.js: seed.js só no modo demonstração e firebase-auth só quando o login é usado', () => {
  const d = ler('assets/data.js');
  assert.doesNotMatch(d, /^import .*seed\.js/m, 'seed.js não é import estático');
  const fb = d.slice(d.indexOf('async function firebaseApi'));
  const ini = fb.slice(0, fb.indexOf('const lista'));
  assert.doesNotMatch(ini, /import\(base \+ 'firebase-auth\.js'\)\s*[,\]]/, 'auth fora do Promise.all inicial');
  assert.match(ini, /const comAuth = \(\) => \(carregandoAuth \|\|= import\(base \+ 'firebase-auth\.js'\)/);
  for (const f of ['onAuth(cb) { comAuth()', 'async entrar(email, senha) { await comAuth()', 'async entrarGoogle() { await comAuth()', 'async sair() { await comAuth()', 'async token() { await comAuth()']) assert.ok(fb.includes(f), f);
  assert.match(ler('admin.html'), /modulepreload" href="https:\/\/www\.gstatic\.com\/firebasejs\/10\.12\.2\/firebase-auth\.js"/, 'painel pré-carrega o login');
});
test('demonstração continua abrindo com os produtos de exemplo (seed carregado sob demanda)', async () => {
  const guard = new Map();
  globalThis.localStorage = { getItem: (k) => guard.get(k) ?? null, setItem: (k, v) => guard.set(k, String(v)), removeItem: (k) => guard.delete(k) };
  globalThis.sessionStorage = globalThis.localStorage;
  const api = await data.abrir();
  assert.equal(api.modo, 'demo');
  assert.ok((await api.produtos()).length > 5);
});
test('emulador: só em localhost com ?emulador, projeto demo-b13, portas 8080/9099; CSP libera só o 127.0.0.1', () => {
  const d = ler('assets/data.js');
  assert.match(d, /\['localhost', '127\.0\.0\.1'\]\.includes\(location\.hostname\)/);
  assert.match(d, /projectId: 'demo-b13'/);
  assert.match(d, /connectFirestoreEmulator\(db, '127\.0\.0\.1', 8080\)/);
  assert.match(d, /connectAuthEmulator\(auth, 'http:\/\/127\.0\.0\.1:9099'/);
  assert.equal(data.EMULADOR, false);
  for (const f of ['index.html', 'admin.html', 'privacidade.html']) assert.match(ler(f), /connect-src 'self' https:\/\/\*\.googleapis\.com http:\/\/127\.0\.0\.1:8080 http:\/\/127\.0\.0\.1:9099/, f);
});

/* ---------- item 5: migração das fotos existentes (o lojista roda no painel) ---------- */
test('gravarCapas: lote de até 20; grava as capas, espera confirmar e só então capaV + apaga o thumb', () => {
  const d = ler('assets/data.js');
  const ini = d.indexOf('async gravarCapas');
  const g = d.slice(ini, d.indexOf('async contar', ini));
  assert.match(g, /lote\.length > 20/);
  const iCapas = g.indexOf("bc.set(doc(db, 'capas', id), { img, v })"), iConf = g.indexOf('await bc.commit()'), iProd = g.indexOf("bp.update(doc(db, 'produtos', id), { capaV: v, thumb: F.deleteField() })");
  assert.ok(iCapas > 0 && iConf > iCapas && iProd > iConf, 'ordem: capas → confirma → produto');
  assert.match(g, /await bp\.commit\(\)/);
});
test('painel: Otimizar fotos com cópia de segurança, Simular (não grava) e Otimizar agora (lotes de 20, idempotente)', () => {
  const a = ler('assets/admin.js');
  const h = a.slice(a.indexOf('function otimizarFotosHtml'), a.indexOf('async function otimizarFotos'));
  for (const t of ['Otimizar fotos da vitrine', 'data-l="capasCopia"', 'Baixar cópia de segurança', 'data-l="capasSimular"', 'Simular', 'data-l="capasOtimizar"', 'Otimizar agora']) assert.ok(h.includes(t), t);
  const f = a.slice(a.indexOf('async function otimizarFotos'), a.indexOf('function telaLoja'));
  assert.match(a, /const LOTE_CAPAS = 20;/);
  assert.match(f, /filter\(\(p\) => p\.thumb && !p\.capaV\)/, 'pula quem já tem capaV');
  assert.match(f, /map\(\(\{ id, thumb \}\) => \(\{ id, thumb \}\)\)/, 'cópia com {id, thumb}');
  assert.match(f, /a\.download = /);
  const sim = f.slice(f.indexOf("if (acao === 'capasSimular')"), f.indexOf('// Otimizar agora'));
  assert.doesNotMatch(sim, /gravarCapas|salvar|update/, 'Simular não grava nada');
  assert.match(sim, /Nada foi gravado/);
  assert.match(f, /falta\.slice\(i, i \+ LOTE_CAPAS\)/);
  assert.match(f, /api\.gravarCapas\(lote\)/);
  assert.match(f, /capaDe\(p\.thumb\)/);
  assert.match(a, /\$\{otimizarFotosHtml\(\)\}/, 'bloco na aba Loja');
  // só dentro do painel (que exige admins/{uid}); nada roda sozinho ao abrir
  assert.doesNotMatch(a.slice(0, a.indexOf('function otimizarFotosHtml')), /otimizarFotos\(/);
});
test('script do emulador recusa qualquer coisa que não seja 127.0.0.1 e projeto demo-*', () => {
  const s = ler('testes/emulador-semear.mjs');
  assert.match(s, /projeto\.startsWith\('demo-'\)/);
  assert.match(s, /127\\\.0\\\.0\\\.1\|localhost/);
  assert.doesNotMatch(s, /googleapis\.com\/v1\/projects|b13-multimarcas'/);
});

/* ---------- item 6: versão de cache e README ---------- */
test('cache: uma versão só (nova) em todos os HTML e imports', () => {
  const arqs = ['index.html', 'admin.html', 'privacidade.html', 'assets/admin.js', 'assets/capas.js', 'assets/data.js', 'assets/privacidade.js', 'assets/rastreio.js', 'assets/rodape.js', 'assets/servidor.js', 'assets/turnstile.js', 'assets/vitrine.js'];
  const versoes = new Set(arqs.flatMap((f) => [...ler(f).matchAll(/\?v=(\w+)/g)].map((m) => m[1])));
  assert.deepEqual([...versoes], ['20261202a']);
});
test('README: seção Velocidade com capas, cópia no aparelho, migração e limites do Spark', () => {
  const r = ler('README.md');
  const v = r.slice(r.indexOf('## Velocidade'), r.indexOf('## Otimizar fotos da vitrine'));
  for (const t of ['capas/{produtoId}', 'IndexedDB', 'b13-cat-v1', '2 minutos', '50 mil leituras por dia', '10 GiB de saída por mês']) assert.ok(v.includes(t), t);
  assert.match(r, /1\. Publicar `firestore\.rules`[\s\S]*2\. Publicar o site[\s\S]*Baixar cópia de segurança[\s\S]*Simular[\s\S]*Otimizar agora[\s\S]*celular/);
});

test('regras: capas/{id} público lê e só o lojista grava', () => {
  assert.match(ler('firestore.rules'), /match \/capas\/\{id\}\s+\{ allow read: if true; allow write: if admin\(\); \}/);
});
