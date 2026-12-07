import { useEffect, useState } from "react";
import { httpRequest } from "@/shared/lib/core";
import {
  CheckCircle2,
  FolderTree,
  Layers,
  Tags,
  Users,
  Building2,
  Loader2,
  Check,
  Sliders,
} from "lucide-react";

type SeedSectionKey =
  | "modules"
  | "categories"
  | "request_types"
  | "taxonomies"
  | "groups"
  | "departments";

interface TemplatePreviewModule {
  name: string;
  code: string;
  categories: Array<{ name: string; request_types: string[] }>;
}

interface OrgTemplateSummary {
  key: string;
  name: string;
  industry: string;
  tagline: string;
  description: string;
  accent_color: string;
  counts: {
    modules: number;
    categories: number;
    request_types: number;
    taxonomies: number;
    groups: number;
    departments: number;
  };
  preview: {
    modules: TemplatePreviewModule[];
    taxonomies: Array<{ key: string; name: string; terms: string[] }>;
    groups: Array<{ name: string; type: string }>;
    departments: Array<{ name: string; code: string }>;
  };
}

interface SeedSummaryResult {
  modules: { created: number; skipped: number };
  categories: { created: number; skipped: number };
  request_types: { created: number; skipped: number };
  taxonomies: { created: number; skipped: number; terms_created: number };
  groups: { created: number; skipped: number };
  departments: { created: number; skipped: number };
}

const ALL_SECTIONS: Array<{ key: SeedSectionKey; label: string; icon: typeof Layers }> = [
  { key: "modules", label: "Modules / Request Groups", icon: Layers },
  { key: "categories", label: "Categories", icon: FolderTree },
  { key: "request_types", label: "Request Types", icon: Sliders },
  { key: "taxonomies", label: "Taxonomies & Terms", icon: Tags },
  { key: "groups", label: "Groups & Teams", icon: Users },
  { key: "departments", label: "Departments", icon: Building2 },
];

interface Props {
  appliedTemplates?: string[];
  onSeeded: (message: string) => void;
  onError: (message: string) => void;
}

