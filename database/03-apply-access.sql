-- RASCUNHO — NÃO APLICADO EM PRODUÇÃO.
-- Cria geane_sheet.apply_access(op, b), exigida por lib/access.js para
-- login, logout, troca de senha, criação, atualização, redefinição de
-- senha e revogação de usuários. A função NÃO existe no repositório
-- (nem em geane_sheet.sql nem em 02-acesso.sql) e, até confirmação no
-- painel do Supabase, presume-se que também NÃO existe na produção.
-- Sem ela, o login não funciona: lib/access.js chama
-- SELECT geane_sheet.apply_access(...) em toda operação de acesso.
--
-- Semântica espelhada do mock de scripts/access-login.test.mjs
-- (applyAccess). A verificação da senha é feita em JavaScript
-- (lib/access.js) antes de chamar a função; aqui só se confere o hash
-- esperado na troca de senha.
--
-- Pré-requisitos (tabelas): geane_sheet.access_users e access_events
-- (geane_sheet.sql), geane_sheet.access_sessions e
-- geane_sheet.access_login_attempts (02-acesso.sql).
--
-- Para aplicar (só após revisão e confirmação da Geane): rodar este
-- arquivo inteiro no SQL Editor do Supabase, projeto
-- clinica-geane-crm. Não altera nenhum dado existente.

CREATE OR REPLACE FUNCTION geane_sheet.apply_access(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE u access_users%ROWTYPE; s access_sessions%ROWTYPE;
BEGIN
 IF op='login' THEN
  SELECT * INTO u FROM access_users WHERE id=(b->>'userId')::uuid;
  IF NOT FOUND OR NOT u.active THEN RAISE EXCEPTION 'Usuário não encontrado ou inativo' USING ERRCODE='P0002'; END IF;
  INSERT INTO access_sessions(id,user_id,token_hash,expires_at) VALUES((b->>'sessionId')::uuid,u.id,b->>'tokenHash',now()+interval '12 hours');
  INSERT INTO access_events(id,actor_id,actor_name,action,details) VALUES(gen_random_uuid(),u.id,u.name,'login','{}'::jsonb);
  RETURN jsonb_build_object('ok',true);
 ELSIF op='logout' THEN
  UPDATE access_sessions SET revoked_at=now() WHERE id=(b->>'sessionId')::uuid AND revoked_at IS NULL;
  RETURN jsonb_build_object('ok',true);
 ELSIF op='password' THEN
  SELECT * INTO s FROM access_sessions WHERE id=(b->>'sessionId')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sessão não encontrada' USING ERRCODE='P0002'; END IF;
  SELECT * INTO u FROM access_users WHERE id=s.user_id FOR UPDATE;
  IF NOT FOUND OR NOT u.active OR u.password_hash<>b->>'expectedPasswordHash' THEN RAISE EXCEPTION 'Senha atual não confere.' USING ERRCODE='P0002'; END IF;
  UPDATE access_users SET password_hash=b->>'passwordHash',force_password_change=false,password_changed_at=now(),version=version+1,updated_at=now() WHERE id=u.id;
  UPDATE access_sessions SET revoked_at=now() WHERE id=s.id;
  INSERT INTO access_sessions(id,user_id,token_hash,expires_at) VALUES((b->>'newSessionId')::uuid,u.id,b->>'tokenHash',now()+interval '12 hours');
  INSERT INTO access_events(id,actor_id,actor_name,action,details) VALUES(gen_random_uuid(),u.id,u.name,'password-change','{}'::jsonb);
  RETURN jsonb_build_object('ok',true);
 ELSIF op='create' THEN
  IF EXISTS(SELECT 1 FROM access_users WHERE username=b->>'username') THEN RAISE EXCEPTION 'Usuário já existe.' USING ERRCODE='23505'; END IF;
  INSERT INTO access_users(id,username,name,role,active,password_hash,force_password_change,version) VALUES((b->>'id')::uuid,b->>'username',b->>'name',b->>'role',true,b->>'passwordHash',true,1);
  RETURN jsonb_build_object('id',b->>'id','username',b->>'username');
 ELSIF op='update' THEN
  SELECT * INTO u FROM access_users WHERE id=(b->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE='P0002'; END IF;
  IF u.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Os dados mudaram em outra janela.' USING ERRCODE='40001'; END IF;
  UPDATE access_users SET name=b->>'name',role=b->>'role',active=(b->>'active')::boolean,version=version+1,updated_at=now() WHERE id=u.id;
  RETURN jsonb_build_object('ok',true);
 ELSIF op='reset' THEN
  SELECT * INTO u FROM access_users WHERE id=(b->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado.' USING ERRCODE='P0002'; END IF;
  IF u.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Os dados mudaram em outra janela.' USING ERRCODE='40001'; END IF;
  UPDATE access_users SET password_hash=b->>'passwordHash',force_password_change=true,version=version+1,updated_at=now() WHERE id=u.id;
  RETURN jsonb_build_object('ok',true);
 ELSIF op='revoke' THEN
  UPDATE access_sessions SET revoked_at=now() WHERE user_id=(b->>'id')::uuid AND revoked_at IS NULL;
  RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'Operação de acesso desconhecida: %',op USING ERRCODE='22023';
END $$;

-- Verificação (só leitura; rode no SQL Editor do Supabase antes de aplicar):
-- SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--  WHERE n.nspname = 'geane_sheet' AND proname IN ('apply_access','apply_relationship');
-- SELECT to_regclass('geane_sheet.access_users') AS access_users,
--        to_regclass('geane_sheet.access_sessions') AS access_sessions,
--        to_regclass('geane_sheet.access_events') AS access_events,
--        to_regclass('geane_sheet.access_login_attempts') AS access_login_attempts;
