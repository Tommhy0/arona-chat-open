# Plana persona / 普拉娜人设与切换

[Plana original fan prompt](../backend/src/prompts/plana.ts) is independent from [Arona](../backend/src/prompts/arona.ts). It emphasizes composed precision, understated warmth, quiet humor, respect for Sensei and Arona-senpai, and emotional variation without becoming a robotic stereotype. It defaults to a spoiler-light portrayal. The official [fourth anniversary event](https://4th-anniversary.bluearchive.jp/?menu=attraction) and [fifth anniversary site](https://5th-anniversary.bluearchive.jp/about) establish that Arona and Plana are distinct characters; the phrasing, behavior guide, and examples are original fan interpretation, not an official transcript.

The header selector chooses the persona for the next submitted reply and regeneration, including within an existing conversation. The choice is saved in this browser; model selection and server settings are independent.

- 默认 / Default: unchanged D1 setting → environment setting → built-in Arona fallback.
- 阿罗娜 / Arona: explicit built-in Arona prompt.
- 普拉娜 / Plana: explicit built-in Plana prompt.

Explicit selections choose one of two server-owned constants, never a client-supplied arbitrary system prompt. They do not change the stored server default. Runtime date/time and username injection remain the same. Base64 attachment rebuild preserves the original submitted system message. Both inference paths persist the requested persona with the assistant reply, adding a nullable column through the existing additive schema-v27 migration. Old replies without recorded persona are labeled Assistant rather than incorrectly assigning a character. Shared views preserve recorded persona. No privileged endpoint is made available by selecting a role.

## Local UI trial

From the repo root (Node and dependencies installed):

```sh
npm run preview:local
```

The launcher binds only to 127.0.0.1:4318 and opens a preview-only sign-in link using a fresh, random session password. It makes no real model calls, does not require an account or real API credential, and shows clearly labeled fixed example replies. Use the header selector, type a synthetic message, and switch to the other persona; earlier reply labels remain unchanged. Close the running terminal or Ctrl+C to stop it. For actual AI responses, configure and run the existing backend and provider according to the repository setup, with real credentials supplied by the operator; the preview does not replace this. Do not deploy the preview password as an access-control mechanism.
