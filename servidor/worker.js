// Servidor de frete e pagamento do catalogo B13 (Cloudflare Worker, plano gratis).
//
// Faz tres coisas que nao podem ficar no site, porque usam chaves secretas:
//   POST /frete      cota o frete no Melhor Envio (e soma retirada / entrega na cidade)
//   POST /cupom      confere um cupom de desconto (colecao cupons, criada no painel)
//   POST /pagar      confere precos, cupom e estoque, grava o pedido e cria o link de pagamento da InfinitePay
//   POST /confirmar  o site chama quando o cliente volta do pagamento
//   POST /webhook    a InfinitePay chama quando o pagamento e aprovado
//   POST /etiqueta   o painel chama (so lojista): compra e gera a etiqueta no Melhor Envio
//   POST /cancelar-envio  o painel chama (so lojista): cancela a etiqueta no Melhor Envio (carrinho ou ja paga,
//                    se ainda nao foi postada; o valor volta para a carteira do Melhor Envio em ate 12 h)
// Pagamento aprovado: o pedido vira "pago", o estoque baixa (reconferido com escrita condicional, nunca
// fica negativo) e a venda entra no painel. Se a peca acabou antes, o pedido vira "pago_sem_estoque".
//
// Variaveis (Cloudflare > Worker > Settings > Variables and Secrets). Passo a passo em servidor/LEIA-ME.md.
//   SITE_URL               endereco do catalogo, ex.: https://b13multimarcas.com.br/
//   FIREBASE_PROJECT_ID    id do projeto Firebase
//   FIREBASE_CLIENT_EMAIL  da chave da conta de servico (secreto)
//   FIREBASE_PRIVATE_KEY   da chave da conta de servico (secreto)
//   FIREBASE_API_KEY       apiKey do app Web (a mesma de assets/config.js); confere o login do painel
//   INFINITEPAY_HANDLE     InfiniteTag da loja, sem o $
//   INFINITEPAY_API_KEY    secreto; necessario para ter desconto no Pix (a InfinitePay da o desconto so no Pix)
//                          e "ate 3x sem juros". Sem ela o site vende so a preco de cartao.
//   MELHOR_ENVIO_TOKEN     token do Melhor Envio (secreto)
//   MELHOR_ENVIO_EMAIL     e-mail de contato exigido pelo Melhor Envio
//   MELHOR_ENVIO_URL       opcional; https://sandbox.melhorenvio.com.br para testes
//   TURNSTILE_SECRET       secret do widget Cloudflare Turnstile (secreto). Sem ele, /pagar e /cupom
//                          funcionam sem a checagem anti-robo e o log avisa (a loja nao para).

const IP_API = 'https://api.checkout.infinitepay.io';

// Parcelamento (decisao da loja): ate 3x sem juros, de 4x a 12x com juros. Mesmo numero de
// PARC_SEM_JUROS em assets/data.js. A InfinitePay nao deixa limitar o maximo (ela mostra ate 12x).
const PARC_SEM_JUROS = 3;

// Status que contam como pago. Mesma lista de STATUS_PAGOS em assets/data.js.
const STATUS_PAGOS = ['pago', 'pago_sem_estoque', 'pago_meio_divergente', 'enviado', 'entregue'];
// etiqueta so para pedido liberado: "pago_sem_estoque" e "pago_meio_divergente" precisam ser resolvidos antes
const STATUS_ETIQUETA = ['pago', 'enviado'];

// Limite simples por IP (memoria do Worker: vale por instancia, sem custo). Nao substitui o
// Turnstile; so segura rajadas. Janela de 1 minuto.
const LIMITES = { '/pagar': 6, '/cupom': 10, '/frete': 30, '/confirmar': 30, '/cancelar-envio': 10 };
const JANELA_MS = 60000;
const contagem = new Map(); // "caminho|ip" -> { n, ate }
function passouLimite(caminho, ip, agora = Date.now()) {
  const max = LIMITES[caminho];
  if (!max || !ip) return false;
  if (contagem.size > 5000) for (const [k, v] of contagem) if (v.ate <= agora) contagem.delete(k);
  const k = `${caminho}|${ip}`;
  const c = contagem.get(k);
  if (!c || c.ate <= agora) { contagem.set(k, { n: 1, ate: agora + JANELA_MS }); return false; }
  c.n++;
  return c.n > max;
}

// Cloudflare Turnstile: confere o token no siteverify. Sem TURNSTILE_SECRET, avisa no log e deixa passar.
let avisouSemTurnstile = false;
async function conferirTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) {
    if (!avisouSemTurnstile) { console.warn('TURNSTILE_SECRET n\u00e3o configurado: /pagar e /cupom sem checagem anti-rob\u00f4'); avisouSemTurnstile = true; }
    return;
  }
  const t = String(token || '');
  if (!t || t.length > 2048) throw falha('Confirme que voc\u00ea n\u00e3o \u00e9 um rob\u00f4 e tente de novo.');
  let d = {};
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: t, ...(ip ? { remoteip: ip } : {}) })
    });
    d = await r.json();
  } catch (e) {
    // se o proprio Turnstile cair, a loja nao para de vender
    console.error('turnstile siteverify fora do ar', e.message);
    return;
  }
  if (!d.success) {
    console.warn('turnstile recusou', JSON.stringify(d['error-codes'] || []));
    throw falha('N\u00e3o deu para confirmar que voc\u00ea n\u00e3o \u00e9 um rob\u00f4. Recarregue a p\u00e1gina e tente de novo.');
  }
}

// Embalagem padrao por categoria (cm e kg). Pode ser trocada em config/loja.embalagens.
const EMBALAGENS = {
  camisa: { largura: 25, altura: 4, comprimento: 30, peso: 0.3 },
  chuteira: { largura: 20, altura: 12, comprimento: 33, peso: 1.0 },
  tenis: { largura: 22, altura: 13, comprimento: 34, peso: 1.1 }
};

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, servico: 'B13 frete e pagamento' }, 200, cors);
    if (req.method !== 'POST') return json({ erro: 'M\u00e9todo n\u00e3o aceito' }, 405, cors);

    // webhook: responde rapido e confere em segundo plano
    if (url.pathname === '/webhook') {
      const b = await req.json().catch(() => ({}));
      if (b.order_nsu && b.transaction_nsu && b.invoice_slug)
        ctx.waitUntil(verificar(env, b.order_nsu, b.transaction_nsu, b.invoice_slug, b.receipt_url).catch((e) => console.error('webhook', e)));
      return json({ ok: true }, 200);
    }

    const ip = req.headers.get('CF-Connecting-IP') || '';
    if (passouLimite(url.pathname, ip))
      return json({ erro: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.' }, 429, { ...cors, 'Retry-After': '60' });

    try {
      const b = await req.json();
      if (url.pathname === '/frete') return json(await cotar(env, b), 200, cors);
      if (url.pathname === '/cupom') { await conferirTurnstile(env, b.turnstile, ip); return json(await lerCupom(env, b.codigo), 200, cors); }
      if (url.pathname === '/pagar') { await conferirTurnstile(env, b.turnstile, ip); return json(await pagar(env, b, url.origin), 200, cors); }
      if (url.pathname === '/etiqueta') return json(await etiqueta(env, b, req), 200, cors);
      if (url.pathname === '/cancelar-envio') return json(await cancelarEnvio(env, b, req), 200, cors);
      if (url.pathname === '/confirmar') {
        if (!b.pedido) throw falha('Pedido n\u00e3o informado');
        return json(await verificar(env, b.pedido, b.transaction_nsu, b.slug, b.receipt_url, b.parte === 'P' || b.parte === 'C' ? b.parte : ''), 200, cors);
      }
      return json({ erro: 'Caminho n\u00e3o encontrado' }, 404, cors);
    } catch (e) {
      console.error(e);
      return json({ erro: e.publico ? e.message : 'Algo deu errado. Tente de novo em instantes.' }, e.publico ? 400 : 500, cors);
    }
  }
};

/* ---------------- frete ---------------- */
const soDigitos = (t) => String(t || '').replace(/\D/g, '');
const precoAtual = (p) => (p.promo && p.promo < p.preco ? p.promo : p.preco);
const falha = (m) => Object.assign(new Error(m), { publico: true });

