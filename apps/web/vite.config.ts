import { fileURLToPath, URL } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import type { Plugin } from "vite";

// Read package.json version
const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf-8")
) as { version: string };

// Parse CHANGELOG.md into JSON
function parseChangelog(md: string) {
  const entries: Array<{
    version: string;
    date: string;
    sections: Record<string, string[]>;
  }> = [];

  let current: (typeof entries)[0] | null = null;
  let currentSection = "";

  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    const versionMatch = line.match(/^## \[(.+?)\] ?[—-] ?(.+)/);
    if (versionMatch) {
      if (current) entries.push(current);
      current = { version: versionMatch[1], date: versionMatch[2].trim(), sections: {} };
      currentSection = "";
      continue;
    }
    const sectionMatch = line.match(/^### (.+)/);
    if (sectionMatch && current) {
      currentSection = sectionMatch[1];
      current.sections[currentSection] = [];
      continue;
    }
    const bulletMatch = line.match(/^- (.+)/);
    if (bulletMatch && current && currentSection) {
      current.sections[currentSection].push(bulletMatch[1]);
    }
  }
  if (current) entries.push(current);
  return entries;
}

const changelogMd = readFileSync(new URL("./CHANGELOG.md", import.meta.url), "utf-8");
const changelog = parseChangelog(changelogMd);
const buildDate = new Date().toISOString().slice(0, 10);
const builtAt = new Date().toISOString();

// Build version: auto-increments on every deploy from base commit count
const BASE_COMMIT = 332; // set on 2026-04-27 — do not change
let commitCount = Number(process.env.COMMIT_COUNT || 0) || BASE_COMMIT;
if (!process.env.COMMIT_COUNT) {
  try {
    commitCount = Number(execSync("git rev-list --count HEAD").toString().trim());
  } catch {
    // not in a git repo (e.g. Docker build without COMMIT_COUNT) — fall back to base
  }
}
const buildPatch = Math.max(0, commitCount - BASE_COMMIT);
const buildVersion = `1.0.${buildPatch}`;

// Vite plugin: writes version.json after client/static build
function versionManifestPlugin(isSsrBuild?: boolean): Plugin {
  return {
    name: "version-manifest",
    closeBundle() {
      if (isSsrBuild) return;
      const manifest = JSON.stringify(
        {
          app_version: pkg.version,
          build_version: buildVersion,
          built_at: builtAt,
        },
        null,
        2,
      );
      const clientDir = new URL("./dist/client", import.meta.url);
      const distDir = new URL("./dist", import.meta.url);
      if (existsSync(clientDir)) {
        writeFileSync(new URL("./dist/client/version.json", import.meta.url), manifest, "utf-8");
      } else {
        mkdirSync(distDir, { recursive: true });
        writeFileSync(new URL("./dist/version.json", import.meta.url), manifest, "utf-8");
      }
    },
  };
}

export default defineConfig(({ mode, isSsrBuild }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const base = env.VITE_APP_BASE_PATH || "/";

  return {
    base,
    plugins: [react(), versionManifestPlugin(isSsrBuild)],
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        "@stanforte/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url)),
        ...(!isSsrBuild
          ? {
              react: fileURLToPath(new URL("./node_modules/react", import.meta.url)),
              "react-dom": fileURLToPath(new URL("./node_modules/react-dom", import.meta.url)),
            }
          : {}),
        "react-router-dom": fileURLToPath(new URL("./src/shared/router-adapter.tsx", import.meta.url)),
        "react-router": fileURLToPath(new URL("./src/shared/router-adapter.tsx", import.meta.url)),
      },
    },
    ssr: {
      external: ["react", "react-dom", "react-dom/server"],
    },
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
      "import.meta.env.VITE_APP_BUILD_DATE": JSON.stringify(buildDate),
      "import.meta.env.VITE_BUILD_VERSION": JSON.stringify(buildVersion),
      "import.meta.env.VITE_APP_BUILT_AT": JSON.stringify(builtAt),
      "import.meta.env.VITE_CHANGELOG": JSON.stringify(JSON.stringify(changelog)),
      "import.meta.env.VITE_DOWNLOAD_BASE_URL": JSON.stringify(
        env.VITE_DOWNLOAD_BASE_URL || "/downloads"
      ),
    },
    build: isSsrBuild
      ? {}
      : {
          rollupOptions: {
            output: {
              manualChunks: {
                "vendor-react": ["react", "react-dom"],
                "vendor-router": ["@tanstack/react-router"],
                "vendor-icons": ["lucide-react"],
                "vendor-pdf": ["pdf-lib"],
              },
            },
          },
        },
    server: {
      host: "0.0.0.0",
      port: 5173,
      strictPort: true,
      allowedHosts: true,
    },
  };
});
