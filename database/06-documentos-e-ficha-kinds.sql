-- Causa real dos documentos total 0 / anamnese WhatsApp (16/12/2026):
-- a constraint antiga de patient_chart_entries só aceitava os kinds
-- iniciais. patient-document, signature-session e os demais kinds da
-- ficha eram recusados pelo Postgres (23514), e a API devolvia o erro
-- genérico. Migração aditiva: só amplia a lista, não apaga nem altera
-- nenhum registro existente. Idempotente.
BEGIN;
ALTER TABLE geane_sheet.patient_chart_entries
  DROP CONSTRAINT IF EXISTS patient_chart_entries_kind_check;
ALTER TABLE geane_sheet.patient_chart_entries
  ADD CONSTRAINT patient_chart_entries_kind_check CHECK ((kind = ANY (ARRAY[
    'identity'::text, 'appointment'::text, 'budget'::text, 'document'::text,
    'planning'::text, 'procedure-detail'::text, 'combo-session'::text,
    'contract'::text, 'patient-document'::text, 'signature-session'::text,
    'image-authorization'::text, 'fiscal-note'::text, 'payment-promise'::text,
    'relationship-preferences'::text, 'relationship-tag'::text,
    'relationship-loyalty'::text, 'relationship-referral'::text,
    'relationship-survey'::text, 'relationship-automation'::text,
    'relationship-cashback'::text, 'relationship-complaint'::text,
    'relationship-interaction'::text, 'relationship-opportunity'::text
  ])));
COMMIT;
