import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { CatalogBuilder } from "../builder.js";
import { validateCatalog } from "../validate.js";
import { discover, fetchCatalog, resolveCatalog, resolveDisplayName } from "../resolve.js";
import { SPEC_VERSION, WELL_KNOWN_PATH } from "../types.js";

const VERSION = "0.1.0";

const c = {
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
};

const USAGE = `ai-catalog ${VERSION} — tooling for the Agentic Resource Discovery (ARD) spec

Usage:
  ai-catalog init [path]            Scaffold a .well-known/ai-catalog.json
  ai-catalog validate <file>        Validate a catalog file against the spec
  ai-catalog discover <site-url>    Discover the catalog a website advertises
  ai-catalog resolve <url|site>     Fetch a catalog and flatten nested catalogs
  ai-catalog --help                 Show this help

Flags:
  --strict        (validate) treat RECOMMENDED warnings as errors
  --json          machine-readable JSON output
  --names         (resolve) print resolved display names
`;

function arg(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    process.stdout.write(USAGE);
    return 0;
  }
  if (cmd === "--version" || cmd === "-v") {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  switch (cmd) {
    case "init":
      return cmdInit(rest);
    case "validate":
      return cmdValidate(rest);
    case "discover":
      return cmdDiscover(rest);
    case "resolve":
      return cmdResolve(rest);
    default:
      process.stderr.write(c.red(`Unknown command: ${cmd}\n\n`));
      process.stdout.write(USAGE);
      return 2;
  }
}

async function cmdInit(rest: string[]): Promise<number> {
  const path = rest.find((a) => !a.startsWith("-")) ?? `.${WELL_KNOWN_PATH}`;
  if (existsSync(path)) {
    process.stderr.write(c.red(`Refusing to overwrite existing file: ${path}\n`));
    return 1;
  }
  const sample = new CatalogBuilder({
    displayName: "Your Organization",
    identifier: "did:web:example.com",
    documentationUrl: "https://example.com/docs",
  })
    .addEntry({
      identifier: "urn:air:example.com:mcp:weather",
      type: "application/mcp-server-card+json",
      description: "Weather lookup MCP server.",
      tags: ["weather", "mcp"],
      url: "https://example.com/.well-known/mcp/weather.json",
    })
    .toJSON();

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, sample + "\n");
  process.stdout.write(
    `${c.green("created")} ${path}\n` +
      c.dim(`Serve it at ${WELL_KNOWN_PATH} with content-type application/ai-catalog+json.\n`),
  );
  return 0;
}

async function cmdValidate(rest: string[]): Promise<number> {
  const file = rest.find((a) => !a.startsWith("-"));
  if (!file) {
    process.stderr.write(c.red("validate: missing <file>\n"));
    return 2;
  }
  const strict = arg(rest, "--strict");
  const json = arg(rest, "--json");

  let doc: unknown;
  try {
    doc = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    process.stderr.write(c.red(`Cannot read/parse ${file}: ${(e as Error).message}\n`));
    return 1;
  }

  const result = validateCatalog(doc, { strict });
  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return result.valid ? 0 : 1;
  }

  for (const e of result.errors) {
    process.stdout.write(`${c.red("error")} ${c.bold(e.path || "/")} ${e.message}\n`);
  }
  for (const w of result.warnings) {
    process.stdout.write(`${c.yellow("warn")}  ${c.bold(w.path || "/")} ${w.message}\n`);
  }
  if (result.valid && result.warnings.length === 0) {
    process.stdout.write(`${c.green("valid")} ${file} conforms to ARD spec v${SPEC_VERSION}\n`);
  } else if (result.valid) {
    process.stdout.write(`${c.green("valid")} ${file} (${result.warnings.length} warning(s))\n`);
  } else {
    process.stdout.write(
      `${c.red("invalid")} ${result.errors.length} error(s), ${result.warnings.length} warning(s)\n`,
    );
  }
  return result.valid ? 0 : 1;
}

async function cmdDiscover(rest: string[]): Promise<number> {
  const site = rest.find((a) => !a.startsWith("-"));
  if (!site) {
    process.stderr.write(c.red("discover: missing <site-url>\n"));
    return 2;
  }
  const json = arg(rest, "--json");
  try {
    const r = await discover(site);
    if (json) {
      process.stdout.write(JSON.stringify(r, null, 2) + "\n");
      return 0;
    }
    process.stdout.write(
      `${c.green("found")} ${r.url}\n${c.dim(`via ${r.via}, ${r.catalog.entries.length} entr(ies)`)}\n`,
    );
    for (const e of r.catalog.entries) {
      process.stdout.write(`  ${c.bold(resolveDisplayName(e))} ${c.dim(e.type)}\n`);
    }
    return 0;
  } catch (e) {
    process.stderr.write(c.red(`discover failed: ${(e as Error).message}\n`));
    return 1;
  }
}

async function cmdResolve(rest: string[]): Promise<number> {
  const target = rest.find((a) => !a.startsWith("-"));
  if (!target) {
    process.stderr.write(c.red("resolve: missing <url|site>\n"));
    return 2;
  }
  const json = arg(rest, "--json");
  const names = arg(rest, "--names");
  try {
    // If it looks like a bare site (no path), discover first; else fetch directly.
    const u = new URL(target);
    const isBareSite = u.pathname === "/" || u.pathname === "";
    const rootUrl = isBareSite ? (await discover(target)).url : target;
    const entries = await resolveCatalog(rootUrl);
    if (json) {
      process.stdout.write(JSON.stringify(entries, null, 2) + "\n");
      return 0;
    }
    process.stdout.write(`${c.green("resolved")} ${entries.length} entr(ies) from ${rootUrl}\n`);
    for (const e of entries) {
      const label = names ? resolveDisplayName(e) : e.identifier;
      process.stdout.write(`  ${c.dim(`d${e.depth}`)} ${c.bold(label)} ${c.dim(e.type)}\n`);
    }
    return 0;
  } catch (e) {
    process.stderr.write(c.red(`resolve failed: ${(e as Error).message}\n`));
    return 1;
  }
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(c.red(`fatal: ${e?.message ?? e}\n`));
    process.exit(1);
  });
