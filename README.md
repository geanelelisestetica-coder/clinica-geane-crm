# CRM da Clínica Geane

Aplicação de uso diário da clínica. O site atende em https://clinica-geane.vercel.app. A referência desta entrega é a versão em produção em 7 de dezembro de 2026. Os 91 arquivos do pacote publicado têm suas somas no arquivo `docs/producao-2026-12-07.json`. A tag `producao-2026-12-07` guarda essa versão. A branch `main` acrescenta o ambiente de manutenção, os testes, o esquema SQL e a documentação. O diretório de trabalho anterior continha arquivos privados. O histórico portátil começa na versão de produção verificada.

## Começar em outro computador

Extraia o ZIP. Se for publicar no GitHub, rode na pasta extraída:

```sh
git clone -b main clinica-geane.bundle clinica-geane
cd clinica-geane
git remote remove origin
npm ci
npm run check
npm run dev
```

Use Node.js 24 e npm. Abra http://127.0.0.1:3344. A prévia mantém dados fictícios em memória e aceita alterações de teste. Reiniciar o processo reinicia os dados. A pasta `repositorio/` contém os mesmos arquivos da branch principal para ferramentas que só conseguem ler um ZIP. Se trabalhar nessa pasta diretamente, comece com `npm ci`.

## Orientação para manutenção

- A navegação e os formulários ficam em `public/`. A API entra por `api/data.js`. Os módulos em `lib/` concentram as validações e regras de negócio. Este projeto serve arquivos estáticos e uma função Node.
- `lib/database.js` conecta ao PostgreSQL da Supabase com TLS. O schema da clínica é `geane_sheet`. A referência estrutural da base está em `database/`. Os arquivos de pacientes e fontes importadas fazem parte dos registros da aplicação. O Vercel Blob privado armazena cópias de recuperação.
- Vínculos entre paciente, contrato, procedimento e pagamento usam IDs. Preserve versões, rascunhos, histórico e operações idempotentes. Uma negociação, um agendamento ou a aprovação do cartão não confirmam depósito. As utilizações de um contrato contam quando a sessão é realizada.
- `npm test` roda a suíte portátil com dados fictícios. `npm run check` também confere sintaxe e empacotamento. Os scripts históricos de importação de planilhas e reconciliações individuais não fazem parte desta entrega. `scripts/deployment-files.mjs` lista o pacote do aplicativo.
- O modo de acesso da versão entregue é aberto, definido em `lib/workspace.js`. Quem alcança esse ambiente pode ter permissões administrativas. Trate domínios de prévia e acessos ao banco conforme essa característica. Não coloque dados reais no ambiente de demonstração.

O comando para orientar a próxima IA está em `docs/COMANDO-PARA-A-IA.txt`. As instruções de transferência, custódia das chaves e validação estão em `docs/TRANSFERENCIA.md`.
