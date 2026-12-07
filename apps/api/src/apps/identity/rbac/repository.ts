import { SQL, and, asc, count, eq, ilike, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { DbService } from '$core/db';
import { AuthService } from '$apps/identity/auth/repository';
import { TenantContextService } from '$core/auth/tenant-context.service';
import { paginatedResponse } from '$core/pagination';
import { parseBigIntId } from '$core/utils';
import { TenantContext } from '$core/auth/tenant-context';
import type {
  AssignUserRoleIds,
  CreatePermission,
  CreateRole,
  SetRolePermissions,
  SetUserPermissions,
  UpdatePermission,
  UpdateRole,
} from '@stanforte/contract';
import {
  role as roleTable,
  permission as permissionTable,
  rolePermission,
  userRole as userRoleTable,
  userPermission as userPermissionTable,
} from '$apps/identity/rbac/model';
import { GRANULAR_PERMISSIONS_CATALOG } from './granular-permissions';
import { profile } from '$apps/identity/users/model';
import { organization } from '$apps/hr/organizations/model';
import { tenantMembership } from '$apps/tenancy/model';
import { BadRequestException, ForbiddenException, NotFoundException } from '$core/errors';

export class RbacService {
  private static granularInitPromise: Promise<void> | null = null;

  constructor(
    private readonly db: DbService,
    private readonly tenantContext: TenantContextService,
    private readonly auth: AuthService,
  ) {}

  private ensureGranularPermissionsAndTable(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || typeof (this.db.client as any)?.execute !== 'function') {
      return Promise.resolve();
    }
    if (!RbacService.granularInitPromise) {
      RbacService.granularInitPromise = (async () => {
        await this.db.client.execute(sql`
          CREATE TABLE IF NOT EXISTS sta_user_permissions (
            id bigserial PRIMARY KEY,
            tenant_id bigint NOT NULL REFERENCES sta_tenants(id) ON DELETE CASCADE,
            profile_id bigint NOT NULL REFERENCES sta_profiles(id) ON DELETE CASCADE,
            permission_id bigint NOT NULL REFERENCES sta_permissions(id) ON DELETE CASCADE,
            granted_by bigint REFERENCES sta_profiles(id) ON DELETE SET NULL,
            created_at timestamp(6) NOT NULL DEFAULT now()
          )
        `);
        await this.db.client.execute(sql`
          CREATE UNIQUE INDEX IF NOT EXISTS user_permission_tenant_profile_perm_unique
            ON sta_user_permissions (tenant_id, profile_id, permission_id)
        `);
        await this.db.client.execute(sql`
          CREATE INDEX IF NOT EXISTS "userPermission_index_tenantId_profileId"
            ON sta_user_permissions (tenant_id, profile_id)
        `);

        const existingGlobal = await this.db.client
          .select({ slug: permissionTable.slug })
          .from(permissionTable)
          .where(isNull(permissionTable.tenantId));
        const existingSlugs = new Set(
          existingGlobal
            .map((p) => (typeof p?.slug === 'string' ? p.slug.trim().toLowerCase() : ''))
            .filter(Boolean),
        );
        const now = new Date();
        const missing = GRANULAR_PERMISSIONS_CATALOG.filter(
          (spec) => !existingSlugs.has(spec.slug.toLowerCase()),
        );
        if (missing.length > 0) {
          await this.db.client
            .insert(permissionTable)
            .values(
              missing.map((spec) => ({
                tenantId: null,
                name: spec.name,
                slug: spec.slug,
                module: spec.module,
                description: spec.description,
                createdAt: now,
                updatedAt: now,
              })),
            )
            .onConflictDoNothing();
        }
      })().catch((err) => {
        RbacService.granularInitPromise = null;
        throw err;
      });
    }
    return RbacService.granularInitPromise;
  }

private templateScopeCondition(table: typeof roleTable | typeof permissionTable, tid?: bigint): SQL | undefined {
    if (!tid) return undefined;
    return or(eq(table.tenantId, tid), isNull(table.tenantId)) as SQL;
  }

  async getOverview(includeInactive = false, tenant?: TenantContext) {
    await this.ensureGranularPermissionsAndTable();
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const permCond = this.templateScopeCondition(permissionTable, tid);
    const isActiveCond = includeInactive ? undefined : eq(roleTable.isActive, true);

    const [roleCount, permissionCount, userProfileIds] = await Promise.all([
      this.db.client.select({ value: count() }).from(roleTable).where(and(isActiveCond, roleCond)),
      this.db.client.select({ value: count() }).from(permissionTable).where(permCond),
      tid
        ? this.db.client
            .selectDistinct({ profileId: userRoleTable.profileId })
            .from(userRoleTable)
            .where(eq(userRoleTable.tenantId, tid))
        : ([] as any[]),
    ]);

    return {
      roles: Number(roleCount[0]?.value ?? 0),
      permissions: Number(permissionCount[0]?.value ?? 0),
      assigned_users: userProfileIds.length,
    };
  }

  async listRoles(includeInactive = false, tenant?: TenantContext) {
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const conditions: SQL[] = [];
    if (!includeInactive) conditions.push(eq(roleTable.isActive, true));
    const roleCond = this.templateScopeCondition(roleTable, tid);
    if (roleCond) conditions.push(roleCond);

    const roles = await this.db.client
      .select()
      .from(roleTable)
      .where(and(...conditions))
      .orderBy(asc(roleTable.name));
    const roleIds = roles.map((r) => r.id);

    const [permRows, userRoleRows] = await Promise.all([
      roleIds.length
        ? this.db.client
            .select({ roleId: rolePermission.roleId, perm: permissionTable })
            .from(rolePermission)
            .leftJoin(permissionTable, eq(rolePermission.permissionId, permissionTable.id))
            .where(inArray(rolePermission.roleId, roleIds))
        : ([] as any[]),
      roleIds.length
        ? this.db.client
            .select({ ur: userRoleTable, user: profile, org: organization })
            .from(userRoleTable)
            .leftJoin(profile, eq(userRoleTable.profileId, profile.id))
            .leftJoin(organization, eq(userRoleTable.organizationId, organization.id))
            .where(and(inArray(userRoleTable.roleId, roleIds), tid ? eq(userRoleTable.tenantId, tid) : undefined))
            .orderBy(asc(userRoleTable.profileId))
        : ([] as any[]),
    ]);

    const permByRole = new Map(
      roleIds.map((id) => [
        id,
        permRows
          .filter((p) => p.roleId === id)
          .map((p) => ({
            id: p.perm?.id?.toString() ?? '',
            name: p.perm?.name ?? '',
            slug: p.perm?.slug ?? '',
            module: p.perm?.module,
          })),
      ]),
    );
    const usersByRole = new Map(
      roleIds.map((id) => [
        id,
        userRoleRows
          .filter((u) => u.ur.roleId === id)
          .map((u) => ({
            profile_id: u.user?.id?.toString() ?? '',
            email: u.user?.email ?? '',
            username: u.user?.username,
            organization: u.org
              ? { id: u.org.id.toString(), name: u.org.name, code: u.org.code }
              : null,
            is_primary_role: u.ur.isPrimaryRole,
          })),
      ]),
    );

    const items = roles.map((r) => ({
      id: r.id.toString(),
      name: r.name,
      slug: r.slug,
      description: r.description,
      is_active: r.isActive,
      created_at: r.createdAt,
      updated_at: r.updatedAt,
      permissions: permByRole.get(r.id) ?? [],
      users: usersByRole.get(r.id) ?? [],
    }));

    return paginatedResponse(items, { page: 1, per_page: Math.max(1, items.length), total: items.length });
  }

  async createRole(dto: CreateRole, tenant?: TenantContext) {
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const slug = this.normalizeSlug(dto.slug ?? dto.name);
    await this.ensureRoleSlugAvailable(slug);

    const permissionIds = this.parseIds(dto.permission_ids ?? [], 'permission id');
    if (permissionIds.length > 0) {
      await this.ensurePermissionsExist(permissionIds, tid);
    }

    const now = new Date();
    const [created] = await this.db.client
      .insert(roleTable)
      .values({
        name: dto.name.trim(),
        slug,
        description: dto.description,
        isActive: dto.is_active ?? true,
        tenantId: tid ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (permissionIds.length > 0) {
      await this.db.client
        .insert(rolePermission)
        .values(permissionIds.map((permissionId) => ({ roleId: created.id, permissionId })))
        .onConflictDoNothing();
    }

    this.auth.clearRbacStateCache();
    return this.getRoleById(created.id, tid);
  }

  async updateRole(roleId: string, dto: UpdateRole, tenant?: TenantContext) {
    const id = parseBigIntId(roleId, 'role id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const [existing] = await this.db.client
      .select()
      .from(roleTable)
      .where(and(eq(roleTable.id, id), roleCond))
      .limit(1);
    if (!existing) throw new NotFoundException('Role not found');
    if (existing.isSystem || existing.tenantId === null) {
      throw new ForbiddenException('System roles cannot be modified');
    }

    const slug = dto.slug ? this.normalizeSlug(dto.slug) : undefined;
    if (slug && slug !== existing.slug) {
      await this.ensureRoleSlugAvailable(slug);
    }

    const data: {
      name?: string;
      slug?: string;
      description?: string;
      isActive?: boolean;
    } = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (slug !== undefined) data.slug = slug;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.is_active !== undefined) data.isActive = dto.is_active;

    await this.db.client
      .update(roleTable)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(roleTable.id, id));

    if (dto.permission_ids) {
      const permissionIds = this.parseIds(dto.permission_ids, 'permission id');
      await this.ensurePermissionsExist(permissionIds, tid);
      await this.db.client.transaction(async (tx) => {
        await tx.delete(rolePermission).where(eq(rolePermission.roleId, id));
        // An empty list is the documented way to clear a role's permissions;
        // values([]) throws in drizzle, so the insert has to be skipped.
        if (permissionIds.length > 0) {
          await tx
            .insert(rolePermission)
            .values(permissionIds.map((permissionId) => ({ roleId: id, permissionId })))
            .onConflictDoNothing();
        }
      });
    }

    this.auth.clearRbacStateCache();
    return this.getRoleById(id, tid);
  }

  async getRoleDeleteImpact(roleId: string, tenant?: TenantContext) {
    const id = parseBigIntId(roleId, 'role id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const [role] = await this.db.client
      .select()
      .from(roleTable)
      .where(and(eq(roleTable.id, id), roleCond))
      .limit(1);
    if (!role) throw new NotFoundException('Role not found');

    const assignments = await this.db.client
      .select({ ur: userRoleTable, user: profile, org: organization })
      .from(userRoleTable)
      .leftJoin(profile, eq(userRoleTable.profileId, profile.id))
      .leftJoin(organization, eq(userRoleTable.organizationId, organization.id))
      .where(and(eq(userRoleTable.roleId, id), tid ? eq(userRoleTable.tenantId, tid) : undefined))
      .orderBy(asc(userRoleTable.profileId));

    return {
      role: {
        id: role.id.toString(),
        name: role.name,
        slug: role.slug,
      },
      usage: {
        assignment_count: assignments.length,
        assignments: assignments.map((item) => ({
          id: item.ur.id.toString(),
          profile_id: item.ur.profileId.toString(),
          email: item.user?.email ?? '',
          username: item.user?.username,
          organization: item.org
            ? { id: item.org.id.toString(), name: item.org.name, code: item.org.code }
            : null,
        })),
      },
    };
  }

  async deleteRole(roleId: string, replacementRoleId?: string, tenant?: TenantContext) {
    const id = parseBigIntId(roleId, 'role id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const [role] = await this.db.client
      .select()
      .from(roleTable)
      .where(and(eq(roleTable.id, id), roleCond))
      .limit(1);
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) {
      throw new ForbiddenException('System roles cannot be deleted');
    }

    const assignments = await this.db.client
      .select({ id: userRoleTable.id, profileId: userRoleTable.profileId, organizationId: userRoleTable.organizationId, isPrimaryRole: userRoleTable.isPrimaryRole })
      .from(userRoleTable)
      .where(and(eq(userRoleTable.roleId, id), tid ? eq(userRoleTable.tenantId, tid) : undefined));

    let replacementId: bigint | null = null;
    if (assignments.length > 0 && !replacementRoleId) {
      throw new BadRequestException(
        `Role is assigned to ${assignments.length} user-role record(s). Provide replacement_role_id to reassign before delete.`,
      );
    }

    if (replacementRoleId) {
      replacementId = parseBigIntId(replacementRoleId, 'replacement role id');
      if (replacementId === id) {
        throw new BadRequestException('Replacement role must be different from role being deleted');
      }
      const replCond = this.templateScopeCondition(roleTable, tid);
      const [replacementRole] = await this.db.client
        .select({ id: roleTable.id })
        .from(roleTable)
        .where(and(eq(roleTable.id, replacementId), replCond))
        .limit(1);
      if (!replacementRole) throw new NotFoundException('Replacement role not found');
    }

    await this.db.client.transaction(async (tx) => {
      if (replacementId) {
        for (const assignment of assignments) {
          const [existingReplacement] = await tx
            .select()
            .from(userRoleTable)
            .where(
              and(
                eq(userRoleTable.profileId, assignment.profileId),
                eq(userRoleTable.roleId, replacementId),
                eq(userRoleTable.organizationId, assignment.organizationId),
                tid ? eq(userRoleTable.tenantId, tid) : undefined,
              ),
            )
            .limit(1);

          if (existingReplacement) {
            if (assignment.isPrimaryRole && !existingReplacement.isPrimaryRole) {
              await tx
                .update(userRoleTable)
                .set({ isPrimaryRole: true })
                .where(eq(userRoleTable.id, existingReplacement.id));
            }
            await tx.delete(userRoleTable).where(eq(userRoleTable.id, assignment.id));
            continue;
          }

          await tx
            .update(userRoleTable)
            .set({ roleId: replacementId, isPrimaryRole: assignment.isPrimaryRole })
            .where(eq(userRoleTable.id, assignment.id));
        }
      }

      await tx.delete(rolePermission).where(eq(rolePermission.roleId, id));
      await tx.delete(roleTable).where(eq(roleTable.id, id));
    });

    this.auth.clearRbacStateCache();
    return {
      success: true,
      reassigned_assignments: assignments.length,
    };
  }

  async setRolePermissions(roleId: string, dto: SetRolePermissions, tenant?: TenantContext) {
    const id = parseBigIntId(roleId, 'role id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const [role] = await this.db.client
      .select()
      .from(roleTable)
      .where(and(eq(roleTable.id, id), roleCond))
      .limit(1);
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem || role.tenantId === null) {
      throw new ForbiddenException('System role permissions cannot be modified');
    }

    const permissionIds = this.parseIds(dto.permission_ids, 'permission id');
    await this.ensurePermissionsExist(permissionIds, tid);

    await this.db.client.transaction(async (tx) => {
      await tx.delete(rolePermission).where(eq(rolePermission.roleId, id));
      if (permissionIds.length > 0) {
        await tx
          .insert(rolePermission)
          .values(permissionIds.map((permissionId) => ({ roleId: id, permissionId })))
          .onConflictDoNothing();
      }
      await tx.update(roleTable).set({ updatedAt: new Date() }).where(eq(roleTable.id, id));
    });

    this.auth.clearRbacStateCache();
    return this.getRoleById(id, tid);
  }

  async listPermissions(filters: { module?: string; search?: string }, tenant?: TenantContext) {
    await this.ensureGranularPermissionsAndTable();
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const conditions: SQL[] = [];
    const permScope = this.templateScopeCondition(permissionTable, tid);
    if (permScope) conditions.push(permScope);
    if (filters.module) conditions.push(eq(permissionTable.module, filters.module));
    if (filters.search) {
      const search = `%${filters.search}%`;
      const searchCond = or(ilike(permissionTable.name, search), ilike(permissionTable.slug, search));
      if (searchCond) conditions.push(searchCond as SQL);
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const perms = await this.db.client
      .select()
      .from(permissionTable)
      .where(where)
      .orderBy(asc(permissionTable.module), asc(permissionTable.name));
    const permIds = perms.map((p) => p.id);
    // Role rows must be tenant-scoped too, otherwise the payload leaks the
    // names of roles owned by other tenants.
    const roleScope = this.templateScopeCondition(roleTable, tid);

    const rolePermRows = permIds.length
      ? await this.db.client
          .select({ permissionId: rolePermission.permissionId, role: roleTable })
          .from(rolePermission)
          .leftJoin(roleTable, eq(rolePermission.roleId, roleTable.id))
          .where(and(inArray(rolePermission.permissionId, permIds), roleScope))
      : ([] as any[]);

    const rolesByPerm = new Map(
      permIds.map((id) => [
        id,
        rolePermRows
          .filter((r) => r.permissionId === id)
          .map((r) => ({
            id: r.role?.id?.toString() ?? '',
            name: r.role?.name ?? '',
            slug: r.role?.slug ?? '',
          })),
      ]),
    );

    return perms.map((perm) => ({
      id: perm.id.toString(),
      name: perm.name,
      slug: perm.slug,
      description: perm.description,
      module: perm.module,
      created_at: perm.createdAt,
      updated_at: perm.updatedAt,
      roles: rolesByPerm.get(perm.id) ?? [],
    }));
  }

  async createPermission(dto: CreatePermission) {
    const slug = this.normalizeSlug(dto.slug ?? dto.name);
    const tid = this.tenantContext.currentTenantId();
    const permCond = this.templateScopeCondition(permissionTable, tid);
    const [existingPerm] = await this.db.client
      .select()
      .from(permissionTable)
      .where(and(eq(permissionTable.slug, slug), permCond))
      .limit(1);
    if (existingPerm) throw new BadRequestException('Permission slug already exists');

    const now = new Date();
    const [created] = await this.db.client
      .insert(permissionTable)
      .values({
        name: dto.name.trim(),
        slug,
        description: dto.description,
        module: dto.module,
        tenantId: tid ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    this.auth.clearRbacStateCache();
    return {
      id: created.id.toString(),
      name: created.name,
      slug: created.slug,
      description: created.description,
      module: created.module,
      created_at: created.createdAt,
      updated_at: created.updatedAt,
    };
  }

  async getPermissionDeleteImpact(permissionId: string, tenant?: TenantContext) {
    const id = parseBigIntId(permissionId, 'permission id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const permCond = this.templateScopeCondition(permissionTable, tid);
    const [perm] = await this.db.client
      .select()
      .from(permissionTable)
      .where(and(eq(permissionTable.id, id), permCond))
      .limit(1);
    if (!perm) throw new NotFoundException('Permission not found');

    const roleRows = await this.db.client
      .select({ role: roleTable })
      .from(rolePermission)
      .leftJoin(roleTable, eq(rolePermission.roleId, roleTable.id))
      .where(and(eq(rolePermission.permissionId, id), this.templateScopeCondition(roleTable, tid)))
      .orderBy(asc(roleTable.name));

    return {
      permission: {
        id: perm.id.toString(),
        name: perm.name,
        slug: perm.slug,
        module: perm.module,
      },
      usage: {
        role_count: roleRows.length,
        roles: roleRows.map((item) => ({
          id: item.role?.id?.toString() ?? '',
          name: item.role?.name ?? '',
          slug: item.role?.slug ?? '',
        })),
      },
    };
  }

  async updatePermission(permissionId: string, dto: UpdatePermission) {
    const id = parseBigIntId(permissionId, 'permission id');
    const tid = this.tenantContext.currentTenantId();
    const permCond = this.templateScopeCondition(permissionTable, tid);
    const [existing] = await this.db.client
      .select()
      .from(permissionTable)
      .where(and(eq(permissionTable.id, id), permCond))
      .limit(1);
    if (!existing) throw new NotFoundException('Permission not found');

    const slug = dto.slug ? this.normalizeSlug(dto.slug) : undefined;
    if (slug && slug !== existing.slug) {
      const [slugExists] = await this.db.client
        .select()
        .from(permissionTable)
        .where(and(eq(permissionTable.slug, slug), permCond))
        .limit(1);
      if (slugExists) throw new BadRequestException('Permission slug already exists');
    }

    const data: { name?: string; slug?: string; description?: string; module?: string } = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (slug !== undefined) data.slug = slug;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.module !== undefined) data.module = dto.module;

    const [updated] = await this.db.client
      .update(permissionTable)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(permissionTable.id, id))
      .returning();

    this.auth.clearRbacStateCache();
    return {
      id: updated.id.toString(),
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      module: updated.module,
      created_at: updated.createdAt,
      updated_at: updated.updatedAt,
    };
  }

  async deletePermission(permissionId: string, replacementPermissionId?: string) {
    const id = parseBigIntId(permissionId, 'permission id');
    const tid = this.tenantContext.currentTenantId();
    const permCond = this.templateScopeCondition(permissionTable, tid);
    const [existing] = await this.db.client
      .select()
      .from(permissionTable)
      .where(and(eq(permissionTable.id, id), permCond))
      .limit(1);
    if (!existing) throw new NotFoundException('Permission not found');

    // Only roles visible in this tenant may be repointed; a permission can be
    // attached to roles of other tenants, and rewriting those would be a
    // cross-tenant mutation.
    const scopedRoleIds = tid
      ? (
          await this.db.client
            .select({ id: roleTable.id })
            .from(roleTable)
            .where(this.templateScopeCondition(roleTable, tid))
        ).map((role) => role.id)
      : null;
    const assignments = await this.db.client
      .select({ roleId: rolePermission.roleId })
      .from(rolePermission)
      .where(
        and(
          eq(rolePermission.permissionId, id),
          scopedRoleIds ? inArray(rolePermission.roleId, scopedRoleIds) : undefined,
        ),
      );
    const affectedRoleIds = Array.from(new Set(assignments.map((item) => item.roleId)));

    let replacementId: bigint | null = null;
    if (affectedRoleIds.length > 0) {
      if (!replacementPermissionId) {
        throw new BadRequestException(
          `Permission is assigned to ${affectedRoleIds.length} role(s). Provide replacement_permission_id to preserve role capabilities before delete.`,
        );
      }
      replacementId = parseBigIntId(replacementPermissionId, 'replacement permission id');
      if (replacementId === id) {
        throw new BadRequestException('Replacement permission must be different from permission being deleted');
      }
      const [replacement] = await this.db.client
        .select()
        .from(permissionTable)
        .where(and(eq(permissionTable.id, replacementId), permCond))
        .limit(1);
      if (!replacement) throw new NotFoundException('Replacement permission not found');
    }

    await this.db.client.transaction(async (tx) => {
      if (replacementId && affectedRoleIds.length > 0) {
        await tx
          .insert(rolePermission)
          .values(
            affectedRoleIds.map((roleId) => ({
              roleId,
              permissionId: replacementId as bigint,
            })),
          )
          .onConflictDoNothing();
      }

      await tx.delete(rolePermission).where(eq(rolePermission.permissionId, id));
      await tx.delete(permissionTable).where(eq(permissionTable.id, id));
    });

    this.auth.clearRbacStateCache();
    return {
      success: true,
      affected_roles: affectedRoleIds.length,
    };
  }

  async getUserRoles(profileId: string, tenant?: TenantContext) {
    const id = parseBigIntId(profileId, 'profile id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();

    if (tid) {
      const [membership] = await this.db.client
        .select()
        .from(tenantMembership)
        .where(and(eq(tenantMembership.tenantId, tid), eq(tenantMembership.profileId, id), eq(tenantMembership.status, 'active')))
        .limit(1);
      if (!membership) throw new NotFoundException('Profile not found');
    }

    const [prof] = await this.db.client
      .select()
      .from(profile)
      .where(eq(profile.id, id))
      .limit(1);
    if (!prof) throw new NotFoundException('Profile not found');

    const urRows = await this.db.client
      .select({ ur: userRoleTable, role: roleTable, org: organization })
      .from(userRoleTable)
      .leftJoin(roleTable, eq(userRoleTable.roleId, roleTable.id))
      .leftJoin(organization, eq(userRoleTable.organizationId, organization.id))
      .where(and(eq(userRoleTable.profileId, id), tid ? eq(userRoleTable.tenantId, tid) : undefined))
      .orderBy(asc(userRoleTable.roleId));

    const roleIds = Array.from(new Set(urRows.map((r) => r.role?.id).filter(Boolean) as bigint[]));
    const permRows = roleIds.length
      ? await this.db.client
          .select({ roleId: rolePermission.roleId, perm: permissionTable })
          .from(rolePermission)
          .leftJoin(permissionTable, eq(rolePermission.permissionId, permissionTable.id))
          .where(inArray(rolePermission.roleId, roleIds))
      : ([] as any[]);

    const permByRole = new Map(
      roleIds.map((id) => [
        id,
        permRows
          .filter((p) => p.roleId === id)
          .map((p) => ({
            id: p.perm?.id?.toString() ?? '',
            slug: p.perm?.slug ?? '',
            name: p.perm?.name ?? '',
          })),
      ]),
    );

    return {
      profile: {
        id: prof.id.toString(),
        email: prof.email,
        username: prof.username,
        first_name: prof.firstName,
        last_name: prof.lastName,
      },
      roles: urRows.map((ur) => ({
        role_id: ur.role?.id?.toString() ?? '',
        name: ur.role?.name ?? '',
        slug: ur.role?.slug ?? '',
        organization: ur.org
          ? { id: ur.org.id.toString(), name: ur.org.name, code: ur.org.code }
          : null,
        is_primary_role: ur.ur.isPrimaryRole,
        permissions: permByRole.get(ur.ur.roleId) ?? [],
      })),
    };
  }

  async assignUserRoles(profileId: string, dto: AssignUserRoleIds, tenant?: TenantContext) {
    const id = parseBigIntId(profileId, 'profile id');
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    const [prof] = await this.db.client
      .select()
      .from(profile)
      .where(eq(profile.id, id))
      .limit(1);
    if (!prof) throw new NotFoundException('Profile not found');
    if (tid) {
      const [membership] = await this.db.client
        .select()
        .from(tenantMembership)
        .where(and(eq(tenantMembership.tenantId, tid), eq(tenantMembership.profileId, id), eq(tenantMembership.status, 'active')))
        .limit(1);
      if (!membership) throw new NotFoundException('Profile not found');
    }

    const roleIds = Array.from(new Set(this.parseIds(dto.role_ids, 'role id')));
    if (roleIds.length === 0) {
      throw new BadRequestException('At least one role must be provided');
    }

    const organizationId = dto.organization_id ? parseBigIntId(dto.organization_id, 'organization id') : null;
    if (organizationId) {
      const [org] = await this.db.client
        .select()
        .from(organization)
        .where(and(eq(organization.id, organizationId), tid ? eq(organization.tenantId, tid) : undefined))
        .limit(1);
      if (!org) throw new NotFoundException('Organization not found');
    } else if (tid) {
      // user_role.organization_id is nullable, so an omitted organization means
      // "tenant-wide assignments". Both the replace and the primary-flag reset
      // below have to cover the whole tenant in that case, otherwise roles of
      // other organizations would survive a replace_existing call.
      const [orgScoped] = await this.db.client
        .select({ id: userRoleTable.id })
        .from(userRoleTable)
        .where(and(eq(userRoleTable.tenantId, tid), isNotNull(userRoleTable.organizationId)))
        .limit(1);
      if (orgScoped) {
        throw new BadRequestException(
          'organization_id is required: the user already has organization-scoped role assignments in this tenant',
        );
      }
    }

    await this.ensureRolesExist(roleIds, tid);

    let primaryRoleId: bigint | null = null;
    if (dto.primary_role_id) {
      primaryRoleId = parseBigIntId(dto.primary_role_id, 'primary role id');
      if (!roleIds.some((roleId) => roleId === primaryRoleId)) {
        throw new BadRequestException('Primary role must be included in role_ids');
      }
    }

    await this.db.client.transaction(async (tx) => {
      if (dto.replace_existing) {
        const replaceWhere: SQL[] = [eq(userRoleTable.profileId, id)];
        if (tid) replaceWhere.push(eq(userRoleTable.tenantId, tid));
        if (organizationId) replaceWhere.push(eq(userRoleTable.organizationId, organizationId));
        await tx.delete(userRoleTable).where(and(...replaceWhere));
      }

      if (primaryRoleId) {
        const clearWhere: SQL[] = [eq(userRoleTable.profileId, id)];
        if (tid) clearWhere.push(eq(userRoleTable.tenantId, tid));
        if (organizationId) clearWhere.push(eq(userRoleTable.organizationId, organizationId));
        clearWhere.push(eq(userRoleTable.isPrimaryRole, true));
        await tx
          .update(userRoleTable)
          .set({ isPrimaryRole: false })
          .where(and(...clearWhere));
      }

      for (const roleId of roleIds) {
        const findWhere: SQL[] = [eq(userRoleTable.profileId, id), eq(userRoleTable.roleId, roleId)];
        if (tid) findWhere.push(eq(userRoleTable.tenantId, tid));
        if (organizationId) findWhere.push(eq(userRoleTable.organizationId, organizationId));
        const [existing] = await tx
          .select()
          .from(userRoleTable)
          .where(and(...findWhere))
          .limit(1);

        if (existing) {
          if (primaryRoleId && existing.roleId === primaryRoleId && !existing.isPrimaryRole) {
            await tx
              .update(userRoleTable)
              .set({ isPrimaryRole: true })
              .where(eq(userRoleTable.id, existing.id));
          }
          continue;
        }

        await tx.insert(userRoleTable).values({
          profileId: id,
          roleId,
          tenantId: tid as bigint,
          organizationId: organizationId ?? null,
          isPrimaryRole: primaryRoleId ? roleId === primaryRoleId : false,
        });
      }
    });

    this.auth.invalidateRbacState(id, tid);
    return this.getUserRoles(profileId, tenant);
  }

  private async getRoleById(id: bigint, tid?: bigint) {
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const [role] = await this.db.client
      .select()
      .from(roleTable)
      .where(and(eq(roleTable.id, id), roleCond))
      .limit(1);
    if (!role) throw new NotFoundException('Role not found');

    const perms = await this.db.client
      .select({ perm: permissionTable })
      .from(rolePermission)
      .leftJoin(permissionTable, eq(rolePermission.permissionId, permissionTable.id))
      .where(eq(rolePermission.roleId, id));

    return {
      id: role.id.toString(),
      name: role.name,
      slug: role.slug,
      description: role.description,
      is_active: role.isActive,
      created_at: role.createdAt,
      updated_at: role.updatedAt,
      permissions: perms.map((permission) => ({
        id: permission.perm?.id?.toString() ?? '',
        name: permission.perm?.name ?? '',
        slug: permission.perm?.slug ?? '',
        module: permission.perm?.module,
      })),
    };
  }

  private parseIds(values: string[], label: string): bigint[] {
    return values.map((value) => parseBigIntId(value, label));
  }

  private normalizeSlug(value: string) {
    const slug = value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-_]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');

    if (!slug) throw new BadRequestException('Slug is required');
    return slug;
  }

  private async ensureRoleSlugAvailable(slug: string) {
    const [existing] = await this.db.client
      .select({ id: roleTable.id })
      .from(roleTable)
      .where(eq(roleTable.slug, slug))
      .limit(1);
    if (existing) throw new BadRequestException('Role slug already exists');
  }

  private async ensurePermissionsExist(permissionIds: bigint[], tid?: bigint) {
    if (permissionIds.length === 0) return;
    const permCond = this.templateScopeCondition(permissionTable, tid);
    const found = await this.db.client
      .select({ id: permissionTable.id })
      .from(permissionTable)
      .where(and(inArray(permissionTable.id, permissionIds), permCond));
    if (found.length !== permissionIds.length) {
      throw new NotFoundException('One or more permissions were not found');
    }
  }

  async getUserPermissions(profileIdRaw: string, tenant?: TenantContext) {
    await this.ensureGranularPermissionsAndTable();
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    if (!tid) throw new BadRequestException('Tenant context is required');
    const profileId = parseBigIntId(profileIdRaw, 'profile id');

    const [directRows, roleRows] = await Promise.all([
      this.db.client
        .select({ perm: permissionTable })
        .from(userPermissionTable)
        .leftJoin(permissionTable, eq(userPermissionTable.permissionId, permissionTable.id))
        .where(and(eq(userPermissionTable.tenantId, tid), eq(userPermissionTable.profileId, profileId))),
      this.db.client
        .select({ roleId: userRoleTable.roleId, roleSlug: roleTable.slug })
        .from(userRoleTable)
        .leftJoin(roleTable, eq(userRoleTable.roleId, roleTable.id))
        .where(and(eq(userRoleTable.tenantId, tid), eq(userRoleTable.profileId, profileId))),
    ]);

    const roleIds = roleRows.map((r) => r.roleId);
    const rolePermRows = roleIds.length
      ? await this.db.client
          .select({ perm: permissionTable })
          .from(rolePermission)
          .leftJoin(permissionTable, eq(rolePermission.permissionId, permissionTable.id))
          .where(and(inArray(rolePermission.roleId, roleIds), or(eq(rolePermission.tenantId, tid), isNull(rolePermission.tenantId))))
      : ([] as Array<{ perm: typeof permissionTable.$inferSelect | null }>);

    const serialize = (p: typeof permissionTable.$inferSelect | null) =>
      p
        ? {
            id: p.id.toString(),
            name: p.name,
            slug: p.slug,
            module: p.module,
            description: p.description,
          }
        : null;

    const directPermissions = directRows
      .map((r) => serialize(r.perm))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
    const rolePermissions = rolePermRows
      .map((r) => serialize(r.perm))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    const effectiveSlugs = Array.from(
      new Set([
        ...rolePermissions.map((p) => p.slug),
        ...directPermissions.map((p) => p.slug),
      ]),
    );

    return {
      profile_id: profileId.toString(),
      direct_permissions: directPermissions,
      role_permissions: rolePermissions,
      effective_permissions: effectiveSlugs,
    };
  }

  async setUserPermissions(
    profileIdRaw: string,
    dto: SetUserPermissions,
    tenant?: TenantContext,
    actorId?: bigint | null,
  ) {
    await this.ensureGranularPermissionsAndTable();
    const tid = tenant?.tenantId ?? this.tenantContext.currentTenantId();
    if (!tid) throw new BadRequestException('Tenant context is required');
    const profileId = parseBigIntId(profileIdRaw, 'profile id');

    const [membership] = await this.db.client
      .select({ id: tenantMembership.id })
      .from(tenantMembership)
      .where(and(eq(tenantMembership.tenantId, tid), eq(tenantMembership.profileId, profileId)))
      .limit(1);
    if (!membership) throw new NotFoundException('User does not belong to this workspace');

    const permCond = this.templateScopeCondition(permissionTable, tid);
    const resolvedIds = new Set<bigint>();

    if (Array.isArray(dto.permission_ids) && dto.permission_ids.length > 0) {
      const parsedIds = this.parseIds(dto.permission_ids, 'permission id');
      await this.ensurePermissionsExist(parsedIds, tid);
      for (const pid of parsedIds) resolvedIds.add(pid);
    }

    if (Array.isArray(dto.permission_slugs) && dto.permission_slugs.length > 0) {
      const cleanSlugs = Array.from(new Set(dto.permission_slugs.map((s) => s.trim().toLowerCase()).filter(Boolean)));
      if (cleanSlugs.length > 0) {
        const rows = await this.db.client
          .select({ id: permissionTable.id })
          .from(permissionTable)
          .where(and(inArray(permissionTable.slug, cleanSlugs), permCond));
        for (const r of rows) resolvedIds.add(r.id);
      }
    }

    await this.db.client.transaction(async (tx) => {
      await tx
        .delete(userPermissionTable)
        .where(and(eq(userPermissionTable.tenantId, tid), eq(userPermissionTable.profileId, profileId)));

      if (resolvedIds.size > 0) {
        await tx
          .insert(userPermissionTable)
          .values(
            Array.from(resolvedIds).map((permissionId) => ({
              tenantId: tid,
              profileId,
              permissionId,
              grantedBy: actorId ?? null,
              createdAt: new Date(),
            })),
          )
          .onConflictDoNothing();
      }
    });

    this.auth.invalidateRbacState(profileId, tid);
    return this.getUserPermissions(profileId.toString(), tenant);
  }

  private async ensureRolesExist(roleIds: bigint[], tid?: bigint) {
    // Scope to the caller's tenant: without this a tenant could assign a role
    // that belongs to a different tenant (or a global template) by id.
    const roleCond = this.templateScopeCondition(roleTable, tid);
    const found = await this.db.client
      .select({ id: roleTable.id })
      .from(roleTable)
      .where(and(inArray(roleTable.id, roleIds), roleCond));
    if (found.length !== roleIds.length) {
      throw new NotFoundException('One or more roles were not found');
    }
  }
}
