// Rodada 6 (interface pós-deploy). Só leitura dos arquivos e funções puras: nada sai do computador.
// Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const data = await import('../assets/data.js');
const { nomeFrete, fretesVisiveis, tamUnico, esc } = data;
const { rodapeHtml } = await import('../assets/rodape.js');
const { LOJA_PADRAO } = await import('../assets/config.js');

const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const vit = ler('assets/vitrine.js'), css = ler('assets/vitrine.css'), app = ler('assets/app.css'), idx = ler('index.html');

/* ---------- 7. frete: nomes claros e 3 opções + "Ver mais" ---------- */
const t = (id, nome, empresa, preco, prazo) => ({ id, tipo: 'transportadora', nome, empresa, preco, prazo });
// as 10 opções que o Melhor Envio devolveu para o CEP 40010-000 (nomes crus), mais retirada e entrega local
const DEZ = [
  t('me-3', '.Package', 'Jadlog', 28.4, 7), t('me-4', '.Com', 'Jadlog', 31.2, 6), t('me-27', '.Package Centralizado', 'Jadlog', 33.9, 8),
  t('me-17', 'e-commerce', 'Azul Cargo Express', 35.5, 5), t('me-1', 'PAC', 'Correios', 36.8, 9), t('me-31', 'Standard', 'Total Express', 38.1, 7),
  t('me-33', 'Standard', 'JeT', 39.9, 6), t('me-12', 'Expresso', 'Loggi', 44.2, 4), t('me-2', 'SEDEX', 'Correios', 61.7, 3), t('me-22', 'Rodoviário', 'Buslog', 70, 10)
];
const LOCAIS = [{ id: 'retirada', tipo: 'retirada', nome: 'Retirar na loja', preco: 0 }, { id: 'local', tipo: 'local', nome: 'Entrega em Eunápolis', preco: 10 }];

test('nomeFrete: "Empresa · serviço" sem o ponto inicial; retirada e local com o nome de sempre', () => {
  const nomes = DEZ.map(nomeFrete);
  for (const n of ['Jadlog · Package', 'Jadlog · Package Centralizado', 'Jadlog · Com', 'Azul Cargo Express · e-commerce', 'Total Express · Standard', 'JeT · Standard', 'Correios · PAC', 'Correios · SEDEX'])
    assert.ok(nomes.includes(n), n);
  assert.ok(nomes.every((n) => !/(^|· )\./.test(n)), 'nenhum ponto no começo do serviço');
  assert.equal(nomeFrete(LOCAIS[0]), 'Retirar na loja');
  assert.equal(nomeFrete(LOCAIS[1]), 'Entrega em Eunápolis');
  assert.equal(nomeFrete(t('x', '.Package', '', 1, 1)), 'Package', 'sem empresa: só o serviço');
  assert.equal(nomeFrete(t('x', 'Correios', 'Correios', 1, 1)), 'Correios', 'serviço igual à empresa não repete');
  assert.equal(nomeFrete(null), '');
});

test('fretesVisiveis: 10 transportadoras → 3 à mostra (mais barata, mais rápida, Correios) + 7 em "Ver mais"; locais sempre', () => {
  const ops = [...LOCAIS, ...DEZ];
  const { visiveis, resto } = fretesVisiveis(ops, 'local');
  const ids = visiveis.map((o) => o.id);
  // mais barata (me-3), mais rápida que já é dos Correios (me-2, SEDEX) e a próxima mais barata (me-4), na ordem original
  assert.deepEqual(ids, ['retirada', 'local', 'me-3', 'me-4', 'me-2']);
  assert.ok(ids.includes('retirada') && ids.includes('local'), 'retirada e entrega local sempre');
  const transp = visiveis.filter((o) => o.tipo === 'transportadora');
  assert.equal(transp.length, 3);
  assert.ok(ids.includes('me-3'), 'a mais barata');
  assert.ok(ids.includes('me-2'), 'a mais rápida (SEDEX, 3 dias), que já é dos Correios');
  assert.equal(resto.length, 7);
  assert.equal(new Set([...visiveis, ...resto].map((o) => o.id)).size, ops.length, 'sem repetir e sem perder nenhuma');
  assert.ok(resto.every((o) => o.tipo === 'transportadora'));
  // ordem da lista original mantida
  assert.deepEqual(visiveis, ops.filter((o) => visiveis.includes(o)));
});

