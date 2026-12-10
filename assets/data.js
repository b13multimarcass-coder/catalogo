// Camada de dados: o mesmo conjunto de funções roda em dois modos.
// - demo: dados no localStorage, com produtos de exemplo
// - firebase: Auth + Firestore (plano gratuito). Fotos comprimidas ficam no Firestore.
import { FB_CFG, FB_HOSTS, LOJA_PADRAO } from './config.js?v=20261210b';
import { cepNaLista } from './cep.js?v=20261210b';
import { comCache, catalogoSemFotos, temSemCapa } from './cache.js?v=20261210b';

// Emulador local (só no computador de quem testa): http://localhost:8000/?emulador liga o Firebase com o
// projeto demo-b13 no Firestore (127.0.0.1:8080) e no Auth (127.0.0.1:9099). Vale até fechar a aba.
// Nunca fala com o banco de produção.
export const EMULADOR = (() => {
  try {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return false;
    if (new URLSearchParams(location.search).has('emulador')) sessionStorage.setItem('b13-emulador', '1');
    return sessionStorage.getItem('b13-emulador') === '1';
  } catch { return false; }
})();
export const modo = EMULADOR || (FB_CFG && FB_HOSTS.includes(location.hostname)) ? 'firebase' : 'demo';

let api;
export async function abrir() {
  // os produtos de exemplo (seed.js, 15 KB) só descem no modo demonstração
  if (!api) api = modo === 'firebase' ? await firebaseApi() : demoApi(await import('./seed.js?v=20261210b'));
  return api;
}

export const esgotado = (p) => p.esgotadoManual || p.variacoes.every((v) => v.qtd <= 0);
export const totalEstoque = (p) => p.variacoes.reduce((s, v) => s + Math.max(0, v.qtd), 0);
export const precoAtual = (p) => (p.promo && p.promo < p.preco ? p.promo : p.preco);
const sinal = (t) => (t === 'entrada' ? 1 : -1);

/* ---------------- versão da chuteira (Futsal, Society, Campo) ---------------- */
// Produto: modelos = lista de versões na ordem que o lojista marcou, ex.: ['Futsal', 'Society'].
// Cada variação pode ter modelo: { tam: '40', qtd: 2, modelo: 'Society' }. Sem modelos (ou lista vazia)
// o produto é como sempre foi (variações sem modelo). Na tela o rótulo é "Versão".
// NÃO confundir com o campo versao (Torcedor/Jogador das camisas), que continua igual.
// Mesma regra em servidor/worker.js (mesmaVar): mude nos dois lugares.
export const MODELOS_PADRAO = { chuteira: ['Futsal', 'Society', 'Campo'] };
export const MAX_MODELO = 20; // letras do nome de uma versão
export const mesmaVar = (v, tam, modelo) => !!v && v.tam === tam && (v.modelo || '') === (modelo || '');
// versões do produto: só textos preenchidos, sem repetir, na ordem do cadastro
export const modelosDe = (p) => [...new Set((Array.isArray(p?.modelos) ? p.modelos : []).map((m) => (typeof m === 'string' ? m.trim() : '')).filter(Boolean))];
export const varDe = (p, tam, modelo) => (p?.variacoes || []).find((v) => mesmaVar(v, tam, modelo));
export const estoqueDe = (p, tam, modelo) => (p.esgotadoManual ? 0 : Number(varDe(p, tam, modelo)?.qtd) || 0);
// tamanho que já vem marcado na página do produto: o único com estoque na versão escolhida (ou no produto
// sem versão). Produto com versão e nenhuma escolhida, esgotado ou com 2+ tamanhos: '' (o cliente escolhe).
export function tamUnico(p, modelo = '') {
  if (!p || p.esgotadoManual) return '';
  const comMod = modelosDe(p).length > 0;
  if (comMod && !modelo) return '';
  const tams = new Set((p.variacoes || []).filter((v) => Number(v.qtd) > 0 && (!comMod || (v.modelo || '') === modelo)).map((v) => v.tam));
  return tams.size === 1 ? [...tams][0] : '';
}
// texto da linha: "Versão Society · Tamanho 40" (sem versão: "Tamanho 40")
export const rotuloVar = (tam, modelo) => `${modelo ? `Versão ${modelo} · ` : ''}Tamanho ${tam}`;

// Diferença de estoque entre o cadastro antigo e o novo vira movimentação
export function ajustesDoCadastro(antes, depois, produtoId, nome, custo) {
  const movs = [];
  const mov = (v, d) => movs.push({
    produtoId, nome, tam: v.tam, ...(v.modelo ? { modelo: v.modelo } : {}), tipo: d > 0 ? 'entrada' : 'saida', qtd: Math.abs(d),
    preco: 0, custo, data: Date.now(), obs: antes ? 'Ajuste no cadastro' : 'Estoque inicial'
  });
  depois.variacoes.forEach((v) => {
    const old = antes?.variacoes.find((o) => mesmaVar(o, v.tam, v.modelo))?.qtd || 0;
    const d = v.qtd - old;
    if (d !== 0) mov(v, d);
  });
  // com versões: tamanho que saiu (ou mudou de versão) com estoque vira saída, para o histórico fechar.
  // Produto sem versão continua como sempre: tirar um tamanho não lança nada.
  const comVersao = (x) => !!x?.variacoes?.some((v) => v.modelo);
  if (antes && (comVersao(antes) || comVersao(depois)))
    antes.variacoes.forEach((o) => { if (o.qtd > 0 && !depois.variacoes.some((v) => mesmaVar(v, o.tam, o.modelo))) mov(o, -o.qtd); });
  return movs;
}

