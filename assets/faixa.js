// Faixa de avisos sem pular a página (rodada 6). Script clássico e pequeno, logo depois do <div id="avisos">
// no index.html: roda antes de a página pintar (não espera o Firebase).
// O vitrine.js guarda em localStorage 'b13-faixa' as frases da última config ([] = a loja não usa faixa).
// Três casos:
// - nada guardado (1ª visita): reserva o espaço da faixa (mesma altura, fundo da faixa, sem texto e
//   aria-hidden). Quando a config chega, o vitrine.js põe as frases (sem mudar a altura) ou esconde.
// - guardado []: a loja não usa faixa, não reserva nada.
// - guardado com frases: a faixa já nasce visível com a 1ª frase.
(function () {
  try {
    var el = document.getElementById('avisos');
    if (!el) return;
    var cru = localStorage.getItem('b13-faixa');
    if (cru === null) {
      el.setAttribute('aria-hidden', 'true');
      el.hidden = false;
      document.body.classList.add('com-faixa');
      return;
    }
    var msgs = JSON.parse(cru);
    if (!Array.isArray(msgs) || typeof msgs[0] !== 'string' || !msgs[0]) return;
    var s = document.createElement('span');
    s.className = 'on';
    s.textContent = msgs[0];
    el.appendChild(s);
    el.hidden = false;
    document.body.classList.add('com-faixa');
  } catch (e) {}
})();