// CEPs da entrega propria. MESMA regra de assets/cep.js (lerCeps e cepNaLista): mude nos dois lugares.
// Aceita, separados por virgula, ponto e virgula ou linha: comeco do CEP (4582, 45820-001),
// faixa de CEP completo (45820-001-45833-999, 45820001-45833999, 45820-001 a 45833-999)
// faixa de comeco de CEP com o mesmo tamanho dos dois lados (4582-4583) e dois CEPs completos
// seguidos (45820-001;45833-999), que viram a faixa entre eles.
function lerCeps(lista) {
  const regras = [], erros = [];
  String(lista || '').split(/[,;\n]/).forEach((bruto) => {
    const t = bruto.replace(/\s+/g, '').toLowerCase();
    if (!t) return;
    const m = t.match(/^(\d{5}-?\d{3}|\d{1,8})(?:-|a|ate|at\u00e9|\.\.|~)(\d{5}-?\d{3}|\d{1,8})$/);
    if (m) {
      const a = m[1].replace(/\D/g, ''), b = m[2].replace(/\D/g, '');
      if (a.length === b.length) {
        regras.push({ tipo: 'faixa', de: Math.min(+a, +b), ate: Math.max(+a, +b), n: a.length });
        return;
      }
    }
    if (!/^\d{1,5}$/.test(t) && !/^\d{5}-?\d{1,3}$/.test(t)) { erros.push(bruto.trim()); return; }
    const p = t.replace(/\D/g, '');
    const ant = regras[regras.length - 1];
    if (p.length === 8 && ant?.tipo === 'prefixo' && ant.p.length === 8) {
      regras[regras.length - 1] = { tipo: 'faixa', de: Math.min(+ant.p, +p), ate: Math.max(+ant.p, +p), n: 8, juntou: true };
      return;
    }
    regras.push({ tipo: 'prefixo', p });
  });
  return { regras, erros };
}
function cepNaLista(lista, cep) {
  const c = String(cep || '').replace(/\D/g, '');
  if (c.length !== 8) return false;
  return lerCeps(lista).regras.some((r) => (r.tipo === 'prefixo' ? c.startsWith(r.p) : +c.slice(0, r.n) >= r.de && +c.slice(0, r.n) <= r.ate));
}

// Mesma regra de assets/data.js (opcoesLocais): mude nos dois lugares.
function opcoesLocais(cfg, cep, subtotal) {
  const ops = [];
  const gratis = Number(cfg.freteGratisAcima) > 0 && subtotal >= Number(cfg.freteGratisAcima);
  if (cfg.retirada) ops.push({ id: 'retirada', tipo: 'retirada', nome: 'Retirar na loja', preco: 0, detalhe: cfg.enderecoRetirada || 'Combine o hor\u00e1rio pelo WhatsApp' });
  if (cfg.entregaLocal && cepNaLista(cfg.cepsLocais, cep))
    ops.push({ id: 'local', tipo: 'local', nome: `Entrega em ${cfg.cidade || 'sua cidade'}`, preco: gratis ? 0 : Number(cfg.valorEntregaLocal) || 0, detalhe: 'Entrega da pr\u00f3pria loja' });
  return ops;
}

// Regras de preco do pedido. A MESMA funcao esta em assets/data.js e em servidor/worker.js: mude nos dois.
// linhas: [{ preco (ja com promocao e personalizacao), qtd, categoria }]. O combo vale so para os tipos do painel e da de graca as pecas mais baratas. Ordem: maior entre cupom e desconto
// progressivo (nao somam) e, por cima, o desconto do Pix.
const ateFim = (ate) => (ate && /^\d{4}-\d{2}-\d{2}$/.test(ate) ? Date.parse(ate + 'T23:59:59-03:00') : Infinity);
const ligado = (x) => !!x?.ativo && Date.now() <= ateFim(x.ate);
function faixaProgressiva(cfg, pecas) {
  const p = cfg.progressivo;
  if (!ligado(p)) return null;
  return (p.faixas || []).filter((f) => f.qtd > 1 && f.pct > 0 && pecas >= f.qtd).sort((a, b) => b.pct - a.pct)[0] || null;
}
function calcularPedido(cfg, linhas, cupom, metodo) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const pecas = linhas.reduce((t, l) => t + l.qtd, 0);
  const bruto0 = linhas.reduce((t, l) => t + l.preco * l.qtd, 0);
  // combo: so os tipos escolhidos no painel (padrao: camisas, torcedor e jogador misturados).
  // "Leve 3, pague 2": a peca mais barata de cada 3 sai de graca (o desconto vai sempre nas mais baratas).
  const prog = cfg.progressivo;
  const cats = Array.isArray(prog?.categorias) && prog.categorias.length ? prog.categorias : ['camisa'];
  const vale = (l) => cats.includes(l.categoria || '');
  const unidades = [];
  linhas.forEach((l, i) => { if (vale(l)) for (let k = 0; k < l.qtd; k++) unidades.push({ i, preco: l.preco }); });
  unidades.sort((a, b) => a.preco - b.preco || a.i - b.i);
  const nCombo = unidades.length;
  let faixa = null, descCombo = 0, livres = null;
  if (ligado(prog)) {
    for (const f of (prog.faixas || []).filter((x) => x.qtd > 1 && x.pct > 0 && nCombo >= x.qtd)) {
      let valor, gratis = null;
      if (f.pague) {
        const n = Math.floor(nCombo / f.qtd) * (f.qtd - f.pague);
        gratis = {}; valor = 0;
        unidades.slice(0, n).forEach((u) => { gratis[u.i] = (gratis[u.i] || 0) + 1; valor += u.preco; });
      } else valor = unidades.reduce((t, u) => t + u.preco, 0) * f.pct / 100;
      if (valor > descCombo) { descCombo = valor; faixa = f; livres = gratis; }
    }
  }
  const pctCupom = Number(cupom?.pct) || 0;
  const descCupom = bruto0 * pctCupom / 100;
  const regra = !descCupom && !descCombo ? '' : descCupom >= descCombo ? 'cupom' : 'progressivo';
  if (regra !== 'progressivo') faixa = null;
  const pct = regra === 'cupom' ? pctCupom : Number(faixa?.pct) || 0;
  const pix = metodo === 'pix' ? Math.min(30, Math.max(0, Number(cfg.pixDesconto) || 0)) : 0;
  const comPix = (v) => Math.round(v * (100 - pix)) / 100;
  // cada linha vira uma ou duas: as pecas pagas e, no "pague X", as que saem de graca (brinde)
  const itens = [];
  linhas.forEach((l, i) => {
    let p = 0, gratis = 0;
    if (regra === 'cupom') p = pctCupom;
    else if (regra === 'progressivo' && vale(l)) { if (faixa.pague) gratis = livres[i] || 0; else p = faixa.pct; }
    const semPix = Math.round(l.preco * (100 - p)) / 100;
    if (l.qtd - gratis > 0) itens.push({ ...l, qtd: l.qtd - gratis, cheio: r2(l.preco), semPix, final: comPix(semPix) });
    if (gratis) itens.push({ ...l, qtd: gratis, cheio: r2(l.preco), semPix: 0, final: 0, brinde: true });
  });
  const soma = (k) => r2(itens.reduce((t, i) => t + i[k] * i.qtd, 0));
  const bruto = soma('cheio'), aposDesc = soma('semPix'), total = soma('final');
  const grupos = nCombo ? [{ categoria: cats.length === 1 ? cats[0] : 'combo', pecas: nCombo, faixa }] : [];
  return { itens, pecas, grupos, combo: { categorias: cats, pecas: nCombo }, bruto, pct, regra, faixa, cupom: regra === 'cupom' ? cupom : null, desconto: r2(bruto - aposDesc), pix, descontoPix: r2(aposDesc - total), total };
}

