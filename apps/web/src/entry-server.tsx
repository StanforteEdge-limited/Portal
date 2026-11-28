import React from "react";
import { Writable } from "node:stream";
import { renderToPipeableStream } from "react-dom/server";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { ToastProvider } from "@/shared";
import { createRouter } from "./router";

export async function render(url: string): Promise<{ html: string; status: number }> {
  const history = createMemoryHistory({ initialEntries: [url] });
  const router = createRouter(history);

  try {
    await router.load();
  } catch {
    // Allow client hydration to handle auth-gated redirects cleanly
  }

  return new Promise((resolve) => {
    let html = "";
    let settled = false;
    const finish = (out: string, status = 200) => {
      if (settled) return;
      settled = true;
      resolve({ html: out, status });
    };

    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
        callback();
      },
      final(callback) {
        callback();
        finish(html, 200);
      },
    });

    const timeout = setTimeout(() => {
      try {
        stream.abort();
      } catch {}
      finish(html, 200);
    }, 3500);

    const stream = renderToPipeableStream(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
      {
        onAllReady() {
          clearTimeout(timeout);
          stream.pipe(sink);
        },
        onShellError() {
          clearTimeout(timeout);
          // Graceful CSR fallback if a browser-only API is hit during SSR
          finish("", 200);
        },
        onError() {
          // Non-fatal boundary error; client hydration takes over
        },
      },
    );
  });
}