test('fretesVisiveis: Correios entra se não for a mais barata nem a mais rápida; empate no prazo vai para a mais barata', () => {
  const ops = [t('a', '.Package', 'Jadlog', 20, 5), t('b', 'Expresso', 'Loggi', 30, 2), t('c', 'Rápido', 'Outra', 25, 2), t('d', 'PAC', 'Correios', 40, 9), t('e', 'X', 'Y', 50, 8)];
  const ids = fretesVisiveis(ops).visiveis.map((o) => o.id);
  assert.deepEqual(ids, ['a', 'c', 'd'], 'a mais barata (a), a mais rápida no empate a mais barata (c) e o PAC (d)');
});

test('fretesVisiveis: a marcada fica sempre à mostra (mesmo escolhida em "Ver mais")', () => {
  const ops = [...LOCAIS, ...DEZ];
  const { visiveis, resto } = fretesVisiveis(ops, 'me-22');
  assert.ok(visiveis.some((o) => o.id === 'me-22'));
  assert.ok(!resto.some((o) => o.id === 'me-22'));
  assert.equal(resto.length, 6);
});

test('fretesVisiveis: poucas opções não têm "Ver mais"; lista vazia ou inválida não quebra', () => {
  const tres = [LOCAIS[0], t('me-1', 'PAC', 'Correios', 20, 6), t('me-2', 'SEDEX', 'Correios', 35, 2), t('me-3', '.Package', 'Jadlog', 18, 7)];
  assert.equal(fretesVisiveis(tres).resto.length, 0);
  assert.equal(fretesVisiveis(tres).visiveis.length, 4);
  assert.deepEqual(fretesVisiveis([]), { visiveis: [], resto: [] });
  assert.deepEqual(fretesVisiveis(null), { visiveis: [], resto: [] });
  // a mais barata é também a mais rápida e dos Correios: completa até 3
  const ops = [t('p', 'PAC', 'Correios', 10, 1), t('x', 'A', 'B', 20, 5), t('y', 'C', 'D', 30, 6), t('z', 'E', 'F', 40, 7)];
  assert.deepEqual(fretesVisiveis(ops).visiveis.map((o) => o.id), ['p', 'x', 'y']);
});

