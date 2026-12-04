// Banner leve em WebP (config/banner, buscado cedo) e refazer capas em JPEG.
// Só funções puras, navegador falso e leitura dos arquivos: nada sai do computador e nada toca o Firestore de produção.
// Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const data = await import('../assets/data.js');
const { FB_CFG, FB_HOSTS } = await import('../assets/config.js');
const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const cedo = ler('assets/banner-cedo.js'), idx = ler('index.html'), vit = ler('assets/vitrine.js'), adm = ler('assets/admin.js'), dat = ler('assets/data.js');

// trecho de uma função do arquivo (até a próxima função de topo), para rodar com dependências falsas
function trecho(src, nome) {
  const ini = src.search(new RegExp(`(^|\\n)(async )?function ${nome}\\(`));
  assert.ok(ini >= 0, nome);
  const resto = src.slice(ini + 1);
  const fim = resto.search(/\n(async )?function |\n\/\*|\nconst /);
  return resto.slice(0, fim < 0 ? undefined : fim);
}
const montar = (src, nome, deps) => new Function(...Object.keys(deps), `${trecho(src, nome)}\nreturn ${nome};`)(...Object.values(deps));

/* ---------- banner-cedo.js: busca antes do SDK ---------- */
function rodarCedo({ host = 'b13multimarcas.com.br', fetch, guardado = {} } = {}) {
  const chamadas = [];
  const ctx = {
    location: { hostname: host },
    localStorage: { getItem: (k) => (k in guardado ? guardado[k] : null) },
    JSON, Number
  };
  ctx.window = ctx;
  if (fetch !== null) ctx.fetch = (url, op) => { chamadas.push([url, op]); return (fetch || (() => Promise.resolve({ ok: false })))(url, op); };
  vm.runInNewContext(cedo, ctx);
  return { ctx, chamadas };
}
const URL_BANNER = `https://firestore.googleapis.com/v1/projects/${FB_CFG.projectId}/databases/(default)/documents/config/banner?key=${FB_CFG.apiKey}`;

