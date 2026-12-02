import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const configUrl = new URL("../prisma.config.js", import.meta.url).href;
const missingEnv = fileURLToPath(new URL("./.does-not-exist-for-config-test", import.meta.url));
function inspect(overrides) {
  const source = 'try { const {default:config}=await import(' + JSON.stringify(configUrl) + '); console.log(JSON.stringify({host:new URL(config.datasource.url).hostname})); } catch (error) { console.log(JSON.stringify({error:error.message})); }';
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", source], {
    encoding: "utf8", env: { ...process.env, NODE_ENV: "production", RAILWAY_PROJECT_ID: "config-regression-test", RAILWAY_ENVIRONMENT_ID: "", DATABASE_URL: "", DIRECT_URL: "", DOTENV_CONFIG_PATH: missingEnv, ...overrides },
  }).trim());
}
test("Railway migration refuses missing variables and stale localhost DIRECT_URL instead of falling back to localhost", () => {
  assert.match(inspect({}).error, /Isi DATABASE_URL dan DIRECT_URL/);
  assert.match(inspect({ DATABASE_URL: "postgresql://fixture@ep-pooled.example.neon.tech/neondb", DIRECT_URL: "postgresql://localhost:5432/sdkatelier" }).error, /DIRECT_URL masih menunjuk localhost/);
  assert.match(inspect({ DATABASE_URL: "postgresql://localhost:5432/sdkatelier" }).error, /DATABASE_URL masih menunjuk localhost/);
});
test("Neon migration uses direct URL while leaving local generation usable without cloud credentials", () => {
  assert.equal(inspect({ DATABASE_URL: "postgresql://fixture@ep-pooled.example.neon.tech/neondb", DIRECT_URL: "postgresql://fixture@ep-direct.example.neon.tech/neondb" }).host, "ep-direct.example.neon.tech");
  assert.equal(inspect({ DATABASE_URL: "postgresql://fixture@ep-pooled.example.neon.tech/neondb" }).host, "ep-pooled.example.neon.tech");
  assert.equal(inspect({ NODE_ENV: "development", RAILWAY_PROJECT_ID: "" }).host, "localhost");
});