test('checkout: opções pelo fretesVisiveis/nomeFrete, botão "Ver mais opções (N)" com aria-expanded e alvo de 44 px', () => {
  const fn = vit.slice(vit.indexOf('function opcoesFreteHtml()'), vit.indexOf('// % do Pix no checkout'));
  assert.match(fn, /fretesVisiveis\(ck\.opcoes, ck\.freteId\)/);
  assert.match(fn, /esc\(nomeFrete\(o\)\)/);
  assert.match(fn, /aria-expanded="\$\{!!ck\.verMaisFrete\}"/);
  assert.match(fn, /`Ver mais opções \(\$\{resto\.length\}\)`/);
  assert.match(vit, /if \('maisfrete' in d\) \{ ck\.verMaisFrete = !ck\.verMaisFrete;/);
  assert.match(css, /\.lnk-mais \{[^}]*min-height: 44px/);
  // o detalhe da transportadora é só o prazo (a empresa já está no nome)
  const det = new Function(`${vit.match(/const detalheFrete = .*;/)[0]}; return detalheFrete;`)();
  assert.equal(det(t('x', '.Package', 'Jadlog', 1, 7)), 'até 7 dias úteis');
  assert.equal(det(t('x', 'SEDEX', 'Correios', 1, 1)), 'até 1 dia útil');
  assert.equal(det({ tipo: 'retirada', detalhe: 'Combine o horário' }), 'Combine o horário');
  // pedido pelo WhatsApp usa o mesmo nome claro
  assert.match(vit, /Entrega: \$\{nomeFrete\(op\)\}/);
});

/* ---------- 5. carrossel sem o slide azul da marca ---------- */
test('slide marca-s fora do código da vitrine (JS e CSS); sem slides, sem carrossel nem pontinhos', () => {
  assert.doesNotMatch(vit, /marca-s|Ver o catálogo/);
  assert.doesNotMatch(css, /marca-s/);
  assert.doesNotMatch(idx, /marca-s/);
  assert.match(vit, /\$\{slides\.length \? `<div class="hero" id="hero">/);
  assert.match(vit, /\$\{slides\.length > 1 \? `<div class="dots">/);
  assert.match(vit, /if \(!h \|\| !d\) return;/);
  // os outros slides continuam: banner com foto, campanha e destaques (com "Destaque" no slide)
  assert.match(vit, /\.\.\.\(slideBanner \? \[slideBanner\] : \[\]\)/);
  assert.match(vit, /\.\.\.\(slideCamp \? \[slideCamp\] : \[\]\)/);
  assert.match(vit, /<small>\$\{emPromo\(p\) \? 'Promoção' : 'Destaque'\}<\/small>/);
});

/* ---------- 6. tamanho único já marcado ---------- */
test('tamUnico: o único tamanho com estoque (na versão escolhida); senão vazio', () => {
  assert.equal(tamUnico({ variacoes: [{ tam: 'M', qtd: 1 }, { tam: 'G', qtd: 0 }] }), 'M');
  assert.equal(tamUnico({ variacoes: [{ tam: 'M', qtd: 1 }, { tam: 'G', qtd: 2 }] }), '');
  assert.equal(tamUnico({ variacoes: [{ tam: 'M', qtd: 0 }] }), '');
  assert.equal(tamUnico({ esgotadoManual: true, variacoes: [{ tam: 'M', qtd: 3 }] }), '');
  const ch = { modelos: ['Futsal', 'Society'], variacoes: [{ tam: '40', qtd: 2, modelo: 'Futsal' }, { tam: '40', qtd: 1, modelo: 'Society' }, { tam: '41', qtd: 3, modelo: 'Society' }] };
  assert.equal(tamUnico(ch, 'Futsal'), '40');
  assert.equal(tamUnico(ch, 'Society'), '');
  assert.equal(tamUnico(ch), '', 'com versão e nenhuma escolhida: o cliente escolhe a versão antes');
  assert.equal(tamUnico(null), '');
});
test('página do produto: tamanho único já vem marcado (aria-pressed, barra fixa e "Só N"), também ao trocar de versão', () => {
  const pagina = vit.slice(vit.indexOf('async function abrirProduto('), vit.indexOf('// depois de pôr na sacola'));
  assert.match(pagina, /tam = tamUnico\(p, modelo\);/);
  assert.match(pagina, /if \(tam\) marcarEscolha\(\);/);
  assert.match(pagina, /if \(!tam\) tam = tamUnico\(p, modelo\);/);
  const botaoTam = new Function('esc', 'p', 'tam', `const enc = false; ${pagina.match(/const botaoTam = .*;/)[0]}; return botaoTam;`);
  const p = { variacoes: [{ tam: 'M', qtd: 1 }, { tam: 'G', qtd: 0 }] };
  assert.equal(botaoTam(esc, p, 'M')(p.variacoes[0]), '<button class="tam on" data-t="M" aria-pressed="true" >M</button>');
  assert.equal(botaoTam(esc, p, 'M')(p.variacoes[1]), '<button class="tam" data-t="G" aria-pressed="false" disabled>G</button>');
});

/* ---------- 3. chuteira: tamanhos acima da barra fixa ---------- */
test('trocar a versão rola os tamanhos para cima da barra fixa do celular', () => {
  const pagina = vit.slice(vit.indexOf('async function abrirProduto('), vit.indexOf('// depois de pôr na sacola'));
  const mostrar = pagina.slice(pagina.indexOf('const mostrarTams = () =>'), pagina.indexOf('tamsEl.onclick'));
  assert.match(mostrar, /getComputedStyle\(barra\)\.display !== 'none'/);
  assert.match(mostrar, /innerHeight - hBarra - 12/);
  assert.match(mostrar, /pg\.scrollBy\(/);
  const mods = pagina.slice(pagina.indexOf('if (modsEl) modsEl.onclick'), pagina.indexOf("pg.querySelector('#btnWhats')"));
  assert.match(mods, /marcarEscolha\(\);\s*mostrarTams\(\);/);
  // o conteúdo continua com o espaço da barra no fim
  assert.match(css, /\.pagina:has\(\.pd-barra\) \.pg-in \{ padding-bottom: calc\(var\(--pdb-h\) \+ env\(safe-area-inset-bottom\)\); \}/);
});

/* ---------- 8 e 9. sem ponto vermelho; cards sem Destaque e Pronta entrega ---------- */
test('tamanhos sem o ponto vermelho (.ult); o aviso "Só N no tamanho X" continua', () => {
  assert.doesNotMatch(vit, /class="ult"/);
  assert.doesNotMatch(css, /\.ult\b/);
  assert.match(vit, /`Só \$\{q\} no tamanho \$\{tam\}`/);
  assert.match(vit, /id="restam"/);
});
test('card sem "Destaque" e sem "Pronta entrega"; Promoção, Mais vendido e Esgotado ficam; página do produto mantém', () => {
  const tagDe = new Function('esgotado', 'emPromo', 'topVendidos', `${vit.match(/const tagDe = .*;/)[0]}; return tagDe;`)(
    (p) => !!p.esg, (p) => !!p.promo, new Set(['top']));
  assert.equal(tagDe({ id: 'x', destaque: true }), '', 'card: Destaque não aparece');
  assert.match(tagDe({ id: 'x', destaque: true }, true), /Destaque/, 'página do produto: aparece');
  assert.match(tagDe({ id: 'x', promo: 1, destaque: true }), /Promoção/);
  assert.match(tagDe({ id: 'top' }), /Mais vendido/);
  assert.match(tagDe({ id: 'x', esg: true }), /Esgotado/);
  const selos = vit.slice(vit.indexOf('function selosCard('), vit.indexOf('// Meta Pixel'));
  assert.doesNotMatch(selos, /Pronta entrega/);
  assert.match(vit, /\$\{tagDe\(p, true\)\}\$\{prontaEntrega && !esg \? '<span class="sl pd-pronta">Pronta entrega<\/span>' : ''\}/);
});

/* ---------- 10. contraste do rodapé ---------- */
const lum = (hex) => { const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
test('rodapé: texto #5c5c5e com 4,5:1 ou mais no branco e no cinza da tela inicial', () => {
  assert.ok(contraste('5c5c5e', 'ffffff') >= 4.5);
  assert.ok(contraste('5c5c5e', 'f2f2f2') >= 4.5);
  assert.ok(contraste('707072', 'f2f2f2') < 4.5, 'o --tx2 antigo não passava no cinza');
  assert.match(app, /\.rodape-site \{[^}]*color: #5c5c5e/);
  assert.match(app, /\.rod-dados \{[^}]*color: #5c5c5e/);
  assert.match(css, /\.rodape-site \{[^}]*color: #5c5c5e/);
});

/* ---------- 11. foto do carrinho com nome ---------- */
test('foto do item do carrinho com aria-label do nome do produto (escapado)', () => {
  assert.match(vit, /<a class="ph" href="#p\/\$\{esc\(p\.id\)\}" aria-label="\$\{esc\(p\.nome\)\}">/);
});

/* ---------- 12. alvos de toque ---------- */
test('frete: Worker sem resposta mostra frase em português, nunca "Failed to fetch"; erro do servidor passa como veio', () => {
  const { msgErroFrete, ERRO_FRETE } = data;
  assert.equal(ERRO_FRETE, 'Não conseguimos calcular o frete agora. Tente de novo ou fale com a loja no WhatsApp.');
  for (const e of [new TypeError('Failed to fetch'), new TypeError('Load failed'), new Error('NetworkError when attempting to fetch resource.'), new Error(''), null])
    assert.equal(msgErroFrete(e), ERRO_FRETE, String(e?.message));
  assert.equal(msgErroFrete(new Error('CEP não encontrado.')), 'CEP não encontrado.');
  const fn = vit.slice(vit.indexOf('async function cotarFrete('), vit.indexOf('async function pagarAgora('));
  assert.match(fn, /ck\.erro = msgErroFrete\(e\)/);
  assert.doesNotMatch(fn, /ck\.erro = e\.message/);
  assert.match(fn, /filter\(\(o\) => o\.tipo !== 'transportadora'\)/, 'retirada e entrega local continuam');
});
test('sacola: botões − / +(38x36 no visual) com área de toque de 44 px ou mais por pseudo-elemento', () => {
  assert.match(css, /\.qtd button \{ width: 38px; height: 36px;[^}]*position: relative;/, 'visual igual');
  const m = css.match(/\.qtd button::after \{ content: ''; position: absolute; inset: -(\d+)px; \}/);
  assert.ok(m, 'camada invisível no botão');
  assert.ok(38 + 2 * m[1] >= 44 && 36 + 2 * m[1] >= 44, 'largura e altura do toque ≥ 44');
});
test('alvos de toque com 44 px: Ver tudo, Ordenar, Guia, Dúvida, Não sei meu CEP, Carrinho', () => {
  for (const sel of ['.faixa h2 a', '.lnk-guia', '.lnk-duvida', '.lnk-p', '.voltar-lnk'])
    assert.match(css, new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{[^}]*min-height: 44px'), sel);
  // Ordenar: select transparente por cima do chip (38 px) descendo mais 7 px
  assert.match(css, /\.chip\.ordem select \{[^}]*position: absolute;[^}]*top: -1px; bottom: -8px;[^}]*opacity: 0;/);
  assert.match(vit, /<span aria-hidden="true">\$\{ORDENS\.find\(\(\[v\]\) => v === f\.ordem\)\?\.\[1\] \|\| ORDENS\[0\]\[1\]\}<\/span><select id="ordem" aria-label="Ordenar">/);
});

/* ---------- 13. checkout enxuto ---------- */
test('checkout: topo só com o logo (classe ck-enxuto) e botões "Pagar no Pix" / "Pagar no cartão"', () => {
  assert.match(vit, /document\.body\.classList\.toggle\('ck-enxuto', aba === 'finalizar'\)/);
  assert.match(css, /body\.ck-enxuto \.vtop \.sel-w, body\.ck-enxuto \.vtop \.busca, body\.ck-enxuto #btnBusca \{ display: none !important; \}/);
  const rotuloPagar = new Function(`${vit.match(/const rotuloPagar = .*;/)[0]}; return rotuloPagar;`)();
  assert.equal(rotuloPagar('pix'), 'Pagar no Pix');
  assert.equal(rotuloPagar('cartao'), 'Pagar no cartão');
  assert.equal(rotuloPagar(''), 'Pagar');
  assert.match(vit, /<button class="btn" data-pagar \$\{ck\.erroPag \? 'hidden' : ''\}>\$\{pagarTxt\}<\/button>/);
  assert.match(vit, />\$\{pagarTxt\} · \$\{brl\(totalFinal\)\}<\/button>/);
});

/* ---------- 14. texto repetido ---------- */
test('carrinho sem "Calcule o frete e pague com Pix"; vitrine sem filtro com título "Todos os produtos" e chip "Tudo"', () => {
  assert.doesNotMatch(vit, /Calcule o frete e pague com Pix/);
  assert.match(vit, /<h1>\$\{f\.q \? 'Busca' : !f\.cat && !f\.promo && !f\.col \? 'Todos os produtos' : esc\(rotuloSel\(\)\)\}<\/h1>/);
  assert.match(vit, /const cats = \[\{ id: '', nome: 'Tudo' \}/);
});

/* ---------- 15. rodapé: nome da loja + CNPJ ---------- */
test('rodapé: "B13 Multimarcas · CNPJ ..." sem a razão social; razão social só na política de privacidade', () => {
  const h = rodapeHtml({ ...LOJA_PADRAO, nome: 'B13 Multimarcas' });
  assert.match(h, /B13 Multimarcas · CNPJ 49\.092\.467\/0001-06/);
  assert.doesNotMatch(h, /Razão social|JOAO VICTOR/);
  assert.match(rodapeHtml({ cnpj: '1' }), /B13 Multimarcas · CNPJ 1/, 'sem nome na config: B13 Multimarcas');
  assert.match(rodapeHtml({ nome: 'Loja <X>', cnpj: '1' }), /Loja &lt;X&gt; · CNPJ 1/, 'nome passa pelo escape');
  assert.doesNotMatch(rodapeHtml({ nome: 'B13', razaoSocial: 'Fulano' }), /rod-dados|Fulano/, 'sem CNPJ: nada de bloco');
  assert.equal(LOJA_PADRAO.razaoSocial, '49.092.467 JOAO VICTOR LIVRAMENTO DA SILVA', 'o dado continua no padrão');
  assert.match(ler('privacidade.html'), /<b>Controlador:<\/b> 49\.092\.467 JOAO VICTOR LIVRAMENTO DA SILVA/);
  assert.doesNotMatch(ler('assets/rodape.js'), /'Razão social'/);
});

/* ---------- 1 e 2. faixa reservada ---------- */
test('index.html: faixa.js logo depois do #avisos (antes da vitrine) e só mexe no que é seguro', () => {
  assert.match(idx, /<div class="avisos" id="avisos" hidden><\/div>\s*<!--[^>]*-->\s*<script src="assets\/faixa\.js\?v=20261210b"><\/script>/);
  assert.ok(idx.indexOf('assets/faixa.js') < idx.indexOf('assets/vitrine.js'));
  const f = ler('assets/faixa.js');
  assert.match(f, /textContent = msgs\[0\]/, 'texto, nunca innerHTML');
  assert.doesNotMatch(f, /innerHTML/);
});
function rodarFaixa(guardado) {
  const filhos = [], classes = new Set(), attrs = {};
  const el = { hidden: true, appendChild: (s) => filhos.push(s), setAttribute: (k, v) => (attrs[k] = v) };
  const doc = { getElementById: (id) => (id === 'avisos' ? el : null), createElement: () => ({}), body: { classList: { add: (c) => classes.add(c) } } };
  const ls = { getItem: () => guardado };
  new Function('document', 'localStorage', ler('assets/faixa.js'))(doc, ls);
  return { el, filhos, classes, attrs };
}
test('faixa.js: com frases guardadas, a faixa nasce visível com a 1ª frase', () => {
  const com = rodarFaixa(JSON.stringify(['Frete grátis <b>', 'Troca em 7 dias']));
  assert.equal(com.el.hidden, false);
  assert.equal(com.filhos.length, 1);
  assert.equal(com.filhos[0].textContent, 'Frete grátis <b>');
  assert.equal(com.filhos[0].className, 'on');
  assert.ok(com.classes.has('com-faixa'));
  assert.equal(com.attrs['aria-hidden'], undefined, 'com texto, o leitor de tela lê');
});
test('faixa.js: 1ª visita (nada guardado) reserva o espaço vazio, sem texto e escondido do leitor de tela', () => {
  const r = rodarFaixa(null);
  assert.equal(r.el.hidden, false, 'faixa visível reservando a altura');
  assert.equal(r.filhos.length, 0, 'sem texto');
  assert.ok(r.classes.has('com-faixa'));
  assert.equal(r.attrs['aria-hidden'], 'true');
});
test('faixa.js: guardado [] (loja sem faixa) ou cópia estragada não reserva nada', () => {
  for (const g of ['[]', '{', '"x"', '[1]', '[""]']) {
    const r = rodarFaixa(g);
    assert.equal(r.el.hidden, true, String(g));
    assert.equal(r.filhos.length, 0);
    assert.ok(!r.classes.has('com-faixa'));
  }
});
test('faixa: altura fixa de 34 px em qualquer largura e texto em 1 linha com reticências', () => {
  assert.match(css, /\.avisos \{[^}]*height: 34px; min-height: 34px; max-height: 34px;/);
  assert.match(css, /\.avisos span \{[^}]*display: block; line-height: 34px;[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/);
  assert.doesNotMatch(css.replace(/^.*?\.avisos span\.on[^\n]*/s, ''), /\.avisos \{[^}]*height/, 'nenhuma media query muda a altura');
});
test('vitrine: guarda as frases em b13-faixa, esconde se a config vier sem faixa e o menu do computador desce com ela', () => {
  const fn = vit.slice(vit.indexOf('function ligarAvisos('), vit.indexOf('// computador: o menu do topo'));
  assert.match(fn, /localStorage\.setItem\('b13-faixa', JSON\.stringify\(msgs\)\);/, 'grava sempre, [] quando não há faixa');
  assert.doesNotMatch(fn, /removeItem\('b13-faixa'\)/, 'não apaga: apagar faria a próxima visita reservar à toa');
  assert.match(fn, /if \(!msgs\.length\) \{ el\.hidden = true; el\.innerHTML = ''; el\.removeAttribute\('aria-hidden'\);/);
  assert.match(fn, /el\.removeAttribute\('aria-hidden'\);[^\n]*\n\s*el\.innerHTML = msgs/, 'com frases, tira o aria-hidden do espaço reservado');
  assert.match(fn, /document\.body\.classList\.toggle\('com-faixa', msgs\.length > 0\)/);
  assert.match(vit, /ligarAvisos\(nova, true\);/, 'config fresca também atualiza a faixa');
  assert.match(vit, /setProperty\('--faixa-y', Math\.max\(0, h - scrollY\) \+ 'px'\)/);
  assert.match(css, /@media \(min-width: 1024px\) \{ body\.com-faixa \.abas \{ top: calc\(16px \+ var\(--faixa-y, 34px\)\); \} \}/);
});

test('vitrine: ligarAvisos grava [] quando a config não tem faixa e esconde o espaço reservado', () => {
  const src = vit.slice(vit.indexOf('function ligarAvisos('), vit.indexOf('// computador: o menu do topo'));
  const rodar = (cfg) => {
    const salvo = {}, classes = new Set(['com-faixa']), attrs = { 'aria-hidden': 'true' };
    const el = { hidden: false, innerHTML: '', children: [], removeAttribute: (k) => delete attrs[k] };
    const ls = { setItem: (k, v) => (salvo[k] = v), removeItem: (k) => delete salvo[k] };
    const document = { body: { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } } };
    const msgsFaixa = (c) => (c?.vendas?.faixa?.ativo ? c.vendas.faixa.msgs : []);
    new Function('msgsFaixa', '$', 'esc', 'posFaixa', 'localStorage', 'document', 'loja', 'setInterval', 'clearInterval', src + '; ligarAvisos(loja);')(
      msgsFaixa, () => el, esc, () => {}, ls, document, cfg, () => 0, () => {});
    return { salvo, el, classes, attrs };
  };
  const sem = rodar({ vendas: {} });
  assert.equal(sem.salvo['b13-faixa'], '[]');
  assert.equal(sem.el.hidden, true);
  assert.ok(!sem.classes.has('com-faixa'));
  const com = rodar({ vendas: { faixa: { ativo: true, msgs: ['Frete grátis'] } } });
  assert.equal(com.salvo['b13-faixa'], '["Frete grátis"]');
  assert.equal(com.el.hidden, false);
  assert.match(com.el.innerHTML, /Frete grátis/);
  assert.equal(com.attrs['aria-hidden'], undefined);
});

/* ---------- 4. banner ---------- */
test('banner: busca logo que a config chega (antes de esperar o catálogo), cópia por fotoId e img com prioridade', () => {
  const iConfig = vit.indexOf('const pConfig = api.config(');
  const iBusca = vit.indexOf('pConfig.then((c) => { esq?.config(c?.vendas?.banner); buscarBanner(bannerDe(c)); })');
  const iAwait = vit.indexOf('const [loja, catalogo] = await Promise.all([');
  assert.ok(iConfig > 0 && iConfig < iBusca && iBusca < iAwait, 'a foto sai antes de esperar os produtos');
  assert.ok(vit.indexOf('let fotoBanner = null;') < iConfig, 'estado do banner declarado antes do await (sem TDZ)');
  assert.match(vit, /const BANNER_KEY = 'b13-banner-v1'/);
  assert.match(vit, /b && b\.id === id && typeof b\.src === 'string' \? b\.src : ''/);
  assert.match(vit, /src\.length <= BANNER_MAX\) localStorage\.setItem\(BANNER_KEY, JSON\.stringify\(\{ id, src \}\)\)/);
  assert.match(vit, /if \(!b\) \{ guardarBanner\(\);/, 'banner desligado apaga a cópia');
  assert.match(vit, /buscarBanner\(bannerDe\(nova\), false\);/, 'banner trocado no painel: baixa para a próxima abertura');
  assert.match(vit, /<img class="banner-img" src="\$\{esc\(fotoBanner \|\| esq\?\.pintado\(BANNER\.fotoId\) \|\| ''\)\}" alt="" fetchpriority="high" decoding="async">/);
  assert.match(css, /\.slide \{[^}]*aspect-ratio: 5 \/ 4\.6/, 'espaço do slide reservado (sem CLS)');
  assert.doesNotMatch(vit, /assets\/banner|banner\.(jpg|png|webp)/, 'nenhum banner fixo no repositório');
});

/* ---------- 16. cache ---------- */
test('cache: versão 20261210b em todos os HTML e JS que usam ?v=', () => {
  const arqs = ['index.html', 'admin.html', 'privacidade.html', 'assets/admin.js', 'assets/capas.js', 'assets/data.js', 'assets/privacidade.js', 'assets/rastreio.js', 'assets/rodape.js', 'assets/servidor.js', 'assets/turnstile.js', 'assets/vitrine.js'];
  for (const f of arqs) {
    const vs = [...ler(f).matchAll(/\?v=(\w+)/g)].map((m) => m[1]);
    assert.ok(vs.length, f);
    assert.deepEqual([...new Set(vs)], ['20261210b'], f);
  }
});

/* ---------- 360 px: card da grade encolhe ---------- */
test('grade e trilhos: card com min-width 0 (a linha de parcelas não alarga a coluna em 360 px)', () => {
  assert.match(css, /\.grid > \.card, \.trilho > \.card, \.rel > \.card \{ min-width: 0; \}/);
});