test('banner-cedo: projeto, chave e endereços iguais aos de config.js (FB_CFG e FB_HOSTS)', () => {
  assert.equal(cedo.match(/var PROJETO = '([^']+)'/)[1], FB_CFG.projectId);
  assert.equal(cedo.match(/var CHAVE = '([^']+)'/)[1], FB_CFG.apiKey);
  assert.deepEqual(JSON.parse(cedo.match(/var HOSTS = (\[[^\]]+\])/)[1].replace(/'/g, '"')), FB_HOSTS);
});
test('banner-cedo: em cada endereço do site pede config/banner pela API REST certa, sem cookies', () => {
  for (const host of FB_HOSTS) {
    const { ctx, chamadas } = rodarCedo({ host });
    assert.equal(chamadas.length, 1, host);
    assert.equal(chamadas[0][0], URL_BANNER);
    assert.equal(chamadas[0][1].credentials, 'omit');
    assert.ok(ctx.__b13Banner && typeof ctx.__b13Banner.then === 'function');
  }
});
test('banner-cedo: fora dos endereços do site (demonstração, emulador) não busca', () => {
  for (const host of ['localhost', '127.0.0.1', 'exemplo.com']) {
    const { ctx, chamadas } = rodarCedo({ host });
    assert.equal(chamadas.length, 0, host);
    assert.equal(ctx.__b13Banner, undefined);
  }
});
test('banner-cedo: navegador sem fetch não quebra e não cria a Promise', () => {
  const { ctx } = rodarCedo({ fetch: null });
  assert.equal(ctx.__b13Banner, undefined);
});
test('banner-cedo: com a cópia do banner no aparelho, ou a cópia da config sem banner, não busca', () => {
  assert.equal(rodarCedo({ guardado: { 'b13-banner-v1': JSON.stringify({ id: 'f1', src: 'data:image/webp;base64,AA' }) } }).chamadas.length, 0);
  assert.equal(rodarCedo({ guardado: { 'b13-cfg-v1': JSON.stringify({ em: 1, d: { vendas: {} } }) } }).chamadas.length, 0);
  assert.equal(rodarCedo({ guardado: { 'b13-cfg-v1': JSON.stringify({ em: 1, d: { vendas: { banner: { ativo: false, fotoId: 'f1' } } } }) } }).chamadas.length, 0);
  assert.equal(rodarCedo({ guardado: { 'b13-cfg-v1': JSON.stringify({ em: 1, d: { vendas: { banner: { ativo: true, fotoId: 'f1', leve: 5 } } } }) } }).chamadas.length, 1);
  assert.equal(rodarCedo({ guardado: { 'b13-cfg-v1': '{quebrado' } }).chamadas.length, 1, 'cópia estragada: busca');
});
test('banner-cedo: cópia da config sem versão leve (vendas.banner.leve) não busca: sem 404 antes da migração', () => {
  const cfg = (b) => ({ 'b13-cfg-v1': JSON.stringify({ em: 1, d: { vendas: { banner: b } } }) });
  assert.equal(rodarCedo({ guardado: cfg({ ativo: true, fotoId: 'f1' }) }).chamadas.length, 0, 'ainda não otimizado');
  assert.equal(rodarCedo({ guardado: cfg({ ativo: true, fotoId: 'f1', leve: 5 }) }).chamadas.length, 1, 'otimizado');
  assert.equal(rodarCedo({ guardado: cfg({ ativo: true, fotoId: 'f1', leve: 5, ate: '2020-01-01' }) }).chamadas.length, 0, 'banner vencido');
  // cópia do banner de OUTRO fotoId (banner trocado no painel): busca a versão leve do novo
  assert.equal(rodarCedo({ guardado: { ...cfg({ ativo: true, fotoId: 'f2', leve: 5 }), 'b13-banner-v1': JSON.stringify({ id: 'f1', src: 'data:image/webp;base64,AA' }) } }).chamadas.length, 1);
  assert.equal(rodarCedo({ guardado: { ...cfg({ ativo: true, fotoId: 'f1', leve: 5 }), 'b13-banner-v1': JSON.stringify({ id: 'f1', src: 'data:image/webp;base64,AA' }) } }).chamadas.length, 0, 'a cópia já é deste banner');
});

/* ---------- esqueleto: o banner pinta antes do catálogo ---------- */
// navegador falso com o .esq-banner do index.html (existe = já lido pelo navegador)
function domFalso({ existe = true } = {}) {
  const filhos = [], classes = new Set();
  const esqBanner = { appendChild: (n) => filhos.push(n), classList: { add: (c) => classes.add(c) } };
  const obs = [];
  const document = {
    readyState: 'loading',
    documentElement: {},
    querySelector: (s) => (s === '#tela > .esq .esq-banner' && dom.existe ? esqBanner : null),
    createElement: (t) => ({ tag: t, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }),
    addEventListener: () => {}
  };
  class MutationObserver { constructor(fn) { this.fn = fn; obs.push(this); } observe() {} disconnect() { this.fn = null; } }
  const dom = { existe, document, MutationObserver, filhos, classes, lerHtml: () => { dom.existe = true; obs.forEach((o) => o.fn && o.fn()); } };
  return dom;
}
function cedoComDom({ host = 'b13multimarcas.com.br', guardado = {}, fetch, dom = domFalso() } = {}) {
  const ctx = { location: { hostname: host }, localStorage: { getItem: (k) => (k in guardado ? guardado[k] : null) }, JSON, Number, Date, String, document: dom.document, MutationObserver: dom.MutationObserver };
  ctx.window = ctx;
  ctx.fetch = fetch || (() => Promise.resolve({ ok: false }));
  vm.runInNewContext(cedo, ctx);
  return { ctx, dom, pintou: () => dom.filhos.filter((n) => n.className === 'banner-img') };
}
const copiaCfg = (b) => JSON.stringify({ em: 1, d: { vendas: { banner: b } } });
const copiaFoto = (id, src = 'data:image/webp;base64,COPIA') => JSON.stringify({ id, src });
const docBanner = (fotoId, img = 'data:image/webp;base64,LEVE') => ({ ok: true, json: () => Promise.resolve({ fields: { img: { stringValue: img }, fotoId: { stringValue: fotoId } } }) });
test('esqueleto: 2ª visita pinta a cópia na hora quando a config do aparelho tem banner ligado com o mesmo fotoId', () => {
  const r = cedoComDom({ guardado: { 'b13-cfg-v1': copiaCfg({ ativo: true, fotoId: 'f1' }), 'b13-banner-v1': copiaFoto('f1') } });
  const [img] = r.pintou();
  assert.ok(img, 'pintou');
  assert.equal(img.src, 'data:image/webp;base64,COPIA');
  assert.equal(img.attrs.fetchpriority, 'high');
  assert.equal(img.decoding, 'async');
  assert.equal(img.alt, '');
  assert.ok(r.dom.classes.has('com-foto'));
  assert.equal(r.ctx.__b13Esq.pintado('f1'), 'data:image/webp;base64,COPIA', 'o slide real reaproveita o mesmo src');
  assert.equal(r.ctx.__b13Esq.pintado('f2'), '');
});
test('esqueleto: fotoId diferente, banner desligado, vencido ou sem foto não pinta nada', () => {
  const casos = [
    { ativo: true, fotoId: 'f2' },
    { ativo: false, fotoId: 'f1' },
    { ativo: true, fotoId: 'f1', ate: '2020-01-01' },
    { ativo: true, fotoId: '' },
    {}
  ];
  for (const b of casos) {
    const r = cedoComDom({ guardado: { 'b13-cfg-v1': copiaCfg(b), 'b13-banner-v1': copiaFoto('f1') } });
    assert.equal(r.pintou().length, 0, JSON.stringify(b));
  }
  // 1ª visita: config que chega desligada (vitrine.js) também não pinta, mesmo com a foto leve pronta
  const r = cedoComDom({ fetch: () => Promise.resolve(docBanner('f1')) });
  r.ctx.__b13Esq.foto('f1', 'data:image/webp;base64,LEVE');
  r.ctx.__b13Esq.config({ ativo: false, fotoId: 'f1' });
  assert.equal(r.pintou().length, 0);
  // foto que não é imagem não entra
  const r2 = cedoComDom({ guardado: { 'b13-cfg-v1': copiaCfg({ ativo: true, fotoId: 'f1' }) } });
  r2.ctx.__b13Esq.foto('f1', 'javascript:alert(1)');
  assert.equal(r2.pintou().length, 0);
});
test('esqueleto: 1ª visita pinta quando chegam a foto leve (config/banner) e a config, sem esperar o catálogo', async () => {
  const r = cedoComDom({ fetch: () => Promise.resolve(docBanner('f1')) });
  await r.ctx.__b13Banner;
  assert.equal(r.pintou().length, 0, 'sem a config ainda não pinta');
  r.ctx.__b13Esq.config({ ativo: true, fotoId: 'f1', leve: 5 }); // o que o vitrine.js chama quando pConfig chega
  assert.equal(r.pintou().length, 1);
  assert.equal(r.pintou()[0].src, 'data:image/webp;base64,LEVE');
  // ordem inversa: config primeiro, foto depois
  const r2 = cedoComDom({ fetch: () => Promise.resolve(docBanner('f1')) });
  r2.ctx.__b13Esq.config({ ativo: true, fotoId: 'f1' });
  assert.equal(r2.pintou().length, 0);
  await r2.ctx.__b13Banner;
  assert.equal(r2.pintou().length, 1);
  // config/banner de outro fotoId (banner trocado e ainda não otimizado): não pinta
  const r3 = cedoComDom({ fetch: () => Promise.resolve(docBanner('f0')) });
  await r3.ctx.__b13Banner;
  r3.ctx.__b13Esq.config({ ativo: true, fotoId: 'f1' });
  assert.equal(r3.pintou().length, 0);
});
test('esqueleto: se o HTML do esqueleto ainda não foi lido, pinta assim que ele aparece (e só uma vez)', () => {
  const dom = domFalso({ existe: false });
  const r = cedoComDom({ dom, guardado: { 'b13-cfg-v1': copiaCfg({ ativo: true, fotoId: 'f1' }), 'b13-banner-v1': copiaFoto('f1') } });
  assert.equal(r.pintou().length, 0);
  dom.lerHtml();
  assert.equal(r.pintou().length, 1);
  r.ctx.__b13Esq.foto('f1', 'data:image/webp;base64,OUTRA');
  r.ctx.__b13Esq.config({ ativo: true, fotoId: 'f1' });
  assert.equal(r.pintou().length, 1, 'não pinta de novo');
});
test('esqueleto: vitrine avisa a config logo que ela chega (antes do Promise.all do catálogo) e passa a foto que baixou', () => {
  const iCfg = vit.indexOf('esq?.config(c?.vendas?.banner)'), iAll = vit.indexOf('const [loja, catalogo] = await Promise.all([');
  assert.ok(iCfg > 0 && iCfg < iAll, 'não espera o catálogo');
  assert.ok(vit.indexOf('const esq = globalThis.__b13Esq;') < iCfg);
  const f = trecho(vit, 'buscarBanner');
  assert.match(f, /if \(mostrar && salvo\) esq\?\.foto\(b\.fotoId, salvo\);/);
  assert.match(f, /if \(!mostrar\) return;\s*esq\?\.foto\(b\.fotoId, src\);/, 'banner novo para a próxima abertura não pinta');
  // troca do esqueleto pelo slide real: mesmo src e sem a animação de entrada (não pisca)
  const r = trecho(vit, 'render');
  assert.match(r, /const doEsq = !!tela\.querySelector\(':scope > \.esq \.banner-img'\);[\s\S]*tela\.innerHTML = telaInicio\(\)/);
  assert.match(r, /if \(doEsq && \$\('#hero'\)\) \$\('#hero'\)\.style\.animation = 'none';/);
});
test('esqueleto: .esq-banner tem o layout do 1º slide (.hero .slide) no celular e no computador', () => {
  const tela = idx.match(/<main class="wrap" id="tela">([\s\S]*?)<\/main>/)[1];
  assert.match(tela, /<div class="hero esq-hero" aria-hidden="true"><div class="slide esq-banner"><img class="esq-logo"[^>]*><\/div><\/div>/);
  const css = ler('assets/vitrine.css');
  const esqCss = css.slice(css.indexOf('/* Rodada 4: esqueleto'));
  // nada no esqueleto muda largura, proporção, padding ou margem do .hero/.slide
  assert.doesNotMatch(esqCss, /\.esq-banner \{[^}]*(aspect-ratio|width|max-height|flex|margin|padding)/);
  assert.doesNotMatch(esqCss, /\.esq-hero \{[^}]*(padding|margin|gap)/);
  assert.match(esqCss, /\.esq \{ padding: 0 0 24px; \}/, 'sem padding em volta: o .hero fica no mesmo lugar do slide real');
  assert.match(esqCss, /\.esq-banner \.banner-img \{ position: absolute; inset: 0;/);
  assert.match(esqCss, /\.esq-banner \.esq-logo \{ position: absolute;/, 'o logo fica dentro do banner e não empurra nada');
});
test('banner-cedo: lê os campos do documento; 404 ou erro de rede viram null', async () => {
  const doc = { fields: { img: { stringValue: 'data:image/webp;base64,LEVE' }, fotoId: { stringValue: 'f9' }, v: { integerValue: '1764460000000' }, w: { integerValue: '640' }, h: { integerValue: '800' } } };
  const ok = rodarCedo({ fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(doc) }) });
  assert.deepEqual({ ...(await ok.ctx.__b13Banner) }, { img: 'data:image/webp;base64,LEVE', fotoId: 'f9', v: 1764460000000, w: 640, h: 800 });
  assert.equal(await rodarCedo({ fetch: () => Promise.resolve({ ok: false, status: 404 }) }).ctx.__b13Banner, null);
  assert.equal(await rodarCedo({ fetch: () => Promise.reject(new Error('rede')) }).ctx.__b13Banner, null);
  assert.equal(await rodarCedo({ fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ fields: { fotoId: { stringValue: 'x' } } }) }) }).ctx.__b13Banner, null, 'sem img');
});
test('index.html: banner-cedo no <head>, script clássico (sem async nem módulo), antes da vitrine; preconnect do Firestore', () => {
  const head = idx.slice(0, idx.indexOf('</head>'));
  assert.match(head, /<script src="assets\/banner-cedo\.js\?v=20261204a"><\/script>/);
  assert.doesNotMatch(head, /banner-cedo\.js[^>]*(async|defer|type="module")/);
  assert.match(head, /<link rel="preconnect" href="https:\/\/firestore\.googleapis\.com" crossorigin>/);
  assert.ok(idx.indexOf('banner-cedo.js') < idx.indexOf('assets/vitrine.js'));
});
test('CSP: connect-src do index libera o firestore.googleapis.com (https://*.googleapis.com) e o script é do próprio site', () => {
  const csp = idx.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  const conn = csp.match(/connect-src ([^;]*)/)[1].split(/\s+/);
  assert.ok(conn.includes('https://*.googleapis.com'));
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/, 'sem script na própria página');
});

