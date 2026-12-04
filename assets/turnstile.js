// Proteção contra robôs no checkout (Cloudflare Turnstile, grátis). Antes de /pagar e /cupom o site
// pega um token novo (cada token vale uma vez só) e o servidor confere no siteverify.
// Modo gerenciado com appearance "interaction-only": quase sempre ninguém vê nada; só aparece a
// caixinha "Confirme que é humano" quando a Cloudflare desconfia.
// Sem TURNSTILE_SITE_KEY em config.js, não carrega nada e manda token vazio.
import { TURNSTILE_SITE_KEY } from './config.js?v=20261204a';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let carregando = null;
let widget = null;
let caixa = null;

function carregar() {
  if (!carregando) {
    carregando = new Promise((ok, erro) => {
      if (window.turnstile) return ok(window.turnstile);
      const s = document.createElement('script');
      s.src = SCRIPT; s.async = true;
      s.onload = () => (window.turnstile ? ok(window.turnstile) : erro(new Error('turnstile não carregou')));
      s.onerror = () => erro(new Error('turnstile não carregou'));
      document.head.appendChild(s);
    }).catch((e) => { carregando = null; throw e; });
  }
  return carregando;
}

// Carrega o script cedo (ao abrir o checkout) para o clique em Pagar não esperar.
export function prepararTurnstile() {
  if (TURNSTILE_SITE_KEY) carregar().catch(() => {});
}

// Devolve um token novo, ou '' se o Turnstile não estiver ligado ou não carregar (o servidor decide).
export async function tokenTurnstile(acao) {
  if (!TURNSTILE_SITE_KEY) return '';
  let ts;
  try { ts = await carregar(); } catch { return ''; }
  if (!caixa) {
    caixa = document.createElement('div');
    caixa.className = 'ts-caixa';
    caixa.setAttribute('role', 'region');
    caixa.setAttribute('aria-label', 'Verificação de segurança');
    document.body.appendChild(caixa);
  }
  if (widget !== null) { try { ts.remove(widget); } catch {} widget = null; }
  return new Promise((ok, erro) => {
    const tempo = setTimeout(() => erro(new Error('A verificação de segurança demorou. Tente de novo.')), 120000);
    const fim = (fn) => (v) => { clearTimeout(tempo); fn(v); };
    try {
      widget = ts.render(caixa, {
        sitekey: TURNSTILE_SITE_KEY,
        action: acao,
        appearance: 'interaction-only',
        language: 'pt-br',
        callback: fim(ok),
        'error-callback': fim(() => erro(new Error('Não deu para confirmar que você não é um robô. Recarregue a página e tente de novo.'))),
        'timeout-callback': fim(() => erro(new Error('A verificação de segurança expirou. Tente de novo.')))
      });
    } catch { clearTimeout(tempo); ok(''); }
  });
}
