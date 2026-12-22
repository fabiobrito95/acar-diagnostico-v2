# ACAR™ · Diagnóstico v2

Landing page do Diagnóstico ACAR™, captura de leads antes do acesso à ferramenta e
registro dos resultados, publicada como **Cloudflare Worker** com banco **Cloudflare D1**
e cópia dos dados para uma planilha **Google Sheets** exclusiva.

> **Projeto totalmente independente** do projeto antigo `acar-landing-page`:
> outro repositório, outro Worker, outro banco, outra planilha, outra conta de serviço do
> Google e outras rotas. Nada aqui lê, grava ou altera algo do projeto antigo.

---

> **Atenção ao publicar:** o repositório deve conter o conteúdo deste projeto (com `wrangler.jsonc`, `src/`, `public/` e `migrations/` na raiz). O arquivo `previa-diagnostico-acar.html` é só para ver no navegador sem servidor: ele simula a API dentro do próprio navegador, não grava nada no D1 e mostra a barra "PRÉVIA SEM SERVIDOR". Nunca o envie ao repositório nem o publique. O teste `verificar:config` reprova se ele aparecer em `public/` ou se houver um `index.html` solto na raiz.

## Situação atual

| Etapa | Conteúdo | Status |
|---|---|---|
| 1 | Estrutura, configuração, banco (SQL), roteador e README | **Concluída e revisada** (95 testes aprovados) |
| 2 | API de cadastro (`/api/v2/lead`), sessão (`/api/v2/sessao`) e acesso à `/ferramenta/` | **Concluída e aprovada** |
| 3 | Cópia para o Google Sheets e reenvio agendado | **Concluída e aprovada** |
| 4 | Landing integrada e pop-up de cadastro | **Concluída e aprovada** |
| 5 | Ferramenta Diagnóstico ACAR integrada ao backend | **Concluída e publicada** (nomes dos materiais recomendados aguardando aprovação) |
| 6 | Política de privacidade e texto de consentimento definitivos | **Pendente** (o consentimento gravado ainda é a versão `pendente-rascunho-1`) |
| 7 | Testes completos em ambiente local | `npm run verificar` (9 baterias) |
| 8 | Publicação | **Publicado por você** no Worker `acar-diagnostico-v2`, ligado ao banco **`acar-db-teste`**, no domínio `acar.brtagencia.com.br` |
| 9 | Correção do "Salvar em PDF" no celular | Pronta e testada localmente · **aguardando autorização para publicar** |

**Trava de segurança:** a captura de leads só funciona quando a variável
`CAPTACAO_ATIVA` estiver igual a `"true"`. Ela **não** deve ser ativada em produção
antes de a política de privacidade e o texto de consentimento estarem definidos.

---

## Estrutura

```
acar-diagnostico-v2/
├── public/                     ← ÚNICA pasta publicada como site
│   ├── index.html              landing aprovada + 2 linhas que carregam o pop-up
│   ├── cadastro.js             pop-up de cadastro (Etapa 4)
│   ├── cadastro.css            estilo do pop-up (só afeta o próprio pop-up)
│   ├── ferramenta/             Diagnóstico ACAR (só com sessão válida)
│   │   ├── index.html          telas, devolutiva e identidade ACAR
│   │   ├── motor.js            cálculos e regras de diagnóstico (código original, sem alterações)
│   │   └── integracao.js       início, conclusão e progresso salvo (conversa com o servidor)
│   ├── _headers                cabeçalhos de segurança + "não indexar" (fase de testes)
│   └── robots.txt              bloqueia indexação (fase de testes)
├── src/                        código do servidor (nunca é servido como página)
│   ├── worker.js               roteador
│   ├── api/
│   │   ├── lead.js             POST /api/v2/lead       (implementado)
│   │   ├── sessao.js           GET  /api/v2/sessao     (implementado)
│   │   ├── evento.js           POST /api/v2/evento     (implementado: início do diagnóstico)
│   │   └── resultado.js        POST /api/v2/resultado  (implementado: resultado e conclusão)
│   └── lib/
│       ├── config.js           parâmetros: cookie, validade, limites, versão do consentimento
│       ├── http.js             respostas JSON, cabeçalhos, leitura segura do corpo e origem
│       ├── validacao.js        validação do cadastro (nome, e-mail, WhatsApp internacional)
│       ├── sessao.js           token, hash, cookie e verificação de sessão
│       ├── motor-acar.js       motor da ferramenta para o servidor (GERADO de public/ferramenta/motor.js)
│       ├── validacao-resultado.js  validação das respostas da ferramenta
│       ├── google.js           cliente do Google Sheets (conta de serviço, JWT, limites de tempo)
│       └── sincronizar.js      cópia do D1 para a planilha, trava e reenvio
├── migrations/
│   ├── 0001_inicial.sql        criação das tabelas do banco D1 "acar-db"
│   ├── 0002_pessoa_unica.sql   uma pessoa = um cadastro; um retorno por envio
│   ├── 0003_sincronizacao.sql  status da cópia para a planilha, histórico e trava
│   └── 0004_diagnostico.sql    um "inicio" por tentativa e uma "conclusao" por resultado
├── scripts/
│   ├── verificar-base.mjs      testes da base: banco, roteador, exposição (Etapa 1)
│   ├── verificar-cadastro.mjs  testes do cadastro, sessão e acesso (Etapa 2)
│   ├── verificar-sheets.mjs    testes da cópia para o Google Sheets (Etapa 3)
│   ├── verificar-landing.mjs   testes da landing e do pop-up no Chrome (Etapa 4)
│   ├── verificar-ferramenta.mjs testes da ferramenta: equivalência, integração, segurança (Etapa 5)
│   ├── fixtures-diagnostico.mjs 8 cenários de teste da ferramenta
│   └── gerar-motor.mjs         gera src/lib/motor-acar.js a partir de motor.js
├── referencia/
│   └── diagnostico-original.html  ferramenta original, intocada (base dos testes; não é publicada)
├── wrangler.jsonc              configuração do Worker (sem segredos)
├── package.json                dependências com versões fixas e Node.js mínimo
├── package-lock.json           trava exata das versões instaladas
├── .node-version               versão do Node.js usada no build (22)
├── .dev.vars.example           modelo de variáveis para testes locais (sem valores reais)
├── .gitignore                  impede versionar credenciais, .dev.vars e node_modules
└── README.md
```

Na próxima etapa entra `public/privacidade/`.

**Por que `public/` separado de `src/`:** o Cloudflare publica como site apenas o conteúdo
de `public/`. Código do servidor, migrações, configuração e README ficam fora dessa pasta
e, portanto, nunca podem ser baixados por um visitante (testado: respondem 404).

---

## Rotas

| Rota | Quem responde | Função |
|---|---|---|
| `/` e demais arquivos de `public/` | Cloudflare (arquivos estáticos) | Landing e páginas |
| `POST /api/v2/lead` | Worker | Cadastro do pop-up |
| `GET /api/v2/sessao` | Worker | Informa se o visitante já tem acesso válido, sem dados pessoais |
| `POST /api/v2/evento` | Worker | Registra o início do diagnóstico (exige sessão) |
| `POST /api/v2/resultado` | Worker | Recalcula e grava o resultado e a conclusão (exige sessão) |
| Outras rotas `/api/*` | Worker | 404 em JSON |
| `/ferramenta` e `/ferramenta/*` | Worker | Exige sessão válida. Sem sessão (ou vencida/revogada): volta para `/?cadastro=1` e o cookie inválido é apagado. Com sessão: entrega a ferramenta (`public/ferramenta/`) sem cache compartilhado e com a referência opaca do cadastro na página |