// Versao da chuteira (Futsal, Society, Campo). MESMA regra de assets/data.js (mesmaVar e modelosDe): mude nos dois.
// Produto com modelos (lista nao vazia): cada variacao tem modelo e o cliente escolhe a versao. Sem modelos: como sempre.
const mesmaVar = (v, tam, modelo) => !!v && v.tam === tam && (v.modelo || '') === (modelo || '');
const modelosDe = (p) => [...new Set((Array.isArray(p?.modelos) ? p.modelos : []).map((m) => (typeof m === 'string' ? m.trim() : '')).filter(Boolean))];
// "Nome (Society, 40)" ou, sem versao, "Nome (40)"
const nomeVar = (nome, tam, modelo) => `${nome} (${modelo ? `${modelo}, ` : ''}${tam})`;

// Le a sacola com os precos e o estoque de verdade (nunca confia no que o navegador mandou)
async function lerSacola(env, itens, cfg) {
  const pers = { ativo: false, preco: 30, maxNome: 12, ...(cfg.pers || {}) };
  if (!Array.isArray(itens) || !itens.length || itens.length > 30) throw falha('Sacola vazia ou grande demais');
  const linhas = [];
  const somado = {}; // mesma peca, versao e tamanho em mais de uma linha (ex.: com e sem personalizacao) soma
  for (const i of itens) {
    const qtd = Math.floor(Number(i.qtd));
    if (!(qtd >= 1 && qtd <= 20)) throw falha('Quantidade inv\u00e1lida');
    const p = await fsGet(env, `produtos/${encodeURIComponent(String(i.id))}`);
    if (!p || p.data.visivel === false) throw falha('Um produto da sacola n\u00e3o est\u00e1 mais dispon\u00edvel');
    // versao: obrigatoria (e da lista do produto) quando o produto tem versoes. Produto sem versao RECUSA
    // versao preenchida: a peca escolhida (ex.: Society 40) pode nao ser a que ficou no cadastro.
    const modelos = modelosDe(p.data);
    const modelo = typeof i.modelo === 'string' ? i.modelo.trim() : '';
    if (modelos.length && !modelo) throw falha(`Escolha a vers\u00e3o de ${p.data.nome}`);
    if (modelos.length && !modelos.includes(modelo)) throw falha(`A vers\u00e3o ${modelo.slice(0, 20)} de ${p.data.nome} n\u00e3o existe mais. Escolha de novo.`);
    if (!modelos.length && modelo) throw falha(`${p.data.nome} n\u00e3o tem mais vers\u00f5es. Tire da sacola e escolha de novo.`);
    const v = (p.data.variacoes || []).find((x) => mesmaVar(x, i.tam, modelo));
    const estoque = p.data.esgotadoManual ? 0 : Number(v?.qtd) || 0;
    const chave = `${p.id}|${modelo}|${i.tam}`;
    somado[chave] = (somado[chave] || 0) + qtd;
    if (estoque < somado[chave]) throw falha(`${nomeVar(p.data.nome, i.tam, modelo)} tem s\u00f3 ${Math.max(0, estoque)} em estoque`);
    const l = { id: p.id, nome: p.data.nome, categoria: p.data.categoria, tam: i.tam, ...(modelo ? { modelo } : {}), qtd, preco: precoAtual(p.data) };
    if (i.pers) {
      if (!ligado(pers) || p.data.categoria !== 'camisa') throw falha('A personaliza\u00e7\u00e3o n\u00e3o est\u00e1 dispon\u00edvel agora');
      const nome = String(i.pers.nome || '').toUpperCase().replace(/[^A-Z\u00c0-\u00da .'-]/g, '').trim().slice(0, Number(pers.maxNome) || 12);
      const numero = String(i.pers.numero || '').replace(/\D/g, '').slice(0, 2);
      // patch: so os que o lojista oferece (mesma regra de patchesDe em assets/data.js)
      const patches = pers.patch?.ativo ? String(pers.patch.nomes || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8) : [];
      const patch = i.pers.patch ? String(i.pers.patch) : '';
      if (patch && !patches.includes(patch)) throw falha('Esse patch n\u00e3o est\u00e1 dispon\u00edvel agora');
      if (!nome && !numero && !patch) throw falha('Preencha o nome ou o n\u00famero da personaliza\u00e7\u00e3o');
      l.pers = { nome, numero, ...(patch ? { patch } : {}) };
      l.preco = Math.round((l.preco + (nome || numero ? Number(pers.preco) || 0 : 0) + (patch ? Number(pers.patch.preco) || 0 : 0)) * 100) / 100;
    }
    linhas.push(l);
  }
  return linhas;
}

// Embalagem de cada peca para o Melhor Envio (ele junta tudo nas caixas)
function produtosME(cfg, linhas) {
  const emb = { ...EMBALAGENS, ...(cfg.embalagens || {}) };
  return linhas.map((l) => {
    const e = emb[l.categoria] || emb.camisa;
    return { id: l.modelo ? `${l.id}-${l.modelo}-${l.tam}` : `${l.id}-${l.tam}`, width: e.largura, height: e.altura, length: e.comprimento, weight: e.peso, insurance_value: Math.round(l.preco * 100) / 100, quantity: l.qtd };
  });
}

async function cotar(env, b, linhas) {
  const cep = soDigitos(b.cep);
  if (cep.length !== 8) throw falha('CEP inv\u00e1lido');
  const cfg = (await fsGet(env, 'config/loja'))?.data || {};
  linhas = linhas || (await lerSacola(env, b.itens, cfg));
  const subtotal = linhas.reduce((t, i) => t + i.preco * i.qtd, 0);
  const opcoes = opcoesLocais(cfg, cep, subtotal);

  const origem = soDigitos(cfg.cepOrigem);
  if (origem.length === 8 && env.MELHOR_ENVIO_TOKEN) {
    try {
      const servicos = (await me(env, '/shipment/calculate', { from: { postal_code: origem }, to: { postal_code: cep }, products: produtosME(cfg, linhas) }))
        .filter((s) => !s.error && s.custom_price);
      const transp = servicos.map((s) => ({
        id: `me-${s.id}`, tipo: 'transportadora', servicoId: s.id, nome: s.name, empresa: s.company?.name || '',
        logo: s.company?.picture || '', preco: Number(s.custom_price), prazo: s.custom_delivery_time
      })).sort((a, b) => a.preco - b.preco);
      if (transp.length && Number(cfg.freteGratisAcima) > 0 && subtotal >= Number(cfg.freteGratisAcima)) transp[0].preco = 0;
      opcoes.push(...transp);
    } catch (e) { console.error('cota\u00e7\u00e3o melhor envio', e.message); }
  }
  if (!opcoes.length) throw falha('N\u00e3o achamos entrega para esse CEP. Chame a loja no WhatsApp.');
  // pixNoCheckout: o site so oferece "Pix com desconto" quando a InfinitePay pode dar o desconto so no Pix (com a chave)
  return { cep, subtotal, opcoes, pixNoCheckout: Boolean(env.INFINITEPAY_API_KEY) };
}

/* ---------------- cupom ---------------- */
// Desconto em % sobre os produtos (o frete nao entra). So o servidor aplica: o navegador so mostra.
async function lerCupom(env, codigo) {
  const c = String(codigo || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
  if (!c) throw falha('Digite o cupom');
  const d = (await fsGet(env, `cupons/${c}`))?.data;
  const pct = Number(d?.pct);
  if (!d || d.ativo === false || !(pct > 0 && pct <= 90)) throw falha('Cupom inv\u00e1lido ou encerrado');
  return { codigo: c, pct };
}

// Pix + cartao: o cliente diz quanto vai no cartao; o resto vai no Pix, com o desconto do Pix so na parte do Pix.
// Mesma regra de assets/vitrine.js e assets/servidor.js (pagamentoMisto): mude nos tres lugares.
// Sem a chave da InfinitePay nao ha desconto do Pix (pct 0), igual ao pagamento normal.
const MIN_PARTE = 5;
function pagamentoMisto(cfg, conta, frete, valorCartao, semDesconto) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const pct = semDesconto ? 0 : Math.min(30, Math.max(0, Number(cfg.pixDesconto) || 0));
  const bruto = r2(conta.total + (Number(frete) || 0));
  const cartao = r2(Number(valorCartao) || 0);
  const resto = r2(bruto - cartao);
  const descontoPix = bruto > 0 && resto > 0 ? r2(conta.total * (resto / bruto) * pct / 100) : 0;
  const pix = r2(resto - descontoPix);
  return { cartao, pix, descontoPix, pct, bruto, total: r2(cartao + pix), ok: cartao >= MIN_PARTE && pix >= MIN_PARTE };
}

/* ---------------- pagamento ---------------- */
async function pagar(env, b, workerUrl) {
  const cfg = (await fsGet(env, 'config/loja'))?.data || {};
  const linhas = await lerSacola(env, b.itens, cfg);
  const { cep, opcoes } = await cotar(env, b, linhas);
  const frete = opcoes.find((o) => o.id === b.freteId);
  if (!frete) throw falha('Escolha a entrega de novo: o valor do frete mudou');
  const cupom = b.cupom ? await lerCupom(env, b.cupom) : null;
  // Sem a chave de API nao da para a InfinitePay dar o desconto so no Pix (o link sempre aceita cartao):
  // o desconto do Pix nao e dado e o pedido sai a preco de cartao, mesmo que o site mande 'pix'.
  const comChave = Boolean(env.INFINITEPAY_API_KEY);
  const metodo = comChave && b.metodo === 'pix' ? 'pix' : 'cartao';
  // preco de cada peca ja com os descontos (e o que vai para a InfinitePay e para o lucro no painel)
  const conta = calcularPedido(cfg, linhas, cupom, metodo);
  // Pix + cartao: duas cobrancas (pedido-P e pedido-C); a conta base e a de cartao
  const mx = b.metodo === 'misto' ? pagamentoMisto(cfg, conta, frete.preco, b.valorCartao, !comChave) : null;
  if (mx && !mx.ok) throw falha(`No Pix + cart\u00e3o, cada parte precisa ter pelo menos R$ ${MIN_PARTE},00`);
  // o desconto da parte no Pix e espalhado no preco das pecas (assim o lucro no painel fica certo)
  const fator = mx && conta.total > 0 ? (conta.total - mx.descontoPix) / conta.total : 1;

  const nome = String(b.cliente?.nome || '').trim().slice(0, 80);
  const tel = soDigitos(b.cliente?.telefone);
  if (nome.length < 3) throw falha('Informe seu nome');
  if (tel.length < 10) throw falha('Informe seu WhatsApp com DDD');
  const telefone = tel.length <= 11 ? '55' + tel : tel;
  const cpf = soDigitos(b.cliente?.cpf);
  if (frete.tipo === 'transportadora' && !cpfValido(cpf)) throw falha('Informe um CPF v\u00e1lido (ele vai na etiqueta de envio)');
  let endereco = null;
  if (frete.tipo !== 'retirada') {
    const e = b.endereco || {};
    endereco = { cep, rua: txt(e.rua), numero: txt(e.numero, 12), complemento: txt(e.complemento), bairro: txt(e.bairro), cidade: txt(e.cidade), uf: txt(e.uf, 2).toUpperCase() };
    if (!endereco.rua || !endereco.numero || !endereco.bairro || !endereco.cidade || !endereco.uf) throw falha('Complete o endere\u00e7o de entrega');
  }

  const id = 'B13-' + Date.now().toString(36).toUpperCase().slice(-6) + Math.random().toString(36).slice(2, 4).toUpperCase();
  const total = mx ? mx.total : Math.round((conta.total + frete.preco) * 100) / 100;
  // Com a chave de API o link sai a preco de cartao e a propria InfinitePay da o desconto se o
  // cliente pagar no Pix (options.discounts.pix). Guardamos os dois precos para conferir em verificar().
  const contaCartao = metodo === 'cartao' ? conta : calcularPedido(cfg, linhas, cupom, 'cartao');
  const contaPix = metodo === 'pix' ? conta : calcularPedido(cfg, linhas, cupom, 'pix');
  const pctPix = contaPix.pix;
  let precos = null;
  if (comChave && !mx) {
    const totalCartao = Math.round((contaCartao.total + frete.preco) * 100) / 100;
    const totalPix = Math.round((contaPix.total + frete.preco) * 100) / 100;
    // a InfinitePay pode aplicar o % sobre o link todo (frete junto) e arredondar diferente:
    // o minimo aceito no Pix e o menor dos dois jeitos de calcular
    const minimoPix = Math.min(Math.round(totalPix * 100), Math.floor(Math.round(totalCartao * 100) * (100 - pctPix) / 100)) / 100;
    precos = {
      pct: pctPix,
      cartao: { total: totalCartao, itens: contaCartao.itens.map((l) => l.final) },
      pix: { total: totalPix, minimo: minimoPix, descontoPix: contaPix.descontoPix, itens: contaPix.itens.map((l) => l.final) }
    };
  }
  const pedido = {
    id, criadoEm: Date.now(), status: 'aguardando',
    itens: conta.itens.map(({ id, nome, tam, modelo, qtd, final, cheio, pers, brinde }) => ({ id, nome, tam, ...(modelo ? { modelo } : {}), qtd, preco: Math.round(final * fator * 100) / 100, cheio, ...(pers ? { pers } : {}), ...(brinde ? { brinde: true } : {}) })),
    subtotal: conta.bruto, metodo: mx ? 'misto' : metodo,
    ...(conta.regra ? { regra: conta.regra, desconto: conta.desconto } : {}), ...(conta.cupom ? { cupom: conta.cupom } : {}),
    ...(conta.descontoPix ? { descontoPix: conta.descontoPix } : {}), ...(mx?.descontoPix ? { descontoPix: mx.descontoPix } : {}),
    ...(mx ? { partes: [{ p: 'P', metodo: 'pix', valor: mx.pix, pago: false }, { p: 'C', metodo: 'cartao', valor: mx.cartao, pago: false }] } : {}),
    frete: { id: frete.id, tipo: frete.tipo, servicoId: frete.servicoId || null, nome: frete.nome, empresa: frete.empresa || '', preco: frete.preco, prazo: frete.prazo || null },
    total, cliente: { nome, telefone, ...(cpf ? { cpf } : {}) }, endereco, pagamento: {},
    ...(precos ? { precos } : {})
  };
  // itens que vao no link: com a chave, sempre a preco de cartao (o desconto do Pix e a InfinitePay que da)
  const itensLink = comChave ? contaCartao.itens : conta.itens;
  await fsSet(env, `pedidos/${id}`, pedido, { novo: true });

  const site = env.SITE_URL.replace(/[#?].*$/, '');
  const corpo = {
    handle: env.INFINITEPAY_HANDLE,
    order_nsu: id,
    items: [
      // a InfinitePay nao aceita item de R$ 0: a peca gratis do combo vai escrita na descricao da primeira peca paga
      ...itensLink.filter((l) => !l.brinde).map((l, k) => ({ description: `${descItem(l)}${k === 0 && itensLink.some((b) => b.brinde) ? ` + gr\u00e1tis no combo: ${itensLink.filter((b) => b.brinde).map((b) => `${b.qtd}x ${descItem(b)}`).join(', ')}` : ''}`.slice(0, 250), price: Math.round(l.final * 100), quantity: l.qtd })),
      ...(frete.preco > 0 ? [{ description: `Frete ${frete.nome}`, price: Math.round(frete.preco * 100), quantity: 1 }] : [])
    ],
    redirect_url: `${site}?pedido=${id}`,
    webhook_url: `${workerUrl}/webhook`,
    customer: { name: nome, phone_number: '+' + telefone }
  };
  if (endereco) corpo.address = { cep, street: endereco.rua, number: endereco.numero, neighborhood: endereco.bairro, city: endereco.cidade, state: endereco.uf, complement: endereco.complemento };
  const headers = { 'Content-Type': 'application/json' };
  // Ate 3x a taxa fica com a loja (sem juros para o cliente); de 4x a 12x o cliente paga a taxa.
  // So vai com a chave de API; sem ela vale o que estiver na Conta Web da InfinitePay
  // (Configuracoes do Checkout > Parcelamento e taxas), que precisa estar em 3.
  // Com a chave (documentacao: infinitepay.io/checkout-documentacao, objeto options):
  //   single_payment: o link aceita um pagamento so; payment_methods_enabled: cartao e Pix;
  //   discounts.pix: % de desconto que a InfinitePay aplica quando o cliente paga no Pix (> 0 e < 100).
  // Sem a chave nao da para mandar options: o pedido e o link saem a preco de cartao (sem desconto do Pix).
  if (comChave) {
    headers['X-Api-Key'] = env.INFINITEPAY_API_KEY;
    corpo.options = {
      assured_installments: PARC_SEM_JUROS, single_payment: true, payment_methods_enabled: ['credit_card', 'pix'],
      ...(pctPix > 0 ? { discounts: { pix: pctPix } } : {})
    };
  }
  const criarLink = async (c) => {
    const r = await fetch(`${IP_API}/links`, { method: 'POST', headers, body: JSON.stringify(c) });
    const resp = await r.json().catch(() => ({}));
    if (!r.ok || !resp.url) {
      console.error('infinitepay links', r.status, JSON.stringify(resp));
      await fsSet(env, `pedidos/${id}`, { status: 'cancelado', obs: 'Falha ao criar o pagamento' }, { campos: ['status', 'obs'] });
      throw falha('N\u00e3o deu para abrir o pagamento agora. Tente de novo ou pe\u00e7a pelo WhatsApp.');
    }
    return resp.url;
  };
  if (mx) {
    // duas cobrancas: a parte no Pix e a do cartao (order_nsu = pedido-P e pedido-C). Com a chave, cada
    // link aceita so o seu meio (o desconto ja esta no valor da parte do Pix, sem discounts).
    const resumo = `${conta.itens.filter((l) => !l.brinde).map((l) => `${l.qtd}x ${descItem(l)}`).join(', ')}${frete.preco > 0 ? ` + frete ${frete.nome}` : ''}`;
    const parte = (p, valor, rot, meio) => ({
      ...corpo, order_nsu: `${id}-${p}`, redirect_url: `${site}?pedido=${id}&parte=${p}`,
      items: [{ description: `Pedido ${id} - parte no ${rot}: ${resumo}`.slice(0, 250), price: Math.round(valor * 100), quantity: 1 }],
      ...(comChave ? { options: { ...(meio === 'credit_card' ? { assured_installments: PARC_SEM_JUROS } : {}), single_payment: true, payment_methods_enabled: [meio] } } : {})
    });
    const linkP = await criarLink(parte('P', mx.pix, 'Pix', 'pix'));
    const linkC = await criarLink(parte('C', mx.cartao, 'cart\u00e3o', 'credit_card'));
    const partes = pedido.partes.map((x) => ({ ...x, link: x.p === 'P' ? linkP : linkC }));
    await fsSet(env, `pedidos/${id}`, { linkPagamento: linkP, partes }, { campos: ['linkPagamento', 'partes'] });
    return { pedido: id, url: linkP };
  }
  const url = await criarLink(corpo);
  await fsSet(env, `pedidos/${id}`, { linkPagamento: url }, { campos: ['linkPagamento'] });
  return { pedido: id, url };
}
const descItem = (l) => `${nomeVar(l.nome, l.tam, l.modelo)}${l.pers ? ` ${l.pers.nome} ${l.pers.numero}${l.pers.patch ? ' + patch ' + l.pers.patch : ''}`.replace(/\s+/g, ' ').trimEnd() : ''}`;
// so aceita comprovante hospedado pela propria InfinitePay
function reciboSeguro(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)infinitepay\.(io|com\.br)$/.test(x.hostname) ? x.href : ''; } catch { return ''; }
}
const txt = (v, max = 80) => String(v || '').trim().slice(0, max);

// Confere o pagamento na InfinitePay. Se aprovado: marca pago, baixa estoque e lanca a venda (uma vez so).
async function verificar(env, id, transacao, slug, recibo, parte) {
  // Pix + cartao: o order_nsu vem como B13-XXXX-P (parte no Pix) ou B13-XXXX-C (parte no cartao)
  const m = /^(.+)-(P|C)$/.exec(String(id));
  if (m) { id = m[1]; parte = m[2]; }
  const doc = await fsGet(env, `pedidos/${encodeURIComponent(id)}`);
  if (!doc) throw falha('Pedido n\u00e3o encontrado');
  const p = doc.data;
  if (p.status !== 'aguardando' || !transacao || !slug) return publico(p);
  if (Array.isArray(p.partes)) return verificarParte(env, doc, p, parte, transacao, slug, recibo);

  const r = await fetch(`${IP_API}/payment_check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle: env.INFINITEPAY_HANDLE, order_nsu: id, transaction_nsu: String(transacao), slug: String(slug) })
  });
  const c = await r.json().catch(() => ({}));
  if (!(c.success && c.paid)) return publico(p);
  const meio = String(c.capture_method || '');
  const centavos = (v) => Math.round(Number(v) * 100);
  let divergente, ajuste = {};
  if (p.precos) {
    // Link com a chave: saiu a preco de cartao e a InfinitePay deu o desconto se foi no Pix.
    // Pix: vale o que entrou (paid_amount). Cartao: o valor do link (amount; paid_amount pode ser maior com juros).
    const pagoPix = meio === 'pix' && Number(c.paid_amount ?? c.amount) >= centavos(p.precos.pix.minimo);
    const pagoCartao = meio === 'credit_card' && Number(c.amount) >= centavos(p.precos.cartao.total);
    if (!pagoPix && !pagoCartao && !(Number(c.paid_amount ?? c.amount) >= centavos(p.precos.pix.minimo))) return publico(p);
    // reserva: meio nao informado ou fora do esperado, com valor de pelo menos o preco do Pix
    divergente = !pagoPix && !pagoCartao;
    // o pedido passa a valer o preco do meio usado (e o que entra no lucro do painel)
    const usado = pagoCartao ? p.precos.cartao : p.precos.pix;
    ajuste = {
      total: usado.total, descontoPix: pagoCartao ? 0 : Number(p.precos.pix.descontoPix) || 0,
      itens: p.itens.map((i, k) => ({ ...i, preco: Number(usado.itens[k] ?? i.preco) }))
    };
  } else {
    if (!(Number(c.amount) >= centavos(p.total))) return publico(p);
    // Sem a chave o pedido novo sai a preco de cartao (sem descontoPix). Reserva para pedido antigo
    // com desconto Pix: meio diferente (ou nao informado) vira "pago_meio_divergente".
    divergente = p.metodo === 'pix' && Number(p.descontoPix) > 0 && meio !== 'pix';
  }
  const pago = {
    ...ajuste,
    status: divergente ? 'pago_meio_divergente' : 'pago', pagoEm: Date.now(),
    ...(divergente ? {
      meioDivergente: true,
      obs: p.precos
        ? `Pago R$ ${(Number(c.paid_amount ?? c.amount) / 100).toFixed(2).replace('.', ',')}, mas ${meio === 'credit_card' ? 'no cart\u00e3o, abaixo do pre\u00e7o de cart\u00e3o' : meio ? `com o meio "${meio}"` : 'a InfinitePay n\u00e3o informou o meio de pagamento'}. O pedido ficou com o pre\u00e7o do Pix. Confira antes de enviar.`
        : `Escolheu Pix no site (desconto de R$ ${Number(p.descontoPix).toFixed(2).replace('.', ',')}), mas ${meio ? `pagou com ${meio === 'credit_card' ? 'cart\u00e3o' : meio}` : 'a InfinitePay n\u00e3o informou o meio de pagamento'}. Confira antes de enviar.`
    } : {}),
    pagamento: { metodo: meio, parcelas: c.installments || 1, valorPago: (c.paid_amount || c.amount) / 100, transacao: String(transacao), slug: String(slug), recibo: reciboSeguro(recibo) }
  };
  // a condicao updateTime garante que so um (webhook ou volta do cliente) faca a baixa
  const ok = await fsSet(env, `pedidos/${id}`, pago, { campos: ['status', 'pagoEm', 'pagamento', ...Object.keys(ajuste), ...(divergente ? ['meioDivergente', 'obs'] : [])], updateTime: doc.updateTime, tolerante: true });
  if (!ok) return publico((await fsGet(env, `pedidos/${id}`)).data);
  return publico(await fecharVenda(env, id, p, pago));
}

// Pix + cartao: confere uma parte. Quando a ultima parte e paga, o pedido vira pago e a venda fecha.
async function verificarParte(env, doc, p, parte, transacao, slug, recibo) {
  const x = p.partes.find((y) => y.p === parte);
  if (!x || x.pago) return publico(p);
  const id = p.id;
  const r = await fetch(`${IP_API}/payment_check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle: env.INFINITEPAY_HANDLE, order_nsu: `${id}-${parte}`, transaction_nsu: String(transacao), slug: String(slug) })
  });
  const c = await r.json().catch(() => ({}));
  if (!(c.success && c.paid)) return publico(p);
  const meio = String(c.capture_method || '');
  // Pix: vale o que entrou (paid_amount). Cartao: o valor do link (amount; paid_amount pode ser maior com juros).
  const recebido = Number(x.metodo === 'pix' ? (c.paid_amount ?? c.amount) : c.amount);
  if (!(recebido >= Math.round(x.valor * 100))) return publico(p);
  const partes = p.partes.map((y) => (y.p === parte ? { ...y, pago: true, pagoEm: Date.now(), capturado: meio, parcelas: c.installments || 1, valorPago: (c.paid_amount || c.amount) / 100, transacao: String(transacao), slug: String(slug), recibo: reciboSeguro(recibo) } : y));
  const tudo = partes.every((y) => y.pago);
  // a parte do Pix (com desconto) paga no cartao: a loja confere antes de enviar
  const divergente = tudo && partes.some((y) => y.metodo === 'pix' && y.capturado && y.capturado !== 'pix');
  const campos = tudo ? {
    partes, status: divergente ? 'pago_meio_divergente' : 'pago', pagoEm: Date.now(),
    pagamento: { metodo: 'misto', partes: partes.map((y) => ({ metodo: y.capturado || (y.metodo === 'pix' ? 'pix' : 'credit_card'), valor: y.valorPago || y.valor, parcelas: y.parcelas || 1, recibo: y.recibo || '' })), recibo: partes.find((y) => y.recibo)?.recibo || '' },
    ...(divergente ? { meioDivergente: true, obs: 'Na parte do Pix (com desconto), o cliente pagou no cart\u00e3o. Confira antes de enviar.' } : {})
  } : { partes, linkPagamento: partes.find((y) => !y.pago)?.link || p.linkPagamento || '' };
  // a condicao updateTime garante que so um (webhook ou volta do cliente) grave e, no fim, faca a baixa
  const ok = await fsSet(env, `pedidos/${id}`, campos, { campos: Object.keys(campos), updateTime: doc.updateTime, tolerante: true });
  if (!ok) return publico((await fsGet(env, `pedidos/${id}`)).data);
  if (!tudo) return publico({ ...p, ...campos });
  return publico(await fecharVenda(env, id, p, campos));
}

