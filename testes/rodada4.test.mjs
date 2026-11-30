// Rodada 4 (interface e conversão). Só funções puras e leitura dos arquivos: nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const { freteInicial, opcoesLocais } = await import('../assets/data.js');
const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* ---------- 1. opção de entrega marcada no checkout ---------- */
const cfg = { retirada: true, entregaLocal: true, cepsLocais: '45820-001;45833-999', valorEntregaLocal: 10, cidade: 'Eunápolis' };
const transp = [
  { id: 'me-2', tipo: 'transportadora', nome: 'SEDEX', preco: 45.9 },
  { id: 'me-1', tipo: 'transportadora', nome: 'PAC', preco: 22.9 },
  { id: 'me-3', tipo: 'transportadora', nome: '.Package', preco: 30.5 }
];

test('CEP com entrega local: vem marcada a entrega local de R$ 10, nunca a transportadora', () => {
  const ops = [...opcoesLocais(cfg, '45830432', 100), ...transp];
  assert.equal(ops.find((o) => o.id === 'local').preco, 10);
  assert.equal(freteInicial(ops), 'local');
  // a transportadora mais cara vindo antes na lista não muda nada
  assert.equal(freteInicial([transp[0], ...opcoesLocais(cfg, '45830432', 100)]), 'local');
});

test('fora da cidade: a transportadora mais barata, não a primeira nem a mais cara', () => {
  const ops = [...opcoesLocais(cfg, '01001000', 100), ...transp];
  assert.equal(ops.some((o) => o.id === 'local'), false);
  assert.equal(freteInicial(ops), 'me-1');
});

test('sem transportadora e sem entrega local: retirada; lista vazia: nada', () => {
  assert.equal(freteInicial(opcoesLocais(cfg, '01001000', 100)), 'retirada');
  assert.equal(freteInicial([]), '');
  assert.equal(freteInicial(undefined), '');
});

test('o checkout usa freteInicial e refaz a escolha quando o CEP muda', () => {
  const v = ler('assets/vitrine.js');
  assert.match(v, /ck\.freteCep !== cep\) ck\.freteId = freteInicial\(r\.opcoes\)/);
  assert.doesNotMatch(v, /find\(\(o\) => o\.tipo === 'transportadora'\) \|\| r\.opcoes\[0\]/);
});

/* ---------- 3. aviso de entrega local / retirada (vem da config, sem valor fixo) ---------- */
const { brl, esc } = await import('../assets/data.js');
// roda o trecho real do vitrine.js (que não dá para importar: ele abre o Firebase) com uma config falsa
function avisoCom(loja) {
  const v = ler('assets/vitrine.js');
  const trecho = v.slice(v.indexOf('const brlCurto'), v.indexOf('const linhaTrocas'));
  return new Function('loja', 'brl', 'esc', 'ico', `${trecho}; return avisoLocal();`)(loja, brl, esc, () => '');
}
const tirarTags = (h) => h.replace(/<[^>]+>/g, '').replace(/ /g, ' '); // brl() usa espaço não separável depois do R$
test('aviso de entrega usa cidade, valor e retirada da config', () => {
  const base = { entregaLocal: true, cepsLocais: '45820-001;45833-999', cidade: 'Eunápolis', valorEntregaLocal: 10, retirada: true };
  assert.equal(tirarTags(avisoCom(base)), 'Entrega em Eunápolis R$ 10 ou retirada grátis');
  assert.equal(tirarTags(avisoCom({ ...base, valorEntregaLocal: 12.5, cidade: 'Porto Seguro' })), 'Entrega em Porto Seguro R$ 12,50 ou retirada grátis');
  assert.equal(tirarTags(avisoCom({ ...base, retirada: false })), 'Entrega em Eunápolis R$ 10');
  assert.equal(tirarTags(avisoCom({ ...base, entregaLocal: false })), 'Retirada grátis na loja');
  assert.equal(tirarTags(avisoCom({ ...base, cepsLocais: '' , retirada: false })), '', 'sem CEPs a entrega local não existe no checkout: não anuncia');
  assert.equal(avisoCom({}), '');
  assert.match(avisoCom({ ...base, cidade: '<b>x' }), /&lt;b&gt;x/, 'cidade passa pelo escape');
});
test('aviso aparece na página do produto e no carrinho', () => {
  const v = ler('assets/vitrine.js');
  assert.ok((v.match(/avisoLocal\(\)/g) || []).length >= 3);
  assert.doesNotMatch(v, /Entrega em Eunápolis/);
});

