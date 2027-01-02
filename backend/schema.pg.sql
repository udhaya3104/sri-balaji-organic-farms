-- PostgreSQL schema: the same tables, indexes and integrity rules as schema.sql.
-- Rows keep their JSON text in "data"; "seq" keeps insertion order (SQLite rowid).
-- Safe to run on every start.
CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE UNIQUE INDEX IF NOT EXISTS customer_phone ON customers((data->>'phone'));
CREATE TABLE IF NOT EXISTS suppliers(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS warehouses(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS drivers(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS order_items(id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), product_id TEXT NOT NULL REFERENCES products(id), warehouse_id TEXT NOT NULL REFERENCES warehouses(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS reservations(id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES order_items(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS movements(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), warehouse_id TEXT NOT NULL REFERENCES warehouses(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS invoices(id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS allocations(id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id), invoice_id TEXT NOT NULL REFERENCES invoices(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS purchases(id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS purchase_items(id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id), product_id TEXT NOT NULL REFERENCES products(id), warehouse_id TEXT NOT NULL REFERENCES warehouses(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS bills(id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS supplier_payments(id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS supplier_allocations(id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES supplier_payments(id), bill_id TEXT NOT NULL REFERENCES bills(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS trips(id TEXT PRIMARY KEY, driver_id TEXT NOT NULL REFERENCES drivers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS stops(id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), item_id TEXT NOT NULL REFERENCES order_items(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS proofs(id TEXT PRIMARY KEY, stop_id TEXT NOT NULL REFERENCES stops(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS cash(id TEXT PRIMARY KEY, stop_id TEXT NOT NULL REFERENCES stops(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS returns(id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES order_items(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS expenses(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS campaigns(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, customer_id TEXT REFERENCES customers(id), data JSON NOT NULL, seq BIGSERIAL);
CREATE UNIQUE INDEX IF NOT EXISTS message_event_key ON messages((data->>'eventKey'));
CREATE TABLE IF NOT EXISTS executions(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS audits(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS idempotency(id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, request TEXT NOT NULL, response TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), csrf TEXT NOT NULL, expires BIGINT NOT NULL);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device TEXT, ADD COLUMN IF NOT EXISTS ip TEXT, ADD COLUMN IF NOT EXISTS created BIGINT, ADD COLUMN IF NOT EXISTS ended TEXT, ADD COLUMN IF NOT EXISTS viewing TEXT;
CREATE TABLE IF NOT EXISTS credentials(id TEXT PRIMARY KEY REFERENCES users(id), hash TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS customer_stage(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS stock_docs(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS cash_book(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
-- Franchises (Head Office only); each franchise's own records live in a schema of their own (backend/franchise.ts).
CREATE TABLE IF NOT EXISTS franchises(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS stock_requests(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS backup_runs(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS stock_files(id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, owner TEXT NOT NULL, bytes BYTEA NOT NULL, location TEXT);

-- WhatsApp (Head Office only): one shared number for every outlet (backend/whatsapp.ts).
CREATE TABLE IF NOT EXISTS wa_config(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS wa_contacts(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS wa_messages(id TEXT PRIMARY KEY, wa_id TEXT NOT NULL, wamid TEXT, queue TEXT, data JSON NOT NULL, seq BIGSERIAL);
CREATE INDEX IF NOT EXISTS wa_messages_chat ON wa_messages(wa_id);
CREATE UNIQUE INDEX IF NOT EXISTS wa_messages_wamid ON wa_messages(wamid) WHERE wamid IS NOT NULL;
CREATE INDEX IF NOT EXISTS wa_messages_queue ON wa_messages(queue) WHERE queue IS NOT NULL;
CREATE TABLE IF NOT EXISTS wa_templates(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS wa_bulk(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS wa_usage(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS wa_events(id TEXT PRIMARY KEY, data JSON NOT NULL, seq BIGSERIAL);
CREATE TABLE IF NOT EXISTS wa_media(id TEXT PRIMARY KEY, mime TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, bytes BYTEA NOT NULL, location TEXT, created TEXT NOT NULL);

CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS stock_product ON movements(product_id,warehouse_id);
CREATE INDEX IF NOT EXISTS stops_trip ON stops(trip_id);
CREATE INDEX IF NOT EXISTS messages_customer ON messages(customer_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
CREATE UNIQUE INDEX IF NOT EXISTS order_number_unique ON orders((data->>'number'));
CREATE UNIQUE INDEX IF NOT EXISTS invoice_number_unique ON invoices((data->>'number'));
CREATE UNIQUE INDEX IF NOT EXISTS stock_receipt_ref ON stock_docs((data->>'supplierId'),lower(trim(data->>'invoice'))) WHERE data->>'kind'='Receipt' AND data->>'status'='Posted';
CREATE UNIQUE INDEX IF NOT EXISTS subscription_run ON orders((data->>'subscriptionRun')) WHERE data->>'subscriptionRun' IS NOT NULL;

CREATE OR REPLACE FUNCTION sb_refuse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '%', TG_ARGV[0]; END $$;
CREATE OR REPLACE TRIGGER immutable_stock BEFORE UPDATE OR DELETE ON movements FOR EACH ROW EXECUTE FUNCTION sb_refuse('Stock movements are immutable');
CREATE OR REPLACE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON audits FOR EACH ROW EXECUTE FUNCTION sb_refuse('Audit entries are immutable');
CREATE OR REPLACE FUNCTION sb_invoice_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Same rule as the SQLite trigger: a changed (non-null) amount, item list, business name or date is refused.
  IF (NEW.data->>'amount') <> (OLD.data->>'amount') OR (NEW.data->'items')::text <> (OLD.data->'items')::text
     OR (NEW.data->>'businessName') <> (OLD.data->>'businessName') OR (NEW.data->>'date') <> (OLD.data->>'date') THEN
    RAISE EXCEPTION 'Finalized invoice charges and identity are immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER finalized_invoice_identity BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION sb_invoice_identity();

INSERT INTO migrations VALUES(1,to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')) ON CONFLICT DO NOTHING;
INSERT INTO migrations VALUES(2,to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')) ON CONFLICT DO NOTHING;
INSERT INTO migrations VALUES(3,to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')) ON CONFLICT DO NOTHING;