/* ---------------- modo demonstração ---------------- */
function demoApi({ seedDemo, pedidosDemo, rastreioDemo }) {
  const KEY = 'b13-demo-v1';
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { s = null; }
  if (!s) s = seedDemo(LOJA_PADRAO);
  s.config = { ...LOJA_PADRAO, ...s.config };
  if (!s.pedidos) s.pedidos = pedidosDemo(s);
  if (!s.dias) Object.assign(s, rastreioDemo(s));
  const salvar = () => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch { throw new Error('O modo demonstração guarda pouca coisa no navegador. Com o Firebase ligado esse limite some.'); }
  };
  salvar();
  const novoId = (p) => p + ++s.seq;
  let user = sessionStorage.getItem('b13-demo-user') ? { email: 'demo@b13' } : null;
  const ouvintes = [];

  function aplicarMov(m) {
    const p = s.produtos[m.produtoId];
    if (!p) return;
    const v = p.variacoes.find((x) => mesmaVar(x, m.tam, m.modelo));
    if (v) v.qtd += sinal(m.tipo) * m.qtd;
    if (m.tipo === 'venda') p.vendidos = Math.max(0, (p.vendidos || 0) + m.qtd);
  }

  return {
    modo: 'demo',
    async config() { return s.config; },
    async produtos() { return Object.values(s.produtos); },
    async fotos(p) { return (p.fotoIds || []).map((id) => ({ id, ...s.fotos[id] })).filter((f) => f.full); },
    async capa(id) { return s.produtos[id]?.thumb || ''; }, // demonstração não tem capaV: usa a miniatura
    async contar(id, campo) { s.stats[id] = s.stats[id] || { views: 0, whats: 0 }; s.stats[id][campo]++; salvar(); },

    onAuth(cb) { ouvintes.push(cb); cb(user); },
    async entrar() { user = { email: 'demo@b13' }; sessionStorage.setItem('b13-demo-user', '1'); ouvintes.forEach((f) => f(user)); },
    async entrarGoogle() { return this.entrar(); },
    async sair() { user = null; sessionStorage.removeItem('b13-demo-user'); ouvintes.forEach((f) => f(user)); },

    async privados() { return s.priv; },
    async stats() { return s.stats; },
    async movimentos() { return [...s.movimentos].sort((a, b) => b.data - a.data); },

    async salvarProduto({ id, dados, custo, fotos }) {
      id = id || novoId('p');
      const antes = s.produtos[id];
      const fotoIds = fotos.map((f) => {
        if (f.id) return f.id;
        const fid = novoId('f');
        s.fotos[fid] = { full: f.full, thumb: f.thumb };
        return fid;
      });
      (antes?.fotoIds || []).filter((f) => !fotoIds.includes(f)).forEach((f) => delete s.fotos[f]);
      const prod = { ...dados, id, fotoIds, thumb: fotos[0]?.thumb || '', criadoEm: antes?.criadoEm || Date.now() };
      ajustesDoCadastro(antes, prod, id, prod.nome, custo).forEach((m) => s.movimentos.push({ id: novoId('m'), ...m }));
      s.produtos[id] = prod;
      s.priv[id] = { custo };
      salvar();
      return id;
    },
    async excluirProduto(id) {
      (s.produtos[id]?.fotoIds || []).forEach((f) => delete s.fotos[f]);
      delete s.produtos[id]; delete s.priv[id]; delete s.stats[id];
      salvar();
    },
    async registrar(m) {
      const mov = { id: novoId('m'), ...m };
      aplicarMov(mov);
      s.movimentos.push(mov);
      salvar();
    },
    async excluirMovimento(id) {
      const m = s.movimentos.find((x) => x.id === id);
      if (!m) return;
      aplicarMov({ ...m, qtd: -m.qtd });
      s.movimentos = s.movimentos.filter((x) => x.id !== id);
      salvar();
    },
    async salvarConfig(c) { s.config = { ...s.config, ...c }; salvar(); },
    async pedidos() { return [...s.pedidos].sort((a, b) => b.criadoEm - a.criadoEm); },
    async salvarPedido(p) { s.pedidos = s.pedidos.filter((x) => x.id !== p.id).concat(p); salvar(); },
    async atualizarPedido(id, campos) { const p = s.pedidos.find((x) => x.id === id); if (p) Object.assign(p, campos); salvar(); },
    async remetente() { return s.remetente || {}; },
    async salvarLead(l) { s.leads = [...(s.leads || []), { id: novoId('l'), ...l }]; salvar(); },
    async leads() { return [...(s.leads || [])].sort((a, b) => b.criadoEm - a.criadoEm); },
    async excluirLead(id) { s.leads = (s.leads || []).filter((x) => x.id !== id); salvar(); },
    async cupons() { return Object.values(s.cupons || {}).sort((a, b) => a.codigo.localeCompare(b.codigo)); },
    async salvarCupom(c) { s.cupons = { ...(s.cupons || {}), [c.codigo]: c }; salvar(); },
    async excluirCupom(codigo) { delete (s.cupons || {})[codigo]; salvar(); },
    async salvarRemetente(r) { s.remetente = r; salvar(); },
    async gestao() { return s.gestao || {}; },
    async salvarGestao(g) { s.gestao = { ...(s.gestao || {}), ...g }; salvar(); },
    async token() { return 'demo'; },
    // rastreio do site: contadores do dia e ficha de cada visitante
    async somar(chaves) { const o = ((s.dias ||= {})[diaDe()] ||= {}); chaves.forEach((k) => (o[k] = (o[k] || 0) + 1)); salvar(); },
    async visitante(vid, dados, novaVisita) {
      const v = ((s.visitantes ||= {})[vid] ||= { criadoEm: Date.now(), visitas: 0 });
      Object.assign(v, dados); if (novaVisita) v.visitas++;
      salvar();
    },
    // fotos da loja (prova social: clientes, pedidos enviados)
    async salvarFotoLoja(f) { const id = novoId('f'); s.fotos[id] = { full: f.full, thumb: f.thumb, loja: 1 }; salvar(); return id; },
    async excluirFotoLoja(id) { delete s.fotos[id]; salvar(); },
    async fotosLoja(ids) { return (ids || []).map((id) => ({ id, ...s.fotos[id] })).filter((f) => f.full); },
    // banner leve (config/banner na versão Firebase)
    async banner() { return s.banner || null; },
    async salvarBanner(b) { s.banner = { img: b.img, fotoId: b.fotoId, v: b.v, w: b.w, h: b.h }; salvar(); },
    async apagarBanner() { delete s.banner; salvar(); },
    async capas() { return []; }, // demonstração não tem capas leves
    async dias() { return Object.entries(s.dias || {}).map(([id, d]) => ({ id, ...d })); },
    async visitantes(desde) { return Object.entries(s.visitantes || {}).map(([id, v]) => ({ id, ...v })).filter((v) => v.ultimo >= desde); },
    async marcarVisitante(id, campos) { Object.assign(s.visitantes?.[id] || {}, campos); salvar(); },
    async resetarDemo() { localStorage.removeItem(KEY); }
  };
}

