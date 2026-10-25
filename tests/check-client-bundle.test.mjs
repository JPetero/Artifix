import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { scanBundle } from "../scripts/check-client-bundle.mjs";

const dir = mkdtempSync(join(tmpdir(), "artifix-bundle-"));
after(() => rmSync(dir, { recursive: true, force: true }));

function bundle(files) {
  const root = mkdtempSync(join(dir, "static-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

test("a clean bundle passes, and font names never trip the sk_ rule", () => {
  const root = bundle({
    "chunks/app.js": 'const a="Sign in to generate.";fetch("/api/upload")',
    "css/fonts.css": ".__className_space_grotesk_abc{font-family:space_grotesk_Fallback}",
  });
  assert.deepEqual(scanBundle(root, { names: ["HF_CREDENTIALS"], values: { HF_CREDENTIALS: undefined } }), []);
});

test("secret prefixes, server-only names and literal secret values fail the check", () => {
  const root = bundle({
    "chunks/a.js": 'const k="pdl_live_apikey_01abc123"',
    "chunks/a2.js": 'const n="pdl_ntfset_01abc123"',
    "chunks/a3.js": 'const t="live_7d279f61a3499fed520f7cd8c08"',
    "chunks/b.js": 'x("whsec_deadbeef")',
    "chunks/c.js": 'u="mongodb+srv://user:pw@cluster0.example.net/db"',
    "chunks/nested/d.js": "process.env.HF_CREDENTIALS",
    "chunks/e.js": 'h={Authorization:"Key keyid123:hfSecretValue456"}',
    "chunks/f.js": 'r="re_canaryResendValue"',
  });
  const findings = scanBundle(root, {
    names: ["HF_CREDENTIALS", "AUTH_SECRET"],
    values: { AUTH_RESEND_KEY: "re_canaryResendValue", CRON_SECRET: "short" },
  });
  const by = (file) => findings.filter((f) => f.file.replaceAll("\\", "/") === file).map((f) => f.rule);
  assert.deepEqual(by("chunks/a.js"), ["Paddle API key"]);
  assert.deepEqual(by("chunks/a2.js"), ["Paddle notification secret"]);
  // The client-side token is public by design (Paddle.js needs it).
  assert.deepEqual(by("chunks/a3.js"), []);
  assert.deepEqual(by("chunks/b.js"), ["webhook signing secret"]);
  assert.deepEqual(by("chunks/c.js"), ["MongoDB URI with credentials"]);
  assert.deepEqual(by("chunks/nested/d.js"), ["server-only variable name HF_CREDENTIALS"]);
  assert.deepEqual(by("chunks/e.js"), ["Higgsfield Key header"]);
  assert.deepEqual(by("chunks/f.js"), ["value of AUTH_RESEND_KEY"]);
  // Findings name the rule, never the secret.
  assert.ok(!JSON.stringify(findings).includes("re_canaryResendValue"));
});

test("provider and mail key formats fail the check too (decision 13.35)", () => {
  const root = bundle({
    "chunks/openai.js": 'k="sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz012345"',
    "chunks/google.js": 'k="AIzaSyA1234567890abcdefghijklmnopqrstuv"',
    "chunks/eleven.js": 'k="sk_0123456789abcdef0123456789abcdef0123456789abcdef"',
    "chunks/resend.js": 'k="re_AbC123xy_ZyXwVuTsRqPoNm987"',
    "chunks/xendit.js": 'k="xnd_production_AbCdEf0123456789"',
    "chunks/clean.js": 'a="task-proj-runner";b="mask_0123";c="are_you_sure_about_this"',
  });
  const by = (file) => scanBundle(root).filter((f) => f.file.replaceAll("\\", "/") === file).map((f) => f.rule);
  assert.deepEqual(by("chunks/openai.js"), ["OpenAI API key"]);
  assert.deepEqual(by("chunks/google.js"), ["Google API key"]);
  assert.deepEqual(by("chunks/eleven.js"), ["ElevenLabs API key"]);
  assert.deepEqual(by("chunks/resend.js"), ["Resend API key"]);
  assert.deepEqual(by("chunks/xendit.js"), ["Xendit secret key"]);
  assert.deepEqual(by("chunks/clean.js"), []);
});
