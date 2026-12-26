import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const login = async (page: Page) => {
  // Block all remote traffic; only local preview server is allowed.
  await page.route("**/*", (route) =>
    route.request().url().startsWith("http://127.0.0.1:4317/") ? route.continue() : route.abort(),
  );
  await page.goto("/");
  await page.locator('input[type="password"]').fill(process.env.NEXT_UI_TEST_PASSWORD!);
  await page.getByRole("button", { name: "进入什亭之匣终端" }).click();
  await expect(page.locator(".arona-preview-banner")).toBeVisible();
  await expect(page.locator(".arona-header")).toBeVisible();
  // Wait for official BA-Motion startup curtain to finish (if running)
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });
  // Clear transient preview toast before capturing screenshots
  await expect(page.locator(".arona-toast")).toHaveCount(0, { timeout: 6500 });
};

const shot = async (page: Page, label: string) => {
  await page.waitForTimeout(350);
  await expect(page.locator(".arona-toast")).toHaveCount(0, { timeout: 6500 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `test-results/next-ui-${label}.png` });
};

const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];

for (const viewport of viewports) {
  test(`BA Next strict responsive workspace ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await login(page);

    // 1. Unique nulla2011/bluearchive-logo PNG present and decoded
    const brandLogos = page.locator('img[data-ba-brand-logo="true"]');
    await expect(brandLogos).toHaveCount(1);
    const logoWidth = await brandLogos.evaluate((img: HTMLImageElement) => img.naturalWidth);
    expect(logoWidth).toBeGreaterThan(200);

    // 2. Independent AA .ba-quick top-right tool card (SOLE Settings entry in main UI)
    await expect(page.locator(".ba-quick.arona-quick-tools")).toBeVisible();
    await expect(page.locator(".ba-quick.arona-quick-tools .ba-quick__option")).toBeVisible();
    await expect(page.getByRole("button", { name: "打开设置" })).toHaveCount(1);

    // 2b. Zero duplicate controls in header/sidebar and zero token usage pills in main workspace
    await expect(page.locator(".arona-sidebar-toggle")).toHaveCount(0);
    await expect(page.locator(".arona-status-pill")).toHaveCount(0);
    await expect(page.locator(".arona-sidebar__actions")).toHaveCount(0);
    await expect(page.locator(".arona-usage-pill")).toHaveCount(0);
    await expect(page.locator(".arona-clock-pill")).toHaveCount(0);

    // 3. Half-raised bottom action dock (.ba-float-dock[data-ba-dock="actions"]), 4 unique items, no yellow underline
    const dockButtons = page.locator('.ba-float-dock[data-ba-dock="actions"] > button');
    await expect(dockButtons).toHaveCount(4);
    await expect(dockButtons).toHaveText(["会话", "新对话", "资料库", "附件"]);
    await expect(page.locator(".arona-composer")).toBeVisible();

    // Zero horizontal overflow
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

    // Dock sits strictly below composer, every button >= 44px, and action mode has NO ::after underline
    const dockBox = await page.locator('.ba-float-dock[data-ba-dock="actions"]').boundingBox();
    const composerBox = await page.locator(".arona-composer").boundingBox();
    expect(dockBox!.y).toBeGreaterThanOrEqual(composerBox!.y + composerBox!.height - 4);
    for (const btn of await dockButtons.all()) {
      const box = await btn.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const afterContent = await btn.evaluate((el) => getComputedStyle(el, "::after").content);
      expect(afterContent).toBe("none");
    }

    // 4. Genuine 30° starter cards & welcome hero visible at top (never scrolled to bottom)
    await expect(page.locator(".arona-welcome__hero")).toBeInViewport();
    await expect(page.locator(".arona-starter-grid .ba-card")).toHaveCount(3);
    await shot(page, `home-${viewport.width}`);

    // 5. Model selector works
    const model = page.getByRole("combobox", { name: "当前模型" });
    await model.selectOption("openai/gpt-4o");
    await expect(model).toHaveValue("openai/gpt-4o");

    // 6. Native <dialog class="ba-theme ba-dialog"> Settings modal (opened from the sole top-right AA button)
    const settingsButton = page.getByRole("button", { name: "打开设置" });
    await settingsButton.click();
    const settingsDialog = page.locator("dialog.ba-dialog.arona-settings-dialog[open]");
    await expect(settingsDialog).toBeVisible();
    await page.waitForTimeout(380);

    // Switch to Model tab and verify body-only scrolling (header/footer/nav stay fixed) and no duplicate chat model select
    const modelTab = page.getByRole("tab", { name: "模型与生成" });
    await modelTab.click();
    await expect(modelTab).toHaveAttribute("aria-selected", "true");
    await expect(settingsDialog.getByText("所有模型的思考过程")).toBeVisible();

    const nav = settingsDialog.locator(".ba-options-nav");
    const pane = settingsDialog.locator(".ba-options-pane");
    const footer = settingsDialog.locator(".ba-dialog__footer");
    const head = settingsDialog.locator(".ba-dialog__header");
    const navBefore = await nav.boundingBox();
    const footerBefore = await footer.boundingBox();
    const headBefore = await head.boundingBox();

    await pane.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect(await pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await nav.boundingBox()).toEqual(navBefore);
    expect(await footer.boundingBox()).toEqual(footerBefore);
    expect(await head.boundingBox()).toEqual(headBefore);

    // Sparse motifs visible on >520px, hidden on <=520px
    const motifs = nav.locator("> .ba-motifs");
    if (viewport.width <= 520) {
      await expect(motifs).toBeHidden();
    } else {
      await expect(motifs).toBeVisible();
    }
    await shot(page, `settings-${viewport.width}`);

    // Verify Token usage lives exclusively inside Settings -> 用量统计 (including 当前会话用量)
    await page.getByRole("tab", { name: "用量统计" }).click();
    await expect(settingsDialog.getByRole("heading", { name: "当前会话用量" })).toBeVisible();
    await expect(settingsDialog.getByText("当前会话 Tokens")).toBeVisible();
    if (viewport.width === 1440) {
      await shot(page, "usage-1440");
    }

    // Verify Advanced tab has zero duplicate attachments/library buttons
    await page.getByRole("tab", { name: "高级与数据" }).click();
    await expect(settingsDialog.getByRole("button", { name: "对话附件管理" })).toHaveCount(0);
    await expect(settingsDialog.getByRole("button", { name: "打开资料库" })).toHaveCount(0);

    // Keyboard tab navigation & Escape close + focus restoration
    await modelTab.click();
    await modelTab.focus();
    await page.keyboard.press(viewport.width <= 520 ? "ArrowLeft" : "ArrowUp");
    await expect(page.getByRole("tab", { name: "界面外观" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(settingsDialog).toHaveCount(0);
    await expect(settingsButton).toBeFocused();

    // 7. Send chat message and verify rendered bubbles, ZERO thinking blocks, ZERO token pills in main workspace
    await page.getByRole("textbox", { name: "输入消息" }).fill("Synthetic frontend response test");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.locator(".arona-msg.is-user")).toContainText("Synthetic frontend response test");
    await expect(page.locator(".arona-msg.is-assistant")).toBeVisible();
    await expect(page.locator(".arona-msg.is-assistant")).toContainText(/preview|预览/i, { timeout: 15000 });
    await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 20000 });
    await expect(page.locator(".arona-reasoning")).toHaveCount(0);
    await expect(page.locator(".arona-usage-pill")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("TOKENS");
    await shot(page, `chat-${viewport.width}`);
  });
}

test("API providers presets, connection test, and custom model onboarding", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  await page.getByRole("button", { name: "打开设置" }).click();
  const settingsDialog = page.locator("dialog.ba-dialog.arona-settings-dialog[open]");
  await expect(settingsDialog).toBeVisible();

  await page.getByRole("tab", { name: "API 与厂商" }).click();
  await expect(page.getByRole("tab", { name: "API 与厂商" })).toHaveAttribute("aria-selected", "true");

  // Click Anthropic preset and verify endpoint + protocol autofill
  await settingsDialog.getByRole("button", { name: "Anthropic (Claude)" }).click();
  await expect(settingsDialog.getByPlaceholder("https://api.openai.com/v1 或 https://api.anthropic.com/v1/messages")).toHaveValue(
    "https://api.anthropic.com/v1/messages",
  );
  await expect(settingsDialog.getByLabel("API 协议")).toHaveValue("anthropic");

  // Fill synthetic test key and run connection test
  await settingsDialog.getByPlaceholder("sk-ant-api03-...").fill("sk-ant-synthetic-test-key-1234567890");
  await settingsDialog.getByRole("button", { name: "测试连接" }).click();
  await expect(settingsDialog.locator(".arona-test-ok")).toContainText("连通测试通过");
  await expect(settingsDialog.locator(".arona-test-ok")).toContainText("anthropic");

  await shot(page, "providers-1440");

  // Save provider and verify it appears in saved list (2 preview defaults + 1 newly added = 3)
  const initialProviders = await settingsDialog.locator(".arona-provider-row").count();
  await settingsDialog.getByRole("button", { name: "保存提供商" }).click();
  await expect(settingsDialog.locator(".arona-provider-row")).toHaveCount(initialProviders + 1);

  // Select newly created Anthropic provider and use sample model chip to add Claude model cleanly
  await settingsDialog.getByLabel("所属提供商").selectOption({ label: "Anthropic" });
  await settingsDialog.getByRole("button", { name: "Claude Sonnet 4.5", exact: true }).click();
  await settingsDialog.getByRole("button", { name: "添加到模型列表" }).click();
  await expect(settingsDialog.locator(".arona-table tbody")).toContainText("Claude Sonnet 4.5");
});

test("history search, rename dialog, library, attachments, and help modal", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  // Help modal via AA .ba-quick
  await page.getByRole("button", { name: "帮助与快捷键" }).click();
  await expect(page.locator("dialog.ba-dialog[open]")).toContainText("常用快捷键");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.ba-dialog[open]")).toHaveCount(0);

  // Sidebar search filter
  const search = page.getByRole("searchbox", { name: "筛选历史会话" });
  await search.fill("SCHALE");
  await expect(page.locator(".arona-session-item")).toHaveCount(1);
  await search.fill("");

  // Open existing preview session with lore reply & confirm ZERO thinking blocks are shown
  await page.getByRole("button", { name: "Blue Archive Lore Discussion" }).click();
  await expect(page.locator(".arona-msg.is-assistant").first()).toBeVisible();
  await expect(page.locator(".arona-reasoning")).toHaveCount(0);

  // Open existing preview session & verify legacy messages without explicit persona stay neutral ("助手", default emblem)
  await page.getByRole("button", { name: "Welcome to SCHALE Terminal" }).click();
  await expect(page.locator(".arona-location__title")).toContainText("Welcome to SCHALE Terminal");
  await expect(page.locator(".arona-msg.is-user").first()).toContainText("Hello Arona");
  await expect(page.locator(".arona-msg-row.is-assistant").first().locator('[data-persona-avatar="default"]')).toBeVisible();
  await expect(page.locator(".arona-msg-row.is-assistant .arona-msg__author").first()).toHaveText("助手");

  await page.locator(".arona-session-item.is-active").getByRole("button", { name: "会话操作" }).click();
  await page.getByRole("menuitem", { name: "重命名对话" }).click();
  const renameDialog = page.locator('dialog.ba-dialog[open][aria-label="重命名对话"]');
  await expect(renameDialog).toBeVisible();
  await renameDialog.getByRole("textbox").fill("什亭之匣重命名会话");
  await renameDialog.getByRole("button", { name: "保存" }).click();
  await expect(page.locator(".arona-location__title")).toContainText("什亭之匣重命名会话");

  // Attachments & Library native dialogs opened directly from the overhauled bottom dock
  const dock = page.locator('.ba-float-dock[data-ba-dock="actions"]');
  await dock.getByRole("button", { name: "附件" }).click();
  await expect(page.locator('dialog.ba-dialog[open][aria-label="对话附件"]')).toBeVisible();
  await page.keyboard.press("Escape");

  await dock.getByRole("button", { name: "资料库" }).click();
  await expect(page.locator('dialog.ba-dialog[open][aria-label="资料库"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.ba-dialog[open]")).toHaveCount(0);

  // Sidebar toggle via bottom dock "会话"
  const historyBtn = dock.getByRole("button", { name: "会话" });
  await expect(historyBtn).toHaveAttribute("aria-expanded", "true");
  await historyBtn.click();
  await expect(historyBtn).toHaveAttribute("aria-expanded", "false");
  await historyBtn.click();
  await expect(historyBtn).toHaveAttribute("aria-expanded", "true");

  // New chat via bottom dock
  await dock.getByRole("button", { name: "新对话" }).click();
  await expect(page.locator(".arona-welcome")).toBeVisible();
});

test("reduced motion disables animated layers and unmodified upstream ba-click-fx respects preference", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(viewports[0]);
  await login(page);

  const beforeAnim = await page.locator(".ba-shell").evaluate((el) => getComputedStyle(el, "::before").animationName);
  expect(beforeAnim).toBe("none");

  // Switch to Arona and verify sprite player honors prefers-reduced-motion (including rare angry preview)
  const personaGroup = page.getByRole("radiogroup", { name: "对话人设" });
  await personaGroup.locator("label").filter({ hasText: "阿罗娜" }).click();
  await expect(page.locator('[data-persona-sprite="arona"][data-sprite-mode="reduced-motion"]')).toBeVisible();
  await page.locator('[data-action="preview-arona-angry"]').click();
  await expect(page.locator('[data-persona-sprite="arona"][data-sprite-mode="reduced-motion"][data-sprite-clip="angry"]')).toBeVisible();
  await expect(page.locator('.arona-welcome__hero[data-lifecycle-phase="idle"]')).toBeVisible({ timeout: 5000 });

  await page.mouse.click(720, 420);
  await expect(page.locator("canvas.ba-fx-canvas")).toHaveCount(0);

  await page.getByRole("button", { name: "打开设置" }).click();
  const settingsDialog = page.locator("dialog.ba-dialog.arona-settings-dialog[open]");
  await expect(settingsDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsDialog).toHaveCount(0);
});

test("night theme, background pause, and unmodified upstream ba-click-fx canvas", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  // Verify unmodified upstream ba-click-fx canvas initializes on click
  await page.mouse.click(720, 420);
  await expect(page.locator("canvas.ba-fx-canvas")).toHaveCount(1, { timeout: 5000 });

  await page.getByRole("button", { name: "打开设置" }).click();
  await page.getByRole("tab", { name: "界面外观" }).click();
  await page.getByRole("radio", { name: /什亭夜航深蓝/ }).check();
  await expect(page.locator(".arona-app")).toHaveClass(/arona-night/);

  // Toggle dynamic background off -> .ba-motion-paused freezes ::before/::after
  const bgSwitch = page.locator(".ba-setting-row").filter({ hasText: "动态几何背景光层" }).locator('input[type="checkbox"]');
  await bgSwitch.uncheck();
  await expect(page.locator(".arona-app")).toHaveClass(/ba-motion-paused/);
  const playState = await page.locator(".ba-shell").evaluate((el) => getComputedStyle(el, "::before").animationPlayState);
  expect(playState).toBe("paused");

  await page.keyboard.press("Escape");
  await shot(page, "night");
});

test("switch Plana and Arona in one conversation without relabeling earlier replies", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);

  const personaGroup = page.getByRole("radiogroup", { name: "对话人设" });
  const planaLabel = personaGroup.locator("label").filter({ hasText: "普拉娜" });
  const aronaLabel = personaGroup.locator("label").filter({ hasText: "阿罗娜" });
  const planaRadio = personaGroup.getByRole("radio", { name: "普拉娜" });
  const aronaRadio = personaGroup.getByRole("radio", { name: "阿罗娜" });

  // Default welcome hero must stay neutral (never misclassified as Arona or Plana)
  await expect(page.locator('.arona-welcome__hero[data-welcome-persona="default"]')).toBeVisible();
  await expect(page.locator('.arona-welcome__hero [data-persona-avatar="default"]')).toBeVisible();

  await planaLabel.click();
  await expect(planaRadio).toBeChecked();
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "plana");
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });
  // Plana uses her own independent animated sprite atlas and transparent portrait
  await expect(page.locator('[data-persona-sprite="plana"][data-sprite-mode="animated"] canvas.arona-sprite-canvas')).toBeVisible();
  await expect(page.locator('[data-action="preview-arona-angry"]')).toHaveCount(0);

  const input = page.getByRole("textbox", { name: "输入消息" });
  await expect(input).toHaveAttribute("placeholder", "向普拉娜发送消息…");
  await input.fill("Synthetic Plana test");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(planaRadio).toBeDisabled();
  await expect(page.locator(".arona-msg.is-assistant .arona-msg__author").last()).toHaveText("普拉娜");
  await expect(page.locator('img[data-persona-avatar="plana"][src="/ba-next/personas/plana/plana-avatar.png"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".arona-msg.is-assistant").last()).toContainText("并非模型生成");

  await aronaLabel.click();
  await expect(aronaRadio).toBeChecked();
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });
  await input.fill("Synthetic Arona test");
  await page.getByRole("button", { name: "发送消息" }).click();
  // Arona dynamic sprite canvas appears during waiting/responding lifecycle
  await expect(page.locator('[data-persona-sprite="arona"][data-sprite-mode="animated"] canvas.arona-sprite-canvas')).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".arona-msg.is-assistant .arona-msg__author")).toHaveText(["普拉娜", "阿罗娜"]);
  await expect(page.locator('.arona-msg-row.is-assistant [data-persona-avatar="plana"]')).toHaveCount(1);
  await expect(page.locator('.arona-msg-row.is-assistant [data-persona-avatar="arona"]')).toHaveCount(1);

  // Stop mid-stream verifies independent cancelled feedback and clean isolation on new chat
  await input.fill("Synthetic Arona cancel test");
  await page.getByRole("button", { name: "发送消息" }).click();
  await page.getByRole("button", { name: "停止接收" }).click();
  await expect(page.locator('[data-persona-stage="arona"][data-lifecycle-phase="cancelled"]')).toBeVisible();
  await page.locator('.ba-float-dock[data-ba-dock="actions"] > button').filter({ hasText: "新对话" }).click();
  await expect(page.locator('[data-lifecycle-phase="cancelled"]')).toHaveCount(0);
  await expect(page.locator('.arona-welcome__hero [data-persona-sprite="arona"][data-sprite-mode="animated"]')).toBeVisible();

  // Explicit user-triggered Arona rare angry preview plays once and returns to idle
  await page.locator('[data-action="preview-arona-angry"]').click();
  await expect(page.locator('.arona-welcome__hero[data-lifecycle-phase="angry"] [data-persona-sprite="arona"][data-sprite-clip="angry"]')).toBeVisible();
  await expect(page.locator('.arona-welcome__hero[data-lifecycle-phase="idle"]')).toBeVisible({ timeout: 5000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.reload();
  await expect(aronaRadio).toBeChecked();
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "arona");
});
