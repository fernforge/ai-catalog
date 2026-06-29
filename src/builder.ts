import type { AiCatalog, CatalogEntry, HostInfo } from "./types.js";
import { SPEC_VERSION } from "./types.js";
import { assertValidCatalog } from "./validate.js";

/**
 * Typed builder for an ai-catalog.json document. Chainable; call `.build()` to
 * get the plain object or `.toJSON(indent?)` for a serialized string.
 *
 * @example
 * const catalog = new CatalogBuilder({ displayName: "Acme" })
 *   .addEntry({
 *     identifier: "urn:air:acme.com:mcp:weather",
 *     type: KnownType.McpServerCard,
 *     url: "https://acme.com/.well-known/mcp/weather.json",
 *   })
 *   .build();
 */
export class CatalogBuilder {
  private catalog: AiCatalog;

  constructor(host?: HostInfo, specVersion: string = SPEC_VERSION) {
    this.catalog = { specVersion, entries: [] };
    if (host) this.catalog.host = host;
  }

  /** Set or replace the Host Info object. */
  setHost(host: HostInfo): this {
    this.catalog.host = host;
    return this;
  }

  /** Set a catalog-level metadata key. */
  setMetadata(key: string, value: unknown): this {
    this.catalog.metadata ??= {};
    this.catalog.metadata[key] = value;
    return this;
  }

  /** Append a catalog entry. */
  addEntry(entry: CatalogEntry): this {
    this.catalog.entries.push(entry);
    return this;
  }

  /** Append several catalog entries. */
  addEntries(entries: CatalogEntry[]): this {
    this.catalog.entries.push(...entries);
    return this;
  }

  /**
   * Add a nested-catalog entry (`type: application/ai-catalog+json`) that points
   * at another catalog by URL.
   */
  addNestedCatalog(identifier: string, url: string, extra?: Partial<CatalogEntry>): this {
    return this.addEntry({
      identifier,
      type: "application/ai-catalog+json",
      url,
      ...extra,
    });
  }

  /** The built catalog object (a fresh shallow copy each call). */
  build(): AiCatalog {
    return { ...this.catalog, entries: [...this.catalog.entries] };
  }

  /** Validate the built catalog, throwing on any error. Returns the catalog. */
  validateOrThrow(opts?: { strict?: boolean }): AiCatalog {
    const built = this.build();
    assertValidCatalog(built, opts);
    return built;
  }

  /** Serialize to a JSON string. */
  toJSON(indent: number = 2): string {
    return JSON.stringify(this.build(), null, indent);
  }
}

/** Functional shorthand for `new CatalogBuilder(host)`. */
export function defineCatalog(host?: HostInfo): CatalogBuilder {
  return new CatalogBuilder(host);
}
