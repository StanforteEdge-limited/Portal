const { Client } = require("pg");

const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://stanforte:stanforte-dev@localhost:5455/stanforte?schema=public";

const permissions = [
  { slug: "*", name: "Super Administrator Wildcard", module: "system" },
  { slug: "users.manage", name: "Manage Users & Accounts", module: "identity" },
  { slug: "roles.manage", name: "Manage Roles & RBAC", module: "identity" },
  { slug: "tenancy:read", name: "Read Tenant Configurations", module: "tenancy" },
  { slug: "tenancy:write", name: "Update Tenant Configurations", module: "tenancy" },
  { slug: "attendance.manage", name: "View and Manage Attendance", module: "hr" },
  { slug: "payroll.manage", name: "Run and Authorize Payroll", module: "payroll" },
  { slug: "procurement.manage", name: "Procurement Approvals", module: "procurement" },
  { slug: "finance.manage", name: "Financial Ledger and Budgets", module: "finance" },
  { slug: "requests.manage", name: "Submit Internal Requests", module: "requests" },
  { slug: "requests.approve", name: "Approve Multi-Tier Requests", module: "requests" },
];

const roles = [
  { slug: "administrator", name: "Administrator", desc: "Full administrative access" },
  { slug: "owner", name: "Tenant Owner", desc: "Primary organization owner" },
  { slug: "manager", name: "Department Manager", desc: "Approvals & department supervision" },
  { slug: "employee", name: "Staff Member", desc: "Standard workforce portal access" },
];

async function ensurePlatformDefaults(client, now = new Date()) {
  const permMap = new Map();
  for (const permission of permissions) {
    const existing = await client.query(
      "SELECT id FROM sta_permissions WHERE slug = $1 AND tenant_id IS NULL",
      [permission.slug]
    );
    let permissionId;
    if (existing.rows.length > 0) {
      permissionId = existing.rows[0].id;
    } else {
      const inserted = await client.query(
        `INSERT INTO sta_permissions (name, slug, module, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [permission.name, permission.slug, permission.module, now, now]
      );
      permissionId = inserted.rows[0].id;
    }
    permMap.set(permission.slug, permissionId);
  }

  const roleMap = new Map();
  for (const role of roles) {
    const existing = await client.query(
      "SELECT id FROM sta_roles WHERE slug = $1 AND tenant_id IS NULL",
      [role.slug]
    );
    let roleId;
    if (existing.rows.length > 0) {
      roleId = existing.rows[0].id;
    } else {
      const inserted = await client.query(
        `INSERT INTO sta_roles (name, slug, description, is_system, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, true, true, $4, $5) RETURNING id`,
        [role.name, role.slug, role.desc, now, now]
      );
      roleId = inserted.rows[0].id;
    }
    roleMap.set(role.slug, roleId);
  }

  for (const permissionId of permMap.values()) {
    for (const roleSlug of ["administrator", "owner"]) {
      await client.query(
        `INSERT INTO sta_role_permissions (role_id, permission_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [roleMap.get(roleSlug), permissionId]
      );
    }
  }

  return { permMap, roleMap };
}

async function seedPlatformDefaults(client) {
  await client.query("BEGIN");
  try {
    await ensurePlatformDefaults(client);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await seedPlatformDefaults(client);
    console.log("[seed-platform] platform defaults are ready");
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("[seed-platform] failed:", error);
    process.exit(1);
  });
}

module.exports = { ensurePlatformDefaults, seedPlatformDefaults };