| `/ferramenta/negocio`, `/aquisicao`, `/conversao`, `/atendimento`, `/retencao`, `/devolutiva` | Worker | Mesmas regras de sessão. Entregam a mesma página da ferramenta, que abre a etapa do endereço |
| `/admin`, `/admin/lead/<id>`, `/admin/leads.csv` | Worker | Área administrativa protegida por senha (ver abaixo) |

Método incorreto responde `405` com o cabeçalho `Allow`.

### Endereços do diagnóstico (18/12/2026)

| Endereço | Tela |
|---|---|
| `/` | Landing |
| `/ferramenta/` | Início do diagnóstico (chegada logo após o cadastro; é onde o evento Lead dispara) |
| `/ferramenta/negocio` · `/aquisicao` · `/conversao` · `/atendimento` · `/retencao` | Etapas 01 a 05 |
| `/ferramenta/devolutiva` | Devolutiva (resultado, impressão e PDF) |

- Cada troca de etapa cria uma entrada no histórico: voltar e avançar do navegador trocam de etapa, e voltar a partir do início leva de volta à landing.
- Atualizar a página mantém a etapa e o resultado (progresso salvo no navegador; sessão no cookie).
- Uma etapa ainda não liberada (ou a devolutiva antes de concluir) não abre pelo endereço: a ferramenta mostra onde o visitante parou e corrige o endereço.
- Abrir `/ferramenta/` mostra onde o visitante parou, como antes.
- Nenhum dado pessoal vai para os endereços. Com barra no fim, o endereço é redirecionado (308) para a versão sem barra. Endereço desconhecido dentro de `/ferramenta/` responde 404.
- Implementação: `ACAR.rotas` em `public/ferramenta/integracao.js` e dois pontos de ligação na página (`go()` e a abertura). Motor, perguntas, pontuação e devolutiva não mudaram.

### Salvar em PDF (corrigido em 21/12/2026)

- **Antes:** o botão mostrava o aviso "escolha Salvar como PDF" e chamava `window.print()` 600 ms depois. No iPhone a impressão chamada fora do toque é ignorada (e navegadores dentro de apps não imprimem): ficava só o aviso, sem arquivo.
- **Agora** (`public/ferramenta/pdf.js`): o botão gera um **arquivo PDF real** no navegador, com o mesmo visual da impressão (as regras `@media print` da página são aplicadas a uma cópia invisível do relatório), A4, margens de 10 mm, sem cortar cartões nem linhas de tabela entre páginas. Nada vai ao servidor: nenhum cadastro, diagnóstico ou chamada de API novo.
  - **Computador:** download automático (`Diagnostico-ACAR-<negócio>.pdf`) e aviso "PDF gerado: <nome>. Confira a pasta de downloads.".
  - **Celular/tablet:** painel "Seu PDF está pronto" (nome, páginas, tamanho) com **Compartilhar ou salvar** (folha do sistema; no iPhone, "Salvar em Arquivos"; aparece só quando o aparelho permite compartilhar arquivos), **Baixar PDF** e **Abrir PDF**. Os botões são tocados pelo próprio usuário, como o iOS exige.
  - Botão em "Gerando PDF…" (desativado) durante o processo; aviso de sucesso só com o arquivo pronto; em caso de falha, orientação para tentar de novo.
  - Aparelho com pouca memória: se um desenho de várias páginas for recusado, refaz página por página.
- **Bibliotecas** (na própria pasta `public/ferramenta/vendor/`, carregadas só no clique, licença MIT): html2canvas-pro 2.6.9 e jsPDF 4.2.1.
- O PDF é composto por imagens nítidas (2x) das páginas: o texto não é selecionável no arquivo.
- **Imprimir relatório** (versão clara) continua usando a impressão do navegador, sem mudança.

### Área administrativa (`/admin`)

- Lista os cadastros do D1 (mais recentes primeiro, 50 por página), com data de entrada (Brasília), nome, e-mail, WhatsApp, botão de origem e situação do diagnóstico (só cadastro, iniciou ou concluiu).
- **Ver ficha** mostra todos os campos gravados (incluindo identificador do lead, consentimento e UTMs), o histórico (cadastro, novos acessos, início, conclusão) e os diagnósticos concluídos.
- **Exportar CSV** baixa `leads-acar-AAAA-MM-DD.csv` (UTF-8 com BOM, separado por `;`, abre direto no Excel em português). Células que começam com `=`, `+`, `-` ou `@` recebem um apóstrofo para o Excel não tratá-las como fórmula; por isso o WhatsApp aparece como `'+55…`.
- **Senha:** secret `ADMIN_SENHA` do Worker, com no mínimo 20 caracteres. Sem ele, a área responde "desativada" (503). Cadastrar no painel: Workers & Pages → `acar-diagnostico-v2` → Settings → Variables and Secrets → Add → tipo **Secret** → nome `ADMIN_SENHA`. Ou: `npx wrangler secret put ADMIN_SENHA --env teste`. Para testar localmente, criar `.dev.vars` com `ADMIN_SENHA="..."` (arquivo ignorado pelo Git).
- **Proteções:** acesso por cookie `__Host-acar_admin` (HttpOnly, Secure, SameSite=Strict, 8 h), assinado com chave derivada da senha (trocar a senha encerra todos os acessos); comparação em tempo constante e espera fixa a cada senha errada; entrada só a partir do próprio site; páginas sem cache, sem indexação, sem JavaScript e sem incorporação em outros sites; conteúdo sempre escapado.
- Recomendado como camada extra (configuração na conta Cloudflare, só com autorização): Cloudflare Access na rota `/admin*`, liberando só o seu e-mail.

---

## API de cadastro (Etapa 2)

### `POST /api/v2/lead`

Corpo JSON (máximo 4 KB), enviado pelo pop-up:

| Campo | Obrigatório | Regra |
|---|---|---|
| `nome` | sim | Nome e sobrenome; letras de qualquer idioma, espaço, apóstrofo, hífen e ponto; até 120 caracteres. Espaços extras são removidos |
| `email` | sim | Formato válido; gravado em minúsculas |
| `whatsapp` | sim | Números com espaço, parênteses, traço ou ponto; `+` só no início |
| `whatsapp_pais` | sim, se o número não começar com `+` | País ISO (`BR`, `PT`...). O país gravado é o **do número** (ex.: `+55` com Portugal selecionado → `BR`) |
| `consentimento` | sim | Precisa ser `true` |
| `envio_id` | sim | UUID v4 gerado no navegador ao abrir o pop-up |
| `t` | sim | Milissegundos desde que o pop-up abriu (mínimo 3 s) |
| `website` | não | Campo invisível: precisa vir vazio |
| `cta_origem`, `pagina_origem`, `utm_*` | não | Valores fora do padrão são descartados |

WhatsApp validado com **libphonenumber-js** (base completa, 245 países), gravado em E.164.
São recusados números inválidos para o país, números sem país (`+800`), gratuitos (0800),
de tarifa especial, pagers e caixas postais.

| Resposta | Quando |
|---|---|
| `200 {"ok":true}` + cookie de acesso | Cadastro novo, retorno da mesma pessoa ou repetição do mesmo envio (**resposta idêntica nos três casos**) |
| `400 envio_recusado` | Campo invisível preenchido ou envio rápido demais |
| `400 json_invalido` · `413 envio_muito_grande` · `415 formato_invalido` | Corpo inválido, maior que 4 KB ou que não é JSON |
| `403 origem_nao_permitida` | Sem cabeçalho `Origin` ou de outro site |
| `409 envio_conflitante` | Mesmo `envio_id` com outra pessoa |
| `422 validacao` + `campos` | Erros por campo, com mensagens prontas para o pop-up |
| `503 captacao_desativada` | `CAPTACAO_ATIVA` diferente de `"true"` |