/* ---------- 4. página do produto: barra fixa e nome sem caixa alta ---------- */
test('produto tem barra fixa com preço, tamanho e "Comprar"; nome sem caixa alta em até 2 linhas', () => {
  const v = ler('assets/vitrine.js'), c = ler('assets/vitrine.css');
  assert.match(v, /class="pd-barra"[\s\S]*?id="pdbPreco"[\s\S]*?id="pdbTam"[\s\S]*?id="btnComprarB">Comprar</);
  assert.match(v, /pt\.textContent = tam \? `Tamanho \$\{tam\}`/);
  const regra = c.match(/\.pd h1, body\.r-titulos \.pd h1 \{[^}]*\}/)?.[0] || '';
  assert.match(regra, /text-transform: none/);
  assert.match(regra, /-webkit-line-clamp: 2/);
  // a regra nova vem depois da antiga de caixa alta, então ganha
  assert.ok(c.lastIndexOf('text-transform: none') > c.indexOf('body.r-titulos .pd h1 { font-size: 30px'));
});

test('barra do produto não cobre o conteúdo: padding-bottom igual à altura da barra (com área segura), só no celular', () => {
  const c = ler('assets/vitrine.css');
  const cel = c.slice(c.indexOf('.pd-barra { display: none; }'), c.indexOf('/* Rodada 4: checkout'));
  assert.match(cel, /^\.pd-barra \{ display: none; \}\s*@media \(max-width: 899px\)/, 'no computador a barra não existe');
  const barra = cel.match(/\n\s*\.pd-barra \{[^}]*\}/)[0];
  assert.match(barra, /position: fixed/);
  assert.match(barra, /box-sizing: border-box; height: calc\(var\(--pdb-h\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(cel, /\.pagina:has\(\.pd-barra\) \.pg-in \{ padding-bottom: calc\(var\(--pdb-h\) \+ env\(safe-area-inset-bottom\)\); \}/);
  // 71px = 1px de borda + 10px + botão de 50px + 10px
  assert.match(cel, /--pdb-h: 71px/);
  assert.match(barra, /border-top: 1px/);
  assert.match(barra, /padding: 10px 16px calc\(10px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(cel, /\.pd-barra \.btn \{[^}]*height: 50px/);
});

test('produto no celular: foto mais baixa (inteira, com arrastar) e menos espaço, para os tamanhos aparecerem sem rolar', () => {
  const c = ler('assets/vitrine.css');
  const cel = c.slice(c.indexOf('.pd-barra { display: none; }'), c.indexOf('/* Rodada 4: checkout'));
  const media = cel.slice(cel.indexOf('@media (max-width: 899px)'));
  assert.match(media, /\.pagina \.galeria img \{ aspect-ratio: auto; height: min\(100vw, 36vh\); height: min\(100vw, 36svh\); object-fit: contain; \}/);
  assert.match(media, /\.pagina \.pd \{ padding-top: 12px; \}/);
  assert.match(media, /\.pagina \.pd > \.sec-t:has\(\+ \.tams\) \{ margin-top: 16px; \}/);
  // o arrastar da galeria continua: foto ocupa a largura toda e a galeria rola na horizontal com snap
  const app = ler('assets/app.css');
  assert.match(app, /\.galeria \{[^}]*overflow-x: auto; scroll-snap-type: x mandatory/);
  assert.match(app, /\.galeria img \{ flex: none; width: 100%;/);
});

test('"Comprar" na barra sem tamanho: rola suave até os tamanhos e destaca, sem o foco pular a rolagem', () => {
  const v = ler('assets/vitrine.js'), c = ler('assets/vitrine.css');
  assert.match(v, /btnComprarB\.onclick = \(\) => \{ if \(adicionar\(true\)\) location\.hash = '#finalizar'; \}/);
  const sem = v.slice(v.indexOf('const adicionar = (daBarra = false) =>'), v.indexOf('if (pers?.querNome'));
  assert.match(sem, /daBarra \? 'realce' : 'pisca'/);
  assert.match(sem, /if \(daBarra\) tamsEl\.scrollIntoView\(\{ behavior: 'smooth', block: 'center' \}\)/);
  assert.match(sem, /focus\(\{ preventScroll: daBarra \}\)/);
  assert.match(c, /\.tams\.realce \{[^}]*animation: pisca \.5s, realce-tam/);
  assert.match(c, /@keyframes realce-tam/);
});

test('landmarks: h1 (oculto) na vitrine e conteúdo do produto dentro de <main>', () => {
  const v = ler('assets/vitrine.js'), h = ler('index.html');
  assert.match(h, /<main class="wrap" id="tela">[^<]*(<!--[\s\S]*?-->\s*)?<h1 class="sr">B13 Multimarcas<\/h1>/, 'h1 já no HTML antes do Firebase');
  assert.match(v, /function telaInicio\(\)[\s\S]*?return `\s*<h1 class="sr">\$\{esc\(loja\.nome\)\}<\/h1>/);
  assert.match(v, /<main class="pg-in" id="pgMain">[\s\S]*?<\/main>\s*\$\{esg \? '' : `<div class="pd-barra"/);
  // <main> não pode ficar dentro de <article>, e só um <main> fica ativo por vez
  assert.match(h, /<div class="pagina" id="pagina"><\/div>/);
  assert.doesNotMatch(h, /<article/);
  assert.match(v, /\$\('#tela'\)\.inert = true/);
  assert.match(v, /function fecharProduto\(\)[\s\S]*?\$\('#tela'\)\.inert = false/);
});

/* ---------- 5. estoque por tamanho ---------- */
test('"Só N no tamanho X" com 2 ou menos; nada acima; sem "Últimas unidades" genérico', () => {
  const v = ler('assets/vitrine.js');
  const linha = v.match(/const avisoEstoque = .*;/)[0];
  const aviso = (escassez) => new Function('escassez', `${linha}; return avisoEstoque;`)(escassez);
  assert.equal(aviso(true)('M', 2), 'Só 2 no tamanho M');
  assert.equal(aviso(true)('GG', 1), 'Só 1 no tamanho GG');
  assert.equal(aviso(true)('M', 3), '');
  assert.equal(aviso(true)('M', 10), '');
  assert.equal(aviso(true)('', 1), '', 'sem tamanho escolhido não mostra');
  assert.equal(aviso(false)('M', 1), '', 'aviso de estoque desligado no painel');
  assert.doesNotMatch(v, /Últimas unidades|Restam só|Última peça nesse tamanho/);
});

/* ---------- 6. card: Pix uma vez só, hierarquia foto > nome > preço > parcelas ---------- */
test('card mostra o preço do Pix uma vez só e na ordem foto, nome, preço, parcelas', () => {
  const v = ler('assets/vitrine.js');
  const ini = v.indexOf('function precoCard'), fim = v.indexOf('// coração do cartão');
  const fonte = v.slice(ini, fim);
  const brlT = (n) => 'R$ ' + n.toFixed(2).replace('.', ',');
  const fazer = (pix, selo) => new Function('precoAtual', 'emPromo', 'brl', 'PARC_SEM_JUROS', 'pixPct', 'noPix', 'tem', 'esgotado', 'esc', 'extrasCard', 'tagDe', 'selosCard', 'capaImg',
    `${fonte}; return card;`)((p) => p.preco, () => false, brlT, 3, () => pix, (x) => x * (100 - pix) / 100, () => selo, () => false, String, () => '', () => '', () => '', (p, a) => `<img src="${p.thumb}" ${a}>`);
  const html = fazer(10, false)({ id: 'a', nome: 'Camisa X', thumb: 't.jpg', preco: 120 });
  assert.equal((html.match(/Pix/g) || []).length, 1, 'Pix aparece uma vez');
  assert.equal((html.match(/R\$ 108,00/g) || []).length, 1, 'preço do Pix aparece uma vez');
  assert.match(html, /ou 3x de R\$ 40,00 sem juros/);
  const ordem = ['class="ph"', 'class="nome"', 'class="preco"', 'class="parc"'].map((k) => html.indexOf(k));
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem);
  assert.ok(ordem.every((i) => i >= 0));
  const comSelo = fazer(10, true)({ id: 'a', nome: 'Camisa X', thumb: 't.jpg', preco: 120 });
  assert.equal((comSelo.match(/Pix/g) || []).length, 1, 'com o selo ligado o Pix continua aparecendo uma vez');
  const semPix = fazer(0, false)({ id: 'a', nome: 'Camisa X', thumb: 't.jpg', preco: 120 });
  assert.doesNotMatch(semPix, /Pix/);
  assert.doesNotMatch(v, /OFF no Pix<\/span>/, 'o selo separado do Pix saiu do card');
});

/* ---------- 7. logo no celular e "Meu tamanho" ---------- */
test('"Meu tamanho" filtra por estoque no tamanho e fica só no sessionStorage', () => {
  const v = ler('assets/vitrine.js'), c = ler('assets/vitrine.css');
  const linha = v.match(/const temNoTamanho = .*;/)[0];
  const temNoTamanho = new Function(`${linha}; return temNoTamanho;`)();
  const p = { variacoes: [{ tam: 'M', qtd: 0 }, { tam: 'G', qtd: 2 }] };
  assert.equal(temNoTamanho(p, 'G'), true);
  assert.equal(temNoTamanho(p, 'M'), false, 'tamanho zerado não entra');
  assert.equal(temNoTamanho(p, 'GG'), false);
  assert.equal(temNoTamanho({ ...p, esgotadoManual: true }, 'G'), false);
  assert.match(v, /if \(f\.meuTam && !temNoTamanho\(p, f\.meuTam\)\) return false/);
  assert.match(v, /sessionStorage\.setItem\('b13-meutam', t\)/);
  assert.doesNotMatch(v, /localStorage\.setItem\('b13-meutam'/, 'não guarda no aparelho para sempre');
  assert.match(v, /class="chip meu-tam/);
  // logo aparece no topo do celular (antes ela só existia a partir de 1024 px)
  assert.match(c, /@media \(max-width: 1023px\) \{\s*\.vlogo \{ display: flex;/);
});

/* ---------- 8. esqueleto no HTML ---------- */
test('index.html já vem com o esqueleto (logo, banner e 4 cards) dentro de #tela', () => {
  const h = ler('index.html'), v = ler('assets/vitrine.js');
  const tela = h.match(/<main class="wrap" id="tela">([\s\S]*?)<\/main>/)[1];
  assert.match(tela, /class="esq" role="status"/);
  assert.match(tela, /class="esq-logo"/);
  assert.match(tela, /class="slide esq-banner"/);
  assert.equal((tela.match(/class="esq-card"/g) || []).length, 4);
  // some quando a vitrine é desenhada: render() troca o innerHTML de #tela; e o link direto de produto também troca
  assert.match(v, /const tela = \$\('#tela'\);[\s\S]*?tela\.innerHTML = /);
  assert.match(v, /\$\('#tela > \.esq'\)\) render\(\)/);
  // toda tela troca o innerHTML inteiro (o h1 do esqueleto sai do DOM) e cada tela tem o seu próprio h1
  const r = v.slice(v.indexOf('function render()'), v.indexOf('function telaInicio()'));
  assert.match(r, /else tela\.innerHTML = telaLoja\(\);/);
  for (const t of ['telaInicio', 'telaComprar', 'telaFavoritos', 'telaSacola', 'telaFinalizar', 'telaTrocas', 'telaLoja']) {
    const corpo = v.slice(v.indexOf(`function ${t}()`), v.indexOf('\nfunction ', v.indexOf(`function ${t}()`) + 10));
    assert.match(corpo, /<h1[ >]/, `${t} tem h1`);
  }
});

/* ---------- 9. rodapé completo com dados do painel ---------- */
const { rodapeHtml } = await import('../assets/rodape.js');
test('rodapé: links e horário/razão social/CNPJ só quando preenchidos; endereço nunca aparece', () => {
  const vazio = rodapeHtml({});
  assert.match(vazio, /privacidade\.html/);
  assert.doesNotMatch(vazio, /rod-dados|WhatsApp|Instagram|Trocas/, 'config vazia: só a política, sem bloco de dados');
  const cheio = rodapeHtml({
    whatsapp: '5573988887777', instagram: '@loja.x', endereco: 'Rua A, 10', horario: 'Seg a sáb, 9h às 18h', cnpj: '12.345.678/0001-90',
    vendas: { trocas: { ativo: true, texto: 'Troca em 7 dias' } }
  });
  assert.match(cheio, /href="#trocas">Trocas e devoluções/);
  assert.match(cheio, /https:\/\/wa\.me\/5573988887777/);
  assert.match(cheio, /https:\/\/instagram\.com\/loja\.x/);
  assert.doesNotMatch(cheio, /Endereço|Rua A, 10/, 'endereço preenchido no painel não vai para o rodapé');
  assert.match(cheio, /<b>Horário:<\/b> Seg a sáb, 9h às 18h/);
  // rodada 6: "nome da loja · CNPJ" (sem nome na config: B13 Multimarcas)
  assert.match(cheio, /B13 Multimarcas · CNPJ 12\.345\.678\/0001-90/);
  const parcial = rodapeHtml({ horario: 'Seg a sex' });
  assert.match(parcial, /Horário/);
  assert.doesNotMatch(parcial, /Endereço|CNPJ/);
  assert.match(rodapeHtml({ horario: '<img src=x onerror=alert(1)>' }), /&lt;img/, 'texto do painel passa pelo escape');
  assert.doesNotMatch(rodapeHtml({ endereco: 'Rua B, 20' }), /rod-dados|Rua B/, 'só endereço: nenhum bloco de dados');
  assert.doesNotMatch(rodapeHtml({ instagram: 'x" onclick="y' }), /onclick/);
  assert.match(rodapeHtml({ vendas: { trocas: { ativo: true, texto: 'x' } } }, './'), /href="\.\/#trocas"/);
});
test('rodapé em todas as páginas da loja e campos novos no painel', () => {
  const idx = ler('index.html'), pol = ler('privacidade.html'), adm = ler('assets/admin.js'), v = ler('assets/vitrine.js');
  assert.match(idx, /<footer[^>]*id="rodape"/);
  assert.match(v, /\$\('#rodape'\)\.innerHTML = rodapeHtml\(loja\)/);
  assert.match(pol, /<footer[^>]*id="rodape"/);
  assert.match(pol, /assets\/privacidade\.js/);
  for (const id of ['cEndereco', 'cHorario', 'cCnpj']) assert.match(adm, new RegExp(`id="${id}"`));
  assert.match(adm, /endereco: v\('cEndereco'\)/);
  // rodada 5: dados da empresa preenchidos, nenhum [PREENCHER] sobrando
  assert.equal((pol.match(/\[PREENCHER/g) || []).length, 0);
  assert.doesNotMatch(pol, /class="pendente"/);
  assert.match(pol, /<b>CNPJ:<\/b> 49\.092\.467\/0001-06/);
  assert.match(pol, /49\.092\.467 JOAO VICTOR LIVRAMENTO DA SILVA/);
  assert.match(pol, /Rua Raimundo Nascimento, 202 - Centauro, Eunápolis - BA, CEP 45821-130/);
  assert.equal((pol.match(/href="mailto:joaovyctor63@gmail\.com"/g) || []).length, 2);
  assert.match(adm, /id="cRazao"/);
  assert.match(adm, /razaoSocial: v\('cRazao'\)/);
});
test('rodapé: dados da empresa vêm de LOJA_PADRAO (config de produção não tem esses campos)', async () => {
  const { LOJA_PADRAO } = await import('../assets/config.js');
  assert.equal(LOJA_PADRAO.cnpj, '49.092.467/0001-06');
  assert.equal(LOJA_PADRAO.endereco, '', 'endereço fora do padrão público');
  assert.equal(LOJA_PADRAO.razaoSocial, '49.092.467 JOAO VICTOR LIVRAMENTO DA SILVA');
  assert.equal(LOJA_PADRAO.horario, '', 'horário não é inventado');
  const prod = { nome: 'B13 Multimarcas', whatsapp: '5573999999999' }; // config de produção sem cnpj/endereço
  const h = rodapeHtml({ ...LOJA_PADRAO, ...prod });
  // rodada 6: nome da loja + CNPJ; a razão social do MEI fica só na política de privacidade
  assert.match(h, /B13 Multimarcas · CNPJ 49\.092\.467\/0001-06/);
  assert.doesNotMatch(h, /Razão social|JOAO VICTOR/);
  assert.doesNotMatch(h, /Endereço|Raimundo/);
  // mesmo com o endereço salvo no Firestore pelo painel, o rodapé não mostra
  const comEnd = rodapeHtml({ ...LOJA_PADRAO, endereco: 'Rua Raimundo Nascimento, 202 - Centauro, Eunápolis - BA, 45821-130' });
  assert.doesNotMatch(comEnd, /Endereço|Raimundo|Centauro|45821/);
  assert.doesNotMatch(comEnd, /Razão social|JOAO VICTOR/);
  assert.match(comEnd, /B13 Multimarcas · CNPJ 49\.092\.467\/0001-06/);
  assert.match(ler('assets/admin.js'), /Não aparece no site público/);
  assert.doesNotMatch(h, /Horário/);
  // o painel continua mandando: valor salvo substitui o padrão
  assert.match(rodapeHtml({ ...LOJA_PADRAO, cnpj: '11.111.111/0001-11' }), /11\.111\.111\/0001-11/);
});

/* ---------- 2. checkout: total fixo no celular e cupom recolhido ---------- */
test('checkout tem a barra fixa com total e botão de pagar, e o cupom fica atrás de "Tenho um cupom"', () => {
  const v = ler('assets/vitrine.js'), c = ler('assets/vitrine.css');
  assert.match(v, /class="ck-barra"[\s\S]*?data-pagar/);
  assert.match(v, /data-abrircupom aria-expanded="false"[\s\S]*?Tenho um cupom/);
  assert.match(v, /classList\.toggle\('no-ck'/);
  assert.match(c, /body\.no-ck \.ck-barra \{ display: flex;[^}]*position: fixed/);
  assert.match(c, /body\.no-ck \.abas \{ display: none; \}/);
});
