// Enche o EMULADOR local com uma cópia dos dados de exemplo no formato antigo (66 produtos com o thumb de
// ~45 KB dentro do documento, como a produção em 29/11/2026) e cria a conta do lojista no emulador de Auth.
// Serve para testar a migração "Otimizar fotos da vitrine" e medir a vitrine antes/depois. NUNCA roda contra produção:
// só fala com 127.0.0.1 e só com projeto demo-*.
//
// Rodar (deixe o emulador aberto em outro terminal):
//   firebase emulators:start --only firestore,auth --project demo-b13
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node testes/emulador-semear.mjs
// Depois: python3 -m http.server 8000 e abra http://localhost:8000/?emulador (vitrine) e
// http://localhost:8000/admin.html?emulador (lojista@b13.teste / senha123).
import { seedDemo } from '../assets/seed.js';
import { LOJA_PADRAO } from '../assets/config.js';

const fs = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const au = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const projeto = process.env.GCLOUD_PROJECT || 'demo-b13';
const local = (h) => /^(127\.0\.0\.1|localhost):\d+$/.test(h);
if (!projeto.startsWith('demo-') || !local(fs) || !local(au)) {
  console.error('Recusado: só com o emulador local (127.0.0.1) e projeto demo-*.');
  process.exit(1);
}
const N = Number(process.env.PRODUTOS || 66);
const base = `http://${fs}/v1/projects/${projeto}/databases/(default)/documents`;
const valor = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valor(x)])) } };
};
// "Bearer owner" passa por cima das regras: só existe no emulador
const por = async (caminho, dados) => {
  const r = await fetch(`${base}/${caminho}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: valor(dados).mapValue.fields }) });
  if (!r.ok) throw new Error(`${caminho}: ${r.status} ${await r.text()}`);
};

// miniatura antiga com o peso real (~45 KB em base64): o desenho SVG do exemplo + ruído num comentário
// (o navegador decodifica normalmente, então a migração consegue gerar a capa)
const pesado = (svgUrl, alvo = 45000) => {
  const svg = decodeURIComponent(svgUrl.replace(/^data:image\/svg\+xml;utf8,/, ''));
  let ruido = '';
  while (ruido.length < alvo * 0.75) ruido += Math.random().toString(36).slice(2);
  const txt = svg.replace('</svg>', `<!-- ${ruido} --></svg>`);
  return 'data:image/svg+xml;base64,' + Buffer.from(txt).toString('base64');
};

const s = seedDemo(LOJA_PADRAO);
// os N produtos no formato antigo (sem versão) e, além deles, a chuteira de exemplo com versões (Futsal e Society)
const modelos = Object.values(s.produtos).filter((p) => !p.modelos?.length);
const comVersoes = Object.values(s.produtos).find((p) => p.modelos?.length);
await por('config/loja', { ...LOJA_PADRAO, whatsapp: '5573999999999' });
let bytes = 0;
for (let i = 0; i < N; i++) {
  const m = modelos[i % modelos.length];
  const id = 'p' + String(i + 1).padStart(3, '0'), fid = 'f' + String(i + 1).padStart(3, '0');
  const thumb = pesado(m.thumb);
  bytes += thumb.length;
  const { id: _, ...dados } = m;
  await por(`fotos/${fid}`, { full: pesado(m.thumb, 120000), thumb, produtoId: id });
  await por(`produtos/${id}`, { ...dados, nome: i < modelos.length ? m.nome : `${m.nome} ${Math.floor(i / modelos.length) + 1}`, fotoIds: [fid], thumb, criadoEm: m.criadoEm + i });
  await por(`priv/${id}`, { custo: s.priv[m.id]?.custo || 0 });
}
if (comVersoes) {
  const id = 'p' + String(N + 1).padStart(3, '0'), fid = 'f' + String(N + 1).padStart(3, '0');
  const { id: _, ...dados } = comVersoes;
  const thumb = pesado(comVersoes.thumb);
  await por(`fotos/${fid}`, { full: pesado(comVersoes.thumb, 120000), thumb, produtoId: id });
  await por(`produtos/${id}`, { ...dados, fotoIds: [fid], thumb });
  await por(`priv/${id}`, { custo: s.priv[comVersoes.id]?.custo || 0 });
}

// conta do lojista no emulador de Auth + admins/{uid}
const conta = await (await fetch(`http://${au}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulador`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'lojista@b13.teste', password: 'senha123', returnSecureToken: true }) })).json();
let uid = conta.localId;
if (!uid) { // já existia: entra para pegar o uid
  const e = await (await fetch(`http://${au}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulador`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'lojista@b13.teste', password: 'senha123', returnSecureToken: true }) })).json();
  uid = e.localId;
}
if (!uid) throw new Error('Não deu para criar a conta no emulador de Auth');
await por(`admins/${uid}`, { nome: 'B13 (emulador)' });
console.log(`${N} produtos no emulador${comVersoes ? ' + 1 chuteira com versões' : ''} (${(bytes / 1048576).toFixed(2)} MB de thumb). Lojista: lojista@b13.teste / senha123 (uid ${uid}).`);