// Pedido pago: baixa o estoque, lanca a venda no painel e devolve o pedido atualizado.
async function fecharVenda(env, id, p, pago) {
  // Baixa o estoque reconferindo na hora (duas pessoas podem ter pago a ultima peca ao mesmo tempo).
  // Nunca fica negativo: o que faltar marca o pedido como "pago_sem_estoque" para a loja resolver.
  const faltas = [];
  for (const i of pago.itens || p.itens) {
    const baixado = await baixarEstoque(env, i.id, i.tam, i.modelo, i.qtd);
    if (baixado === null) faltas.push(`${nomeVar(i.nome, i.tam, i.modelo)}: n\u00e3o deu para conferir o estoque, confira \u00e0 m\u00e3o`);
    else if (baixado < i.qtd) faltas.push(`${nomeVar(i.nome, i.tam, i.modelo)}: faltou ${i.qtd - baixado} de ${i.qtd}`);
    if (!baixado) continue;
    const priv = await fsGet(env, `priv/${encodeURIComponent(i.id)}`);
    await fsCriar(env, 'movimentos', {
      produtoId: i.id, nome: i.nome, tam: i.tam, ...(i.modelo ? { modelo: i.modelo } : {}), tipo: 'venda', qtd: baixado, preco: i.preco,
      custo: priv?.data?.custo || 0, data: Date.now(), obs: `Pedido ${id} pelo site`
    });
  }
  if (faltas.length) {
    const sem = { status: 'pago_sem_estoque', obs: [pago.obs, `Pago, mas sem estoque: ${faltas.join('; ')}. Combine com o cliente (trocar, esperar ou devolver o dinheiro).`].filter(Boolean).join(' \u00b7 ') };
    await fsSet(env, `pedidos/${id}`, sem, { campos: ['status', 'obs'] });
    Object.assign(pago, sem);
  }
  return { ...p, ...pago };
}
// Escrita condicional (so grava se ninguem mexeu no produto desde a leitura). Devolve quantas pecas
// baixou (0 se nao tinha) ou null se nao conseguiu gravar depois de varias tentativas.
// modelo: versao da chuteira (so a variacao dessa versao + tamanho baixa); vazio = produto sem versao.
async function baixarEstoque(env, produtoId, tam, modelo, qtd) {
  const caminho = `produtos/${encodeURIComponent(produtoId)}`;
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const d = await fsGet(env, caminho);
    if (!d) return 0;
    const v = (d.data.variacoes || []).find((x) => mesmaVar(x, tam, modelo));
    const baixa = Math.min(qtd, Math.max(0, Number(v?.qtd) || 0));
    if (!baixa) return 0;
    const variacoes = d.data.variacoes.map((x) => (mesmaVar(x, tam, modelo) ? { ...x, qtd: x.qtd - baixa } : x));
    const vendidos = (Number(d.data.vendidos) || 0) + baixa;
    if (await fsSet(env, caminho, { variacoes, vendidos }, { campos: ['variacoes', 'vendidos'], updateTime: d.updateTime, tolerante: true })) return baixa;
  }
  console.error('estoque n\u00e3o baixou', produtoId, modelo || '', tam);
  return null;
}
// O que o cliente pode ver do pedido
const publico = (p) => ({
  pedido: p.id, status: p.status, pago: STATUS_PAGOS.includes(p.status),
  itens: p.itens, subtotal: p.subtotal, cupom: p.cupom || null, regra: p.regra || '', desconto: p.desconto || 0, descontoPix: p.descontoPix || 0, frete: p.frete, total: p.total, recibo: p.pagamento?.recibo || '', metodo: p.pagamento?.metodo || '',
  ...(Array.isArray(p.partes) ? { partes: p.partes.map((x) => ({ p: x.p, metodo: x.metodo, valor: x.valor, pago: !!x.pago, ...(x.pago ? {} : { link: x.link || '' }) })) } : {})
});

