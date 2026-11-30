# Servidor de frete, etiqueta e pagamento

O arquivo `worker.js` roda de graça na Cloudflare. É ele que guarda as chaves da InfinitePay, do Melhor Envio e do Firebase, que não podem ficar no site.

Sem ele configurado, o site funciona em modo demonstração: o frete e o pagamento são simulados.

Pré-requisito: o Firebase já ligado (README principal).

## 1. InfinitePay (conta da B13)
1. No app da InfinitePay, ativar **Checkout integrado** ("Habilitar checkout integrado").
2. Anotar a **InfiniteTag** da loja, sem o `$`. Exemplo: `$b13multimarcas` vira `b13multimarcas`.
3. Gerar a **chave de API** (começa com `inchk_`, aparece uma vez só). Ela é **necessária para ter desconto no Pix**: sem ela o site vende só a preço de cartão. Com ela o servidor também manda em cada link "até 3x sem juros" (a loja paga a taxa de 1x a 3x; de 4x a 12x o cliente paga). A chave entra só como segredo do Worker na Cloudflare (nunca em arquivo do site).
4. **Parcelamento** (regra da loja: até 3x sem juros, até 12x com juros): na Conta Web da InfinitePay, em Configurações do Checkout > Parcelamento e taxas, deixar a loja pagando a taxa **até 3x**. Sem a chave de API, é essa configuração que vale.

Desconto do Pix: a InfinitePay não deixa abrir um link só com Pix (o cartão fica sempre ligado; só o Pix pode ser desligado).
- **Com a chave de API** (`INFINITEPAY_API_KEY`): o link sai a preço de cartão, aceita um pagamento só e a própria InfinitePay dá o desconto do Pix (`options.discounts.pix`) se o cliente pagar no Pix. O servidor confere: Pix com o valor pago (`paid_amount`) de pelo menos o preço do Pix, ou cartão com o valor (`amount`) de pelo menos o preço de cartão. O pedido fica com o preço do meio usado.
- **Sem a chave**: o desconto do Pix **não é dado**. O servidor avisa o site (`pixNoCheckout: false` na resposta do frete), o checkout não oferece "Pix com desconto" e mostra só o preço de cartão; o pedido e o link saem a preço de cartão, mesmo que chegue um pedido marcado como Pix. O cliente ainda pode pagar no Pix na página da InfinitePay, só que sem desconto.
- O aviso em vermelho no painel **"Pago no cartão com preço de Pix"** (`pago_meio_divergente`) fica como reserva: aparece se a InfinitePay não informar o meio ou se o valor não bater com nenhum dos dois preços. A loja decide: cobrar a diferença, enviar assim ou cancelar e devolver.

A InfinitePay não tem ambiente de teste. O teste final é uma compra real de R$ 1,00 (passo 7).

## 2. Melhor Envio (conta da B13)
1. Criar a conta em melhorenvio.com.br, com o endereço de onde os pacotes saem.
2. Gerar um token em Integrações > Permissões de acesso > Gerar novo token, marcando estas permissões:

   | Permissão | Para quê |
   |---|---|
   | `shipping-calculate` | cotar o frete no site |
   | `cart-read`, `cart-write` | montar a etiqueta e tirar do carrinho a etiqueta ainda não paga (Cancelar envio) |
   | `shipping-checkout` | pagar a etiqueta com o saldo da carteira |
   | `shipping-generate` | gerar a etiqueta |
   | `shipping-print` | abrir o PDF para imprimir |
   | `shipping-tracking`, `orders-read` | pegar o código de rastreio |
   | `shipping-cancel` | cancelar a etiqueta já paga pelo botão **Cancelar envio** do painel |

   **O token atual precisa ser gerado de novo: gere um novo com todas as permissões acima (incluindo `shipping-cancel` e `cart-write`) e troque `MELHOR_ENVIO_TOKEN` no Worker.** Sem elas, o Cancelar envio avisa que o token não tem permissão.

   Se essa opção não aparecer, o token sai por um "aplicativo" na Área Dev e eu configuro.
3. Anotar a validade do token e renovar antes de vencer. Com o token vencido, o site mostra só retirada e entrega na cidade, e o botão de etiqueta avisa o erro.
4. Colocar **saldo na carteira** do Melhor Envio (Pix ou boleto). Cada etiqueta gerada no painel é paga com esse saldo. Sem saldo, o painel avisa e nada é cobrado.

