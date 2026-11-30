# Catálogo B13

Site estático (HTML, CSS e JS puros, sem build) para GitHub Pages, com Firebase no plano gratuito.

- `index.html`: vitrine pública. É o link que vai no WhatsApp. Link direto de produto: `.../#p/<id>`.
- `admin.html`: painel da loja (login).
- `assets/config.js`: config do Firebase e dados iniciais da loja.
- `firestore.rules`: regras de segurança para colar no console.
- `servidor/`: frete (Melhor Envio) e pagamento (InfinitePay) num Cloudflare Worker grátis. Passo a passo em `servidor/LEIA-ME.md`.
- `documentos/`: material para o cliente (ex.: tabela de taxas de pagamento).
- `prints/`: telas da primeira versão.

## Modo demonstração
Sem o Firebase configurado, tudo roda com produtos de exemplo guardados no navegador. Frete e pagamento ficam simulados até o servidor ser ligado.
Para testar no Mac: `python3 -m http.server 8000` dentro desta pasta e abrir http://localhost:8000.

## Testes
- `node --test testes/*.test.mjs`: parser de CEP (site e Worker), escape de HTML, baixa de estoque, desconto Pix (com e sem a chave da InfinitePay, `pago_meio_divergente`), parcelas 3x/12x, Turnstile e limite por IP, trava da etiqueta do Melhor Envio, tudo com Firestore, InfinitePay e Turnstile falsos (`testes/apoio.mjs`; nada sai do computador). `testes/velocidade.test.mjs`: capas leves, capa perto da tela, cópia do catálogo no aparelho (a vitrine desenha antes da resposta da rede), modulepreload e migração.
- Regras do Firestore, no emulador local: `firebase emulators:exec --only firestore --project demo-b13 "node --test testes/regras.emulador.mjs"` (o projeto `demo-` só existe no emulador).

## Ligar o Firebase (uma vez)
1. Criar o projeto no console do Firebase (plano Spark, gratuito). Não precisa do Storage: as fotos são comprimidas no celular (cerca de 150 KB) e salvas no Firestore.
2. Authentication: ativar E-mail/senha e Google. Em "Domínios autorizados", incluir o domínio do GitHub Pages.
3. Firestore: criar o banco (southamerica-east1) e colar `firestore.rules` na aba Regras.
4. Criar a conta do lojista (fazer login uma vez no `admin.html`), copiar o UID em Authentication e criar o documento `admins/<UID>` com qualquer campo (ex.: `nome: "B13"`).
5. Copiar o config do app Web para `FB_CFG` em `assets/config.js` e conferir `FB_HOSTS`.
6. Entrar no painel, aba Loja: colocar o WhatsApp certo e salvar.

## Estrutura no Firestore
- `config/loja`: nome, frase, WhatsApp, Instagram, alertas
  - `vendas`: recursos de venda ligáveis no painel (faixa do topo, selo do Pix, prova social, prazo, trocas, dúvida no WhatsApp, dica de tamanho, coleções, avisos de estoque). Cada um tem `ativo` e, quando faz sentido, `ate` (AAAA-MM-DD): passa da data, desliga sozinho.
  - `progressivo` (combo: leve 3 pague 2 ou % por quantidade) e `pers` (nome, número e patch) mexem no preço: a regra é a mesma em `assets/data.js` e `servidor/worker.js`.
- `produtos/{id}`: nome, categoria, time, marca, preço, promoção, variações (tamanho e quantidade) e `capaV` (versão da capa). Produtos antigos, ainda não otimizados, guardam a miniatura em `thumb`.
  - Versões da chuteira (opcional, qualquer categoria): no cadastro, "Versões" liga Futsal, Society e Campo (ou "+ Outra"). O produto guarda `modelos` (ex.: `['Futsal', 'Society']`) e cada variação ganha `modelo` (`{ tam: '40', qtd: 2, modelo: 'Society' }`): o estoque fica por versão + tamanho e o cliente escolhe a versão antes do tamanho. Sem `modelos` o produto é como sempre (não precisa migrar). Não confundir com `versao` (Torcedor/Jogador das camisas). O cadastro em lote continua sem versão.