/* ---------- vitrine: usa a versão leve só quando o fotoId bate ---------- */
const LEVE = 'data:image/webp;base64,LEVE', GRANDE = 'data:image/jpeg;base64,GRANDE';
const grande = () => Promise.resolve({ full: GRANDE });
test('fotoDoBanner: busca cedo com o mesmo fotoId usa a versão leve e não baixa a grande', async () => {
  let pediuGrande = 0, pediuLeve = 0;
  const src = await data.fotoDoBanner('f1', { cedo: Promise.resolve({ img: LEVE, fotoId: 'f1' }), leve: () => (pediuLeve++, null), grande: () => (pediuGrande++, grande()) });
  assert.equal(src, LEVE);
  assert.equal(pediuGrande, 0);
  assert.equal(pediuLeve, 0, 'já houve busca cedo: não lê de novo pelo SDK');
});
test('fotoDoBanner: fotoId diferente (banner trocado) ignora a leve e cai na foto grande', async () => {
  assert.equal(await data.fotoDoBanner('f2', { cedo: Promise.resolve({ img: LEVE, fotoId: 'f1' }), grande }), GRANDE);
});
test('fotoDoBanner: busca cedo falhou, deu null ou img estranha → caminho antigo (fotos/{id}.full)', async () => {
  assert.equal(await data.fotoDoBanner('f1', { cedo: Promise.reject(new Error('rede')), grande }), GRANDE);
  assert.equal(await data.fotoDoBanner('f1', { cedo: Promise.resolve(null), grande }), GRANDE);
  assert.equal(await data.fotoDoBanner('f1', { cedo: Promise.resolve({ img: 'javascript:x', fotoId: 'f1' }), grande }), GRANDE);
});
test('fotoDoBanner: sem busca cedo lê config/banner pelo SDK; se não bater, a grande; tudo falhou = vazio', async () => {
  assert.equal(await data.fotoDoBanner('f1', { leve: async () => ({ img: LEVE, fotoId: 'f1' }), grande }), LEVE);
  assert.equal(await data.fotoDoBanner('f1', { leve: async () => ({ img: LEVE, fotoId: 'f0' }), grande }), GRANDE);
  assert.equal(await data.fotoDoBanner('f1', { leve: async () => { throw new Error('x'); }, grande }), GRANDE);
  assert.equal(await data.fotoDoBanner('f1', { leve: async () => null, grande: async () => { throw new Error('x'); } }), '');
});
test('vitrine: buscarBanner usa a cópia do aparelho, depois __b13Banner / config/banner, depois fotos/{id}; guarda e pinta', () => {
  const f = trecho(vit, 'buscarBanner');
  const iCopia = f.indexOf('bannerGuardado(b.fotoId)'), iLeve = f.indexOf('fotoDoBanner(b.fotoId');
  assert.ok(iCopia > 0 && iLeve > iCopia, 'cópia do aparelho primeiro');
  assert.match(f, /cedo: globalThis\.__b13Banner/);
  assert.match(f, /leve: b\.leve && api\.banner \? \(\) => api\.banner\(\) : null/, 'pelo SDK só se o painel marcou a versão leve');
  assert.match(f, /grande: \(\) => api\.fotosLoja\(\[b\.fotoId\]\)/);
  assert.match(f, /guardarBanner\(b\.fotoId, src\)/);
  assert.match(f, /fotoBanner = src;/, 'slide criado depois já nasce com a foto');
  assert.match(f, /querySelectorAll\('\.banner-img'\)\.forEach\(\(i\) => \(i\.src = src\)\)/, 'slide que já existe é pintado na hora');
  // o <img> do banner continua igual (prioridade alta, sem CLS)
  assert.match(vit, /<img class="banner-img" src="\$\{esc\(fotoBanner \|\| esq\?\.pintado\(BANNER\.fotoId\) \|\| ''\)\}" alt="" fetchpriority="high" decoding="async">/);
});