## 3. Chave do Firebase para o servidor
No Console do Firebase: Configurações do projeto > Contas de serviço > **Gerar nova chave privada**.

Isso baixa um arquivo `.json`. Dele saem só dois valores: `client_email` e `private_key`. Não mande esse arquivo para ninguém.

## 4. Criar o Worker na Cloudflare
1. Criar a conta grátis em dash.cloudflare.com.
2. Workers & Pages > Create > Create Worker. Nome: `b13-loja`. Clicar em Deploy.
3. Edit code: apagar o que estiver lá, colar todo o `worker.js` e clicar em Deploy.
   - **Copie do jeito certo, senão os acentos estragam** (o cliente vê símbolos estranhos no lugar das letras com acento, como "pr" + símbolo de raiz quadrada + "pria" em vez de "própria"):
     - Jeito mais fácil: abrir o `servidor/worker.js` no GitHub e clicar no botão **Copy raw file** (o ícone de copiar, no canto de cima do arquivo). Depois é só colar no editor da Cloudflare.
     - No Mac, pelo Terminal, dentro da pasta do projeto: `LANG=en_US.UTF-8 pbcopy < servidor/worker.js` e colar.
     - Não copie abrindo o arquivo em outro programa (TextEdit, Word, Notas): eles podem trocar a codificação.
   - O `worker.js` é escrito todo sem acento de propósito (os acentos das mensagens ficam como `ó`, `ã` etc.). Isso é normal e deixa o arquivo à prova desse problema. Não troque por letras acentuadas.
   - Depois do Deploy, conferir: abrir o checkout do site com um CEP da entrega local e ver se aparece **"Entrega da própria loja"** com acento. Se aparecer com símbolos estranhos, copie de novo pelo GitHub e faça Deploy outra vez.
4. O endereço fica parecido com `https://b13-loja.SUACONTA.workers.dev`. Abrir no navegador deve mostrar `{"ok":true,...}`.

## 5. Variáveis do Worker
Em Settings > Variables and Secrets, criar uma por uma. O cadeado indica "Secret" (fica escondido).

| Nome | Valor |
|---|---|
| `SITE_URL` | endereço do catálogo, ex.: `https://b13multimarcas.com.br/` |
| `FIREBASE_PROJECT_ID` | id do projeto Firebase |
| `FIREBASE_CLIENT_EMAIL` 🔒 | `client_email` do arquivo do passo 3 |
| `FIREBASE_PRIVATE_KEY` 🔒 | `private_key` do arquivo do passo 3, inteiro, com o BEGIN e o END |
| `FIREBASE_API_KEY` | o `apiKey` que está em `assets/config.js` (confere o login do painel na hora de gerar etiqueta) |
| `INFINITEPAY_HANDLE` | InfiniteTag sem `$` |
| `INFINITEPAY_API_KEY` 🔒 | a chave `inchk_...`; necessária para ter desconto no Pix (sem ela, só preço de cartão) |
| `MELHOR_ENVIO_TOKEN` 🔒 | token do passo 2 |
| `MELHOR_ENVIO_EMAIL` | e-mail de contato da loja (o Melhor Envio exige) |
| `TURNSTILE_SECRET` 🔒 | opcional, o "Secret Key" do Turnstile (parte 5.1) |

### 5.1 Proteção contra robôs (Cloudflare Turnstile, grátis)
1. dash.cloudflare.com > **Turnstile** (menu da esquerda; em algumas contas fica em "Application security") > **Add widget**.
2. Nome: `B13 checkout`. Hostnames: `b13multimarcas.com.br`, `www.b13multimarcas.com.br` e `b13multimarcass-coder.github.io`. Widget mode: **Managed**. Pré-autorização: não. Criar.
3. Copiar a **Site Key** e colar em `assets/config.js`, em `TURNSTILE_SITE_KEY = '...'`. Publicar o site.
4. Só depois, copiar a **Secret Key** e criar no Worker o secret `TURNSTILE_SECRET` (Settings > Variables and Secrets > Add > tipo **Secret**). Deploy.

A ordem importa: com o secret no Worker e o site ainda sem a Site Key, o servidor recusa o pagamento. Sem o secret, o servidor só registra um aviso no log e a loja vende normalmente.

