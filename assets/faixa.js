// Faixa de avisos sem pular a página (rodada 6). Script clássico e pequeno, logo depois do <div id="avisos">
// no index.html: roda antes de a página pintar (não espera o Firebase).
// Se a última config conhecida tinha faixa (o vitrine.js guarda as frases em localStorage 'b13-faixa'),
// a faixa já nasce visível com a 1ª frase e o espaço dela fica reservado desde o começo.
// Quando a config chega, o vitrine.js confirma as frases ou esconde a faixa.
// Primeira visita (sem cópia): não faz nada, a faixa aparece quando a config chegar.
(function () {
  try {
    var el = document.getElementById('avisos');
    var msgs = JSON.parse(localStorage.getItem('b13-faixa') || 'null');
    if (!el || !Array.isArray(msgs) || typeof msgs[0] !== 'string' || !msgs[0]) return;
    var s = document.createElement('span');
    s.className = 'on';
    s.textContent = msgs[0];
    el.appendChild(s);
    el.hidden = false;
    document.body.classList.add('com-faixa');
  } catch (e) {}
})();
