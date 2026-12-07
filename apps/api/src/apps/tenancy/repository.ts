import {
  CreateWorkspace,
  SeedWorkspaceTemplate,
  UpdateTenant,
} from '@stanforte/contract';
import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { generateUniqueUsername, makeUsernameSeed } from '$core/utils';
import { form, formField } from '$apps/hr/forms/model';
import { policy } from '$apps/hr/policies/model';
import { taxonomy, taxonomyTerm } from '$apps/hr/taxonomy/model';
import { workflow, workflowStep, workflowStepApprover, workflowTransition } from '$apps/hr/workflow/model';
import { requestCategory, requestGroup, requestType } from '$apps/hr/requests/model';
import { group } from '$apps/communication/groups/model';
import { department } from '$apps/hr/departments/model';
import {
  ORGANIZATION_SEED_TEMPLATES,
  findOrganizationTemplate,
  serializeTemplateSummary,
  type OrganizationSeedTemplate,
  type SeedTemplateSectionKey,
} from './templates';

import { and, asc, eq, inArray, SQL, sql, count, isNull, or } from 'drizzle-orm';
import { AppDb, DbService } from '$core/db';
import { TenantContext } from '$core/auth/tenant-context';
import { TenantContextService } from '$core/auth/tenant-context.service';
import { UsersService } from '$apps/identity/users/repository';
import { MailQueueService } from '$app/jobs/queues';
import { token as tokenTable } from '$apps/identity/auth/model';
import { randomToken, sha256 } from '$core/utils';

import { profile } from '$apps/identity/users/model';
import { role, userRole } from '$apps/identity/rbac/model';
import { tenant, tenantMembership, tenantOrganization } from './model';
import { organization, profileOrganization } from '$apps/hr/organizations/model';
import { BadRequestException, NotFoundException } from '$core/errors';
import { assertNonDisposableEmail } from '$core/auth/disposable-email';


const RESERVED_SLUGS = new Set([
  'admin', 'administrator', 'system', 'platform', 'stanforteedge',
  'stanforte-edge', 'demo', 'test', 'tenant', 'workspace', 'api', 'beta', 'www',
]);

const TENANT_SCOPED_TABLES = [
  'sta_tenant_memberships',
  'sta_tenant_organizations',
  'sta_organizations',
  'sta_profile_organizations',
  'sta_user_roles',
  'sta_tokens',
  'sta_notifications',
  'sta_email_logs',
  'sta_notification_jobs',
  'sta_analytics_events',
  'sta_projects',
  'sta_work_item_comments',
  'sta_work_item_comment_mentions',
  'sta_work_item_attachments',
  'sta_request_groups',
  'sta_request_instances',
  'sta_file_assets',
  'sta_documents',
  'sta_payroll_workers',
  'sta_payroll_runs',
  'sta_procurement_requisitions',
  'sta_procurement_orders',
  'sta_finance_accounts',
  'sta_finance_funds',
  'sta_finance_budgets',
  'sta_finance_expenses',
  'sta_finance_reporting_periods',
  'sta_finance_journal_entries',
  'sta_finance_journal_sequences',
  'sta_finance_journal_lines',
  'sta_finance_ledger_entries',
  'sta_tenant_subscriptions',
  'sta_billing_invoices',
  'sta_billing_payment_attempts',
  'sta_groups',
  'sta_employee_profiles',
  'sta_attendance_holidays',
  'sta_organization_office_locations',
  'sta_group_organizations',
  'sta_group_user_organization_scopes',
  'sta_workflow_instances',
  'sta_workflow_history',
  'sta_form_assignments',
  'sta_form_submissions',
  'sta_form_submission_data',
  'sta_form_submission_history',
  'sta_acknowledgements',
  'sta_taxonomy_tag_assignments',
  'sta_crm_accounts',
  'sta_crm_contacts',
  'sta_crm_leads',
  'sta_crm_pipelines',
  'sta_crm_pipeline_stages',
  'sta_crm_opportunities',
  'sta_crm_activities',
  'sta_chat_conversations',
  'sta_chat_conversation_members',
  'sta_chat_messages',
  'sta_chat_message_attachments',
  'sta_storage_folders',
  'sta_background_jobs',
] as const;

export class TenancyService {
  constructor(
    private readonly db: DbService,
    private readonly usersService: UsersService,
    private readonly tenantContext: TenantContextService,
    private readonly mailQueue: MailQueueService,
  ) {}

  private requireOwner(context: TenantContext) {
    if (!context.isOwner) throw new BadRequestException('Only tenant owners can change tenant settings');
  }

  async auditTenantCoverage(context: TenantContext) {
    const results = await Promise.all(
      TENANT_SCOPED_TABLES.map(async (table) => {
        const rows = await this.queryRaw<{ total: number; unscoped: number }>(
          sql`SELECT COUNT(*) FILTER (WHERE tenant_id = ${context.tenantId})::int AS total,
                     COUNT(*) FILTER (WHERE tenant_id IS NULL)::int AS unscoped
              FROM ${sql.raw(`"${table}"`)}`,
        );
        const row = rows[0] ?? { total: 0, unscoped: 0 };
        return {
          table,
          total: Number(row.total),
          unscoped: Number(row.unscoped),
          complete: Number(row.unscoped) === 0,
        };
      }),
    );
    return {
      complete: results.every((result) => result.complete),
      tables: results,
    };
  }

