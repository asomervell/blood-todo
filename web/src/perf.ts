import { createSignal } from "solid-js";

export interface NetTrace {
  op: string;
  rttMs: number;
  serverTimings: Record<string, number>;
  resBytes: number;
}

export interface PageMetrics {
  protocol: string;
  ttfbMs: number;
  fcpMs: number | null;
  domInteractiveMs: number;
  htmlTransferBytes: number;
  jsTransferBytes: number;
  docServerTiming: Record<string, number>;
}

const MAX_TRACES = 25;
const [traces, setTraces] = createSignal<NetTrace[]>([]);
export { traces };

function parseServerTiming(header: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!header) return out;
  for (const part of header.split(",")) {
    const segs = part.trim().split(";");
    const name = segs[0]?.trim();
    if (!name) continue;
    for (let i = 1; i < segs.length; i++) {
      const kv = segs[i].trim();
      if (kv.startsWith("dur=")) {
        const val = Number(kv.slice(4));
        if (Number.isFinite(val)) out[name] = val;
      }
    }
  }
  return out;
}

export async function tracedFetch(
  op: string,
  url: string,
  method: "GET" | "POST",
  body?: unknown,
): Promise<{ res: Response; raw: string }> {
  const t0 = performance.now();
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  const raw = await res.text();
  const entry: NetTrace = {
    op,
    rttMs: performance.now() - t0,
    serverTimings: parseServerTiming(res.headers.get("Server-Timing")),
    resBytes: raw.length,
  };
  setTraces((prev) => [entry, ...prev].slice(0, MAX_TRACES));
  return { res, raw };
}

export function readPageMetrics(): PageMetrics {
  const nav = performance.getEntriesByType("navigation")[0] as
    | (PerformanceNavigationTiming & { serverTiming?: ReadonlyArray<{ name: string; duration: number }> })
    | undefined;
  const fcp = performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint");
  const jsRes = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).find((r) =>
    /\/app\.[^/]+\.js$/.test(r.name),
  );
  const docServerTiming: Record<string, number> = {};
  for (const st of nav?.serverTiming ?? []) docServerTiming[st.name] = st.duration;
  return {
    protocol: nav?.nextHopProtocol || "http/1.1",
    ttfbMs: nav ? Math.max(0, nav.responseStart - nav.requestStart) : 0,
    fcpMs: fcp ? fcp.startTime : null,
    domInteractiveMs: nav ? Math.max(0, nav.domInteractive - nav.startTime) : 0,
    htmlTransferBytes: nav?.transferSize ?? 0,
    jsTransferBytes: jsRes?.transferSize ?? 0,
    docServerTiming,
  };
}