/* ---------------- etiqueta (Melhor Envio) ---------------- */
// Etapas: carrinho > pagar com o saldo da carteira > gerar > imprimir. Cada etapa fica salva no pedido
// (campo etiqueta), entao se algo falhar no meio, chamar de novo continua de onde parou sem comprar duas vezes.
async function etiqueta(env, b, req) {
  await exigirAdmin(env, req);
  if (!env.MELHOR_ENVIO_TOKEN) throw falha('O token do Melhor Envio n\u00e3o est\u00e1 configurado no servidor');
  const id = String(b.pedido || '');
  const caminho = `pedidos/${encodeURIComponent(id)}`;
  const doc = await fsGet(env, caminho);
  if (!doc) throw falha('Pedido n\u00e3o encontrado');
  const p = doc.data;
  if (p.frete?.tipo !== 'transportadora' || !p.endereco) throw falha('Esse pedido n\u00e3o vai por transportadora');
  if (p.status === 'pago_sem_estoque') throw falha('Esse pedido foi pago, mas faltou estoque. Resolva com o cliente antes de gerar a etiqueta.');
  if (p.status === 'pago_meio_divergente') throw falha('Esse pedido teve pre\u00e7o de Pix pago no cart\u00e3o. Resolva e libere para envio antes de gerar a etiqueta.');
  if (!STATUS_ETIQUETA.includes(p.status)) throw falha('A etiqueta s\u00f3 sai depois do pagamento aprovado');
  let et = p.etiqueta || {};
  if (et.status === 'cancelada' || et.status === 'cancelando') throw falha('A etiqueta deste pedido foi cancelada. Se precisar enviar, gere uma nova no site do Melhor Envio.');
  const salvar = () => fsSet(env, caminho, { etiqueta: et, ...(et.rastreio && !p.rastreio ? { rastreio: et.rastreio } : {}) }, { campos: et.rastreio && !p.rastreio ? ['etiqueta', 'rastreio'] : ['etiqueta'] });

  // 1. carrinho: a trava do updateTime impede que dois cliques comprem duas etiquetas
  if (!et.meId) {
    if (et.status === 'criando' && Date.now() - (et.em || 0) < 120000) throw falha('A etiqueta j\u00e1 est\u00e1 sendo gerada. Espere um minuto e abra o pedido de novo.');
    const livre = await fsSet(env, caminho, { etiqueta: { status: 'criando', em: Date.now() } }, { campos: ['etiqueta'], updateTime: doc.updateTime, tolerante: true });
    if (!livre) throw falha('A etiqueta j\u00e1 est\u00e1 sendo gerada. Espere um minuto e abra o pedido de novo.');
    try {
      const c = await me(env, '/cart', await montarCarrinho(env, p));
      et = { status: 'carrinho', meId: c.id, em: Date.now() };
    } catch (e) {
      et = { status: 'erro', em: Date.now() };
      await salvar();
      throw erroME(e);
    }
    await salvar();
  }
  // 2. paga com o saldo da carteira do Melhor Envio
  if (et.status === 'carrinho') {
    const c = await me(env, '/shipment/checkout', { orders: [et.meId] }).catch((e) => { throw erroME(e, 'checkout'); });
    et = { ...et, status: 'paga', custo: Number(c.purchase?.total) || null, compra: c.purchase?.protocol || '' };
    await salvar();
  }
  // 3. gera a etiqueta
  if (et.status === 'paga') {
    await me(env, '/shipment/generate', { orders: [et.meId] }).catch((e) => { throw erroME(e); });
    et = { ...et, status: 'gerada' };
    await salvar();
  }
  // 4. link do PDF e rastreio
  if (!et.url) {
    const pr = await me(env, '/shipment/print', { mode: 'public', orders: [et.meId] }).catch((e) => { throw erroME(e); });
    et.url = pr.url || '';
  }
  if (!et.rastreio) {
    const o = await me(env, `/orders/${encodeURIComponent(et.meId)}`, null, 'GET').catch(() => ({}));
    et.rastreio = o.tracking || o.self_tracking || '';
    et.protocolo = o.protocol || '';
  }
  await salvar();
  return et;
}

