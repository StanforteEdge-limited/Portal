import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(__dirname, "dist/client");
const serverEntryPath = path.resolve(__dirname, "dist/server/entry-server.js");
const template = fs.readFileSync(path.join(clientDir, "index.html"), "utf-8");

const { render } = await import(serverEntryPath);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp4": "video/mp4",
  ".txt": "text/plain; charset=utf-8",
};

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".txt"]);

// Only SSR public & auth entry routes; protected app routes hydrate cleanly on client with session cookies
const SSR_ROUTES = new Set([
  "/",
  "/home",
  "/features",
  "/pricing",
  "/security",
  "/help",
  "/contact",
  "/privacy",
  "/terms",
  "/login",
  "/register",
  "/forgot-password",
  "/ceo/login",
]);

function sendCompressed(req, res, status, contentType, body, cacheControl) {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  const headers = {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    Vary: "Accept-Encoding",
  };
  if (acceptEncoding.includes("gzip") && Buffer.byteLength(body) > 1024) {
    headers["Content-Encoding"] = "gzip";
    res.writeHead(status, headers);
    res.end(zlib.gzipSync(body));
  } else {
    res.writeHead(status, headers);
    res.end(body);
  }
}

const API_UPSTREAM_URL = (process.env.API_UPSTREAM_URL || "http://api:3000").replace(/\/+$/, "");

function proxyToApi(req, res, rawUrl) {
  const target = new URL(rawUrl, API_UPSTREAM_URL);
  const headers = { ...req.headers, host: target.host };
  const upstreamReq = http.request(
    {
      hostname: target.hostname,
      port: target.port || 80,
      path: `${target.pathname}${target.search}`,
      method: req.method,
      headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstreamReq.on("error", (err) => {
    console.error("[SSR API proxy error]", err);
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ message: "Upstream API unavailable" }));
    } else {
      res.end();
    }
  });
  req.pipe(upstreamReq);
}

const server = http.createServer(async (req, res) => {
  try {
    const rawUrl = req.url || "/";
    const urlObj = new URL(rawUrl, "http://localhost");
    const pathname = decodeURIComponent(urlObj.pathname);

    // 0. Reverse-proxy same-origin API and upload routes to the backend service
    if (pathname === "/v1" || pathname.startsWith("/v1/") || pathname.startsWith("/uploads/")) {
      proxyToApi(req, res, rawUrl);
      return;
    }

    // 1. Static asset lookup inside dist/client (prevent path traversal)
    const safeRel = pathname.replace(/^\/+/, "");
    const candidate = path.resolve(clientDir, safeRel);
    if (
      safeRel &&
      candidate.startsWith(clientDir) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      const ext = path.extname(candidate).toLowerCase();
      const mime = MIME[ext] || "application/octet-stream";
      const isHashedAsset = pathname.startsWith("/assets/");
      const cacheControl = isHashedAsset
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600";

      if (COMPRESSIBLE.has(ext)) {
        const data = fs.readFileSync(candidate);
        sendCompressed(req, res, 200, mime, data, cacheControl);
      } else {
        const stat = fs.statSync(candidate);
        const range = req.headers.range;
        if (range && ext === ".mp4") {
          const match = /bytes=(\d+)-(\d*)/.exec(range);
          const start = match ? Number(match[1]) : 0;
          const end = match && match[2] ? Number(match[2]) : stat.size - 1;
          res.writeHead(206, {
            "Content-Range": `bytes ${start}-${end}/${stat.size}`,
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
            "Content-Type": mime,
            "Cache-Control": cacheControl,
          });
          fs.createReadStream(candidate, { start, end }).pipe(res);
        } else {
          res.writeHead(200, {
            "Content-Type": mime,
            "Content-Length": stat.size,
            "Accept-Ranges": "bytes",
            "Cache-Control": cacheControl,
          });
          fs.createReadStream(candidate).pipe(res);
        }
      }
      return;
    }

    // 2. TanStack Router SSR for public/entry routes, instant pre-bundled shell for auth-gated routes
    let appHtml = "";
    let status = 200;
    if (SSR_ROUTES.has(pathname)) {
      try {
        const rendered = await render(rawUrl);
        appHtml = rendered.html || "";
        status = rendered.status || 200;
      } catch (err) {
        console.error("[SSR] Fallback to CSR for", pathname, err?.message || err);
      }
    }

    const html = template.replace("<!--ssr-outlet-->", appHtml);
    sendCompressed(req, res, status, "text/html; charset=utf-8", html, "no-cache");
  } catch (err) {
    console.error("[SSR Server Error]", err);
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Internal Server Error");
  }
});

const port = Number(process.env.PORT || 5173);
server.listen(port, "0.0.0.0", () => {
  console.log(`Stanforte Edge TanStack SSR server listening on http://0.0.0.0:${port}`);
});