### Regras de duplicidade e conflito

| Situação | O que acontece |
|---|---|
| Mesmo `envio_id`, mesmos dados | Nenhum registro novo; só um novo acesso |
| Mesmo `envio_id`, outra pessoa | 409; nada é gravado |
| Mesmo e-mail **e** mesmo WhatsApp | Mesma pessoa: evento `retorno` no lead existente; dados originais não mudam |
| Só o e-mail **ou** só o WhatsApp coincide | Cadastro **novo** + registro em `lead_conflitos` (um por cadastro coincidente). Nunca mescla |
| Envios simultâneos | O banco decide (índices únicos da migração 0002); o pedido que chega depois é tratado como repetição ou retorno |

Cadastro, evento, conflitos e acesso são gravados numa **única transação**.

### `GET /api/v2/sessao`

Responde só `{"ok":true,"acesso":true|false}`. Cookie fora do formato, desconhecido, vencido
ou revogado recebe `acesso:false` e é apagado.

**Regra para as próximas etapas:** a sessão identifica o lead para registrar eventos e o
resultado, mas **nunca** dá acesso a dados já gravados (nome, e-mail, WhatsApp ou
resultados anteriores). Motivo: quem souber o e-mail e o WhatsApp de alguém consegue gerar
uma sessão ligada ao cadastro dessa pessoa.

---

## Google Sheets (Etapa 3)

O **D1 é a fonte principal** dos dados. A planilha é **apenas um espelho**: nada é lido de
volta da planilha para o banco, e apagar ou editar a planilha não altera o D1.

Usa somente uma **planilha nova** e uma **conta de serviço nova e exclusiva** do ACAR.
Nenhuma planilha, conta de serviço, credencial ou aba do projeto antigo é usada
(verificado nos testes).

### Quando a cópia acontece

| Momento | Como |
|---|---|
| Logo após cada cadastro | Em segundo plano (`ctx.waitUntil`). A resposta ao visitante não espera a planilha |
| A cada 10 minutos | Cron Trigger `*/10 * * * *` (em `wrangler.jsonc`): reenvia tudo o que ainda está pendente |

**Falhas do Google nunca afetam o cadastro.** Se a planilha estiver fora do ar, lenta
(limite de 8 segundos por chamada), com credencial recusada ou com o cabeçalho alterado,
o cadastro é aceito e gravado normalmente no D1; o registro fica pendente e volta na
rodada seguinte. Cada rodada copia até 1.000 registros por aba, em lotes de 200.

### Abas

As três abas são criadas automaticamente na primeira rodada, com o cabeçalho na linha 1.
Todas as gravações usam o modo **RAW**: o texto é gravado exatamente como veio, e um nome
começando com `=` nunca vira fórmula.

| Aba | Colunas |
|---|---|
| **Cadastros** | ID do lead · Recebido em (UTC) · Recebido em (Brasília) · Nome · E-mail · WhatsApp · País do WhatsApp · Consentimento em (UTC) · Versão do consentimento · CTA de origem · Página de origem · utm_source · utm_medium · utm_campaign · utm_content · utm_term |
| **Eventos** | ID do evento · Data (UTC) · Data (Brasília) · ID do lead · Tipo · Detalhe |
| **Resultados** | ID do resultado · Concluído em (UTC) · Concluído em (Brasília) · ID do lead · Versão da ferramenta · Resumo (JSON) · Respostas (JSON) |

A aba **Resultados** fica preparada (só o cabeçalho) até a ferramenta ser integrada.
Os conflitos de cadastro (`lead_conflitos`) não vão para a planilha; ficam só no D1.

**Não alterar a linha 1 nem a ordem das colunas.** Se o cabeçalho de uma aba for alterado,
a cópia é interrompida (código `sheets_cabecalho_divergente`) para não gravar dados em
colunas erradas. Basta restaurar o cabeçalho: a rodada seguinte copia o que ficou pendente.
Ordenar, filtrar, colorir ou adicionar colunas **depois da última** não atrapalha.

### Como não há linhas duplicadas

1. **Trava no D1** (`sync_trava`): só uma rodada por vez. Se uma rodada for interrompida,
   a trava expira sozinha em 2 minutos.
2. Antes de gravar, a rodada **lê a coluna A (ID)** da aba e grava apenas os IDs que ainda
   não estão lá.
3. O registro só é marcado como copiado depois que o Google **confirma** o número exato de
   linhas gravadas. Se o Google gravou mas a confirmação se perdeu, a rodada seguinte
   encontra o ID na planilha e apenas marca como copiado, sem gravar de novo.

### Status no D1

| Onde | Coluna | Significado |
|---|---|---|
| `leads`, `eventos`, `resultados` | `sheets_copiado_em` | Vazio = pendente; preenchido = confirmado na planilha |
| | `sheets_tentativas` | Quantas rodadas falharam com este registro pendente |
| | `sheets_erro` | Código da última falha (vazio depois da cópia) |
| `sync_execucoes` | uma linha por rodada | Início, fim, origem (`cadastro`/`agendado`), status, código de erro e quantidades. Guardado por 30 dias |

Status de rodada: `ok`, `erro`, `nao_configurado` (faltam os secrets do Google; o cadastro
segue normal) e `ignorado_trava` (outra rodada já estava em andamento).

Consultas úteis no console do D1:

```sql
SELECT * FROM sync_execucoes ORDER BY id DESC LIMIT 20;
SELECT count(*) FROM leads WHERE sheets_copiado_em IS NULL;   -- cadastros pendentes
```

Códigos de erro (técnicos, nunca contêm dados pessoais): `google_timeout`, `google_rede`,
`google_chave_invalida`, `google_auth_<status>` (ex.: `google_auth_401`, credencial recusada),
`sheets_<operação>_<status>` (ex.: `sheets_planilha_403`, a conta de serviço não tem acesso
à planilha; `sheets_planilha_404`, ID da planilha errado), `sheets_append_sem_confirmacao`,
`sheets_cabecalho_divergente`, `trava_perdida`.

### Secrets (configurados só no painel do Cloudflare, nunca no código)

| Secret | Conteúdo |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | E-mail da conta de serviço nova do ACAR |
| `GOOGLE_PRIVATE_KEY` | Chave privada (campo `private_key` do JSON da conta de serviço) |
| `GOOGLE_SHEET_ID` | ID da planilha nova (aceita também a URL completa) |

A planilha precisa ser **compartilhada como Editor** com o e-mail da conta de serviço.
O escopo de acesso é restrito a planilhas. A chave privada é usada só dentro do Worker:
nunca aparece no navegador, no HTML, no repositório nem nos logs (testado).
Sem os três secrets, a integração fica desligada e o restante funciona normalmente.

`GOOGLE_ENDPOINT_TESTE` existe **só para os testes automáticos** (desvia as chamadas para um
Google falso no próprio computador). O código ignora qualquer endereço que não seja
`http://127.0.0.1` ou `http://localhost`, portanto não é possível desviar os dados por
configuração. **Não cadastrar em produção.**

---

## Landing e pop-up de cadastro (Etapa 4)

### Landing preservada

