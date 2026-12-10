import { abrir, esgotado, precoAtual, brl, esc, ico, icoWhats, CATEGORIAS, soDigitos, cpfValido, LIGAS, ligaDe, moverPilula, fotoDoBanner, calcularPedido, faixaProgressiva, persDe, VERSOES, ligado, rotuloFaixa, patchesDe, precoComPers, PARC_SEM_JUROS, PARC_MAX, TXT_PARC, ajustarJuros, freteInicial, estoqueDe, modelosDe, mesmaVar, rotuloVar, tamUnico, nomeFrete, fretesVisiveis, msgErroFrete, pagamentoMisto, MIN_PARTE } from './data.js?v=20261210a';
import { prepararTurnstile } from './turnstile.js?v=20261210a';
import { criar as criarServidor, buscarEndereco } from './servidor.js?v=20261210a';
import { criarRastreio } from './rastreio.js?v=20261210a';
import { ESCUDOS, BRASOES } from './escudos.js?v=20261210a';
import { rodapeHtml } from './rodape.js?v=20261210a';
// capaImg(p, attrs): capa leve (capas/{id}) que só carrega perto da tela; produto antigo usa o thumb
import { capaImg, ligarCapas } from './capas.js?v=20261210a';
// sigla do time para o escudo sem foto: Flamengo → FLA, Real Madrid → RM (fica aqui, e não no data.js, para não quebrar com o data.js antigo em cache)
const siglaTime = (t) => { const w = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter((x) => x.length > 2 || /^[A-Z]/.test(x)); return (w.length > 1 ? w.slice(0, 3).map((x) => x[0]).join('') : (w[0] || '').slice(0, 3)).toUpperCase(); };

const $ = (s) => document.querySelector(s);
// dados frescos que chegarem antes de a vitrine terminar de montar esperam o fim deste arquivo
let iniciado = false;
const pendentes = [];
const quandoPronto = (fn) => (...a) => (iniciado ? fn(...a) : pendentes.push(() => fn(...a)));
const api = await abrir();
ligarCapas((id) => api.capa(id));
// foto do banner guardada no aparelho por fotoId: { id, src }. Uma só chave: banner novo no painel troca a
// cópia e a antiga some junto. Foto grande demais para o localStorage não é guardada (só vem da rede).
const BANNER_KEY = 'b13-banner-v1', BANNER_MAX = 1200000;
const bannerDe = (c) => (ligado(c?.vendas?.banner) && c.vendas.banner.fotoId ? c.vendas.banner : null);
const bannerGuardado = (id) => { try { const b = JSON.parse(localStorage.getItem(BANNER_KEY)); return b && b.id === id && typeof b.src === 'string' ? b.src : ''; } catch { return ''; } };
const guardarBanner = (id, src) => {
  try {
    if (id && src && src.length <= BANNER_MAX) localStorage.setItem(BANNER_KEY, JSON.stringify({ id, src }));
    else localStorage.removeItem(BANNER_KEY);
  } catch { try { localStorage.removeItem(BANNER_KEY); } catch {} }
};
// esqueleto do index.html (window.__b13Esq, criado pelo banner-cedo.js): pinta o banner antes de o catálogo chegar
const esq = globalThis.__b13Esq;
let fotoBanner = null; // null: ainda não pedida; '': pedida (ou sem foto); texto: a imagem
let pedidoBanner = '';
// mostrar = true: é o banner desta abertura (pinta na tela). false: banner novo vindo da config fresca,
// só baixa e guarda para a próxima abertura.
function buscarBanner(b, mostrar = true) {
  if (!b) { guardarBanner(); if (mostrar) fotoBanner = ''; return; } // banner desligado: apaga a cópia
  const salvo = bannerGuardado(b.fotoId);
  if (mostrar && fotoBanner === null) fotoBanner = salvo;
  if (mostrar && salvo) esq?.foto(b.fotoId, salvo); // pinta no esqueleto (se a config bater), sem esperar o catálogo
  if (salvo || pedidoBanner === b.fotoId) return;
  pedidoBanner = b.fotoId;
  // 1º a versão leve (config/banner, WebP 800 px) que o banner-cedo.js já pediu antes do Firebase carregar;
  // se não houve busca cedo, a mesma versão leve pelo SDK (só se o painel marcou que ela existe: vendas.banner.leve);
  // se não for deste fotoId ou falhar, a foto grande de sempre
  fotoDoBanner(b.fotoId, {
    cedo: globalThis.__b13Banner,
    leve: b.leve && api.banner ? () => api.banner() : null,
    grande: () => api.fotosLoja([b.fotoId]).then(([ft]) => ft)
  }).then((src) => {
    guardarBanner(b.fotoId, src);
    if (!mostrar) return;
    esq?.foto(b.fotoId, src); // catálogo ainda não chegou: a foto já entra no esqueleto
    fotoBanner = src; // slide ainda não existe: ele já nasce com a foto (render usa fotoBanner)
    document.querySelectorAll('.banner-img').forEach((i) => (i.src = src));
  }).catch(() => {});
}
// segunda visita abre na hora: config e catálogo vêm da cópia do aparelho e o fresco chega por trás
// (assets/cache.js). As duas buscas saem juntas na primeira visita.
const pConfig = api.config({ cache: true, aoMudar: quandoPronto(trocarLoja) });
// banner (painel > Loja > Banner): a foto sai assim que a config chega, junto com o catálogo, sem esperar
// os produtos. Na 2ª visita vem da cópia do aparelho (b13-banner-v1) e pinta na hora.
pConfig.then((c) => { esq?.config(c?.vendas?.banner); buscarBanner(bannerDe(c)); }).catch(() => {});
const [loja, catalogo] = await Promise.all([
  pConfig,
  api.produtos({ cache: true, aoMudar: quandoPronto(trocarProdutos) })
]);
let produtos = catalogo.filter((p) => p.visivel !== false);
const f = { cat: '', tams: new Set(), times: new Set(), ligas: new Set(), versoes: new Set(), modelos: new Set(), promo: false, q: '', ordem: '', col: null, meuTam: '' };
// "Meu tamanho": só o tamanho, guardado na sessão do navegador (some ao fechar a aba). Nenhum dado pessoal.
try { f.meuTam = String(sessionStorage.getItem('b13-meutam') || '').slice(0, 8); } catch {}
const guardarMeuTam = (t) => { f.meuTam = t; try { t ? sessionStorage.setItem('b13-meutam', t) : sessionStorage.removeItem('b13-meutam'); } catch {} };
let aba = 'inicio';
const srv = criarServidor(api, loja, produtos);

// campanha da vitrine (painel > Loja): um time ou uma liga em destaque
const camp = loja.campanha?.ativa && loja.campanha.alvo ? (() => { const [tipo, ...v] = loja.campanha.alvo.split(':'); return { ...loja.campanha, tipo, valor: v.join(':') }; })() : null;
const naCampanha = (p) => !!camp && (camp.tipo === 'time' ? p.time === camp.valor : ligaDe(p) === camp.valor);
// ordem: campanha, destaques, depois mais novos; esgotados no fim
const ordenarProdutos = () => produtos.sort((a, b) => esgotado(a) - esgotado(b) || naCampanha(b) - naCampanha(a) || !!b.destaque - !!a.destaque || b.criadoEm - a.criadoEm);
ordenarProdutos();
const porId = (id) => produtos.find((p) => p.id === id);
// Catálogo fresco chegou diferente da cópia do aparelho. Troca os dados no lugar (o mesmo array e os mesmos
// objetos: servidor.js, sacola e a página aberta passam a ver o preço e o estoque novos) e redesenha.
// No pagamento (finalizar/pedido) só atualiza os dados, sem mexer na tela.
function trocarProdutos(novos) {
  const velhos = new Map(produtos.map((p) => [p.id, p]));
  const mudou = new Set();
  const lista = novos.filter((p) => p.visivel !== false).map((n) => {
    const o = velhos.get(n.id);
    if (!o) { mudou.add(n.id); return n; }
    if (JSON.stringify(o) !== JSON.stringify(n)) mudou.add(n.id);
    Object.keys(o).forEach((k) => { if (!(k in n)) delete o[k]; });
    return Object.assign(o, n);
  });
  produtos.splice(0, produtos.length, ...lista);
  ordenarProdutos();
  topVendidos = calcularTop();
  favs = ler('b13-fav').filter(porId);
  sacola = ler('b13-sacola').filter((i) => porId(i.id)); // peça nova que a cópia velha não tinha volta para a sacola
  if (aba === 'finalizar' || aba === 'pedido') return;
  const m = location.hash.match(/^#p\/(.+)$/);
  if (m && $('#pagina').classList.contains('on') && mudou.has(decodeURIComponent(m[1]))) abrirProduto(decodeURIComponent(m[1]), true);
  render();
}
// config fresca da loja: textos, Pix, WhatsApp e frete valem na hora; os recursos ligados no painel
// (banner, campanha, selos...) entram na próxima abertura do site
function trocarLoja(nova) {
  Object.keys(loja).forEach((k) => { if (!(k in nova)) delete loja[k]; });
  Object.assign(loja, nova);
  ligarAvisos(nova, true);
  buscarBanner(bannerDe(nova), false); // banner trocado no painel: já baixa e guarda para a próxima abertura
  if (aba === 'finalizar' || aba === 'pedido') return;
  $('#rodape').innerHTML = rodapeHtml(loja);
  render();
}
const rs = criarRastreio(api, porId);
const emPromo = (p) => p.promo && p.promo < p.preco;

/* guardado no aparelho: favoritos e sacola */
const ler = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let favs = ler('b13-fav').filter(porId);
let sacola = ler('b13-sacola').filter((i) => porId(i.id));
const salvarFavs = () => gravar('b13-fav', favs);
const nSacola = () => sacola.reduce((t, i) => t + i.qtd, 0);
const salvarSacola = (novo) => {
  gravar('b13-sacola', sacola); desenharAbas(); rs.sacola(sacola, novo);
  const b = document.getElementById('pgSacN'); if (b) { b.textContent = nSacola(); b.hidden = !nSacola(); }
};

document.title = `${loja.nome} | Catálogo`;
$('#rodape').innerHTML = rodapeHtml(loja); // links, endereço, horário e CNPJ do painel (vazio não aparece)
$('#btnBusca').innerHTML = ico('busca');
$('#qx').innerHTML = ico('fechar', 18);

function linkWhats(txt) {
  return `https://wa.me/${String(loja.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(txt)}`;
}
function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 1800);
}
// Pix (painel > Loja > Pagamento) e parcelas (regra fixa da loja em data.js: até 3x sem juros, até 12x com juros)
const pixPct = () => Math.min(30, Math.max(0, Number(loja.pixDesconto) || 0));
const noPix = (v) => Math.round(v * (100 - pixPct())) / 100;
// só a parcela sem juros mostra valor; o valor com juros depende da taxa da InfinitePay
const parcTxt = (v, longo) => (longo
  ? `${PARC_SEM_JUROS}x de ${brl(v / PARC_SEM_JUROS)} sem juros<br>ou até ${PARC_MAX}x com juros`
  : `até ${PARC_SEM_JUROS}x sem juros ou ${PARC_MAX}x com juros`); // precoHtml põe o 'em' na frente
// mais vendidos: os 6 primeiros com 2 ou mais vendas
const calcularTop = () => new Set(produtos.filter((p) => (p.vendidos || 0) >= 2).sort((a, b) => b.vendidos - a.vendidos).slice(0, 6).map((p) => p.id));
let topVendidos = calcularTop();
// card: só Esgotado, Promoção e Mais vendido (o "Destaque" fica para a página do produto e o carrossel)
const tagDe = (p, comDestaque = false) => (esgotado(p) ? (p.encomenda ? '<span class="tag azul">Sob encomenda</span>' : '<span class="tag cinza">Esgotado</span>') : emPromo(p) ? '<span class="tag">Promoção</span>' : topVendidos.has(p.id) ? '<span class="tag azul">Mais vendido</span>' : comDestaque && p.destaque ? '<span class="tag cinza">Destaque</span>' : '');
// longo: página do produto (mostra o valor da parcela sem juros); curto: cards, carrinho e folha
function precoHtml(p, base = precoAtual(p), longo = false) {
  const de = emPromo(p) && base === precoAtual(p) ? `<s>${brl(p.preco)}</s>` : '';
  const cls = emPromo(p) ? 'pr' : '';
  if (!pixPct()) return `<div class="preco"><span class="${cls}">${brl(base)}</span>${de}</div><div class="parc">em ${parcTxt(base, longo)}</div>`;
  return `<div class="preco"><span class="${cls} vpix">${brl(noPix(base))}</span> <small class="nopix">no Pix</small>${de}</div><div class="parc">ou ${brl(base)} em ${parcTxt(base, longo)}</div>`;
}
const subDe = (p) => [CATEGORIAS.find((c) => c.id === p.categoria)?.um, p.time || p.marca, p.categoria === 'camisa' ? p.versao : ''].filter(Boolean).join(' · ');
const SELO = `<div class="selo">${ico('cadeado', 18)}<span><b>Pagamento seguro</b> · Pix e cartão pela InfinitePay</span></div>`;
// recursos de venda (painel > Loja > Recursos de venda): cada um liga, desliga ou vale até uma data
const V = loja.vendas || {};
const tem = (k) => ligado(V[k]);
const escassez = V.escassez?.ativo !== false;
const faixasCombo = ligado(loja.progressivo) ? (loja.progressivo.faixas || []).filter((x) => x.qtd > 1 && x.pct > 0).sort((a, b) => a.qtd - b.qtd) : [];
const comboSelo = faixasCombo.length && loja.progressivo.selo !== false ? faixasCombo[0] : null;
// tipos que entram no combo (painel > Loja > Combo). Padrão: só camisas.
const catsCombo = loja.progressivo?.categorias?.length ? loja.progressivo.categorias : ['camisa'];
const comboVale = (p) => catsCombo.includes(p.categoria);
const prontaEntrega = tem('prazo') && V.prazo.pronta;
const colecoes = tem('colecoes') ? (V.colecoes.lista || []) : [];
const DICA_JOGADOR = tem('guia') && V.guia.dica ? V.guia.dica : 'A versão jogador é mais justa. Se gosta de folga, pegue um número acima.';
const TXT_DUVIDA = V.duvida?.texto || 'Dúvida no tamanho? Chama no WhatsApp';
// visual da vitrine (painel > Loja > Visual da vitrine): cada um liga e desliga
const CARTAO = tem('cartao'), PAGINA = tem('pagina'), QUADRO = tem('quadroCombo') && faixasCombo.length > 0;
const ESC = tem('escudos') ? V.escudos : null;
const BEN = tem('beneficios') ? V.beneficios || {} : null;
const GAR = tem('garantias') ? V.garantias || {} : null;
const CUPOMP = tem('cupomProduto') && V.cupomProduto.codigo && V.cupomProduto.pct > 0 ? V.cupomProduto : null;
const BANNER = bannerDe(loja);
document.body.classList.toggle('r-cartao', CARTAO);
document.body.classList.toggle('r-titulos', tem('titulos'));
document.body.classList.toggle('r-pagina', PAGINA);
// selinho do card: só o combo ("Pronta entrega" saiu do card e fica na página do produto)
function selosCard(p) {
  if (esgotado(p)) return '';
  const l = [];
  if (comboSelo && comboVale(p)) l.push(`<span class="sl combo">${esc(rotuloFaixa(comboSelo))}</span>`);
  return l.length ? `<div class="selos">${l.join('')}</div>` : '';
}

// Meta Pixel (painel > Loja). Só carrega se o lojista colocou o ID.
const PIXEL = String(loja.pixelMeta || '').replace(/\D/g, '');
if (PIXEL) {
  !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', PIXEL); fbq('track', 'PageView');
}
const px = (ev, dados) => { try { if (PIXEL && window.fbq) fbq('track', ev, { currency: 'BRL', ...dados }); } catch {} };