  async listMembers(context: TenantContext) {
    const memberships = await this.db.client
      .select()
      .from(tenantMembership)
      .where(and(eq(tenantMembership.tenantId, context.tenantId), eq(tenantMembership.status, 'active')))
      .orderBy(asc(tenantMembership.joinedAt));

    const members = await Promise.all(
      memberships.map(async (membership) => {
        const [memberProfile] = await this.db.client
          .select({ id: profile.id, email: profile.email, firstName: profile.firstName, lastName: profile.lastName, status: profile.status })
          .from(profile)
          .where(eq(profile.id, membership.profileId))
          .limit(1);
        if (!memberProfile) return null;
        const roles = await this.db.client
          .select({ role })
          .from(userRole)
          .innerJoin(role, eq(userRole.roleId, role.id))
          .where(and(eq(userRole.profileId, memberProfile.id), eq(userRole.tenantId, context.tenantId)));
        return {
          membershipId: membership.id.toString(),
          profileId: memberProfile.id.toString(),
          email: memberProfile.email,
          firstName: memberProfile.firstName,
          lastName: memberProfile.lastName,
          profileStatus: memberProfile.status,
          isOwner: membership.isOwner,
          joinedAt: membership.joinedAt,
          roles: roles.map((assignment) => assignment.role.slug),
        };
      }),
    );
    return members.filter((member): member is NonNullable<typeof member> => member !== null);
  }

  async getTenant(context: TenantContext) {
    const tenantRecord = await this.findTenant(context.tenantId);
    if (!tenantRecord) throw new NotFoundException('Tenant not found');
    return {
      id: tenantRecord.id.toString(),
      name: tenantRecord.name,
      slug: tenantRecord.slug,
      status: tenantRecord.status,
      plan: tenantRecord.plan,
      metadata: tenantRecord.metadata,
      createdAt: tenantRecord.createdAt,
      updatedAt: tenantRecord.updatedAt,
    };
  }

  async updateTenant(context: TenantContext, dto: UpdateTenant) {
    this.requireOwner(context);
    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.plan !== undefined) data.plan = dto.plan.trim();
    if (dto.metadata !== undefined) data.metadata = dto.metadata;
    if (Object.keys(data).length === 0) throw new BadRequestException('At least one tenant field is required');

