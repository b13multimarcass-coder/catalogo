// Banner leve buscado cedo e pintado no esqueleto. Script clássico e pequeno no <head> do index.html: roda antes
// de o Firebase carregar e já pede config/banner (foto do banner em WebP 800 px, ~70 KB) direto pela API REST do
// Firestore. A Promise fica em window.__b13Banner = { img, fotoId, v, w, h } ou null. O vitrine.js usa a foto só
// se o fotoId bater com config/loja.vendas.banner.fotoId; senão busca a foto grande de sempre (fotos/{fotoId}).
// Não busca:
// - fora dos endereços do site (modo demonstração e emulador ficam com o caminho de sempre);
// - quando o aparelho já tem a cópia do banner (b13-banner-v1) do banner da config;
// - quando a cópia da config diz que o banner está desligado, sem foto ou sem versão leve (vendas.banner.leve,
//   que o painel grava ao otimizar): assim o site ainda não otimizado não faz um pedido que volta 404.
// Pinta no esqueleto (window.__b13Esq): assim que houver a foto leve (cópia do aparelho, config/banner ou a que
// o vitrine.js baixou) E a config (cópia do aparelho ou a que o vitrine.js recebeu) disser banner ligado com o
// MESMO fotoId, põe a foto dentro de .esq-banner, que tem o tamanho exato do 1º slide do carrossel. Não espera
// o catálogo. Banner desligado, sem foto ou fotoId diferente: não pinta nada.
// PROJETO, CHAVE e HOSTS são os mesmos de assets/config.js (FB_CFG.projectId, FB_CFG.apiKey e FB_HOSTS);
// o teste testes/banner.test.mjs confere que batem. A chave do app Web é pública (vai no config.js também).
(function () {
  var PROJETO = 'b13-multimarcas';
  var CHAVE = 'AIzaSyD4NGkeh78z3Ftao54WpHRj98heKSNsqlI';
  var HOSTS = ['b13multimarcas.com.br', 'www.b13multimarcas.com.br', 'b13multimarcass-coder.github.io'];
  // mesma regra de ligado() do data.js: ativo e dentro da data "até" (fim do dia, horário de Brasília)
  var ligado = function (x) {
    if (!x || !x.ativo) return false;
    var fim = x.ate && /^\d{4}-\d{2}-\d{2}$/.test(x.ate) ? Date.parse(x.ate + 'T23:59:59-03:00') : Infinity;
    return Date.now() <= fim;
  };
  // estado do esqueleto: cfg = undefined (config ainda não chegou), '' (sem banner) ou o fotoId; foto = { id, src }
  var st = { cfg: undefined, foto: null, pintado: null, obs: null };
  var pintar = function () {
    try {
      if (st.pintado || !st.foto || !st.cfg || st.foto.id !== st.cfg || typeof document === 'undefined') return;
      var el = document.querySelector('#tela > .esq .esq-banner');
      if (!el) return esperar();
      var img = document.createElement('img');
      img.className = 'banner-img';
      img.alt = '';
      img.decoding = 'async';
      img.setAttribute('fetchpriority', 'high');
      img.src = st.foto.src;
      el.appendChild(img);
      el.classList.add('com-foto');
      st.pintado = { id: st.foto.id, src: st.foto.src };
      if (st.obs) { st.obs.disconnect(); st.obs = null; }
    } catch (e) {}
  };
  // o <head> roda antes de o .esq-banner existir: espera o navegador ler o HTML até ele (sem esperar os módulos)
  var esperar = function () {
    if (st.obs || typeof MutationObserver !== 'function' || document.readyState !== 'loading') return;
    st.obs = new MutationObserver(pintar);
    st.obs.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', function () { pintar(); if (st.obs) { st.obs.disconnect(); st.obs = null; } });
  };
  window.__b13Esq = {
    // config/loja.vendas.banner da abertura (o vitrine.js chama quando a config chega)
    config: function (b) { if (st.cfg === undefined || !st.pintado) { st.cfg = ligado(b) && b.fotoId ? String(b.fotoId) : ''; pintar(); } },
    // foto leve já pronta para este fotoId
    foto: function (id, src) { if (id && typeof src === 'string' && src.indexOf('data:image/') === 0 && !st.pintado) { st.foto = { id: String(id), src: src }; pintar(); } },
    // o que já está pintado no esqueleto (o slide real usa o mesmo src: sem baixar de novo e sem piscar)
    pintado: function (id) { return st.pintado && st.pintado.id === id ? st.pintado.src : ''; }
  };
  try {
    var copia = null, cfgB;
    try { copia = JSON.parse(localStorage.getItem('b13-banner-v1')); } catch (e) {}
    try {
      var cfg = JSON.parse(localStorage.getItem('b13-cfg-v1'));
      if (cfg && cfg.d) cfgB = (cfg.d.vendas && cfg.d.vendas.banner) || {};
    } catch (e) {}
    if (cfgB) window.__b13Esq.config(cfgB);
    if (copia && typeof copia.src === 'string' && copia.src) window.__b13Esq.foto(copia.id, copia.src);
    if (HOSTS.indexOf(location.hostname) < 0 || typeof fetch !== 'function') return;
    if (copia && copia.src && (!cfgB || copia.id === cfgB.fotoId)) return; // a cópia do aparelho já é a foto deste banner
    if (cfgB && (!ligado(cfgB) || !cfgB.fotoId || !cfgB.leve)) return; // desligado, sem foto ou ainda sem versão leve
    var url = 'https://firestore.googleapis.com/v1/projects/' + PROJETO + '/databases/(default)/documents/config/banner?key=' + CHAVE;
    var txt = function (f, k) { return f[k] && typeof f[k].stringValue === 'string' ? f[k].stringValue : ''; };
    var num = function (f, k) { return f[k] ? Number(f[k].integerValue || f[k].doubleValue) || 0 : 0; };
    window.__b13Banner = fetch(url, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var f = d && d.fields;
        if (!f || !txt(f, 'img') || !txt(f, 'fotoId')) return null;
        var b = { img: txt(f, 'img'), fotoId: txt(f, 'fotoId'), v: num(f, 'v'), w: num(f, 'w'), h: num(f, 'h') };
        window.__b13Esq.foto(b.fotoId, b.img);
        return b;
      })
      .catch(function () { return null; });
  } catch (e) {}
})();
