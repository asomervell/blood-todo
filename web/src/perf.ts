import { createSignal } from "solid-js";

export interface NetTrace {
  id: number;
  op: string;
  status: number;
  rttMs: number;
  serverTimings: Record<string, number>;
  reqBytes: number;
  resBytes: number;
  encoding: string;
  at: number;
}

export interface PageMetrics {
  protocol: string;
  ttfbMs: number;
  fcpMs: number | null;
  domInteractiveMs: number;
  htmlTransferBytes: number;
  htmlDecodedBytes: number;
  jsFile: string;
  jsTransferBytes: number;
  jsDecodedBytes: number;
  docServerTiming: Record<string, number>;
}

const MAX_TRACES = 25;
let traceSeq = 1;

const [traces, setTraces] = createSignal<NetTrace[]>([]);
export { traces };

export function parseServerTiming(header: string | null): Record<string, number> {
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

export function recordTrace(entry: Omit<NetTrace, "id" | "at">): void {
  const item: NetTrace = { ...entry, id: traceSeq++, at: Date.now() };
  setTraces((prev) => [item, ...prev].slice(0, MAX_TRACES));
}

export function readPageMetrics(): PageMetrics {
  const nav = performance.getEntriesByType("navigation")[0] as
    | (PerformanceNavigationTiming & {
        serverTiming?: ReadonlyArray<{ name: string; duration: number }>;
      })
    | undefined;
  const paints = performance.getEntriesByType("paint");
  const fcp = paints.find((e) => e.name === "first-contentful-paint");
  const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const jsRes = resources.find((r) => /\/app\.[^/]+\.js$/.test(r.name));

  const docServerTiming: Record<string, number> = {};
  if (nav?.serverTiming) {
    for (const st of nav.serverTiming) {
      docServerTiming[st.name] = st.duration;
    }
  }

  return {
    protocol: nav?.nextHopProtocol || "http/1.1",
    ttfbMs: nav ? Math.max(0, nav.responseStart - nav.requestStart) : 0,
    fcpMs: fcp ? fcp.startTime : null,
    domInteractiveMs: nav ? Math.max(0, nav.domInteractive - nav.startTime) : 0,
    htmlTransferBytes: nav?.transferSize ?? 0,
    htmlDecodedBytes: nav?.decodedBodySize ?? 0,
    jsFile: jsRes ? jsRes.name.split("/").pop() || "" : "",
    jsTransferBytes: jsRes?.transferSize ?? 0,
    jsDecodedBytes: jsRes?.decodedBodySize ?? 0,
    docServerTiming,
  };
}