// cartão do produto: selo de % na foto e coração para favoritar (quando ligado no painel)
function extrasCard(p) {
  if (!CARTAO) return '';
  const off = emPromo(p) && !esgotado(p) ? Math.round((1 - p.promo / p.preco) * 100) : 0;
  const on = favs.includes(p.id);
  return `${off > 0 ? `<span class="off">-${off}%</span>` : ''}<button class="fav-c ${on ? 'on' : ''}" data-favc="${esc(p.id)}" aria-label="Favoritar" aria-pressed="${on}">${ico('coracao', 19)}</button>`;
}
// preço do card: o do Pix aparece uma vez só (preço grande + "no Pix"); embaixo, uma linha curta de parcelas
function precoCard(p) {
  const base = precoAtual(p);
  const de = emPromo(p) ? `<s>${brl(p.preco)}</s>` : '';
  const parc = `${PARC_SEM_JUROS}x de ${brl(base / PARC_SEM_JUROS)} sem juros`;
  if (!pixPct()) return `<div class="preco"><span class="${emPromo(p) ? 'pr' : ''}">${brl(base)}</span>${de}</div><div class="parc">${parc}</div>`;
  // selo do Pix ligado no painel: entra junto do "no Pix", sem repetir o Pix em outra linha
  const selo = tem('pixSelo') ? ` <b class="pix-off">${pixPct()}% off</b>` : '';
  return `<div class="preco"><span class="vpix">${brl(noPix(base))}</span> <small class="nopix">no Pix${selo}</small>${de}</div><div class="parc">ou ${parc}</div>`;
}
// produto com versões (chuteira Futsal, Society, Campo): linha pequena só com as versões que têm estoque
const versoesCard = (p) => {
  const l = (Array.isArray(p.modelos) ? p.modelos : []).filter((m) => m && !p.esgotadoManual && p.variacoes.some((v) => v.modelo === m && v.qtd > 0));
  return l.length ? `<div class="vers-c">${l.map(esc).join(' · ')}</div>` : '';
};
function card(p) {
  return `<a class="card ${esgotado(p) && !p.encomenda ? 'esg' : ''}" href="#p/${esc(p.id)}">
    <div class="ph">${capaImg(p, 'alt="" loading="lazy"')}${extrasCard(p)}</div>
    <div class="info"><div class="nome">${esc(p.nome)}</div>${versoesCard(p)}${precoCard(p)}${tagDe(p) ? `<div class="tag-l">${tagDe(p)}</div>` : ''}${selosCard(p)}</div></a>`;
}

// coração do cartão: favorita sem abrir o produto
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-favc]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const id = b.dataset.favc;
  favs = favs.includes(id) ? favs.filter((x) => x !== id) : [id, ...favs];
  salvarFavs();
  const on = favs.includes(id);
  document.querySelectorAll(`[data-favc="${id}"]`).forEach((x) => { x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
  toast(on ? 'Salvo nos favoritos' : 'Removido dos favoritos');
  if (aba === 'favoritos' && !$('#pagina').classList.contains('on')) render();
}, true);

const temNoTamanho = (p, t) => !p.esgotadoManual && p.variacoes.some((v) => v.tam === t && v.qtd > 0);
const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function filtrar(ignorar) {
  const q = norm(f.q);
  return produtos.filter((p) => {
    if (f.cat && p.categoria !== f.cat) return false;
    if (q && !norm(`${p.nome} ${p.time} ${p.marca}`).includes(q)) return false;
    if (f.col && !f.col.termos.some((t) => norm(`${p.nome} ${p.time} ${p.descricao || ''}`).includes(norm(t)))) return false;
    if (ignorar === 'tudo') return true;
    if (f.meuTam && !temNoTamanho(p, f.meuTam)) return false;
    if (f.promo && !emPromo(p)) return false;
    if (ignorar !== 'tam' && f.tams.size && !p.variacoes.some((v) => f.tams.has(v.tam) && v.qtd > 0 && !p.esgotadoManual)) return false;
    if (ignorar !== 'time' && f.times.size && !f.times.has(p.time)) return false;
    if (ignorar !== 'liga' && f.ligas.size && !f.ligas.has(ligaDe(p))) return false;
    if (ignorar !== 'versao' && f.versoes.size && !f.versoes.has(p.versao)) return false;
    // versão da chuteira (modelo): precisa ter estoque na versão (e no tamanho marcado, se tiver filtro de tamanho)
    if (f.modelos.size && !p.variacoes.some((v) => f.modelos.has(v.modelo) && v.qtd > 0 && !p.esgotadoManual && (ignorar === 'tam' || !f.tams.size || f.tams.has(v.tam)))) return false;
    return true;
  });
}
const ORDENS = [['', 'Relevância'], ['vendidos', 'Mais vendidos'], ['menor', 'Menor preço'], ['maior', 'Maior preço'], ['novos', 'Lançamentos']];
function ordenar(l) {
  const o = f.ordem, fim = (p) => esgotado(p);
  if (o === 'vendidos') return [...l].sort((a, b) => fim(a) - fim(b) || (b.vendidos || 0) - (a.vendidos || 0));
  if (o === 'menor') return [...l].sort((a, b) => fim(a) - fim(b) || precoAtual(a) - precoAtual(b));
  if (o === 'maior') return [...l].sort((a, b) => fim(a) - fim(b) || precoAtual(b) - precoAtual(a));
  if (o === 'novos') return [...l].sort((a, b) => fim(a) - fim(b) || b.criadoEm - a.criadoEm);
  return l;
}
const nFiltros = () => f.tams.size + f.times.size + f.ligas.size + f.versoes.size + f.modelos.size + (f.promo ? 1 : 0) + (f.col ? 1 : 0) + (f.meuTam ? 1 : 0);
const zerarFiltros = () => { f.col = null; f.cat = ''; f.promo = false; f.tams.clear(); f.times.clear(); f.ligas.clear(); f.versoes.clear(); f.modelos.clear(); };
// ligas que têm produto, na ordem da lista (Brasileirão primeiro)
const ligasDe = (lista) => { const tem = new Set(lista.map(ligaDe).filter(Boolean)); return LIGAS.filter((l) => tem.has(l)); };

/* menu em pílula */
const catsComProduto = () => CATEGORIAS.filter((c) => produtos.some((p) => p.categoria === c.id));
function rotuloSel() {
  if (f.col) return f.col.nome;
  if (f.promo && !f.cat) return 'Promoções';
  return CATEGORIAS.find((c) => c.id === f.cat)?.nome || 'Tudo';
}
function desenharMenu() {
  const temPromo = produtos.some((p) => emPromo(p) && !esgotado(p));
  const item = (rot, dados, on) => `<button role="menuitemradio" aria-checked="${on}" ${dados} class="${on ? 'on' : ''}">${rot}${on ? ico('check', 20) : ''}</button>`;
  $('#sel').innerHTML = `${esc(rotuloSel())} ${ico('baixo', 20)}`;
  $('#menu').innerHTML =
    item('Tudo', 'data-cat=""', !f.cat && !f.promo) +
    catsComProduto().map((c) => item(c.nome, `data-cat="${c.id}"`, f.cat === c.id && !f.promo)).join('') +
    (temPromo ? `<hr>${item('<span class="ponto"></span>Promoções', 'data-promo', f.promo && !f.cat)}` : '') +
    `<hr><button data-whats>${icoWhats(18)} Falar com a loja</button>`;
}
function abrirMenu(abre) {
  $('#menu').classList.toggle('on', abre);
  $('#sel').setAttribute('aria-expanded', abre);
}
$('#sel').onclick = (e) => { e.stopPropagation(); abrirMenu(!$('#menu').classList.contains('on')); };
document.addEventListener('click', (e) => { if (!e.target.closest('.sel-w')) abrirMenu(false); });
$('#menu').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  abrirMenu(false);
  if ('whats' in b.dataset) return window.open(linkWhats('Olá! Vim pelo catálogo.'), '_blank', 'noopener');
  zerarFiltros();
  f.promo = 'promo' in b.dataset;
  f.cat = f.promo ? '' : b.dataset.cat;
  irPara('comprar');
};

/* telas */
const TELAS = {
  inicio: { nome: 'Destaques', ico: 'casa' },
  comprar: { nome: 'Comprar', ico: 'camisa' },
  favoritos: { nome: 'Favoritos', ico: 'coracao' },
  sacola: { nome: 'Carrinho', ico: 'carrinho' },
  loja: { nome: 'Loja', ico: 'loja' }
};
function desenharAbas() {
  const n = sacola.reduce((s, i) => s + i.qtd, 0);
  const vis = aba === 'finalizar' || aba === 'pedido' ? 'sacola' : aba === 'trocas' ? 'loja' : aba;
  $('#abas').innerHTML = Object.entries(TELAS)
    .map(([id, t]) => `<button data-aba="${id}" class="${vis === id ? 'on' : ''}" ${vis === id ? 'aria-current="page"' : ''}>${ico(t.ico, 25)}${t.nome}${id === 'sacola' && n ? `<span class="badge-n">${n}</span>` : ''}</button>`)
    .join('');
  pilulaAbas();
}
const telaLarga = matchMedia('(min-width: 1024px)');
const pilulaAbas = () => moverPilula($('#abas'), 'abas', telaLarga.matches ? [0, 0] : [7, -6]);
addEventListener('resize', pilulaAbas);
$('#abas').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.aba === aba && !$('#pagina').classList.contains('on')) return scrollTo({ top: 0, behavior: 'smooth' });
  if (b.dataset.aba === 'comprar' && aba !== 'comprar') zerarFiltros();
  irPara(b.dataset.aba);
};
function irPara(t) {
  const h = '#' + t;
  if (location.hash === h) rota();
  else location.hash = h;
}

// anima a entrada só quando muda a tela ou o filtro (não a cada letra digitada na busca)
let chaveTela = '';
function render() {
  const chave = [aba, f.cat, f.promo, f.ordem, f.meuTam, [...f.tams], [...f.times], [...f.ligas], [...f.versoes], [...f.modelos], pd.carregando].join('|');
  $('#tela').classList.toggle('anima', chave !== chaveTela);
  chaveTela = chave;
  document.body.classList.toggle('fundo', aba === 'inicio');
  // checkout no celular: some a barra de abas e entra a barra fixa com o total e o botão de pagar
  document.body.classList.toggle('no-ck', aba === 'finalizar' && sacola.length > 0);
  // checkout enxuto: no topo só o logo (sem o seletor "Tudo" e sem a lupa); o voltar fica no título
  document.body.classList.toggle('ck-enxuto', aba === 'finalizar');
  desenharMenu();
  desenharAbas();
  const tela = $('#tela');
  // banner já pintado no esqueleto: o slide real entra no lugar dele sem a animação de entrada (não pisca)
  const doEsq = !!tela.querySelector(':scope > .esq .banner-img');
  if (aba === 'inicio') tela.innerHTML = telaInicio();
  else if (aba === 'comprar') tela.innerHTML = telaComprar();
  else if (aba === 'favoritos') tela.innerHTML = telaFavoritos();
  else if (aba === 'sacola') tela.innerHTML = telaSacola();
  else if (aba === 'finalizar') tela.innerHTML = telaFinalizar();
  else if (aba === 'pedido') tela.innerHTML = telaPedido();
  else if (aba === 'trocas') tela.innerHTML = telaTrocas();
  else tela.innerHTML = telaLoja();
  if (aba === 'inicio') ligarHero();
  if (doEsq && $('#hero')) $('#hero').style.animation = 'none';
}

