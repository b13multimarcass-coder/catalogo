// Testes do escape de HTML e do brl() com dados hostis. Rodar: node --test testes/
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hostname: 'localhost' }; // data.js decide o modo pelo endereço
const { esc, brl } = await import('../assets/data.js');

test('esc troca os 5 caracteres perigosos', () => {
  assert.equal(esc(`<img src=x onerror="alert('1')">&`), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');
});
test('esc aceita vazio, número e objeto sem quebrar', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(10), '10');
  assert.equal(esc({ a: 1 }), '[object Object]');
});
test('esc não mexe em foto data: (thumb)', () => {
  const thumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRg+/=';
  assert.equal(esc(thumb), thumb);
});
test('brl nunca devolve o texto que veio do banco', () => {
  const ruim = '<img src=x onerror=alert(1)>';
  assert.equal(brl(ruim), brl(0));
  assert.ok(!brl(ruim).includes('<'));
  assert.equal(brl('12.5').replace(/\s/g, ' '), brl(12.5).replace(/\s/g, ' '));
  assert.ok(brl(1234.5).includes('1.234,50'));
});