- `capas/{id}` (mesmo id do produto): capa leve da vitrine, `{ img, v }` (1ª foto, 400 px, WebP 0,7; JPEG no Safari)
- `config/banner`: versão leve da foto do banner, `{ img, fotoId, v, w, h }` (WebP 800 px, até ~90 KB; JPEG 800 px se o navegador do painel não gera WebP). A vitrine só usa se `fotoId` for o mesmo de `config/loja.vendas.banner.fotoId`.
- `fotos/{id}`: foto grande e miniatura
- `priv/{id}`: custo (só o lojista lê)
- `movimentos/{id}`: vendas, entradas e saídas, com o custo da época (o lucro antigo não muda se o custo mudar)
- `stats/{id}`: visitas e cliques no WhatsApp
- `pedidos/{id}`: pedidos pagos pelo site (cliente, CPF, endereço, itens, frete, pagamento, etiqueta, andamento). Só o servidor cria. Se duas pessoas pagarem a última peça, o segundo pedido fica `pago_sem_estoque` (o estoque nunca fica negativo) e aparece em destaque no painel. Se o cliente escolheu Pix (com desconto) e pagou no cartão, o pedido fica `pago_meio_divergente` (campo `meioDivergente: true`) e também aparece em destaque.
- `dias/{AAAA-MM-DD}`: contadores do dia (visitantes, visitas, origem, checkout, compras e, por produto, `v_` vistos, `s_` sacola, `w_` WhatsApp). O público só soma +1.
- `visitantes/{id}`: ficha de quem navega (o que viu, sacola, etapa e, se a pessoa digitou, nome e WhatsApp). Base da aba Clientes e da recuperação de carrinho. O público escreve a própria ficha e não lê nada.
- `interno/remetente`: quem envia o pacote (nome, CPF/CNPJ, endereço), usado na etiqueta do Melhor Envio. Só o lojista lê.

## Velocidade
Medição em produção (29/11/2026): 66 produtos pesavam 3,0 MB no Firestore, quase tudo a miniatura `thumb` dentro de cada produto, e a vitrine baixava tudo em toda visita (16 s no 4G lento). Agora:
- **Capas leves** em `capas/{produtoId}` = `{ img, v }`: a 1ª foto com 400 px, WebP 0,7 (JPEG 0,7 no Safari), uns 15 KB. O produto guarda só `capaV`. O cadastro grava a capa no mesmo lote do produto (`salvarProduto`) e o excluir apaga a capa. Produto sem `capaV` continua usando o `thumb` antigo.
- **Capa só perto da tela** (`assets/capas.js`): o `<img data-capa>` nasce vazio, com fundo cinza no espaço já reservado, e busca a capa quando chega a 300 px da tela. Ordem: memória → IndexedDB do aparelho (`b13-capas`, chave `id:v`) → Firestore. Trocou a foto de capa, muda o `v` e o aparelho busca de novo. A página do produto busca a 1ª foto grande primeiro e as outras depois.
- **Cópia do catálogo no aparelho** (`assets/cache.js`): o catálogo sem fotos (~53 KB, `localStorage` `b13-cat-v1`) e a config da loja (`b13-cfg-v1`). Na segunda visita a vitrine desenha na hora com a cópia e busca o fresco por trás; se vier diferente, redesenha (no pagamento só atualiza os dados). Cópia com menos de 2 minutos não busca de novo. Preço e estoque do pagamento quem confere é o servidor (`servidor/worker.js` lê `produtos/{id}`), então uma cópia velha nunca cobra errado. Os recursos de venda ligados no painel (banner, campanha, selos) entram na abertura seguinte do site.
- **Banner leve, buscado cedo** (`assets/banner-cedo.js`): script pequeno no `<head>` que, só nos endereços do site, pede `config/banner` direto pela API REST do Firestore antes de o Firebase carregar (`window.__b13Banner`). A vitrine usa, nesta ordem: cópia do aparelho (`b13-banner-v1`) → versão leve (se o `fotoId` bater) → foto grande de sempre (`fotos/{fotoId}.full`). Com a cópia no aparelho não busca de novo. Banner novo no painel já grava a versão leve; o banner antigo precisa do botão "Banner mais rápido" (abaixo). **Pinta no esqueleto**: assim que houver a foto (cópia do aparelho ou versão leve) e a config (do aparelho ou a que acabou de chegar) disser banner ligado com o mesmo `fotoId`, a foto entra no `.esq-banner` do `index.html`, que tem o tamanho e o lugar do 1º slide do carrossel; não espera o catálogo. Banner desligado, sem foto ou outro `fotoId`: não pinta. **Sem 404 antes da migração**: o painel marca `vendas.banner.leve` quando grava `config/banner`; com a cópia da config no aparelho e sem essa marca, a vitrine não pede `config/banner` (na 1ª visita de cada aparelho ainda pede, porque ainda não conhece a config).
- **Menos espera antes dos dados**: `index.html` abre a conexão com o Firebase e pré-carrega os módulos (`modulepreload`); os produtos de exemplo (`seed.js`) só descem no modo demonstração e o login (`firebase-auth.js`) só no painel.
- **Limites do plano Spark** (gratuito): 50 mil leituras por dia e 10 GiB de saída por mês. Cada visita nova lê ~67 documentos (catálogo + config) mais uma capa por card que aparece na tela; segunda visita em menos de 2 minutos não lê o catálogo. Com as capas leves, a conta é ~53 KB de catálogo + ~15 KB por capa que aparece (meta: menos de 400 KB do Firestore na 1ª visita, contra 2,6 MB antes; medir no emulador).
- **Medir no emulador**: siga o teste do emulador abaixo e abra `http://localhost:8000/?emulador` (o `?emulador` só funciona em localhost e fala com o projeto `demo-b13` em 127.0.0.1).
- **Depois de publicar, conferir no celular**: login no painel e gravar um produto (o Firestore precisa enxergar o login, que agora carrega sob demanda), a etiqueta do Melhor Envio (usa o token do login) e a vitrine abrindo na segunda visita sem esperar.

