English | [简体中文](README-cn.md)

# Arona Chat — Windows Desktop Edition

![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6.svg)
![Electron](https://img.shields.io/badge/Electron-Desktop-47848F.svg?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB.svg?logo=react&logoColor=111827)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6.svg?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg?logo=vite&logoColor=white)

**Arona Chat** is a standalone **Windows Desktop (`.exe`)** AI chat client inspired by the *Blue Archive* “Shittim Chest” interface. Double-click the `.exe` to launch immediately — **no web server, no browser tab, no Cloudflare deployment, and no Clerk login required**.

All conversations, attachments, library files, usage analytics, and API keys are stored locally on your Windows machine, with API keys encrypted via Windows DPAPI (`safeStorage`).

---

## ✨ Highlights

- **🖥️ Native Windows `.exe` Release (Installer + Portable)**
  - Zero cloud dependencies: embeds a local loopback multi-protocol LLM engine inside Electron.
  - Offers both a standard Windows Setup installer (`Arona-Chat-*-win-x64-setup.exe`) and a zero-install single-file Portable executable (`Arona-Chat-*-win-x64-portable.exe`).
  - API keys encrypted at rest with Windows DPAPI; local data stored cleanly in `%APPDATA%\Arona Chat\`.
- **💙 Enlarged Interactive Arona & Plana Stage + Autonomous Idle Animations**
  - Switch cleanly between **Arona (阿罗娜)** and **Plana (普拉娜)** right from the top header without relabeling earlier replies (legacy/default messages remain cleanly neutral), paired with the bundled Sensei doodle default avatar (custom upload still supported).
  - Switch anytime in **Settings → 界面外观** between **Big Interactive Mode (大互动版)** — where enlarged Arona and Plana stand in the main workspace with live speech bubbles anchored directly above the active character — and **Classic Mode (原版)** with a compact top character bar.
  - Real request lifecycle drives expressions & halos (`idle → waiting/thinking → responding → success → idle`, with independent `cancelled` / `error` feedback and Arona's rare explicit-roleplay / preview-only `angry` strip).
  - Weighted autonomous idle behaviors with cooldowns and mutex groups: running back and forth safely above the composer, Arona secretly napping on a school desk (click or press Enter to startle her awake!), Arona sipping strawberry milk, Plana sitting quietly daydreaming, Arona & Plana duo interaction, and geometric fragment particle teleportation (`△`, `○`, `＋`, diamond). Typing or sending immediately interrupts leisure animations; supports `prefers-reduced-motion`, Settings toggle, and zero background CPU when hidden.
  - All internal thinking/reasoning text is strictly hidden across closed-source and open-source models while preserving literal `<think>` examples inside Markdown inline/fenced code; Token usage and active model selection live cleanly inside **Settings**.
- **🌿 Chat-First Productivity Features (Fork, BTW Side Chat, Inline Edit & Search)**
  - **Fork (分支对话)**: Branch from any message copying only the prefix context and attachments into a new independent conversation while keeping the original session completely untouched, complete with origin banner and one-click return.
  - **BTW Side Chat (侧边聊天)**: Toggle an isolated side chat (docked right on desktop, overlay drawer on narrow screens) that inherits a frozen read-only anchor snapshot, supports independent streaming/stop/retry/drafts, never pollutes the main thread, and lets you quote replies back or promote the side chat into a standalone conversation.
  - **Core Chat Polish**: Inline user message edit & resend, in-conversation keyword search, version switching on regenerated replies, CJK IME composition guard, draft recovery on failed send, mid-stream Stop/Cancel, 1-click code/message copy, `Ctrl + K` new chat, and local image/PDF/text attachments.
- **🔑 15 Mainstream LLM Presets & Full Multi-Protocol Engine**
  - Built-in one-click presets with **Live Connection Test** and **Upstream Model Fetch**:
    - **Cloud APIs**: OpenRouter, OpenAI (Chat & Responses API), Anthropic Claude (native `x-api-key`), Google Gemini (native `x-goog-api-key`), DeepSeek (V3 / R1), Alibaba DashScope (Qwen), Zhipu GLM, Moonshot (Kimi), Volcengine Ark (Doubao), SiliconFlow, xAI (Grok), Groq, Azure OpenAI, plus any custom relay.
    - **Local Models**: Direct keyless connection to **Ollama** (`127.0.0.1:11434/v1`) and **LM Studio** (`127.0.0.1:1234/v1`).
  - Automatic `/v1` endpoint normalization, accidental `Bearer ` prefix stripping, and provider-safe parameter filtering (no cross-provider HTTP 400 errors).
- **🎨 Shittim Chest Desktop Interface & Dual Layout Modes**
  - Full-width bottom action dock flush with window edges featuring 6 evenly spaced raised layered icons (`会话`, `新对话`, `日常`, `侧聊`, `资料库`, `附件`) and a live local `HH:mm` clock on the far right, paired with an independent floating frosted-glass left sidebar that never intersects the dock.
  - Centered home ready card paired with a dedicated **Daily Tasks (`日常`)** page for 30° slanted starter task cards, calm first-launch splash + WebGL2/2D Shittim Chest transition curtains on startup and view/persona switches, fixed-rail native `<dialog>` Settings modal, and subtle click-ripple feedback.

---

## 🖼️ Screenshots

### Big Interactive Home & Centered Ready Card
![Arona Chat Big Interactive Home](assets/screenshots/ba-next-home.png)

### Interactive Chat Workspace & Character-Anchored Bubbles
![Arona Chat Conversation](assets/screenshots/ba-next-chat.png)

### Dedicated Daily Tasks (`日常`) Page
![Arona Chat Daily Tasks](assets/screenshots/ba-next-daily.png)

### One-Click Mainstream LLM API Key Presets & Connection Test
![Arona Chat API Providers](assets/screenshots/ba-next-providers.png)

### Shittim Night Navy Theme (Plana Active)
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
├── frontend/       # React 18 + TypeScript + Vite 6 + Zustand desktop UI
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
