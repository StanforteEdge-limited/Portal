import { useMemo, useState } from "react";
import { Key, Search } from "lucide-react";

export interface PermissionItem {
  id: string;
  name: string;
  slug: string;
  module?: string | null;
  description?: string | null;
}

interface Props {
  permissions: PermissionItem[];
  selectedSlugs: string[];
  inheritedSlugs?: string[];
  onToggle: (slug: string) => void;
  loading?: boolean;
  compact?: boolean;
}

export default function DirectPermissionsPicker({
  permissions,
  selectedSlugs,
  inheritedSlugs = [],
  onToggle,
  loading = false,
  compact = false,
}: Props) {
  const [search, setSearch] = useState("");
  const inheritedSet = useMemo(() => new Set(inheritedSlugs), [inheritedSlugs]);
  const selectedSet = useMemo(() => new Set(selectedSlugs), [selectedSlugs]);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? permissions.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.slug.toLowerCase().includes(q) ||
            (p.module || "").toLowerCase().includes(q) ||
            (p.description || "").toLowerCase().includes(q),
        )
      : permissions;

    const map = new Map<string, PermissionItem[]>();
    for (const perm of filtered) {
      const mod = (perm.module || "general").toLowerCase();
      const list = map.get(mod) ?? [];
      list.push(perm);
      map.set(mod, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [permissions, search]);

  if (loading) {
    return (
      <div className="py-6 text-center text-xs text-neutral-500">
        Loading granular permissions...
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search permissions (e.g. users.create, finance.view, approve)..."
          className="w-full pl-8 pr-3 py-2 rounded-xl border border-neutral-200 bg-white text-xs text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#C2410C]/20 focus:border-[#C2410C]"
        />
      </div>

      <div
        className={`space-y-3 overflow-y-auto pr-1 ${
          compact ? "max-h-60" : "max-h-96"
        }`}
      >
        {grouped.map(([mod, perms]) => (
          <div
            key={mod}
            className="rounded-xl border border-neutral-900/[0.08] bg-neutral-50/60 p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                <Key className="h-3 w-3 text-[#C2410C]" />
                {mod}
              </span>
              <span className="text-[10px] text-neutral-400">
                {perms.filter((p) => selectedSet.has(p.slug)).length}/{perms.length} direct
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {perms.map((p) => {
                const isDirect = selectedSet.has(p.slug);
                const isInherited = inheritedSet.has(p.slug);
                return (
                  <label
                    key={p.slug}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      isDirect
                        ? "border-[#C2410C] bg-orange-50/40"
                        : "border-neutral-200/80 bg-white hover:border-neutral-300"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isDirect}
                      onChange={() => onToggle(p.slug)}
                      className="mt-0.5 w-4 h-4 rounded text-[#C2410C] border-neutral-300 focus:ring-[#C2410C]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-medium text-neutral-900 truncate">
                          {p.name}
                        </span>
                        {isInherited && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-neutral-100 text-[10px] font-medium text-neutral-500">
                            via role
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-neutral-400 block truncate">
                        {p.slug}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        ))}

        {grouped.length === 0 && (
          <div className="py-6 text-center text-xs text-neutral-500">
            No permissions match &ldquo;{search}&rdquo;.
          </div>
        )}
      </div>
    </div>
  );
}