// Cancela a etiqueta no Melhor Envio. Ainda no carrinho (nao paga): remove do carrinho. Ja paga ou gerada:
// confere antes se o Melhor Envio deixa cancelar (nao deixa se ja foi postada ou a coleta ja foi avisada) e
// cancela; o valor volta para a carteira do Melhor Envio em ate 12 h. Recusa nao muda nada no pedido.
const TRAVA_CANCELAR_MS = 120000;
async function cancelarEnvio(env, b, req) {
  await exigirAdmin(env, req);
  if (!env.MELHOR_ENVIO_TOKEN) throw falha('O token do Melhor Envio n\u00e3o est\u00e1 configurado no servidor');
  const id = String(b.pedido || '');
  if (!id) throw falha('Pedido n\u00e3o informado');
  const caminho = `pedidos/${encodeURIComponent(id)}`;
  const doc = await fsGet(env, caminho);
  if (!doc) throw falha('Pedido n\u00e3o encontrado');
  const p = doc.data;
  const et = p.etiqueta || {};
  // ja cancelada: devolve o estado sem chamar o Melhor Envio de novo
  if (et.status === 'cancelada') return et;
  if (!et.meId) throw falha('Esse pedido n\u00e3o tem etiqueta');
  if (p.status === 'entregue') throw falha('Esse pedido j\u00e1 foi entregue: n\u00e3o d\u00e1 para cancelar o envio');
  // trava: outro clique pode estar cancelando agora (status "cancelando" recente)
  if (et.status === 'cancelando' && Date.now() - (et.cancelandoEm || 0) < TRAVA_CANCELAR_MS)
    throw falha('O envio j\u00e1 est\u00e1 sendo cancelado. Espere um minuto e abra o pedido de novo.');
  // trava velha (o Worker caiu no meio): volta para a etapa de antes e tenta de novo
  const { antes: etapaAntes, cancelandoEm, ...resto } = et;
  const atual = et.status === 'cancelando' ? { ...resto, status: etapaAntes } : resto;
  const meId = String(atual.meId);
  const noCarrinho = ['carrinho', 'erro'].includes(atual.status) && !atual.url && !atual.rastreio;
  if (!noCarrinho && !['paga', 'gerada'].includes(atual.status) && !atual.url && !atual.rastreio)
    throw falha('N\u00e3o deu para saber em que etapa a etiqueta est\u00e1. Confira no site do Melhor Envio.');

  // etiqueta paga: pergunta antes ao Melhor Envio (so leitura, nao mexe no pedido)
  if (!noCarrinho) {
    const c = await me(env, '/shipment/cancellable', { orders: [meId] }).catch((e) => { throw erroME(e); });
    const pode = c?.[meId]?.cancellable;
    if (pode === false) throw falha('O Melhor Envio n\u00e3o deixa cancelar esta etiqueta: ela j\u00e1 foi postada ou a coleta j\u00e1 foi avisada. Fale com o suporte do Melhor Envio.');
    if (pode !== true) throw falha('O Melhor Envio n\u00e3o confirmou se a etiqueta pode ser cancelada. Tente de novo em instantes.');
  }

  // a trava do updateTime impede que dois cliques cancelem duas vezes
  const livre = await fsSet(env, caminho, { etiqueta: { ...atual, status: 'cancelando', antes: atual.status, cancelandoEm: Date.now() } }, { campos: ['etiqueta'], updateTime: doc.updateTime, tolerante: true });
  if (!livre) throw falha('O envio j\u00e1 est\u00e1 sendo cancelado. Espere um minuto e abra o pedido de novo.');
  try {
    if (noCarrinho) await me(env, `/cart/${encodeURIComponent(meId)}`, null, 'DELETE');
    else {
      const r = await me(env, '/shipment/cancel', { order: { id: meId, reason_id: '2', description: `Pedido ${id} cancelado pela loja` } });
      if (r?.[meId]?.canceled !== true) throw falha('O Melhor Envio n\u00e3o confirmou o cancelamento da etiqueta. Confira no site do Melhor Envio antes de tentar de novo.');
    }
  } catch (e) {
    // volta a etiqueta como estava (sem a trava) para poder tentar de novo
    await fsSet(env, caminho, { etiqueta: atual }, { campos: ['etiqueta'] });
    throw erroME(e);
  }
  const nova = { ...atual, status: 'cancelada', canceladaEm: Date.now() };
  // o rastreio do pedido sai se veio da etiqueta (codigo digitado a mao fica)
  const tiraRastreio = !!p.rastreio && p.rastreio === atual.rastreio;
  await fsSet(env, caminho, { etiqueta: nova, envioCancelado: true, ...(tiraRastreio ? { rastreio: '' } : {}) }, { campos: ['etiqueta', 'envioCancelado', ...(tiraRastreio ? ['rastreio'] : [])] });
  return nova;
}

