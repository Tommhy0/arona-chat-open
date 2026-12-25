import test from "node:test";
import assert from "node:assert/strict";
import { ARONA_SYSTEM_PROMPT } from "../../backend/src/prompts/arona";
import {
  DEFAULT_SYSTEM_PROMPT_SETTING,
  buildInjectedSystemPrompt,
  getSystemPromptSetting,
} from "../../backend/src/backend-utils";
import type { Env } from "../../backend/src/types";

function mockDb(settings: Record<string, string | null> = {}, username: string | null = "Sensei") {
  return {
    prepare: (sql: string) => ({
      bind: (...params: unknown[]) => ({
        first: async () => {
          if (sql.includes("FROM app_settings")) {
            const value = settings[String(params[0])];
            return value == null ? null : { value };
          }
          if (sql.includes("SELECT username FROM profiles")) {
            return username == null ? null : { username };
          }
          throw new Error("Unexpected query in prompt test");
        },
      }),
    }),
  } as any;
}

const env = (override?: string) => ({ SYSTEM_PROMPT_SETTING: override }) as Env;

test("the default export uses the dedicated persona and retains task, language and rendering constraints", () => {
  assert.equal(DEFAULT_SYSTEM_PROMPT_SETTING, ARONA_SYSTEM_PROMPT);
  for (const fragment of [
    "Shittim Chest", "Plana", "strawberry milk", "阿罗娜", "老师",
    "Emotional dynamics and continuity", "Sensei corrects you",
    "Preserve the user's original answer exactly", "solve independently",
    "do not say you will keep working", "machine-readable output",
  ]) {
    assert.ok(ARONA_SYSTEM_PROMPT.toLowerCase().includes(fragment.toLowerCase()), fragment);
  }
  assert.ok(ARONA_SYSTEM_PROMPT.includes(String.raw`f(x) = \frac{x}{e^x}`));
  assert.ok(ARONA_SYSTEM_PROMPT.includes(String.raw`> f(x) = \frac{x}{e^x}`));
  assert.ok(!ARONA_SYSTEM_PROMPT.includes(String.raw`\\frac`), "LaTeX backslashes must not double");
  assert.ok(ARONA_SYSTEM_PROMPT.includes("$f(x)$"));
  assert.ok(ARONA_SYSTEM_PROMPT.includes("> $$"));
});

test("built-in persona is the fallback for unset or whitespace-only settings", async () => {
  assert.equal(await getSystemPromptSetting(mockDb(), env()), ARONA_SYSTEM_PROMPT);
  assert.equal(await getSystemPromptSetting(mockDb({ system_prompt_setting: " \n " }), env("  ")), ARONA_SYSTEM_PROMPT);
});

test("admin environment or database overrides still replace the built-in default", async () => {
  assert.equal(await getSystemPromptSetting(mockDb(), env("  ENV_OVERRIDE  ")), "ENV_OVERRIDE");
  assert.equal(
    await getSystemPromptSetting(mockDb({ system_prompt_setting: "  DB_OVERRIDE  " }), env("ENV_OVERRIDE")),
    "DB_OVERRIDE",
  );
});

test("runtime injected prompt includes the approved persona, time zone and configured nickname", async () => {
  const value = await buildInjectedSystemPrompt(mockDb({ system_prompt_timezone: "Asia/Shanghai" }, "Test-Sensei"), env(), "test-user");
  assert.ok(value.startsWith(ARONA_SYSTEM_PROMPT + "\nCurrent date and time"));
  assert.ok(value.includes("UTC+8 (Beijing, China)"));
  assert.ok(value.includes('The current user\'s username is "Test-Sensei"'));
  assert.equal(value.split(ARONA_SYSTEM_PROMPT).length, 2, "the persona is injected once");
});

test("default Sensei profile and invalid time zone keep the original fallback behavior", async () => {
  const value = await buildInjectedSystemPrompt(mockDb({ system_prompt_timezone: "Invalid/Zone" }, "Sensei"), env(), "test-user");
  assert.ok(value.startsWith(ARONA_SYSTEM_PROMPT));
  assert.ok(value.includes("Current date and time (UTC):"));
  assert.ok(!value.includes("The current user's username is"));
});

test("runtime injection also preserves custom prompt overrides instead of appending the default", async () => {
  const value = await buildInjectedSystemPrompt(mockDb({}, null), env("CUSTOM_PROMPT"), "test-user");
  assert.ok(value.startsWith("CUSTOM_PROMPT\nCurrent date and time"));
  assert.ok(!value.includes(ARONA_SYSTEM_PROMPT));
});
