// Capa da vitrine sob demanda (vitrine e painel).
// O <img data-capa="id" data-v="capaV"> nasce com um quadradinho transparente e só busca a capa
// (capas/{id}, ~15 KB) quando chega a 300 px da tela. Ordem: memória → IndexedDB (chave "id:v") → Firestore.
// Produto antigo, sem capaV, continua com o <img src=thumb> de sempre.
import { esc } from './data.js?v=20261129m';

export const CAPA_VAZIA = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const pronto = new Map(); // "id:v" → endereço da capa já carregada (redesenhar a tela não pisca)
const pendente = new Map(); // "id:v" → busca em andamento (dois cards do mesmo produto buscam uma vez só)
let buscar = null, io = null, banco = null;

// attrs: o resto da tag, ex.: 'alt="" loading="lazy"'
export function capaImg(p, attrs = 'alt=""') {
  if (!p?.capaV) return `<img src="${esc(p?.thumb || '')}" ${attrs}>`;
  const k = p.id + ':' + p.capaV;
  if (pronto.has(k)) return `<img src="${esc(pronto.get(k))}" data-capa="${esc(p.id)}" data-v="${esc(p.capaV)}" data-ok="1" ${attrs}>`;
  return `<img src="${CAPA_VAZIA}" data-capa="${esc(p.id)}" data-v="${esc(p.capaV)}" ${attrs}>`;
}

/* IndexedDB: guarda as capas no aparelho. Sem IndexedDB (aba anônima antiga), só memória. */
function abrirBanco() {
  return (banco ||= new Promise((ok) => {
    try {
      const r = indexedDB.open('b13-capas', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('capas');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  }));
}
async function lerBanco(k) {
  const db = await abrirBanco();
  if (!db) return null;
  return new Promise((ok) => {
    try { const r = db.transaction('capas').objectStore('capas').get(k); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); } catch { ok(null); }
  });
}
async function gravarBanco(id, v, url) {
  const db = await abrirBanco();
  if (!db) return;
  try {
    const st = db.transaction('capas', 'readwrite').objectStore('capas');
    st.delete(IDBKeyRange.bound(id + ':', id + ':￿')); // versão antiga da mesma capa sai
    st.put(url, id + ':' + v);
  } catch {}
}

// endereço da capa (memória → IndexedDB → Firestore). Grava no IndexedDB depois de buscar.
export function urlCapa(id, v) {
  const k = id + ':' + v;
  if (pronto.has(k)) return Promise.resolve(pronto.get(k));
  if (pendente.has(k)) return pendente.get(k);
  const pr = (async () => {
    let url = await lerBanco(k);
    if (!url && buscar) { url = await buscar(id); if (url) gravarBanco(id, v, url); }
    if (url) pronto.set(k, url);
    return url || '';
  })().catch(() => '').finally(() => pendente.delete(k));
  pendente.set(k, pr);
  return pr;
}

async function carregar(img) {
  if (img.dataset.ok) return;
  img.dataset.ok = '1';
  const { capa: id, v } = img.dataset;
  const url = await urlCapa(id, v);
  if (url && img.dataset.capa === id && img.dataset.v === v) img.src = url;
  else if (!url) delete img.dataset.ok; // sem rede: tenta de novo quando a tela for redesenhada
}

// trilhos que rolam para o lado: ao aparecer um card, já busca os próximos 3 do mesmo trilho
const TRILHOS = '.trilho, .hero, .rel, .add-sug, .camp-fotos';
function vizinhos(img) {
  const t = img.closest(TRILHOS);
  if (t) [...t.querySelectorAll('img[data-capa]:not([data-ok])')].slice(0, 3).forEach((i) => { io?.unobserve(i); carregar(i); });
}
const SEL = 'img[data-capa]:not([data-ok])';
function observar(n) {
  const l = n.matches?.(SEL) ? [n] : [...(n.querySelectorAll?.(SEL) || [])];
  l.forEach((i) => (io ? io.observe(i) : carregar(i)));
}
function esquecer(n) {
  if (!io) return;
  if (n.matches?.('img[data-capa]')) io.unobserve(n);
  n.querySelectorAll?.('img[data-capa]').forEach((i) => io.unobserve(i));
}

// liga uma vez: um único IntersectionObserver (300 px de folga) e um MutationObserver que acha os
// <img data-capa> novos em qualquer lugar da página (cards, slides, sacola, folha, página do produto)
export function ligarCapas(fn) {
  if (buscar) return;
  buscar = fn;
  if (typeof document === 'undefined') return;
  io = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; io.unobserve(e.target); carregar(e.target); vizinhos(e.target); }), { rootMargin: '300px' })
    : null;
  new MutationObserver((ms) => ms.forEach((m) => {
    m.removedNodes.forEach((n) => n.nodeType === 1 && esquecer(n));
    m.addedNodes.forEach((n) => n.nodeType === 1 && observar(n));
  })).observe(document.body, { childList: true, subtree: true });
  observar(document.body);
}
