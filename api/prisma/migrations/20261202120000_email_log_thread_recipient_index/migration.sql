-- Speeds up the "first email in this thread for this recipient?" lookup in MailService.
CREATE INDEX IF NOT EXISTS "sta_email_logs_thread_key_to_email_idx" ON "sta_email_logs"("thread_key", "to_email");
