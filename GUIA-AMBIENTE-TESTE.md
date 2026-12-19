# Ambiente de testes no Cloudflare · Diagnóstico ACAR™

Guia para colocar o `acar-diagnostico-v2` num endereço `workers.dev` **exclusivo para testes**,
isolado da produção e do projeto antigo. **Nada deste guia foi executado.** Cada passo que cria
algo na sua conta precisa da sua autorização (seção 2).

## Estado atual (18/12/2026)

| Item | Situação |
|---|---|
| Repositório privado `fabiobrito95/acar-diagnostico-v2` | Criado por você (A1) |
| Banco `acar-db-teste` | Criado por você (A2) · ID `e558e7ba-6978-4147-94b9-bbd7e4910907` já está no `wrangler.jsonc`, em `env.teste` |
| Migrações no `acar-db-teste` | Executar no Console, se ainda não foram executadas (Passo 2.3) |
| Worker `acar-diagnostico-v2-teste` | Configurado no painel com `npx wrangler deploy --env teste` (A3) |
| `CAPTACAO_ATIVA` | **Não configurada** (A4 não autorizada): o cadastro responde "ainda não está disponível" |

---

## 1. O que será criado

| # | Onde | O quê | Nome |
|---|---|---|---|
| 1 | GitHub | Repositório **privado** novo com o projeto (42 arquivos, sem credenciais) | `acar-diagnostico-v2` |
| 2 | Cloudflare › D1 | Banco **exclusivo de testes** | `acar-db-teste` |
| 3 | Cloudflare › D1 › Console | As 4 tabelas/índices do projeto (migrações 0001 a 0004, nesta ordem) | — |
| 4 | Cloudflare › Workers | Worker **de testes**, ligado ao repositório, publicado com `--env teste` | `acar-diagnostico-v2-teste` |
| 5 | Worker de testes › Variáveis | `CAPTACAO_ATIVA = true` (libera o cadastro **só neste Worker**) | — |

Endereço final: `https://acar-diagnostico-v2-teste.<seu-subdomínio>.workers.dev`

**Não será criado nem alterado:**
- o Worker de produção `acar-diagnostico-v2` e o banco `acar-db`;
- o Worker antigo `acar-landing-page`, o repositório `fabiobrito95/acar-landing-page` e o domínio `fabiosbrito.com`;
- a planilha, a conta de serviço e os secrets do Google, em qualquer projeto. O ambiente de testes não usa o Sheets e não tem agendamento;
- o domínio próprio e as rotas.

**Já preparado no projeto** (somente local, verificado):
- `wrangler.jsonc` ganhou o ambiente `teste`, com Worker e banco próprios e sem agendamento. A parte de produção não mudou;
- a simulação de publicação (`--dry-run`, que não envia nada) confirmou `env.DB → acar-db-teste` no teste e `env.DB → acar-db` na produção;
- o ambiente `teste`, rodando localmente em **HTTPS** e com o cookie seguro de produção, passou pela jornada landing → pop-up → cadastro → D1 → sessão → `/ferramenta/` → início do diagnóstico.

A landing (`index.html`, `cadastro.js`, `cadastro.css`) e o motor da ferramenta não foram alterados.

---

## 2. Autorizações necessárias

| | Pedido | Efeito |
|---|---|---|
| **A1** | Criar o repositório privado `acar-diagnostico-v2` e enviar o projeto | Os arquivos ficam no GitHub (privado) |
| **A2** | Criar o banco `acar-db-teste` e rodar as migrações | Banco vazio com a estrutura do projeto |
| **A3** | Criar o Worker `acar-diagnostico-v2-teste` (é uma **publicação**, no endereço `workers.dev`) | A landing e a ferramenta ficam acessíveis nesse endereço |
| **A4** | Ligar `CAPTACAO_ATIVA=true` **só no Worker de testes** | O cadastro passa a gravar no banco de testes |

Sobre a **A4**: a política de privacidade e o consentimento definitivo ainda estão pendentes.
Recomendo usar o endereço de testes **só com dados de teste**, sem divulgá-lo. As páginas já
vão com "não indexar" (`X-Robots-Tag` e `robots.txt`).

---

## 3. Passo a passo (só pelo navegador), depois das autorizações

