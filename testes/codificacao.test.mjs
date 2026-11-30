// Acentos: o Worker é colado à mão no editor da Cloudflare. Se o texto for copiado com a codificação
// errada, "própria" vira lixo (raiz quadrada + sinal de maior ou igual). Por isso o servidor/worker.js é 100% ASCII (acentos em \uXXXX)
// e nenhum arquivo do repositório pode ter texto já estragado (mojibake).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bancoFalso, chamar } from './apoio.mjs';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('servidor/worker.js não tem nenhum byte acima de 0x7F', () => {
  const bytes = fs.readFileSync(path.join(raiz, 'servidor/worker.js'));
  const ruins = [];
  let linha = 1;
  for (const b of bytes) { if (b === 0x0a) linha++; else if (b > 0x7f && !ruins.includes(linha)) ruins.push(linha); }
  assert.deepEqual(ruins, [], `linhas com caractere fora de ASCII: ${ruins.join(', ')} (use \\uXXXX nas strings e tire o acento dos comentários)`);
});

// Padrões montados pelo código do caractere, para este arquivo não acusar a si mesmo.
// A-til maiúsculo só conta seguido de um caractere que aparece quando UTF-8 é lido como
// Latin-1/Windows-1252 (o "ó" vira A-til + "³"): "NÃO" escrito certo continua valendo.
const ch = (...cs) => String.fromCharCode(...cs);
const faixa = (a, b) => ch(...Array.from({ length: b - a + 1 }, (_, k) => a + k));
const DEPOIS_DO_A_TIL = faixa(0x80, 0xbf) + ch(0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x2c6, 0x2dc, 0x2013, 0x2014)
  + faixa(0x2018, 0x201e) + faixa(0x2020, 0x2022) + ch(0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122);
const MOJIBAKE = [
  ['raiz quadrada (UTF-8 lido como MacRoman)', (l) => l.includes(ch(0x221a))],
  ['A-til + caractere (UTF-8 lido como Latin-1)', (l) => [...l].some((c, k, a) => c === ch(0xc3) && a[k + 1] && DEPOIS_DO_A_TIL.includes(a[k + 1]))],
  ['a-circunflexo + euro (aspas/travessão estragados)', (l) => l.includes(ch(0xe2, 0x20ac))],
  ['A-circunflexo maiúsculo', (l) => l.includes(ch(0xc2))],
  ['caractere de substituição U+FFFD', (l) => l.includes(ch(0xfffd))]
];
const EXT = /\.(html|js|mjs|css|md|rules|json)$/;
function arquivos(dir) {
  const lista = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) lista.push(...arquivos(p));
    else if (e.isFile() && EXT.test(e.name)) lista.push(p);
  }
  return lista;
}

test('nenhum arquivo de texto do repositório tem acento estragado (mojibake)', () => {
  const todos = arquivos(raiz);
  assert.ok(todos.some((p) => p.endsWith(path.join('servidor', 'worker.js'))), 'achou os arquivos do repositório');
  const achados = [];
  for (const p of todos) {
    fs.readFileSync(p, 'utf8').split('\n').forEach((l, k) => {
      for (const [nome, tem] of MOJIBAKE) if (tem(l)) achados.push(`${path.relative(raiz, p)}:${k + 1} ${nome}`);
    });
  }
  assert.deepEqual(achados, []);
});

test('o Worker de verdade devolve os acentos certos no /frete e nas mensagens de erro', async () => {
  const db = bancoFalso();
  const antes = globalThis.fetch;
  globalThis.fetch = db.tratar;
  try {
    db.por('config/loja', { retirada: true, entregaLocal: true, cepsLocais: '45820-001;45833-999', valorEntregaLocal: 10, cidade: 'Eunápolis' });
    db.por('produtos/p1', { nome: 'Camisa X', categoria: 'camisa', preco: 100, variacoes: [{ tam: 'M', qtd: 1 }] });

    const r = await chamar('/frete', { cep: '45830-432', itens: [{ id: 'p1', tam: 'M', qtd: 1 }] });
    assert.match(r.headers.get('content-type') || '', /charset=utf-8/i);
    const texto = await r.text();
    assert.equal(r.status, 200, texto);
    const local = JSON.parse(texto).opcoes.find((o) => o.id === 'local');
    assert.equal(local.detalhe, 'Entrega da própria loja');
    assert.equal(local.nome, 'Entrega em Eunápolis');
    assert.ok(texto.includes('Entrega da própria loja'), 'o JSON sai com o acento em UTF-8');

    const e = await chamar('/pagar', { itens: [{ id: 'p1', tam: 'M', qtd: 2 }], cep: '45830432', freteId: 'retirada', cliente: { nome: 'Fulano', telefone: '73999999999' } });
    const d = await e.json();
    assert.equal(e.status, 400);
    assert.equal(d.erro, 'Camisa X (M) tem só 1 em estoque');

    const c = await chamar('/frete', { cep: '123', itens: [{ id: 'p1', tam: 'M', qtd: 1 }] });
    assert.equal((await c.json()).erro, 'CEP inválido');
  } finally { globalThis.fetch = antes; }
});