`public/index.html` é a landing aprovada (SHA-256 `d98434c5279f0491…`) com **apenas duas
linhas acrescentadas**: `<link rel="stylesheet" href="cadastro.css">` antes de `</head>` e
`<script src="cadastro.js" defer></script>` antes de `</body>`. Removendo essas duas
linhas, o arquivo volta a ser byte a byte a versão aprovada (verificado nos testes).
Copy, seções, componentes, cores, fontes, imagens e o script original não foram alterados.

Os três arquivos (`index.html`, `cadastro.js`, `cadastro.css`) ficam **juntos, na mesma pasta**,
e são ligados por **caminho relativo**. Assim o pop-up abre em qualquer forma de abrir a landing:
pelo Worker, com o arquivo aberto direto ou servido numa subpasta. Antes, os caminhos eram
absolutos (`/cadastro.js`): fora do Worker o navegador não achava os arquivos e os botões
mostravam o aviso antigo de `CONFIG.diagnosticoUrl`. O **cadastro em si** e a ferramenta exigem
o Worker: para a jornada completa, use `npm run dev:local` (ver "Testar a jornada completa").

O pop-up fica em arquivos próprios:
- `cadastro.css` só tem regras dentro de `.cad` (e `html.cad-aberto`, que trava a rolagem da
  página com o pop-up aberto); reaproveita as variáveis, as fontes e o botão dourado da landing,
  e o painel segue o estilo do formulário do simulador.
- `cadastro.js` intercepta os 10 botões `data-cta="diagnostico"` antes do comportamento
  antigo (o aviso "ainda será conectado" deixa de aparecer). `CONFIG.diagnosticoUrl`
  continua vazio e não é usado.

### Fluxo

1. Ao abrir a landing, o navegador pergunta `GET /api/v2/sessao` se já tem acesso (a resposta
   não traz dados pessoais).
2. Clique num botão de diagnóstico:
   - **com acesso válido** → vai direto para `/ferramenta/`, sem preencher nada;
   - **sem acesso** → abre o pop-up.
3. O pop-up envia para `POST /api/v2/lead`. Em caso de sucesso, o servidor grava o cookie de
   acesso (HttpOnly, invisível para o JavaScript) e o navegador vai para `/ferramenta/`.
   O cadastro é gravado no D1 e copiado para a planilha em segundo plano (Etapa 3).
4. `/ferramenta/` sem acesso devolve para `/?cadastro=1`, que abre o pop-up sozinho (o
   parâmetro é removido do endereço).

Campos: nome e sobrenome, WhatsApp (país + número; Brasil pré-selecionado, 245 países,
12 em destaque no topo), e-mail e consentimento (desmarcado). O navegador antecipa os erros
mais comuns; o servidor decide no final e suas mensagens aparecem no campo certo.
Também são enviados: `envio_id` (evita duplicar em clique duplo ou nova tentativa), tempo de
preenchimento (o envio espera até completar 3 s), botão de origem (`hero`, `menu`,
`flutuante`, id da seção ou `acesso-ferramenta`), página e UTMs do endereço.

| Situação | O que o visitante vê |
|---|---|
| Captação desligada (`CAPTACAO_ATIVA` ≠ `"true"`) | "O cadastro ainda não está disponível. Tente novamente mais tarde." Nada é gravado |
| Dado inválido | Mensagem embaixo do campo e foco no primeiro campo com erro |
| Sem conexão ou erro no servidor | "Não foi possível concluir agora. Verifique sua conexão e tente novamente." Os dados continuam preenchidos |
| Envio recusado (proteções) | "Não foi possível enviar. Recarregue a página e tente novamente." |

O simulador financeiro não depende do cadastro: o pop-up não lê nem envia nada da simulação,
e o simulador funciona mesmo com o servidor fora do ar (testado).

### Textos do pop-up · **aguardando aprovação**

Os textos abaixo são novos (não fazem parte da copy aprovada da landing) e podem ser
trocados em `public/cadastro.js` sem mexer em mais nada:

- Selo: "Diagnóstico ACAR™"
- Título: "Falta pouco para começar."
- Texto: "Preencha seus dados para acessar a ferramenta. Você só precisa fazer isso uma vez."
- Rótulos: "Nome e sobrenome", "WhatsApp", "E-mail"
- Consentimento (**provisório, depende da definição jurídica**): "Autorizo a BRT Agência a
  usar meus dados para liberar o acesso ao Diagnóstico ACAR e entrar em contato comigo sobre
  o resultado."
- Botão: "Acessar o diagnóstico" (enquanto envia: "Enviando...")

O link para a política de privacidade entra no consentimento quando a política existir (Etapa 6).

---

### Ajuste de tipografia e legibilidade (18/12/2026)

Um bloco de CSS no fim da folha de estilo do `public/index.html` (comentário "AJUSTE DE TIPOGRAFIA E LEGIBILIDADE") ajusta só tamanho de fonte (`clamp()`), entrelinha, quebra de linha (`text-wrap: balance` em títulos, `pretty` em parágrafos) e a largura de dois títulos curtos. Copy, cores, fontes, espaçamentos, seções, simulador e destinos dos botões não mudaram. Os testes `verificar:landing` (grupo T) e `verificar:ferramenta` (grupo A) conferem que, sem as 2 linhas do pop-up e esse bloco, o arquivo é byte a byte a versão aprovada.

### Meta Pixel (ID 535225338892600) — 18/12/2026

- **Código-base oficial** (sem alterações) no `<head>` de `public/index.html` e de `public/ferramenta/index.html`: `init` + `PageView` uma vez por página carregada. Não há outro sistema de rastreamento no projeto.
- **Lead** dispara somente na chegada à `/ferramenta/` logo após um cadastro concluído:
  1. `cadastro.js` não chama `fbq`. Só quando `POST /api/v2/lead` responde `200 { ok: true }` (cadastro validado e gravado no D1, cookie de sessão criado) ele grava na aba a marca `acar_lead_pendente` (o `envio_id`, UUID aleatório; nenhum dado pessoal) e redireciona.
  2. A `/ferramenta/` só é entregue pelo Worker com sessão válida. Nela, `public/ferramenta/pixel-lead.js` lê e **apaga** a marca, e chama `fbq('track', 'Lead')` uma vez. O `envio_id` entra na lista `acar_lead_disparados` da aba: o mesmo cadastro nunca gera dois Leads.
  3. Atualizar a página, voltar/avançar, abrir outra aba ou voltar pela landing já com acesso: sem marca, sem Lead.
- Regra de negócio a saber: a API responde igual para cadastro novo e para pessoa que já existia (mesmo e-mail e WhatsApp) e se cadastra de novo em outro navegador. Nesse caso também há um Lead, porque o formulário foi concluído.
- A prévia sem servidor (`gerar:previa`) sai **sem** o Pixel, para não enviar eventos de teste.
- `fbq.disablePushState = true;` (configuração documentada pelo Meta) desliga o PageView automático do Meta em mudanças de histórico; a ferramenta envia um PageView a cada troca de etapa feita pelo visitante, sem duplicar.
- Testes: `npm run verificar:pixel` e `npm run verificar:funil` (simulador do script do Meta; sem internet).

## Ferramenta Diagnóstico ACAR (Etapa 5)

### Origem e preservação

A base é a ferramenta original (`referencia/diagnostico-original.html`, SHA-256
`bac86a4e4d6d6eab…`), guardada sem alteração e fora da pasta publicada.

- **Motor (`public/ferramenta/motor.js`)**: configuração, critérios (`CRIT`), estado inicial,
  leitura de números, cálculos (`calc`), regras de diagnóstico (`diagnose`, `TRANS`, `OBJ_FIX`) e
  situação dos pilares (`pillarStatus`). São 461 linhas **copiadas sem nenhuma alteração**; os testes
  conferem, linha a linha, que cada bloco é idêntico ao original.
