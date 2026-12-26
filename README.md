English | [简体中文](README-cn.md)

# Arona Chat — Windows Desktop Edition

![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6.svg)
![UI](https://img.shields.io/badge/UI-BA%20Style%20Next%20v4.7-72DAFF.svg)

**Arona Chat** is a standalone **Windows Desktop (`.exe`)** AI chat client inspired by the *Blue Archive* “Shittim Chest” interface. Double-click the `.exe` to launch immediately — **no web server, no browser tab, no Cloudflare deployment, and no Clerk login required**.

All conversations, attachments, library files, usage analytics, and API keys are stored locally on your Windows machine, with API keys encrypted via Windows DPAPI (`safeStorage`).

---

## ✨ Highlights

- **🖥️ Native Windows `.exe` Release (Installer + Portable)**
  - Zero cloud dependencies: embeds a local loopback multi-protocol LLM engine inside Electron.
  - Offers both a standard Windows Setup installer (`Arona-Chat-*-win-x64-setup.exe`) and a zero-install single-file Portable executable (`Arona-Chat-*-win-x64-portable.exe`).
  - API keys encrypted at rest with Windows DPAPI; local data stored cleanly in `%APPDATA%\Arona Chat\`.
- **💙 Authentic Arona & Plana Dual Personas + Dynamic Lifecycle Animations**
  - Switch seamlessly between **Default**, **Arona (阿罗娜)**, and **Plana (普拉娜)** right from the workspace header without relabeling earlier replies (default/legacy messages stay cleanly neutral).
  - Independent original fan-art sprite atlases & portraits driven purely by real request lifecycle (`idle → waiting/thinking → responding → success → idle`, with independent `cancelled` / `error` feedback and Arona's rare explicit-roleplay / preview-only `angry` strip), supporting `prefers-reduced-motion` and static fallback.
  - All internal thinking/reasoning text is strictly hidden across closed-source and open-source models while preserving literal `<think>` examples inside Markdown inline/fenced code; Token usage lives cleanly inside **Settings → Usage**.
- **🔑 15 Mainstream LLM Presets & Full Multi-Protocol Engine**
  - Built-in one-click presets with **Live Connection Test** and **Upstream Model Fetch**:
    - **Cloud APIs**: OpenRouter, OpenAI (Chat & Responses API), Anthropic Claude (native `x-api-key`), Google Gemini (native `x-goog-api-key`), DeepSeek (V3 / R1), Alibaba DashScope (Qwen), Zhipu GLM, Moonshot (Kimi), Volcengine Ark (Doubao), SiliconFlow, xAI (Grok), Groq, Azure OpenAI, plus any custom relay.
    - **Local Models**: Direct keyless connection to **Ollama** (`127.0.0.1:11434/v1`) and **LM Studio** (`127.0.0.1:1234/v1`).
  - Automatic `/v1` endpoint normalization, accidental `Bearer ` prefix stripping, and provider-safe parameter filtering (no cross-provider HTTP 400 errors).
- **🎨 Rebuilt UI with BA Style Next v4.7**
  - Default animated geometric sky grid (static text, pause toggle, full `prefers-reduced-motion` support), unique `nulla2011/bluearchive-logo` brand mark, standalone top-right `.ba-quick` tool plate, 30° slanted starter cards, half-raised bottom dock with original layered icons, native `<dialog>` top-layer modals, and unmodified upstream `ba-click-fx` click feedback.
  - Full usability upgrades: CJK IME composition guard, draft recovery on failed send, mid-stream Stop/Cancel, 1-click code & message copy, sidebar session search, `Ctrl + K` new chat shortcut, and local image/PDF/text attachment support.

---

## 🖼️ Screenshots

### Home Workspace & 30° Starter Cards
![Arona Chat BA Style Next Home](assets/screenshots/ba-next-home.png)

### Chat Workspace & Multi-Model Responses
![Arona Chat Conversation](assets/screenshots/ba-next-chat.png)

### One-Click Mainstream LLM API Key Presets & Connection Test
![Arona Chat API Providers](assets/screenshots/ba-next-providers.png)

### Shittim Night Navy Theme
![Arona Chat Night Navy](assets/screenshots/ba-next-night.png)

---

## 📥 Download & Run (Windows `.exe`)

1. Download either artifact from the [GitHub Releases](../../releases) page (or build locally into `release/`):
   - **`Arona-Chat-1.0.0-win-x64-setup.exe`** — Standard Windows installer with Start Menu & Desktop shortcuts.
   - **`Arona-Chat-1.0.0-win-x64-portable.exe`** — Standalone portable `.exe`, double-click to run directly.
2. Launch **Arona Chat** — it opens directly into the workspace with no login wall.
3. Open **设置 (Settings) → API 与厂商**:
   - Click any provider preset (e.g., OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, DashScope, Ollama).
   - Paste your API key (optional for local Ollama / LM Studio) and click **测试连接 (Test Connection)**.
   - Click **保存提供商 (Save Provider)**, then fetch or click a sample model to add it to your model list.
4. Start chatting with **Arona** or **Plana**!

> **Local Data Location**: `%APPDATA%\Arona Chat\` (accessible anytime via **设置 → 高级与数据 → 打开本地数据目录**).

---

## 🛠️ Build Windows `.exe` From Source

### Prerequisites
- Windows 10 / 11 (x64)
- Node.js 20+ (recommended Node 22 / 24) & npm

### Commands

```powershell
# 1. Install dependencies
npm ci

# 2. Run desktop app directly in development
npm run dev:desktop

# 3. Build Windows Setup .exe & Portable .exe into release/
npm run build:win
```

Output artifacts will be generated in `release/`:
- `release/Arona-Chat-1.0.0-win-x64-setup.exe`
- `release/Arona-Chat-1.0.0-win-x64-portable.exe`
- `release/SHA256SUMS.txt` (generated automatically in CI or via PowerShell `Get-FileHash`)

Automated GitHub Releases are configured in [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml) — pushing any tag matching `v*` (e.g. `git tag v1.0.0 && git push origin v1.0.0`) builds and attaches both `.exe` installers automatically.

---

## 🧪 Verification & Persona Lab

- **Unit & Integration Tests**: Covers Arona/Plana prompt invariants, multi-protocol LLM request/SSE compatibility, and embedded desktop local server persistence (`tests/unit/*.test.ts`).
- **Persona Evaluation Lab**: 12 multi-turn scenarios with A/B rubric evaluation ([`tools/persona-eval/README.md`](tools/persona-eval/README.md)):

```bash
node tools/persona-eval/run.mjs --mock --out tmp/persona-demo
node --test tools/persona-eval/evaluate.test.mjs
```

---

## 📁 Project Structure

```text
arona-chat-open/
├── desktop/        # Electron main process, DPAPI local HTTP+SSE backend, Windows icon & builder config
├── frontend/       # React + Vite + BA Style Next v4.7 UI
├── backend/        # Shared Arona/Plana system prompts, multi-protocol LLM adapter (+ optional Cloudflare Worker)
├── shared/         # Shared TypeScript types
├── tests/          # Unit, desktop server integration, and Playwright browser tests
└── tools/          # Arona Persona Lab A/B evaluation harness
```

## License & Notice

- Licensed under **GNU Affero General Public License v3** — see [LICENSE](LICENSE).
- Forked and expanded from [zhaozhuoran/arona-chat-open](https://github.com/zhaozhuoran/arona-chat-open).
- Resource & fan-art copyright notice: see [docs/RESOURCE_COPYRIGHT.md](docs/RESOURCE_COPYRIGHT.md) (both Arona and Plana sprite/portrait animation sets are original fan artwork; character rights belong to their respective original rights holders).
- This is a fan-made project and is not affiliated with *Blue Archive*, NEXON, Nexon Games, or Yostar.
