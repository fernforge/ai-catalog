import type { AirUrn } from "./types.js";

/**
 * Parse a `urn:air:{publisher}:{namespace}:{name}` identifier into its parts.
 * The namespace may contain colons (e.g. `finance:agent`), so it is everything
 * between the publisher and the final segment.
 *
 * Returns `null` for any string that is not a well-formed `urn:air` URN.
 *
 * @example
 * parseAirUrn("urn:air:example.com:finance:agent:research")
 * // { publisher: "example.com", namespace: "finance:agent", name: "research" }
 */
export function parseAirUrn(identifier: string): AirUrn | null {
  if (typeof identifier !== "string") return null;
  const parts = identifier.split(":");
  // urn : air : publisher : namespace... : name  → at least 5 segments.
  if (parts.length < 5) return null;
  if (parts[0].toLowerCase() !== "urn" || parts[1].toLowerCase() !== "air") {
    return null;
  }
  const publisher = parts[2];
  const name = parts[parts.length - 1];
  const namespace = parts.slice(3, parts.length - 1).join(":");
  if (!publisher || !namespace || !name) return null;
  return { publisher, namespace, name };
}

/** True if `identifier` is a well-formed `urn:air` URN. */
export function isAirUrn(identifier: string): boolean {
  return parseAirUrn(identifier) !== null;
}

/**
 * Build a `urn:air` identifier from its parts. The namespace may be a single
 * string (possibly colon-separated) or an array of segments.
 *
 * @throws if any part is empty.
 */
export function buildAirUrn(
  publisher: string,
  namespace: string | string[],
  name: string,
): string {
  const ns = Array.isArray(namespace) ? namespace.join(":") : namespace;
  for (const [label, value] of [
    ["publisher", publisher],
    ["namespace", ns],
    ["name", name],
  ] as const) {
    if (!value || typeof value !== "string") {
      throw new Error(`buildAirUrn: ${label} must be a non-empty string`);
    }
    if (value.includes(" ")) {
      throw new Error(`buildAirUrn: ${label} must not contain spaces`);
    }
  }
  return `urn:air:${publisher}:${ns}:${name}`;
}

/**
 * The trailing name segment of any identifier — the portion after the final
 * `:` or `/`. Used as the last-resort display name (spec resolution step 3).
 */
export function identifierTail(identifier: string): string {
  const m = identifier.match(/[^:/]+$/);
  return m ? m[0] : identifier;
}
