-- Complemento do esquema para uma base vazia de desenvolvimento.
-- Estrutura das três tabelas internas conferida no catálogo da produção.
BEGIN;
CREATE TABLE geane_sheet.access_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES geane_sheet.access_users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_sessions_user ON geane_sheet.access_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE TABLE geane_sheet.access_login_attempts (
  id bigint DEFAULT nextval('geane_sheet.access_login_attempts_id_seq'::regclass) PRIMARY KEY,
  pair_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_attempts_pair_date ON geane_sheet.access_login_attempts(pair_key,created_at);
CREATE TABLE geane_sheet.login_attempts (
  id bigint DEFAULT nextval('geane_sheet.login_attempts_id_seq'::regclass) PRIMARY KEY,
  client text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE geane_sheet.access_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE geane_sheet.access_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE geane_sheet.login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON geane_sheet.access_sessions, geane_sheet.access_login_attempts, geane_sheet.login_attempts FROM PUBLIC, geane_backend;
COMMIT;
