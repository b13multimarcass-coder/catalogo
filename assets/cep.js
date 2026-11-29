// CEPs da entrega própria (painel > Loja > Entrega, campo cepsLocais).
// A MESMA regra está em servidor/worker.js (lerCeps e cepNaLista): mude nos dois lugares.
//
// Aceita, separados por vírgula, ponto e vírgula ou linha:
//   - começo do CEP:            4582, 45830
//   - faixa de CEP completo:    45820-001-45833-999, 45820001-45833999, 45820-001 a 45833-999
//   - faixa de começo de CEP:   4582-4583 (os dois lados com o mesmo tamanho)
//   - dois CEPs completos seguidos (45820-001;45833-999) viram a faixa entre eles: um CEP completo
//     sozinho quase nunca é o que se quer (é um trecho de rua), e a faixa sempre inclui os dois.
export function lerCeps(lista) {
  const regras = [], erros = [];
  String(lista || '').split(/[,;\n]/).forEach((bruto) => {
    const t = bruto.replace(/\s+/g, '').toLowerCase();
    if (!t) return;
    const m = t.match(/^(\d{5}-?\d{3}|\d{1,8})(?:-|a|ate|até|\.\.|~)(\d{5}-?\d{3}|\d{1,8})$/);
    if (m) {
      const a = m[1].replace(/\D/g, ''), b = m[2].replace(/\D/g, '');
      if (a.length === b.length) {
        regras.push({ tipo: 'faixa', de: Math.min(+a, +b), ate: Math.max(+a, +b), n: a.length });
        return;
      }
    }
    // começo de CEP: só números, com hífen opcional depois do 5º dígito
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
export function cepNaLista(lista, cep) {
  const c = String(cep || '').replace(/\D/g, '');
  if (c.length !== 8) return false;
  return lerCeps(lista).regras.some((r) => (r.tipo === 'prefixo' ? c.startsWith(r.p) : +c.slice(0, r.n) >= r.de && +c.slice(0, r.n) <= r.ate));
}
// texto curto do que foi entendido, para o painel mostrar
const fmt = (n, tam) => { const d = String(n).padStart(tam, '0'); return tam === 8 ? d.slice(0, 5) + '-' + d.slice(5) : d; };
export function descreverCeps(lista) {
  const { regras, erros } = lerCeps(lista);
  const partes = regras.map((r) => (r.tipo === 'prefixo' ? `começa com ${r.p}` : `de ${fmt(r.de, r.n)} a ${fmt(r.ate, r.n)}`));
  // dois CEPs completos seguidos que viraram faixa: o painel avisa, porque pode não ser o que o lojista quis
  const juntou = regras.filter((r) => r.juntou).map((r) => `viraram a faixa de ${fmt(r.de, 8)} a ${fmt(r.ate, 8)}`);
  return { texto: partes.join('; '), erros, juntou };
}
