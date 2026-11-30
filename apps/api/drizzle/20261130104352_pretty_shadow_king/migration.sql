ALTER TABLE "sta_profiles" ADD COLUMN IF NOT EXISTS "settings" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attendanceDaily_index_tenantId_workDate_status" ON "sta_attendance_daily" ("tenant_id","work_date","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attendanceEntry_index_tenantId_userId_workDate" ON "sta_attendance_entries" ("tenant_id","user_id","work_date","entry_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "employeeProfile_index_tenantId_status_createdAt" ON "sta_employee_profiles" ("tenant_id","employment_status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "requestInstance_index_tenantId_status_createdAt" ON "sta_request_instances" ("tenant_id","status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "requestInstance_index_tenantId_createdBy_createdAt" ON "sta_request_instances" ("tenant_id","created_by","created_at");