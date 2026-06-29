import type { AiCatalog, CatalogEntry } from "./types.js";
import { KnownType } from "./types.js";
import { isAirUrn, parseAirUrn } from "./urn.js";

/** A single validation problem. `path` is a JSON-pointer-ish location. */
export interface ValidationIssue {
  path: string;
  message: string;
  /** `error` violates a MUST; `warning` violates a SHOULD/RECOMMENDED. */
  severity: "error" | "warning";
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

const KNOWN_TYPES = new Set<string>(Object.values(KnownType));

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isRfc3339(s: string): boolean {
  // Lenient RFC 3339 / ISO 8601 instant check.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s)) {
    return false;
  }
  return !Number.isNaN(Date.parse(s));
}

/**
 * Validate a parsed value against the ARD ai-catalog.json spec (v1.0).
 *
 * Checks the normative MUST rules — required members, exactly-one-of url/data,
 * identifier/version uniqueness, Host Info / Publisher shape — as `errors`, and
 * the RECOMMENDED rules — `urn:air` identifiers, known media types, RFC 3339
 * timestamps, spec version — as `warnings`. Pass `{ strict: true }` to treat
 * warnings as errors.
 */
export function validateCatalog(
  doc: unknown,
  opts: { strict?: boolean } = {},
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const err = (path: string, message: string) =>
    errors.push({ path, message, severity: "error" });
  const warn = (path: string, message: string) =>
    warnings.push({ path, message, severity: "warning" });

  if (!isPlainObject(doc)) {
    err("", "catalog must be a JSON object");
    return { valid: false, errors, warnings };
  }

  // specVersion
  if (typeof doc.specVersion !== "string") {
    err("/specVersion", "required string member is missing");
  } else if (!/^\d+\.\d+$/.test(doc.specVersion)) {
    warn("/specVersion", `should be "Major.Minor" (got "${doc.specVersion}")`);
  }

  // host (optional)
  if (doc.host !== undefined) validateHost(doc.host, "/host", err, warn);

  // metadata (optional)
  if (doc.metadata !== undefined && !isPlainObject(doc.metadata)) {
    err("/metadata", "metadata must be an object");
  }

  // entries
  if (!Array.isArray(doc.entries)) {
    err("/entries", "required array member is missing");
  } else {
    const seen = new Map<string, Set<string | undefined>>();
    doc.entries.forEach((entry, i) => {
      validateEntry(entry, `/entries/${i}`, err, warn);
      if (isPlainObject(entry) && typeof entry.identifier === "string") {
        const versions = seen.get(entry.identifier) ?? new Set();
        const v = typeof entry.version === "string" ? entry.version : undefined;
        if (versions.has(v)) {
          err(
            `/entries/${i}/identifier`,
            v === undefined
              ? `duplicate identifier "${entry.identifier}" (identifier alone must be unique when no version is set)`
              : `duplicate identifier+version "${entry.identifier}"@"${v}"`,
          );
        }
        versions.add(v);
        seen.set(entry.identifier, versions);
      }
    });
  }

  const allErrors = opts.strict ? [...errors, ...warnings] : errors;
  return { valid: allErrors.length === 0, errors, warnings };
}

function validateHost(
  host: unknown,
  path: string,
  err: (p: string, m: string) => void,
  warn: (p: string, m: string) => void,
): void {
  if (!isPlainObject(host)) {
    err(path, "host must be an object");
    return;
  }
  if (typeof host.displayName !== "string" || host.displayName.length === 0) {
    err(`${path}/displayName`, "host.displayName is required and must be a non-empty string");
  }
  for (const k of ["identifier", "documentationUrl", "logoUrl"] as const) {
    if (host[k] !== undefined && typeof host[k] !== "string") {
      err(`${path}/${k}`, `${k} must be a string`);
    }
  }
}

