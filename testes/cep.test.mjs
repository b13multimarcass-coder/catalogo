// Testes do parser de CEP da entrega própria. Rodar: node --test testes/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lerCeps, cepNaLista, descreverCeps } from '../assets/cep.js';

test('painel avisa quando dois CEPs completos seguidos viram uma faixa', () => {
  assert.deepEqual(descreverCeps('45820-001;45833-999').juntou, ['viraram a faixa de 45820-001 a 45833-999']);
  // frase do painel com concordância: "os dois CEPs completos seguidos viraram a faixa de X a Y"
  const adm = readFileSync(new URL('../assets/admin.js', import.meta.url), 'utf8');
  assert.match(adm, /Atenção: os dois CEPs completos seguidos \$\{juntou\.join/);
  assert.deepEqual(descreverCeps('45820-001-45833-999').juntou, [], 'faixa escrita de propósito não avisa');
  assert.deepEqual(descreverCeps('4582, 4583').juntou, []);
});

// a cópia do servidor (servidor/worker.js) tem que dar o mesmo resultado
const fonte = readFileSync(new URL('../servidor/worker.js', import.meta.url), 'utf8');
const trecho = fonte.slice(fonte.indexOf('function lerCeps('), fonte.indexOf('// Mesma regra de assets/data.js (opcoesLocais)'));
const worker = new Function(`${trecho}; return { lerCeps, cepNaLista };`)();

for (const [nome, impl] of [['site (assets/cep.js)', { lerCeps, cepNaLista }], ['servidor (worker.js)', worker]]) {
  test(`${nome}: config de produção "45820-001;45833-999"`, () => {
    const lista = '45820-001;45833-999';
    // dois CEPs completos seguidos viram a faixa entre eles
    assert.equal(impl.cepNaLista(lista, '45830-432'), true);
    assert.equal(impl.cepNaLista(lista, '45820-001'), true);
    assert.equal(impl.cepNaLista(lista, '45833999'), true);
    assert.equal(impl.cepNaLista(lista, '45819-999'), false);
    assert.equal(impl.cepNaLista(lista, '45834-000'), false);
    assert.equal(impl.lerCeps(lista).erros.length, 0);
  });
  test(`${nome}: três CEPs completos: os dois primeiros viram faixa, o terceiro fica sozinho`, () => {
    const lista = '45820-001; 45820-100; 45900-000';
    assert.equal(impl.cepNaLista(lista, '45820-050'), true);
    assert.equal(impl.cepNaLista(lista, '45900-000'), true);
    assert.equal(impl.cepNaLista(lista, '45850-000'), false);
  });
  test(`${nome}: faixa de CEP completo com e sem hífen`, () => {
    for (const lista of ['45820-001-45833-999', '45820001-45833999', '45820-001 - 45833-999', '45820-001 a 45833-999', '45820001 até 45833999']) {
      assert.equal(impl.cepNaLista(lista, '45830-432'), true, lista);
      assert.equal(impl.cepNaLista(lista, '45820001'), true, lista);
      assert.equal(impl.cepNaLista(lista, '45833999'), true, lista);
      assert.equal(impl.cepNaLista(lista, '45820000'), false, lista);
      assert.equal(impl.cepNaLista(lista, '45834000'), false, lista);
      assert.equal(impl.lerCeps(lista).erros.length, 0, lista);
    }
  });
  test(`${nome}: prefixos com vírgula ou ponto e vírgula`, () => {
    assert.equal(impl.cepNaLista('4582,4583', '45830-432'), true);
    assert.equal(impl.cepNaLista('4582; 4583', '45830432'), true);
    assert.equal(impl.cepNaLista('4582, 4583', '45840000'), false);
    assert.equal(impl.cepNaLista('45600, 45601', '45601-123'), true);
  });
  test(`${nome}: faixa de prefixos do mesmo tamanho`, () => {
    assert.equal(impl.cepNaLista('4582-4583', '45835000'), true);
    assert.equal(impl.cepNaLista('4582-4583', '45840000'), false);
  });
  test(`${nome}: mistura e linhas`, () => {
    const lista = '45820-001-45829-999;\n4583, 45900000-45900100';
    assert.equal(impl.cepNaLista(lista, '45825000'), true);
    assert.equal(impl.cepNaLista(lista, '45831000'), true);
    assert.equal(impl.cepNaLista(lista, '45900050'), true);
    assert.equal(impl.cepNaLista(lista, '45900101'), false);
  });
  test(`${nome}: CEP inválido e lista vazia`, () => {
    assert.equal(impl.cepNaLista('4582', '4582'), false);
    assert.equal(impl.cepNaLista('', '45830432'), false);
    assert.equal(impl.cepNaLista(undefined, '45830432'), false);
  });
  test(`${nome}: aponta o que não entendeu`, () => {
    assert.deepEqual(impl.lerCeps('4582, abc, 45820-0011').erros, ['abc', '45820-0011']);
    assert.deepEqual(impl.lerCeps('123456789').erros, ['123456789']);
  });
}