- **Servidor**: `src/lib/motor-acar.js` é gerado a partir do mesmo `motor.js`
  (`npm run gerar:motor`), então navegador e servidor calculam com o mesmo código.
  **Não editar `motor-acar.js` à mão**; os testes avisam se ele estiver desatualizado.
- **Página (`public/ferramenta/index.html`)**: telas, devolutiva, gráficos e impressão da original,
  com as adaptações aprovadas listadas abaixo. Perguntas, opções, textos de ajuda, fórmulas,
  pesos, critérios, classificações, recomendações e estrutura da devolutiva são os mesmos.

### Adaptações aprovadas

| Decisão | O que mudou |
|---|---|
| A. Marca | "Diagnóstico ACAR™ · BRT Agência" no topo (marca BRT da landing), título da aba, rodapé, rodapé do relatório e nome do PDF |
| B. Vários resultados | Respostas diferentes geram novo resultado; respostas idênticas são repetição |
| C. Ordem ACAR | Telas, barra de progresso, numeração dos pilares (01 Aquisição, 02 Conversão, 03 Atendimento, 04 Retenção), cartões, resumo, gargalos por pilar, tabela de indicadores e botões "Editar dados"/"Corrigir". O motor não mudou: a ordem de desempate entre achados de mesma gravidade e mesmas oportunidades continua a original (Aquisição, Atendimento, Conversão, Retenção) |
| D. Privacidade | "Suas respostas ficam salvas neste navegador durante o preenchimento. Ao concluir, as informações são registradas no sistema da BRT Agência para gerar e armazenar seu diagnóstico." no rodapé, na tela inicial e no painel de Seu negócio (título do painel: "Como suas respostas são salvas") |
| Identidade visual | Cores da landing (tinta e dourado no lugar de azul e violeta; verde, âmbar e vermelho mantidos nos status), DM Serif Display nos títulos e Manrope no texto, botões pílula dourados, funil e gráficos em dourado, impressão clara em tons creme |
| Regra dos CTAs | Botões só com texto: setas e ícones removidos de Iniciar, Avançar, Voltar, Continuar, Ver resultado, Imprimir, Salvar em PDF, Reiniciar, Adicionar subperíodo e Completar etapa; setas laterais removidas das listas do plano e do resumo |
| Responsividade | Balões de ajuda ("i") só ocupam espaço quando abertos; antes causavam rolagem lateral entre 768 e 900 px (também na original). Cabeçalho do gráfico "Comparação entre etapas" alinhado (desalinhado na original) |
| Materiais | "Material recomendado" **oculto** até a aprovação dos novos nomes (`MOSTRAR_MATERIAIS = false` em `index.html`; os nomes continuam no motor, sem alteração) |

### Materiais recomendados · **aguardando aprovação**

As recomendações citam 10 materiais do antigo Método Conversão™ (em `MAT`, no início de
`motor.js`). Até a aprovação, eles não aparecem na devolutiva. Referências encontradas:

| Chave | Nome atual | Achados que o citam |
|---|---|---|
| `manual` | Manual de Atendimento Comercial | não atendidos, tempo, scripts, controle, distribuição, comparecimento, proposta |
| `scripts` | Biblioteca de Scripts | scripts |
| `scPrimeiro` | Biblioteca de Scripts — Primeiro contato | não atendidos, tempo, pararam de responder |
| `scInteresse` | Biblioteca de Scripts — Entendimento do interesse | qualificação, qualidade dos contatos |
| `scPrecos` | Biblioteca de Scripts — Preços e condições comerciais | agendamento, proposta, fechamento, objeções |
| `scObjecoes` | Biblioteca de Scripts — Objeções e dúvidas comerciais | fechamento, objeções |
| `scAgenda` | Biblioteca de Scripts — Agendamento e confirmação | agendamento, comparecimento, confirmação |
| `scFollow` | Biblioteca de Scripts — Follow-up | agendamento, fechamento, pararam de responder, tentativas, follow-up, retenção |
| `pilarAq` | Método Conversão™ — Pilar 01: Aquisição | qualificação, sem leads, origem, qualidade, clareza, canal único, custo por canal |
| `pilarRt` | Método Conversão™ — Pilar 04: Retenção | retenção, medição de retorno |

