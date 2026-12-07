# Transferência para a titularidade da Geane

## Ponto de partida em 7 de dezembro de 2026

| Recurso | Identificação de origem |
|---|---|
| Site | https://clinica-geane.vercel.app |
| Projeto Vercel | clinica-geane · prj_ndMibfMOSQTr9ivAyn04iXXQHYNx · equipe aa (aa-fe15) |
| Publicação conferida | dpl_FYzmMrSuzeGXcV9q8iaX1AtHYT68 |
| Banco Supabase | clinica-geane-crm · epqfvkztkkvolkygoktc · organização Mesa Clara · São Paulo |
| Base de aplicação | PostgreSQL 17 · schema geane_sheet · 36 tabelas e 49 rotinas |
| Backup | Vercel Blob privado · 94 objetos visíveis na consulta de entrega · última cópia concluída em 07/12 às 03h35 de Brasília |
| Git | O projeto da Vercel estava sem integração Git. A entrega fornece um repositório local com a branch main e a tag producao-2026-12-07. |

## Contas e coordenação

1. Geane cria ou autentica as próprias contas. Use e-mail, segundo fator e recuperação sob controle dela. Crie o GitHub privado, a organização Supabase e a equipe Vercel. Registre os links. A seleção do plano e eventual cobrança cabem à Geane.
2. Na pasta clonada, depois de criar um repositório privado vazio, rode `git remote add origin URL_PRIVADA_DO_REPOSITORIO`, `git push -u origin main` e `git push origin producao-2026-12-07`. Verifique no painel se a Geane é proprietária e se a visibilidade é privada. Se a IA tiver GitHub CLI autenticado no perfil dela, pode criar e enviar com `gh repo create clinica-geane-crm --private --source=. --remote=origin --push` e depois enviar a tag.
3. Convide a conta que opera a origem para os destinos com os papéis exigidos pelos provedores. Na Supabase, a mesma conta que executa a transferência deve ser Owner na origem e membro elegível na organização de destino. Na Vercel, confira se a equipe de destino aparece no seletor de transferência. Se a IA não tiver a sessão de origem, Willian inicia a transferência com os IDs fornecidos pela Geane. Os convites e transferências se limitam aos recursos deste CRM. [Supabase](https://supabase.com/docs/guides/platform/project-transfer/requirements) · [Vercel](https://vercel.com/docs/projects/transferring-projects)

## Registrar a situação antes da transferência

Guarde no cofre da Geane as credenciais que ela precisará administrar. Em particular, preserve o valor exato de BACKUP_ENCRYPTION_KEY, usado também para os arquivos antigos. O pacote da IA não contém os segredos. Compare nomes, ambientes e vínculos no painel Vercel. Em 07/12 constavam DATABASE_URL, SESSION_SECRET, APP_PASSWORD_HASH, BACKUP_ENCRYPTION_KEY, CRON_SECRET, BLOB_STORE_ID, BLOB_WEBHOOK_PUBLIC_KEY, PATIENT_DELETION_KEY_HASH, GOOGLE_GENERATIVE_AI_API_KEY e GOOGLE_GENERATIVE_AI_MODEL. Verifique a identidade OIDC/permissões do Blob após a transferência. O código também aceita BLOB_READ_WRITE_TOKEN, se o método escolhido utilizar token. A chave do provedor de IA tem conta, quotas e faturamento próprios. Confirme a titularidade ou substitua por uma chave da Geane e valide a geração. Preserve o segredo de sessão e demais configurações vigentes durante a troca.

Com DATABASE_URL e BACKUP_ENCRYPTION_KEY injetados no terminal seguro por um cofre, rode a partir da raiz:

```sh
node scripts/deployment-data-guard.mjs prepare --deployment ID_PUBLICADO_NESSE_MOMENTO
```

O comando lê a base e a cópia criptografada da aplicação, confere a identidade e grava um manifesto e uma cópia em `private/deployment-guards/` na máquina do operador. Guarde essa pasta para a conferência posterior. Anote o ID do Blob, a última cópia válida e a contagem de objetos em Storage. Confirme a URL principal e eventuais domínios próprios no painel. Registre integrações, variáveis exclusivas da equipe e os custos informados antes de confirmar.

## Transferir e testar

1. No projeto existente da Supabase, abra Settings → General → Transfer Project e escolha a organização da Geane. Faça a transferência nativa. A operação deve conservar a referência epqfvkztkkvolkygoktc. Se algum pré-requisito bloquear a transferência, resolva-o com o proprietário e mantenha a origem ativa. [Transferência de titularidade](https://supabase.com/docs/guides/platform/project-transfer/transfer-ownership)
2. No projeto existente da Vercel, abra Settings → General → Transfer Project. Confira a equipe, o endereço publicado, as variáveis e o resumo da transferência. Confira separadamente o Vercel Blob em Storage → loja privada → Settings → Transfer Store. Siga a ordem de desvinculação e reconexão solicitada pelo painel e volte a associar a loja original ao projeto na equipe de destino. Preserve o catálogo antigo. Verifique integrações que precisam ser adicionadas novamente. [Projeto](https://vercel.com/docs/projects/transferring-projects) · [Storage](https://vercel.com/docs/storage)
3. Confira Node 24.x, framework Other, saída public, sem etapa de build, função em gru1 e cron diário às 06h00 UTC. Conecte o repositório privado e selecione main como branch de produção. A conexão Git pode iniciar um deploy. Use a conferência de dados também nesse deploy. Para prévias com gravação, use um projeto de homologação isolado e um armazenamento separado. A origem tinha variáveis compartilhadas entre production e preview. Antes de habilitar deploys de PR, revise esses escopos e a execução do cron.
4. Guarde o ID da versão servida pelo domínio e rode, na mesma pasta de trabalho:

```sh
node scripts/deployment-data-guard.mjs verify CAMINHO_DO_MANIFESTO --deployment ID_PUBLICADO_APOS_A_TRANSFERENCIA
```

A conferência distingue registros removidos de novas inclusões e edições concorrentes. Se falhar, preserve a base atual e investigue o relatório. Caso a publicação precise ser desfeita, reverta apenas o código. Faça leituras pela aplicação publicada de Meu dia, Agenda, Pacientes, Relacionamento, ficha, financeiro e documentos. Confira que os vínculos correspondem aos registros da origem e que a nova conta consegue ler e autenticar um backup antigo. Confirme a próxima execução diária e o acesso da Geane ao histórico. A preferência da clínica é manter a exclusão automática de backups desativada.
5. Entregue os links, a titularidade de cada recurso, a evidência de integridade e a última execução confirmada do backup. Somente depois de a Geane testar seus acessos, reveja com ela os acessos temporários do Willian.

## Esquema de desenvolvimento e cópia de segurança

Para um banco PostgreSQL 17 **novo, vazio e isolado**, o papel `geane_backend` deve existir. Como proprietário desse banco, aplique com psql 17.12 ou compatível, com ON_ERROR_STOP, primeiro `database/geane_sheet.sql` e depois `database/02-acesso.sql`. O primeiro arquivo veio do pg_dump da base ativa. O segundo reproduz pelo catálogo PostgreSQL a estrutura das três tabelas técnicas de acesso, cujo conteúdo o papel da aplicação não pode ler. Ambos foram instalados em um banco local vazio e a quantidade de tabelas e rotinas foi conferida com a origem. Os arquivos não contêm linhas de pacientes. A transferência nativa leva as tabelas existentes com os dados e permissões vigentes.

Willian tem uma cópia criptografada verificada da aplicação em uma pasta separada para a Geane. A recuperação da aplicação preserva registros comerciais e clínicos segundo `lib/recovery.js`. Sessões de autenticação e configurações de conta dos provedores ficam fora dessa cópia. Guarde a chave em um cofre separado. A transferência deve usar a base ativa no dia da operação. A cópia de 07/12 é um ponto de recuperação, não um substituto para alterações posteriores.