export default function OrganizationTemplatesTab({
  appliedTemplates = [],
  onSeeded,
  onError,
}: Props) {
  const [templates, setTemplates] = useState<OrgTemplateSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [selectedSections, setSelectedSections] = useState<SeedSectionKey[]>(
    ALL_SECTIONS.map((s) => s.key),
  );
  const [seeding, setSeeding] = useState(false);
  const [lastResult, setLastResult] = useState<{
    templateName: string;
    summary: SeedSummaryResult;
  } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const res = await httpRequest<any>("/tenants/templates");
        const items: OrgTemplateSummary[] = Array.isArray(res?.data?.items)
          ? res.data.items
          : Array.isArray(res?.items)
            ? res.items
            : [];
        if (!active) return;
        setTemplates(items);
        if (items.length > 0 && !selectedKey) {
          setSelectedKey(items[0].key);
        }
      } catch {
        if (active) onError("Failed to load organization seed templates.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const selectedTemplate = templates.find((t) => t.key === selectedKey) || templates[0] || null;

  function toggleSection(key: SeedSectionKey) {
    setSelectedSections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleApplyTemplate() {
    if (!selectedTemplate) return;
    if (selectedSections.length === 0) {
      onError("Select at least one section to seed.");
      return;
    }
    try {
      setSeeding(true);
      const res = await httpRequest<any>("/tenants/seed-template", {
        method: "POST",
        body: {
          template_key: selectedTemplate.key,
          sections: selectedSections,
        },
      });
      const payload = res?.data ?? res;
      const summary: SeedSummaryResult | undefined = payload?.summary;
      if (summary) {
        setLastResult({ templateName: selectedTemplate.name, summary });
        const totalCreated =
          summary.modules.created +
          summary.categories.created +
          summary.request_types.created +
          summary.taxonomies.created +
          summary.groups.created +
          summary.departments.created;
        onSeeded(
          totalCreated > 0
            ? `Applied "${selectedTemplate.name}" template (${totalCreated} items seeded).`
            : `"${selectedTemplate.name}" template is already seeded — no duplicates created.`,
        );
      } else {
        onSeeded(`Applied "${selectedTemplate.name}" template successfully.`);
      }
    } catch (err: any) {
      onError(err?.message || "Failed to seed workspace template.");
    } finally {
      setSeeding(false);
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-neutral-900/[0.08] shadow-xs p-10 flex items-center justify-center gap-2 text-sm text-neutral-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading organization templates...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Intro banner */}
      <div className="bg-white rounded-2xl border border-neutral-900/[0.08] shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">
            <Layers className="h-3.5 w-3.5 text-[#C2410C]" />
            <span>Organization Starter Packs</span>
          </div>
          <h2 className="text-base font-medium text-neutral-900 font-headline">
            Seed your workspace database from an industry template
          </h2>
          <p className="text-xs text-neutral-500 max-w-2xl">
            Choose a blueprint matching your organization type to populate modules, request categories,
            request types, taxonomies, groups/teams, and departments. Seeding is safe and idempotent —
            existing records are never overwritten.
          </p>
        </div>
      </div>

      {/* Template Picker Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {templates.map((tpl) => {
          const isSelected = selectedTemplate?.key === tpl.key;
          const isApplied = appliedTemplates.includes(tpl.key);
          return (
            <button
              key={tpl.key}
              type="button"
              onClick={() => setSelectedKey(tpl.key)}
              className={`text-left p-5 rounded-2xl border transition-all duration-150 cursor-pointer bg-white flex flex-col justify-between gap-4 ${
                isSelected
                  ? "border-neutral-900 ring-2 ring-neutral-900/10 shadow-sm"
                  : "border-neutral-900/[0.08] hover:border-neutral-900/20 shadow-xs"
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                    style={{
                      backgroundColor: `${tpl.accent_color}14`,
                      color: tpl.accent_color,
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: tpl.accent_color }}
                    />
                    {tpl.industry}
                  </span>
                  {isApplied && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-medium">
                      <CheckCircle2 className="h-3 w-3" />
                      Applied
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-semibold text-neutral-900 font-headline">{tpl.name}</h3>
                <p className="text-xs text-neutral-500 leading-relaxed">{tpl.tagline}</p>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-neutral-100 text-[11px] text-neutral-600">
                <div>
                  <span className="font-semibold text-neutral-900 tabular-nums">
                    {tpl.counts.modules}
                  </span>{" "}
                  modules
                </div>
                <div>
                  <span className="font-semibold text-neutral-900 tabular-nums">
                    {tpl.counts.categories}
                  </span>{" "}
                  categories
                </div>
                <div>
                  <span className="font-semibold text-neutral-900 tabular-nums">
                    {tpl.counts.groups}
                  </span>{" "}
                  groups
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Template Inspector & Action Panel */}
      {selectedTemplate && (
        <div className="bg-white rounded-2xl border border-neutral-900/[0.08] shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-neutral-900/[0.08] flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-semibold text-neutral-900 font-headline">
                  {selectedTemplate.name} Blueprint
                </h3>
                <span className="text-xs text-neutral-500">· {selectedTemplate.industry}</span>
              </div>
              <p className="text-xs text-neutral-500 max-w-2xl">{selectedTemplate.description}</p>
            </div>
            <button
              type="button"
              disabled={seeding || selectedSections.length === 0}
              onClick={handleApplyTemplate}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:opacity-50 text-white text-sm font-medium transition-colors duration-150 cursor-pointer shrink-0"
            >
              {seeding ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Seeding workspace...</span>
                </>
              ) : (
                <>
                  <Layers className="h-4 w-4" />
                  <span>Seed {selectedTemplate.name}</span>
                </>
              )}
            </button>
          </div>

          {/* Section Checkboxes */}
          <div className="px-6 py-4 bg-neutral-50/70 border-b border-neutral-900/[0.06]">
            <p className="text-xs font-medium text-neutral-700 mb-2.5">
              Choose what to seed into your database:
            </p>
            <div className="flex flex-wrap gap-2">
              {ALL_SECTIONS.map((sec) => {
                const active = selectedSections.includes(sec.key);
                const IconComp = sec.icon;
                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => toggleSection(sec.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? "bg-white border-neutral-900 text-neutral-900 shadow-2xs"
                        : "bg-transparent border-neutral-200 text-neutral-500 hover:text-neutral-800"
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center ${
                        active ? "bg-neutral-900 text-white" : "border border-neutral-300"
                      }`}
                    >
                      {active && <Check className="h-2.5 w-2.5" strokeWidth={2.5} />}
                    </span>
                    <IconComp className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>{sec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Last Seed Summary */}
          {lastResult && (
            <div className="px-6 py-4 bg-emerald-50/60 border-b border-emerald-600/15">
              <p className="text-xs font-semibold text-emerald-900 mb-2">
                Seed result for {lastResult.templateName}:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                <div className="bg-white rounded-lg px-3 py-2 border border-emerald-600/15">
                  <div className="text-neutral-500">Modules</div>
                  <div className="font-semibold text-neutral-900">
                    +{lastResult.summary.modules.created}{" "}
                    <span className="text-neutral-400 font-normal">
                      ({lastResult.summary.modules.skipped} skipped)
                    </span>
                  </div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-emerald-600/15">
                  <div className="text-neutral-500">Categories</div>
                  <div className="font-semibold text-neutral-900">
                    +{lastResult.summary.categories.created}{" "}
                    <span className="text-neutral-400 font-normal">
                      ({lastResult.summary.categories.skipped} skipped)
                    </span>
                  </div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-emerald-600/15">
                  <div className="text-neutral-500">Request Types</div>
                  <div className="font-semibold text-neutral-900">
                    +{lastResult.summary.request_types.created}{" "}
                    <span className="text-neutral-400 font-normal">
                      ({lastResult.summary.request_types.skipped} skipped)
                    </span>
                  </div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-emerald-600/15">
                  <div className="text-neutral-500">Taxonomies</div>
                  <div className="font-semibold text-neutral-900">
                    +{lastResult.summary.taxonomies.created}{" "}
                    <span className="text-neutral-400 font-normal">
                      ({lastResult.summary.taxonomies.terms_created} terms)
                    </span>
                  </div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-emerald-600/15">
                  <div className="text-neutral-500">Groups</div>
                  <div className="font-semibold text-neutral-900">
                    +{lastResult.summary.groups.created}{" "}
                    <span className="text-neutral-400 font-normal">
                      ({lastResult.summary.groups.skipped} skipped)
                    </span>
                  </div>
                </div>
                <div className="bg-white rounded-lg px-3 py-2 border border-emerald-600/15">
                  <div className="text-neutral-500">Departments</div>
                  <div className="font-semibold text-neutral-900">
                    +{lastResult.summary.departments.created}{" "}
                    <span className="text-neutral-400 font-normal">
                      ({lastResult.summary.departments.skipped} skipped)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Blueprint Preview Columns */}
          <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Modules & Categories */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 uppercase tracking-wider">
                <Layers className="h-3.5 w-3.5 text-neutral-500" />
                <span>Modules, Categories & Types</span>
              </div>
              <div className="space-y-2.5">
                {selectedTemplate.preview.modules.map((mod) => (
                  <div
                    key={mod.code}
                    className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-900/[0.06] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-900">{mod.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-neutral-200 text-neutral-500">
                        {mod.code}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {mod.categories.map((cat) => (
                        <div key={cat.name} className="text-xs">
                          <div className="font-medium text-neutral-700">{cat.name}</div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {cat.request_types.map((rt) => (
                              <span
                                key={rt}
                                className="px-2 py-0.5 rounded-md bg-white border border-neutral-200/80 text-[11px] text-neutral-600"
                              >
                                {rt}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Groups & Departments */}
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 uppercase tracking-wider">
                  <Users className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Groups & Teams ({selectedTemplate.preview.groups.length})</span>
                </div>
                <div className="space-y-1.5">
                  {selectedTemplate.preview.groups.map((g) => (
                    <div
                      key={g.name}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-900/[0.06] text-xs"
                    >
                      <span className="font-medium text-neutral-800">{g.name}</span>
                      <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-white border border-neutral-200 text-neutral-500">
                        {g.type}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 uppercase tracking-wider">
                  <Building2 className="h-3.5 w-3.5 text-neutral-500" />
                  <span>Departments ({selectedTemplate.preview.departments.length})</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedTemplate.preview.departments.map((d) => (
                    <span
                      key={d.code}
                      className="px-2.5 py-1 rounded-lg bg-neutral-50 border border-neutral-900/[0.06] text-xs text-neutral-700 font-medium"
                    >
                      {d.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Taxonomies */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 uppercase tracking-wider">
                <Tags className="h-3.5 w-3.5 text-neutral-500" />
                <span>Taxonomies ({selectedTemplate.preview.taxonomies.length})</span>
              </div>
              <div className="space-y-2.5">
                {selectedTemplate.preview.taxonomies.map((tx) => (
                  <div
                    key={tx.key}
                    className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-900/[0.06] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-900">{tx.name}</span>
                      <span className="text-[10px] font-mono text-neutral-500">{tx.key}</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {tx.terms.map((term) => (
                        <span
                          key={term}
                          className="px-2 py-0.5 rounded-md bg-white border border-neutral-200/80 text-[11px] text-neutral-600"
                        >
                          {term}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