/* ---------- navegador falso: canvas que gera (ou não) WebP ---------- */
function navegadorFalso(webp, tamanho = () => 10) {
  const pedidos = [];
  globalThis.Image = class { set src(v) { this._src = v; this.width = 1200; this.height = 1500; queueMicrotask(() => this.onload()); } get src() { return this._src; } };
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL(tipo = 'image/png', q) { pedidos.push([tipo, q, this.width, this.height]); const t = tipo === 'image/webp' && !webp ? 'image/png' : tipo; return `data:${t};base64,` + 'A'.repeat(tamanho(q)); } }) };
  globalThis.URL.revokeObjectURL = () => {};
  return pedidos;
}
test('bannerLeve: WebP com 800 px no lado maior, qualidade 0,72, devolve largura e altura', async () => {
  const pedidos = navegadorFalso(true);
  const b = await data.bannerLeve('data:image/jpeg;base64,FULL');
  assert.match(b.img, /^data:image\/webp/);
  assert.deepEqual([b.w, b.h, b.webp], [640, 800, true]);
  assert.deepEqual(pedidos, [['image/webp', 0.72, 640, 800]]);
  assert.equal(data.BANNER_LIMITE, 90 * 1024);
});
test('bannerLeve: passou de 90 KB tenta de novo com qualidade menor', async () => {
  const pedidos = navegadorFalso(true, (q) => (q > 0.7 ? 120000 : 60000));
  const b = await data.bannerLeve('data:image/jpeg;base64,FULL');
  assert.ok(b.img.length <= data.BANNER_LIMITE);
  assert.deepEqual(pedidos.map((p) => p[1]), [0.72, 0.62]);
});
test('bannerLeve: sem WebP (Safari antigo) salva JPEG 800 px qualidade 0,7 e avisa (webp: false)', async () => {
  const pedidos = navegadorFalso(false);
  const b = await data.bannerLeve('data:image/jpeg;base64,FULL');
  assert.match(b.img, /^data:image\/jpeg/);
  assert.equal(b.webp, false);
  assert.deepEqual(pedidos.at(-1), ['image/jpeg', 0.7, 640, 800]);
  assert.equal(pedidos.length, 2, 'não fica tentando WebP de novo');
});
test('suportaWebp: canvas que devolve WebP = true; que devolve PNG (Safari) = false; sem canvas = false', () => {
  navegadorFalso(true); assert.equal(data.suportaWebp(), true);
  navegadorFalso(false); assert.equal(data.suportaWebp(), false);
  globalThis.document = { createElement: () => { throw new Error('sem canvas'); } }; assert.equal(data.suportaWebp(), false);
});
test('comprimir e capaDe continuam devolvendo só o endereço da imagem', async () => {
  navegadorFalso(true);
  assert.equal(typeof await data.comprimir('data:image/jpeg;base64,X', 600, 0.7), 'string');
  assert.match(await data.capaDe('data:image/jpeg;base64,X'), /^data:image\/webp/);
});

