import type { AiCatalog, CatalogEntry } from "./types.js";
import { CATALOG_MEDIA_TYPE, DEFAULT_MAX_DEPTH, LINK_REL, WELL_KNOWN_PATH } from "./types.js";
import { validateCatalog } from "./validate.js";
import { identifierTail } from "./urn.js";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface DiscoverOptions {
  /** Fetch implementation. Defaults to global `fetch` (Node 18+). */
  fetch?: FetchLike;
  /** Per-request timeout in ms. Default 10000. */
  timeoutMs?: number;
  /** Skip the `/.well-known/ai-catalog.json` fallback (steps 1–2 only). */
  noWellKnownFallback?: boolean;
}

export interface DiscoverResult {
  /** The resolved catalog URL. */
  url: string;
  /** How the catalog was located. */
  via: "link-header" | "html-link" | "well-known";
  /** The parsed catalog document. */
  catalog: AiCatalog;
}

function getFetch(opts?: { fetch?: FetchLike }): FetchLike {
  const f = opts?.fetch ?? (globalThis as { fetch?: FetchLike }).fetch;
  if (!f) {
    throw new Error("No fetch available. Pass options.fetch or run on Node 18+.");
  }
  return f;
}

async function withTimeout(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Parse an HTTP `Link` header for a `rel="ai-catalog"` target.
 * Exported for testing and reuse.
 */
export function parseLinkHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = part.match(/<([^>]+)>\s*;\s*(.+)/);
    if (!m) continue;
    const target = m[1].trim();
    const params = m[2];
    const rel = params.match(/rel\s*=\s*"?([^";]+)"?/i)?.[1]?.trim();
    if (rel && rel.split(/\s+/).includes(LINK_REL)) return target;
  }
  return null;
}

/**
 * Find a `<link rel="ai-catalog" href="...">` in an HTML document.
 * Exported for testing and reuse.
 */
export function parseHtmlLink(html: string): string | null {
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    const rel = tag.match(/\brel\s*=\s*["']?([^"'>]+)["']?/i)?.[1];
    if (!rel || !rel.split(/\s+/).includes(LINK_REL)) continue;
    const href = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (href) return href;
  }
  return null;
}

/**
 * Run the spec's agent-driven discovery procedure against a website URL:
 *
 *   1. HTTP `Link` header with `rel="ai-catalog"`
 *   2. HTML `<link rel="ai-catalog">`
 *   3. fall back to `/.well-known/ai-catalog.json`
 *
 * Returns the located catalog and how it was found, or throws if no valid
 * catalog can be discovered.
 */
export async function discover(siteUrl: string, opts: DiscoverOptions = {}): Promise<DiscoverResult> {
  const fetchFn = getFetch(opts);
  const timeoutMs = opts.timeoutMs ?? 10000;
  const base = new URL(siteUrl);

  const resp = await withTimeout(fetchFn, base.toString(), { redirect: "follow" }, timeoutMs);

  // Step 1: Link header.
  const headerTarget = parseLinkHeader(resp.headers.get("link"));
  if (headerTarget) {
    const url = new URL(headerTarget, resp.url || base).toString();
    return { url, via: "link-header", catalog: await fetchCatalog(url, fetchFn, timeoutMs) };
  }

  // Step 2: HTML <link>.
  const contentType = resp.headers.get("content-type") ?? "";
  if (contentType.includes("html")) {
    const html = await resp.text();
    const htmlTarget = parseHtmlLink(html);
    if (htmlTarget) {
      const url = new URL(htmlTarget, resp.url || base).toString();
      return { url, via: "html-link", catalog: await fetchCatalog(url, fetchFn, timeoutMs) };
    }
  }

  // Step 3: well-known fallback.
  if (!opts.noWellKnownFallback) {
    const url = new URL(WELL_KNOWN_PATH, base.origin).toString();
    return { url, via: "well-known", catalog: await fetchCatalog(url, fetchFn, timeoutMs) };
  }

  throw new Error(`No ai-catalog discovered at ${siteUrl} (no Link header, no HTML <link>).`);
}