    const [tenantRecord] = await this.db.client
      .update(tenant)
      .set(data)
      .where(eq(tenant.id, context.tenantId))
      .returning();
    return {
      id: tenantRecord.id.toString(),
      name: tenantRecord.name,
      slug: tenantRecord.slug,
      status: tenantRecord.status,
      plan: tenantRecord.plan,
      metadata: tenantRecord.metadata,
      updatedAt: tenantRecord.updatedAt,
    };
  }

  async setTenantStatus(context: TenantContext, status: 'active' | 'suspended') {
    this.requireOwner(context);
    const [tenantRecord] = await this.db.client
      .update(tenant)
      .set({ status })
      .where(eq(tenant.id, context.tenantId))
      .returning();
    return { id: tenantRecord.id.toString(), status: tenantRecord.status };
  }

  async deactivateMember(context: TenantContext, profileId: bigint) {
    const membership = await this.findActiveMembership(context.tenantId, profileId);
    if (!membership) throw new NotFoundException('Tenant membership not found');
    if (membership.isOwner) throw new BadRequestException('Tenant owners cannot be deactivated');
    if (membership.profileId === context.profileId) {
      throw new BadRequestException('You cannot deactivate your own tenant membership');
    }

    await this.db.client.update(tenantMembership)
      .set({ status: 'inactive', removedAt: new Date() })
      .where(eq(tenantMembership.id, membership.id));
    return { success: true };
  }

  async inviteMember(context: TenantContext, emailValue: string, message?: string) {
    const email = emailValue.trim().toLowerCase();
    assertNonDisposableEmail(email);
    let invitee = await this.tenantContext.runSystem('tenancy.inviteMember', () =>
      this.findProfileByEmail(email),
    );
    if (!invitee) {
      const [created] = await this.db.client
        .insert(profile)
        .values({ email, type: 'staff', status: 'invited' })
        .returning({ id: profile.id, status: profile.status });
      invitee = { id: created.id, status: created.status };
    }

    const existing = await this.findMembership(context.tenantId, invitee.id);
    if (existing?.status === 'active') throw new BadRequestException('User is already a tenant member');

    if (existing) {
      await this.db.client.update(tenantMembership)
        .set({ status: 'active', removedAt: null })
        .where(eq(tenantMembership.id, existing.id));
    } else {
      await this.db.client.insert(tenantMembership).values({
          tenantId: context.tenantId,
          profileId: invitee.id,
          status: 'active',
          isOwner: false,
      });
    }

    await this.usersService.inviteUser(invitee.id.toString(), { message }, context.tenantId);

    return { success: true, profileId: invitee.id.toString() };
  }

  async assignRoles(context: TenantContext, profileId: bigint, roleSlugs: string[]) {
    const membership = await this.findActiveMembership(context.tenantId, profileId);
    if (!membership) throw new NotFoundException('Tenant membership not found');

    const normalized = Array.from(new Set(roleSlugs.map((role) => role.trim()).filter(Boolean)));
    const roles = await this.db.client
      .select({ id: role.id, slug: role.slug, tenantId: role.tenantId })
      .from(role)
      .where(
        and(
          inArray(role.slug, normalized),
          eq(role.isActive, true),
          or(eq(role.tenantId, context.tenantId), isNull(role.tenantId)),
        ),
      );
    const found = new Set(roles.map((role) => role.slug));
    if (found.size !== normalized.length) {
      throw new BadRequestException(`Unknown role(s): ${normalized.filter((role) => !found.has(role)).join(', ')}`);
    }
    const resolved = normalized
      .map((slug) => {
        const matches = roles.filter((role) => role.slug === slug);
        return matches.find((role) => role.tenantId != null) ?? matches[0];
      })
      .filter((role): role is { id: bigint; slug: string; tenantId: bigint | null } => Boolean(role));
    if (resolved.length !== normalized.length) {
      throw new BadRequestException(`Unknown role(s): ${normalized.filter((role) => !found.has(role)).join(', ')}`);
    }

    await this.db.client.transaction(async (tx) => {
      await tx.delete(userRole).where(and(eq(userRole.profileId, profileId), eq(userRole.tenantId, context.tenantId)));
      if (resolved.length > 0) {
        await tx.insert(userRole).values(resolved.map((role, index) => ({
          profileId,
          roleId: role.id,
          tenantId: context.tenantId,
          isPrimaryRole: index === 0,
        }))).onConflictDoNothing();
      }
    });

    return { success: true, profileId: profileId.toString(), roles: resolved.map((role) => role.slug) };
  }

  async transferOwnership(context: TenantContext, targetProfileId: bigint) {
    this.requireOwner(context);
    if (targetProfileId === context.profileId) {
      throw new BadRequestException('You are already the tenant owner');
    }

    const current = await this.findActiveMembership(context.tenantId, context.profileId);
    if (!current || !current.isOwner) {
      throw new BadRequestException('You are not an active tenant owner');
    }

    const target = await this.findActiveMembership(context.tenantId, targetProfileId);
    if (!target) throw new NotFoundException('Target user is not an active tenant member');
    if (target.isOwner) throw new BadRequestException('Target user is already the tenant owner');

    await this.db.client.transaction(async (tx) => {
      await tx.update(tenantMembership).set({ isOwner: false }).where(eq(tenantMembership.id, current.id));
      await tx.update(tenantMembership).set({ isOwner: true }).where(eq(tenantMembership.id, target.id));
    });

    return { success: true, ownerProfileId: targetProfileId.toString() };
  }

  async exportTenantData(context: TenantContext) {
    this.requireOwner(context);

    const tables = await this.queryRaw<{ tableName: string }>(
      sql`SELECT table_name AS "tableName"
          FROM information_schema.columns
          WHERE table_schema = 'public' AND column_name = 'tenant_id'
          ORDER BY table_name ASC`,
    );

    const excludedExportTables = new Set(['sta_tokens', 'sta_mail_accounts', 'sta_webhook_secrets']);
    const exported: Record<string, unknown[]> = {};
    for (const { tableName } of tables) {
      if (excludedExportTables.has(tableName)) continue;
      if (!/^[a-z0-9_]+$/.test(tableName)) continue;
      const rows = await this.queryRaw<Record<string, unknown>>(
        sql`SELECT * FROM ${sql.raw(`"${tableName}"`)} WHERE tenant_id = ${context.tenantId}`,
      );
      exported[tableName] = rows;
    }

    const rawProfiles = await this.queryRaw<Record<string, unknown>>(
      sql`SELECT p.* FROM sta_profiles p
          JOIN sta_tenant_memberships m ON m.profile_id = p.id
          WHERE m.tenant_id = ${context.tenantId}`,
    );
    exported['sta_profiles'] = rawProfiles.map((row) => {
      const sanitized = { ...row };
      delete sanitized.password_hash;
      delete sanitized.passwordHash;
      delete sanitized.password_reset_token;
      delete sanitized.email_verification_token;
      delete sanitized.mfa_secret;
      return sanitized;
    });
    exported['sta_tenants'] = await this.queryRaw<Record<string, unknown>>(
      sql`SELECT * FROM sta_tenants WHERE id = ${context.tenantId}`,
    );

    return {
      exportedAt: new Date().toISOString(),
      tenantId: context.tenantId.toString(),
      tables: exported,
    };
  }

  async decommissionTenant(context: TenantContext, confirm: boolean) {
    this.requireOwner(context);
    if (confirm !== true) {
      throw new BadRequestException('Tenant decommissioning requires explicit confirmation');
    }

    await this.db.client.delete(tenant).where(eq(tenant.id, context.tenantId));
    return { success: true };
  }