O servidor também limita as chamadas por IP (por minuto: 6 pagamentos, 10 cupons, 30 fretes). Não precisa configurar nada.

Para testar o frete sem mexer na conta real, `MELHOR_ENVIO_URL` = `https://sandbox.melhorenvio.com.br`. Isso exige uma conta e um token criados no sandbox.

## 6. Ligar no site
- Em `assets/config.js`, colocar o endereço do Worker em `SERVIDOR_URL` e publicar o site.
- No painel, aba **Loja** > Entrega, preencher:
  - o CEP de onde os pacotes saem;
  - a retirada na loja;
  - a entrega na cidade (valor e começo dos CEPs);
  - o frete grátis, se houver.
- Ainda na aba **Loja**, parte **Etiquetas (remetente)**: nome, CPF ou CNPJ, telefone, e-mail e endereço de quem envia. Isso vai impresso na etiqueta.
- No Firestore, colar de novo o `firestore.rules` (ele ganhou a coleção `interno`, onde fica o remetente).
- Na parte **Pagamento online**, deve aparecer "Ligado".

## 7. Teste real de R$ 1,00
1. No painel, criar um produto "Teste", com preço R$ 1,00 e 1 peça, e deixar visível.
2. No catálogo, pôr esse produto na sacola, escolher **Retirar na loja** e pagar com Pix.
3. Conferir o resultado:
   - a tela de "Pagamento aprovado" aparece;
   - o pedido aparece na aba Pedidos como "Pago, a enviar";
   - o estoque do produto vai para 0;
   - a venda aparece na aba Estoque.
4. Apagar o produto de teste.

## Etiqueta pelo painel
1. Pedido pago por transportadora (PAC, SEDEX, Jadlog...). Abrir o pedido na aba **Pedidos** e tocar em **Gerar etiqueta**.
2. O servidor monta a etiqueta com o serviço que o cliente escolheu, paga com o saldo da carteira do Melhor Envio e gera o PDF.
3. Aparece o botão **Imprimir etiqueta**, e o rastreio já vem preenchido.
4. Colar a etiqueta na caixa, levar na agência (ou esperar a coleta) e tocar em **Marcar como enviado e avisar o cliente**.

Sem nota fiscal, a etiqueta vai com **declaração de conteúdo** (o Melhor Envio gera junto). O cliente informa o CPF no checkout porque as transportadoras pedem.

Se algo falhar no meio (sem saldo, token vencido), o painel mostra o motivo. Tocar de novo continua de onde parou, sem pagar duas vezes.

**Cancelar envio:** no pedido, o botão **Cancelar envio** cancela a etiqueta no Melhor Envio (e o **Cancelar pedido** pergunta se cancela a etiqueta antes). Só funciona se a etiqueta ainda não foi postada e a coleta ainda não foi avisada; se não der, o painel avisa e nada muda. O valor volta para a carteira do Melhor Envio em até 12 h. O dinheiro do cliente não volta sozinho: devolva pela InfinitePay.

## Como funciona
1. O cliente digita o CEP. O servidor lê os produtos no Firestore e cota no Melhor Envio. Ele soma a retirada e a entrega na cidade conforme a aba Loja.
2. Em "Pagar":
   - o servidor confere de novo o preço, o estoque e o frete (nunca confia no que veio do navegador);
   - grava o pedido como "aguardando";
   - cria o link na InfinitePay, e o cliente vai para a página de pagamento.
3. Depois do pagamento, a InfinitePay avisa o servidor (`/webhook`) e o cliente volta para o site (`/confirmar`). Nos dois casos, o servidor pergunta à InfinitePay se o pagamento foi aprovado. Esse aviso não tem assinatura, por isso o servidor sempre confirma.
4. Se foi aprovado, o pedido vira "pago", o estoque baixa e a venda entra no painel com o custo. Isso acontece uma vez só, mesmo que o aviso e a volta do cliente cheguem juntos.

Embalagem padrão usada na cotação (cm e kg). Dá para mudar em `EMBALAGENS`, no topo do `worker.js`:

| Categoria | Embalagem |
|---|---|
| camisa | 25 x 4 x 30, 0,3 kg |
| chuteira | 20 x 12 x 33, 1,0 kg |
| tênis | 22 x 13 x 34, 1,1 kg |