/* ---------- dados: config/banner (Firebase) e localStorage (demonstração) ---------- */
test('Firebase: banner() lê, salvarBanner() grava e apagarBanner() apaga só config/banner', () => {
  const fb = dat.slice(dat.indexOf('async function firebaseApi'));
  assert.match(fb, /async banner\(\) \{ const d = await getDoc\(doc\(db, 'config', 'banner'\)\)/);
  assert.match(fb, /async salvarBanner\(b\) \{ await setDoc\(doc\(db, 'config', 'banner'\), \{ img: b\.img, fotoId: b\.fotoId, v: b\.v, w: b\.w, h: b\.h \}\); \}/);
  assert.match(fb, /async apagarBanner\(\) \{ await deleteDoc\(doc\(db, 'config', 'banner'\)\); \}/);
  assert.match(fb, /async capas\(\) \{ return lista\('capas'\); \}/);
});
test('regras: config/{doc} já é leitura pública e escrita só do lojista (config/banner não precisou mudar a regra)', () => {
  assert.match(ler('firestore.rules'), /match \/config\/\{doc\}\s+\{ allow read: if true; allow write: if admin\(\); \}/);
});
test('nada lê a coleção config inteira (config/banner não vaza para quem lê config/loja)', () => {
  for (const f of ['assets/data.js', 'assets/admin.js', 'assets/vitrine.js', 'servidor/worker.js'])
    assert.doesNotMatch(ler(f), /collection\(db, 'config'\)|lista\('config'\)|documents\/config['"`]/, f);
});
test('escritas no Firestore: só entrou config/banner (capas e produtos.capaV já existiam)', () => {
  const alvos = [...dat.matchAll(/(setDoc|deleteDoc|\.set|\.update|\.delete)\(doc\(db, '([a-z]+)'(?:, '([a-z]+)')?/g)].map((m) => m[2] + (m[3] ? '/' + m[3] : ''));
  assert.deepEqual([...new Set(alvos)].sort(), ['capas', 'config/banner', 'config/loja', 'cupons', 'dias', 'fotos', 'interno/gestao', 'interno/remetente', 'leads', 'movimentos', 'pedidos', 'priv', 'produtos', 'stats', 'visitantes']);
  const iG = dat.indexOf('async gravarCapas'), g = dat.slice(iG, dat.indexOf('async contar', iG));
  assert.ok(g.indexOf('await bc.commit()') < g.indexOf("bp.update(doc(db, 'produtos', id), { capaV: v"), 'capas antes de capaV');
});
test('demonstração: o mesmo fluxo do banner leve guardado no localStorage', async () => {
  const mem = {};
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const api = await data.abrir();
  assert.equal(api.modo, 'demo');
  assert.equal(await api.banner(), null);
  const fotoId = await api.salvarFotoLoja({ full: GRANDE, thumb: GRANDE });
  await api.salvarBanner({ img: LEVE, fotoId, v: 5, w: 640, h: 800, extra: 'não entra' });
  assert.deepEqual(await api.banner(), { img: LEVE, fotoId, v: 5, w: 640, h: 800 });
  assert.match(mem['b13-demo-v1'], /LEVE/);
  assert.equal(await data.fotoDoBanner(fotoId, { leve: () => api.banner(), grande: () => api.fotosLoja([fotoId]).then(([f]) => f) }), LEVE);
  await api.apagarBanner();
  assert.equal(await api.banner(), null);
  assert.equal((await api.fotosLoja([fotoId]))[0].full, GRANDE, 'a foto grande continua');
  assert.deepEqual(await api.capas(), []);
});

/* ---------- painel: troca de banner ---------- */
test('painel: subir foto do banner grava fotos/{id} como antes e também config/banner com o mesmo fotoId', () => {
  const ini = adm.indexOf("// escudo de um time e foto do banner: salvam na hora");
  const h = adm.slice(ini, adm.indexOf('$(\'#rCep\')', ini));
  const iFoto = h.indexOf('api.salvarFotoLoja({ full, thumb })'), iLeve = h.indexOf('bannerLeve(f)'), iCfg = h.indexOf('api.salvarBanner({ img: leve.img, fotoId: id, v, w: leve.w, h: leve.h })'), iVendas = h.indexOf('await salvarVendas(');
  assert.ok(iFoto > 0 && iLeve > iFoto && iCfg > iLeve && iVendas > iCfg, 'foto de sempre → leve → config/banner → config/loja');
  assert.match(h, /comprimir\(f, 1200, 0\.74\), comprimir\(f, 500, 0\.72\)/, 'foto grande e miniatura continuam');
  assert.match(h, /if \(!leve\.webp\) aviso = ' ' \+ AVISO_JPEG_BANNER/);
  assert.equal(data.AVISO_JPEG_BANNER, 'Para o banner ficar mais leve, use o Chrome no computador.');
});
test('painel: tirar a foto do banner apaga config/banner', () => {
  const t = adm.slice(adm.indexOf("if (a === 'tirarBanner')"), adm.indexOf("if (a === 'copiarLeads')"));
  assert.match(t, /api\.apagarBanner\(\)/);
  assert.match(t, /fotoId: ''/);
  assert.match(t, /delete vd\.banner\.leve;/, 'sem foto, a vitrine não busca a versão leve');
});
test('painel: marca vendas.banner.leve só quando config/banner foi gravado; salvar a aba Loja não perde a marca', () => {
  const ini = adm.indexOf("// escudo de um time e foto do banner: salvam na hora");
  const h = adm.slice(ini, adm.indexOf('$(\'#rCep\')', ini));
  assert.ok(h.indexOf('leveV = v;') > h.indexOf('await api.salvarBanner('), 'só depois de gravar config/banner');
  assert.match(h, /if \(leveV\) vd\.banner\.leve = leveV; else delete vd\.banner\.leve;/);
  assert.match(adm, /fotoId: vendas\.banner\?\.fotoId \|\| '', \.\.\.\(vendas\.banner\?\.leve \? \{ leve: vendas\.banner\.leve \} : \{\}\)/);
});

/* ---------- painel: "Banner mais rápido" (migração por botão) ---------- */
const esc = (s) => String(s);
const ico = () => '';
const tamTxt = (n) => `${Math.max(1, Math.round(n / 1024))} KB`;
function painelBanner({ fotoId = 'f1', full = 'data:image/jpeg;base64,' + 'A'.repeat(318000), webp = true, copia = false } = {}) {
  const S = { loja: { vendas: { banner: { ativo: true, fotoId, titulo: 'Nova coleção' } } }, provaFotos: { [fotoId]: { id: fotoId, full } }, copiaBanner: copia };
  const log = [], baixados = [];
  const api = {
    fotosLoja: async (ids) => { log.push(['fotosLoja', ids]); return [{ id: fotoId, full, thumb: 'data:image/jpeg;base64,T', loja: true }]; },
    salvarBanner: async (b) => { log.push(['salvarBanner', b]); },
    excluirFotoLoja: async (id) => { log.push(['excluirFotoLoja', id]); },
    salvarFotoLoja: async () => { log.push(['salvarFotoLoja']); },
    salvarConfig: async () => { log.push(['salvarConfig']); }
  };
  const el = { innerHTML: '' };
  const deps = {
    S, api, esc, ico, tamTxt, eJpeg: data.eJpeg, AVISO_JPEG_BANNER: data.AVISO_JPEG_BANNER,
    $: (s) => (s === '#bannerRapido' ? el : null),
    salvarVendas: async (mudar) => { const vendas = { ...S.loja.vendas }; mudar(vendas); log.push(['salvarConfig', vendas]); S.loja.vendas = vendas; },
    comPrazo: (p) => p, msgErro: (e) => 'erro: ' + e.message,
    bannerLeve: async () => ({ img: (webp ? 'data:image/webp;base64,' : 'data:image/jpeg;base64,') + 'B'.repeat(70000), w: 640, h: 800, webp }),
    baixarJson: (nome, dados) => baixados.push({ nome, dados })
  };
  deps.bannerRapidoHtml = montar(adm, 'bannerRapidoHtml', deps);
  deps.desenharBannerRapido = montar(adm, 'desenharBannerRapido', deps);
  const otimizarBanner = montar(adm, 'otimizarBanner', deps);
  return { S, log, baixados, el, otimizarBanner, html: () => deps.bannerRapidoHtml() };
}
const botao = (html, l) => html.match(new RegExp(`<button[^>]*data-l="${l}"[^>]*>`))[0];
test('Banner mais rápido: mostra "ainda não otimizado" com o tamanho e o botão de otimizar só liga depois da cópia', async () => {
  const p = painelBanner();
  p.S.bannerLeve = null;
  assert.match(p.html(), /Banner atual: 311 KB · ainda não otimizado\./);
  assert.match(botao(p.html(), 'bannerOtimizar'), /disabled/);
  assert.doesNotMatch(botao(p.html(), 'bannerCopia'), /disabled/);
  await p.otimizarBanner('bannerOtimizar');
  assert.equal(p.log.filter((x) => x[0] === 'salvarBanner').length, 0, 'sem cópia não grava');
  assert.match(p.S.bannerMsg, /Baixe a cópia de segurança antes/);
  await p.otimizarBanner('bannerCopia');
  assert.equal(p.baixados.length, 1);
  const { nome, dados } = p.baixados[0];
  assert.match(nome, /^b13-copia-banner-\d{4}-\d\d-\d\d\.json$/);
  assert.deepEqual(dados.banner, p.S.loja.vendas.banner, 'config/loja.vendas.banner');
  assert.equal(dados.foto.id, 'f1');
  assert.ok(dados.foto.full.length > 300000, 'documento fotos/{fotoId} inteiro');
  assert.equal(p.S.copiaBanner, true);
  assert.doesNotMatch(botao(p.html(), 'bannerOtimizar'), /disabled/);
});
test('Banner mais rápido: otimizar grava só config/banner (WebP) e não apaga nem muda fotos/{fotoId}', async () => {
  const p = painelBanner({ copia: true });
  await p.otimizarBanner('bannerOtimizar');
  const nomes = p.log.map((x) => x[0]);
  assert.deepEqual(nomes, ['fotosLoja', 'salvarBanner', 'salvarConfig'], 'config/banner e depois a marca leve em config/loja');
  const b = p.log[1][1];
  assert.equal(b.fotoId, 'f1');
  assert.match(b.img, /^data:image\/webp/);
  assert.deepEqual([b.w, b.h], [640, 800]);
  assert.equal(typeof b.v, 'number');
  assert.deepEqual(p.log[2][1].banner, { ativo: true, fotoId: 'f1', titulo: 'Nova coleção', leve: b.v }, 'só acrescenta leve; o resto do banner fica igual');
  assert.match(p.S.bannerMsg, /^Pronto: o banner agora tem 68 KB \(antes 311 KB\)\. A foto original continua guardada\./);
  assert.match(p.html(), /Banner otimizado: 68 KB em WebP/);
  assert.equal(p.S.otimizandoBanner, false);
});
test('Banner mais rápido: navegador sem WebP salva JPEG 800 px e avisa para usar o Chrome', async () => {
  const p = painelBanner({ copia: true, webp: false });
  await p.otimizarBanner('bannerOtimizar');
  assert.ok(p.S.bannerMsg.endsWith(data.AVISO_JPEG_BANNER));
  assert.match(p.html(), /em JPEG/);
});
test('Banner mais rápido: sem foto no banner, botões desligados e nada é lido', async () => {
  const p = painelBanner({ fotoId: '' });
  assert.match(p.html(), /Sem foto no banner/);
  assert.match(botao(p.html(), 'bannerCopia'), /disabled/);
  await p.otimizarBanner('bannerCopia');
  assert.deepEqual(p.log, []);
});
test('Banner mais rápido: no painel da aba Loja, fora do bloco que exige Firebase; nada roda sozinho', () => {
  assert.match(adm, /<div id="bannerRapido">\$\{bannerRapidoHtml\(\)\}<\/div>\s*\$\{otimizarFotosHtml\(\)\}/);
  assert.match(adm, /if \(a === 'bannerCopia' \|\| a === 'bannerOtimizar'\) return otimizarBanner\(a\);/);
  assert.equal([...adm.matchAll(/otimizarBanner\(/g)].length, 2, 'só a definição e o clique');
  assert.doesNotMatch(trecho(adm, 'carregarBannerLeve'), /salvar|apagar|excluir/, 'ao abrir só lê');
});

/* ---------- capas em JPEG ---------- */
function painelCapas({ webp = true, copia = true, confirma = true, n = 25 } = {}) {
  const jpeg = (id) => ({ id, img: 'data:image/jpeg;base64,' + 'J'.repeat(32000), v: 1 });
  const capas = [...Array.from({ length: n }, (_, i) => jpeg('p' + i)), { id: 'w1', img: 'data:image/webp;base64,WW', v: 1 }, jpeg('semProduto')];
  const todos = [...Array.from({ length: n }, (_, i) => ({ id: 'p' + i, fotoIds: ['f' + i, 'g' + i], capaV: 1 })), { id: 'w1', fotoIds: ['fw'], capaV: 1 }];
  const log = [], st = { textContent: '' }, perguntas = [];
  const api = {
    capas: async () => { log.push(['capas']); return capas; },
    fotos: async (p) => { log.push(['fotos', p.fotoIds]); return p.fotoIds.map((id) => ({ id, full: 'data:image/jpeg;base64,FULL', thumb: 'data:image/jpeg;base64,THUMB' + id })); },
    gravarCapas: async (lote) => { log.push(['gravarCapas', lote.map((x) => x.id)]); },
    produtos: async () => todos
  };
  const S = { copiaCapas: copia };
  const refazer = montar(adm, 'refazerCapasJpeg', {
    S, api, LOTE_CAPAS: 20, tamTxt, eJpeg: data.eJpeg, AVISO_JPEG_CAPAS: data.AVISO_JPEG_CAPAS, comPrazo: (p) => p,
    $: (s) => (s === '#capasJpegSt' ? st : null),
    suportaWebp: () => webp,
    capaDe: async (src) => (webp ? 'data:image/webp;base64,' : 'data:image/jpeg;base64,') + 'C'.repeat(8000) + src.slice(-6),
    confirm: (t) => (perguntas.push(t), confirma)
  });
  return { S, log, st, perguntas, todos, refazer: (a) => refazer(a, todos) };
}
test('capas JPEG: Contar lê a coleção capas só quando aperta e mostra quantas e o tamanho; não grava', async () => {
  const p = painelCapas();
  await p.refazer('capasJpegContar');
  assert.equal(p.st.textContent, '25 capas estão em JPEG (782 KB no total).');
  assert.deepEqual(p.log, [['capas']]);
});
test('capas JPEG: refaz só as JPEG de produto que existe, da 1ª foto, em lotes de até 20 pelo gravarCapas', async () => {
  const p = painelCapas();
  await p.refazer('capasJpegRefazer');
  const lotes = p.log.filter((x) => x[0] === 'gravarCapas').map((x) => x[1]);
  assert.deepEqual(lotes.map((l) => l.length), [20, 5]);
  const ids = lotes.flat();
  assert.ok(!ids.includes('w1'), 'capa já em WebP fica');
  assert.ok(!ids.includes('semProduto'), 'capa sem produto fica');
  assert.ok(p.log.filter((x) => x[0] === 'fotos').every((x) => x[1].length === 1 && x[1][0].startsWith('f')), 'só a 1ª foto');
  assert.match(p.st.textContent, /^25 capas refeitas \(de 782 KB para \d+ KB\)\. Abra o site no celular e confira\.$/);
});
test('capas JPEG: navegador sem WebP (Safari/iPhone) não refaz e mostra o aviso do Chrome', async () => {
  const p = painelCapas({ webp: false });
  await p.refazer('capasJpegRefazer');
  assert.equal(p.st.textContent, data.AVISO_JPEG_CAPAS);
  assert.equal(data.AVISO_JPEG_CAPAS, 'Seu navegador salva as fotos em JPEG. Use o Chrome no computador para deixar as capas mais leves.');
  assert.equal(p.log.filter((x) => x[0] === 'gravarCapas').length, 0);
});
test('capas JPEG: sem cópia de segurança pergunta antes; recusou = nada gravado', async () => {
  const p = painelCapas({ copia: false, confirma: false });
  await p.refazer('capasJpegRefazer');
  assert.match(p.perguntas[0], /cópia de segurança/);
  assert.equal(p.log.filter((x) => x[0] === 'gravarCapas').length, 0);
});
test('capas JPEG: botões, cópia de segurança reaproveitada (capasCopia com as capas JPEG) e aviso na migração normal', () => {
  const h = trecho(adm, 'otimizarFotosHtml');
  for (const t of ['Refazer capas em JPEG (deixar mais leves)', 'data-l="capasJpegContar"', 'data-l="capasJpegRefazer"', 'data-l="capasCopia"']) assert.ok(h.includes(t), t);
  const f = trecho(adm, 'otimizarFotos');
  const copia = f.slice(f.indexOf("if (acao === 'capasCopia')"), f.indexOf("if (acao === 'capasJpegContar'"));
  assert.match(copia, /api\.capas\(\)\)\.filter\(\(c\) => eJpeg\(c\.img\)\)/);
  assert.match(copia, /capasJpeg: capas/);
  assert.match(f, /if \(eJpeg\(img\)\) jpeg = true/);
  assert.match(f, /\$\{jpeg \? ' ' \+ AVISO_JPEG_CAPAS : ''\}/);
  assert.match(adm, /a === 'capasJpegContar' \|\| a === 'capasJpegRefazer'\) return otimizarFotos\(a, b\)/);
  // a coleção capas não é lida ao abrir o painel: só dentro dos botões
  const leituras = [...adm.matchAll(/api\.capas\(\)/g)].map((m) => m.index);
  const dentro = (nome) => { const i = adm.indexOf(trecho(adm, nome)); return [i, i + trecho(adm, nome).length]; };
  const [a1, b1] = dentro('otimizarFotos'), [a2, b2] = dentro('refazerCapasJpeg');
  assert.ok(leituras.length && leituras.every((i) => (i > a1 && i < b1) || (i > a2 && i < b2)));
});

/* ---------- cache ---------- */
test('cache: versão 20261204a em todos os HTML e JS que usam ?v=', () => {
  const arqs = ['index.html', 'admin.html', 'privacidade.html', 'assets/admin.js', 'assets/capas.js', 'assets/data.js', 'assets/privacidade.js', 'assets/rastreio.js', 'assets/rodape.js', 'assets/servidor.js', 'assets/turnstile.js', 'assets/vitrine.js'];
  const versoes = new Set(arqs.flatMap((f) => [...ler(f).matchAll(/\?v=(\w+)/g)].map((m) => m[1])));
  assert.deepEqual([...versoes], ['20261204a']);
});
