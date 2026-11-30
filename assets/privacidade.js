// Política de privacidade: só monta o rodapé com os dados da loja (painel > Loja). Sem rastreio nesta página.
import { abrir } from './data.js?v=20261129j';
import { rodapeHtml } from './rodape.js?v=20261129j';

try {
  const loja = await (await abrir()).config();
  const el = document.getElementById('rodape');
  if (el) el.innerHTML = rodapeHtml(loja, './');
} catch (e) { console.error(e); } // sem internet: fica o rodapé fixo do HTML (link da política)
