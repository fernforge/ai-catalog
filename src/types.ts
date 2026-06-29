/**
 * Type definitions for the Agentic Resource Discovery (ARD) ai-catalog.json
 * format, spec v1.0. Mirrors github.com/Agent-Card/ai-catalog.
 */

/** The current ARD spec major.minor this library targets. */
export const SPEC_VERSION = "1.0";

/** Well-known path where a catalog may be served for domain-level discovery. */
export const WELL_KNOWN_PATH = "/.well-known/ai-catalog.json";

/** IANA media type a catalog SHOULD be served with. */
export const CATALOG_MEDIA_TYPE = "application/ai-catalog+json";

/** Link relation used to advertise a catalog from HTML / HTTP Link headers. */
export const LINK_REL = "ai-catalog";

/** RECOMMENDED maximum nesting depth when resolving nested catalogs. */
export const DEFAULT_MAX_DEPTH = 4;

/**
 * Recognized "known types" from the spec. These are RECOMMENDED, not required —
 * the `type` field accepts any string.
 */
export const KnownType = {
  /** A nested AI Catalog. */
  AiCatalog: "application/ai-catalog+json",
  /** Reserved generic Agent Card format. */
  AgentCard: "application/agent-card+json",
  /** An A2A Agent Card. */
  A2aAgentCard: "application/a2a-agent-card+json",
  /** An MCP Server Card. */
  McpServerCard: "application/mcp-server-card+json",
  /** Agent Skill metadata JSON. */
  AgentSkillsJson: "application/agent-skills+json",
  /** Agent Skill in Markdown. */
  AgentSkillsMd: "application/agent-skills+md",
  /** Agent Skill bundle (ZIP). */
  AgentSkillsZip: "application/agent-skills+zip",
  /** Agent Skill bundle (gzipped tarball). */
  AgentSkillsGzip: "application/agent-skills+gzip",
} as const;

export type KnownTypeValue = (typeof KnownType)[keyof typeof KnownType];

/** Identifies the operator of a catalog. */
export interface HostInfo {
  /** Human-readable name of the host. REQUIRED. */
  displayName: string;
  /** Verifiable identifier for the host (DID or domain). */
  identifier?: string;
  /** URL to the host's documentation. */
  documentationUrl?: string;
  /** URL (or data: URI) to the host's logo. */
  logoUrl?: string;
  /** Verifiable identity / trust metadata for the host itself. */
  trustManifest?: TrustManifest;
}

/** Identifies the entity responsible for an artifact. */
export interface Publisher {
  /** Verifiable identifier for the publisher organization. REQUIRED. */
  identifier: string;
  /** Human-readable name of the publisher. REQUIRED. */
  displayName: string;
  /** Type hint for the identifier, e.g. "did", "dns". */
  identityType?: string;
}

/**
 * Trust Manifest: optional verifiable identity, attestation, and provenance
 * metadata. This library treats the inner structure permissively; see the spec
 * for the full shape. The `identity.identifier` domain MUST align with the
 * publisher domain segment of the entry's `urn:air` identifier.
 */
export interface TrustManifest {
  identifier?: string;
  identity?: {
    identifier: string;
    identityType?: string;
    [k: string]: unknown;
  };
  attestations?: unknown[];
  provenance?: unknown[];
  signature?: unknown;
  [k: string]: unknown;
}

/**
 * A single AI artifact in the catalog. MUST carry an `identifier` and `type`,
 * and exactly one of `url` or `data`.
 */
export interface CatalogEntry {
  /**
   * Unique artifact identifier. For open/federated systems this MUST follow
   * `urn:air:{publisher}:{namespace}:{name}`.
   */
  identifier: string;
  /** Media type of the referenced artifact, e.g. an entry in {@link KnownType}. */
  type: KnownTypeValue | (string & {});
  /** URL where the full artifact document can be retrieved. */
  url?: string;
  /** The complete artifact document inline. */
  data?: unknown;
  /** Human-readable name; set only to override the artifact's own name. */
  displayName?: string;
  /** Short description of the artifact. */
  description?: string;
  /** Keywords for filtering and discovery. */
  tags?: string[];
  /** Artifact version; SemVer RECOMMENDED. */
  version?: string;
  /** ISO 8601 / RFC 3339 timestamp of last modification. */
  updatedAt?: string;
  /** The entity that publishes this artifact. */
  publisher?: Publisher;
  /** Verifiable identity / trust metadata for this artifact. */
  trustManifest?: TrustManifest;
  /** Open map for custom metadata. */
  metadata?: Record<string, unknown>;
}

/** A top-level AI Catalog document. */
export interface AiCatalog {
  /** Spec version in "Major.Minor" format, e.g. "1.0". REQUIRED. */
  specVersion: string;
  /** Catalog entries. MAY be empty. REQUIRED. */
  entries: CatalogEntry[];
  /** The operator of this catalog. */
  host?: HostInfo;
  /** Open map for custom catalog-level metadata. */
  metadata?: Record<string, unknown>;
}

/** Parsed pieces of a `urn:air:{publisher}:{namespace}:{name}` identifier. */
export interface AirUrn {
  /** Publisher domain, e.g. "example.com". */
  publisher: string;
  /** Namespace, possibly colon-separated, e.g. "mcp" or "finance:agent". */
  namespace: string;
  /** Stable artifact name within the namespace. */
  name: string;
}
