-- TEMPLATE — NÃO EXECUTAR COM OS PLACEHOLDERS.
-- Cria as duas primeiras contas de login do CRM (geane = admin,
-- secretaria = operator). Sem uma conta admin no banco não há como
-- entrar no sistema depois que o login for publicado.
--
-- Ordem correta:
-- 1. A Geane registra as duas senhas temporárias no cofre de senhas
--    dela (senhas fortes, mín. 12 caracteres, com letras e números).
-- 2. Gerar cada hash localmente, na cópia isolada, com:
--      node --input-type=module -e "import {passwordHash} from './lib/core.js'; console.log(passwordHash(process.argv[1]))" '<senha-temporária>'
--    O comando imprime SÓ o hash; a senha não fica em arquivo nenhum.
-- 3. Substituir <HASH_GEANE> e <HASH_SECRETARIA> abaixo pelos hashes
--    gerados e rodar este arquivo no SQL Editor do Supabase, projeto
--    clinica-geane-crm. Não altera nenhum outro dado.
-- 4. Cada conta entra no site e define a senha pessoal
--    (force_password_change = true obriga a troca no primeiro acesso).
--
-- Depois disso, novas contas são criadas dentro do próprio sistema,
-- pela admin, sem precisar de SQL.

INSERT INTO geane_sheet.access_users(id,username,name,role,active,password_hash,force_password_change,version)
VALUES
 (gen_random_uuid(),'geane','Geane Lelis','admin',true,'<HASH_GEANE>',true,1),
 (gen_random_uuid(),'secretaria','Secretária','operator',true,'<HASH_SECRETARIA>',true,1)
ON CONFLICT (username) DO NOTHING;

-- Conferência (só leitura):
-- SELECT username, name, role, active, force_password_change FROM geane_sheet.access_users ORDER BY username;