async createWorkspace(dto: CreateWorkspace) {
    const email = dto.email.trim().toLowerCase();
    assertNonDisposableEmail(email);
    const name = dto.name.trim();
    const slug = this.normalizeWorkspaceSlug(dto.slug ?? name);
    if (RESERVED_SLUGS.has(slug)) throw new BadRequestException('Workspace slug is reserved');

    await this.tenantContext.runSystem('workspace.createWorkspace.validate', async () => {
      const [existingTenant, existingProfile] = await Promise.all([
        this.findTenantBySlug(slug),
        this.findWorkspaceProfileByEmail(email),
      ]);
      if (existingTenant) throw new BadRequestException('Workspace slug is already taken');
      if (existingProfile) {
        throw new BadRequestException('A user with this email already exists; sign in and join a workspace instead');
      }
    });

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const verificationToken = randomToken(32);
    const verificationExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24);
    const username = await generateUniqueUsername(
      makeUsernameSeed(dto.first_name, dto.last_name, email.split('@')[0]), async (candidate) =>
        await this.tenantContext.runSystem('workspace.createWorkspace.username', () =>
          this.findProfileByUsername(candidate).then(Boolean),
        ),
    );

    const result = await this.tenantContext.runSystem('workspace.createWorkspace', () =>
      this.db.client.transaction(async (tx) => {
        const [tenantRecord] = await tx.insert(tenant)
          .values({ name, slug, plan: dto.plan?.trim() || 'trial' })
          .returning();

        const defaults = await this.cloneTemplates(tx, tenantRecord.id);

        const [defaultOrganization] = await tx.insert(organization)
          .values({
            tenantId: tenantRecord.id,
            name,
            code: `WS_${tenantRecord.id.toString()}`,
            organizationType: 'venture',
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          })
          .returning();

        const [owner] = await tx.insert(profile)
          .values({
            username,
            email,
            passwordHash,
            type: 'admin',
            status: 'pending',
            firstName: dto.first_name,
            lastName: dto.last_name,
          })
          .returning();

        await tx.insert(tenantMembership)
          .values({ tenantId: tenantRecord.id, profileId: owner.id, status: 'active', isOwner: true });

        await tx.insert(tokenTable).values({
          id: randomToken(24),
          profileId: owner.id,
          tenantId: tenantRecord.id,
          type: 'verify_email',
          tokenHash: sha256(verificationToken),
          expiresAt: verificationExpiresAt,
        });

        await tx.insert(tenantOrganization)
          .values({ tenantId: tenantRecord.id, organizationId: defaultOrganization.id });
        await tx.insert(profileOrganization)
          .values({
            tenantId: tenantRecord.id,
            profileId: owner.id,
            organizationId: defaultOrganization.id,
            isPrimary: true,
            createdAt: new Date(),
          });

        const adminRoles = await tx
          .select({ id: role.id })
          .from(role)
          .where(and(eq(role.isActive, true), inArray(role.slug, ['administrator', 'admin']), isNull(role.tenantId)));

        if (adminRoles.length > 0) {
          await tx.insert(userRole).values(
            adminRoles.map((roleRecord) => ({
              profileId: owner.id,
              roleId: roleRecord.id,
              tenantId: tenantRecord.id,
              organizationId: null,
              isPrimaryRole: true,
            })),
          ).onConflictDoNothing();
        }

        let templateSeeded: Record<string, unknown> | null = null;
        if (dto.template_key) {
          const tpl = findOrganizationTemplate(dto.template_key);
          if (tpl) {
            templateSeeded = await this.applyOrganizationTemplateTx(
              tx,
              tenantRecord.id,
              defaultOrganization.id,
              tpl,
              undefined,
              owner.id,
            );
          }
        }

        return {
          tenant_id: tenantRecord.id.toString(),
          name: tenantRecord.name,
          slug: tenantRecord.slug,
          plan: tenantRecord.plan,
          owner_id: owner.id.toString(),
          email: owner.email,
          role: adminRoles.length > 0 ? 'administrator' : 'owner',
          verification_required: true,
          defaults,
          template_seeded: templateSeeded,
        };
      }),
    );

    const portalUrl = (process.env.PWA_URL || process.env.APP_URL || process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');
    const verificationUrl = `${portalUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;
    const displayName = `${dto.first_name ?? ''} ${dto.last_name ?? ''}`.trim() || email;
    await this.mailQueue.enqueue({
      to: email,
      subject: 'Verify your StanforteEdge email address',
      text: `Verify your email address: ${verificationUrl}`,
      template: 'verify_email',
      templateContext: { subject: 'Verify your StanforteEdge email address', displayName, verificationUrl },
      threadKey: `auth-verification-${result.owner_id}`,
      userId: result.owner_id,
    });

    return result;
  }

  async bootstrapDefaults(context: TenantContext) {
    if (!context.isOwner) throw new BadRequestException('Only tenant owners can bootstrap workspace defaults');

    return this.tenantContext.runSystem('workspace.bootstrapDefaults', () =>
      this.db.client.transaction(
        async (tx) => ({ success: true, ...(await this.cloneTemplates(tx, context.tenantId)) }),
      ),
    );
  }

  listTemplates() {
    return {
      items: ORGANIZATION_SEED_TEMPLATES.map(serializeTemplateSummary),
    };
  }

  async seedTemplate(context: TenantContext, dto: SeedWorkspaceTemplate, actorId?: bigint | null) {
    const tpl = findOrganizationTemplate(dto.template_key);
    if (!tpl) {
      throw new BadRequestException(`Unknown organization template: ${dto.template_key}`);
    }

    return this.tenantContext.runSystem('workspace.seedTemplate', () =>
      this.db.client.transaction(async (tx) => {
        const [primaryLink] = await tx
          .select({ organizationId: tenantOrganization.organizationId })
          .from(tenantOrganization)
          .where(eq(tenantOrganization.tenantId, context.tenantId))
          .limit(1);

        const summary = await this.applyOrganizationTemplateTx(
          tx,
          context.tenantId,
          primaryLink?.organizationId ?? null,
          tpl,
          dto.sections as SeedTemplateSectionKey[] | undefined,
          actorId ?? null,
        );

        return {
          success: true,
          template: serializeTemplateSummary(tpl),
          summary,
        };
      }),
    );
  }

  private makeScopedCode(baseCode: string, tenantId: bigint, maxLen = 20): string {
    const cleanBase = baseCode.replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
    const suffix = `_${tenantId.toString()}`;
    if (cleanBase.length + suffix.length <= maxLen) {
      return `${cleanBase}${suffix}`;
    }
    const trimmed = cleanBase.slice(0, Math.max(1, maxLen - suffix.length));
    return `${trimmed}${suffix}`;
  }

  private async applyOrganizationTemplateTx(
    tx: Parameters<Parameters<AppDb['transaction']>[0]>[0],
    tenantId: bigint,
    organizationId: bigint | null,
    tpl: OrganizationSeedTemplate,
    sections?: SeedTemplateSectionKey[],
    actorId: bigint | null = null,
  ) {
    const enabled = new Set<SeedTemplateSectionKey>(
      sections && sections.length > 0
        ? sections
        : ['modules', 'categories', 'request_types', 'taxonomies', 'groups', 'departments'],
    );
    // Categories require their parent modules; request types require categories & modules
    if (enabled.has('request_types')) {
      enabled.add('categories');
      enabled.add('modules');
    }
    if (enabled.has('categories')) {
      enabled.add('modules');
    }

    const summary = {
      modules: { created: 0, skipped: 0 },
      categories: { created: 0, skipped: 0 },
      request_types: { created: 0, skipped: 0 },
      taxonomies: { created: 0, skipped: 0, terms_created: 0 },
      groups: { created: 0, skipped: 0 },
      departments: { created: 0, skipped: 0 },
    };

    const now = new Date();

    // 1. Request Modules (sta_request_groups), Categories (sta_request_categories), Request Types (sta_request_types)
    if (enabled.has('modules')) {
      const existingGroups = await tx
        .select()
        .from(requestGroup)
        .where(eq(requestGroup.tenantId, tenantId));
      const groupByName = new Map<string, { id: string; name: string }>(
        existingGroups.map((g) => [g.name.trim().toLowerCase(), { id: g.id, name: g.name }]),
      );

      for (const mod of tpl.modules) {
        let groupRow: { id: string; name: string } | undefined = groupByName.get(mod.name.trim().toLowerCase());
        if (!groupRow) {
          const code = this.makeScopedCode(mod.code, tenantId, 20);
          const [existingByCode] = await tx
            .select()
            .from(requestGroup)
            .where(eq(requestGroup.code, code))
            .limit(1);
          if (existingByCode && existingByCode.tenantId === tenantId) {
            groupRow = existingByCode;
            summary.modules.skipped += 1;
          } else {
            const finalCode = existingByCode
              ? this.makeScopedCode(`${mod.code}${randomUUID().slice(0, 3)}`, tenantId, 20)
              : code;
            const [inserted] = await tx
              .insert(requestGroup)
              .values({
                id: randomUUID(),
                tenantId,
                organizationId,
                name: mod.name,
                code: finalCode,
                description: mod.description,
                isActive: true,
                createdAt: now,
                updatedAt: now,
              })
              .returning();
            groupRow = inserted;
            groupByName.set(mod.name.trim().toLowerCase(), inserted);
            summary.modules.created += 1;
          }
        } else {
          summary.modules.skipped += 1;
        }

        if (!enabled.has('categories') || !groupRow) continue;

        const existingCats = await tx
          .select()
          .from(requestCategory)
          .where(eq(requestCategory.groupId, groupRow.id));
        const catByName = new Map<string, { id: string; name: string }>(
          existingCats.map((c) => [c.name.trim().toLowerCase(), { id: c.id, name: c.name }]),
        );

        for (let idx = 0; idx < mod.categories.length; idx += 1) {
          const catSpec = mod.categories[idx];
          let catRow: { id: string; name: string } | undefined = catByName.get(catSpec.name.trim().toLowerCase());
          if (!catRow) {
            const catCode = this.makeScopedCode(catSpec.code, tenantId, 20);
            const [existingCatByCode] = await tx
              .select()
              .from(requestCategory)
              .where(eq(requestCategory.code, catCode))
              .limit(1);
            const finalCatCode = existingCatByCode
              ? this.makeScopedCode(`${catSpec.code}${randomUUID().slice(0, 3)}`, tenantId, 20)
              : catCode;
            const [insertedCat] = await tx
              .insert(requestCategory)
              .values({
                id: randomUUID(),
                groupId: groupRow.id,
                name: catSpec.name,
                code: finalCatCode,
                description: catSpec.description,
                sortOrder: idx,
                isActive: true,
                createdAt: now,
                updatedAt: now,
              })
              .returning();
            catRow = insertedCat;
            catByName.set(catSpec.name.trim().toLowerCase(), insertedCat);
            summary.categories.created += 1;
          } else {
            summary.categories.skipped += 1;
          }

          if (!enabled.has('request_types') || !catRow) continue;

          const existingTypes = await tx
            .select()
            .from(requestType)
            .where(eq(requestType.categoryId, catRow.id));
          const typeByPrefix = new Set(existingTypes.map((rt) => rt.codePrefix.trim().toUpperCase()));
          const typeByName = new Set(existingTypes.map((rt) => rt.name.trim().toLowerCase()));

          for (const rtSpec of catSpec.requestTypes) {
            const prefix = rtSpec.codePrefix.slice(0, 10).toUpperCase();
            if (typeByPrefix.has(prefix) || typeByName.has(rtSpec.name.trim().toLowerCase())) {
              summary.request_types.skipped += 1;
              continue;
            }
            await tx.insert(requestType).values({
              id: randomUUID(),
              categoryId: catRow.id,
              name: rtSpec.name,
              codePrefix: prefix,
              description: rtSpec.description,
              workflowType: rtSpec.workflowType ?? 'standard',
              handlerRoleLabel: rtSpec.handlerRoleLabel ?? null,
              isActive: true,
              sequenceCounter: 0,
              createdAt: now,
              updatedAt: now,
            });
            typeByPrefix.add(prefix);
            typeByName.add(rtSpec.name.trim().toLowerCase());
            summary.request_types.created += 1;
          }
        }
      }
    }

    // 2. Taxonomies & Terms (sta_taxonomies + sta_taxonomy_terms)
    if (enabled.has('taxonomies')) {
      const existingTaxonomies = await tx
        .select()
        .from(taxonomy)
        .where(eq(taxonomy.tenantId, tenantId));
      const taxByKey = new Map<string, { id: string; key: string }>(
        existingTaxonomies.map((t) => [t.key.trim().toLowerCase(), { id: t.id, key: t.key }]),
      );

      for (const taxSpec of tpl.taxonomies) {
        let taxRow: { id: string; key: string } | undefined = taxByKey.get(taxSpec.key.trim().toLowerCase());
        if (!taxRow) {
          const [insertedTax] = await tx
            .insert(taxonomy)
            .values({
              id: randomUUID(),
              tenantId,
              key: taxSpec.key,
              name: taxSpec.name,
              description: taxSpec.description,
              module: taxSpec.module,
              renderType: taxSpec.renderType ?? 'select',
              isActive: true,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          taxRow = insertedTax;
          taxByKey.set(taxSpec.key.trim().toLowerCase(), insertedTax);
          summary.taxonomies.created += 1;
        } else {
          summary.taxonomies.skipped += 1;
        }

        if (taxRow && taxSpec.terms.length > 0) {
          const existingTerms = await tx
            .select({ value: taxonomyTerm.value })
            .from(taxonomyTerm)
            .where(eq(taxonomyTerm.taxonomyId, taxRow.id));
          const existingValues = new Set(existingTerms.map((t) => t.value.trim().toLowerCase()));
          const toInsert = taxSpec.terms
            .map((term, idx) => ({
              id: randomUUID(),
              tenantId,
              taxonomyId: taxRow.id,
              value: term.value,
              label: term.label,
              sortOrder: idx,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            }))
            .filter((t) => !existingValues.has(t.value.trim().toLowerCase()));

          if (toInsert.length > 0) {
            await tx.insert(taxonomyTerm).values(toInsert).onConflictDoNothing();
            summary.taxonomies.terms_created += toInsert.length;
          }
        }
      }
    }

    // 3. Organization Groups / Teams (sta_groups)
    if (enabled.has('groups')) {
      const existingOrgGroups = await tx
        .select({ name: group.name })
        .from(group)
        .where(eq(group.tenantId, tenantId));
      const existingNames = new Set(existingOrgGroups.map((g) => g.name.trim().toLowerCase()));

      for (const gSpec of tpl.groups) {
        if (existingNames.has(gSpec.name.trim().toLowerCase())) {
          summary.groups.skipped += 1;
          continue;
        }
        await tx.insert(group).values({
          tenantId,
          organizationId,
          name: gSpec.name,
          type: gSpec.type,
          description: gSpec.description,
          isActive: true,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: now,
          updatedAt: now,
        });
        existingNames.add(gSpec.name.trim().toLowerCase());
        summary.groups.created += 1;
      }
    }

    // 4. Departments (sta_departments)
    if (enabled.has('departments')) {
      const existingDepts = await tx
        .select({ code: department.code, name: department.name })
        .from(department)
        .where(eq(department.tenantId, tenantId));
      const existingCodes = new Set(existingDepts.map((d) => d.code.trim().toUpperCase()));
      const existingNames = new Set(existingDepts.map((d) => d.name.trim().toLowerCase()));

      for (const dSpec of tpl.departments) {
        if (
          existingCodes.has(dSpec.code.trim().toUpperCase()) ||
          existingNames.has(dSpec.name.trim().toLowerCase())
        ) {
          summary.departments.skipped += 1;
          continue;
        }
        await tx.insert(department).values({
          id: randomUUID(),
          tenantId,
          organizationId,
          name: dSpec.name,
          code: dSpec.code.trim().toUpperCase(),
          description: dSpec.description,
          isActive: true,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: now,
          updatedAt: now,
        });
        existingCodes.add(dSpec.code.trim().toUpperCase());
        existingNames.add(dSpec.name.trim().toLowerCase());
        summary.departments.created += 1;
      }
    }

    // 5. Record applied template in tenant metadata
    const [tenantRow] = await tx
      .select({ metadata: tenant.metadata })
      .from(tenant)
      .where(eq(tenant.id, tenantId))
      .limit(1);
    const currentMeta =
      tenantRow?.metadata && typeof tenantRow.metadata === 'object'
        ? (tenantRow.metadata as Record<string, unknown>)
        : {};
    const prevApplied = Array.isArray(currentMeta.applied_templates)
      ? currentMeta.applied_templates.filter((v): v is string => typeof v === 'string')
      : [];
    const nextApplied = Array.from(new Set([...prevApplied, tpl.key]));
    await tx
      .update(tenant)
      .set({
        metadata: {
          ...currentMeta,
          applied_templates: nextApplied,
          last_template_seeded: tpl.key,
          last_template_seeded_at: now.toISOString(),
        },
        updatedAt: now,
      })
      .where(eq(tenant.id, tenantId));

    return summary;
  }

  private async cloneTemplates(tx: Parameters<Parameters<AppDb['transaction']>[0]>[0], tenantId: bigint) {
    const outcome = {
      workflows: { cloned: 0, skipped: false },
      forms: { cloned: 0, skipped: false },
      policies: { cloned: 0, skipped: false },
      taxonomies: { cloned: 0, skipped: false },
    };

    if ((await this.countRows(tx, workflow, eq(workflow.tenantId, tenantId))) === 0) {
      const workflows = await tx.select().from(workflow).where(isNull(workflow.tenantId));
      const workflowId = new Map<string, string>();
      for (const w of workflows) workflowId.set(w.id, randomUUID());
      if (workflows.length > 0) {
        await tx.insert(workflow).values(workflows.map((w) => ({
            id: workflowId.get(w.id) as string,
            tenantId,
            name: w.name,
            description: w.description,
            entityType: w.entityType,
            config: w.config,
            isActive: w.isActive,
            createdAt: w.createdAt,
            updatedAt: w.updatedAt,
          })));

        const steps = await tx.select().from(workflowStep).where(isNull(workflowStep.tenantId));
        const stepId = new Map<string, string>();
        for (const s of steps) stepId.set(s.id, randomUUID());
        if (steps.length > 0) {
          await tx.insert(workflowStep).values(steps.map((s) => ({
              id: stepId.get(s.id) as string,
              tenantId,
              workflowId: workflowId.get(s.workflowId) as string,
              name: s.name,
              description: s.description,
              stepType: s.stepType,
              order: s.order,
              isInitial: s.isInitial,
              isFinal: s.isFinal,
              config: s.config,
              createdAt: s.createdAt,
              updatedAt: s.updatedAt,
            })));

          const approvers = await tx.select().from(workflowStepApprover).where(isNull(workflowStepApprover.tenantId));
          if (approvers.length > 0) {
            await tx.insert(workflowStepApprover).values(approvers.map((a) => ({
                tenantId,
                stepId: stepId.get(a.stepId) as string,
                approverType: a.approverType,
                approverId: a.approverId,
                isRequired: a.isRequired,
                approvalOrder: a.approvalOrder,
                createdAt: a.createdAt,
                updatedAt: a.updatedAt,
              })));
          }

          const transitions = await tx.select().from(workflowTransition).where(isNull(workflowTransition.tenantId));
          if (transitions.length > 0) {
            await tx.insert(workflowTransition).values(transitions.map((t) => ({
                tenantId,
                workflowId: workflowId.get(t.workflowId) as string,
                fromStepId: stepId.get(t.fromStepId) as string,
                toStepId: stepId.get(t.toStepId) as string,
                name: t.name,
                description: t.description,
                action: t.action,
                conditions: t.conditions,
                config: t.config,
                createdAt: t.createdAt,
                updatedAt: t.updatedAt,
              })));
          }
        }
      }
      outcome.workflows = { cloned: workflows.length, skipped: false };
    } else {
      outcome.workflows = { cloned: 0, skipped: true };
    }

    if ((await this.countRows(tx, form, eq(form.tenantId, tenantId))) === 0) {
      const forms = await tx.select().from(form).where(isNull(form.tenantId));
      const formId = new Map<string, string>();
      for (const f of forms) formId.set(f.id, randomUUID());
      if (forms.length > 0) {
        await tx.insert(form).values(forms.map((f) => ({
            id: formId.get(f.id) as string,
            tenantId,
            name: f.name,
            description: f.description,
            module: f.module,
            storageType: f.storageType,
            targetTable: f.targetTable,
            columnMapping: f.columnMapping,
            isRecurring: f.isRecurring,
            recurrencePattern: f.recurrencePattern,
            workflowEnabled: f.workflowEnabled,
            workflowStatuses: f.workflowStatuses,
            isActive: f.isActive,
            createdAt: f.createdAt,
            updatedAt: f.updatedAt,
          })));

        const fields = await tx.select().from(formField).where(isNull(formField.tenantId));
        if (fields.length > 0) {
          await tx.insert(formField).values(fields.map((f) => ({
              tenantId,
              formId: formId.get(f.formId) as string,
              fieldKey: f.fieldKey,
              fieldLabel: f.fieldLabel,
              fieldType: f.fieldType,
              fieldOptions: f.fieldOptions,
              isRequired: f.isRequired,
              validationRules: f.validationRules,
              displayOrder: f.displayOrder,
              createdAt: f.createdAt,
              updatedAt: f.updatedAt,
            })));
        }
      }
      outcome.forms = { cloned: forms.length, skipped: false };
    } else {
      outcome.forms = { cloned: 0, skipped: true };
    }

    if ((await this.countRows(tx, policy, eq(policy.tenantId, tenantId))) === 0) {
      const policies = await tx.select().from(policy).where(isNull(policy.tenantId));
      if (policies.length > 0) {
        await tx.insert(policy).values(policies.map((p) => ({
            tenantId,
            module: p.module,
            policyKey: p.policyKey,
            scopeType: p.scopeType,
            scopeId: p.scopeId,
            priority: p.priority,
            configJson: p.configJson,
            effectiveFrom: p.effectiveFrom,
            effectiveTo: p.effectiveTo,
            isActive: p.isActive,
            documentId: p.documentId,
            documentVersion: p.documentVersion,
            requireAcknowledgement: p.requireAcknowledgement,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          })));
      }
      outcome.policies = { cloned: policies.length, skipped: false };
    } else {
      outcome.policies = { cloned: 0, skipped: true };
    }

    if ((await this.countRows(tx, taxonomy, eq(taxonomy.tenantId, tenantId))) === 0) {
      const taxonomies = await tx.select().from(taxonomy).where(isNull(taxonomy.tenantId));
      const taxonomyId = new Map<string, string>();
      for (const t of taxonomies) taxonomyId.set(t.id, randomUUID());
      if (taxonomies.length > 0) {
        await tx.insert(taxonomy).values(taxonomies.map((t) => ({
            id: taxonomyId.get(t.id) as string,
            tenantId,
            key: t.key,
            name: t.name,
            description: t.description,
            module: t.module,
            renderType: t.renderType,
            isActive: t.isActive,
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
          })));

        const terms = await tx.select().from(taxonomyTerm).where(isNull(taxonomyTerm.tenantId));
        if (terms.length > 0) {
          await tx.insert(taxonomyTerm).values(terms.map((t) => ({
              tenantId,
              taxonomyId: taxonomyId.get(t.taxonomyId) as string,
              value: t.value,
              label: t.label,
              sortOrder: t.sortOrder,
              isActive: t.isActive,
              metadata: t.metadata,
              createdAt: t.createdAt,
              updatedAt: t.updatedAt,
            })));
        }
      }
      outcome.taxonomies = { cloned: taxonomies.length, skipped: false };
    } else {
      outcome.taxonomies = { cloned: 0, skipped: true };
    }

    return outcome;
  }

  private async findTenantBySlug(slug: string) {
    const [row] = await this.db.client.select().from(tenant).where(eq(tenant.slug, slug)).limit(1);
    return row ?? null;
  }

  private async findWorkspaceProfileByEmail(email: string) {
    const [row] = await this.db.client.select().from(profile).where(eq(profile.email, email)).limit(1);
    return row ?? null;
  }

  private async findProfileByUsername(username: string) {
    const [row] = await this.db.client.select().from(profile).where(eq(profile.username, username)).limit(1);
    return row ?? null;
  }

  private async countRows(tx: Parameters<Parameters<AppDb['transaction']>[0]>[0], table: any, where: any) {
    const [row] = await tx.select({ value: count() }).from(table).where(where);
    return row.value;
  }

  private normalizeWorkspaceSlug(value: string) {
    const slug = value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-_]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');

    if (!slug || slug.length < 2) throw new BadRequestException('A valid workspace slug is required');
    if (slug.length > 100) throw new BadRequestException('Workspace slug is too long');
    return slug;
  }

  private async findTenant(id: bigint) {
    const [tenantRecord] = await this.db.client.select().from(tenant).where(eq(tenant.id, id)).limit(1);
    return tenantRecord ?? null;
  }

  private async findProfileByEmail(email: string) {
    const [user] = await this.db.client
      .select({ id: profile.id, status: profile.status })
      .from(profile)
      .where(eq(profile.email, email))
      .limit(1);
    return user ?? null;
  }

  private async findMembership(tenantId: bigint, profileId: bigint) {
    const [membership] = await this.db.client
      .select()
      .from(tenantMembership)
      .where(and(eq(tenantMembership.tenantId, tenantId), eq(tenantMembership.profileId, profileId)))
      .limit(1);
    return membership ?? null;
  }

  private async findActiveMembership(tenantId: bigint, profileId: bigint) {
    const [membership] = await this.db.client
      .select()
      .from(tenantMembership)
      .where(and(
        eq(tenantMembership.tenantId, tenantId),
        eq(tenantMembership.profileId, profileId),
        eq(tenantMembership.status, 'active'),
      ))
      .limit(1);
    return membership ?? null;
  }

  private async queryRaw<T>(statement: SQL): Promise<T[]> {
    const result = await this.db.client.execute(statement) as { rows?: T[] } | T[];
    return Array.isArray(result) ? result : result.rows ?? [];
  }
}
