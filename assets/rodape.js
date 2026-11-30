// Rodapé das páginas da loja (vitrine e política de privacidade).
// Tudo vem da config do painel (aba Loja): campo vazio não aparece. Nada é inventado aqui.
import { esc, ligado } from './data.js?v=20261129m';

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
  const dados = [
    [String(loja.horario || '').trim(), 'Horário'],
    [String(loja.razaoSocial || '').trim(), 'Razão social'],
    [cnpj, 'CNPJ']
  ].filter(([v]) => v);
  return `<nav class="rod-links" aria-label="Links da loja">${links.join('')}</nav>` +
    (dados.length ? `<address class="rod-dados">${dados.map(([v, r]) => `<span><b>${r}:</b> ${esc(v)}</span>`).join('')}</address>` : '');
}