function validateEntry(
  entry: unknown,
  path: string,
  err: (p: string, m: string) => void,
  warn: (p: string, m: string) => void,
): void {
  if (!isPlainObject(entry)) {
    err(path, "entry must be an object");
    return;
  }

  // identifier
  if (typeof entry.identifier !== "string" || entry.identifier.length === 0) {
    err(`${path}/identifier`, "required string member is missing");
  } else if (!isAirUrn(entry.identifier)) {
    warn(
      `${path}/identifier`,
      `should use urn:air:{publisher}:{namespace}:{name} for open/federated use (got "${entry.identifier}")`,
    );
  }

  // type (renamed from `mediaType` per ADR-0014)
  if (typeof entry.type !== "string" || entry.type.length === 0) {
    if (typeof (entry as Record<string, unknown>).mediaType === "string") {
      err(`${path}/type`, "required `type` is missing — `mediaType` was renamed to `type` (ADR-0014)");
    } else {
      err(`${path}/type`, "required string member is missing");
    }
  } else if (!KNOWN_TYPES.has(entry.type)) {
    warn(`${path}/type`, `"${entry.type}" is not a recognized known type`);
  }

  // exactly one of url / data
  const hasUrl = entry.url !== undefined;
  const hasData = entry.data !== undefined;
  if (hasUrl && hasData) {
    err(path, "entry must contain exactly one of `url` or `data`, not both");
  } else if (!hasUrl && !hasData) {
    err(path, "entry must contain exactly one of `url` or `data`");
  }
  if (hasUrl && typeof entry.url !== "string") {
    err(`${path}/url`, "url must be a string");
  }

  // optional typed members
  if (entry.displayName !== undefined && typeof entry.displayName !== "string") {
    err(`${path}/displayName`, "displayName must be a string");
  }
  if (entry.description !== undefined && typeof entry.description !== "string") {
    err(`${path}/description`, "description must be a string");
  }
  if (entry.version !== undefined && typeof entry.version !== "string") {
    err(`${path}/version`, "version must be a string");
  }
  if (entry.tags !== undefined) {
    if (!Array.isArray(entry.tags) || entry.tags.some((t) => typeof t !== "string")) {
      err(`${path}/tags`, "tags must be an array of strings");
    }
  }
  if (entry.updatedAt !== undefined) {
    if (typeof entry.updatedAt !== "string") {
      err(`${path}/updatedAt`, "updatedAt must be a string");
    } else if (!isRfc3339(entry.updatedAt)) {
      warn(`${path}/updatedAt`, "updatedAt should be an RFC 3339 timestamp");
    }
  }

  // publisher
  if (entry.publisher !== undefined) {
    const p = entry.publisher;
    if (!isPlainObject(p)) {
      err(`${path}/publisher`, "publisher must be an object");
    } else {
      if (typeof p.identifier !== "string" || p.identifier.length === 0) {
        err(`${path}/publisher/identifier`, "publisher.identifier is required");
      }
      if (typeof p.displayName !== "string" || p.displayName.length === 0) {
        err(`${path}/publisher/displayName`, "publisher.displayName is required");
      }
    }
  }

  // trustManifest identity-domain alignment (spec MUST)
  if (entry.trustManifest !== undefined && typeof entry.identifier === "string") {
    const tm = entry.trustManifest;
    const air = parseAirUrn(entry.identifier);
    const idDomain =
      isPlainObject(tm) && isPlainObject(tm.identity) && typeof tm.identity.identifier === "string"
        ? tm.identity.identifier
        : undefined;
    if (air && idDomain) {
      const domainSegment = stripIdentityScheme(idDomain);
      if (domainSegment && !domainMatches(air.publisher, domainSegment)) {
        err(
          `${path}/trustManifest/identity/identifier`,
          `trust identity domain "${domainSegment}" must align with the entry publisher "${air.publisher}"`,
        );
      }
    }
  }
}

/** Pull a comparable domain out of a did:web / dns / bare-domain identity id. */
function stripIdentityScheme(id: string): string | undefined {
  if (id.startsWith("did:web:")) return id.slice("did:web:".length).split(":")[0];
  if (id.startsWith("dns:")) return id.slice("dns:".length);
  if (id.startsWith("https://")) {
    try {
      return new URL(id).hostname;
    } catch {
      return undefined;
    }
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(id)) return id;
  return undefined;
}

function domainMatches(publisher: string, domain: string): boolean {
  const p = publisher.toLowerCase().replace(/\.$/, "");
  const d = domain.toLowerCase().replace(/\.$/, "");
  return p === d || d.endsWith(`.${p}`) || p.endsWith(`.${d}`);
}

/** Throwing variant: validates and throws an Error listing all problems. */
export function assertValidCatalog(doc: unknown, opts?: { strict?: boolean }): asserts doc is AiCatalog {
  const r = validateCatalog(doc, opts);
  const fatal = opts?.strict ? [...r.errors, ...r.warnings] : r.errors;
  if (fatal.length > 0) {
    const lines = fatal.map((i) => `  ${i.path || "/"}: ${i.message}`).join("\n");
    throw new Error(`Invalid ai-catalog.json:\n${lines}`);
  }
}

export type { AiCatalog, CatalogEntry };