Também mencionam materiais: o subtítulo da seção "Gargalos identificados" ("…como corrigir e o
material recomendado") e os rótulos "Material recomendado". Trocar os nomes em `MAT` é uma mudança
no motor; depois da aprovação, ela será feita junto com a atualização dos testes de equivalência.

### Integração com o servidor

| Momento | O que acontece |
|---|---|
| Abrir `/ferramenta/` | O Worker valida a sessão (cookie HttpOnly). Sem sessão: volta ao cadastro. Com sessão: entrega a página com uma referência opaca do cadastro (`meta acar-ref`, hash que não revela o `lead_id`) |
| Durante o preenchimento | Respostas salvas no navegador (`localStorage`), **separadas por cadastro** pela referência opaca: outra pessoa no mesmo navegador começa do zero; a mesma pessoa reencontra o progresso |
| Sair da tela inicial | `POST /api/v2/evento` `{tipo:"inicio", diagnostico_id}`. Um início por tentativa (novo a cada "Reiniciar") |
| Chegar ao Resultado | Devolutiva exibida **na hora** (calculada no navegador). Em segundo plano: `POST /api/v2/resultado` com as respostas |
| No servidor | Identifica o lead **pela sessão**; valida cada campo (tipos, opções, tamanhos; campos desconhecidos são recusados); **recalcula** o diagnóstico com o mesmo motor; grava `resultados` (resumo + respostas completas) e o evento `conclusao`; copia para a planilha em segundo plano |
| Repetição | ID do resultado = hash(lead + respostas). Recarregar, clicar de novo, reiniciar e responder igual: nada novo. Respostas diferentes: novo resultado |
| Falhas | Google fora do ar: resultado salvo, cópia reenviada pelo agendamento. Rede ou servidor fora: envio fica pendente no navegador e é repetido (até 3 vezes e na próxima visita). Sessão vencida: aviso para confirmar os dados; depois do novo cadastro da mesma pessoa, o pendente é enviado |

**Resumo gravado** (coluna "Resumo (JSON)" da aba Resultados): `diagnostico_id`, negócio (nome,
segmento, período, moeda), situação dos 4 pilares na ordem ACAR, gargalo principal, 3 ações do plano
prioritário, todos os achados (id, pilar, gravidade, título), 15 indicadores e número de
inconsistências. **Respostas (JSON)**: todas as respostas da ferramenta.

Nenhuma rota devolve resultados; o visitante só envia os próprios. Nenhum dado pessoal (nome
da pessoa, e-mail, WhatsApp) passa pela ferramenta: o nome gravado é o do negócio, informado na
própria ferramenta.

Aviso exibido quando a sessão vence ao concluir (texto novo, **aguardando aprovação**):
"Para salvar este diagnóstico, confirme seus dados na página inicial. Suas respostas continuam
salvas neste navegador."

---

## Decisões técnicas aprovadas

### Acesso à ferramenta por cookie seguro
- Depois do cadastro confirmado, o servidor cria um **token aleatório** e o envia apenas
  num cookie com as proteções:
  `__Host-acar_acesso; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` (30 dias).
  Só no teste local (`npm run dev:local`, endereço `http://`): `acar_acesso_local; HttpOnly;
  SameSite=Lax; Path=/`, sem `Secure` (ver "Testar a jornada completa no navegador").
- **HttpOnly:** o JavaScript da página não consegue ler o token.
  **Secure:** só trafega em HTTPS. **Prefixo `__Host-`:** o cookie fica preso a este
  domínio exato. **SameSite=Lax:** não é enviado em requisições de outros sites
  (proteção contra CSRF), mas continua funcionando quando o visitante abre um link da
  ferramenta recebido por e-mail ou WhatsApp (com `Strict` esse link exigiria novo cadastro).
- O banco guarda só o **hash SHA-256** do token (tabela `acessos`), nunca o token. O acesso
  pode ser revogado a qualquer momento.
- Nada vai na URL: nem token, nem `lead_id`, nem dados pessoais.
- Como o token é aleatório e verificado no banco, **não é necessário** um segredo de
  assinatura (a variável `LEAD_TOKEN_SECRET`, citada no planejamento, deixou de existir).

### Cadastros sem mesclagem automática
| Situação | O que acontece |
|---|---|
| Mesmo `envio_id` (clique duplo, nova tentativa) | Devolve o mesmo cadastro, sem duplicar |
| Mesmo e-mail **e** mesmo WhatsApp de um cadastro existente | Mesma pessoa: reaproveita o `lead_id` e registra o evento `retorno` |
| Só o e-mail **ou** só o WhatsApp coincide | Cria um cadastro **novo** e registra o conflito em `lead_conflitos` para revisão. Pessoas diferentes nunca são associadas ao mesmo lead |

### WhatsApp internacional
- Seletor de país com Brasil pré-selecionado e suporte internacional.
- Validação no servidor com a biblioteca **libphonenumber-js** (base de numeração por
  país), gravando o número no formato internacional **E.164** (ex.: `+5511999998888`,
  `+351912345678`) e o país (`BR`, `PT`...).

### Banco D1 · tabelas (`migrations/0001_inicial.sql`)
| Tabela | Conteúdo |
|---|---|
| `leads` | Cadastro: nome, e-mail, WhatsApp E.164, país, consentimento (data e versão do texto), CTA e página de origem, UTMs |
| `lead_conflitos` | Coincidências parciais (mesmo e-mail ou mesmo WhatsApp) para revisão humana |
| `acessos` | Hash do token de acesso, validade, revogação e último uso |
| `eventos` | `cadastro`, `retorno`, `inicio`, `conclusao` |
| `resultados` | Resultado final (formato definido na auditoria da ferramenta) |

**Validações no próprio banco** (cada regra tem nome, para o erro dizer exatamente qual
foi violada), além da validação completa feita no servidor:

| Regra | O que exige |
|---|---|
| `whatsapp_tamanho` | 8 a 16 caracteres (`+` e 7 a 15 dígitos, padrão E.164) |
| `whatsapp_comeca_com_mais` | Começa com `+` |
| `whatsapp_primeiro_digito` | Primeiro dígito de 1 a 9 |
| `whatsapp_somente_digitos` | Depois do `+`, apenas algarismos 0–9 (recusa espaço, traço, parênteses, ponto, barra, letras, outro `+`, quebra de linha e algarismos Unicode) |
| `pais_iso2` | Duas letras maiúsculas (BR, PT...) |
| `email_tamanho`, `email_minusculas`, `email_sem_espaco`, `email_arroba`, `email_dominio` | E-mail normalizado e com estrutura mínima |
| `nome_formato` | 2 a 120 caracteres, sem espaços nas pontas |
| `lead_id_formato`, `envio_id_formato` | Formato UUID |
| `token_hash_formato` | 64 caracteres hexadecimais minúsculos (SHA-256) |
| `acesso_validade` | A expiração é posterior à criação |

Todas as datas são gravadas em UTC (ISO 8601). As colunas `sheets_copiado_em` controlam a
cópia para a planilha (Etapa 3). Ao excluir um lead, eventos, acessos, conflitos e
resultados dele são excluídos junto.

---

## Segurança e privacidade

- **Nenhum segredo no repositório.** Credenciais ficam só em
  *Workers & Pages → acar-diagnostico-v2 → Settings → Variables and Secrets*.
- Respostas da API sem cache e com cabeçalhos de segurança; logs só com códigos técnicos,
  nunca dados pessoais.
- Fase de testes sem indexação (`robots.txt`, `X-Robots-Tag` e `noindex` na landing).
- **Captura bloqueada por padrão** (`CAPTACAO_ATIVA`), até a política e o consentimento
  estarem definidos.

### Pendências legais (definir antes de ativar a captura em produção)
1. Responsável pelo tratamento: nome ou razão social e documento.
2. Canal de privacidade (e-mail para o titular exercer seus direitos).
3. Encarregado (DPO): se haverá e quem será.
4. Finalidades confirmadas (inclusive se haverá contato comercial e com qual consentimento).
5. Prazo de guarda de cadastros e resultados, e o que acontece depois.
6. Prestadores: Cloudflare (hospedagem e D1) e Google (planilha).
7. Transferência internacional de dados (servidores fora do Brasil; atendimento na Europa).
8. Cookie de acesso de 30 dias.
9. Texto exato do consentimento exibido no pop-up.

Recomenda-se revisão jurídica.

---

## Configuração no painel (Etapa 8 — **não executar antes da autorização**)

> **Atenção (21/12/2026):** o Worker `acar-diagnostico-v2` já está em uso com o banco de teste
> `acar-db-teste` e o domínio `acar.brtagencia.com.br` (ver `GUIA-AMBIENTE-TESTE.md`). O roteiro abaixo
> é para uma futura produção separada, com o banco `acar-db`. Antes de seguir, a produção precisa de
> **outro nome de Worker** em `env.producao` (hoje também `acar-diagnostico-v2`); senão, publicar com
> `--env producao` substituiria o Worker em uso. Nada disto foi executado.

Tudo pode ser feito pelo navegador.

1. **GitHub:** criar o repositório `acar-diagnostico-v2` e enviar os arquivos deste projeto
   para a **raiz** (sem `node_modules`, `.wrangler` ou `.dev.vars`).
2. **Banco D1:** *Storage & Databases → D1 → Create* → nome `acar-db`. Copiar o
   **Database ID** e colocá-lo em `wrangler.jsonc`, **dentro de `env.producao`**, no lugar de
   `PREENCHER-DEPOIS-DE-CRIAR-O-BANCO-acar-db`. A produção é publicada só com
   `npx wrangler deploy --env producao` (a configuração principal, sem `--env`, é a de teste).
3. **Tabelas (migrações, sempre em ordem numérica):** no console do banco `acar-db`
   (*D1 → acar-db → Console*), colar e executar o conteúdo de **cada** arquivo da pasta
   `migrations/`, **um de cada vez, nesta ordem**:
   1. `migrations/0001_inicial.sql`
   2. `migrations/0002_pessoa_unica.sql`
   3. `migrations/0003_sincronizacao.sql`
   4. `migrations/0004_diagnostico.sql`

   Cuidados:
   - **A ordem importa:** a 0002 cria índices sobre as tabelas da 0001 e remove um índice
     criado por ela; a 0003 acrescenta colunas às tabelas da 0001; a 0004 cria índices sobre a tabela
     de eventos. Executar fora de ordem falha.
   - **Cada arquivo só uma vez.** Repetir um arquivo já executado gera erro ("already exists").
   - Migrações futuras (0005 em diante) seguem a mesma regra: sempre a próxima da sequência.
   - Conferência: `SELECT name FROM sqlite_master WHERE type IN ('table','index') ORDER BY name;`
     deve listar, entre outros, `idx_leads_pessoa` e `idx_eventos_retorno_envio` (da 0002)
     as tabelas `sync_execucoes` e `sync_trava` (da 0003) e os índices
     `idx_eventos_inicio_diagnostico` e `idx_eventos_conclusao_resultado` (da 0004).
   - **Alternativa equivalente** (linha de comando): `npx wrangler d1 migrations apply acar-db --remote --env producao`
     aplica todas as migrações pendentes em ordem e registra quais já rodaram.
     **Não misturar os dois métodos:** o console não registra as migrações executadas, e o
     comando tentaria executá-las de novo.
4. **Worker:** *Workers & Pages → Create → Import a repository* → `acar-diagnostico-v2`.
   Nome do Worker: o nome novo definido em `env.producao` (ver o aviso acima). Comando de deploy:
   `npx wrangler deploy --env producao`.
5. **Variável:** `CAPTACAO_ATIVA` = `false` (manter assim até as pendências legais).
6. **Google Sheets:** criar uma planilha nova e uma conta de serviço nova e exclusiva do
   ACAR; compartilhar a planilha como Editor com o e-mail da conta de serviço; cadastrar os
   secrets `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` e `GOOGLE_SHEET_ID`
   (*Worker → Settings → Variables and Secrets*, tipo **Secret**). Não cadastrar
   `GOOGLE_ENDPOINT_TESTE`. Em `env.producao` o agendamento está **desligado** (`"crons": []`,
   decisão de 19/12/2026); ligá-lo exige alterar o `wrangler.jsonc`, com autorização. No Worker em uso
   (`acar-diagnostico-v2` + `acar-db-teste`) o reenvio de 10 minutos está ligado.
7. **Proteção (com domínio próprio):** regra de limite de requisições para `/api/v2/*`.

---

## Testes locais (sem conta e sem publicar nada)

Requisitos: **Node.js 22.19 ou superior** (exigência do wrangler 4.175.0) e, para as baterias
das Etapas 4 e 5, o **Google Chrome** instalado (o teste usa o Chrome do computador por meio do
`playwright-core`, que não baixa navegador; para outro executável, defina `CHROME_PATH`).

```bash
npm ci                         # instala exatamente as versões do package-lock.json
npm run verificar              # roda as sete baterias (configuração + seis de funcionamento)
npm run verificar:base         # só a Etapa 1 (banco, roteador, exposição)
npm run verificar:cadastro     # só a Etapa 2 (cadastro, sessão, acesso)
npm run verificar:sheets       # só a Etapa 3 (cópia para o Google Sheets)
npm run verificar:landing      # só a Etapa 4 (landing e pop-up, no Chrome)
npm run verificar:ferramenta   # só a Etapa 5 (ferramenta, no Chrome)
npm run verificar:jornada      # jornada local de ponta a ponta com dev:local (Chrome, pelo IP do computador)
npm run verificar:config       # configuração de publicação: simula o build do Cloudflare (--dry-run) e as migrações
npm run publicar:teste:simulacao  # simulação do deploy de teste (nada é enviado)
npm run gerar:motor            # regenera src/lib/motor-acar.js depois de mudar motor.js
```

As baterias usam bancos D1 **locais e descartáveis** (`.wrangler/verificacao*/`) e
iniciam o Worker localmente.

**Etapa 1 · `verificar-base.mjs`**

| Grupo | Testes | O que prova |
|---|---|---|
| A. Migração | 2 | As migrações são aplicadas e criam as 7 tabelas |
| B. Banco | 52 | Cada regra aceita o que deve e recusa o que deve, **pela regra exata** |
| C. Worker e roteador | 15 | O Worker compila e inicia; rotas, métodos, 404 e bloqueio de `/ferramenta/` sem sessão |
| D. Exposição | 22 | Arquivos internos e credenciais respondem 404, sem nenhum conteúdo |
| E. Segurança | 5 | Cabeçalhos de segurança, ausência de cache e landing idêntica ao arquivo |

**Etapa 2 · `verificar-cadastro.mjs`**

| Grupo | Testes | O que prova |
|---|---|---|
| F. Trava | 6 | Com `CAPTACAO_ATIVA` desligada nenhum cadastro é aceito nem gravado |
| G. Proteções | 12 | Origem, formato, tamanho, JSON e proteções contra robôs |
| H. Validação | 28 | Cada dado inválido é recusado com a mensagem do campo certo |
| I. Cadastro | 22 | O que é gravado: normalização, E.164 de 9 países, consentimento, origem, cookie seguro, hash do token |
| J. Sessão | 15 | Sessão válida, ausente, inválida, vencida e revogada; acesso à `/ferramenta/` |
| K. Duplicidade | 14 | Repetição, envio conflitante, retorno e conflitos sem mesclar pessoas |
| L. Simultâneos | 3 | 10 envios idênticos e 5 envios da mesma pessoa ao mesmo tempo |
| M. Privacidade | 3 | Respostas e logs sem dados pessoais nem token |

**Etapa 3 · `verificar-sheets.mjs`**

O Google é substituído por um **Google falso** no próprio computador (`127.0.0.1`), que se
comporta como a API real: confere a assinatura do JWT com a chave pública, cria abas, lê e
acrescenta linhas, e simula falhas sob comando. A chave RSA é gerada na hora, só para o
teste. Nenhuma conta, planilha ou credencial real é usada.

| Grupo | Testes | O que prova |
|---|---|---|
| N. Sem Google | 7 | Sem os secrets, o cadastro funciona e nenhuma chamada ao Google é feita |
| O. Primeira cópia | 19 | Abas e cabeçalhos criados; conteúdo de cada coluna; modo RAW; JWT RS256 com escopo restrito; token reaproveitado |
| P. Falhas | 15 | Google fora do ar, confirmação perdida, lentidão, credencial recusada e cabeçalho alterado: cadastro aceito, D1 intacto, status registrado, reenvio sem duplicar |
| Q. Trava | 7 | Uma rodada por vez, trava vencida retomada e 8 cadastros simultâneos sem linha duplicada |
| R. Resultados | 3 | A aba Resultados recebe o que estiver no D1, sem duplicar |
| S. Integridade | 13 | Planilha espelha o D1, logs sem dados pessoais nem chave, endereço de teste restrito ao computador, cron de 10 min, nada do projeto antigo |

**Etapa 4 · `verificar-landing.mjs`** (Chrome real, sem janela; Google falso como na Etapa 3)

| Grupo | Testes | O que prova |
|---|---|---|
| T. Preservação | 10 | index.html = versão aprovada + 2 linhas; mesma copy, mesmas 11 seções, mesmos 10 botões; estilo calculado de 841 elementos idêntico ao original; mesma altura; CSS do pop-up isolado; nada externo no script |
| U. Arquivos | 4 | Worker serve cadastro.js, cadastro.css e a landing, com cabeçalhos de segurança |
| V. Pop-up | 20 | Os 10 botões abrem o pop-up; campos, rótulos, foco, Esc, Fechar, clique fora, botão só com texto, validações no navegador |
| W. Captação desligada | 5 | Aviso claro, nada gravado, nenhum cookie |
| X. Cadastro | 30 | Erros do servidor no campo certo; cadastro gravado no D1 e copiado para a planilha; cookie seguro; redirecionamento; volta sem preencher de novo; mesma pessoa em outro navegador; Google fora do ar; falha de rede e nova tentativa; logs limpos |
| Y. Simulador | 7 | Simulador calcula sem chamar o servidor, não é afetado pelo pop-up e funciona com o servidor fora do ar |
| Z. Responsivo | 15 | 320, 375, 390, 768 e 1440 px: pop-up dentro da tela, sem rolagem lateral, fonte ≥ 16 px, toque ≥ 44 px, botão alcançável |
| P. Fora do servidor | 6 | Com o `index.html` aberto direto e servido numa subpasta: `cadastro.css` e `cadastro.js` encontrados, os 10 botões abrem o pop-up, nenhum aviso antigo de `CONFIG.diagnosticoUrl` |

As capturas de tela do pop-up em cada largura ficam em `.wrangler/capturas-landing/`.

**Etapa 5 · `verificar-ferramenta.mjs`** (Chrome real, sem janela; ferramenta original aberta no
mesmo navegador para comparação; Google falso; 8 cenários em `scripts/fixtures-diagnostico.mjs`)

| Grupo | Testes | O que prova |
|---|---|---|
| A. Código | 6 | Original guardada intacta; `motor.js` idêntico ao original linha a linha (461 linhas); motor do servidor gerado do mesmo arquivo; landing intacta; integração sem endereços externos nem leitura de cookies |
| B. Equivalência | 65 | Nos 8 cenários: os ~50 indicadores, o diagnóstico completo (achados, gravidade, causas, recomendações, ordem), a situação dos pilares, cada seção da devolutiva, os painéis de cálculo ao vivo e os botões "Corrigir" iguais aos da original. As 5 telas de preenchimento com as mesmas perguntas, opções e exemplos. Ordem ACAR na barra de progresso, na tela inicial e na tabela. Cobertura: os 19 tipos de achado |
| C. Servidor | 16 | O resultado recalculado no servidor é igual ao do navegador (indicadores, achados, pilares e plano) |
| D. Jornada | 13 | Landing → pop-up → ferramenta → preenchimento real campo a campo → devolutiva na hora; início, conclusão e resultado no D1 associados ao cadastro; planilha (Resultados e Eventos) |
| E. Duplicidade | 6 | Recarregar, reabrir, envios simultâneos e reiniciar com as mesmas respostas não duplicam; respostas alteradas geram novo resultado |
| F. Segurança | 31 | Bloqueio sem sessão (página, scripts e APIs); cookie falsificado; 13 tipos de envio inválido recusados (inclusive `lead_id` enviado pelo navegador); outra origem; nenhuma rota de leitura; token fora do JavaScript; isolamento do progresso entre pessoas no mesmo navegador; sem erros de JavaScript; logs limpos |
| G. Falhas | 7 | Google fora do ar; sem conexão (envio pendente e concluído na visita seguinte); sessão vencida (aviso, volta ao cadastro, envio pendente salvo no cadastro certo) |
| H. Identidade | 8 | Nenhuma marca ou afirmação de privacidade antiga; marca ACAR em topo, título, rodapé, relatório e impressão; texto de privacidade aprovado; materiais ocultos; nenhuma cor azul/violeta; botões só com texto; fontes, fundo e botões da landing |
| I. Responsivo | 12 | 320, 375, 390, 768, 820 e 1440 px: as 7 telas sem rolagem lateral e botões com área de toque ≥ 44 px |

As capturas de tela da ferramenta ficam em `.wrangler/capturas-ferramenta/`.

Resultado na Etapa 5 (instalação limpa, `npm run verificar`): **518 aprovados · 0 reprovados**
(Etapa 1: 96 · Etapa 2: 103 · Etapa 3: 64 · Etapa 4: 91 · Etapa 5: 164).

**Jornada local · `verificar-jornada.mjs`** (comando `dev:local` real; Chrome pelo IP do computador e por `localhost`)

| Grupo | Testes | O que prova |
|---|---|---|
| K. Cookie | 8 | Produção (HTTPS) sempre `__Host-acar_acesso` com `Secure`; modo local só com `AMBIENTE_LOCAL="true"` e `http://`; cada modo lê só o próprio cookie |
| L. dev:local | 5 | O comando cria as tabelas e liga captação e modo local apenas no teste local; o Worker publicado e `npm run dev` não mudam |
| M. Jornada | 22 | Nos dois endereços: os 10 botões abrem o pop-up; cadastro 200; lead e sessão no D1; cookie aceito; redirecionamento; sessão validada; página, motor e integração carregados; diagnóstico iniciado e concluído com resultado no D1 |
| N. Acesso | 14 | Com acesso, os 10 botões vão direto à ferramenta sem novo cadastro; sem sessão, página e scripts bloqueados (303) e volta à landing com o pop-up aberto; cookie inválido apagado |
| O. Sem erros | 2 | Nenhum erro de JavaScript, de console ou requisição com falha; logs sem dados pessoais |

**Configuração · `verificar-config.mjs`** (17 testes): simula com `--dry-run`, e com as variáveis do
Workers Builds, o comando do painel `npx wrangler deploy --env teste` (Worker `acar-diagnostico-v2`,
banco `acar-db-teste`, reenvio a cada 10 min, sem aviso de nome); confirma que o deploy sem `--env` e o
`npx wrangler versions upload` também usam só o `acar-db-teste`, que `--env producao` usa `acar-db` (ID
provisório, sem agendamento), que todos os arquivos de `public/` entram no pacote e que as 4 migrações
sobem em ordem num D1 vazio (ver `GUIA-AMBIENTE-TESTE.md`).

Contra o código anterior à correção, esta bateria reprova: cookie descartado pelo navegador,
`/ferramenta/` respondendo 303 e o visitante voltando à landing.

### Testar a jornada completa no navegador (landing → cadastro → ferramenta)

```bash
npm run dev:local                    # http://localhost:8787
npm run dev:local -- --ip 0.0.0.0    # também pelo IP do computador (ex.: celular na mesma rede)
```

`dev:local` cria as tabelas no banco D1 local e sobe o Worker com duas variáveis **só deste
teste local**: `CAPTACAO_ATIVA=true` (libera o cadastro) e `AMBIENTE_LOCAL=true` (cookie de
acesso que funciona em `http://`). Os dados ficam em `.wrangler/` no seu computador; nada é
publicado e a planilha não é usada (sem secrets do Google, a cópia fica desligada).

Por que existe: o cookie de acesso de produção (`__Host-acar_acesso`) exige HTTPS (`Secure`).
Em `http://`, o navegador o descarta: pelo IP do computador, no celular e no Safari (mesmo em
`localhost`), o cadastro era gravado mas a sessão nunca chegava ao navegador, e `/ferramenta/`
devolvia o visitante à landing. Com `AMBIENTE_LOCAL=true` **e** endereço `http://`, o Worker usa
o cookie `acar_acesso_local` (HttpOnly, SameSite=Lax, sem Secure). Em HTTPS, sempre vale a regra
de produção, e o Worker publicado não tem essa variável.

`npm run dev` (sem `:local`) continua igual: captação desligada, o pop-up responde "O cadastro
ainda não está disponível". Outros comandos:

```bash
npm run db:migrar:local      # cria as tabelas num banco D1 local (.wrangler/)
npm run dev                  # http://localhost:8787, captação desligada
```

Para testar outras variáveis localmente, copie `.dev.vars.example` para `.dev.vars`.

Observação: `npm ls` mostra três pacotes como *extraneous* (`tslib`, `@emnapi/runtime`,
`@img/sharp-wasm32`). São dependências **opcionais de desenvolvimento** do próprio wrangler
(alternativa em WebAssembly da biblioteca de imagens que ele usa internamente). Não fazem
parte do Worker publicado e não exigem ação. `npm audit`: 0 vulnerabilidades.
