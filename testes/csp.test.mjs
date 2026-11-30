// CSP de cada HTML: toda fonte tem que ser válida (um espaço a menos gruda duas URLs e o navegador ignora as duas).
// Só leitura dos arquivos: nada sai do computador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const raiz = new URL('../', import.meta.url);
const ler = (f) => readFileSync(new URL(f, raiz), 'utf8');
const htmls = readdirSync(raiz).filter((f) => f.endsWith('.html'));

function csp(f) {
  const m = ler(f).match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/);
  if (!m) return null;
  const d = {};
  for (const parte of m[1].split(';')) {
    const [nome, ...fontes] = parte.trim().split(/\s+/);
    if (nome) d[nome] = fontes;
  }
  return d;
}

const PALAVRAS = new Set(["'self'", "'none'", "'unsafe-inline'", 'data:', 'blob:', 'https:']);
const URL_OK = /^https?:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/i;
const valida = (s) => PALAVRAS.has(s) || (URL_OK.test(s) && s.split('://').length === 2);

test('CSP: index, admin e privacidade têm CSP', () => {
  for (const f of ['index.html', 'admin.html', 'privacidade.html']) assert.ok(csp(f), f);
});

test('CSP: toda fonte de toda diretiva é válida e não há duas URLs grudadas', () => {
  for (const f of htmls) {
    const d = csp(f);
    if (!d) continue;
    for (const [nome, fontes] of Object.entries(d)) {
      for (const s of fontes) {
        assert.ok(!/:\/\/.*:\/\//.test(s), `${f} ${nome}: duas URLs grudadas em "${s}"`);
        assert.ok(valida(s), `${f} ${nome}: fonte inválida "${s}"`);
      }
    }
  }
});

test('CSP: index e admin liberam o Worker em connect-src', () => {
  for (const f of ['index.html', 'admin.html']) {
    assert.ok(csp(f)['connect-src'].includes('https://b13-loja.b13multimarcass.workers.dev'), f);
  }
});

test('CSP: index libera o Turnstile em script-src e frame-src', () => {
  const d = csp('index.html');
  assert.ok(d['script-src'].includes('https://challenges.cloudflare.com'), 'script-src');
  assert.ok(d['frame-src'].includes('https://challenges.cloudflare.com'), 'frame-src');
});