/** Fetch and parse a catalog from a known URL, throwing on HTTP/parse errors. */
export async function fetchCatalog(
  url: string,
  fetchFn: FetchLike = getFetch(),
  timeoutMs = 10000,
): Promise<AiCatalog> {
  const resp = await withTimeout(
    fetchFn,
    url,
    { redirect: "follow", headers: { accept: `${CATALOG_MEDIA_TYPE}, application/json` } },
    timeoutMs,
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch catalog ${url}: HTTP ${resp.status}`);
  }
  let doc: unknown;
  try {
    doc = await resp.json();
  } catch {
    throw new Error(`Catalog at ${url} is not valid JSON`);
  }
  const result = validateCatalog(doc);
  if (!result.valid) {
    const first = result.errors[0];
    throw new Error(
      `Catalog at ${url} is not a valid ai-catalog.json: ${first.path || "/"} ${first.message}`,
    );
  }
  return doc as AiCatalog;
}

export interface ResolveOptions extends DiscoverOptions {
  /** Maximum nesting depth to walk. Default 4 (spec RECOMMENDED). */
  maxDepth?: number;
}

export interface ResolvedEntry extends CatalogEntry {
  /** URL of the catalog this entry was found in. */
  sourceCatalogUrl: string;
  /** Nesting depth at which it was found (0 = root catalog). */
  depth: number;
}

/**
 * Walk a catalog and all of its nested catalogs (entries of type
 * `application/ai-catalog+json` carrying a `url`), returning every leaf entry
 * flattened. Respects the spec's depth limit and guards against cycles by URL.
 *
 * Pass either a catalog object plus its `rootUrl`, or just a URL string to fetch
 * the root first.
 */
export async function resolveCatalog(
  root: AiCatalog | string,
  opts: ResolveOptions & { rootUrl?: string } = {},
): Promise<ResolvedEntry[]> {
  const fetchFn = getFetch(opts);
  const timeoutMs = opts.timeoutMs ?? 10000;
  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;

  let rootCatalog: AiCatalog;
  let rootUrl: string;
  if (typeof root === "string") {
    rootUrl = root;
    rootCatalog = await fetchCatalog(root, fetchFn, timeoutMs);
  } else {
    rootCatalog = root;
    rootUrl = opts.rootUrl ?? "(in-memory)";
  }

  const out: ResolvedEntry[] = [];
  const visited = new Set<string>([rootUrl]);

  const walk = async (catalog: AiCatalog, sourceUrl: string, depth: number): Promise<void> => {
    for (const entry of catalog.entries) {
      const isNested = entry.type === CATALOG_MEDIA_TYPE && typeof entry.url === "string";
      if (isNested && depth < maxDepth) {
        const childUrl = new URL(entry.url as string, sourceUrl === "(in-memory)" ? undefined : sourceUrl).toString();
        if (visited.has(childUrl)) continue;
        visited.add(childUrl);
        try {
          const child = await fetchCatalog(childUrl, fetchFn, timeoutMs);
          await walk(child, childUrl, depth + 1);
        } catch {
          // Unreachable / invalid child catalog: surface the pointer entry itself.
          out.push({ ...entry, sourceCatalogUrl: sourceUrl, depth });
        }
      } else {
        out.push({ ...entry, sourceCatalogUrl: sourceUrl, depth });
      }
    }
  };

  await walk(rootCatalog, rootUrl, 0);
  return out;
}

/**
 * Resolve a human-readable display name for an entry per the spec order:
 *   1. `entry.displayName`
 *   2. a `referencedName` the caller already fetched (A2A `name` / MCP `title`)
 *   3. the trailing segment of the identifier
 */
export function resolveDisplayName(entry: CatalogEntry, referencedName?: string): string {
  if (entry.displayName) return entry.displayName;
  if (referencedName) return referencedName;
  return identifierTail(entry.identifier);
}

/**
 * From entries sharing an `identifier`, pick the most recent — by SemVer when
 * all versions parse, else by `updatedAt`, else the last in document order.
 */
export function selectLatest(entries: CatalogEntry[], identifier: string): CatalogEntry | undefined {
  const matches = entries.filter((e) => e.identifier === identifier);
  if (matches.length <= 1) return matches[0];

  const allSemver = matches.every((e) => e.version && /^\d+\.\d+\.\d+/.test(e.version));
  if (allSemver) {
    return [...matches].sort((a, b) => compareSemver(b.version!, a.version!))[0];
  }
  const withDates = matches.filter((e) => e.updatedAt && !Number.isNaN(Date.parse(e.updatedAt)));
  if (withDates.length === matches.length) {
    return [...matches].sort((a, b) => Date.parse(b.updatedAt!) - Date.parse(a.updatedAt!))[0];
  }
  return matches[matches.length - 1];
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(/[.+-]/).map(Number);
  const pb = b.split(/[.+-]/).map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}