/* ---------------- capa da vitrine ---------------- */
// Decide a capa de um cadastro. Devolve { v, img } (capa nova), { v } (mantém a capa que já existe),
// { thumb } (não deu para gerar a capa: guarda a miniatura, como antes) ou {} (produto sem foto).
export async function capaDoCadastro(antes, fotos, gerar = capaDe, agora = Date.now) {
  const f0 = fotos[0];
  if (!f0) return {};
  const mesma = !!f0.id && f0.id === antes?.fotoIds?.[0];
  if (mesma && antes?.capaV) return { v: antes.capaV };
  const src = f0.thumb || f0.full;
  if (src) { try { const img = await gerar(src); if (img) return { v: agora(), img }; } catch {} }
  return { thumb: (mesma && antes?.thumb) || f0.thumb || '' };
}

/* ---------------- Firebase ---------------- */
async function firebaseApi() {
  const V = '10.12.2';
  const base = `https://www.gstatic.com/firebasejs/${V}/`;
  // a vitrine só precisa do app e do Firestore. O login (firebase-auth.js, ~100 KB) desce só quando alguém
  // chama onAuth/entrar/entrarGoogle/sair/token (painel e etiqueta). O Firestore passa a usar o login
  // assim que o Auth é registrado no mesmo app.
  const [A, F] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-firestore.js')]);
  const app = A.initializeApp(EMULADOR ? { ...FB_CFG, projectId: 'demo-b13' } : FB_CFG);
  const db = F.getFirestore(app);
  if (EMULADOR) F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  let U, auth, carregandoAuth;
  const comAuth = () => (carregandoAuth ||= import(base + 'firebase-auth.js').then((m) => {
    U = m; auth = U.getAuth(app);
    if (EMULADOR) U.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }));
  const { doc, collection, getDoc, getDocs, setDoc, deleteDoc, writeBatch, runTransaction, increment, query, where } = F;

  const lista = async (nome) => (await getDocs(collection(db, nome))).docs.map((d) => ({ id: d.id, ...d.data() }));
  const mapa = async (nome) => Object.fromEntries((await lista(nome)).map((d) => [d.id, d]));

  return {
    modo: 'firebase',
    // op.cache (só a vitrine): devolve a cópia do aparelho na hora e chama op.aoMudar(fresco) se mudar
    // (assets/cache.js). O painel sempre lê do banco.
    async config(op = {}) {
      const ler = async () => { const d = await getDoc(doc(db, 'config', 'loja')); return d.exists() ? d.data() : {}; };
      const junta = (c) => ({ ...LOJA_PADRAO, ...c });
      if (!op.cache) return junta(await ler());
      return junta(await comCache({ chave: 'b13-cfg-v1', buscar: ler, aoMudar: op.aoMudar && ((c) => op.aoMudar(junta(c))) }));
    },
    async produtos(op = {}) {
      if (!op.cache) return lista('produtos');
      return comCache({ chave: 'b13-cat-v1', buscar: () => lista('produtos'), limpar: catalogoSemFotos, precisaRede: temSemCapa, aoMudar: op.aoMudar });
    },
    async fotos(p) {
      const ds = await Promise.all((p.fotoIds || []).map((id) => getDoc(doc(db, 'fotos', id))));
      return ds.filter((d) => d.exists()).map((d) => ({ id: d.id, ...d.data() }));
    },
    // capa leve da vitrine (capas/{produtoId}); assets/capas.js chama só quando o card chega perto da tela
    async capa(id) { const d = await getDoc(doc(db, 'capas', id)); return d.exists() ? d.data().img || '' : ''; },
    // migração (painel > Loja > Otimizar fotos da vitrine). lote: até 20 [{ id, img }].
    // 1º grava as capas; só depois de confirmada essa gravação o produto ganha capaV e perde o thumb antigo.
    async gravarCapas(lote) {
      if (!lote.length) return;
      if (lote.length > 20) throw new Error('No máximo 20 capas por lote');
      const v = Date.now();
      const bc = writeBatch(db);
      lote.forEach(({ id, img }) => bc.set(doc(db, 'capas', id), { img, v }));
      await bc.commit();
      const bp = writeBatch(db);
      lote.forEach(({ id }) => bp.update(doc(db, 'produtos', id), { capaV: v, thumb: F.deleteField() }));
      await bp.commit();
    },
    async contar(id, campo) {
      try { await setDoc(doc(db, 'stats', id), { [campo]: increment(1) }, { merge: true }); } catch {}
    },

    onAuth(cb) { comAuth().then(() => U.onAuthStateChanged(auth, cb)); },
    async entrar(email, senha) { await comAuth(); return U.signInWithEmailAndPassword(auth, email, senha); },
    async entrarGoogle() { await comAuth(); return U.signInWithPopup(auth, new U.GoogleAuthProvider()); },
    async sair() { await comAuth(); return U.signOut(auth); },

    async privados() { return mapa('priv'); },
    async stats() { return mapa('stats'); },
    async movimentos() { return (await lista('movimentos')).sort((a, b) => b.data - a.data); },

    async salvarProduto({ id, dados, custo, fotos }) {
      const ref = id ? doc(db, 'produtos', id) : doc(collection(db, 'produtos'));
      const antesSnap = id ? await getDoc(ref) : null;
      const antes = antesSnap?.exists() ? antesSnap.data() : null;
      const b = writeBatch(db);
      const fotoIds = fotos.map((f) => {
        if (f.id) return f.id;
        const fr = doc(collection(db, 'fotos'));
        b.set(fr, { full: f.full, thumb: f.thumb, produtoId: ref.id });
        return fr.id;
      });
      (antes?.fotoIds || []).filter((f) => !fotoIds.includes(f)).forEach((f) => b.delete(doc(db, 'fotos', f)));
      // capa leve em capas/{id}, no mesmo lote. O produto guarda só capaV (quando a capa foi salva) e não leva mais thumb.
      const capa = await capaDoCadastro(antes, fotos);
      const prod = { ...dados, fotoIds, criadoEm: antes?.criadoEm || Date.now(), ...(capa.v ? { capaV: capa.v } : {}), ...(capa.thumb ? { thumb: capa.thumb } : {}) };
      delete prod.id;
      if (capa.img) b.set(doc(db, 'capas', ref.id), { img: capa.img, v: capa.v });
      else if (!capa.v) b.delete(doc(db, 'capas', ref.id));
      b.set(ref, prod);
      b.set(doc(db, 'priv', ref.id), { custo });
      ajustesDoCadastro(antes, prod, ref.id, prod.nome, custo).forEach((m) => b.set(doc(collection(db, 'movimentos')), m));
      await b.commit();
      return ref.id;
    },
    async excluirProduto(id) {
      const snap = await getDoc(doc(db, 'produtos', id));
      const b = writeBatch(db);
      (snap.data()?.fotoIds || []).forEach((f) => b.delete(doc(db, 'fotos', f)));
      ['produtos', 'priv', 'stats', 'capas'].forEach((c) => b.delete(doc(db, c, id)));
      await b.commit();
    },
    async registrar(m, inverter = false) {
      await runTransaction(db, async (t) => {
        const ref = doc(db, 'produtos', m.produtoId);
        const snap = await t.get(ref);
        if (snap.exists()) {
          const variacoes = snap.data().variacoes.map((v) =>
            mesmaVar(v, m.tam, m.modelo) ? { ...v, qtd: v.qtd + sinal(m.tipo) * m.qtd * (inverter ? -1 : 1) } : v);
          const extra = m.tipo === 'venda' ? { vendidos: Math.max(0, (snap.data().vendidos || 0) + m.qtd * (inverter ? -1 : 1)) } : {};
          t.update(ref, { variacoes, ...extra });
        }
        if (inverter) t.delete(doc(db, 'movimentos', m.id));
        else t.set(doc(collection(db, 'movimentos')), m);
      });
    },
    async excluirMovimento(id) {
      const snap = await getDoc(doc(db, 'movimentos', id));
      if (snap.exists()) await this.registrar({ id, ...snap.data() }, true);
    },
    async salvarConfig(c) { await setDoc(doc(db, 'config', 'loja'), c, { merge: true }); },
    async pedidos() { return (await lista('pedidos')).sort((a, b) => b.criadoEm - a.criadoEm); },
    async atualizarPedido(id, campos) { await setDoc(doc(db, 'pedidos', id), campos, { merge: true }); },
    // dados de quem envia (vão na etiqueta). Ficam em interno/, que só o lojista lê.
    async remetente() { const d = await getDoc(doc(db, 'interno', 'remetente')); return d.exists() ? d.data() : {}; },
    // contatos do cupom de primeira compra: o cliente só cria; o lojista lê
    async salvarLead(l) { await setDoc(doc(collection(db, 'leads')), l); },
    async leads() { return (await lista('leads')).sort((a, b) => b.criadoEm - a.criadoEm); },
    async excluirLead(id) { await deleteDoc(doc(db, 'leads', id)); },
    // cupons: só o lojista lê a lista; o cliente confere um código pelo servidor (/cupom)
    async cupons() { return (await lista('cupons')).map((c) => ({ ...c, codigo: c.id })).sort((a, b) => a.codigo.localeCompare(b.codigo)); },
    async salvarCupom(c) { await setDoc(doc(db, 'cupons', c.codigo), { pct: c.pct, ativo: c.ativo !== false, criadoEm: c.criadoEm || Date.now() }); },
    async excluirCupom(codigo) { await deleteDoc(doc(db, 'cupons', codigo)); },
    async salvarRemetente(r) { await setDoc(doc(db, 'interno', 'remetente'), r); },
    async gestao() { const d = await getDoc(doc(db, 'interno', 'gestao')); return d.exists() ? d.data() : {}; },
    async salvarGestao(g) { await setDoc(doc(db, 'interno', 'gestao'), g, { merge: true }); },
    async token() { await comAuth(); await auth.authStateReady(); return auth.currentUser?.getIdToken(); },
    // rastreio do site (regras: só soma +1, no máximo 4 contadores por vez)
    async somar(chaves) {
      try { await setDoc(doc(db, 'dias', diaDe()), Object.fromEntries(chaves.slice(0, 4).map((k) => [k, increment(1)])), { merge: true }); } catch {}
    },
    async visitante(vid, dados, novaVisita) {
      try { await setDoc(doc(db, 'visitantes', vid), { ...dados, ...(novaVisita ? { visitas: increment(1) } : {}) }, { merge: true }); } catch {}
    },
    async dias() { return lista('dias'); },
    async salvarFotoLoja(f) { const r = doc(collection(db, 'fotos')); await setDoc(r, { full: f.full, thumb: f.thumb, loja: true }); return r.id; },
    async excluirFotoLoja(id) { await deleteDoc(doc(db, 'fotos', id)); },
    async fotosLoja(ids) {
      const ds = await Promise.all((ids || []).map((id) => getDoc(doc(db, 'fotos', id))));
      return ds.filter((d) => d.exists()).map((d) => ({ id: d.id, ...d.data() }));
    },
    // banner leve: config/banner = { img, fotoId, v, w, h } (o painel grava; a vitrine lê cedo pelo banner-cedo.js)
    async banner() { const d = await getDoc(doc(db, 'config', 'banner')); return d.exists() ? d.data() : null; },
    async salvarBanner(b) { await setDoc(doc(db, 'config', 'banner'), { img: b.img, fotoId: b.fotoId, v: b.v, w: b.w, h: b.h }); },
    async apagarBanner() { await deleteDoc(doc(db, 'config', 'banner')); },
    // todas as capas (painel > Refazer capas em JPEG; só quando o lojista aperta, nunca ao abrir o painel)
    async capas() { return lista('capas'); },
    async visitantes(desde) {
      return (await getDocs(query(collection(db, 'visitantes'), where('ultimo', '>=', desde)))).docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async marcarVisitante(id, campos) { await setDoc(doc(db, 'visitantes', id), campos, { merge: true }); }
  };
}

/* ---------------- entrega ---------------- */
// Mesma regra em servidor/worker.js: mude nos dois lugares.
export const soDigitos = (t) => String(t || '').replace(/\D/g, '');
export function opcoesLocais(cfg, cep, subtotal) {
  const ops = [];
  const gratis = Number(cfg.freteGratisAcima) > 0 && subtotal >= Number(cfg.freteGratisAcima);
  if (cfg.retirada) ops.push({ id: 'retirada', tipo: 'retirada', nome: 'Retirar na loja', preco: 0, detalhe: cfg.enderecoRetirada || 'Combine o horário pelo WhatsApp' });
  // cepsLocais: começos de CEP e faixas, separados por vírgula ou ponto e vírgula (assets/cep.js)
  if (cfg.entregaLocal && cepNaLista(cfg.cepsLocais, cep))
    ops.push({ id: 'local', tipo: 'local', nome: `Entrega em ${cfg.cidade || 'sua cidade'}`, preco: gratis ? 0 : Number(cfg.valorEntregaLocal) || 0, detalhe: 'Entrega da própria loja' });
  return ops;
}
// Opção de entrega que já vem marcada no checkout. CEP com entrega local: a entrega da loja
// (se ela não existir, a retirada). Fora da cidade: a transportadora mais barata. Nunca a mais cara.
export function freteInicial(opcoes) {
  const l = Array.isArray(opcoes) ? opcoes : [];
  if (!l.length) return '';
  const local = l.find((o) => o.tipo === 'local');
  if (local) return local.id;
  const transp = l.filter((o) => o.tipo === 'transportadora').sort((a, b) => (Number(a.preco) || 0) - (Number(b.preco) || 0));
  return (transp[0] || l.find((o) => o.tipo === 'retirada') || l[0]).id;
}
// Erro da cotação de frete na tela. Sem resposta do Worker (sem internet, Worker fora do ar) o navegador
// solta "Failed to fetch" / "Load failed" / "NetworkError" em inglês: troca por uma frase em português.
// Mensagem do próprio servidor (já em português, ex.: CEP não encontrado) passa como veio.
export const ERRO_FRETE = 'Não conseguimos calcular o frete agora. Tente de novo ou fale com a loja no WhatsApp.';
export function msgErroFrete(e) {
  const m = String(e?.message || '').trim();
  if (!m || e?.name === 'TypeError' || /failed to fetch|load failed|networkerror|network request failed|fetch/i.test(m)) return ERRO_FRETE;
  return m;
}
// Nome da opção de frete na tela. Transportadora: "Empresa · serviço", sem o ponto que o Melhor Envio põe no
// começo de alguns serviços (".Package" → "Jadlog · Package"). Não inventa serviço: só limpa o que veio.
export function nomeFrete(o) {
  if (!o) return '';
  const serv = String(o.nome || '').trim();
  if (o.tipo !== 'transportadora') return serv;
  const limpo = serv.replace(/^[.\s]+/, '');
  const emp = String(o.empresa || '').trim();
  if (!emp) return limpo;
  if (!limpo || limpo.toLowerCase() === emp.toLowerCase()) return emp;
  return `${emp} · ${limpo}`;
}
// Quais opções de frete aparecem logo e quais ficam atrás de "Ver mais opções".
// Sempre à mostra: retirada e entrega local. Das transportadoras, 3: a mais barata, a mais rápida
// (empate no prazo: a mais barata) e uma dos Correios (PAC/SEDEX) se ainda não estiver; sem repetir.
// Se essas coincidirem, completa até 3 com as próximas mais baratas.
// A marcada (freteId) fica sempre à mostra. A ordem da lista original é mantida nos dois grupos.
export function fretesVisiveis(opcoes, freteId = '') {
  const l = Array.isArray(opcoes) ? opcoes.filter(Boolean) : [];
  const transp = l.filter((o) => o.tipo === 'transportadora');
  const preco = (o) => (Number.isFinite(Number(o.preco)) ? Number(o.preco) : Infinity);
  const prazo = (o) => (Number(o.prazo) > 0 ? Number(o.prazo) : Infinity);
  const menor = (lista, cmp) => lista.reduce((m, o) => (!m || cmp(o, m) < 0 ? o : m), null);
  const ids = new Set();
  const barata = menor(transp, (a, b) => preco(a) - preco(b));
  const rapida = menor(transp, (a, b) => prazo(a) - prazo(b) || preco(a) - preco(b));
  if (barata) ids.add(barata.id);
  if (rapida) ids.add(rapida.id);
  const correios = transp.filter((o) => /correios/i.test(o.empresa || '') || /^\.?\s*(pac|sedex)\b/i.test(o.nome || ''));
  if (correios.length && !correios.some((o) => ids.has(o.id))) ids.add(menor(correios, (a, b) => preco(a) - preco(b)).id);
  // a mais barata já é a mais rápida (ou não há Correios): completa até 3 com as próximas mais baratas
  [...transp].sort((a, b) => preco(a) - preco(b)).forEach((o) => { if (ids.size < 3) ids.add(o.id); });
  if (freteId && transp.some((o) => o.id === freteId)) ids.add(freteId);
  const ve = (o) => o.tipo !== 'transportadora' || ids.has(o.id);
  return { visiveis: l.filter(ve), resto: l.filter((o) => !ve(o)) };
}
// CPF do cliente vai na etiqueta. Mesma regra em servidor/worker.js.
export function cpfValido(c) {
  c = soDigitos(c);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}
// Regras de preço do pedido. A MESMA função está em assets/data.js e em servidor/worker.js: mude nos dois.
// linhas: [{ preco (já com promoção e personalização), qtd, categoria }]. O combo vale só para os tipos do painel e dá de graça as peças mais baratas. Ordem: maior entre cupom e desconto
// progressivo (não somam) e, por cima, o desconto do Pix.
// Recursos ligáveis do painel: { ativo, ate: 'AAAA-MM-DD' (opcional, vale até o fim desse dia, horário de Brasília) }
export const ateFim = (ate) => (ate && /^\d{4}-\d{2}-\d{2}$/.test(ate) ? Date.parse(ate + 'T23:59:59-03:00') : Infinity);
export const ligado = (x) => !!x?.ativo && Date.now() <= ateFim(x.ate);
// "Leve 3, pague 2" quando a faixa foi criada assim; senão "Leve 3 e ganhe 10%"
export const rotuloFaixa = (f) => (f.pague ? `Leve ${f.qtd}, pague ${f.pague}` : `Leve ${f.qtd} e ganhe ${f.pct}%`);
export function faixaProgressiva(cfg, pecas) {
  const p = cfg.progressivo;
  if (!ligado(p)) return null;
  return (p.faixas || []).filter((f) => f.qtd > 1 && f.pct > 0 && pecas >= f.qtd).sort((a, b) => b.pct - a.pct)[0] || null;
}
export function calcularPedido(cfg, linhas, cupom, metodo) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const pecas = linhas.reduce((t, l) => t + l.qtd, 0);
  const bruto0 = linhas.reduce((t, l) => t + l.preco * l.qtd, 0);
  // combo: só os tipos escolhidos no painel (padrão: camisas, torcedor e jogador misturados).
  // "Leve 3, pague 2": a peça mais barata de cada 3 sai de graça (o desconto vai sempre nas mais baratas).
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
  // cada linha vira uma ou duas: as peças pagas e, no "pague X", as que saem de graça (brinde)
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
// Pix + cartão: o cliente diz quanto vai no cartão; o resto vai no Pix, com o desconto do Pix só na parte do Pix.
// semDesconto: o Worker sem a chave da InfinitePay não dá desconto do Pix (igual ao pagamento normal).
// Mesma regra de servidor/worker.js (pagamentoMisto): mude nos dois lugares.
export const MIN_PARTE = 5;
export function pagamentoMisto(cfg, conta, frete, valorCartao, semDesconto) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const pct = semDesconto ? 0 : Math.min(30, Math.max(0, Number(cfg.pixDesconto) || 0));
  const bruto = r2(conta.total + (Number(frete) || 0));
  const cartao = r2(Number(valorCartao) || 0);
  const resto = r2(bruto - cartao);
  const descontoPix = bruto > 0 && resto > 0 ? r2(conta.total * (resto / bruto) * pct / 100) : 0;
  const pix = r2(resto - descontoPix);
  return { cartao, pix, descontoPix, pct, bruto, total: r2(cartao + pix), ok: cartao >= MIN_PARTE && pix >= MIN_PARTE };
}
export const persDe = (cfg) => ({ ativo: false, preco: 30, maxNome: 12, ...(cfg.pers || {}) });
// patches oferecidos junto da personalização (painel > Loja). Mesma regra em servidor/worker.js.
export const patchesDe = (pers) => (pers.patch?.ativo ? String(pers.patch.nomes || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8) : []);
// preço de uma peça da sacola: produto (com promoção) + personalização + patch
export const precoComPers = (base, pers, i) => Math.round((base + (i.pers?.nome || i.pers?.numero ? Number(pers.preco) || 0 : 0) + (i.pers?.patch ? Number(pers.patch?.preco) || 0 : 0)) * 100) / 100;
export const VERSOES = ['Torcedor', 'Jogador', 'Retrô', 'Feminina', 'Infantil'];
export const codigoCupom = (t) => String(t || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);
export const STATUS_PEDIDO = {
  aguardando: 'Aguardando pagamento', pago: 'Pago, a enviar', pago_sem_estoque: 'Pago, sem estoque', pago_meio_divergente: 'Pago no cartão com preço de Pix', enviado: 'Enviado', entregue: 'Entregue', cancelado: 'Cancelado'
};
// status que contam como pago (mesma lista em servidor/worker.js)
export const STATUS_PAGOS = ['pago', 'pago_sem_estoque', 'pago_meio_divergente', 'enviado', 'entregue'];
// status travados que o lojista resolve com o cliente e libera no painel ("Resolvido: liberar para envio"):
// o status volta para "pago" e a etiqueta do Melhor Envio fica liberada
export const STATUS_LIBERAR = ['pago_sem_estoque', 'pago_meio_divergente'];

