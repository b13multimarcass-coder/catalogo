// Cópia no aparelho (localStorage) do catálogo e da config da loja.
// Com cópia: devolve na hora e busca a fresca por trás; se vier diferente, salva e chama aoMudar(fresca).
// Cópia com menos de 2 minutos: não busca de novo (economiza leituras do plano Spark).
// Sem cópia: espera a rede, salva e devolve.
// O preço e o estoque do pagamento quem decide é o servidor (servidor/worker.js lê produtos/{id}):
// uma cópia velha nunca cobra preço errado.
export const CACHE_IDADE = 2 * 60 * 1000;

// chave: nome no localStorage; buscar(): dados frescos; limpar(d): o que vai para a cópia (ex.: sem fotos);
// precisaRede(cópia): true = busca de novo mesmo com cópia nova (ex.: produtos antigos sem capa leve)
export async function comCache({ chave, buscar, aoMudar, limpar = (d) => d, precisaRede = () => false, idade = CACHE_IDADE, store = globalThis.localStorage, agora = Date.now }) {
  let salvo = null;
  try { salvo = JSON.parse(store.getItem(chave)); } catch {}
  const gravar = (d) => {
    const copia = limpar(d);
    try { store.setItem(chave, JSON.stringify({ em: agora(), d: copia })); } catch {}
    return JSON.stringify(copia);
  };
  if (!salvo || typeof salvo.em !== 'number' || salvo.d === undefined) {
    const d = await buscar();
    gravar(d);
    return d;
  }
  const antes = JSON.stringify(salvo.d);
  const incompleta = precisaRede(salvo.d);
  if (agora() - salvo.em < idade && !incompleta) return salvo.d;
  Promise.resolve().then(buscar).then((d) => {
    const depois = gravar(d);
    if (depois !== antes || incompleta) aoMudar?.(d);
  }).catch(() => {}); // sem rede: fica com a cópia
  return salvo.d;
}

// catálogo sem fotos (~53 KB): o thumb antigo (até 45 KB por produto) não entra na cópia.
// Produto antigo sem capa leve fica marcado semCapa: a vitrine busca o fresco para mostrar a foto.
export const catalogoSemFotos = (ps) => ps.map(({ thumb, ...p }) => (thumb && !p.capaV ? { ...p, semCapa: true } : p));
export const temSemCapa = (ps) => Array.isArray(ps) && ps.some((p) => p.semCapa);