async function montarCarrinho(env, p) {
  const rem = (await fsGet(env, 'interno/remetente'))?.data || {};
  const cfg = (await fsGet(env, 'config/loja'))?.data || {};
  const docRem = soDigitos(rem.documento);
  const cepRem = soDigitos(rem.cep || cfg.cepOrigem);
  if (!rem.nome || ![11, 14].includes(docRem.length) || !rem.rua || !rem.numero || !rem.cidade || cepRem.length !== 8)
    throw falha('Preencha os dados do remetente no painel: aba Loja, parte Etiquetas');

  // mesma conta da cotacao, so com o servico escolhido, para pegar as caixas (volumes)
  const servico = Number(p.frete.servicoId || String(p.frete.id).replace('me-', ''));
  const linhas = [];
  for (const i of p.itens) linhas.push({ ...i, categoria: (await fsGet(env, `produtos/${encodeURIComponent(i.id)}`))?.data?.categoria || 'camisa' });
  const cot = await me(env, '/shipment/calculate', { from: { postal_code: cepRem }, to: { postal_code: soDigitos(p.endereco.cep) }, products: produtosME(cfg, linhas), services: String(servico) });
  const s = Array.isArray(cot) ? cot.find((x) => Number(x.id) === servico) : cot;
  if (!s || s.error || !s.packages?.length) throw falha(`${p.frete.nome} n\u00e3o atende mais esse CEP${s?.error ? ` (${s.error})` : ''}. Gere a etiqueta no site do Melhor Envio.`);

  const tel = (t) => { const d = soDigitos(t); return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d; };
  const from = {
    name: rem.nome, phone: tel(rem.telefone), email: rem.email || env.MELHOR_ENVIO_EMAIL || undefined,
    address: rem.rua, complement: rem.complemento || '', number: rem.numero, district: rem.bairro || '',
    city: rem.cidade, state_abbr: String(rem.uf || '').toUpperCase(), country_id: 'BR', postal_code: cepRem
  };
  if (docRem.length === 14) Object.assign(from, { company_document: docRem, state_register: rem.ie || '' });
  else from.document = docRem;
  const e = p.endereco;
  const to = {
    name: p.cliente.nome, phone: tel(p.cliente.telefone), document: p.cliente.cpf || undefined,
    address: e.rua, complement: e.complemento || '', number: e.numero, district: e.bairro,
    city: e.cidade, state_abbr: e.uf, country_id: 'BR', postal_code: soDigitos(e.cep)
  };
  return {
    service: servico, from, to,
    products: p.itens.map((i) => ({ name: nomeVar(i.nome, i.tam, i.modelo), quantity: i.qtd, unitary_value: i.preco })),
    volumes: s.packages.map((k) => ({ height: Number(k.dimensions.height), width: Number(k.dimensions.width), length: Number(k.dimensions.length), weight: Number(k.weight) })),
    // sem nota fiscal: vai com declaracao de conteudo
    options: { insurance_value: Math.round(p.subtotal * 100) / 100, receipt: false, own_hand: false, reverse: false, non_commercial: true, platform: 'Catalogo B13', tags: [{ tag: p.id }] }
  };
}

