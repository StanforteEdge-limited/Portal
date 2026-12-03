ALTER TABLE "sta_request_items" ADD COLUMN IF NOT EXISTS "vendor_id" UUID;

CREATE INDEX IF NOT EXISTS "sta_request_items_vendor_id_idx" ON "sta_request_items"("vendor_id");

DO $$ BEGIN
  ALTER TABLE "sta_request_items" ADD CONSTRAINT "sta_request_items_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "sta_finance_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