// Parcelamento (decisão da loja): até 3x sem juros (a loja paga a taxa) e de 4x a 12x com juros
// (o cliente paga a taxa da InfinitePay a partir da 4ª parcela). O servidor manda o mesmo 3 para a
// InfinitePay (assured_installments). O valor dos juros vem da InfinitePay: o site não inventa número.
export const PARC_SEM_JUROS = 3;
export const PARC_MAX = 12;
export const TXT_PARC = `até ${PARC_SEM_JUROS}x sem juros ou até ${PARC_MAX}x com juros`;
// Frases escritas no painel (faixa do topo, benefícios): "12x sem juros" vira a regra certa,
// para o site nunca prometer "sem juros" acima de 3x.
export const ajustarJuros = (t) => String(t || '')
  .replace(/(?:até\s+)?(\d{1,2})\s*x\s*sem\s*juros/gi, (m, n) => (Number(n) > PARC_SEM_JUROS ? TXT_PARC : m));

/* ---------------- utilidades ---------------- */
// dia no fuso do aparelho, ex.: 2026-11-23 (documento dias/{dia})
export const diaDe = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// Number(): valor que veio do banco como texto nunca vira HTML na tela
export const brl = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const CATEGORIAS = [
  { id: 'camisa', nome: 'Camisas', um: 'Camisa' },
  { id: 'chuteira', nome: 'Chuteiras', um: 'Chuteira' },
  { id: 'tenis', nome: 'Tênis', um: 'Tênis' }
];
// Liga: sai sozinha do time (ou do nome da camisa). O lojista pode trocar no produto (campo liga).
export const LIGAS = ['Brasileirão', 'Seleções', 'Premier League', 'La Liga', 'Serie A', 'Bundesliga', 'Ligue 1', 'Sul-Americanos', 'Outras'];
const TIMES_LIGA = {
  'Brasileirão': ['flamengo', 'palmeiras', 'corinthians', 'sao paulo', 'santos', 'vasco', 'fluminense', 'botafogo', 'gremio', 'internacional', 'atletico mineiro', 'atletico-mg', 'atletico mg', 'galo', 'cruzeiro', 'bahia', 'vitoria', 'fortaleza', 'ceara', 'sport', 'sport recife', 'athletico', 'athletico-pr', 'athletico paranaense', 'coritiba', 'juventude', 'bragantino', 'red bull bragantino', 'mirassol', 'goias', 'nautico', 'santa cruz', 'remo', 'paysandu', 'chapecoense', 'america mineiro', 'avai', 'figueirense', 'ponte preta', 'guarani', 'cuiaba', 'criciuma', 'atletico goianiense', 'abc', 'crb', 'csa', 'confianca', 'sampaio correa'],
  'Seleções': ['brasil', 'selecao brasileira', 'selecao', 'argentina', 'franca', 'alemanha', 'portugal', 'espanha', 'inglaterra', 'italia', 'holanda', 'uruguai', 'japao', 'mexico', 'estados unidos', 'eua', 'belgica', 'croacia', 'colombia', 'chile', 'paraguai', 'peru', 'equador', 'marrocos', 'nigeria', 'camaroes', 'senegal', 'coreia do sul', 'jamaica', 'escocia', 'irlanda', 'suica', 'dinamarca', 'suecia', 'noruega'],
  'Premier League': ['manchester united', 'man united', 'manchester city', 'man city', 'liverpool', 'chelsea', 'arsenal', 'tottenham', 'newcastle', 'aston villa', 'west ham', 'everton', 'brighton', 'nottingham forest', 'wolves', 'fulham', 'crystal palace', 'leeds'],
  'La Liga': ['real madrid', 'barcelona', 'barca', 'atletico de madrid', 'atletico madrid', 'sevilla', 'valencia', 'real betis', 'betis', 'villarreal', 'athletic bilbao', 'real sociedad', 'girona'],
  'Serie A': ['juventus', 'milan', 'ac milan', 'inter de milao', 'inter milan', 'internazionale', 'napoli', 'roma', 'lazio', 'fiorentina', 'atalanta', 'bologna', 'torino'],
  'Bundesliga': ['bayern', 'bayern de munique', 'borussia dortmund', 'dortmund', 'bayer leverkusen', 'leverkusen', 'rb leipzig', 'leipzig', 'schalke', 'wolfsburg', 'eintracht frankfurt'],
  'Ligue 1': ['psg', 'paris saint-germain', 'paris saint germain', 'marseille', 'olympique de marseille', 'lyon', 'olympique lyonnais', 'monaco', 'lille', 'nice'],
  'Sul-Americanos': ['boca juniors', 'boca', 'river plate', 'river', 'racing', 'independiente', 'san lorenzo', 'penarol', 'nacional', 'colo-colo', 'colo colo', 'universidad de chile', 'velez', 'estudiantes', 'olimpia', 'cerro porteno', 'ldu', 'atletico nacional', 'millonarios', 'alianza lima', 'universitario']
};
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const CHAVES_LIGA = Object.entries(TIMES_LIGA).flatMap(([liga, ts]) => ts.map((t) => [t, liga])).sort((a, b) => b[0].length - a[0].length);
export function ligaAuto(time, nome = '') {
  const tentar = (txt) => {
    const t = ' ' + semAcento(txt).replace(/[^a-z0-9-]+/g, ' ') + ' ';
    return CHAVES_LIGA.find(([k]) => t.includes(' ' + k + ' '))?.[1] || '';
  };
  return tentar(time) || tentar(nome);
}
// Só camisa tem liga. Sem time reconhecido e com time preenchido: "Outras".
export const ligaDe = (p) => (p.categoria !== 'camisa' ? '' : p.liga || ligaAuto(p.time, p.nome) || (p.time ? 'Outras' : ''));