## Otimizar fotos da vitrine (migração, uma vez)
Não roda sozinha. Quem roda em produção é o lojista ou o Carlson, depois do deploy e do ok do Carlson. Ordem:
1. Publicar `firestore.rules` (com a coleção `capas`) no console do Firebase.
2. Publicar o site.
3. Painel > Loja > "Otimizar fotos da vitrine" > **Baixar cópia de segurança** (JSON com `{id, thumb}` de cada produto, fica no aparelho).
4. **Simular**: mostra quantos produtos têm a foto antiga e quanto vai economizar. Não grava nada.
5. **Otimizar agora**: gera a capa leve, grava `capas/{id}` e só depois troca o `thumb` do produto por `capaV`. Lotes de 20, com progresso. Pode rodar de novo: pula quem já tem `capaV`.
6. Abrir o site no celular e conferir as fotos.

**Banner mais rápido** (Painel > Loja, uma vez, pelo Chrome no computador): **Baixar cópia de segurança** (JSON com `config/loja.vendas.banner` e o documento `fotos/{fotoId}`) e depois **Otimizar banner agora** (o botão só liga depois da cópia). Lê `fotos/{fotoId}.full`, gera o WebP 800 px e grava `config/banner` (e a marca `vendas.banner.leve` em `config/loja`). A foto original não é apagada nem mudada.

**Refazer capas em JPEG** (mesmo bloco das fotos da vitrine, pelo Chrome no computador): capas feitas pelo iPhone ficaram em JPEG (~32 KB). **Contar capas em JPEG** lê a coleção `capas` só ao apertar. **Refazer capas em JPEG** gera de novo, a partir da 1ª foto do produto, em WebP 400 px 0,7, grava `capas/{id}` e só depois `produtos.capaV` (lotes de 20; quem falhar entra de novo na próxima vez). No Safari/iPhone não refaz e avisa para usar o Chrome. A cópia de segurança do bloco agora também leva as capas em JPEG.

Teste no emulador (nunca em produção): `firebase emulators:start --only firestore,auth --project demo-b13`, depois `node testes/emulador-semear.mjs` (66 produtos de exemplo no formato antigo e o lojista `lojista@b13.teste` / `senha123`), `python3 -m http.server 8000` e abrir `http://localhost:8000/admin.html?emulador`.

## Identidade visual
- Originais enviados pela B13 em `identidade/`. Azul da marca: `#4055A2`.
- Recortes com fundo transparente em `assets/marca/` (logo, símbolo e nome, em azul e branco), ícone do site e `compartilhar.jpg` (prévia do link no WhatsApp).
- A prévia do link (`og:image`) já aponta para o endereço completo em b13multimarcas.com.br. O WhatsApp só mostra a prévia com o endereço completo.

## Domínio: b13multimarcas.com.br
Registrado no Registro.br pela B13. O arquivo `CNAME` já diz ao GitHub Pages qual é o domínio.

1. **Registro.br** > domínio > DNS > "Editar zona" (usar os servidores DNS do próprio Registro.br). Criar estas entradas:

   | Tipo | Nome | Valor |
   |---|---|---|
   | A | (vazio) | 185.199.108.153 |
   | A | (vazio) | 185.199.109.153 |
   | A | (vazio) | 185.199.110.153 |
   | A | (vazio) | 185.199.111.153 |
   | CNAME | www | b13multimarcass-coder.github.io. |

2. **GitHub**: no repositório > Settings > Pages > Custom domain: `b13multimarcas.com.br`. Depois que o DNS propagar (de minutos a algumas horas), marcar "Enforce HTTPS".
3. **Firebase** > Authentication > Configurações > Domínios autorizados: incluir `b13multimarcas.com.br` e `www.b13multimarcas.com.br`.
4. **Servidor**: `SITE_URL` = `https://b13multimarcas.com.br/`.
