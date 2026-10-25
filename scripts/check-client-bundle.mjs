// Brief §10: fails the build when the client bundle (.next/static) holds a
// secret. `pnpm build` runs it after `next build`, with .env.local loaded, and
// it checks three things:
//   - well-known secret prefixes (Paddle API keys and notification secrets,
//     whsec_ webhook secrets, credentialed MongoDB URIs, a `Key id:secret`
//     header); Paddle's client-side token (test_/live_) is public by design;
//   - the names of server-only variables (SECRET_KEYS in lib/env-schema.ts),
//     a sign that a server module reached the browser;
//   - the value of every secret variable set in this build's env.
// Findings name the file and the rule, never the matched text.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Prefix rules. `\b` keeps `space_grotesk_` and the like from tripping `sk_`. */
export const PREFIX_RULES = [
  { name: "Paddle API key", pattern: /\bpdl_(?:live|sdbx)_apikey_[A-Za-z0-9]/ },
  { name: "Paddle notification secret", pattern: /\bpdl_ntfset_[A-Za-z0-9]/ },
  { name: "webhook signing secret", pattern: /\bwhsec_/ },
  { name: "MongoDB URI with credentials", pattern: /mongodb(?:\+srv)?:\/\/[^\s"'`@/]+@/ },
  { name: "Higgsfield Key header", pattern: /\bKey [\x21-\x39\x3b-\x7e]{6,}:[\x21-\x7e]{6,}/ },
  // Direct providers and mail (decision 13.35): their documented key formats.
  { name: "OpenAI API key", pattern: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}/ },
  { name: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "ElevenLabs API key", pattern: /\bsk_[0-9a-f]{40,}\b/ },
  { name: "Resend API key", pattern: /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{12,}/ },
  { name: "Xendit secret key", pattern: /\bxnd_(?:development|production)_[A-Za-z0-9]{10,}/ },
];

/** Secret values shorter than this are too generic to search for. */
const MIN_VALUE_LENGTH = 8;

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Scans every file under `dir`. `names` are server-only variable names;
 * `values` maps a variable name to its secret value. Returns one finding per
 * file and rule: `{ file, rule }`, with `file` relative to `dir`.
 */
export function scanBundle(dir, { names = [], values = {} } = {}) {
  const rules = [
    ...PREFIX_RULES,
    ...names.map((name) => ({
      name: `server-only variable name ${name}`,
      pattern: new RegExp(`\\b${escape(name)}\\b`),
    })),
    ...Object.entries(values)
      .filter(([, value]) => typeof value === "string" && value.trim().length >= MIN_VALUE_LENGTH)
      .map(([name, value]) => ({ name: `value of ${name}`, literal: value.trim() })),
  ];
  const findings = [];
  for (const path of files(dir)) {
    const text = readFileSync(path, "utf8");
    for (const rule of rules) {
      const hit = rule.literal ? text.includes(rule.literal) : rule.pattern.test(text);
      if (hit) findings.push({ file: relative(dir, path), rule: rule.name });
    }
  }
  return findings;
}

async function secretKeys() {
  // lib/env-schema.ts uses extensionless imports (bundler resolution).
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!specifier.startsWith(".") || error.code !== "ERR_MODULE_NOT_FOUND") throw error;
        return nextResolve(`${specifier}.ts`, context);
      }
    },
  });
  const { SECRET_KEYS } = await import("../lib/env-schema.ts");
  return SECRET_KEYS;
}

/**
 * The build's client folder: `{distDir}/static`, where distDir follows
 * next.config.ts (NEXT_DIST_DIR, for parallel local builds, else `.next`).
 */
export function staticDir(env = process.env) {
  const distDir = env.NEXT_DIST_DIR?.trim() || ".next";
  if (/^[\\/]|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/.test(distDir)) throw new Error("check-client-bundle: NEXT_DIST_DIR must be a folder inside the project.");
  return join(fileURLToPath(new URL("../", import.meta.url)), distDir, "static");
}

async function main() {
  const dir = staticDir();
  const label = relative(fileURLToPath(new URL("../", import.meta.url)), dir).replaceAll("\\", "/");
  try {
    if (!statSync(dir).isDirectory()) throw new Error();
  } catch {
    console.error(`check-client-bundle: ${label} not found. Run next build first.`);
    return 1;
  }
  const names = await secretKeys();
  const values = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const findings = scanBundle(dir, { names, values });
  if (findings.length === 0) {
    console.log(`check-client-bundle: no secrets in ${label}.`);
    return 0;
  }
  console.error("check-client-bundle: secrets found in the client bundle:");
  for (const { file, rule } of findings) console.error(`  - ${file}: ${rule}`);
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main();
}