export const TAMANHOS = {
  camisa: ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'Infantil 8', 'Infantil 10', 'Infantil 12', 'Infantil 14'],
  chuteira: ['33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'],
  tenis: ['33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45']
};

// Comprime a foto no próprio aparelho antes de salvar. file: arquivo (File/Blob) ou endereço da imagem (data:...).
// tipo: 'image/jpeg' (padrão) ou 'image/webp'. O Safari devolve PNG quando pede WebP: aí sai JPEG com a mesma qualidade.
export function comprimir(file, max, q, tipo = 'image/jpeg') {
  return desenhar(file, max, q, tipo).then((r) => r.url);
}
// Firestore não aceita campo com mais de ~1 MB (e o documento fotos/{id} leva full + thumb juntos).
// Foto com muita textura (ex.: camisa estampada) passa disso mesmo em 1200 px / 0,8. Então: tenta a
// qualidade pedida e, se passar do limite (tamanho do texto base64), baixa a qualidade e depois o tamanho.
export const FOTO_LIMITE = 600 * 1024, THUMB_LIMITE = 200 * 1024;
export async function comprimirAte(file, max, q, limite) {
  let url = '';
  for (const lado of [max, Math.round(max * 0.8), Math.round(max * 0.65), Math.round(max * 0.5)]) {
    for (const qq of [q, 0.7, 0.6, 0.5]) {
      if (qq > q) continue;
      url = await comprimir(file, lado, qq);
      if (url.length <= limite) return url;
    }
  }
  return url;
}
export const fotoProduto = async (file) => ({ full: await comprimirAte(file, 1200, 0.8, FOTO_LIMITE), thumb: await comprimirAte(file, 600, 0.72, THUMB_LIMITE) });
// mesma coisa que comprimir, mas devolve { url, w, h } (largura e altura finais). qJpeg: qualidade do JPEG
// quando o navegador não gera o tipo pedido (padrão: a mesma q).
function desenhar(file, max, q, tipo = 'image/jpeg', qJpeg = q) {
  return new Promise((ok, erro) => {
    const img = new Image();
    const src = typeof file === 'string' ? file : URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      if (src !== file) URL.revokeObjectURL(src);
      let url = c.toDataURL(tipo, q);
      if (!url.startsWith('data:' + tipo)) url = c.toDataURL('image/jpeg', qJpeg);
      ok({ url, w: c.width, h: c.height });
    };
    img.onerror = erro;
    img.src = src;
  });
}
// Capa da vitrine (coleção capas/{produtoId}): 1ª foto com 400 px no lado maior, WebP qualidade 0,7
// (cerca de 11 KB; uns 15 KB em base64). No Safari sai JPEG 0,7 com 400 px.
export const CAPA_MAX = 400, CAPA_Q = 0.7;
export const capaDe = (src) => comprimir(src, CAPA_MAX, CAPA_Q, 'image/webp');
// O navegador gera WebP? (Chrome e Edge sim; Safari/iPhone devolve PNG e as fotos saem em JPEG, mais pesadas)
export function suportaWebp() {
  try { const c = document.createElement('canvas'); c.width = c.height = 1; return String(c.toDataURL('image/webp')).startsWith('data:image/webp'); } catch { return false; }
}
export const AVISO_JPEG_CAPAS = 'Seu navegador salva as fotos em JPEG. Use o Chrome no computador para deixar as capas mais leves.';
export const AVISO_JPEG_BANNER = 'Para o banner ficar mais leve, use o Chrome no computador.';
export const eJpeg = (img) => typeof img === 'string' && img.startsWith('data:image/jpeg');