// Chamada a API do Melhor Envio. Em erro, guarda a resposta em e.me para erroME explicar.
async function me(env, caminho, corpo, metodo = 'POST') {
  const r = await fetch(`${env.MELHOR_ENVIO_URL || 'https://melhorenvio.com.br'}/api/v2/me${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${env.MELHOR_ENVIO_TOKEN}`, Accept: 'application/json', 'Content-Type': 'application/json',
      'User-Agent': `Catalogo B13 (${env.MELHOR_ENVIO_EMAIL || 'contato'})`
    },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  // 204 (ex.: DELETE /cart/{id}) ou corpo vazio: devolve {}
  const bruto = r.status === 204 ? '' : await r.text().catch(() => '');
  let d = {};
  if (bruto) { try { d = JSON.parse(bruto); } catch { d = {}; } }
  if (!r.ok) {
    console.error('melhor envio', caminho, r.status, JSON.stringify(d));
    throw Object.assign(new Error(`melhor envio ${caminho} ${r.status}`), { me: d, status: r.status });
  }
  return d;
}
function erroME(e, etapa) {
  if (e.publico || !e.me) return e;
  const d = e.me;
  let m = (d.errors && Object.values(d.errors).flat()[0]) || d.message || d.error || `erro ${e.status}`;
  if (e.status === 401 || e.status === 403) m = 'o token venceu ou n\u00e3o tem todas as permiss\u00f5es. Gere um novo (servidor/LEIA-ME.md)';
  return falha(`Melhor Envio: ${m}${etapa === 'checkout' ? '. Confira se tem saldo na carteira do Melhor Envio.' : ''}`);
}

// So o lojista: confere o login do Firebase e se a conta esta em admins/
async function exigirAdmin(env, req) {
  const tk = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.FIREBASE_API_KEY) throw falha('Falta a vari\u00e1vel FIREBASE_API_KEY no servidor');
  if (!tk) throw falha('Entre no painel de novo');
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: tk })
  });
  const uid = (await r.json().catch(() => ({}))).users?.[0]?.localId;
  if (!uid) throw falha('Login vencido. Saia e entre no painel de novo.');
  if (!(await fsGet(env, `admins/${encodeURIComponent(uid)}`))) throw falha('Essa conta n\u00e3o tem acesso ao painel');
}

// Mesma regra de assets/data.js (cpfValido)
function cpfValido(c) {
  c = soDigitos(c);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

/* ---------------- Firestore (REST, com a conta de servico) ---------------- */
const fsBase = (env) => `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
async function fsGet(env, caminho) {
  const r = await fetch(`${fsBase(env)}/${caminho}`, { headers: { Authorization: `Bearer ${await tokenGoogle(env)}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`firestore get ${caminho} ${r.status} ${await r.text()}`);
  const d = await r.json();
  return { id: d.name.split('/').pop(), data: deCampos(d.fields || {}), updateTime: d.updateTime };
}
// novo: so cria; campos: atualiza so esses; updateTime: so se ninguem mexeu antes; tolerante: devolve false em conflito
async function fsSet(env, caminho, obj, { novo, campos, updateTime, tolerante } = {}) {
  const q = new URLSearchParams();
  (campos || []).forEach((c) => q.append('updateMask.fieldPaths', c));
  if (novo) q.set('currentDocument.exists', 'false');
  if (updateTime) q.set('currentDocument.updateTime', updateTime);
  const r = await fetch(`${fsBase(env)}/${caminho}?${q}`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${await tokenGoogle(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: paraCampos(obj) })
  });
  if (r.ok) return true;
  if (tolerante && (r.status === 400 || r.status === 409 || r.status === 412)) return false;
  throw new Error(`firestore set ${caminho} ${r.status} ${await r.text()}`);
}
async function fsCriar(env, colecao, obj) {
  const r = await fetch(`${fsBase(env)}/${colecao}`, {
    method: 'POST', headers: { Authorization: `Bearer ${await tokenGoogle(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: paraCampos(obj) })
  });
  if (!r.ok) throw new Error(`firestore create ${colecao} ${r.status} ${await r.text()}`);
}
function paraValor(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(paraValor) } };
  return { mapValue: { fields: paraCampos(v) } };
}
const paraCampos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, paraValor(v)]));
function deValor(v) {
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(deValor);
  if ('mapValue' in v) return deCampos(v.mapValue.fields || {});
  if ('timestampValue' in v) return v.timestampValue;
  return null;
}
const deCampos = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, deValor(v)]));

// Token do Google a partir da chave da conta de servico (JWT assinado com RS256)
let tokenCache = { valor: '', expira: 0 };
async function tokenGoogle(env) {
  if (tokenCache.valor && tokenCache.expira > Date.now() + 60000) return tokenCache.valor;
  const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: env.FIREBASE_CLIENT_EMAIL, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600
  })}`;
  const pem = env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const chave = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const assinatura = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(corpo)));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${b64u(assinatura)}` })
  });
  const t = await r.json();
  if (!t.access_token) throw new Error('token google: ' + JSON.stringify(t));
  tokenCache = { valor: t.access_token, expira: Date.now() + t.expires_in * 1000 };
  return t.access_token;
}

/* ---------------- utilidades ---------------- */
function corsHeaders(req, env) {
  const origem = req.headers.get('Origin') || '';
  let permitida = '';
  try { permitida = new URL(env.SITE_URL).origin; } catch {}
  const extras = String(env.ORIGENS_EXTRAS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    'Access-Control-Allow-Origin': origem && (origem === permitida || extras.includes(origem)) ? origem : permitida,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin'
  };
}
function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}
