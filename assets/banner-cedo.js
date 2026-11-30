// Banner leve buscado cedo. Script clássico e pequeno no <head> do index.html: roda antes de o Firebase
// carregar e já pede config/banner (foto do banner em WebP 800 px, ~70 KB) direto pela API REST do Firestore.
// A Promise fica em window.__b13Banner = { img, fotoId, v, w, h } ou null. O vitrine.js usa a foto só se o
// fotoId bater com config/loja.vendas.banner.fotoId; senão busca a foto grande de sempre (fotos/{fotoId}).
// Não busca:
// - fora dos endereços do site (modo demonstração e emulador ficam com o caminho de sempre);
// - quando o aparelho já tem a cópia do banner (b13-banner-v1) ou a cópia da config diz que não há banner.
// PROJETO, CHAVE e HOSTS são os mesmos de assets/config.js (FB_CFG.projectId, FB_CFG.apiKey e FB_HOSTS);
// o teste testes/banner.test.mjs confere que batem. A chave do app Web é pública (vai no config.js também).
(function () {
  var PROJETO = 'b13-multimarcas';
  var CHAVE = 'AIzaSyD4NGkeh78z3Ftao54WpHRj98heKSNsqlI';
  var HOSTS = ['b13multimarcas.com.br', 'www.b13multimarcas.com.br', 'b13multimarcass-coder.github.io'];
  try {
    if (HOSTS.indexOf(location.hostname) < 0 || typeof fetch !== 'function') return;
    try {
      var copia = JSON.parse(localStorage.getItem('b13-banner-v1'));
      if (copia && copia.src) return;
      var cfg = JSON.parse(localStorage.getItem('b13-cfg-v1'));
      var b = cfg && cfg.d ? (cfg.d.vendas && cfg.d.vendas.banner) || {} : null;
      if (b && (!b.ativo || !b.fotoId)) return; // a cópia da config diz que o banner está desligado ou sem foto
    } catch (e) {}
    var url = 'https://firestore.googleapis.com/v1/projects/' + PROJETO + '/databases/(default)/documents/config/banner?key=' + CHAVE;
    var txt = function (f, k) { return f[k] && typeof f[k].stringValue === 'string' ? f[k].stringValue : ''; };
    var num = function (f, k) { return f[k] ? Number(f[k].integerValue || f[k].doubleValue) || 0 : 0; };
    window.__b13Banner = fetch(url, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var f = d && d.fields;
        if (!f || !txt(f, 'img') || !txt(f, 'fotoId')) return null;
        return { img: txt(f, 'img'), fotoId: txt(f, 'fotoId'), v: num(f, 'v'), w: num(f, 'w'), h: num(f, 'h') };
      })
      .catch(function () { return null; });
  } catch (e) {}
})();