/* ---------------- banner leve (config/banner) ---------------- */
// config/banner = { img, fotoId, v, w, h }: a foto do banner em WebP com 800 px no lado maior (o banner nunca
// passa de ~390 px de largura x 2 de densidade), meta de até 90 KB. A vitrine busca esse documento antes de o
// Firebase carregar (assets/banner-cedo.js). A foto grande de sempre (fotos/{fotoId}) continua guardada.
// Sem WebP no navegador: JPEG 800 px qualidade 0,7.
export const BANNER_LADO = 800, BANNER_Q = 0.72, BANNER_Q_JPEG = 0.7, BANNER_LIMITE = 90 * 1024;
export async function bannerLeve(src) {
  let r;
  for (const q of [BANNER_Q, 0.62, 0.52]) { // passou de 90 KB: tenta de novo com qualidade menor
    r = await desenhar(src, BANNER_LADO, q, 'image/webp', BANNER_Q_JPEG);
    if (!r.url.startsWith('data:image/webp') || r.url.length <= BANNER_LIMITE) break;
  }
  return { img: r.url, w: r.w, h: r.h, webp: r.url.startsWith('data:image/webp') };
}
// Foto do banner da vitrine (fotoId = config/loja.vendas.banner.fotoId). Ordem:
// 1. cedo: a busca do banner-cedo.js (Promise de { img, fotoId, ... } ou null), quando ela existe;
// 2. leve(): config/banner pelo SDK, só quando não houve busca cedo (ex.: o aparelho já tinha a cópia de outro banner);
// 3. grande(): fotos/{fotoId} de sempre (.full).
// A versão leve só vale se for do mesmo fotoId; senão (ou se falhar) cai na foto grande.
export async function fotoDoBanner(fotoId, { cedo, leve, grande } = {}) {
  const bate = (x) => (x && x.fotoId === fotoId && typeof x.img === 'string' && x.img.startsWith('data:image/') ? x.img : '');
  let src = '';
  if (cedo !== undefined) { try { src = bate(await cedo); } catch {} }
  else if (leve) { try { src = bate(await leve()); } catch {} }
  if (!src && grande) { try { src = (await grande())?.full || ''; } catch {} }
  return src;
}

