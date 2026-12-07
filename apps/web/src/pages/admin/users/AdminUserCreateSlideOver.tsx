import { SelectBox } from "@/components/ui/select";
import { useEffect, useState } from "react";
import { useToast } from "@/shared";
import {
  SlideOver,
  SlideOverHeader,
  SlideOverContent,
  SlideOverFooter,
} from "@/shared/components/ui/SlideOver";
import { adminUsersApi, resourceApi, httpRequest } from "@/shared/lib/core";
import DirectPermissionsPicker, { type PermissionItem } from "./DirectPermissionsPicker";
import type { RoleOption } from "@stanforte/shared";
import type { OrganizationItem } from "@/shared";
import { User, Building2, Shield, Mail, Check, X, Key } from "lucide-react";

type Props = {
  onClose: () => void;
  onCreated: () => void;
};

export default function AdminUserCreateSlideOver({ onClose, onCreated }: Props) {
  const { showToast } = useToast();

  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [type, setType] = useState("staff");
  const [selectedRoles, setSelectedRoles] = useState<string[]>(["staff"]);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [allPermissions, setAllPermissions] = useState<PermissionItem[]>([]);
  const [showDirectPerms, setShowDirectPerms] = useState(false);
  const [organizationId, setOrganizationId] = useState("");
  const [sendInvite, setSendInvite] = useState(true);
  const [saving, setSaving] = useState(false);

  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationItem[]>([]);

  useEffect(() => {
    Promise.all([
      adminUsersApi.listRoleOptions().catch(() => []),
      resourceApi.listOrganizations().catch(() => []),
      httpRequest<any>("/admin/rbac/permissions").catch(() => null),
    ]).then(([roleData, orgData, permRes]) => {
      setRoles(roleData);
      setOrganizations(orgData);
      const permItems: PermissionItem[] = Array.isArray(permRes?.data?.items)
        ? permRes.data.items
        : Array.isArray(permRes?.items)
          ? permRes.items
          : [];
      setAllPermissions(permItems);
      if (orgData.length > 0 && !organizationId) {
        setOrganizationId(String(orgData[0].id));
      }
    });
  }, []);

  function toggleRole(slug: string) {
    setSelectedRoles((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  }

  function togglePermission(slug: string) {
    setSelectedPermissions((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  }

  async function handleSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!email.trim()) {
      showToast("Please enter a valid work email address.", "error");
      return;
    }
    if (!organizationId) {
      showToast("Please select a primary organization entity.", "error");
      return;
    }
    try {
      setSaving(true);
      const user = await adminUsersApi.createUser({
        email: email.trim(),
        first_name: firstName.trim() || undefined,
        last_name: lastName.trim() || undefined,
        type,
        status: "pending",
        organization_id: organizationId,
      });
      if (selectedRoles.length > 0) {
        await adminUsersApi.setUserRoles(user.id, selectedRoles);
      }
      if (selectedPermissions.length > 0) {
        await httpRequest(`/admin/rbac/users/${user.id}/permissions`, {
          method: "POST",
          body: { permission_slugs: selectedPermissions },
        });
      }
      if (sendInvite) {
        await adminUsersApi.sendUserInvite(user.id);
      }
      showToast(
        sendInvite
          ? `User created and activation invite sent to ${user.email}.`
          : `User account created for ${user.email}.`,
        "success",
      );
      onCreated();
    } catch (err: any) {
      showToast(err?.message || "Failed to create user account.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SlideOver isOpen onClose={onClose} size="lg">
      <SlideOverHeader
        title="Provision User Account"
        subtitle="IT identity provisioning: create work email, send activation invite, and assign roles or granular access. HR can then complete the employee profile."
        onClose={onClose}
      />

      <form onSubmit={handleSubmit} className="flex-1 flex flex-col justify-between overflow-y-auto">
        <SlideOverContent className="space-y-6 p-6">
          {/* Section 1: User Identity */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-neutral-100 text-xs font-medium text-neutral-900">
              <User className="h-4 w-4 text-[#C2410C]" />
              Staff Identity & Details
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Work Email Address <span className="text-rose-500">*</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="colleague@stanforteedge.com"
                required
                className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-medium text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#C2410C]/20 focus:border-[#C2410C]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  First Name
                </label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="e.g., Daniel"
                  className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-medium text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#C2410C]/20 focus:border-[#C2410C]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Last Name
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="e.g., Owonikoko"
                  className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-medium text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#C2410C]/20 focus:border-[#C2410C]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Account Classification
              </label>
              <SelectBox
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#C2410C]/20 focus:border-[#C2410C]"
              >
                <option value="staff">Staff / Full-time Employee</option>
                <option value="vendor">Vendor / External Partner</option>
                <option value="client">Client / Customer</option>
                <option value="board_member">Board Member / Advisor</option>
              </SelectBox>
            </div>
          </div>

          {/* Section 2: Organization Entity */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-2 pb-2 border-b border-neutral-100 text-xs font-medium text-neutral-900">
              <Building2 className="h-4 w-4 text-neutral-700" />
              Primary Legal Organization
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Primary Organization <span className="text-rose-500">*</span>
              </label>
              <SelectBox
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                required
                className="w-full px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#C2410C]/20 focus:border-[#C2410C]"
              >
                <option value="">Select legal organization...</option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} {org.code ? `(${org.code})` : ""}
                  </option>
                ))}
              </SelectBox>
              <p className="text-xs text-neutral-400 mt-1">
                Establishes the default cost center, tenant permissions, and reporting lines.
              </p>
            </div>
          </div>

          {/* Section 3: Granular Roles */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-2 pb-2 border-b border-neutral-100 text-xs font-medium text-neutral-900">
              <Shield className="h-4 w-4 text-neutral-700" />
              Role & Capability Assignment
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pr-1">
              {roles.map((r) => (
                <label
                  key={r.slug}
                  className="flex items-center gap-3 p-2.5 rounded-xl border border-neutral-100 hover:border-neutral-200 hover:bg-neutral-50/50 cursor-pointer transition"
                >
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(r.slug)}
                    onChange={() => toggleRole(r.slug)}
                    className="w-4 h-4 rounded text-[#C2410C] border-neutral-300 focus:ring-[#C2410C]"
                  />
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-neutral-800 block truncate">{r.name}</span>
                    <span className="text-xs text-neutral-400 font-mono">{r.slug}</span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Section 3b: Direct Granular Permissions */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
              <div className="flex items-center gap-2 text-xs font-medium text-neutral-900">
                <Key className="h-4 w-4 text-[#C2410C]" />
                <span>Direct Granular Permissions</span>
                {selectedPermissions.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-orange-50 text-[#C2410C] text-[11px] font-semibold">
                    {selectedPermissions.length} selected
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowDirectPerms((v) => !v)}
                className="text-xs font-medium text-[#C2410C] hover:underline"
              >
                {showDirectPerms ? "Hide permissions" : "Grant specific access"}
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              Optionally grant individual actions (e.g. <span className="font-mono">users.create</span> or <span className="font-mono">finance.view</span>) without assigning a full admin role.
            </p>
            {showDirectPerms && (
              <DirectPermissionsPicker
                permissions={allPermissions}
                selectedSlugs={selectedPermissions}
                onToggle={togglePermission}
                compact
              />
            )}
          </div>

          {/* Section 4: Invite & Activation */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-2 pb-2 border-b border-neutral-100 text-xs font-medium text-neutral-900">
              <Mail className="h-4 w-4 text-emerald-600" />
              Activation & Onboarding Invitation
            </div>

            <label className="flex items-start gap-3 p-3 rounded-xl border border-emerald-100 bg-emerald-50/40 cursor-pointer">
              <input
                type="checkbox"
                checked={sendInvite}
                onChange={(e) => setSendInvite(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-[#C2410C] border-neutral-300 focus:ring-[#C2410C]"
              />
              <div>
                <span className="text-xs font-medium text-emerald-950 block">
                  Send welcome email invitation immediately
                </span>
                <span className="text-xs text-emerald-800/80">
                  The user will receive a secure token to set their password and sign in.
                </span>
              </div>
            </label>
          </div>
        </SlideOverContent>

        <SlideOverFooter className="p-4 bg-neutral-50 border-t border-neutral-100 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-neutral-200 text-neutral-700 font-semibold text-xs hover:bg-white transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white font-medium text-xs shadow-sm transition flex items-center gap-2"
          >
            {saving ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            <span>{sendInvite ? "Onboard & Send Invite" : "Create User Account"}</span>
          </button>
        </SlideOverFooter>
      </form>
    </SlideOver>
  );
}