### Passo 1 · GitHub (A1)
1. Em github.com: **New repository** › nome `acar-diagnostico-v2` › **Private** › sem README › **Create**.
2. Envio dos arquivos, por um destes caminhos:
   - **eu envio**: você me autoriza a acessar esse repositório e eu faço o envio; ou
   - **você envia**: em *uploading an existing file*, arraste o conteúdo da pasta do projeto
     (sem `node_modules`, `.wrangler` e `.dev.vars`, que não existem na cópia entregue).

### Passo 2 · Banco D1 de testes (A2)
1. Cloudflare › **Storage & Databases** › **D1 SQL Database** › **Create** › nome `acar-db-teste` › **Create**.
2. ~~Copie o **Database ID** e me envie.~~ **Feito:** o ID `e558e7ba-6978-4147-94b9-bbd7e4910907`
   já está no `wrangler.jsonc` (bloco `env.teste`). Basta substituir o arquivo no repositório.
3. Em `acar-db-teste` › **Console**, cole e execute **um arquivo por vez, nesta ordem**, cada um uma única vez:
   1. `migrations/0001_inicial.sql`
   2. `migrations/0002_pessoa_unica.sql`
   3. `migrations/0003_sincronizacao.sql`
   4. `migrations/0004_diagnostico.sql`
4. Conferência no Console:
   `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;`
   deve listar `acessos`, `eventos`, `lead_conflitos`, `leads`, `resultados`, `sync_execucoes` e `sync_trava`.

### Passo 3 · Worker de testes (A3)
1. Cloudflare › **Workers & Pages** › **Create** › **Import a repository** › `acar-diagnostico-v2`.
2. **Project name:** `acar-diagnostico-v2-teste`. Precisa ser exatamente esse, o mesmo do `wrangler.jsonc`.
3. **Deploy command:** `npx wrangler deploy --env teste`. Esse comando publica **somente** o ambiente de testes.
   - **Erro 10021 corrigido (18/12/2026):** "env.DB (acar-db): binding DB of type d1 must have a valid
     database_id" acontecia quando o build rodava **sem** `--env teste` (comando de deploy sem o
     `--env`, ou o comando padrão de outros ramos, `npx wrangler versions upload`): a configuração
     principal era a de produção. Agora a configuração principal do `wrangler.jsonc` **é a de teste**
     (Worker `acar-diagnostico-v2-teste`, banco `acar-db-teste`); a produção ficou em `env.producao`
     e só é usada com `--env producao`. Qualquer comando, com ou sem `--env teste`, usa só o banco de
     teste. Verificado em simulação (`npm run verificar:config`).
   - A variável de build `CLOUDFLARE_ENV` = `teste` deixou de ser necessária (pode ficar, não atrapalha).
   - **Builds for non-production branches:** deixe desativado, ou use `npx wrangler versions upload --env teste`.
4. **Build command:** em branco. **Root directory:** `/`.
5. **Deploy**. O endereço `workers.dev` aparece no Worker.

### Passo 4 · Liberar o cadastro só no teste (A4)
Worker `acar-diagnostico-v2-teste` › **Settings** › **Variables and Secrets** › **Add**:
- Tipo **Text** · Nome `CAPTACAO_ATIVA` · Valor `true` › **Deploy**.

Antes deste passo, o pop-up abre, mas responde "O cadastro ainda não está disponível". Isso é
esperado, e é a forma de conferir que a trava funciona.

### Passo 5 · Teste da jornada
Abra `https://acar-diagnostico-v2-teste.<seu-subdomínio>.workers.dev` e percorra a jornada:
botão → pop-up → cadastro → ferramenta → diagnóstico → devolutiva.

Para conferir no Console do `acar-db-teste`:
```sql
SELECT email, whatsapp_e164, criado_em FROM leads ORDER BY criado_em DESC LIMIT 5;
SELECT lead_id, expira_em FROM acessos ORDER BY criado_em DESC LIMIT 5;
SELECT lead_id, tipo, detalhe, criado_em FROM eventos ORDER BY id DESC LIMIT 10;
SELECT id, lead_id, criado_em FROM resultados ORDER BY criado_em DESC LIMIT 5;
```

---

## 4. Como desligar ou desfazer
- **Parar o cadastro:** mude `CAPTACAO_ATIVA` para `false`, ou apague a variável, no Worker de testes.
- **Tirar do ar:** Worker `acar-diagnostico-v2-teste` › **Settings** › **Delete**.
- **Apagar os dados:** D1 › `acar-db-teste` › **Delete**.

Nenhuma dessas ações afeta a produção nem o projeto antigo.