// Pílula que desliza até a aba ativa. A barra é redesenhada a cada troca, então a pílula
// nasce na posição antiga (guardada por chave) e anima até a nova.
const pilulaAnt = {};
export function moverPilula(barra, chave, folga = [0, 0]) {
  if (!barra) return;
  let p = barra.querySelector(':scope > .pilula');
  if (!p) { p = document.createElement('span'); p.className = 'pilula'; p.setAttribute('aria-hidden', 'true'); barra.prepend(p); }
  const on = barra.querySelector(':scope > .on');
  if (!on) { p.style.opacity = 0; return; }
  const [fx, fy] = folga;
  const r = { x: on.offsetLeft + fx, y: on.offsetTop + fy, w: on.offsetWidth - 2 * fx, h: on.offsetHeight - 2 * fy };
  const por = (q) => { p.style.transform = `translate(${q.x}px, ${q.y}px)`; p.style.width = q.w + 'px'; p.style.height = q.h + 'px'; };
  const a = pilulaAnt[chave];
  p.style.transition = 'none';
  por(a || r);
  p.style.opacity = 1;
  p.getBoundingClientRect();
  p.style.transition = '';
  por(r);
  pilulaAnt[chave] = r;
}

export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ICO = {
  voltar: '<path d="M15 18l-6-6 6-6"/>',
  busca: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  filtro: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
  share: '<path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  painel: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  caixa: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
  cadeado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  regua: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  presente: '<rect x="3" y="8" width="18" height="13" rx="1"/><path d="M3 12h18M12 8v13"/><path d="M12 8C10 4 6 4 6 6.5S9 8 12 8zM12 8c2-4 6-4 6-1.5S15 8 12 8z"/>',
  setas: '<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>',
  loja: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v2a3 3 0 01-6 0 3 3 0 01-4 0 3 3 0 01-6 0V9z"/><path d="M5 13v8h14v-8"/>',
  copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
  lixo: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  alerta: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  olho: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  sair: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  casa: '<path d="M4 10.5L12 4l8 6.5V20H4z"/>',
  camisa: '<path d="M8.5 4L4 6.5l1.8 4 2-.8V20h8.4V9.7l2 .8 1.8-4L15.5 4a3.5 3.5 0 01-7 0z"/>',
  coracao: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7.4 4.3 4.3 0 0119.5 10c0 5.4-7.5 10-7.5 10z"/>',
  carrinho: '<circle cx="9.5" cy="19.5" r="1.5"/><circle cx="17.5" cy="19.5" r="1.5"/><path d="M2.5 3.5h3l2.4 11.2a1.5 1.5 0 001.5 1.2h8.3a1.5 1.5 0 001.5-1.1L21 7.5H6.4"/>',
  sacola: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6.5a3 3 0 016 0V8"/>',
  baixo: '<path d="M7 10l5 5 5-5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  menos: '<path d="M5 12h14"/>',
  caminhao: '<path d="M2 6h12v10H2z"/><path d="M14 9h4l3 3.5V16h-7"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  pix: '<path d="M12 3l9 9-9 9-9-9z"/><path d="M8 12h8"/>',
  escudo: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  cupom: '<path d="M3 8a2 2 0 002-2h14a2 2 0 002 2v2a2 2 0 000 4v2a2 2 0 00-2 2H5a2 2 0 00-2-2v-2a2 2 0 000-4z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  grafico: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  pessoas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14a6.5 6.5 0 013.5 6"/>'
};
export const ico = (n, s = 22) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n]}</svg>`;
export const icoWhats = (s = 20) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 01-3.3-2.9c-.2-.4.2-.4.7-1.3a.4.4 0 000-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.7 11.8 11.8 0 004.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 001.8-1.2 2.2 2.2 0 00.1-1.2c0-.1-.2-.2-.5-.3z"/></svg>`;
