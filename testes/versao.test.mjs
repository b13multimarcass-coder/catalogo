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

/* ---------- 2. painel: cadastro do produto e movimentação manual ---------- */
const { readFileSync } = await import('node:fs');
const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const adm = ler('assets/admin.js');
// liga/desliga de versão do editor (trecho real do admin.js, com e, toast e confirm falsos)
const trechoModelos = adm.slice(adm.indexOf('function ligarModelo(m)'), adm.indexOf('\n  pg.innerHTML = html();'));
const editorFalso = (e, confirma = true) => {
  const avisos = [], perguntas = [];
  const f = new Function('e', 'toast', 'confirm', `${trechoModelos}; return { ligarModelo, desligarModelo };`)(e, (t) => avisos.push(t), (t) => { perguntas.push(t); return confirma; });
  return { ...f, avisos, perguntas };
};

test('editor: ligar a 1ª versão leva os tamanhos sem versão para ela (com aviso)', () => {
  const e = { modelos: [], variacoes: [{ tam: '39', qtd: 1 }, { tam: '40', qtd: 2 }] };
  const ed = editorFalso(e);
  ed.ligarModelo('Futsal');
  assert.deepEqual(e.modelos, ['Futsal']);
  assert.ok(e.variacoes.every((v) => v.modelo === 'Futsal'));
  assert.match(ed.avisos[0], /passaram para a versão Futsal/);
  ed.ligarModelo('Society');
  assert.deepEqual(e.modelos, ['Futsal', 'Society'], 'ordem em que o lojista marcou');
  assert.ok(e.variacoes.every((v) => v.modelo === 'Futsal'), 'a 2ª versão começa vazia');
});
test('editor: desligar versão com estoque pergunta antes e tira os tamanhos dela; recusar não muda nada', () => {
  const base = () => ({ modelos: ['Futsal', 'Society'], variacoes: [{ tam: '40', qtd: 2, modelo: 'Futsal' }, { tam: '40', qtd: 1, modelo: 'Society' }] });
  let e = base();
  const nao = editorFalso(e, false);
  assert.equal(nao.desligarModelo('Society'), false);
  assert.deepEqual(e, base(), 'recusou: nada mudou');
  assert.match(nao.perguntas[0], /Desligar a versão Society\?/);
  e = base();
  const sim = editorFalso(e, true);
  assert.equal(sim.desligarModelo('Society'), true);
  assert.deepEqual(e.modelos, ['Futsal']);
  assert.deepEqual(e.variacoes, [{ tam: '40', qtd: 2, modelo: 'Futsal' }]);
  // sem estoque: não pergunta
  e = { modelos: ['Futsal', 'Campo'], variacoes: [{ tam: '40', qtd: 0, modelo: 'Campo' }] };
  const sem = editorFalso(e);
  sem.desligarModelo('Campo');
  assert.equal(sem.perguntas.length, 0);
  assert.deepEqual(e.variacoes, []);
});
test('editor: desligar a última versão deixa os tamanhos dela sem versão', () => {
  const e = { modelos: ['Society'], variacoes: [{ tam: '40', qtd: 3, modelo: 'Society' }] };
  const ed = editorFalso(e);
  assert.equal(ed.desligarModelo('Society'), true);
  assert.deepEqual(e.modelos, []);
  assert.deepEqual(e.variacoes, [{ tam: '40', qtd: 3 }]);
  assert.equal(ed.perguntas.length, 0, 'o estoque continua: não precisa perguntar');
});
test('editor: bloco "Versões (opcional)" acima de "Tamanhos e estoque", padrão da chuteira e "+ Outra" (até 20 letras, sem repetir)', () => {
  const ed = adm.slice(adm.indexOf('async function editor('), adm.indexOf('function fecharAnimado(pg, depois)'));
  assert.ok(ed.indexOf('<span>Versões <small class="muted">(opcional)</small></span>') > 0);
  assert.ok(ed.indexOf('id="eModelos"') < ed.indexOf('<span>Tamanhos e estoque</span>'), 'versões vêm antes dos tamanhos');
  assert.match(ed, /const padrao = MODELOS_PADRAO\[e\.categoria\] \|\| \[\]/);
  assert.match(ed, /data-tmod="\$\{esc\(m\)\}" aria-pressed="\$\{on\}"/);
  assert.match(ed, /<button class="chip" data-outra>\+ Outra<\/button>/);
  assert.match(ed, /m\.length > MAX_MODELO/);
  assert.match(ed, /Essa versão já existe/);
  assert.equal(data.MAX_MODELO, 20);
  // um grupo por versão, com título escapado, stepper e chips "+ tamanho" do grupo
  assert.match(ed, /<div class="var-g"><div class="var-gt"><b>\$\{esc\(m\)\}<\/b>/);
  assert.match(ed, /data-mod="\$\{esc\(mod\)\}"/);
  assert.match(ed, /e\.variacoes\.push\(\{ tam: t, qtd: 1, \.\.\.\(mod \? \{ modelo: mod \} : \{\}\) \}\)/);
  // trocar a categoria limpa tamanhos e versões
  assert.match(ed, /if \(e\.categoria !== d\.cat\) \{ e\.variacoes = \[\]; e\.modelos = \[\]; \}/);
  // salvar: modelos (ou []) e variações com modelo; sem versão grava como sempre
  assert.match(ed, /modelos: \[\.\.\.e\.modelos\],/);
  assert.match(ed, /e\.variacoes\.filter\(\(v\) => e\.modelos\.includes\(v\.modelo\)\)\.map\(\(v\) => \(\{ tam: v\.tam, qtd: v\.qtd, modelo: v\.modelo \}\)\)/);
  // "Cadastrar outro parecido" copia versões e variações com a versão
  assert.match(ed, /modelos: modelosCopia\(base\), variacoes: base\.variacoes\.map\(\(v\) => \(\{ tam: v\.tam, qtd: Math\.max\(1, v\.qtd\), \.\.\.\(v\.modelo \? \{ modelo: v\.modelo \} : \{\}\) \}\)\)/);
});
test('editor: grupos cabem em 360 px (linha encolhe o texto, nada de largura fixa grande)', () => {
  const c = ler('assets/admin.css');
  assert.match(c, /\.var-g \{[^}]*min-width: 0/);
  assert.match(c, /\.var-g \.var \.st \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
  // 360 - 2x16 (página) - 2x10 (grupo) - 2 (borda) = 306; tamanho 56 + stepper 122 + remover 36 + 3 espaços de 6 = 232
  assert.ok(306 - (56 + 122 + 36 + 18) >= 70, 'sobra espaço para "Última peça"');
});
test('lista de produtos mostra as versões no subtítulo; movimentação manual escolhe a versão antes do tamanho', () => {
  assert.match(adm, /\$\{modelosDe\(p\)\.length \? `\$\{esc\(modelosDe\(p\)\.join\(' · '\)\)\} · ` : ''\}\$\{totalEstoque\(p\)\} em estoque/);
  const f = adm.slice(adm.indexOf('function formMov('), adm.indexOf('/* ---------- recursos de venda'));
  assert.ok(f.indexOf('<span>Versão</span>') > 0 && f.indexOf('<span>Versão</span>') < f.indexOf('<span>Tamanho</span>'));
  assert.match(f, /Escolha a versão para ver os tamanhos/);
  assert.match(f, /tam: st\.tam, \.\.\.\(modelo \? \{ modelo \} : \{\}\), tipo: st\.tipo/);
  assert.match(f, /const v = varDe\(p, st\.tam, modelo\)/);
  assert.doesNotMatch(f, /x\.tam === st\.tam/, 'nada procura só pelo tamanho');
  // histórico e desfazer mostram a versão (desfazer usa a movimentação gravada, que tem modelo)
  assert.match(adm, /\$\{titulo\} · \$\{m\.modelo \? `\$\{esc\(m\.modelo\)\} ` : ''\}\$\{esc\(m\.tam\)\}/);
  assert.match(adm, /Desfazer \$\{tipo\} de \$\{m\.qtd\}x \$\{m\.nome\} \(\$\{m\.modelo \?/);
});
/* ---------- 3. vitrine: página do produto, card e filtro ---------- */
const vit = ler('assets/vitrine.js');
const pagina = vit.slice(vit.indexOf('async function abrirProduto('), vit.indexOf('// depois de pôr na sacola'));
test('card: linha pequena só com as versões que têm estoque; produto sem versão não muda', () => {
  const fonte = vit.slice(vit.indexOf('function precoCard'), vit.indexOf('// coração do cartão'));
  const card = new Function('precoAtual', 'emPromo', 'brl', 'PARC_SEM_JUROS', 'pixPct', 'noPix', 'tem', 'esgotado', 'esc', 'extrasCard', 'tagDe', 'selosCard', 'capaImg',
    `${fonte}; return card;`)((p) => p.preco, () => false, String, 3, () => 0, (x) => x, () => false, () => false, data.esc, () => '', () => '', () => '', () => '<img>');
  const c = card({ id: 'c1', nome: 'Chuteira', preco: 300, modelos: ['Futsal', 'Society', 'Campo', '<b>'], variacoes: [{ tam: '40', qtd: 1, modelo: 'Futsal' }, { tam: '40', qtd: 0, modelo: 'Society' }, { tam: '41', qtd: 2, modelo: 'Campo' }, { tam: '41', qtd: 2, modelo: '<b>' }] });
  assert.match(c, /<div class="vers-c">Futsal · Campo · &lt;b&gt;<\/div>/, 'sem Society (zerada) e com escape');
  assert.ok(c.indexOf('class="nome"') < c.indexOf('vers-c') && c.indexOf('vers-c') < c.indexOf('class="preco"'));
  const antigo = card({ id: 'p1', nome: 'Camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 1 }] });
  assert.doesNotMatch(antigo, /vers-c/);
  assert.doesNotMatch(card({ id: 'c2', nome: 'X', preco: 1, esgotadoManual: true, modelos: ['Futsal'], variacoes: [{ tam: '40', qtd: 3, modelo: 'Futsal' }] }), /vers-c/);
});
test('produto sem versão: botão de tamanho com o mesmo HTML de antes', () => {
  const linha = pagina.match(/const botaoTam = .*;/)[0];
  // rodada 6: sem o ponto vermelho (.ult) nos tamanhos; o aviso "Só N no tamanho X" continua
  const antigo = (p) => p.variacoes.map((v) => `<button class="tam" data-t="${data.esc(v.tam)}" aria-pressed="false" ${v.qtd <= 0 || p.esgotadoManual ? 'disabled' : ''}>${data.esc(v.tam)}</button>`).join('');
  for (const escassez of [true, false]) for (const p of [camisa, { ...camisa, esgotadoManual: true }, { variacoes: [{ tam: '<x>', qtd: 2 }, { tam: 'G', qtd: 0 }] }]) {
    // tam '' = nenhum tamanho marcado (com tamanho único marcado, o botão dele ganha on/aria-pressed: testes/rodada6)
    const novo = new Function('esc', 'escassez', 'p', 'tam', 'enc', `${linha}; return p.variacoes.map(botaoTam).join('');`)(data.esc, escassez, p, '', false);
    assert.equal(novo, antigo(p, escassez));
  }
  assert.match(pagina, /const tamsHtml = \(\) => \(!comMod \? p\.variacoes\.map\(botaoTam\)\.join\(''\)/, 'sem versão: todos os tamanhos, como hoje');
  assert.match(pagina, /\$\{comMod \? `<div class="sec-t">/, 'seção de versões só quando tem versão');
});
test('página: "Escolha a versão" antes do tamanho, botões com aria-pressed, esgotada desabilitada, uma só com estoque já vem marcada', () => {
  assert.ok(pagina.indexOf("'Escolha a versão'}</span></div>") > 0);
  assert.ok(pagina.indexOf('id="mods"') < pagina.indexOf("'Escolha o tamanho'}</span>"), 'versão vem antes do tamanho');
  assert.match(pagina, /class="tam mod \$\{m === modelo \? 'on' : ''\}" data-m="\$\{esc\(m\)\}" aria-pressed="\$\{m === modelo\}" \$\{temEstMod\(m\) \? '' : 'disabled'\}>\$\{esc\(m\)\}\$\{temEstMod\(m\) \? '' : '<small>Esgotado<\/small>'\}/);
  assert.match(pagina, /let modelo = comEst\.length === 1 \? comEst\[0\] : '';/);
  assert.match(pagina, /Escolha a versão para ver os tamanhos/);
  assert.match(pagina, /p\.variacoes\.filter\(\(v\) => v\.modelo === modelo\)\.map\(botaoTam\)/);
  // trocar de versão limpa o tamanho que não existe/acabou
  assert.match(pagina, /if \(tam && estoqueDe\(p, tam, modelo\) <= 0\) tam = '';/);
  // estoque e "Só N" por versão + tamanho
  assert.match(pagina, /const q = tam \? estoqueDe\(p, tam, modelo\) : 0;/);
  // barra fixa: "Escolha a versão" → "Society · Tamanho 40"
  assert.match(pagina, /if \(comMod\) pt\.textContent = !modelo \? 'Escolha a versão' : tam \? `\$\{modelo\} · Tamanho \$\{tam\}`/);
  const c = ler('assets/vitrine.css');
  assert.match(c, /\.tam\.mod \{ height: auto; min-height: 48px;/);
  assert.match(c, /body\.r-pagina \.tam\.mod \{ height: auto; min-height: 54px; \}/);
});
test('adicionar/comprar sem versão: toast "Escolha a versão", realce e rolagem até as versões; sacola por versão', () => {
  const add = pagina.slice(pagina.indexOf('const adicionar = (daBarra = false) =>'), pagina.indexOf('const btnSacola'));
  const iMod = add.indexOf("toast('Escolha a versão')"), iTam = add.indexOf("toast('Escolha o tamanho')");
  assert.ok(iMod > 0 && iMod < iTam, 'versão é cobrada antes do tamanho');
  assert.match(add, /modsEl\.classList\.add\(daBarra \? 'realce' : 'pisca'\)/);
  assert.match(add, /if \(daBarra\) modsEl\.scrollIntoView\(\{ behavior: 'smooth', block: 'center' \}\)/);
  assert.match(add, /const mesmo = \(i\) => i\.id === p\.id && mesmaVar\(i, tam, mod\) && JSON\.stringify\(i\.pers \|\| null\) === JSON\.stringify\(pers\)/);
  assert.match(add, /if \(noCarrinho >= estoqueDe\(p, tam, mod\)\)/);
  assert.match(add, /sacola\.push\(\{ id: p\.id, tam, \.\.\.\(mod \? \{ modelo: mod \} : \{\}\), qtd: 1, \.\.\.\(pers \? \{ pers \} : \{\}\) \}\)/);
});
test('filtro: "Versão" da chuteira na folha de filtros, com estoque na versão (e no tamanho marcado)', () => {
  assert.match(vit, /grupo\(versoes\.length \? 'Versão da chuteira' : 'Versão', modelos, f\.modelos, 'mod'\)/);
  assert.match(vit, /else if \(b\.dataset\.mod\) toggle\(f\.modelos, b\.dataset\.mod\)/);
  assert.match(vit, /f\.modelos\.size && !p\.variacoes\.some\(\(v\) => f\.modelos\.has\(v\.modelo\) && v\.qtd > 0 && !p\.esgotadoManual && \(ignorar === 'tam' \|\| !f\.tams\.size \|\| f\.tams\.has\(v\.tam\)\)\)/);
  assert.match(vit, /f\.versoes\.clear\(\); f\.modelos\.clear\(\); \};/, 'zerar filtros limpa a versão');
  // filtro por tamanho continua: qualquer versão com estoque no tamanho
  assert.match(vit, /f\.tams\.size && !p\.variacoes\.some\(\(v\) => f\.tams\.has\(v\.tam\) && v\.qtd > 0 && !p\.esgotadoManual\)/);
});

/* ---------- 4. sacola, checkout, WhatsApp e pedido do cliente ---------- */
test('carrinho, "Adicionado", pedido pago e WhatsApp mostram a versão; sem versão como hoje', () => {
  assert.match(vit, /<div class="sb">\$\{esc\(rotuloVar\(i\.tam, i\.modelo\)\)\}/, 'carrinho');
  assert.match(vit, /<b>\$\{esc\(p\.nome\)\}<\/b><small>\$\{esc\(rotuloVar\(i\.tam, i\.modelo\)\)\}/, 'adicionado');
  assert.match(vit, /<small>\$\{esc\(i\.modelo \? rotuloVar\(i\.tam, i\.modelo\) : i\.tam\)\}<\/small>/, 'mini-resumo do pedido pago');
  assert.match(vit, /\\n\$\{i\.modelo \? `Versão: \$\{i\.modelo\}\\n` : ''\}Tamanho: \$\{i\.tam\}/, 'pedido pelo WhatsApp');
  assert.match(vit, /const max = estoqueDe\(p, i\.tam, i\.modelo\);/, 'limite do + no carrinho por versão');
});
test('frete, limpeza da sacola depois do pagamento e #volta/ levam a versão (links antigos continuam)', () => {
  assert.match(vit, /`\$\{i\.id\}~\$\{i\.tam\}~\$\{i\.qtd\}~\$\{i\.pers \? 1 : 0\}~\$\{i\.modelo \|\| ''\}`/);
  assert.match(vit, /i\.id \+ '\|' \+ i\.tam \+ '\|' \+ \(i\.modelo \|\| ''\)/);
  // trecho real do #volta/ com produtos falsos
  const ini = vit.indexOf("    vm[1].split(',').forEach((x) => {"), fim = vit.indexOf('    if (n) salvarSacola();');
  const volta = new Function('porId', 'modelosDe', 'estoqueDe', 'mesmaVar', 'sacola', 'vm', `let n = 0;\n${vit.slice(ini, fim)}; return n;`);
  const prods = { c1: { id: 'c1', ...chuteira }, p1: { id: 'p1', ...camisa } };
  const sacola = [];
  const n = volta((id) => prods[id], modelosDe, estoqueDe, mesmaVar, sacola, [null, 'c1~40~9~Society,c1~40~1,c1~40~1~Campo,p1~M~1,c1~41~1~Society']);
  assert.equal(n, 2);
  assert.deepEqual(sacola, [{ id: 'c1', tam: '40', modelo: 'Society', qtd: 5 }, { id: 'p1', tam: 'M', qtd: 1 }], 'sem versão / versão que não existe / esgotado ficam de fora');
});
test('o que vai para o servidor leva a versão (demonstração: pedido e baixa na versão certa)', async () => {
  const api = await data.abrir();
  const id = await api.salvarProduto({ dados: structuredClone(chuteira), custo: 100, fotos: [] });
  const { criar } = await import('../assets/servidor.js');
  const srv = criar(api, { ...(await api.config()), retirada: true }, await api.produtos());
  assert.equal(srv.real, false);
  const r = await srv.pagar({ itens: [{ id, tam: '40', modelo: 'Society', qtd: 2 }], cep: '45830432', freteId: 'retirada', metodo: 'cartao', cliente: { nome: 'Fulano', telefone: '73999999999' }, endereco: null });
  const ped = (await api.pedidos()).find((x) => x.id === r.pedido);
  assert.equal(ped.itens[0].modelo, 'Society');
  const c = await srv.confirmar({ pedido: r.pedido, transaction_nsu: 'DEMO1', capture_method: 'credit_card' });
  assert.equal(c.pago, true);
  assert.equal(c.itens[0].modelo, 'Society');
  const p = (await api.produtos()).find((x) => x.id === id);
  assert.equal(estoqueDe(p, '40', 'Society'), 3, 'baixou só na Society');
  assert.equal(estoqueDe(p, '40', 'Futsal'), 2);
  assert.match(vit, /itens: sacola, cep: ck\.cep/, 'o checkout manda a sacola (com modelo) para o servidor');
  assert.match(ler('assets/rastreio.js'), /\.\.\.\(i\.modelo \? \{ modelo: String\(i\.modelo\)\.slice\(0, 20\) \} : \{\}\)/, 'ficha do visitante guarda a versão (texto curto)');
});

/* ---------- 5. Worker (Firestore, InfinitePay e Melhor Envio FALSOS: nada sai do computador) ---------- */
const { comBanco, chamar, pedido: pedidoBase } = await import('./apoio.mjs');
const prodChuteira = () => structuredClone({ ...chuteira, vendidos: 0 });
const corpo = (itens, x = {}) => ({ itens, cep: '45830432', freteId: 'retirada', metodo: 'cartao', cliente: { nome: 'Fulano', telefone: '73999999999' }, ...x });
const semear = (db) => { db.por('config/loja', { retirada: true }); db.por('produtos/c1', prodChuteira()); db.por('produtos/p1', { ...camisa, vendidos: 0 }); db.por('priv/c1', { custo: 120 }); };

test('worker: pagar chuteira com versão grava a versão no pedido e no link; pagamento baixa só a versão certa', () => comBanco(async (db) => {
  semear(db);
  const r = await chamar('/pagar', corpo([{ id: 'c1', tam: '40', modelo: 'Society', qtd: 2 }]));
  const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  const ped = db.ler(`pedidos/${d.pedido}`);
  assert.equal(ped.itens[0].modelo, 'Society');
  assert.equal(ped.itens[0].tam, '40');
  assert.match(db.links[0].corpo.items[0].description, /^Chuteira Pro Touch \(Society, 40\)/, 'descrição da InfinitePay com a versão');
  const c = await (await chamar('/confirmar', { pedido: d.pedido, transaction_nsu: 't1', slug: 's1' })).json();
  assert.equal(c.status, 'pago');
  assert.equal(c.itens[0].modelo, 'Society', 'o cliente vê a versão no pedido pago');
  const p = db.ler('produtos/c1');
  assert.equal(estoqueDe(p, '40', 'Society'), 3);
  assert.equal(estoqueDe(p, '40', 'Futsal'), 2, 'a outra versão do mesmo tamanho não mexe');
  assert.equal(p.vendidos, 2);
  const movs = [...db.docs.keys()].filter((k) => k.startsWith('movimentos/')).map((k) => db.ler(k));
  assert.equal(movs.length, 1);
  assert.deepEqual([movs[0].tam, movs[0].modelo, movs[0].tipo, movs[0].qtd, movs[0].custo], ['40', 'Society', 'venda', 2, 120]);
}));
test('worker: sem versão num produto que exige, ou com versão que não existe: recusa e não cria pedido', () => comBanco(async (db) => {
  semear(db);
  for (const [item, frase] of [[{ id: 'c1', tam: '40', qtd: 1 }, /Escolha a versão de Chuteira Pro Touch/], [{ id: 'c1', tam: '40', modelo: 'Campo', qtd: 1 }, /versão Campo de Chuteira Pro Touch não existe/], [{ id: 'c1', tam: '40', modelo: '', qtd: 1 }, /Escolha a versão/]]) {
    const r = await chamar('/pagar', corpo([item]));
    assert.equal(r.status, 400);
    assert.match((await r.json()).erro, frase);
  }
  // /frete também confere
  const f = await chamar('/frete', { cep: '45830432', itens: [{ id: 'c1', tam: '40', qtd: 1 }] });
  assert.equal(f.status, 400);
  assert.equal([...db.docs.keys()].filter((k) => k.startsWith('pedidos/')).length, 0);
}));
test('worker: estoque somado por versão + tamanho (Futsal não soma com Society)', () => comBanco(async (db) => {
  semear(db);
  const r = await chamar('/pagar', corpo([{ id: 'c1', tam: '40', modelo: 'Futsal', qtd: 1 }, { id: 'c1', tam: '40', modelo: 'Futsal', qtd: 2 }]));
  assert.equal(r.status, 400);
  assert.match((await r.json()).erro, /Chuteira Pro Touch \(Futsal, 40\) tem só 2 em estoque/);
  const ok = await chamar('/pagar', corpo([{ id: 'c1', tam: '40', modelo: 'Futsal', qtd: 2 }, { id: 'c1', tam: '40', modelo: 'Society', qtd: 5 }]));
  assert.equal(ok.status, 200, 'cada versão tem o seu estoque');
}));
test('worker: produto antigo sem versão igual a hoje (pedido sem modelo; versão preenchida é recusada)', () => comBanco(async (db) => {
  semear(db);
  const r = await chamar('/pagar', corpo([{ id: 'p1', tam: 'M', qtd: 1 }]));
  const d = await r.json();
  assert.equal(r.status, 200, JSON.stringify(d));
  const ped = db.ler(`pedidos/${d.pedido}`);
  assert.equal('modelo' in ped.itens[0], false);
  assert.match(db.links[0].corpo.items[0].description, /^Camisa X \(M\)$/);
  await chamar('/confirmar', { pedido: d.pedido, transaction_nsu: 't', slug: 's' });
  assert.equal(estoqueDe(db.ler('produtos/p1'), 'M'), 2);
  const mov = [...db.docs.keys()].filter((k) => k.startsWith('movimentos/')).map((k) => db.ler(k))[0];
  assert.equal('modelo' in mov, false);
  const rec = await chamar('/pagar', corpo([{ id: 'p1', tam: 'M', modelo: 'Society', qtd: 1 }]));
  assert.equal(rec.status, 400);
  assert.match((await rec.json()).erro, /não tem mais versões/);
}));
test('worker: cotação no Melhor Envio com id por versão e etiqueta com a versão no nome do produto', () => comBanco(async (db) => {
  semear(db);
  db.por('config/loja', { retirada: true, cepOrigem: '45830000' });
  db.meResposta = (caminho) => {
    if (caminho === '/shipment/calculate') return Response.json([{ id: 1, name: 'PAC', custom_price: 20, custom_delivery_time: 5, company: { name: 'Correios' }, packages: [{ dimensions: { height: 10, width: 20, length: 30 }, weight: 1 }] }]);
    if (caminho === '/cart') return Response.json({ id: 'cart1' });
    if (caminho === '/shipment/checkout') return Response.json({ purchase: { total: 20, protocol: 'P' } });
    if (caminho === '/shipment/generate') return Response.json({});
    if (caminho === '/shipment/print') return Response.json({ url: 'https://melhorenvio.com.br/x.pdf' });
    return Response.json({ tracking: 'AA123' });
  };
  const ME = { env: { MELHOR_ENVIO_TOKEN: 'me', FIREBASE_API_KEY: 'k' } };
  const f = await chamar('/frete', { cep: '45830432', itens: [{ id: 'c1', tam: '40', modelo: 'Society', qtd: 1 }, { id: 'p1', tam: 'M', qtd: 1 }] }, ME);
  assert.equal(f.status, 200);
  assert.deepEqual(db.me[0].corpo.products.map((x) => x.id), ['c1-Society-40', 'p1-M']);
  // etiqueta de um pedido pago com a chuteira Society
  db.por('admins/uid-loja', { ok: true });
  db.por('interno/remetente', { nome: 'B13', documento: '12345678909', rua: 'Rua A', numero: '1', cidade: 'Eunápolis', uf: 'BA', cep: '45830000' });
  db.por('pedidos/E', { ...pedidoBase('E'), status: 'pago', itens: [{ id: 'c1', nome: 'Chuteira Pro Touch', tam: '40', modelo: 'Society', qtd: 1, preco: 300 }], frete: { id: 'me-1', tipo: 'transportadora', servicoId: 1, nome: 'PAC', empresa: 'Correios', preco: 20 }, endereco: { cep: '45830432', rua: 'Rua B', numero: '2', bairro: 'Centro', cidade: 'Eunápolis', uf: 'BA' } });
  const r = await chamar('/etiqueta', { pedido: 'E' }, { ...ME, headers: { Authorization: 'Bearer tk-admin' } });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const cart = db.me.find((x) => x.caminho === '/cart');
  assert.equal(cart.corpo.products[0].name, 'Chuteira Pro Touch (Society, 40)');
  assert.equal(db.me.filter((x) => x.caminho === '/shipment/calculate').at(-1).corpo.products[0].id, 'c1-Society-40');
}));
test('worker: mesmaVar e modelosDe iguais aos do site', async () => {
  const w = ler('servidor/worker.js');
  const fonte = (s, nome) => s.match(new RegExp(`(?:export )?const ${nome} = [^\\n]+`))[0].replace(/^export /, '');
  for (const nome of ['mesmaVar', 'modelosDe']) assert.equal(fonte(w, nome), fonte(ler('assets/data.js'), nome), nome);
  assert.match(w, /async function baixarEstoque\(env, produtoId, tam, modelo, qtd\)/);
  assert.match(w, /await baixarEstoque\(env, i\.id, i\.tam, i\.modelo, i\.qtd\)/);
});

/* ---------- 6. painel: pedidos e recuperação de carrinho ---------- */
test('ficha do visitante: versão vira texto curto (20) e passa pelo sanitizador; sem versão não ganha campo', () => {
  const adm2 = ler('assets/admin.js');
  const trecho = adm2.slice(adm2.indexOf('const txtCurto = '), adm2.indexOf('const limparLead'));
  const limpar = new Function('soDigitos', `${trecho}; return limparVisitante;`)(data.soDigitos);
  const r = limpar({ sacola: [{ id: 'c1', nome: 'Chuteira', tam: '40', modelo: 'Society' + 'x'.repeat(40), qtd: 1, preco: 300 }, { id: 'p1', tam: 'M', qtd: 1 }, { id: 'c2', tam: '41', modelo: { mal: 1 }, qtd: 1 }] });
  assert.equal(r.sacola[0].modelo, ('Society' + 'x'.repeat(40)).slice(0, 20));
  assert.equal('modelo' in r.sacola[1], false);
  assert.equal(r.sacola[2].modelo, '', 'objeto no lugar do texto vira vazio');
});
test('pedido, lista de pedidos, estoque zerado e recuperação mostram a versão; link #volta leva a versão como 4º campo', () => {
  const a = ler('assets/admin.js');
  assert.match(a, /<div class="s">\$\{esc\(rotuloVar\(i\.tam, i\.modelo\)\)\} · /, 'detalhe do pedido');
  assert.match(a, /\$\{versoesPed\(p\) \? ` · \$\{esc\(versoesPed\(p\)\)\}` : ''\}/, 'lista de pedidos');
  const versoesPed = new Function(`${a.match(/const versoesPed = [^\n]+/)[0]}; return versoesPed;`)();
  assert.equal(versoesPed({ itens: [{ tam: '40', modelo: 'Society' }, { tam: 'M' }] }), 'Society 40');
  assert.equal(versoesPed({ itens: [{ tam: 'M' }] }), '');
  assert.match(a, /\.map\(\(v\) => \(v\.modelo \? `\$\{v\.modelo\} \$\{v\.tam\}` : v\.tam\)\)/, 'aviso de tamanho zerado com a versão');
  assert.match(a, /\[i\.id, i\.tam, i\.qtd, \.\.\.\(i\.modelo \? \[i\.modelo\] : \[\]\)\]\.map\(\(x\) => encodeURIComponent\(x\)\)\.join\('~'\)/);
  assert.match(a, /\(\$\{i\.modelo \? `\$\{i\.modelo\}, ` : ''\}\$\{i\.tam\}\)/, 'linha do cliente para recuperar');
});

/* ---------- 7. demonstração e emulador ---------- */
test('demonstração: "Chuteira Pro Touch" com Futsal e Society (estoques diferentes) e histórico que fecha por versão', async () => {
  const { seedDemo, pedidosDemo } = await import('../assets/seed.js');
  const s = seedDemo({});
  const ps = Object.values(s.produtos);
  const pro = ps.find((p) => p.nome === 'Chuteira Pro Touch');
  assert.deepEqual(pro.modelos, ['Futsal', 'Society']);
  assert.ok(pro.variacoes.every((v) => ['Futsal', 'Society'].includes(v.modelo)));
  const tot = (m) => pro.variacoes.filter((v) => v.modelo === m).reduce((t, v) => t + v.qtd, 0);
  assert.notEqual(tot('Futsal'), tot('Society'), 'estoques diferentes por versão');
  assert.equal(estoqueDe(pro, '40', 'Society'), 3);
  assert.equal(estoqueDe(pro, '40', 'Futsal'), 1);
  // entradas - vendas = estoque, em cada versão + tamanho
  for (const v of pro.variacoes) {
    const ms = s.movimentos.filter((m) => m.produtoId === pro.id && mesmaVar(m, v.tam, v.modelo));
    assert.equal(ms.reduce((t, m) => t + (m.tipo === 'entrada' ? m.qtd : -m.qtd), 0), v.qtd, `${v.modelo} ${v.tam}`);
  }
  // os outros exemplos continuam iguais (sem versão)
  const fla = ps.find((p) => p.nome === 'Camisa Flamengo I 25/26');
  assert.deepEqual(fla.variacoes, [{ tam: 'P', qtd: 2 }, { tam: 'M', qtd: 6 }, { tam: 'G', qtd: 5 }, { tam: 'GG', qtd: 3 }, { tam: 'XG', qtd: 1 }]);
  assert.equal(ps.filter((p) => p.modelos).length, 1);
  assert.equal(ps.indexOf(pro), ps.length - 1, 'fica no fim (os índices dos exemplos antigos não mudam)');
  assert.ok(pedidosDemo(s).length === 2);
});
test('emulador: a chuteira com versões entra além dos produtos antigos (que continuam sem versão)', () => {
  const e = ler('testes/emulador-semear.mjs');
  assert.match(e, /const modelos = Object\.values\(s\.produtos\)\.filter\(\(p\) => !p\.modelos\?\.length\);/);
  assert.match(e, /const id = 'p' \+ String\(N \+ 1\)\.padStart\(3, '0'\)/);
  assert.match(ler('README.md'), /Versões da chuteira[^\n]*`modelos`[^\n]*`modelo`/);
});

test('cadastro em lote continua sem versão', () => {
  const lote = adm.slice(adm.indexOf('/* ---------- cadastro em lote'), adm.indexOf('/* ---------- editor de produto'));
  assert.doesNotMatch(lote, /modelo/);
});
