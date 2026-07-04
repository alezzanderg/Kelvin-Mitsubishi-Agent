#!/usr/bin/env node
/**
 * Bloquea commits que incluyan API keys o archivos .env con secretos.
 *
 * Uso:
 *   node scripts/check-secrets.mjs --staged   # pre-commit hook
 *   node scripts/check-secrets.mjs --ci       # CI: archivos trackeados + diff del push
 *   node scripts/check-secrets.mjs            # verificar .env trackeados
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const STAGED = process.argv.includes("--staged");
const CI = process.argv.includes("--ci");

const ALLOWED_ENV_FILES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
]);

const SKIP_SCAN_PREFIXES = ["node_modules/", "dist/", ".cache/"];

function isForbiddenEnvFile(relativePath) {
  const base = path.basename(relativePath).toLowerCase();
  if (!base.startsWith(".env")) {
    return false;
  }
  if (ALLOWED_ENV_FILES.has(base)) {
    return false;
  }
  if (base.endsWith(".example") || base.endsWith(".sample") || base.endsWith(".template")) {
    return false;
  }
  return true;
}

const SECRET_PATTERNS = [
  { name: "Anthropic API key", pattern: /sk-ant-api[a-zA-Z0-9_-]{10,}/ },
  { name: "Voyage API key", pattern: /(?:^|[\s"'`=])vo_[a-zA-Z0-9_-]{10,}/m },
  { name: "MongoDB URI con credenciales", pattern: /mongodb(?:\+srv)?:\/\/[^\s/]+:[^\s/@]+@/i },
  {
    name: "Variable ANTHROPIC_API_KEY con valor",
    pattern: /^ANTHROPIC_API_KEY\s*=\s*(?!#|\s*$)[^\s#]+/m,
  },
  {
    name: "Variable VOYAGE_API_KEY con valor",
    pattern: /^VOYAGE_API_KEY\s*=\s*(?!#|\s*$)[^\s#]+/m,
  },
  {
    name: "Variable MONGODB_URI con valor",
    pattern: /^MONGODB_URI\s*=\s*(?!#|\s*$)mongodb/i,
  },
];

function git(args) {
  try {
    return execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function shouldSkipScan(relativePath) {
  const normalized = relativePath.replace(/\\/g, "/");
  return SKIP_SCAN_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function scanContent(relativePath, content) {
  const findings = [];
  for (const { name, pattern } of SECRET_PATTERNS) {
    if (pattern.test(content)) {
      findings.push({ file: relativePath, reason: name });
    }
  }
  return findings;
}

function readStagedContent(relativePath) {
  return git(["show", `:${relativePath}`]) ?? "";
}

function readTrackedContent(relativePath) {
  return git(["show", `HEAD:${relativePath}`]) ?? "";
}

function getStagedFiles() {
  const output = git(["diff", "--cached", "--name-only", "--diff-filter=ACM"]);
  if (output === null) {
    console.error("check-secrets: no es un repositorio git.");
    process.exit(1);
  }
  return output ? output.split("\n").filter(Boolean) : [];
}

function getCiFiles() {
  const tracked = git(["ls-files"]);
  if (!tracked) {
    return [];
  }

  const files = new Set(tracked.split("\n").filter(Boolean));

  const before = process.env["GITHUB_EVENT_BEFORE"];
  if (before && before !== "0000000000000000000000000000000000000000") {
    const diff = git(["diff", "--name-only", before, "HEAD"]);
    if (diff) {
      for (const file of diff.split("\n").filter(Boolean)) {
        files.add(file);
      }
    }
  }

  return [...files];
}

function checkFile(relativePath, readContent) {
  const normalized = relativePath.replace(/\\/g, "/");
  const violations = [];

  if (isForbiddenEnvFile(normalized)) {
    violations.push({
      file: normalized,
      reason: "Archivo .env no permitido (usa .env.example sin valores reales)",
    });
    return violations;
  }

  const base = path.basename(normalized).toLowerCase();
  if (
    ALLOWED_ENV_FILES.has(base) ||
    base.endsWith(".example") ||
    base.endsWith(".sample") ||
    base.endsWith(".template")
  ) {
    return violations;
  }

  if (shouldSkipScan(normalized)) {
    return violations;
  }

  const content = readContent(relativePath);
  if (content) {
    violations.push(...scanContent(normalized, content));
  }

  return violations;
}

function main() {
  const violations = [];

  if (STAGED) {
    for (const file of getStagedFiles()) {
      violations.push(...checkFile(file, readStagedContent));
    }
  } else if (CI) {
    for (const file of getCiFiles()) {
      violations.push(...checkFile(file, readTrackedContent));
    }
  } else {
    const tracked = git(["ls-files"]);
    if (tracked) {
      for (const file of tracked.split("\n").filter(Boolean)) {
        if (isForbiddenEnvFile(file.replace(/\\/g, "/"))) {
          violations.push({
            file,
            reason: "Archivo .env trackeado — ejecuta: git rm --cached <archivo>",
          });
        }
      }
    }
  }

  if (violations.length === 0) {
    if (!STAGED) {
      console.log("check-secrets: OK");
    }
    process.exit(0);
  }

  console.error("\n⛔ Secretos detectados — commit bloqueado\n");
  for (const v of violations) {
    console.error(`  • ${v.file}: ${v.reason}`);
  }
  console.error("\nLas API keys van solo en .env (local, gitignored).");
  console.error("Plantilla permitida: .env.example (valores vacíos).\n");
  process.exit(1);
}

main();