function telaInicio() {
  const dest = produtos.filter((p) => !esgotado(p) && (p.destaque || emPromo(p))).slice(0, 5);
  const daCamp = produtos.filter((p) => naCampanha(p) && !esgotado(p));
  const linkCamp = camp ? `#comprar/${camp.tipo}/${encodeURIComponent(camp.valor)}` : '';
  const slideCamp = camp && daCamp.length ? `<a class="slide camp" href="${linkCamp}">
      <div class="camp-fotos">${daCamp.slice(0, 3).map((p, i) => capaImg(p, `alt="" style="--i:${i}"`)).join('')}</div>
      <div class="camp-txt"><small>${camp.tipo === 'liga' ? esc(camp.valor) : 'Campanha'}</small><b>${esc(camp.titulo || (camp.tipo === 'time' ? `Semana ${camp.valor}` : camp.valor))}</b>${camp.texto ? `<p>${esc(camp.texto)}</p>` : ''}
        <div class="camp-acoes"><i>Ver as peças</i>${camp.cupom ? `<span class="camp-cupom">Cupom <b>${esc(camp.cupom)}</b></span>` : ''}</div></div></a>` : '';
  const linkBanner = BANNER && /^#[\w/%.-]*$/.test(BANNER.link || '') ? BANNER.link : '#comprar';
  const slideBanner = BANNER ? `<a class="slide foto-s" href="${esc(linkBanner)}"><img class="banner-img" src="${esc(fotoBanner || esq?.pintado(BANNER.fotoId) || '')}" alt="" fetchpriority="high" decoding="async"><div class="foto-txt">${BANNER.titulo ? `<b>${esc(BANNER.titulo)}</b>` : ''}${BANNER.texto ? `<p>${esc(BANNER.texto)}</p>` : ''}<i>${esc(BANNER.botao || 'Ver as peças')}</i></div></a>` : '';
  if (BANNER && fotoBanner === null) buscarBanner(BANNER); // garantia: normalmente já saiu no boot
  // carrossel: banner com foto, campanha e destaques (o slide azul fixo da marca saiu na rodada 6).
  // Sem nenhum slide, não há carrossel nem pontinhos.
  const slides = [
    ...(slideBanner ? [slideBanner] : []),
    ...(slideCamp ? [slideCamp] : []),
    ...dest.map((p) => `<a class="slide ${p.fotoIds?.length ? '' : 'sem-foto'}" href="#p/${esc(p.id)}">${capaImg(p)}<div class="txt"><small>${emPromo(p) ? 'Promoção' : 'Destaque'}</small><b>${esc(p.nome)}</b><span>${brl(precoAtual(p))}</span></div></a>`)
  ];
  const capa = (cat) => produtos.find((p) => p.categoria === cat && p.destaque && !esgotado(p)) || produtos.find((p) => p.categoria === cat);
  const promo = produtos.find((p) => emPromo(p) && !esgotado(p));
  const blocos = catsComProduto().map((c) => `<a class="bloco" href="#comprar/${c.id}">${capaImg(capa(c.id))}<b>${c.nome}</b></a>`);
  if (promo) blocos.push(`<a class="bloco promo" href="#comprar/promo">${capaImg(promo)}<b>Promoções</b></a>`);
  const novos = produtos.filter((p) => !esgotado(p)).sort((a, b) => b.criadoEm - a.criadoEm).slice(0, 8);
  const altas = produtos.filter((p) => !esgotado(p) && p.destaque && !(slideCamp && naCampanha(p))).slice(0, 8);
  const times = [...new Set(produtos.map((p) => p.time).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const ligas = ligasDe(produtos);
  const faixa = (t, lista, link) => (lista.length ? `<section class="faixa"><h2>${t}<a href="${link}">Ver tudo</a></h2><div class="trilho">${lista.map(card).join('')}</div></section>` : '');
  return `
    <h1 class="sr">${esc(loja.nome)}</h1>
    ${slides.length ? `<div class="hero" id="hero">${slides.join('')}</div>` : ''}
    ${slides.length > 1 ? `<div class="dots"><div id="dots">${slides.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div></div>` : ''}
    ${escudosHtml()}
    ${slideCamp ? faixa(esc(camp.titulo || camp.valor), daCamp.slice(0, 10), linkCamp) : ''}
    <div class="blocos">${blocos.join('')}</div>
    ${beneficiosHtml()}
    ${colecoesHtml()}
    ${faixa('Em alta', altas, '#comprar')}
    ${faixa('Chegou agora', novos, '#comprar')}
    ${garantiasHtml()}
    ${provaHtml()}
    ${timesHtml()}
    <div style="height:8px"></div>`;
}
// "Escolha seu time": abas por liga e cartões de time com foto da camisa, escudo, quantas peças e o menor preço
let ligaTimes = '';
function dadosTimes() {
  const m = {};
  produtos.forEach((p) => {
    if (!p.time) return;
    const t = (m[p.time] ||= { time: p.time, liga: ligaDe(p) || 'Outras', n: 0, vend: 0, min: Infinity, capa: null, promo: false });
    if (esgotado(p)) return;
    t.n++; t.vend += p.vendidos || 0; t.min = Math.min(t.min, precoAtual(p)); t.promo ||= emPromo(p);
    if (!t.capa || (p.fotoIds?.length && !t.capa.fotoIds?.length) || (!!p.destaque - !!t.capa.destaque || (p.vendidos || 0) - (t.capa.vendidos || 0)) > 0) t.capa = p;
  });
  return Object.values(m).filter((t) => t.n).sort((a, b) => b.vend - a.vend || b.n - a.n || a.time.localeCompare(b.time, 'pt-BR'));
}
// brasão da liga (abas e atalhos de liga)
const brasaoDe = (l) => (l === 'top' ? '<i class="lg-i">🔥</i>' : BRASOES[l] ? `<img class="lg-b" src="assets/escudos/${BRASOES[l]}" alt="">` : l === 'Seleções' ? '<i class="lg-i">🌎</i>' : '');
function timesHtml() {
  const todos = dadosTimes();
  if (!todos.length) return '';
  const ligas = LIGAS.filter((l) => todos.some((t) => t.liga === l));
  if (!ligaTimes || (ligaTimes !== 'top' && !ligas.includes(ligaTimes))) ligaTimes = 'top';
  return `<section class="faixa times-s" id="timesS"><h2>Escolha seu time<a href="#comprar/camisa">Ver todas</a></h2>${timesCorpo(todos, ligas)}</section>`;
}
function timesCorpo(todos = dadosTimes(), ligas = LIGAS.filter((l) => todos.some((t) => t.liga === l))) {
  const lista = ligaTimes === 'top' ? todos.slice(0, 8) : todos.filter((t) => t.liga === ligaTimes);
  const aba = (v, rot, n) => `<button class="lg ${ligaTimes === v ? 'on' : ''}" data-ligat="${esc(v)}">${brasaoDe(v)}${esc(rot)}${n ? `<small>${n}</small>` : ''}</button>`;
  return `<nav class="lg-t" aria-label="Ligas">${aba('top', 'Mais procurados')}${ligas.map((l) => aba(l, l, todos.filter((t) => t.liga === l).length)).join('')}</nav>
    <div class="tm-g">${lista.map((t) => `<a class="tm" href="#comprar/time/${encodeURIComponent(t.time)}">
      <span class="tm-f">${capaImg(t.capa, 'alt="" loading="lazy"')}${t.promo ? '<i class="tm-pr">Promo</i>' : ''}</span>
      <span class="tm-n"><span class="tm-e">${escudoDe(t.time)}</span><b>${esc(t.time)}</b></span><small>${t.n} ${t.n === 1 ? 'peça' : 'peças'} · a partir de <em>${brl(pixPct() ? noPix(t.min) : t.min)}</em>${pixPct() ? ' no Pix' : ''}</small></a>`).join('')}</div>
    ${ligaTimes !== 'top' ? `<a class="btn sec tm-mais" href="#comprar/liga/${encodeURIComponent(ligaTimes)}">Ver todas as camisas ${ligaTimes === 'Seleções' ? 'de seleções' : `da ${esc(ligaTimes)}`}</a>` : ''}`;
}

// coleções (painel > Loja): atalhos por memória, ex.: Copa de 2002, Ídolos. Só as que têm produto.
function colecoesHtml() {
  const cs = colecoes.filter((c) => produtos.some((p) => !esgotado(p) && c.termos.some((t) => norm(`${p.nome} ${p.time} ${p.descricao || ''}`).includes(norm(t)))));
  if (!cs.length) return '';
  return `<section class="faixa"><h2>Coleções</h2><div class="times">${cs.map((c) => `<a class="chip col" href="#comprar/col/${encodeURIComponent(c.nome)}">${esc(c.nome)}</a>`).join('')}</div></section>`;
}
// prova social (painel > Loja): números honestos + fotos reais de clientes e pedidos
const PROVA = tem('prova') ? V.prova : null;
let fotosProva = null;
function provaNumeros(curto) {
  if (!PROVA) return '';
  const l = [PROVA.pedidos && `<b>${esc(PROVA.pedidos)}</b> pedidos enviados`, PROVA.desde && `Loja desde <b>${esc(PROVA.desde)}</b>`].filter(Boolean);
  if (!curto && PROVA.reclame) l.push(`<a href="${esc(PROVA.reclame)}" target="_blank" rel="noopener">Ver no Reclame Aqui</a>`);
  return l.length ? `<div class="prova-n">${ico('check', 16)}<span>${l.join(' · ')}</span></div>` : '';
}
// fotos de clientes (cadastradas na prova social): servem à prova e às garantias
const idsProva = () => V.prova?.fotoIds || [];
function carregarFotosProva() {
  if (!idsProva().length || fotosProva) return;
  fotosProva = [];
  api.fotosLoja(idsProva()).then((fs) => { fotosProva = fs; document.querySelectorAll('.prova-t').forEach((el) => (el.innerHTML = fotosProvaHtml())); }).catch(() => {});
}
function provaHtml() {
  if (!PROVA) return '';
  carregarFotosProva();
  return `<section class="faixa prova"><h2>${esc(PROVA.titulo || `Clientes ${loja.nome}`)}</h2>
    ${provaNumeros()}
    ${idsProva().length ? `<div class="trilho prova-t">${fotosProvaHtml()}</div>` : ''}</section>`;
}
// confiança e garantias: pedidos enviados, lista de garantias e fotos de clientes
const garItens = () => (GAR?.itens || []).filter(Boolean);
const garPedidos = () => GAR?.pedidos || PROVA?.pedidos || '';
function garantiasHtml() {
  if (!GAR || (!garItens().length && !garPedidos())) return '';
  const fotos = !PROVA && idsProva().length;
  if (fotos) carregarFotosProva();
  return `<section class="faixa gar"><h2>${esc(GAR.titulo || 'Compra garantida')}</h2>
    ${garPedidos() ? `<div class="gar-n"><b>${esc(garPedidos())}</b><span>pedidos enviados</span></div>` : ''}
    ${garItens().length ? `<ul class="gar-l">${garItens().map((t) => `<li>${ico('escudo', 20)}<span>${esc(t)}</span></li>`).join('')}</ul>` : ''}
    ${fotos ? `<div class="trilho prova-t">${fotosProvaHtml()}</div>` : ''}</section>`;
}
function garantiasMini() {
  if (!GAR || (!garItens().length && !garPedidos())) return '';
  return `<div class="gar-mini">${garPedidos() ? `<div class="gar-n mini"><b>${esc(garPedidos())}</b><span>pedidos enviados</span></div>` : ''}${garItens().map((t) => `<div class="info-l">${ico('escudo', 17)}<span>${esc(t)}</span></div>`).join('')}</div>`;
}
// faixa de benefícios: bloco escuro com prazo, troca, Pix e frete. Campo vazio no painel = texto automático.
function beneficiosItens() {
  const t = BEN?.itens || {};
  const meta = Number(loja.freteGratisAcima) || 0;
  return [
    ['caixa', t.prazo || (tem('prazo') ? V.prazo.texto : '')],
    ['setas', t.troca || (tem('trocas') ? V.trocas.texto : '')],
    ['pix', t.pix || (pixPct() ? `${pixPct()}% de desconto no Pix` : 'Pix com aprovação na hora')],
    ['caminhao', t.frete || (meta ? `Frete grátis acima de ${brl(meta)}` : 'Enviamos para todo o Brasil')]
  ].filter(([, x]) => x).map(([i, x]) => [i, ajustarJuros(x)]);
}
function beneficiosHtml(dentro) {
  if (!BEN) return '';
  return `<div class="ben ${dentro ? 'dentro' : ''}">${beneficiosItens().map(([i, x]) => `<div>${ico(i, 22)}<span>${esc(x)}</span></div>`).join('')}</div>`;
}
// escudos dos times: carrossel no início. Sem escudo enviado, mostra a sigla.
let fotosEsc = null;
function escudoDe(time) {
  const id = ESC?.fotos?.[time];
  const src = (id && fotosEsc?.[id]) || (ESCUDOS[time] && 'assets/escudos/' + ESCUDOS[time]);
  return src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<b>${esc(siglaTime(time))}</b>`;
}
function escudosHtml() {
  if (!ESC) return '';
  const n = {};
  produtos.forEach((p) => { if (p.time) n[p.time] = (n[p.time] || 0) + (esgotado(p) ? 0.1 : 1); });
  const times = Object.keys(n).sort((a, b) => !!ESC.fotos?.[b] - !!ESC.fotos?.[a] || n[b] - n[a] || a.localeCompare(b, 'pt-BR'));
  if (!times.length) return '';
  const ids = Object.values(ESC.fotos || {});
  if (ids.length && !fotosEsc) {
    fotosEsc = {};
    api.fotosLoja(ids).then((fs) => { fs.forEach((f) => (fotosEsc[f.id] = f.thumb || f.full)); const el = $('#escudos'); if (el) el.innerHTML = itensEscudos(times); }).catch(() => {});
  }
  return `<section class="escudos"><div class="esc-t" id="escudos">${itensEscudos(times)}</div></section>`;
}
const itensEscudos = (times) => times.map((t) => `<a class="esc" href="#comprar/time/${encodeURIComponent(t)}"><span class="esc-c">${escudoDe(t)}</span><small>${esc(t)}</small></a>`).join('');
// quadro do combo na página do produto: 1 camisa, leve 3, leve 5, com o preço de cada
function quadroCombo(p) {
  const un = p.categoria === 'camisa' ? 'camisa' : 'peça';
  const base = precoAtual(p);
  const linhas = [{ qtd: 1, pct: 0 }, ...faixasCombo.slice(0, 3)];
  return `<div class="quadro"><div class="q-h">${ico('sacola', 16)} Quanto mais ${nomeCat(p.categoria, 2)} leva, menos paga${faixasCombo.some((x) => x.pague) ? ` <small>a mais barata sai de graça</small>` : ''}</div>
    ${linhas.map((fx, i) => { const cada = Math.round(base * (100 - fx.pct)) / 100; return `<div class="q-l ${i && i === linhas.length - 1 ? 'melhor' : ''}">
      <span class="q-q"><b>${fx.qtd === 1 ? `1 ${un}` : `Leve ${fx.qtd}`}</b>${fx.pague ? `<small>pague ${fx.pague}</small>` : fx.pct ? `<small>${fx.pct}% off</small>` : ''}</span>
      <span class="q-v"><b>${brl(cada)}</b><small>${fx.qtd > 1 ? `cada · total ${brl(cada * fx.qtd)}` : `por ${un}`}</small></span></div>`; }).join('')}</div>`;
}
// cupom visível na página do produto
function cupomProdutoHtml(p) {
  if (!CUPOMP) return '';
  const com = Math.round(precoAtual(p) * (100 - CUPOMP.pct)) / 100;
  return `<button class="cupom-p" data-cupomp>${ico('cupom', 20)}<span>Use o cupom <b>${esc(CUPOMP.codigo)}</b> e ganhe ${CUPOMP.pct}% OFF<small>Com ele sai por ${brl(com)}. Toque para copiar.</small></span></button>`;
}
const fotosProvaHtml = () => (fotosProva || []).map((f) => `<button class="pf" data-pf="${esc(f.id)}"><img src="${esc(f.thumb)}" alt="Foto de cliente" loading="lazy"></button>`).join('');
function abrirFotoProva(id) {
  const f = (fotosProva || []).find((x) => x.id === id);
  if (!f) return;
  $('#folha').innerHTML = `<div class="folha-h"><span></span><button class="icon-btn" data-fechar aria-label="Fechar">${ico('fechar')}</button></div><div class="folha-c"><img src="${esc(f.full)}" alt="" style="width:100%;border-radius:12px"></div>`;
  $('#folha').onclick = (e) => { if (e.target.closest('[data-fechar]')) fecharFiltros(); };
  $('#veu').classList.add('on'); $('#folha').classList.add('on');
}
// faixa de avisos no topo: as frases se alternam.
// As frases ficam guardadas no aparelho (b13-faixa, [] quando não há faixa): na próxima abertura o assets/faixa.js
// já mostra a faixa antes de a página pintar; na 1ª visita ele reserva o espaço vazio. Assim nada empurra
// o conteúdo quando a config chega (CLS).
// fresca = config nova da rede com a vitrine aberta: guarda as frases, esconde se a faixa saiu,
// troca as frases se ela já está à mostra, mas não faz a faixa aparecer agora (entra na próxima abertura).
const msgsFaixa = (cfg) => (ligado(cfg?.vendas?.faixa) ? (cfg.vendas.faixa.msgs || []).filter((m) => typeof m === 'string' && m.trim()).map(ajustarJuros) : []);
function ligarAvisos(cfg = loja, fresca = false) {
  const msgs = msgsFaixa(cfg);
  try { localStorage.setItem('b13-faixa', JSON.stringify(msgs)); } catch {} // [] = a loja não usa faixa: não reserva na próxima
  const el = $('#avisos');
  if (!el) return;
  if (fresca && msgs.length && el.hidden) return;
  clearInterval(ligarAvisos.t);
  document.body.classList.toggle('com-faixa', msgs.length > 0);
  if (!msgs.length) { el.hidden = true; el.innerHTML = ''; el.removeAttribute('aria-hidden'); posFaixa(); return; }
  el.removeAttribute('aria-hidden'); // o espaço reservado na 1ª visita não tinha texto
  el.innerHTML = msgs.map((m, i) => `<span class="${i ? '' : 'on'}">${esc(m)}</span>`).join('');
  el.hidden = false;
  posFaixa();
  if (msgs.length < 2) return;
  let i = 0;
  ligarAvisos.t = setInterval(() => { const ss = el.children; ss[i].classList.remove('on'); i = (i + 1) % ss.length; ss[i].classList.add('on'); }, 4000);
}
// computador: o menu do topo (.abas, fixo) desce junto com a faixa e sobe quando ela sai da tela ao rolar
function posFaixa() {
  const el = $('#avisos');
  const h = document.body.classList.contains('com-faixa') && el && !el.hidden ? el.offsetHeight : 0;
  document.documentElement.style.setProperty('--faixa-y', Math.max(0, h - scrollY) + 'px');
}
addEventListener('scroll', posFaixa, { passive: true });
ligarAvisos();
function ligarHero() {
  const h = $('#hero'), d = $('#dots');
  if (!h || !d) return;
  h.onscroll = () => {
    const w = h.firstElementChild.offsetWidth + 10;
    const i = Math.round(h.scrollLeft / w);
    d.querySelectorAll('i').forEach((x, k) => x.classList.toggle('on', k === i));
  };
  // no computador não dá para arrastar com o dedo: clicar na bolinha leva ao cartão
  d.onclick = (e) => {
    const k = [...d.children].indexOf(e.target);
    if (k >= 0) h.scrollTo({ left: k * (h.firstElementChild.offsetWidth + 10), behavior: 'smooth' });
  };
}

function telaComprar() {
  const n = nFiltros();
  const lista = ordenar(filtrar());
  const cats = [{ id: '', nome: 'Tudo' }, ...catsComProduto()];
  return `
    <div class="tit"><h1>${f.q ? 'Busca' : !f.cat && !f.promo && !f.col ? 'Todos os produtos' : esc(rotuloSel())}</h1><p>${lista.length} ${lista.length === 1 ? 'produto' : 'produtos'}${n || f.q ? ` · <button data-limpar style="text-decoration:underline;color:var(--tx)">Limpar filtros</button>` : ''}</p></div>
    <nav class="chips"><button class="chip meu-tam ${f.meuTam ? 'on' : ''}" data-meutam aria-haspopup="dialog">${ico('regua', 16)} ${f.meuTam ? `Meu tamanho: <b>${esc(f.meuTam)}</b>` : 'Meu tamanho'}</button>${cats.map((c) => `<button class="chip ${f.cat === c.id ? 'on' : ''}" data-cat="${c.id}">${c.nome}</button>`).join('')}<button class="chip ${n ? 'on' : ''}" data-filtro>${ico('filtro', 18)} Filtrar${n ? `<span class="n">${n}</span>` : ''}</button><label class="chip ordem ${f.ordem ? 'on' : ''}">${ico('setas', 16)}<span aria-hidden="true">${ORDENS.find(([v]) => v === f.ordem)?.[1] || ORDENS[0][1]}</span><select id="ordem" aria-label="Ordenar">${ORDENS.map(([v, t]) => `<option value="${v}" ${f.ordem === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></nav>
    ${ligasHtml()}
    <section class="grid">${lista.length ? lista.map(card).join('') : `<div class="vazio" style="grid-column:1/-1">Nada encontrado com esses filtros.</div>`}</section>`;
}
// atalho de ligas logo acima da grade (só quando há camisas de mais de uma liga)
function ligasHtml() {
  const ls = ligasDe(filtrar('liga'));
  if (ls.length < 2 && !f.ligas.size) return '';
  return `<nav class="chips ligas" aria-label="Ligas"><button class="chip ${f.ligas.size ? '' : 'on'}" data-liga="">Todas as ligas</button>${ls.map((l) => `<button class="chip ${f.ligas.has(l) ? 'on' : ''}" data-liga="${esc(l)}">${brasaoDe(l)}${esc(l)}</button>`).join('')}</nav>`;
}
function telaFavoritos() {
  const lista = favs.map(porId).filter(Boolean);
  if (!lista.length)
    return `<div class="tit"><h1>Favoritos</h1></div><div class="vazio2"><div class="ic">${ico('coracao', 30)}</div><b>Nenhum favorito ainda</b>Toque no coração de um produto para guardar ele aqui.<a class="btn mini" href="#comprar" style="margin-top:6px">Ver produtos</a></div>`;
  return `<div class="tit"><h1>Favoritos</h1><p>${lista.length} ${lista.length === 1 ? 'produto' : 'produtos'}</p></div><section class="grid">${lista.map(card).join('')}</section>`;
}
// barra de frete grátis (painel > Loja > Entrega)
function barraFrete(bruto) {
  const meta = Number(loja.freteGratisAcima) || 0;
  if (!meta) return '';
  const falta = Math.max(0, meta - bruto);
  return `<div class="frete-barra ${falta ? '' : 'ok'}"><span>${falta ? `Faltam <b>${brl(falta)}</b> para o frete grátis` : `${ico('check', 16)} Você ganhou <b>frete grátis</b>`}</span><i><em style="width:${Math.min(100, (bruto / meta) * 100)}%"></em></i></div>`;
}
// desconto progressivo (combo por tipo): mostra o combo ativo e a próxima faixa de cada tipo
const nomeCat = (cat, n) => { const c = CATEGORIAS.find((x) => x.id === cat); return c ? (n === 1 ? c.um : c.nome).toLowerCase() : (n === 1 ? 'peça' : 'peças'); };
function avisoProgressivo(conta, catFoco) {
  const fx = faixasCombo;
  if (!fx.length) return '';
  const grupos = conta.grupos || [];
  const ativos = grupos.filter((g) => g.faixa);
  const proxs = grupos.map((g) => ({ ...g, prox: fx.find((x) => x.qtd > g.pecas) })).filter((g) => g.prox)
    .sort((a, b) => (b.categoria === catFoco) - (a.categoria === catFoco) || (a.prox.qtd - a.pecas) - (b.prox.qtd - b.pecas));
  const p = proxs[0];
  if (!ativos.length && !p) return '';
  const falta = p ? p.prox.qtd - p.pecas : 0;
  const proxTxt = p ? `${falta === 1 ? 'Falta' : 'Faltam'} ${falta} ${nomeCat(p.categoria, falta)} para ${p.prox.pague ? `levar ${p.prox.qtd} e <b>pagar ${p.prox.pague}</b>` : `ganhar <b>${p.prox.pct}% de desconto</b>`}` : '';
  const ativoTxt = ativos.length && conta.regra !== 'cupom' ? `Combo ativado: <b>${ativos.map((g) => `${esc(rotuloFaixa(g.faixa))} em ${nomeCat(g.categoria, 2)}`).join(' e ')}</b>${conta.faixa?.pague ? ' (a mais barata sai de graça)' : ''}` : '';
  return `<div class="prog">${ico('sacola', 16)}<span>${[ativoTxt, proxTxt].filter(Boolean).join('. ')}</span></div>`;
}
// nome do desconto aplicado: "Cupom X (10%)", "Leve 3, pague 2" ou "Desconto por quantidade (10%)"
const rotuloDesc = (conta) => { if (conta.regra === 'cupom') return `Cupom ${conta.cupom.codigo} (${conta.pct}%)`; const gs = (conta.grupos || []).filter((g) => g.faixa); const onde = gs.length ? ` em ${gs.map((g) => nomeCat(g.categoria, 2)).join(' e ')}` : ''; return (conta.faixa?.pague ? rotuloFaixa(conta.faixa) : `Desconto por quantidade (${conta.pct}%)`) + onde; };
// aviso de entrega na cidade e retirada, montado só com o que está no painel (Loja > Entrega): sem valor fixo no código
const brlCurto = (v) => brl(v).replace(/,00$/, '');
function avisoLocal() {
  const l = [];
  if (loja.entregaLocal && String(loja.cepsLocais || '').trim()) {
    const v = Number(loja.valorEntregaLocal) || 0;
    l.push(`${loja.cidade ? `Entrega em ${esc(loja.cidade)}` : 'Entrega na cidade'} <b>${v ? brlCurto(v) : 'grátis'}</b>`);
  }
  if (loja.retirada) l.push(l.length ? 'retirada <b>grátis</b>' : 'Retirada <b>grátis</b> na loja');
  return l.length ? `<div class="aviso-local">${ico('caminhao', 18)}<span>${l.join(' ou ')}</span></div>` : '';
}
const linhaTrocas = () => (tem('trocas') && V.trocas.texto ? `<div class="info-l">${ico('setas', 17)}<span>${esc(V.trocas.texto)}</span></div>` : '');
const linhaPrazo = () => (tem('prazo') && V.prazo.texto ? `<div class="info-l">${ico('caixa', 17)}<span>${esc(V.prazo.texto)}</span></div>` : '');
// sugestões: mesmo time, mesma liga, depois destaques
function sugestoes(base, fora, n = 8) {
  const nota = (x) => base.reduce((t, b) => t + (x.time && x.time === b.time ? 4 : 0) + (ligaDe(x) && ligaDe(x) === ligaDe(b) ? 2 : 0) + (x.categoria === b.categoria ? 1 : 0), 0) + (x.destaque ? 0.5 : 0);
  return produtos.filter((x) => !fora.has(x.id) && !esgotado(x)).map((x) => [nota(x), x]).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, x]) => x);
}
function telaSacola() {
  if (!sacola.length)
    return `<div class="tit"><h1>Carrinho</h1></div><div class="vazio2"><div class="ic">${ico('carrinho', 30)}</div><b>Seu carrinho está vazio</b>Junte os produtos aqui e finalize tudo de uma vez.<a class="btn mini" href="#comprar" style="margin-top:6px">Ver produtos</a></div>`;
  const conta = contaSacola('cartao');
  const total = conta.total;
  const pecas = conta.pecas;
  const sug = sugestoes(sacola.map((i) => porId(i.id)), new Set(sacola.map((i) => i.id)));
  const gratis = {}; conta.itens.forEach((x) => { if (x.brinde) gratis[x.idx] = x.qtd; });
  return `
    <div class="tit"><h1>Carrinho</h1><p>${pecas} ${pecas === 1 ? 'peça' : 'peças'}</p></div>
    <div class="sac">
    <div class="itens">${sacola.map((i, k) => {
      const p = porId(i.id);
      const max = estoqueDe(p, i.tam, i.modelo);
      return `<div class="item"><a class="ph" href="#p/${esc(p.id)}" aria-label="${esc(p.nome)}">${capaImg(p)}</a><div>
        <div class="nm">${esc(p.nome)}</div><div class="sb">${esc(rotuloVar(i.tam, i.modelo))}${i.pers ? ` · <b>${esc(persTxt(i.pers))}</b>` : ''}${max < i.qtd ? ' · <span style="color:var(--promo)">sem estoque suficiente</span>' : ''}</div>
        ${gratis[k] ? `<span class="gratis-combo">${ico('presente', 14)} ${gratis[k] === i.qtd ? 'Sai de graça no combo' : `${gratis[k]} sai de graça no combo`}</span>` : ''}
        ${precoHtml(p, precoLinha(i))}
        <div class="rod"><div class="qtd"><button data-menos="${k}" aria-label="${i.qtd > 1 ? 'Diminuir' : 'Remover'}">${ico(i.qtd > 1 ? 'menos' : 'lixo', 18)}</button><span>${i.qtd}</span><button data-mais="${k}" aria-label="Aumentar" ${i.qtd >= max ? 'disabled' : ''}>${ico('mais', 18)}</button></div></div>
      </div></div>`;
    }).join('')}</div>
    <div class="resumo">
      ${barraFrete(conta.bruto)}
      ${avisoProgressivo(conta)}
      ${conta.desconto ? `<div class="l desc"><span>${esc(rotuloDesc(conta))}</span><span>− ${brl(conta.desconto)}</span></div>` : ''}
      <div class="l t"><span>Total</span><span>${brl(total)}</span></div>
      ${pixPct() ? `<div class="l pixl"><span>No Pix</span><span>${brl(contaSacola('pix').total)}</span></div>` : ''}
      ${avisoLocal()}
      <a class="btn" href="#finalizar">Finalizar compra</a>
      <button class="btn sec" data-pedir style="margin-top:10px">${icoWhats()} Pedir pelo WhatsApp</button>
      <button class="lnk" data-esvaziar>Esvaziar carrinho</button>
      ${SELO}
      ${linhaTrocas()}
    </div>
    </div>
    ${sug.length ? `<section class="faixa"><h2>Combine com</h2><div class="trilho">${sug.map(card).join('')}</div></section>` : ''}`;
}
function telaLoja() {
  return `
    <h1 class="sr">${esc(loja.nome)}</h1>
    <div class="lojab">
      <div class="cab"><img src="assets/marca/logo-branco.png" alt="${esc(loja.nome)}">${loja.slogan ? `<p>${esc(loja.slogan)}</p>` : ''}</div>
      <a class="btn" href="${linkWhats('Olá! Vim pelo catálogo.')}" target="_blank" rel="noopener">${icoWhats()} Falar no WhatsApp</a>
      ${loja.instagram ? `<a class="btn sec" href="https://instagram.com/${esc(loja.instagram)}" target="_blank" rel="noopener">Instagram @${esc(loja.instagram)}</a>` : ''}
      ${loja.cidade ? `<p class="muted" style="text-align:center">${esc(loja.cidade)}</p>` : ''}
      ${PROVA ? `<div class="confia">${provaNumeros()}${PROVA.cnpj ? `<p>CNPJ ${esc(PROVA.cnpj)}</p>` : ''}</div>` : ''}
      ${linhaPrazo()}${linhaTrocas()}
      <div class="passos">
        <strong>Como comprar</strong>
        <div><b>1</b><span>Escolha o produto e o tamanho.</span></div>
        <div><b>2</b><span>Peça direto pelo WhatsApp ou junte tudo no carrinho.</span></div>
        <div><b>3</b><span>Combine entrega e pagamento com a loja.</span></div>
      </div>
      <a class="lnk-p" href="privacidade.html" style="justify-content:center">Política de privacidade</a>
    </div>`;
}

// trocas e devoluções (link do rodapé): o texto vem do painel (Recursos de venda > Trocas)
function telaTrocas() {
  const txt = tem('trocas') ? String(V.trocas.texto || '').trim() : '';
  return `<div class="tit"><h1>Trocas e devoluções</h1></div>
    <div class="lojab">
      ${txt ? `<p style="white-space:pre-line;line-height:1.6">${esc(txt)}</p>` : '<p class="muted">Fale com a loja para combinar a troca.</p>'}
      <a class="btn" href="${linkWhats('Olá! Quero falar sobre uma troca.')}" target="_blank" rel="noopener">${icoWhats()} Falar no WhatsApp</a>
    </div>`;
}

/* finalizar compra: entrega, dados e pagamento */
const CK_KEY = 'b13-cliente';
const ck = { cep: '', opcoes: null, freteId: '', carregando: false, erro: '', simulado: false, metodo: 'pix', cupom: null, cupomTxt: '', cupomErro: '', nome: '', telefone: '', cpf: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' };
try { Object.assign(ck, JSON.parse(localStorage.getItem(CK_KEY)) || {}, { opcoes: null, carregando: false, erro: '', cupomErro: '', erroPag: '' }); } catch {}
// o CPF não entra: fica só na memória enquanto a página está aberta (LGPD)
const CAMPOS_CK = ['cep', 'freteId', 'freteCep', 'metodo', 'valorCartao', 'pixNoCheckout', 'cupomTxt', 'nome', 'telefone', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
const salvarCk = () => gravar(CK_KEY, Object.fromEntries(CAMPOS_CK.map((k) => [k, ck[k]])));
if (ck.cpf) { ck.cpf = ''; salvarCk(); } // apaga o CPF guardado por versões antigas do site
const freteEscolhido = () => ck.opcoes?.find((o) => o.id === ck.freteId);
const fmtCep = (c) => { const d = soDigitos(c); return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5, 8) : d; };
// preço de uma linha da sacola: produto (com promoção) + personalização
const PERS = persDe(loja);
const PATCHES = ligado(PERS) ? patchesDe(PERS) : [];
const precoLinha = (i) => precoComPers(precoAtual(porId(i.id)), PERS, i);
const persTxt = (pe) => [pe.nome, pe.numero, pe.patch && `patch ${pe.patch}`].filter(Boolean).join(' ');
const contaSacola = (metodo = ck.metodo) => calcularPedido(loja, sacola.map((i, k) => ({ preco: precoLinha(i), qtd: i.qtd, categoria: porId(i.id).categoria, idx: k })), ck.cupom, metodo);
const subtotalSacola = () => contaSacola().bruto;
// transportadora: o nome já diz a empresa (nomeFrete); o detalhe é só o prazo
const detalheFrete = (o) => (o.tipo === 'transportadora' ? (o.prazo ? `até ${o.prazo} ${Number(o.prazo) === 1 ? 'dia útil' : 'dias úteis'}` : '') : o.detalhe || '');
// opções de frete: retirada, entrega local e 3 transportadoras à mostra; o resto atrás de "Ver mais opções (N)"
function opcoesFreteHtml() {
  const { visiveis, resto } = fretesVisiveis(ck.opcoes, ck.freteId);
  const op = (o) => `
          <label class="op ${o.id === ck.freteId ? 'on' : ''}"><input type="radio" name="frete" value="${esc(o.id)}" ${o.id === ck.freteId ? 'checked' : ''}>
            <span class="m"><b>${esc(nomeFrete(o))}</b><small>${esc(detalheFrete(o))}</small></span><span class="v">${o.preco ? brl(o.preco) : 'Grátis'}</span></label>`;
  const lista = ck.verMaisFrete ? [...visiveis, ...resto].sort((a, b) => ck.opcoes.indexOf(a) - ck.opcoes.indexOf(b)) : visiveis;
  return `<div class="opcoes" id="fretesOp">${lista.map(op).join('')}</div>${resto.length
    ? `<button type="button" class="lnk-mais" data-maisfrete aria-expanded="${!!ck.verMaisFrete}" aria-controls="fretesOp">${ck.verMaisFrete ? 'Ver menos opções' : `Ver mais opções (${resto.length})`}</button>` : ''}`;
}

// % do Pix no checkout: 0 quando o Worker avisa que a InfinitePay não pode dar o desconto só no Pix
// (sem a chave de API ele cobra o preço de cartão). Sem resposta do Worker (demonstração) vale o do painel.
const pixCk = () => (ck.pixNoCheckout === false ? 0 : pixPct());
// texto do botão de pagar conforme a forma escolhida (o valor aparece ao lado)
const rotuloPagar = (metodo) => (metodo === 'pix' ? 'Pagar no Pix' : metodo === 'cartao' ? 'Pagar no cartão' : metodo === 'misto' ? 'Pagar em 2 partes' : 'Pagar');
const numBr = (t) => { const n = parseFloat(String(t || '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isNaN(n) ? 0 : n; };
const fmtValor = (n) => (n ? n.toFixed(2).replace('.', ',') : '');
// conta da tela de pagamento. Pix + cartão: o desconto do Pix vale só na parte do Pix (assets/data.js, pagamentoMisto)
function contaPagamento() {
  const frete = freteEscolhido()?.preco || 0;
  if (ck.metodo !== 'misto') { const c = contaSacola(); return { conta: c, total: Math.round((c.total + frete) * 100) / 100, descontoPix: c.descontoPix, pctPix: c.pix, mx: null }; }
  const c = contaSacola('cartao');
  if (!(numBr(ck.valorCartao) > 0)) ck.valorCartao = fmtValor(Math.round((c.total + frete) / 2));
  const mx = pagamentoMisto(loja, c, frete, numBr(ck.valorCartao), !pixCk());
  return { conta: c, total: mx.total, descontoPix: mx.descontoPix, pctPix: mx.pct, mx };
}
function resumoPagHtml() {
  const { conta, total, descontoPix, pctPix, mx } = contaPagamento();
  const op = freteEscolhido();
  return `<div class="l" style="margin-top:12px"><span>Produtos</span><span>${brl(conta.bruto)}</span></div>
        ${conta.desconto ? `<div class="l desc"><span>${esc(rotuloDesc(conta))}</span><span>− ${brl(conta.desconto)}</span></div>` : ''}
        ${descontoPix ? `<div class="l desc"><span>Desconto no Pix (${pctPix}%${mx ? ' na parte do Pix' : ''})</span><span>− ${brl(descontoPix)}</span></div>` : ''}
        <div class="l"><span>Frete</span><span>${op ? (op.preco ? brl(op.preco) : 'Grátis') : '—'}</span></div>
        <div class="l t"><span>Total</span><span>${brl(total)}</span></div>
        ${mx ? `<div class="mx-partes"><div><span>1º no Pix</span><b>${brl(mx.pix)}</b></div><div><span>2º no cartão</span><b>${brl(mx.cartao)}</b></div></div>` : ''}`;
}
function telaFinalizar() {
  if (!sacola.length) return telaSacola();
  if (!pixCk() && ck.metodo === 'pix') ck.metodo = 'cartao';
  const conta = contaSacola();
  const sub = conta.bruto;
  const pecas = conta.pecas;
  const op = freteEscolhido();
  const entrega = op && op.tipo !== 'retirada';
  const campo = (id, rot, extra = '') => `<label class="cmp"><span>${rot}</span><input data-ck="${id}" value="${esc(ck[id])}" ${extra}></label>`;
  const totalFinal = contaPagamento().total;
  const noPixTxt = ck.metodo === 'pix' && pixCk() ? ' no Pix' : '';
  const pagarTxt = rotuloPagar(ck.metodo);
  const cupomSugerido = camp?.cupom && sacola.some((i) => naCampanha(porId(i.id))) ? camp.cupom : '';
  return `
    <div class="tit"><a href="#sacola" class="voltar-lnk">${ico('voltar', 18)} Carrinho</a><h1>Finalizar compra</h1><p>${pecas} ${pecas === 1 ? 'peça' : 'peças'} · ${brl(sub)}</p></div>
    <div class="fin">
      <section class="passo"><h2><b>1</b> Entrega</h2>
        ${barraFrete(sub)}
        <div class="cep-l"><input data-ck="cep" id="ckCep" aria-label="CEP de entrega" inputmode="numeric" autocomplete="postal-code" maxlength="9" placeholder="Seu CEP" value="${esc(fmtCep(ck.cep))}"><button class="btn mini" data-cotar>Calcular</button></div>
        <a class="lnk-p" href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noopener">Não sei meu CEP</a>
        ${ck.carregando ? '<p class="muted" style="padding:14px 0">Calculando o frete…</p>' : ''}
        ${ck.erro ? `<p class="erro-ck">${esc(ck.erro)}</p>` : ''}
        ${ck.opcoes && !ck.carregando ? `${opcoesFreteHtml()}
          ${ck.simulado ? '<p class="muted" style="font-size:13px;margin-top:8px">Valores simulados (modo demonstração).</p>' : ''}` : ''}
      </section>
      <section class="passo"><h2><b>2</b> Seus dados</h2>
        <p class="aviso-lgpd">Usamos seus dados só para entregar e falar sobre o pedido. Eles só são enviados quando você toca em Pagar ou em WhatsApp. <a href="privacidade.html">Política de privacidade</a></p>
        ${campo('nome', 'Nome completo', 'autocomplete="name"')}
        ${campo('telefone', 'WhatsApp com DDD', 'inputmode="tel" autocomplete="tel" placeholder="(73) 99999-9999"')}
        ${op?.tipo === 'transportadora' ? campo('cpf', 'CPF (vai na etiqueta de envio)', 'inputmode="numeric" maxlength="14" placeholder="000.000.000-00"') : ''}
        ${entrega ? `
          <div class="dupla-ck">${campo('rua', 'Rua', 'autocomplete="address-line1"')}${campo('numero', 'Número', 'inputmode="numeric"')}</div>
          ${campo('complemento', 'Complemento', 'placeholder="Opcional"')}
          ${campo('bairro', 'Bairro')}
          <div class="dupla-ck">${campo('cidade', 'Cidade')}${campo('uf', 'UF', 'maxlength="2"')}</div>` : ''}
      </section>
      <section class="passo"><h2><b>3</b> Pagamento</h2>
        ${ck.cupom
          ? `<div class="cupom-ok">${ico('check', 18)}<span>Cupom <b>${esc(ck.cupom.codigo)}</b> · ${ck.cupom.pct}% de desconto</span><button data-tirarcupom>Tirar</button></div>`
          : cupomAberto(cupomSugerido)
          ? `<div class="cep-l cupom-l" id="cupomBox"><input data-ck="cupomTxt" aria-label="Cupom de desconto" placeholder="Cupom de desconto" autocapitalize="characters" autocomplete="off" value="${esc(ck.cupomTxt || cupomSugerido)}"><button class="btn sec mini" data-cupom>Aplicar</button></div>`
          : `<button class="lnk-cupom" data-abrircupom aria-expanded="false" aria-controls="cupomBox">${ico('cupom', 18)} Tenho um cupom</button>`}
        ${ck.cupomErro ? `<p class="erro-ck" style="margin:6px 0 4px">${esc(ck.cupomErro)}</p>` : ''}
        ${ck.cupom && conta.regra === 'progressivo' ? `<p class="muted" style="font-size:13px;margin-top:6px">O combo (${esc(rotuloDesc(conta))}) dá mais desconto que o cupom, então vale ele. Os dois não somam.</p>` : ''}
        <div class="opcoes metodos">
          ${pixCk() ? `<label class="op ${ck.metodo === 'pix' ? 'on' : ''}"><input type="radio" name="metodo" value="pix" ${ck.metodo === 'pix' ? 'checked' : ''}><span class="m"><b>Pix</b><small>${pixCk()}% de desconto · aprovação na hora</small></span><span class="v">${brl(contaSacola('pix').total)}</span></label>` : ''}
          <label class="op ${ck.metodo === 'cartao' ? 'on' : ''}"><input type="radio" name="metodo" value="cartao" ${ck.metodo === 'cartao' ? 'checked' : ''}><span class="m"><b>${pixCk() ? 'Cartão de crédito' : 'Pix ou cartão'}</b><small>${TXT_PARC}</small></span><span class="v">${brl(contaSacola('cartao').total)}</span></label>
          <label class="op ${ck.metodo === 'misto' ? 'on' : ''}"><input type="radio" name="metodo" value="misto" ${ck.metodo === 'misto' ? 'checked' : ''}><span class="m"><b>Pix + cartão</b><small>Divida o valor em 2 formas${pixCk() ? ` · ${pixCk()}% off na parte do Pix` : ''}</small></span></label>
          ${ck.metodo === 'misto' ? `<div class="mx-box">
            <label class="cmp"><span>Quanto você quer passar no cartão?</span><div class="mx-in"><i>R$</i><input data-ck="valorCartao" inputmode="decimal" value="${esc(ck.valorCartao)}" placeholder="0,00"></div></label>
            <p class="mx-nota">O resto vai no Pix. Você paga primeiro o Pix e, em seguida, o cartão. O pedido é confirmado quando as duas partes forem pagas.</p>
          </div>` : ''}
        </div>
        <div id="ckTot">${resumoPagHtml()}</div>
        ${ck.metodo === 'pix' && pixCk() ? `<p class="muted aviso-pix" role="note" style="font-size:13px;margin-top:8px">O desconto do Pix é aplicado na próxima tela, ao pagar no Pix. No cartão vale o preço de cartão.</p>` : ''}
        ${ck.erroPag ? `<div class="erro-pag" id="erroPag">${ico('alerta', 20)}<div><b>Não deu para abrir o pagamento agora.</b><span>Seu pedido não se perde: mande pelo WhatsApp que a loja finaliza com você na hora.</span>
          <button class="btn" data-whatsfin style="margin-top:12px">${icoWhats()} Finalizar pelo WhatsApp</button><button class="lnk" data-pagar>Tentar pagar de novo</button></div></div>` : ''}
        <button class="btn pagar-in" id="btPagar" data-pagar style="margin-top:16px${ck.erroPag ? ';display:none' : ''}">${pagarTxt} · ${brl(totalFinal)}</button>
        ${SELO}
        <button class="btn sec" data-whatsfin style="margin-top:14px">${icoWhats()} Prefiro combinar pelo WhatsApp</button>
      </section>
    </div>
    <div class="ck-barra" role="region" aria-label="Total e pagamento">
      <div class="ck-tot"><small>Total${noPixTxt}${op ? '' : ' sem frete'}</small><b id="ckBarTot">${brl(totalFinal)}</b></div>
      <button class="btn" data-pagar ${ck.erroPag ? 'hidden' : ''}>${pagarTxt}</button>
    </div>`;
}
// cupom recolhido atrás de "Tenho um cupom": abre sozinho quando já tem código digitado, sugerido ou com erro
const cupomAberto = (sugerido) => !!(ck.cupomAberto || ck.cupomTxt || sugerido || ck.cupomErro);
// frete: a cotação fica guardada por CEP + sacola (voltar à tela não espera de novo)
// e o endereço (ViaCEP) é buscado ao mesmo tempo, sem atrasar as opções de entrega
const cacheFrete = new Map();
const chaveFrete = (cep) => cep + '|' + sacola.map((i) => `${i.id}~${i.tam}~${i.qtd}~${i.pers ? 1 : 0}~${i.modelo || ''}`).join(',');
function cotarCedo() { const cep = soDigitos(ck.cep); if (cep.length === 8 && sacola.length && !cacheFrete.has(chaveFrete(cep))) cacheFrete.set(chaveFrete(cep), srv.cotar(cep, sacola)); }
async function cotarFrete() {
  const cep = soDigitos(ck.cep);
  if (cep.length !== 8) { ck.erro = 'Digite o CEP com 8 números.'; ck.opcoes = null; return render(); }
  const chave = chaveFrete(cep);
  if (!cacheFrete.has(chave)) cacheFrete.set(chave, srv.cotar(cep, sacola));
  if (!ck.rua || ck.cepEnd !== cep) buscarEndereco(cep).then((e) => { if (e && soDigitos(ck.cep) === cep) { Object.assign(ck, e, { cepEnd: cep }); salvarCk(); if (aba === 'finalizar' && !ck.carregando) render(); } });
  ck.carregando = true; ck.erro = ''; render();
  try {
    const r = await cacheFrete.get(chave);
    ck.opcoes = r.opcoes; ck.simulado = !!r.simulado;
    // Worker sem a chave da InfinitePay: não oferece Pix com desconto (o link sai a preço de cartão)
    ck.pixNoCheckout = r.pixNoCheckout === false ? false : undefined;
    // CEP novo (ou escolha que não existe mais): marca a entrega local, ou a transportadora mais barata (assets/data.js)
    if (ck.freteCep !== cep) ck.verMaisFrete = false; // CEP novo: lista curta de novo
    if (!freteEscolhido() || ck.freteCep !== cep) ck.freteId = freteInicial(r.opcoes);
    ck.freteCep = cep;
  } catch (e) {
    cacheFrete.delete(chave); ck.erro = msgErroFrete(e);
    // retirada e entrega local que já estavam na tela para este CEP continuam (não dependem do Worker)
    const locais = ck.freteCep === cep ? (ck.opcoes || []).filter((o) => o.tipo !== 'transportadora') : [];
    ck.opcoes = locais.length ? locais : null;
    if (locais.length && !freteEscolhido()) ck.freteId = freteInicial(locais);
  }
  ck.carregando = false; salvarCk(); render();
}
async function pagarAgora(b) {
  const op = freteEscolhido();
  const faltando = !op ? (ck.opcoes ? ['cep', 'Escolha a forma de entrega'] : ['cep', 'Calcule o frete com o seu CEP'])
    : ck.nome.trim().length < 3 ? ['nome', 'Informe seu nome']
    : soDigitos(ck.telefone).length < 10 ? ['telefone', 'Informe seu WhatsApp com DDD']
    : op.tipo === 'transportadora' && !cpfValido(ck.cpf) ? ['cpf', 'Informe um CPF válido. Ele vai na etiqueta de envio']
    : op.tipo !== 'retirada' && ['rua', 'numero', 'bairro', 'cidade', 'uf'].find((k) => !String(ck[k]).trim());
  if (faltando) {
    const [k, msg] = Array.isArray(faltando) ? faltando : [faltando, 'Complete o endereço de entrega'];
    toast(msg); $(`[data-ck="${k}"]`)?.focus(); return;
  }
  const cp = contaPagamento();
  if (cp.mx && !cp.mx.ok) { toast(`No Pix + cartão, cada parte precisa ter pelo menos ${brl(MIN_PARTE)}`); $('[data-ck="valorCartao"]')?.focus(); return; }
  ck.erroPag = '';
  // LGPD: nome e WhatsApp só vão para a ficha do visitante depois desta ação explícita
  rs.contato(ck.nome, ck.telefone);
  b.disabled = true; b.textContent = 'Abrindo o pagamento…';
  try {
    const r = await srv.pagar({
      itens: sacola, cep: ck.cep, freteId: ck.freteId,
      cupom: ck.cupom?.codigo || '', metodo: ck.metodo, ...(cp.mx ? { valorCartao: cp.mx.cartao } : {}),
      cliente: { nome: ck.nome.trim(), telefone: ck.telefone, ...(op.tipo === 'transportadora' ? { cpf: soDigitos(ck.cpf) } : {}) },
      endereco: op.tipo === 'retirada' ? null : { rua: ck.rua, numero: ck.numero, complemento: ck.complemento, bairro: ck.bairro, cidade: ck.cidade, uf: ck.uf }
    });
    location.href = r.url;
  } catch (e) {
    ck.erroPag = e.message; render();
    $('#erroPag')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
$('#tela').addEventListener('input', (e) => {
  const k = e.target.dataset.ck;
  if (!k) return;
  ck[k] = e.target.value;
  if (k === 'valorCartao') {
    const t = $('#ckTot'); if (t) t.innerHTML = resumoPagHtml();
    const tot = brl(contaPagamento().total);
    const bt = $('#btPagar'); if (bt) bt.textContent = `${rotuloPagar('misto')} · ${tot}`;
    const bb = $('#ckBarTot'); if (bb) bb.textContent = tot;
  }
  if (k === 'cep') {
    const d = soDigitos(ck.cep);
    if (d.length === 8 && d !== ck.cepCotado) { ck.cepCotado = d; ck.cep = d; cotarFrete(); }
  }
  salvarCk();
});
$('#tela').addEventListener('change', (e) => {
  if (e.target.id === 'ordem') { f.ordem = e.target.value; return render(); }
  if (e.target.name === 'metodo') { ck.metodo = e.target.value; salvarCk(); return render(); }
  if (e.target.name !== 'frete') return;
  ck.freteId = e.target.value; salvarCk(); render();
});

/* volta do pagamento */
const pd = { q: null, carregando: false, res: null, erro: '' };
function telaPedido() {
  const q = pd.q || {};
  if (q.demo === 'pagar') {
    return `<div class="tit"><h1>Pagamento</h1><p>Pedido ${esc(q.pedido)}${q.parte ? ` · parte no ${q.parte === 'P' ? 'Pix' : 'cartão'}` : ''}</p></div>
      <div class="fin"><section class="passo">
        <p class="aviso-demo">Modo demonstração. Com tudo ligado, aqui abre a página segura da InfinitePay, com Pix e cartão (${TXT_PARC}).</p>
        <button class="btn" data-sim="pix" style="margin-top:16px">Simular pagamento com Pix</button>
        <button class="btn sec" data-sim="credit_card" style="margin-top:10px">Simular pagamento com cartão</button>
      </section></div>`;
  }
  if (pd.carregando) return `<div class="vazio2"><div class="ic">${ico('sacola', 30)}</div><b>Confirmando o pagamento…</b></div>`;
  const r = pd.res;
  if (!r) return `<div class="vazio2"><b>Não deu para confirmar agora</b>${esc(pd.erro)}<button class="btn mini" data-reconfirmar style="margin-top:6px">Tentar de novo</button></div>`;
  const avisar = linkWhats(`Olá! ${r.pago ? 'Acabei de pagar' : 'Tentei pagar'} o pedido *${r.pedido}* pelo site (${brl(r.total)}).`);
  // Pix + cartão: o preço gravado das peças já tem o desconto do Pix espalhado; aqui mostra o preço antes dele
  const somaIt = (r.itens || []).reduce((t, i) => t + i.preco * i.qtd, 0);
  const fx = r.partes && r.descontoPix && somaIt > 0 ? (somaIt + r.descontoPix) / somaIt : 1;
  const itens = `<div class="itens">${(r.itens || []).map((i) => `<div class="mini-i"><span>${i.qtd}x ${esc(i.nome)} <small>${esc(i.modelo ? rotuloVar(i.tam, i.modelo) : i.tam)}</small></span><span>${brl((fx !== 1 && !r.desconto && i.cheio ? (i.brinde ? 0 : i.cheio) : Math.round(i.preco * fx * 100) / 100) * i.qtd)}</span></div>`).join('')}
    ${r.desconto ? `<div class="mini-i"><span>${r.cupom ? 'Cupom ' + esc(r.cupom.codigo) : 'Combo'}</span><span>− ${brl(r.desconto)}</span></div>` : ''}
    ${r.descontoPix ? `<div class="mini-i"><span>Desconto no Pix</span><span>− ${brl(r.descontoPix)}</span></div>` : ''}
    <div class="mini-i"><span>${esc(r.frete?.nome || 'Entrega')}</span><span>${r.frete?.preco ? brl(r.frete.preco) : 'Grátis'}</span></div>
    <div class="mini-i t"><span>Total</span><span>${brl(r.total)}</span></div></div>`;
  if (r.pago)
    return `<div class="ok-pg"><div class="ic-ok">${ico('check', 38)}</div><h1>Pagamento aprovado</h1><p>Pedido <b>${esc(r.pedido)}</b>. A loja já recebeu e vai separar tudo.</p></div>
      ${itens}
      <div class="fin" style="padding-top:4px">
        <a class="btn" href="${avisar}" target="_blank" rel="noopener">${icoWhats()} Falar com a loja</a>
        ${r.recibo ? `<a class="btn sec" href="${esc(r.recibo)}" target="_blank" rel="noopener" style="margin-top:10px">Ver comprovante</a>` : ''}
        <a class="lnk" href="#inicio">Voltar ao catálogo</a>
      </div>`;
  if (Array.isArray(r.partes)) {
    const pagas = r.partes.filter((x) => x.pago).length;
    const nome = (x) => (x.metodo === 'pix' ? 'Pix' : 'cartão');
    return `<div class="ok-pg"><div class="ic-ok ${pagas ? '' : 'esp'}">${ico(pagas ? 'check' : 'alerta', 34)}</div><h1>${pagas ? `Parte no ${nome(r.partes.find((x) => x.pago))} paga` : 'Pagamento ainda não confirmado'}</h1><p>Pedido <b>${esc(r.pedido)}</b>. ${pagas ? 'Agora falta só a outra parte para confirmar o pedido.' : 'Se você já pagou, aguarde alguns segundos e confira de novo.'}</p></div>
      <div class="fin" style="padding-top:0"><div class="partes-pg">${r.partes.map((x, k) => `<div class="pt ${x.pago ? 'ok' : ''}"><span>${k + 1}ª parte · ${nome(x)}</span><b>${brl(x.valor)}</b>${x.pago ? `<em>${ico('check', 16)} Paga</em>` : x.link ? `<a class="btn" href="${esc(x.link)}">Pagar ${brl(x.valor)} no ${nome(x)}</a>` : ''}</div>`).join('')}</div></div>
      ${itens}
      <div class="fin" style="padding-top:4px">
        <button class="btn sec" data-reconfirmar>Conferir de novo</button>
        <a class="btn sec" href="${avisar}" target="_blank" rel="noopener" style="margin-top:10px">${icoWhats()} Falar com a loja</a>
      </div>`;
  }
  return `<div class="ok-pg"><div class="ic-ok esp">${ico('alerta', 34)}</div><h1>Pagamento ainda não confirmado</h1><p>Pedido <b>${esc(r.pedido)}</b>. Se você já pagou, aguarde alguns segundos e confira de novo.</p></div>
    ${itens}
    <div class="fin" style="padding-top:4px">
      <button class="btn" data-reconfirmar>Conferir de novo</button>
      <a class="btn sec" href="${avisar}" target="_blank" rel="noopener" style="margin-top:10px">${icoWhats()} Falar com a loja</a>
    </div>`;
}
async function confirmarPedido() {
  pd.carregando = true; pd.erro = ''; render();
  try {
    pd.res = await srv.confirmar(pd.q);
    if (pd.res.pago) {
      // sai da sacola o que foi pago: produto + tamanho + versão
      const vendidos = new Set((pd.res.itens || []).map((i) => i.id + '|' + i.tam + '|' + (i.modelo || '')));
      sacola = sacola.filter((i) => !vendidos.has(i.id + '|' + i.tam + '|' + (i.modelo || ''))); gravar('b13-sacola', sacola); desenharAbas();
      rs.comprou(pd.res.pedido, sacola);
      ck.opcoes = null; ck.freteId = ''; ck.cupom = null; ck.cupomTxt = '';
      // Purchase no Pixel, uma vez por pedido
      const k = 'b13-px-' + pd.res.pedido;
      if (!localStorage.getItem(k)) { px('Purchase', { value: pd.res.total, content_type: 'product', content_ids: (pd.res.itens || []).map((i) => i.id), num_items: (pd.res.itens || []).reduce((t, i) => t + i.qtd, 0) }); gravar(k, 1); }
    }
  } catch (e) { pd.res = null; pd.erro = e.message; }
  pd.carregando = false; render();
}
function simularPagamento(metodo) {
  pd.q = { pedido: pd.q.pedido, ...(pd.q.parte ? { parte: pd.q.parte } : {}), transaction_nsu: 'DEMO' + Date.now(), slug: 'demo', capture_method: metodo };
  history.replaceState(null, '', `${location.pathname}?${new URLSearchParams(pd.q)}`);
  confirmarPedido();
}

/* cliques dentro das telas */
$('#tela').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if ('filtro' in d) return abrirFiltros();
  if ('meutam' in d) return abrirMeuTam();
  if (d.pf) return abrirFotoProva(d.pf);
  if (d.ligat !== undefined) { ligaTimes = d.ligat; const el = $('#timesS'); if (!el) return; const x = el.querySelector('.lg-t').scrollLeft; el.innerHTML = el.querySelector('h2').outerHTML + timesCorpo(); const t = el.querySelector('.lg-t'); t.scrollLeft = x; const on = t.querySelector('.lg.on'); t.scrollTo({ left: on.offsetLeft - t.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' }); return; }
  if ('limpar' in d) { zerarFiltros(); guardarMeuTam(''); f.q = ''; $('#q').value = ''; fecharBusca(); return render(); }
  if (d.cat !== undefined) { f.cat = d.cat; f.promo = false; f.tams.clear(); if (d.cat && d.cat !== 'camisa') f.ligas.clear(); return render(); }
  if (d.liga !== undefined) { if (!d.liga) f.ligas.clear(); else if (f.ligas.has(d.liga) && f.ligas.size === 1) f.ligas.clear(); else { f.ligas.clear(); f.ligas.add(d.liga); } return render(); }
  if (d.menos !== undefined) {
    const i = sacola[+d.menos];
    if (--i.qtd <= 0) sacola.splice(+d.menos, 1);
    salvarSacola(); return render();
  }
  if (d.mais !== undefined) { sacola[+d.mais].qtd++; salvarSacola(); return render(); }
  if ('esvaziar' in d) { sacola = []; salvarSacola(); return render(); }
  if ('pedir' in d) return pedirSacola();
  if ('cotar' in d) return cotarFrete();
  if ('maisfrete' in d) { ck.verMaisFrete = !ck.verMaisFrete; render(); return $('[data-maisfrete]')?.focus(); }
  if ('pagar' in d) return pagarAgora(b);
  if ('whatsfin' in d) return pedirSacola(true);
  if ('cupom' in d) return aplicarCupom(b);
  if ('abrircupom' in d) { ck.cupomAberto = true; render(); return $('#cupomBox input')?.focus(); }
  if ('tirarcupom' in d) { ck.cupom = null; ck.cupomTxt = ''; ck.cupomErro = ''; return render(); }
  if (d.sim) return simularPagamento(d.sim);
  if ('reconfirmar' in d) return confirmarPedido();
});
async function aplicarCupom(b) {
  b.disabled = true; b.textContent = '…';
  ck.cupomTxt = b.previousElementSibling?.value || ck.cupomTxt;
  try { ck.cupom = await srv.cupom(ck.cupomTxt); ck.cupomErro = ''; toast(`Cupom aplicado: ${ck.cupom.pct}% de desconto`); }
  catch (e) { ck.cupom = null; ck.cupomErro = e.message; }
  render();
}
function pedirSacola(comEntrega) {
  const base = location.href.split('#')[0].split('?')[0];
  const conta = contaSacola(comEntrega ? ck.metodo : 'cartao');
  let total = conta.total;
  const linhas = sacola.map((i) => {
    const p = porId(i.id);
    api.contar(p.id, 'whats');
    return `${i.qtd}x *${p.nome}*\n${i.modelo ? `Versão: ${i.modelo}\n` : ''}Tamanho: ${i.tam}${i.pers ? `\nPersonalizar: ${persTxt(i.pers)}` : ''} · ${brl(precoLinha(i) * i.qtd)}\n${base}#p/${p.id}`;
  });
  let txt = `Olá! Quero fazer este pedido pelo catálogo:\n\n${linhas.join('\n\n')}`;
  const op = comEntrega && ck.opcoes?.find((o) => o.id === ck.freteId);
  if (op) {
    total += op.preco;
    txt += `\n\nEntrega: ${nomeFrete(op)} · ${op.preco ? brl(op.preco) : 'grátis'}`;
    if (op.tipo !== 'retirada' && ck.rua) txt += `\n${ck.rua}, ${ck.numero}${ck.complemento ? ' ' + ck.complemento : ''} · ${ck.bairro} · ${ck.cidade}/${ck.uf} · CEP ${ck.cep}`;
  }
  if (comEntrega && ck.nome) txt += `\nNome: ${ck.nome}`;
  if (conta.desconto) txt += `\n${rotuloDesc(conta)}: − ${brl(conta.desconto)}`;
  if (conta.descontoPix) txt += `\nDesconto no Pix: − ${brl(conta.descontoPix)}`;
  txt += `\n\n*Total: ${brl(total)}*`;
  rs.pedidoWhats();
  if (comEntrega) rs.contato(ck.nome, ck.telefone);
  window.open(linkWhats(txt), '_blank', 'noopener');
}

/* busca */
$('#btnBusca').onclick = () => { $('#top').classList.add('buscando'); $('#q').focus(); };
function fecharBusca() { $('#top').classList.remove('buscando'); }
$('#qx').onclick = (e) => { e.preventDefault(); f.q = ''; $('#q').value = ''; fecharBusca(); render(); };
$('#q').oninput = (e) => {
  f.q = e.target.value;
  if (aba !== 'comprar') { zerarFiltros(); irPara('comprar'); } else render();
};

/* filtros */
const ORDEM_TAM = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG'];
const ordTam = (a, b) => {
  const ia = ORDEM_TAM.indexOf(a), ib = ORDEM_TAM.indexOf(b);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  return a.localeCompare(b, 'pt-BR', { numeric: true });
};
function abrirFiltros() {
  const base = filtrar('tudo');
  const tams = [...new Set(base.flatMap((p) => p.variacoes.filter((v) => v.qtd > 0 && !p.esgotadoManual).map((v) => v.tam)))].sort(ordTam);
  const times = [...new Set(base.map((p) => p.time).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const ligas = ligasDe(base);
  const versoes = VERSOES.filter((v) => base.some((p) => p.versao === v));
  // versões da chuteira (Futsal, Society, Campo...) que têm estoque, na ordem do cadastro
  const modelos = [...new Set(base.flatMap((p) => modelosDe(p).filter((m) => !p.esgotadoManual && p.variacoes.some((v) => v.modelo === m && v.qtd > 0))))];
  const temPromo = base.some(emPromo);
  const grupo = (titulo, itens, set, chave) =>
    itens.length ? `<div class="sec-t">${titulo}</div><div class="chips">${itens.map((t) => `<button class="chip ${set.has(t) ? 'on' : ''}" data-${chave}="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : '';
  const desenhar = () => {
    const n = filtrar().length;
    $('#folha').innerHTML = `
      <div class="folha-h">Filtrar<button class="icon-btn" data-fechar aria-label="Fechar">${ico('fechar')}</button></div>
      <div class="folha-c">
        ${grupo('Tamanho', tams, f.tams, 'tam')}
        ${grupo('Liga', ligas, f.ligas, 'liga')}
        ${grupo('Versão', versoes, f.versoes, 'versao')}
        ${grupo(versoes.length ? 'Versão da chuteira' : 'Versão', modelos, f.modelos, 'mod')}
        ${grupo('Time', times, f.times, 'time')}
        ${temPromo ? `<label class="sw" style="margin-top:12px"><span>Só promoções</span><input type="checkbox" id="fPromo" ${f.promo ? 'checked' : ''}></label>` : ''}
      </div>
      <div class="folha-f"><button class="btn sec" data-zerar>Limpar</button><button class="btn" data-fechar>Ver ${n} ${n === 1 ? 'produto' : 'produtos'}</button></div>`;
  };
  desenhar();
  $('#folha').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tam) toggle(f.tams, b.dataset.tam);
    else if (b.dataset.time) toggle(f.times, b.dataset.time);
    else if (b.dataset.liga) toggle(f.ligas, b.dataset.liga);
    else if (b.dataset.versao) toggle(f.versoes, b.dataset.versao);
    else if (b.dataset.mod) toggle(f.modelos, b.dataset.mod);
    else if ('zerar' in b.dataset) { f.tams.clear(); f.times.clear(); f.ligas.clear(); f.versoes.clear(); f.modelos.clear(); f.promo = false; guardarMeuTam(''); }
    else if ('fechar' in b.dataset) return fecharFiltros();
    desenhar(); render();
  };
  $('#folha').onchange = (e) => { if (e.target.id === 'fPromo') { f.promo = e.target.checked; desenhar(); render(); } };
  $('#veu').classList.add('on');
  $('#folha').classList.add('on');
}
// "Meu tamanho": escolhe um tamanho e a vitrine mostra só o que tem estoque nele
function abrirMeuTam() {
  const tams = [...new Set(produtos.flatMap((p) => (p.esgotadoManual ? [] : p.variacoes.filter((v) => v.qtd > 0).map((v) => v.tam))))].sort(ordTam);
  $('#folha').innerHTML = `
    <div class="folha-h">Meu tamanho<button class="icon-btn" data-fechar aria-label="Fechar">${ico('fechar')}</button></div>
    <div class="folha-c">
      <p class="muted" style="font-size:14px;margin:4px 0 14px">Mostramos só as peças que têm estoque no seu tamanho. Fica guardado só nesta aba do navegador.</p>
      <div class="chips meu-tams" role="group" aria-label="Tamanhos">${tams.map((t) => `<button class="chip ${f.meuTam === t ? 'on' : ''}" data-mt="${esc(t)}" aria-pressed="${f.meuTam === t}">${esc(t)}</button>`).join('')}</div>
    </div>
    <div class="folha-f"><button class="btn sec" data-mt="">Ver todos os tamanhos</button></div>`;
  $('#folha').onchange = null;
  $('#folha').onclick = (e) => {
    if (e.target.closest('[data-fechar]')) return fecharFiltros();
    const b = e.target.closest('[data-mt]');
    if (!b) return;
    guardarMeuTam(b.dataset.mt);
    fecharFiltros();
    if (aba !== 'comprar') irPara('comprar'); else render();
  };
  $('#veu').classList.add('on'); $('#folha').classList.add('on');
  ($('#folha [data-mt].on') || $('#folha [data-mt]'))?.focus();
}
// Guia de tamanhos: medidas aproximadas, em cm. Camisa: largura (axila a axila) x altura.
const GUIA = {
  Torcedor: [['P', 50, 70], ['M', 53, 72], ['G', 56, 74], ['GG', 59, 76], ['XG', 62, 78], ['XGG', 65, 80]],
  Jogador: [['P', 48, 69], ['M', 51, 71], ['G', 54, 73], ['GG', 57, 75], ['XG', 60, 77]],
  Feminina: [['P', 44, 62], ['M', 46, 64], ['G', 48, 66], ['GG', 50, 68]],
  Infantil: [['8', 40, 54], ['10', 42, 57], ['12', 44, 60], ['14', 46, 63]],
  pe: [['34', 22.5], ['35', 23], ['36', 23.5], ['37', 24.5], ['38', 25], ['39', 26], ['40', 26.5], ['41', 27], ['42', 28], ['43', 28.5], ['44', 29.5], ['45', 30]]
};
function abrirGuia(p) {
  const camisa = p.categoria === 'camisa';
  const tipo = camisa ? (GUIA[p.versao] ? p.versao : 'Torcedor') : 'pe';
  const linhas = GUIA[tipo];
  $('#folha').innerHTML = `
    <div class="folha-h">Guia de tamanhos<button class="icon-btn" data-fechar aria-label="Fechar">${ico('fechar')}</button></div>
    <div class="folha-c">
      ${camisa ? `<p class="muted" style="font-size:14px;margin:6px 0 14px">Camisa ${tipo === 'Torcedor' ? 'versão torcedor' : tipo.toLowerCase()}. Meça uma camisa sua deitada: <b>largura</b> de uma axila à outra e <b>altura</b> do ombro até a barra.</p>
        <table class="guia"><tr><th>Tamanho</th><th>Largura</th><th>Altura</th></tr>${linhas.map(([t, l, a]) => `<tr><td>${t}</td><td>${l} cm</td><td>${a} cm</td></tr>`).join('')}</table>
        ${tipo === 'Jogador' ? `<p class="muted" style="font-size:13px;margin-top:10px">${esc(DICA_JOGADOR)}</p>` : ''}`
      : `<p class="muted" style="font-size:14px;margin:6px 0 14px">Fique em pé sobre um papel e meça do calcanhar até a ponta do dedo maior.</p>
        <table class="guia"><tr><th>Número</th><th>Pé (cm)</th></tr>${linhas.map(([t, c]) => `<tr><td>${t}</td><td>${String(c).replace('.', ',')} cm</td></tr>`).join('')}</table>`}
      <p class="muted" style="font-size:13px;margin-top:14px">Medidas aproximadas: podem variar um pouco entre modelos. Na dúvida, chame a loja no WhatsApp.</p>
      ${tem('duvida') ? `<a class="btn sec" style="margin-top:14px" target="_blank" rel="noopener" href="${linkWhats(`Olá! Tenho uma dúvida sobre o tamanho desta peça:\n*${p.nome}*`)}">${icoWhats()} ${esc(TXT_DUVIDA)}</a>` : ''}
    </div>`;
  $('#folha').onclick = (e) => { if (e.target.closest('[data-fechar]')) fecharFiltros(); };
  $('#folha').onchange = null;
  $('#veu').classList.add('on'); $('#folha').classList.add('on');
}
const toggle = (s, v) => (s.has(v) ? s.delete(v) : s.add(v));
function fecharFiltros() { $('#veu').classList.remove('on'); $('#folha').classList.remove('on'); }
$('#veu').onclick = fecharFiltros;

/* página do produto */
let scrollAntes = 0;
// estoque do tamanho escolhido: "Só 2 no tamanho M" com 2 ou menos; acima disso não mostra nada (não há mais aviso genérico no card)
const avisoEstoque = (tam, q) => (escassez && tam && q > 0 && q <= 2 ? `Só ${q} no tamanho ${tam}` : '');
// preço da barra fixa do celular: o do Pix quando tem desconto, senão o cheio
const precoBarra = (v) => (pixPct() ? `${brl(noPix(v))} <small>no Pix</small>` : brl(v));
async function abrirProduto(id, soAtualizar = false) {
  const p = porId(id);
  if (!p) { location.hash = ''; return; }
  const pg = $('#pagina');
  if (!pg.classList.contains('on')) scrollAntes = scrollY;
  let tam = '';
  const esg = esgotado(p);
  // esgotado com "Aceita encomenda" ligado no painel: escolhe versão e tamanho e pede no WhatsApp (prazo na descrição)
  const enc = esg && !!p.encomenda;
  // versão da chuteira (Futsal, Society, Campo): escolhe a versão antes do tamanho. Sem versão: como sempre.
  const mods = modelosDe(p);
  const comMod = mods.length > 0;
  const temEstMod = (m) => (enc ? p.variacoes.some((v) => v.modelo === m) : !p.esgotadoManual && p.variacoes.some((v) => v.modelo === m && v.qtd > 0));
  const comEst = mods.filter(temEstMod);
  let modelo = comEst.length === 1 ? comEst[0] : ''; // só uma versão com estoque: já vem escolhida
  tam = tamUnico(p, modelo); // só um tamanho com estoque (na versão escolhida): já vem marcado também
  const botaoTam = (v) => { const pode = enc || (v.qtd > 0 && !p.esgotadoManual); const on = !!tam && v.tam === tam && pode; return `<button class="tam${on ? ' on' : ''}" data-t="${esc(v.tam)}" aria-pressed="${on}" ${pode ? '' : 'disabled'}>${esc(v.tam)}</button>`; };
  // tamanhos da versão escolhida (sem versão escolhida: o aviso para escolher)
  const tamsHtml = () => (!comMod ? p.variacoes.map(botaoTam).join('')
    : !modelo ? '<p class="sem-mod">Escolha a versão para ver os tamanhos</p>'
    : p.variacoes.filter((v) => v.modelo === modelo).map(botaoTam).join(''));
  const fav = () => favs.includes(p.id);
  const rel = sugestoes([p], new Set([p.id]));
  const podePers = ligado(PERS) && p.categoria === 'camisa' && !esg;
  let pers = null; // { nome, numero } quando o cliente marca a personalização
  const fx = comboVale(p) ? comboSelo : null;

  pg.innerHTML = `
    <div class="pg-top"><button class="icon-btn" data-voltar aria-label="Voltar">${ico('voltar')}</button><a href="#inicio" aria-label="${esc(loja.nome)}"><img src="assets/marca/simbolo-azul.png" alt="" style="height:30px"></a>
      <div class="dir"><a class="icon-btn pg-sac" href="#sacola" aria-label="Ver carrinho">${ico('carrinho')}<span class="badge-n" id="pgSacN" ${nSacola() ? '' : 'hidden'}>${nSacola()}</span></a><button class="icon-btn coracao ${fav() ? 'on' : ''}" data-fav aria-label="Favoritar" aria-pressed="${fav()}">${ico('coracao')}</button><button class="icon-btn" data-share aria-label="Compartilhar">${ico('share')}</button></div></div>
    <main class="pg-in" id="pgMain">
      <div><div class="gal-w"><div class="galeria" id="gal" tabindex="0" role="region" aria-label="Fotos de ${esc(p.nome)}. Use as setas do teclado para passar.">${capaImg(p, `alt="${esc(p.nome)}"`)}</div>${CARTAO && emPromo(p) && !esg ? `<span class="off">-${Math.round((1 - p.promo / p.preco) * 100)}%</span>` : ''}</div><div class="pontos" id="pts"></div>${PAGINA ? '<div class="minis" id="minis"></div>' : ''}</div>
      <div class="pd">
        ${tagDe(p, true)}${prontaEntrega && !esg ? '<span class="sl pd-pronta">Pronta entrega</span>' : ''}
        <h1>${esc(p.nome)}</h1>
        <div class="sub">${esc([subDe(p), p.time ? p.marca : ''].filter(Boolean).join(' · '))}</div>
        <div id="pPreco">${precoHtml(p, precoAtual(p), true)}</div>
        ${esg ? '' : avisoLocal()}
        ${esg ? '' : cupomProdutoHtml(p)}
        ${QUADRO && fx && !esg ? quadroCombo(p) : fx && !esg ? `<div class="prog mini">${ico('sacola', 15)}<span><b>${esc(rotuloFaixa(fx))}</b> em ${nomeCat(p.categoria, 2)}${fx.pague ? `: sai ${brl(Math.round(precoAtual(p) * (100 - fx.pct)) / 100)} cada` : ''}</span></div>` : ''}
        ${PROVA ? provaNumeros(true) : ''}
        ${comMod ? `<div class="sec-t"><span>${esg && !enc ? 'Versões' : 'Escolha a versão'}</span></div>
        <div class="tams mods" id="mods" role="group" aria-label="Versões">${mods.map((m) => `<button class="tam mod ${m === modelo ? 'on' : ''}" data-m="${esc(m)}" aria-pressed="${m === modelo}" ${temEstMod(m) ? '' : 'disabled'}>${esc(m)}${temEstMod(m) ? '' : '<small>Esgotado</small>'}</button>`).join('')}</div>` : ''}
        <div class="sec-t"><span>${esg && !enc ? 'Tamanhos' : 'Escolha o tamanho'}</span><button class="lnk-guia" data-guia>${ico('regua', 16)} Guia de tamanhos</button></div>
        <div class="tams" id="tams">${tamsHtml()}</div>
        <p class="restam" id="restam" aria-live="polite"></p>
        ${tem('guia') && p.categoria === 'camisa' && p.versao === 'Jogador' ? `<p class="dica-tam">${ico('regua', 15)} ${esc(DICA_JOGADOR)}</p>` : ''}
        ${tem('duvida') && !esg ? `<button class="lnk-duvida" data-duvida>${icoWhats(16)} ${esc(TXT_DUVIDA)}</button>` : ''}
        ${podePers ? `
          <div class="pers" id="persBox">
            ${PAGINA ? `<div class="sec-t">Personalizar</div>
            <div class="seg-p" data-segp="nome"><button type="button" class="on" data-v="">Sem nome</button><button type="button" data-v="1">Nome e número<small>+ ${brl(Number(PERS.preco) || 0)}</small></button></div>
            <input type="checkbox" id="persOn" hidden>
            <p class="pers-nota">Peça personalizada não tem troca${Number(PERS.dias) ? ` · +${PERS.dias} ${Number(PERS.dias) === 1 ? 'dia útil' : 'dias úteis'} no prazo` : ''}</p>`
            : `<label class="sw"><span>Personalizar com nome e número<small>+ ${brl(Number(PERS.preco) || 0)} · peça personalizada não tem troca${Number(PERS.dias) ? ` · +${PERS.dias} ${Number(PERS.dias) === 1 ? 'dia útil' : 'dias úteis'} no prazo` : ''}</small></span><input type="checkbox" id="persOn"></label>`}
            <div class="pers-c" id="persC" hidden>
              <div class="pers-prev"><b id="persPN">NOME</b><span id="persPNum">10</span></div>
              <div class="dupla-ck"><label class="cmp"><span>Nome (até ${Number(PERS.maxNome) || 12} letras)</span><input id="persNome" maxlength="${Number(PERS.maxNome) || 12}" autocapitalize="characters"></label><label class="cmp"><span>Número</span><input id="persNum" inputmode="numeric" maxlength="2"></label></div>
            </div>
            ${PATCHES.length ? `<label class="cmp" style="margin-top:6px${PAGINA ? ';display:none' : ''}"><span>Patch (+ ${brl(Number(PERS.patch.preco) || 0)})</span><select id="persPatch"><option value="">Sem patch</option>${PATCHES.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
              ${PAGINA ? `<div class="sec-t" style="margin-top:12px">Patch <small>+ ${brl(Number(PERS.patch.preco) || 0)}</small></div><div class="seg-p wrap" data-segp="patch"><button type="button" class="on" data-v="">Sem patch</button>${PATCHES.map((t) => `<button type="button" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}` : ''}
          </div>` : ''}
        ${enc ? `<div class="cta"><button class="btn" id="btnWhats">${icoWhats()} Encomendar pelo WhatsApp</button></div><p class="enc-nota">Peça sob encomenda. Veja o prazo de entrega na descrição abaixo.</p>`
        : esg ? `<div class="cta"><button class="btn" id="btnWhats">${icoWhats()} Avise-me quando chegar</button></div>`
        : `<div class="cta grande"><button class="btn grande" id="btnSacola">${ico('carrinho', 22)} Adicionar ao carrinho</button></div>
          <button class="btn-contorno" id="btnComprar">Comprar agora</button>
          <button class="lnk-whats" id="btnWhats">${icoWhats(18)} Prefere pedir no WhatsApp?</button>`}
        ${esg ? '' : SELO}
        ${esg ? '' : beneficiosHtml(true) || linhaPrazo() + linhaTrocas()}
        ${esg ? '' : garantiasMini()}
        ${p.descricao ? `<p class="desc">${esc(p.descricao)}</p>` : ''}
        ${rel.length ? `<div class="sec-t" style="margin-top:40px">Você também pode gostar</div><div class="rel">${rel.map(card).join('')}</div>` : ''}
      </div>
    </main>
    ${esg ? '' : `<div class="pd-barra" role="region" aria-label="Comprar ${esc(p.nome)}">
      <div class="pdb-i"><b id="pdbPreco">${precoBarra(precoAtual(p))}</b><small id="pdbTam" aria-live="polite">${comMod ? (modelo ? `${esc(modelo)} · Escolha o tamanho` : 'Escolha a versão') : 'Escolha o tamanho'}</small></div>
      <button class="btn" id="btnComprarB">Comprar</button></div>`}`;
  pg.classList.remove('sai'); pg.classList.add('on');
  $('#tela').inert = true; // um <main> ativo por vez: a vitrine atrás da página do produto fica fora do alcance
  if (!soAtualizar) pg.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  document.title = `${p.nome} | ${loja.nome}`;
  // soAtualizar: chegou preço/estoque fresco com a página aberta. Redesenha sem contar outra visita.
  if (!soAtualizar) {
    api.contar(p.id, 'views');
    rs.produto(p);
    px('ViewContent', { content_ids: [p.id], content_type: 'product', content_name: p.nome, value: precoAtual(p) });
  }
  pg.querySelector('[data-guia]').onclick = () => abrirGuia(p);
  const btnCupom = pg.querySelector('[data-cupomp]');
  if (btnCupom) btnCupom.onclick = async () => {
    ck.cupomTxt = CUPOMP.codigo; salvarCk();
    try { await navigator.clipboard.writeText(CUPOMP.codigo); } catch {}
    toast(`Cupom ${CUPOMP.codigo} copiado. Ele já vai preenchido no pagamento.`);
  };
  const btnDuvida = pg.querySelector('[data-duvida]');
  if (btnDuvida) btnDuvida.onclick = () => { rs.whats(p); window.open(linkWhats(`Olá! Tenho uma dúvida sobre o tamanho desta peça:\n*${p.nome}*${comMod && modelo ? `\nVersão: ${modelo}` : ''}${tam ? `\nPensei no ${tam}` : ''}\n${location.href.split('#')[0]}#p/${p.id}`), '_blank', 'noopener'); };
  if (podePers) {
    const atual = () => {
      const nome = pg.querySelector('#persNome').value.toUpperCase().replace(/[^A-ZÀ-Ú .'-]/g, '');
      const numero = pg.querySelector('#persNum').value.replace(/\D/g, '').slice(0, 2);
      pg.querySelector('#persNome').value = nome; pg.querySelector('#persNum').value = numero;
      pg.querySelector('#persPN').textContent = nome || 'NOME'; pg.querySelector('#persPNum').textContent = numero || '10';
      const patch = pg.querySelector('#persPatch')?.value || '';
      const ligadoNome = pg.querySelector('#persOn').checked;
      pers = ligadoNome || patch ? { nome: ligadoNome ? nome.trim() : '', numero: ligadoNome ? numero : '', ...(patch ? { patch } : {}) } : null;
      if (pers && ligadoNome) pers.querNome = true;
      const comPers = precoComPers(precoAtual(p), PERS, { pers: pers && { ...pers, nome: pers.nome || (ligadoNome ? ' ' : '') } });
      pg.querySelector('#pPreco').innerHTML = precoHtml(p, comPers, true);
      const pb = pg.querySelector('#pdbPreco'); if (pb) pb.innerHTML = precoBarra(comPers);
    };
    pg.querySelector('#persOn').onchange = (e) => { pg.querySelector('#persC').hidden = !e.target.checked; atual(); };
    // página nova: personalização e patch em botões (mexem no checkbox e no select escondidos)
    pg.querySelectorAll('[data-segp]').forEach((seg) => (seg.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      const alvo = seg.dataset.segp === 'nome' ? pg.querySelector('#persOn') : pg.querySelector('#persPatch');
      if (seg.dataset.segp === 'nome') alvo.checked = !!b.dataset.v; else alvo.value = b.dataset.v;
      alvo.dispatchEvent(new Event('change'));
      if (seg.dataset.segp === 'nome' && b.dataset.v) pg.querySelector('#persNome')?.focus();
    }));
    pg.querySelector('#persPatch')?.addEventListener('change', atual);
    pg.querySelector('#persC').oninput = atual;
  }

  // galeria pelo teclado: setas e Home/End passam as fotos (no computador as fotos ficam em coluna e a página rola normal)
  const galEl = pg.querySelector('#gal');
  galEl.onkeydown = (e) => {
    if (galEl.scrollWidth <= galEl.clientWidth + 1) return;
    const w = galEl.clientWidth, i = Math.round(galEl.scrollLeft / w), n = galEl.children.length;
    const alvo = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key];
    if (alvo === undefined) return;
    e.preventDefault();
    galEl.scrollTo({ left: Math.max(0, Math.min(n - 1, alvo)) * w, behavior: 'smooth' });
  };
  const tamsEl = pg.querySelector('#tams');
  const modsEl = pg.querySelector('#mods');
  // barra fixa e "Só N no tamanho X" (estoque da versão + tamanho escolhidos)
  const marcarEscolha = () => {
    const pt = pg.querySelector('#pdbTam');
    if (pt) {
      pt.textContent = tam ? `Tamanho ${tam}` : 'Escolha o tamanho';
      // com versões: "Escolha a versão" → "Society · Tamanho 40"
      if (comMod) pt.textContent = !modelo ? 'Escolha a versão' : tam ? `${modelo} · Tamanho ${tam}` : `${modelo} · Escolha o tamanho`;
    }
    const q = tam ? estoqueDe(p, tam, modelo) : 0;
    pg.querySelector('#restam').textContent = avisoEstoque(tam, q);
  };
  if (tam) marcarEscolha(); // tamanho único já marcado: barra fixa e "Só N no tamanho X" desde a abertura
  // celular: depois de escolher a versão, os tamanhos sobem para cima da barra fixa (não ficam escondidos atrás dela)
  const mostrarTams = () => {
    const barra = pg.querySelector('.pd-barra');
    const hBarra = barra && getComputedStyle(barra).display !== 'none' ? barra.getBoundingClientRect().height : 0;
    const fim = (pg.querySelector('#restam:not(:empty)') || tamsEl).getBoundingClientRect().bottom;
    const limite = innerHeight - hBarra - 12;
    if (fim > limite) pg.scrollBy({ top: fim - limite, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  tamsEl.onclick = (e) => {
    const b = e.target.closest('.tam');
    if (!b || b.disabled) return;
    tam = tam === b.dataset.t ? '' : b.dataset.t;
    tamsEl.querySelectorAll('.tam').forEach((x) => { x.classList.toggle('on', x.dataset.t === tam); x.setAttribute('aria-pressed', x.dataset.t === tam); });
    marcarEscolha();
  };
  // trocar de versão: mostra só os tamanhos dela; o tamanho escolhido sai se não existe ou acabou na nova
  if (modsEl) modsEl.onclick = (e) => {
    const b = e.target.closest('.mod');
    if (!b || b.disabled || b.dataset.m === modelo) return;
    modelo = b.dataset.m;
    modsEl.querySelectorAll('.mod').forEach((x) => { x.classList.toggle('on', x.dataset.m === modelo); x.setAttribute('aria-pressed', x.dataset.m === modelo); });
    if (tam && estoqueDe(p, tam, modelo) <= 0) tam = '';
    if (!tam) tam = tamUnico(p, modelo);
    tamsEl.innerHTML = tamsHtml();
    tamsEl.querySelectorAll('.tam').forEach((x) => { x.classList.toggle('on', x.dataset.t === tam); x.setAttribute('aria-pressed', x.dataset.t === tam); });
    marcarEscolha();
    mostrarTams();
  };
  pg.querySelector('#btnWhats').onclick = () => {
    const url = location.href.split('#')[0] + '#p/' + p.id;
    if (enc && ((comMod && !modelo) || !tam)) {
      toast(comMod && !modelo ? 'Escolha a versão' : 'Escolha o tamanho');
      const alvo = comMod && !modelo ? modsEl : tamsEl;
      alvo.classList.remove('pisca'); void alvo.offsetWidth; alvo.classList.add('pisca');
      alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const txt = enc
      ? `Olá! Vi no catálogo e quero encomendar:\n*${p.nome}*${comMod && modelo ? `\nVersão: ${modelo}` : ''}\nTamanho: ${tam}\nValor: ${brl(precoAtual(p))}\n${url}`
      : esg
      ? `Olá! Vi no catálogo e quero ser avisado quando chegar:\n*${p.nome}*\n${url}`
      : `Olá! Vi no catálogo e tenho interesse:\n*${p.nome}*${comMod && modelo ? `\nVersão: ${modelo}` : ''}${tam ? `\nTamanho: ${tam}` : ''}\nValor: ${brl(precoAtual(p))}\n${url}`;
    api.contar(p.id, 'whats');
    rs.whats(p);
    window.open(linkWhats(txt), '_blank', 'noopener');
  };
  // põe na sacola; devolve a linha ou null (sem tamanho, sem estoque...)
  const adicionar = (daBarra = false) => {
    // produto com versões: primeiro a versão (mesmo jeito de chamar a atenção que o tamanho)
    if (comMod && !modelo) {
      toast('Escolha a versão');
      modsEl.classList.remove('pisca', 'realce'); void modsEl.offsetWidth; modsEl.classList.add(daBarra ? 'realce' : 'pisca');
      if (daBarra) modsEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      modsEl.querySelector('.mod:not([disabled])')?.focus({ preventScroll: daBarra });
      return null;
    }
    if (!tam) {
      toast('Escolha o tamanho');
      const efeito = daBarra ? 'realce' : 'pisca';
      tamsEl.classList.remove('pisca', 'realce'); void tamsEl.offsetWidth; tamsEl.classList.add(efeito);
      // pela barra do celular: rola suave até os tamanhos (o foco não pode pular a rolagem)
      if (daBarra) tamsEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      tamsEl.querySelector('.tam:not([disabled])')?.focus({ preventScroll: daBarra });
      return null;
    }
    if (pers?.querNome && !pers.nome && !pers.numero) { toast('Escreva o nome ou o número da personalização'); return null; }
    if (pers) delete pers.querNome;
    // mesma linha = mesmo produto + tamanho + versão + personalização; o limite é o estoque da versão + tamanho
    const mod = comMod ? modelo : '';
    const mesmo = (i) => i.id === p.id && mesmaVar(i, tam, mod) && JSON.stringify(i.pers || null) === JSON.stringify(pers);
    const ja = sacola.find(mesmo);
    const noCarrinho = sacola.filter((i) => i.id === p.id && mesmaVar(i, tam, mod)).reduce((t, i) => t + i.qtd, 0);
    if (noCarrinho >= estoqueDe(p, tam, mod)) { toast(mod ? 'Esse é todo o estoque dessa versão nesse tamanho' : 'Esse é todo o estoque desse tamanho'); return null; }
    if (ja) ja.qtd++; else sacola.push({ id: p.id, tam, ...(mod ? { modelo: mod } : {}), qtd: 1, ...(pers ? { pers } : {}) });
    salvarSacola(p);
    px('AddToCart', { content_ids: [p.id], content_type: 'product', content_name: p.nome, value: precoAtual(p) });
    return ja || sacola[sacola.length - 1];
  };
  const btnSacola = pg.querySelector('#btnSacola');
  if (btnSacola) btnSacola.onclick = () => { const linha = adicionar(); if (linha) abrirAdicionado(p, linha); };
  // Comprar agora: põe na sacola e vai direto para o checkout
  const btnComprar = pg.querySelector('#btnComprar');
  if (btnComprar) btnComprar.onclick = () => { if (adicionar()) location.hash = '#finalizar'; };
  // barra fixa do celular: sem tamanho, leva a pessoa até os tamanhos; com tamanho, compra direto
  const btnComprarB = pg.querySelector('#btnComprarB');
  if (btnComprarB) btnComprarB.onclick = () => { if (adicionar(true)) location.hash = '#finalizar'; };
  pg.querySelector('[data-fav]').onclick = (e) => {
    favs = fav() ? favs.filter((x) => x !== p.id) : [p.id, ...favs];
    salvarFavs();
    e.currentTarget.classList.toggle('on', fav());
    e.currentTarget.setAttribute('aria-pressed', fav());
    toast(fav() ? 'Salvo nos favoritos' : 'Removido dos favoritos');
  };
  pg.querySelector('[data-share]').onclick = async () => {
    const url = location.href;
    if (navigator.share) { try { await navigator.share({ title: p.nome, url }); } catch {} }
    else { await navigator.clipboard.writeText(url); toast('Link copiado'); }
  };
  pg.querySelector('[data-voltar]').onclick = () => (voltarPossivel ? history.back() : (location.hash = '#inicio'));

  // fotos em alta só na página do produto: primeiro a 1ª (a que aparece na tela), depois as outras
  // (cada documento de foto tem uns 300 KB; antes vinham todas juntas antes de mostrar qualquer uma)
  const ids = p.fotoIds || [];
  const aberto = () => location.hash === '#p/' + p.id;
  const fotoHtml = (ft, i) => `<img src="${esc(ft.full)}" alt="${esc(p.nome)} foto ${i + 1}">`;
  const [f0] = ids.length ? await api.fotos({ fotoIds: ids.slice(0, 1) }) : [];
  if (!aberto()) return;
  if (f0) pg.querySelector('#gal').innerHTML = fotoHtml(f0, 0);
  const fotos = ids.length > 1 ? [...(f0 ? [f0] : []), ...await api.fotos({ fotoIds: ids.slice(1) })] : [];
  if (fotos.length > 1 && aberto()) {
    const gal = pg.querySelector('#gal');
    gal.innerHTML = fotos.map(fotoHtml).join('');
    const pts = pg.querySelector('#pts'), minis = pg.querySelector('#minis');
    pts.innerHTML = fotos.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('');
    // miniaturas (página nova): tocar leva à foto
    if (minis) {
      minis.innerHTML = fotos.map((ft, i) => `<button class="${i ? '' : 'on'}" data-i="${i}" aria-label="Foto ${i + 1}"><img src="${esc(ft.thumb || ft.full)}" alt=""></button>`).join('');
      minis.onclick = (e) => { const b = e.target.closest('button'); if (b) gal.scrollTo({ left: +b.dataset.i * gal.clientWidth, behavior: 'smooth' }); };
    }
    gal.onscroll = () => {
      const i = Math.round(gal.scrollLeft / gal.clientWidth);
      pts.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k === i));
      minis?.querySelectorAll('button').forEach((d, k) => d.classList.toggle('on', k === i));
    };
  }
}
// depois de pôr na sacola: ir para a sacola ou continuar comprando, com o empurrão do combo e sugestões
function abrirAdicionado(p, i) {
  const conta = contaSacola('cartao');
  const sug = sugestoes(sacola.map((x) => porId(x.id)), new Set(sacola.map((x) => x.id)), 4);
  $('#folha').innerHTML = `
    <div class="folha-h"><span class="add-tit">${ico('check', 20)} Adicionado ao carrinho</span><button class="icon-btn" data-fechar aria-label="Fechar">${ico('fechar')}</button></div>
    <div class="folha-c add-ok">
      <div class="add-it">${capaImg(p)}<div><b>${esc(p.nome)}</b><small>${esc(rotuloVar(i.tam, i.modelo))}${i.pers ? ` · ${esc(persTxt(i.pers))}` : ''}</small>${precoHtml(p, precoLinha(i))}</div></div>
      ${avisoProgressivo(conta, p.categoria)}
      ${barraFrete(conta.bruto)}
      <a class="btn" href="#finalizar" data-ir>${ico('carrinho', 20)} Finalizar compra · ${brl(conta.total)}</a>
      <a class="lnk-p" href="#sacola" data-ir style="display:flex;justify-content:center;margin-top:2px">Ver ou editar o carrinho</a>
      <button class="btn sec" data-continuar style="margin-top:10px">Continuar comprando</button>
      ${sug.length ? `<div class="sec-t" style="margin-top:22px">Combine com</div><div class="add-sug">${sug.map(card).join('')}</div>` : ''}
    </div>`;
  $('#folha').onchange = null;
  $('#folha').onclick = (e) => {
    if (e.target.closest('[data-fechar]')) return fecharFiltros();
    if (e.target.closest('[data-continuar]')) { fecharFiltros(); return voltarPossivel ? history.back() : (location.hash = '#comprar'); }
    if (e.target.closest('a')) fecharFiltros();
  };
  $('#veu').classList.add('on'); $('#folha').classList.add('on');
}
// fecha a página com a animação de descida; depois() roda quando ela some
function fecharAnimado(pg, depois) {
  pg.classList.remove('on'); pg.classList.add('sai');
  setTimeout(() => { if (pg.classList.contains('sai')) { pg.classList.remove('sai'); depois?.(); } }, 260);
}
function fecharProduto() {
  const pg = $('#pagina');
  if (!pg.classList.contains('on')) return false;
  fecharAnimado(pg);
  $('#tela').inert = false;
  document.body.style.overflow = '';
  document.title = `${loja.nome} | Catálogo`;
  return true;
}

/* rotas: #p/id (produto), #inicio, #comprar, #comprar/camisa, #comprar/promo, #comprar/time/Nome, #comprar/liga/Nome, #favoritos, #sacola, #loja */
let voltarPossivel = false;
function rota() {
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  let h = decodeURIComponent(location.hash.replace(/^#/, ''));
  // link de recuperação mandado pela loja no WhatsApp: #volta/<id~tam~qtd~versão,...>/<CUPOM>
  // (a versão é o 4º campo, opcional: link antigo sem ela continua valendo para produto sem versão)
  const vm = h.match(/^volta\/([^/]*)\/?(.*)$/);
  if (vm) {
    let n = 0;
    vm[1].split(',').forEach((x) => {
      const [id, tam, q, mod = ''] = x.split('~');
      const p = porId(id);
      const modelo = p && modelosDe(p).includes(mod) ? mod : '';
      const tem = p && tam && (!modelosDe(p).length || modelo) ? estoqueDe(p, tam, modelo) : 0;
      if (tem <= 0) return;
      const qtd = Math.min(Math.max(1, Number(q) || 1), tem);
      const ja = sacola.find((i) => i.id === id && mesmaVar(i, tam, modelo) && !i.pers);
      if (ja) ja.qtd = Math.max(ja.qtd, qtd); else sacola.push({ id, tam, ...(modelo ? { modelo } : {}), qtd });
      n++;
    });
    if (n) salvarSacola();
    const cod = vm[2].trim().toUpperCase();
    if (cod) { ck.cupomTxt = cod; salvarCk(); srv.cupom(cod).then((c) => { ck.cupom = c; ck.cupomErro = ''; render(); toast(`Cupom ${c.codigo} aplicado: ${c.pct}% de desconto`); }).catch(() => {}); }
    history.replaceState(null, '', location.pathname + '#sacola');
    h = 'sacola';
    if (!n) setTimeout(() => toast('Essas peças acabaram. Veja as outras opções.'), 300);
  }
  const m = h.match(/^p\/(.+)$/);
  if (m) {
    if (!$('#tela').innerHTML || $('#tela > .esq')) render(); // ainda com o esqueleto do index.html: desenha a vitrine por baixo
    return abrirProduto(m[1]);
  }
  const voltando = fecharProduto();
  const [t, a, b] = h.split('/');
  if (t === 'comprar' && a) {
    zerarFiltros();
    if (a === 'promo') f.promo = true;
    else if (a === 'time' && b) f.times.add(b);
    else if (a === 'liga' && b) { f.cat = 'camisa'; f.ligas.add(b); }
    else if (a === 'col' && b) f.col = colecoes.find((c) => c.nome === b) || null;
    else f.cat = a;
  }
  const nova = TELAS[t] || t === 'finalizar' || t === 'trocas' ? t : 'inicio';
  const mudou = nova !== aba || (!!a && !voltando);
  aba = nova;
  render();
  scrollTo(0, voltando && !mudou ? scrollAntes : 0);
  if (aba === 'finalizar' && soDigitos(ck.cep).length === 8 && (!ck.opcoes || !cacheFrete.has(chaveFrete(soDigitos(ck.cep))))) cotarFrete();
  if (aba === 'sacola') cotarCedo();
  if (aba === 'finalizar' && sacola.length) { rs.checkout(); if (srv.real) prepararTurnstile(); }
  else rs.pagina({ inicio: 'Início', comprar: 'Produtos', favoritos: 'Favoritos', sacola: 'Carrinho', loja: 'A loja' }[aba] || 'Início');
  if (aba === 'finalizar' && !rota.iniciou && sacola.length) { rota.iniciou = true; const c = contaSacola(); px('InitiateCheckout', { value: c.total, num_items: c.pecas, content_ids: sacola.map((i) => i.id), content_type: 'product' }); }
}
addEventListener('hashchange', () => { voltarPossivel = true; rota(); });

/* cupom de primeira compra (painel > Loja). Aparece uma vez, depois de alguns segundos. */
const BV = loja.boasVindas || {};
function abrirBoasVindas() {
  const desenhar = (feito) => {
    $('#folha').innerHTML = `
      <div class="folha-h"><span></span><button class="icon-btn" data-fechar aria-label="Fechar">${ico('fechar')}</button></div>
      <div class="folha-c bv">
        <div class="bv-ic">${ico('presente', 34)}</div>
        ${feito ? `<h2>Seu cupom chegou</h2><p>Use na hora de pagar:</p>
          <button class="bv-cod" data-copiarbv>${esc(BV.cupom)}<small>Toque para copiar</small></button>
          <button class="btn" data-fechar style="margin-top:16px">Ver os produtos</button>`
        : `<h2>${esc(BV.titulo || 'Ganhe desconto na primeira compra')}</h2><p>${esc(BV.texto || 'Deixe seu WhatsApp e receba o cupom agora.')}</p>
          <label class="cmp"><span>Seu nome</span><input id="bvNome" autocomplete="name"></label>
          <label class="cmp"><span>WhatsApp com DDD</span><input id="bvWhats" inputmode="tel" autocomplete="tel" placeholder="(73) 99999-9999"></label>
          <button class="btn" data-bvok style="margin-top:14px">Quero meu cupom</button>
          <p class="muted" style="font-size:12px;margin-top:10px;text-align:center">Ao tocar em "Quero meu cupom", a loja guarda seu nome e WhatsApp e pode te chamar com novidades. <a href="privacidade.html" style="text-decoration:underline">Política de privacidade</a></p>`}
      </div>`;
  };
  desenhar(false);
  $('#folha').onchange = null;
  $('#folha').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('fechar' in b.dataset) return fecharFiltros();
    if ('copiarbv' in b.dataset) { try { await navigator.clipboard.writeText(BV.cupom); toast('Cupom copiado'); } catch {} return; }
    if ('bvok' in b.dataset) {
      const nome = $('#bvNome').value.trim().slice(0, 60), whats = soDigitos($('#bvWhats').value);
      if (whats.length < 10 || whats.length > 13) return toast('Coloque o WhatsApp com DDD');
      b.disabled = true;
      try { await api.salvarLead({ nome, whats, criadoEm: Date.now() }); } catch (err) { console.error(err); }
      px('Lead', {});
      rs.cadastro(nome, whats);
      ck.cupomTxt = BV.cupom; if (!ck.nome && nome) ck.nome = nome; if (!ck.telefone) ck.telefone = whats; salvarCk();
      desenhar(true);
    }
  };
  $('#veu').classList.add('on'); $('#folha').classList.add('on');
}
if (BV.ativo && BV.cupom && !localStorage.getItem('b13-bv') && !location.search) {
  setTimeout(() => {
    if (['finalizar', 'pedido'].includes(aba) || $('#folha').classList.contains('on')) return;
    gravar('b13-bv', 1);
    abrirBoasVindas();
  }, 6000);
}

// cliente voltando da página de pagamento: ?pedido=...&transaction_nsu=...&slug=...
const params = new URLSearchParams(location.search);
if (params.get('pedido') || params.get('order_nsu')) {
  pd.q = Object.fromEntries(params);
  pd.q.pedido = pd.q.pedido || pd.q.order_nsu;
  aba = 'pedido';
  if (pd.q.demo === 'pagar') render(); else confirmarPedido();
} else rota();
// vitrine montada: aplica o que já chegou fresco da rede (config e catálogo)
iniciado = true;
pendentes.splice(0).forEach((fn) => fn());
