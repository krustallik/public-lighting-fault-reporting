-- One row per report handed to the city system, written before it is sent and outside the transaction
-- that records the report, so a lost answer or a crash still leaves a trace.
-- `unconfirmed` means the city may or may not have the report. No contact details and no resident text.
CREATE TABLE report_deliveries (
  attempt_id UUID PRIMARY KEY,
  -- Written into the text sent to the city, so an administrator can look the report up there.
  code VARCHAR(7) NOT NULL,
  status VARCHAR(11) NOT NULL DEFAULT 'unconfirmed' CHECK (status IN ('unconfirmed', 'sent')),
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  light_point_id INTEGER NOT NULL,
  fault_type_code VARCHAR(3),
  history_id BIGINT UNIQUE REFERENCES fault_report_history(id) ON DELETE CASCADE
);

CREATE INDEX report_deliveries_interrupted_idx ON report_deliveries (attempted_at) WHERE history_id IS NULL;
