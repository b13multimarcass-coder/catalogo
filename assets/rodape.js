// Rodapé das páginas da loja (vitrine e política de privacidade).
// Tudo vem da config do painel (aba Loja): campo vazio não aparece. Nada é inventado aqui.
import { esc, ligado } from './data.js?v=20261210a';

// base: caminho até a vitrine ('' na própria vitrine, './' nas outras páginas)
export function rodapeHtml(loja = {}, base = '') {
  const whats = String(loja.whatsapp || '').replace(/\D/g, '');
  const insta = String(loja.instagram || '').replace(/^@/, '').trim();
  const trocas = ligado(loja.vendas?.trocas) && String(loja.vendas.trocas.texto || '').trim();
  const links = [
    '<a href="privacidade.html">Política de privacidade</a>',
    trocas ? `<a href="${base}#trocas">Trocas e devoluções</a>` : '',
    whats.length >= 10 ? `<a href="https://wa.me/${whats}" target="_blank" rel="noopener">WhatsApp</a>` : '',
    /^[\w.]{1,30}$/.test(insta) ? `<a href="https://instagram.com/${esc(insta)}" target="_blank" rel="noopener">Instagram</a>` : ''
  ].filter(Boolean);
  const cnpj = String(loja.cnpj || loja.vendas?.prova?.cnpj || '').trim();
  // Endereço da empresa NÃO entra no rodapé público (decisão do Carlson, 29/11/2026),
  // nem com loja.endereco preenchido no painel. Ele fica só na política de privacidade.
  // Rodada 6 (Carlson, 30/11/2026): o rodapé mostra o nome da loja + CNPJ ("B13 Multimarcas · CNPJ ...").
  // A razão social do MEI (loja.razaoSocial) não entra aqui: fica só na política de privacidade.
  const nome = String(loja.nome || 'B13 Multimarcas').trim();
  const linhas = [
    String(loja.horario || '').trim() ? `<span><b>Horário:</b> ${esc(String(loja.horario).trim())}</span>` : '',
    cnpj ? `<span>${esc(nome)} · CNPJ ${esc(cnpj)}</span>` : ''
  ].filter(Boolean);
  return `<nav class="rod-links" aria-label="Links da loja">${links.join('')}</nav>` +
    (linhas.length ? `<address class="rod-dados">${linhas.join('')}</address>` : '');
}
