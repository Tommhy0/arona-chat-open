import test from "node:test";
import assert from "node:assert/strict";
import { ARONA_SYSTEM_PROMPT } from "../../backend/src/prompts/arona";
import { PLANA_SYSTEM_PROMPT } from "../../backend/src/prompts/plana";
import { buildInjectedSystemPrompt, isChatPersona } from "../../backend/src/backend-utils";
import type { Env } from "../../backend/src/types";

const db = {
  prepare: (sql: string) => ({
    bind: (...params: unknown[]) => ({
      first: async () => sql.includes("FROM app_settings")
        ? {value: params[0] === "system_prompt_setting" ? "CUSTOM_DEFAULT" : "Asia/Shanghai"}
        : {username: "Test-Sensei"},
    }),
  }),
} as any;
const env = {SYSTEM_PROMPT_SETTING: "ENV_DEFAULT"} as Env;
test("server-owned role selection preserves custom default and injects only the chosen built-in", async () => {
  assert.equal(isChatPersona("plana"), true);
  assert.equal(isChatPersona("arona"), true);
  assert.equal(isChatPersona("default"), true);
  assert.equal(isChatPersona("untrusted prompt"), false);
  assert.equal(isChatPersona({system:"unexpected"}), false);
  const d = await buildInjectedSystemPrompt(db, env, "fixture");
  assert.ok(d.startsWith("CUSTOM_DEFAULT\nCurrent date and time"));
  const a = await buildInjectedSystemPrompt(db, env, "fixture", "arona");
  const p = await buildInjectedSystemPrompt(db, env, "fixture", "plana");
  assert.ok(a.startsWith(ARONA_SYSTEM_PROMPT + "\nCurrent date and time"));
  assert.ok(p.startsWith(PLANA_SYSTEM_PROMPT + "\nCurrent date and time"));
  assert.ok(!p.includes(ARONA_SYSTEM_PROMPT));
  assert.ok(!p.includes("CUSTOM_DEFAULT"));
  assert.ok(p.includes("UTC+8 (Beijing, China)"));
  assert.ok(p.includes("Test-Sensei"));
  assert.ok(PLANA_SYSTEM_PROMPT.includes(String.raw`f(x)=\frac{x}{e^x}`));
  assert.ok(!PLANA_SYSTEM_PROMPT.includes(String.raw`\\(`), "LaTeX delimiters must not double-escape backslashes");
  assert.ok(!PLANA_SYSTEM_PROMPT.includes(String.raw`\\[`), "Display math delimiters must not double-escape backslashes");
  assert.ok(PLANA_SYSTEM_PROMPT.includes("阿罗娜前辈"));
  assert.ok(PLANA_SYSTEM_PROMPT.includes("Small illustrations of tone"));
});

test("default Sensei-equivalent nicknames do not awkwardly override Sensei address", async () => {
  const mkDb = (username: string) => ({
    prepare: (sql: string) => ({
      bind: (...params: unknown[]) => ({
        first: async () => sql.includes("FROM app_settings")
          ? { value: params[0] === "system_prompt_setting" ? "" : "Asia/Shanghai" }
          : { username },
      }),
    }),
  }) as any;
  for (const label of ["Sensei", "老师", "先生", "Preview Sensei"]) {
    const out = await buildInjectedSystemPrompt(mkDb(label), {} as Env, "fixture", "plana");
    assert.ok(!out.includes("The current user's username is"), `should not override for ${label}`);
  }
});
