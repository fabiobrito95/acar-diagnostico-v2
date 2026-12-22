# Ambiente em uso no Cloudflare · Diagnóstico ACAR™

Este guia descreve a infraestrutura **que já existe** e como mantê-la. Atualizado em 21/12/2026
com as informações que você passou (19/12 e 21/12). Nada aqui cria Worker, banco ou domínio novo.

## Estado atual

| Item | Situação |
|---|---|
| Repositório | `fabiobrito95/acar-diagnostico-v2` (privado) |
| Worker | **`acar-diagnostico-v2`** (não existe `acar-diagnostico-v2-teste`) |
| Banco D1 ligado ao Worker | **`acar-db-teste`** · ID `e558e7ba-6978-4147-94b9-bbd7e4910907` |
| Domínio | `acar.brtagencia.com.br`, ligado diretamente ao Worker |
| Comando de deploy no painel | `npx wrangler deploy --env teste` |
| Migrações 0001 a 0004 | Aplicadas pelo Console do `acar-db-teste` (19/12) |
| Reenvio ao Google Sheets | A cada 10 minutos (`*/10 * * * *`), ligado em 19/12 |
| Banco `acar-db` (produção futura) | **Não existe.** `env.producao` tem ID provisório: publicar com `--env producao` é recusado (erro 10021) |

### Como o `wrangler.jsonc` está organizado
- A **configuração principal** (usada sem `--env`) e o **`env.teste`** são idênticos: Worker
  `acar-diagnostico-v2`, banco `acar-db-teste`, reenvio a cada 10 minutos. Qualquer comando com ou
  sem `--env teste` (inclusive `npx wrangler versions upload`) usa só o `acar-db-teste`.
- O **`env.producao`** usa o banco `acar-db` (ID provisório, sem agendamento) e, por enquanto,
  também o nome `acar-diagnostico-v2`. **Antes de criar uma produção separada, ela precisa de outro
  nome de Worker**; senão, `--env producao` substituiria o Worker em uso.
- O agendamento (`triggers`) é herdado da configuração principal: por isso o `env.producao` declara
  `"crons": []` explicitamente.
- `keep_vars: true`: as variáveis criadas no painel continuam depois de cada deploy.

## Variáveis e secrets do Worker `acar-diagnostico-v2`

*Workers & Pages → `acar-diagnostico-v2` → Settings → Variables and Secrets* (nunca em
*Settings → Build*, que só vale durante o build):

| Nome | Tipo | Para quê |
|---|---|---|
| `CAPTACAO_ATIVA` | Text | `true` libera o cadastro; qualquer outro valor (ou ausente) responde "O cadastro ainda não está disponível" |
| `ADMIN_SENHA` | Secret | Senha da área `/admin` (mínimo 20 caracteres; sem ela a área fica desativada) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Secret | `client_email` da conta de serviço `acar-planilha` |
| `GOOGLE_PRIVATE_KEY` | Secret | `private_key` da mesma conta (de `-----BEGIN` a `END-----`) |
| `GOOGLE_SHEET_ID` | Secret | ID (ou URL) da planilha compartilhada como Editor com a conta de serviço |

Não cadastrar `GOOGLE_ENDPOINT_TESTE` (só para testes automáticos locais).

## Migrações futuras (0005 em diante)

As quatro primeiras foram aplicadas pelo **Console** do D1. Continue pelo mesmo método: uma
migração por vez, em ordem, cada uma uma única vez. Não misture com
`npx wrangler d1 migrations apply`, que tentaria rodar de novo as já aplicadas.

## Conferências no Console do `acar-db-teste`

Sem dados pessoais:
```sql
SELECT (SELECT count(*) FROM leads) AS leads, (SELECT max(criado_em) FROM leads) AS ultimo_cadastro,
       (SELECT count(*) FROM resultados) AS diagnosticos;
SELECT id, iniciado_em, origem, status, erro, cadastros, eventos, resultados
FROM sync_execucoes ORDER BY id DESC LIMIT 5;
```
Os dados completos dos cadastros ficam na área administrativa: `https://acar.brtagencia.com.br/admin`.

## Como desligar
- **Parar o cadastro:** `CAPTACAO_ATIVA` = `false` (ou apagar a variável) no Worker.
- **Parar a cópia para a planilha:** apagar um dos três secrets do Google (o D1 continua gravando).

Nenhuma dessas ações apaga dados.
