# BA Next frontend framework

This branch rebuilds the actual React chat workspace, not a disconnected design mockup. It follows the local **ba-frontend-style-next 4.7.0** design rules while retaining the public repository's original backend endpoints, store, routes, messaging, model/provider management, and three saved theme keys. No private conversation, API key, or copied local skill asset has been added.

## Framework

- `frontend/src/components/NextShell.tsx`: shared header, real model selection, procedural geometric stage, entry curtain and one click/focus overlay for app and modal portals.
- `frontend/src/next.css`: design tokens and layout rules; navy text, white and light-blue surfaces, cyan accents, yellow confirmation/selection highlights. Background and decoration only are skewed; text, icons and hit regions remain upright.
- Unifies the sidebar/archive, header, persistent composer and floating **action** dock across the existing themes. The action dock does not display a persistent selection stripe because it executes actions rather than routes. History indicates the active session.
- Settings have a fixed header/footer and independent content scroll. Desktop category sidebar uses the triangle/cross/plus/circle motif; at 520px or less it becomes horizontal. Arrow keys, Home/End, Escape and focus return are supported. Real preferences are unchanged and retain their original immediate-save semantics; Done closes the dialog.
- The geometric backdrop has no new full-screen image dependency; static grid/dots and two independent 1.25-second counter-phase light layers. Motion preference freezes lights and disables decorative click/entry animations. New CSS/inline SVG shapes are original adaptations; no private Next assets, official images or game audio have been newly imported.

The pre-existing public project avatar remains unchanged. Existing markup styles for Markdown, message actions and legacy controls remain in `index.css`; the new shell and theme rules are layered after them. The procedural click effect and curtain intentionally approximate the visual grammar without copying the skill's local renderer/texture bundle; they are not claimed to be its exact shader/asset implementation. The design is adapted for a chat application rather than a pixel-identical copy of the game UI.

## Local preview and tests

```sh
npm ci
npm run build:frontend
npm run build:backend
npx playwright install chromium
npx playwright test --config playwright.next.config.ts
```

The browser tests start a Vite server on 127.0.0.1:4317, generate an ephemeral preview-only password, and block other network requests. They never call a live model or authenticate to a real account. Set `NEXT_UI_BROWSER` to an existing Chromium/Edge executable if preferred. If a synthetic preview server is already running, pass matching `NEXT_UI_TEST_PASSWORD` and set `NEXT_UI_REUSE_SERVER=1`. Do not use production credentials. Screenshots from the tests are stored under ignored `test-results/`; their preview banner identifies all conversation responses as examples. Tests cover viewport widths 1440, 390, 320, direct model switching, synthetic chat, session navigation and rename, attachment/library entry, fixed settings sidebar and header/footer, selected tabs, focus restoration, theme switch and motion controls.

## Build repair

`ChatShare` and `SharedChatData` were referenced by the existing share UI but missing from the shared type module. Their definitions match the responses in `backend/src/routes-account.ts`; no backend route or authorization logic was changed. Live Clerk, real model providers, backend storage, and cross-browser/mobile-device behavior still require verification in their respective environments.
