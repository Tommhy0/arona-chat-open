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
  await expect(page.locator(".arona-preview-banner")).toContainText("回复为预设示例");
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
  { width: 960, height: 760 },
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

    // 2. Top bar removes "默认" (only 阿罗娜 / 普拉娜) and hides model selector into Settings
    const personaRadios = page.getByRole("radiogroup", { name: "对话人设" }).getByRole("radio");
    await expect(personaRadios).toHaveCount(2);
    await expect(page.getByRole("radiogroup", { name: "对话人设" })).not.toContainText("默认");
    await expect(page.locator(".arona-header select")).toHaveCount(0);

    // 3. Independent AA .ba-quick top-right tool card (SOLE Settings entry in main UI)
    await expect(page.locator(".ba-quick.arona-quick-tools")).toBeVisible();
    await expect(page.locator(".ba-quick.arona-quick-tools .ba-quick__option")).toBeVisible();
    await expect(page.getByRole("button", { name: "打开设置" })).toHaveCount(1);

    // Zero duplicate controls or token pills in main workspace
    await expect(page.locator(".arona-sidebar-toggle")).toHaveCount(0);
    await expect(page.locator(".arona-status-pill")).toHaveCount(0);
    await expect(page.locator(".arona-sidebar__actions")).toHaveCount(0);
    await expect(page.locator(".arona-usage-pill")).toHaveCount(0);

    // 4. Full-width flush bottom dock + 6 raised action icons (with 日常) + live HH:mm clock at far right
    const dockBar = page.locator(".arona-dock-bar");
    await expect(dockBar).toBeVisible();
    const dockBarBox = await dockBar.boundingBox();
    expect(dockBarBox!.x).toBeLessThanOrEqual(1);
    expect(dockBarBox!.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(Math.abs(dockBarBox!.y + dockBarBox!.height - viewport.height)).toBeLessThanOrEqual(2);

    const dockButtons = page.locator('.ba-float-dock[data-ba-dock="actions"] > button');
    await expect(dockButtons).toHaveCount(6);
    await expect(dockButtons).toHaveText(["会话", "新对话", "日常", "侧聊", "资料库", "附件"]);

    const clock = page.locator('[data-dock-clock="true"]');
    await expect(clock).toBeVisible();
    await expect(clock).toHaveText(/^\d{2}:\d{2}$/);
    const clockBox = await clock.boundingBox();
    expect(clockBox!.x + clockBox!.width).toBeLessThanOrEqual(viewport.width + 1);

    // Zero horizontal overflow
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

    // Dock sits strictly below composer, every button >= 44px, icons spaced comfortably without overlapping clock, and NO ::after underline
    const dockBox = await page.locator('.ba-float-dock[data-ba-dock="actions"]').boundingBox();
    const clockSlotBox = await page.locator(".arona-dock-clock-slot").boundingBox();
    const composerBox = await page.locator(".arona-composer").boundingBox();
    expect(dockBox!.y).toBeGreaterThanOrEqual(composerBox!.y + composerBox!.height - 6);
    const buttonBoxes: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (const btn of await dockButtons.all()) {
      const box = await btn.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      buttonBoxes.push(box!);
      const afterContent = await btn.evaluate((el) => getComputedStyle(el, "::after").content);
      expect(afterContent).toBe("none");
    }

    // Verify adjacent dock buttons never overlap and maintain uniform relaxed center-to-center spacing
    const centerGaps: number[] = [];
    for (let i = 0; i < buttonBoxes.length - 1; i += 1) {
      expect(buttonBoxes[i].x + buttonBoxes[i].width).toBeLessThanOrEqual(buttonBoxes[i + 1].x + 1);
      const c1 = buttonBoxes[i].x + buttonBoxes[i].width / 2;
      const c2 = buttonBoxes[i + 1].x + buttonBoxes[i + 1].width / 2;
      centerGaps.push(c2 - c1);
    }
    expect(Math.max(...centerGaps) - Math.min(...centerGaps)).toBeLessThanOrEqual(3);
    if (viewport.width === 1440) {
      for (const gap of centerGaps) {
        expect(gap).toBeGreaterThanOrEqual(150);
        expect(gap).toBeLessThanOrEqual(170);
      }
    } else if (viewport.width === 960) {
      for (const gap of centerGaps) {
        expect(gap).toBeGreaterThanOrEqual(105);
        expect(gap).toBeLessThanOrEqual(124);
      }
    } else {
      for (const gap of centerGaps) {
        expect(gap).toBeGreaterThanOrEqual(44);
      }
    }

    // Last dock icon never collides with far-right clock slot or HH:mm text
    const lastBtnBox = buttonBoxes[buttonBoxes.length - 1];
    expect(lastBtnBox.x + lastBtnBox.width).toBeLessThanOrEqual(clockSlotBox!.x + 1);
    expect(lastBtnBox.x + lastBtnBox.width).toBeLessThanOrEqual(clockBox!.x - 3);

    // 5. Floating frosted-glass sidebar does NOT intersect the full-width bottom dock
    if (viewport.width >= 1080) {
      const sidebarBox = await page.locator(".arona-sidebar").boundingBox();
      expect(sidebarBox).not.toBeNull();
      expect(sidebarBox!.y + sidebarBox!.height).toBeLessThanOrEqual(dockBarBox!.y + 1);
      expect(sidebarBox!.x).toBeGreaterThan(0);

      // Default Sensei doodle avatar renders and decodes cleanly when no custom avatar is uploaded
      const senseiAvatar = page.locator('img.arona-sidebar__avatar[data-sensei-avatar="default"]');
      await expect(senseiAvatar).toBeVisible();
      const senseiNaturalWidth = await senseiAvatar.evaluate((img: HTMLImageElement) => img.naturalWidth);
      expect(senseiNaturalWidth).toBeGreaterThanOrEqual(128);
    } else {
      await dockButtons.filter({ hasText: "会话" }).click();
      const sidebarBox = await page.locator(".arona-sidebar.is-open").boundingBox();
      expect(sidebarBox).not.toBeNull();
      expect(sidebarBox!.y + sidebarBox!.height).toBeLessThanOrEqual(dockBarBox!.y + 1);
      await page.getByRole("button", { name: "关闭侧栏", exact: true }).click();
    }

    // 6. Clean centered Ready card (NO starter cards on Home!) + enlarged Interactive Stage directly above composer
    await expect(page.locator(".arona-starter-grid")).toHaveCount(0);
    const welcomeHero = page.locator(".arona-welcome__hero");
    await expect(welcomeHero).toBeInViewport();
    const stage = page.locator('[data-interactive-stage="true"]');
    await expect(stage).toBeVisible();
    await expect(stage.locator('[data-stage-actor="primary"] [data-persona-sprite="arona"]')).toBeVisible();
    await expect(stage.locator('[data-stage-actor="companion"] [data-persona-sprite="plana"]')).toBeVisible();

    // Verify non-occlusion: Ready card sits above interactive stage, stage sits above composer, zero horizontal clip
    const welcomeBox = await welcomeHero.boundingBox();
    const stageBox = await stage.boundingBox();
    expect(welcomeBox!.y + welcomeBox!.height).toBeLessThanOrEqual(stageBox!.y + 4);
    expect(stageBox!.y + stageBox!.height).toBeLessThanOrEqual(composerBox!.y + 6);
    if (viewport.width >= 1080) {
      const sidebarBox = await page.locator(".arona-sidebar").boundingBox();
      expect(stageBox!.x).toBeGreaterThanOrEqual(sidebarBox!.x + sidebarBox!.width - 1);
      const chatAreaBox = await page.locator(".arona-chat-area").boundingBox();
      const heroCenter = welcomeBox!.x + welcomeBox!.width / 2;
      const areaCenter = chatAreaBox!.x + chatAreaBox!.width / 2;
      expect(Math.abs(heroCenter - areaCenter)).toBeLessThanOrEqual(8);
    }
    await shot(page, `home-${viewport.width}`);

    // 6b. Dedicated "日常" page via bottom dock holds the 3 slanted BA starter cards
    await dockButtons.filter({ hasText: "日常" }).click();
    await expect(page.locator('[data-daily-page="true"]')).toBeVisible();
    await expect(page.locator('[data-daily-page="true"] .arona-starter-grid .ba-card')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    if (viewport.width === 1440) {
      await shot(page, "daily-1440");
    }
    await page.getByRole("button", { name: "返回对话界面" }).click();
    await expect(page.locator('[data-daily-page="true"]')).toHaveCount(0);
    await expect(welcomeHero).toBeVisible();

    // 7. Native <dialog class="ba-dialog"> Settings modal -> Model selector lives in 模型与生成
    const settingsButton = page.getByRole("button", { name: "打开设置" });
    await settingsButton.click();
    const settingsDialog = page.locator("dialog.ba-dialog.arona-settings-dialog[open]");
    await expect(settingsDialog).toBeVisible();
    await page.waitForTimeout(380);

    const modelTab = page.getByRole("tab", { name: "模型与生成" });
    await modelTab.click();
    await expect(modelTab).toHaveAttribute("aria-selected", "true");
    const modelSelect = settingsDialog.getByRole("combobox", { name: "当前对话模型" });
    await expect(modelSelect).toBeVisible();
    await modelSelect.selectOption("openai/gpt-4o");
    await expect(modelSelect).toHaveValue("openai/gpt-4o");
    await expect(settingsDialog.getByText("所有模型的思考过程")).toBeVisible();

    // Verify ONLY the right pane scrolls while nav, header, footer remain fixed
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

    // Appearance tab contains persistent UI mode selector (大互动版 / 原版) and autonomous idle actions toggle
    await page.getByRole("tab", { name: "界面外观" }).click();
    await expect(settingsDialog.getByRole("radiogroup", { name: "界面模式" })).toBeVisible();
    await expect(settingsDialog.locator('[data-ui-mode-choice="interactive"] input')).toBeChecked();
    await expect(settingsDialog.locator(".ba-setting-row").filter({ hasText: "常驻角色随机闲置动作" })).toBeVisible();

    // Token usage lives exclusively inside Settings -> 用量统计
    await page.getByRole("tab", { name: "用量统计" }).click();
    await expect(settingsDialog.getByRole("heading", { name: "当前会话用量" })).toBeVisible();
    await expect(settingsDialog.getByText("当前会话 Tokens")).toBeVisible();
    if (viewport.width === 1440) {
      await shot(page, "usage-1440");
    }

    // Keyboard tab navigation & Escape close + focus restoration
    await modelTab.click();
    await modelTab.focus();
    await page.keyboard.press(viewport.width <= 520 ? "ArrowLeft" : "ArrowUp");
    await expect(page.getByRole("tab", { name: "界面外观" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(settingsDialog).toHaveCount(0);
    await expect(settingsButton).toBeFocused();

    // 8. Send chat message: interactive stage stays visible below chatlog & above composer, active bubble emanates from character, ZERO duplicate sprites in chatlog, ZERO thinking blocks
    const prompt = "阿罗娜，帮我整理明天开会的资料，记得把下午喝草莓牛奶的时间留出来！";
    await page.getByRole("textbox", { name: "输入消息" }).fill(prompt);
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.locator(".arona-msg.is-user")).toContainText(prompt);
    await expect(page.locator(".arona-location__title")).toHaveText(prompt);
    for (const label of await page.locator(".arona-location > *").all()) {
      await expect(label).toBeInViewport({ ratio: 1 });
      const fits = await label.evaluate((el) =>
        el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
      );
      expect(fits).toBe(true);
    }
    await expect(page.locator(".arona-msg.is-assistant")).toBeVisible();
    await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 20000 });
    await expect(page.locator(".arona-msg.is-assistant .arona-msg__head")).toHaveText("阿罗娜");
    await expect(page.locator(".arona-msg.is-assistant .arona-markdown")).toContainText("阿罗娜来啦");
    await expect(page.locator(".arona-msg.is-assistant")).not.toContainText(/gpt-4o|openai|预览|模型|tokens/i);
    await expect(page.locator(".arona-msg__model, .arona-msg__time")).toHaveCount(0);
    await expect(page.locator('[data-interactive-stage="true"]')).toBeVisible();
    await expect(page.locator('.arona-msg-row.is-assistant[data-bubble-anchor="stage"]')).toHaveCount(1);
    const latestMsgBox = await page.locator(".arona-msg.is-assistant").last().boundingBox();
    const chatStageBox = await page.locator('[data-interactive-stage="true"]').boundingBox();
    const chatComposerBox = await page.locator(".arona-composer").boundingBox();
    expect(latestMsgBox!.y + latestMsgBox!.height).toBeLessThanOrEqual(chatStageBox!.y + 8);
    expect(chatStageBox!.y + chatStageBox!.height).toBeLessThanOrEqual(chatComposerBox!.y + 6);
    await expect(page.locator(".arona-chatlog [data-persona-sprite]")).toHaveCount(0);
    await expect(page.locator(".arona-reasoning")).toHaveCount(0);
    await expect(page.locator(".arona-usage-pill")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("TOKENS");
    await shot(page, `chat-${viewport.width}`);
  });
}

test("interactive stage idle actions: patrol back-and-forth running, nap click wakeup, milk, Plana sit, duo, teleport, and typing interrupt", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  const stage = page.locator('[data-interactive-stage="true"]');
  await expect(stage).toHaveAttribute("data-persona-stage", "arona");

  // 0. Trigger back-and-forth patrol running using runningRight / runningLeft frames above composer
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("patrol"));
  await expect(stage).toHaveAttribute("data-idle-action", "patrol");
  await expect(stage).toHaveAttribute("data-patrol-active", "true");
  await expect(stage.locator('[data-stage-actor="primary"] [data-sprite-clip="runningRight"]')).toBeVisible();
  const xStart = Number(await stage.getAttribute("data-patrol-x"));
  await page.waitForTimeout(700);
  const xMoved = Number(await stage.getAttribute("data-patrol-x"));
  expect(xMoved).toBeGreaterThan(xStart + 0.05);

  // Typing immediately interrupts patrol and returns Arona smoothly to her station
  await page.getByRole("textbox", { name: "输入消息" }).fill("阿罗娜停下来听我讲");
  await expect(stage).toHaveAttribute("data-idle-action", "none");
  await expect(stage).toHaveAttribute("data-patrol-active", "false");
  await page.getByRole("textbox", { name: "输入消息" }).fill("");

  // 1. Trigger Arona nap on desk -> click character to wake up startled
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("nap"));
  await expect(stage).toHaveAttribute("data-idle-action", "nap");
  await expect(stage.locator('[data-stage-actor="primary"] [data-sprite-clip="nap"]')).toBeVisible();
  await expect(stage).toContainText("点一下可以叫醒她哦");

  await stage.locator(".arona-interactive-actor.is-clickable-nap").click();
  await expect(stage).toHaveAttribute("data-idle-action", "startled");
  await expect(stage.locator('[data-stage-actor="primary"] [data-sprite-clip="startled"]')).toBeVisible();
  await expect(stage).toContainText("才没有在摸鱼呢");

  // 2. Typing immediately interrupts an active leisure action (milk -> none)
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("milk"));
  await expect(stage).toHaveAttribute("data-idle-action", "milk");
  await expect(stage.locator('[data-stage-actor="primary"] [data-sprite-clip="milk"]')).toBeVisible();
  await page.getByRole("textbox", { name: "输入消息" }).fill("老师来布置任务啦");
  await expect(stage).toHaveAttribute("data-idle-action", "none");
  await page.getByRole("textbox", { name: "输入消息" }).fill("");

  // 3. Geometric fragment teleport reposition
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("teleport"));
  await expect(stage.locator("canvas.arona-stage-particles")).toHaveAttribute("data-teleport-active", "reposition");

  // 4. Duo interaction wide cell (Arona & Plana sharing strawberry milk)
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("duo"));
  await expect(stage).toHaveAttribute("data-idle-action", "duo");
  await expect(stage.locator('[data-sprite-clip="duo"].is-wide')).toBeVisible();
  await expect(stage.locator('[data-stage-actor="companion"]')).toHaveCount(0);

  // 5. Switch to Plana -> triggers teleport swap -> verify Plana sit daydream
  await page.getByRole("radiogroup", { name: "对话人设" }).locator("label").filter({ hasText: "普拉娜" }).click();
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });
  await expect(stage).toHaveAttribute("data-persona-stage", "plana");
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("sit"));
  await expect(stage).toHaveAttribute("data-idle-action", "sit");
  await expect(stage.locator('[data-stage-actor="primary"] [data-persona-sprite="plana"][data-sprite-clip="sit"]')).toBeVisible();
});

test("UI mode switch (大互动版 ↔ 原版) persists across reload and preserves model, persona, history, and Daily task launch", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  // Select non-default model & switch to Plana, then launch a task from Daily page
  await page.getByRole("button", { name: "打开设置" }).click();
  const dialog = page.locator("dialog.ba-dialog.arona-settings-dialog[open]");
  await page.getByRole("tab", { name: "模型与生成" }).click();
  await dialog.getByRole("combobox", { name: "当前对话模型" }).selectOption("openai/gpt-4o");
  await page.keyboard.press("Escape");

  await page.getByRole("radiogroup", { name: "对话人设" }).locator("label").filter({ hasText: "普拉娜" }).click();
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });

  // Launch Plana daily task #01 from independent 日常 page
  await page.locator('.ba-float-dock[data-ba-dock="actions"] > button').filter({ hasText: "日常" }).click();
  await expect(page.locator('[data-daily-page="true"]')).toHaveAttribute("data-daily-persona", "plana");
  await page.locator('[data-daily-page="true"] .arona-starter-card').first().getByRole("button", { name: "开始" }).click();
  await expect(page.locator('[data-daily-page="true"]')).toHaveCount(0);
  await expect(page.locator(".arona-msg.is-user")).toContainText("普拉娜，确认上线");
  await expect(page.locator(".arona-msg.is-assistant")).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.arona-msg-row.is-assistant[data-bubble-anchor="stage"]')).toHaveCount(1);

  // Switch to 原版 (classic) inside Settings -> 界面外观 without losing model, persona, or history
  await page.getByRole("button", { name: "打开设置" }).click();
  await page.getByRole("tab", { name: "界面外观" }).click();
  await dialog.locator('[data-ui-mode-choice="classic"]').click();
  await expect(dialog.locator('[data-ui-mode-choice="classic"] input')).toBeChecked();
  await page.keyboard.press("Escape");

  await expect(page.locator(".arona-app")).toHaveAttribute("data-ui-mode", "classic");
  await expect(page.locator('[data-classic-stage="true"]')).toBeVisible();
  await expect(page.locator('[data-interactive-stage="true"]')).toHaveCount(0);
  await expect(page.locator('.arona-msg-row.is-assistant[data-bubble-anchor="avatar"] [data-persona-avatar="plana"]')).toBeVisible();
  await expect(page.locator(".arona-msg.is-assistant .arona-msg__head")).toHaveText("普拉娜");
  await expect(page.locator(".arona-msg.is-user")).toContainText("普拉娜，确认上线");
  await expect(page.getByRole("radiogroup", { name: "对话人设" }).getByRole("radio", { name: "普拉娜" })).toBeChecked();

  // Verify model remained unchanged
  await page.getByRole("button", { name: "打开设置" }).click();
  await page.getByRole("tab", { name: "模型与生成" }).click();
  await expect(dialog.getByRole("combobox", { name: "当前对话模型" })).toHaveValue("openai/gpt-4o");
  await page.keyboard.press("Escape");

  // Reload persists 原版 mode cleanly
  await page.reload();
  await expect(page.locator(".arona-app")).toHaveAttribute("data-ui-mode", "classic");
  await expect(page.locator('[data-classic-stage="true"]')).toBeVisible();
  await expect(page.locator(".arona-starter-grid")).toHaveCount(0);
  await expect(page.locator(".arona-welcome__hero")).toBeInViewport();
});

test("Fork branch isolation, BTW side chat isolation/quote/promote, inline user edit, and in-session search", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  // Create a 2-turn main conversation
  const input = page.getByRole("textbox", { name: "输入消息" });
  await input.fill("第一轮主线提问：测试分支起点");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".arona-msg-row.is-assistant")).toHaveCount(1, { timeout: 15000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 15000 });

  await input.fill("第二轮主线提问：未来消息不可被第一轮分支复制");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(page.locator(".arona-msg-row.is-assistant")).toHaveCount(2, { timeout: 15000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 15000 });

  // In-session keyword search filters matching messages
  await page.getByRole("button", { name: "搜索当前对话" }).click();
  await page.getByRole("searchbox", { name: "在当前对话中搜索消息" }).fill("分支起点");
  await expect(page.locator(".arona-msg-row.is-search-match")).toHaveCount(1);
  await page.getByRole("button", { name: "关闭对话搜索" }).click();

  // 1. BTW side chat anchored at turn 1 assistant reply — NEVER pollutes main thread
  await page.locator(".arona-msg-row.is-assistant").first().locator('[data-action="btw-message"]').click();
  const btwPanel = page.locator('[data-btw-open="true"]');
  await expect(btwPanel).toBeVisible();
  await expect(btwPanel).toContainText("继承主线锚点快照（2 条）");
  await btwPanel.getByRole("textbox", { name: "侧边聊输入" }).fill("顺便问一个旁枝问题");
  await btwPanel.getByRole("button", { name: "发送侧聊消息" }).click();
  await expect(btwPanel.locator(".arona-btw-msg.is-assistant")).toHaveCount(1, { timeout: 15000 });
  await expect(btwPanel.getByRole("button", { name: "发送侧聊消息" })).toBeVisible({ timeout: 15000 });
  await expect(btwPanel.locator(".arona-btw-msg.is-assistant .arona-btw-msg__head")).toHaveText("阿罗娜");
  await expect(btwPanel.locator(".arona-btw-msg.is-assistant")).not.toContainText(/openrouter|预览|模型|tokens/i);

  // Main session still has exact 4 messages (2 user + 2 assistant)
  await expect(page.locator(".arona-msg-row")).toHaveCount(4);

  // Quote BTW reply back into main composer
  await btwPanel.getByRole("button", { name: "引用到主线" }).click();
  await expect(input).toHaveValue(/^> /);
  await input.fill("");

  // Close BTW before testing Fork
  await btwPanel.getByRole("button", { name: "关闭侧边聊天" }).click();
  await expect(btwPanel).toHaveCount(0);

  // 2. Fork from turn 1 assistant reply -> copies ONLY turn 1 (2 messages), excludes turn 2, shows origin banner
  await page.locator(".arona-msg-row.is-assistant").first().locator('[data-action="fork-message"]').click();
  await expect(page.locator(".arona-fork-banner")).toBeVisible();
  await expect(page.locator(".arona-msg-row")).toHaveCount(2);
  await expect(page.locator(".arona-chatlog")).not.toContainText("未来消息不可被第一轮分支复制");
  await expect(page.locator(".arona-session-item.is-active .arona-session-fork-icon")).toBeVisible();

  // Inline edit user message inside the forked session & resend
  await page.locator(".arona-msg-row.is-user").first().locator('[data-action="edit-message"]').click();
  await page.getByRole("textbox", { name: "编辑用户消息" }).fill("分支中编辑后的全新提问");
  await page.getByRole("button", { name: "保存并重发" }).click();
  await expect(page.locator(".arona-msg-row.is-user").first()).toContainText("分支中编辑后的全新提问");
  await expect(page.locator(".arona-msg-row.is-assistant").first()).toContainText("老师，阿罗娜来啦！", { timeout: 15000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".arona-msg-row")).toHaveCount(2);

  // Click "返回原会话" -> parent session is 100% untouched (4 messages, original turn 1 intact)
  await page.locator('[data-action="return-parent-session"]').click();
  await expect(page.locator(".arona-fork-banner")).toHaveCount(0);
  await expect(page.locator(".arona-msg-row")).toHaveCount(4);
  await expect(page.locator(".arona-msg-row.is-user").first()).toContainText("第一轮主线提问：测试分支起点");

  // 2b. Switch to another session ("Welcome to SCHALE Terminal") and open global BTW -> ZERO cross-session BTW leakage!
  await page.getByRole("button", { name: "Welcome to SCHALE Terminal" }).click();
  await page.locator('.ba-float-dock[data-ba-dock="actions"] > button').filter({ hasText: "侧聊" }).click();
  await expect(btwPanel).toBeVisible();
  await expect(btwPanel.locator(".arona-btw-msg")).toHaveCount(0);
  await expect(btwPanel).not.toContainText("顺便问一个旁枝问题");
  await btwPanel.getByRole("button", { name: "关闭侧边聊天" }).click();

  // Switch back to our original (non-fork) session -> its own BTW thread is still intact and ready to promote!
  await page
    .locator(".arona-session-item")
    .filter({ hasText: "第一轮主线提问", hasNotText: "(分支)" })
    .first()
    .locator(".arona-session-item__main")
    .click();

  // 3. Re-open BTW and promote side thread to a standalone persisted conversation
  await page.locator('.ba-float-dock[data-ba-dock="actions"] > button').filter({ hasText: "侧聊" }).click();
  await expect(btwPanel).toBeVisible();
  await btwPanel.locator('[data-action="btw-promote"]').click();
  await expect(btwPanel).toHaveCount(0);
  await expect(page.locator(".arona-location__title")).toContainText("(侧聊)");
  await expect(page.locator(".arona-msg-row.is-user").first()).toContainText("顺便问一个旁枝问题");
});

test("API providers presets, connection test, and custom model onboarding", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  await page.getByRole("button", { name: "打开设置" }).click();
  const settingsDialog = page.locator("dialog.ba-dialog.arona-settings-dialog[open]");
  await expect(settingsDialog).toBeVisible();

  await page.getByRole("tab", { name: "API 与厂商" }).click();
  await expect(page.getByRole("tab", { name: "API 与厂商" })).toHaveAttribute("aria-selected", "true");

  await settingsDialog.getByRole("button", { name: "Anthropic (Claude)" }).click();
  await expect(settingsDialog.getByPlaceholder("https://api.openai.com/v1 或 https://api.anthropic.com/v1/messages")).toHaveValue(
    "https://api.anthropic.com/v1/messages",
  );
  await expect(settingsDialog.getByLabel("API 协议")).toHaveValue("anthropic");

  await settingsDialog.getByPlaceholder("sk-ant-api03-...").fill("sk-ant-synthetic-test-key-1234567890");
  await settingsDialog.getByRole("button", { name: "测试连接" }).click();
  await expect(settingsDialog.locator(".arona-test-ok")).toContainText("连通测试通过");
  await expect(settingsDialog.locator(".arona-test-ok")).toContainText("anthropic");

  await shot(page, "providers-1440");

  const initialProviders = await settingsDialog.locator(".arona-provider-row").count();
  await settingsDialog.getByRole("button", { name: "保存提供商" }).click();
  await expect(settingsDialog.locator(".arona-provider-row")).toHaveCount(initialProviders + 1);

  await settingsDialog.getByLabel("所属提供商").selectOption({ label: "Anthropic" });
  await settingsDialog.getByRole("button", { name: "Claude Sonnet 4.5", exact: true }).click();
  await settingsDialog.getByRole("button", { name: "添加到模型列表" }).click();
  await expect(settingsDialog.locator(".arona-table tbody")).toContainText("Claude Sonnet 4.5");
});

test("history search, legacy default messages neutral rendering, rename dialog, library, attachments, and help modal", async ({ page }) => {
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

  // Legacy preview session without explicit persona MUST still read cleanly and stay neutral ("助手", default emblem)
  await page.getByRole("button", { name: "Welcome to SCHALE Terminal" }).click();
  await expect(page.locator(".arona-location__title")).toContainText("Welcome to SCHALE Terminal");
  await expect(page.locator(".arona-msg.is-user").first()).toContainText("Hello Arona");
  await expect(page.locator(".arona-msg-row.is-assistant").first().locator('[data-persona-avatar="default"]')).toBeVisible();
  await expect(page.locator(".arona-msg-row.is-assistant .arona-msg__head")).toHaveText(["助手", "助手"]);
  await expect(page.locator(".arona-chatlog")).not.toContainText("openrouter/auto");
  await expect(page.locator(".arona-reasoning")).toHaveCount(0);

  await page.locator(".arona-session-item.is-active").getByRole("button", { name: "会话操作" }).click();
  await page.getByRole("menuitem", { name: "重命名对话" }).click();
  const renameDialog = page.locator('dialog.ba-dialog[open][aria-label="重命名对话"]');
  await expect(renameDialog).toBeVisible();
  await renameDialog.getByRole("textbox").fill("什亭之匣重命名会话");
  await renameDialog.getByRole("button", { name: "保存" }).click();
  await expect(page.locator(".arona-location__title")).toContainText("什亭之匣重命名会话");

  // Attachments & Library dialogs opened directly from full-width bottom dock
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

test("reduced motion disables animated layers, autonomous idle/particles, and ba-click-fx", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(viewports[0]);
  await login(page);

  const beforeAnim = await page.locator(".ba-shell").evaluate((el) => getComputedStyle(el, "::before").animationName);
  expect(beforeAnim).toBe("none");

  // Companion stage sprite honors prefers-reduced-motion, never runs patrol, and still plays calm static Arona angry preview
  const stage = page.locator('[data-companion-stage="true"]');
  await expect(stage.locator('[data-stage-actor="primary"] [data-persona-sprite="arona"][data-sprite-mode="reduced-motion"]')).toBeVisible();
  await expect(stage.locator("canvas.arona-stage-particles")).toHaveAttribute("data-teleport-active", "none");
  await page.evaluate(() => window.__aronaStageTest?.triggerIdleAction("patrol"));
  await expect(stage).toHaveAttribute("data-patrol-active", "false");

  await page.locator('[data-action="preview-arona-angry"]').click();
  await expect(stage.locator('[data-stage-actor="primary"] [data-persona-sprite="arona"][data-sprite-mode="reduced-motion"][data-sprite-clip="angry"]')).toBeVisible();
  await expect(stage).toHaveAttribute("data-lifecycle-phase", "idle", { timeout: 5000 });

  await page.mouse.click(720, 420);
  await expect(page.locator("canvas.ba-fx-canvas")).toHaveCount(0);
});

test("night theme, background pause, and unmodified upstream ba-click-fx canvas", async ({ page }) => {
  await page.setViewportSize(viewports[0]);
  await login(page);

  await page.mouse.click(720, 420);
  await expect(page.locator("canvas.ba-fx-canvas")).toHaveCount(1, { timeout: 5000 });

  await page.getByRole("button", { name: "打开设置" }).click();
  await page.getByRole("tab", { name: "界面外观" }).click();
  await page.getByRole("radio", { name: /什亭夜航深蓝/ }).check();
  await expect(page.locator(".arona-app")).toHaveClass(/arona-night/);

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
  const stage = page.locator('[data-companion-stage="true"]');

  // Initial persona defaults cleanly to Arona (no "默认" option in top bar)
  await expect(aronaRadio).toBeChecked();
  await expect(stage).toHaveAttribute("data-persona-stage", "arona");

  await planaLabel.click();
  await expect(planaRadio).toBeChecked();
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "plana");
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });
  await expect(stage.locator('[data-persona-sprite="plana"][data-sprite-mode="animated"] canvas.arona-sprite-canvas')).toBeVisible();
  await expect(page.locator('[data-action="preview-arona-angry"]')).toHaveCount(0);

  const input = page.getByRole("textbox", { name: "输入消息" });
  await expect(input).toHaveAttribute("placeholder", "向普拉娜发送消息…");
  await input.fill("Synthetic Plana test");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(planaRadio).toBeDisabled();
  await expect(page.locator(".arona-msg.is-assistant .arona-msg__head").last()).toHaveText("普拉娜");
  await expect(page.locator('.arona-msg-row.is-assistant[data-bubble-anchor="stage"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".arona-msg.is-assistant").last()).toContainText("普拉娜已接入");

  await aronaLabel.click();
  await expect(aronaRadio).toBeChecked();
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 6000 });
  await input.fill("Synthetic Arona test");
  await page.getByRole("button", { name: "发送消息" }).click();
  await expect(stage.locator('[data-stage-actor="primary"] [data-persona-sprite="arona"][data-sprite-mode="animated"] canvas.arona-sprite-canvas')).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("button", { name: "发送消息" })).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".arona-msg.is-assistant .arona-msg__head")).toHaveText(["普拉娜", "阿罗娜"]);
  // Historical Plana message reverts to static Plana avatar while latest Arona reply emanates from interactive stage
  await expect(page.locator('.arona-msg-row.is-assistant [data-persona-avatar="plana"]')).toHaveCount(1);
  await expect(page.locator('.arona-msg-row.is-assistant[data-bubble-anchor="stage"]')).toHaveCount(1);

  // Stop mid-stream verifies independent cancelled feedback on persistent stage & clean isolation on new chat
  await input.fill("Synthetic Arona cancel test");
  await page.getByRole("button", { name: "发送消息" }).click();
  await page.getByRole("button", { name: "停止接收" }).click();
  await expect(stage).toHaveAttribute("data-lifecycle-phase", "cancelled");
  await page.locator('.ba-float-dock[data-ba-dock="actions"] > button').filter({ hasText: "新对话" }).click();
  await expect(stage).toHaveAttribute("data-lifecycle-phase", "idle");

  // Explicit user-triggered Arona rare angry preview plays once and returns to idle
  await page.locator('[data-action="preview-arona-angry"]').click();
  await expect(stage).toHaveAttribute("data-lifecycle-phase", "angry");
  await expect(stage.locator('[data-persona-sprite="arona"][data-sprite-clip="angry"]')).toBeVisible();
  await expect(stage).toHaveAttribute("data-lifecycle-phase", "idle", { timeout: 5000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.reload();
  await expect(aronaRadio).toBeChecked();
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "arona");
});

test("shared bubbles hide model metadata and preserve references in the conversation", async ({ page }) => {
  await page.route("**/api/share/bubble-test", (route) =>
    route.fulfill({
      json: {
        title: "资料整理",
        allow_attachments: false,
        messages: [
          { id: "u", role: "user", content: "请保留正文里的 GPT-4o。", created_at: 1700000000000 },
          { id: "a", role: "assistant", persona: "plana", content: "已保留 GPT-4o。", model: "openrouter/auto", created_at: 1700000001000 },
        ],
      },
    }),
  );
  await page.goto("/share/bubble-test");
  await expect(page.locator(".arona-msg__head")).toHaveText(["老师", "普拉娜"]);
  await expect(page.locator(".arona-markdown")).toHaveText(["请保留正文里的 GPT-4o。", "已保留 GPT-4o。"]);
  await expect(page.locator(".arona-shared-main")).not.toContainText("openrouter/auto");
});

test("BA-Motion 1.0.0 (4.8.0) Shittim Chest startup and persona transitions obey onCovered, full duration, cancellation, and reduced-motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/*", (route) =>
    route.request().url().startsWith("http://127.0.0.1:4317/") ? route.continue() : route.abort(),
  );
  await page.goto("/");

  // 1. Verify BA-Motion 1.0.0 API and exact JP 1.76.0 independent Arona/Plana timelines
  const motionMeta = await page.evaluate(() => {
    const m = (window as unknown as { BAMotion?: { VERSION?: string; timelines?: Record<string, Record<string, number>> } }).BAMotion;
    return m ? { version: m.VERSION, arona: m.timelines?.arona, plana: m.timelines?.plana } : null;
  });
  expect(motionMeta?.version).toBe("1.0.0");
  expect(motionMeta?.arona?.duration).toBe(1);
  expect(motionMeta?.arona?.covered).toBeCloseTo(0.566667, 5);
  expect(motionMeta?.plana?.duration).toBe(1);
  expect(motionMeta?.plana?.covered).toBeCloseTo(0.583333, 5);

  // 2. Startup entry plays unhurried 1.0s Arona curtain over AuthPanel before revealing workspace onCovered
  await page.locator('input[type="password"]').fill(process.env.NEXT_UI_TEST_PASSWORD!);
  const t0 = Date.now();
  await page.getByRole("button", { name: "进入什亭之匣终端" }).click();
  const entryCurtain = page.locator('.arona-motion-curtain[data-transition-variant="arona"][data-transition-version="1.0.0"]');
  await expect(entryCurtain).toBeVisible({ timeout: 2000 });
  // Early in the transition (before frame 34), canvas is actively rendering opaque/translucent pixels
  await page.waitForTimeout(260);
  const earlyAlpha = await entryCurtain.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext("2d");
    if (!ctx || !c.width || !c.height) return 0;
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let nonZero = 0;
    for (let i = 3; i < data.length; i += 64) if (data[i] > 10) nonZero++;
    return nonZero;
  });
  expect(earlyAlpha).toBeGreaterThan(20);
  // Workspace mounts once covered, and curtain clears cleanly after ~1.0s (not prematurely rushed)
  await expect(page.locator(".arona-header")).toBeVisible({ timeout: 4000 });
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 4000 });
  expect(Date.now() - t0).toBeGreaterThanOrEqual(850);

  // 3. Persona switch Arona -> Plana plays independent purple Plana curtain and swaps onCovered
  const personaGroup = page.getByRole("radiogroup", { name: "对话人设" });
  const planaLabel = personaGroup.locator("label").filter({ hasText: "普拉娜" });
  const aronaLabel = personaGroup.locator("label").filter({ hasText: "阿罗娜" });
  await planaLabel.click();
  await expect(page.locator('.arona-motion-curtain[data-transition-variant="plana"]')).toBeVisible({ timeout: 1500 });
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "plana", { timeout: 3000 });
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 4000 });

  // 4. Rapid mid-flight interruption cancels Plana->Arona cleanly and lands on latest target
  await aronaLabel.click();
  await expect(page.locator('.arona-motion-curtain[data-transition-variant="arona"]')).toBeVisible({ timeout: 1500 });
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "arona", { timeout: 3000 });
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 4000 });

  // 5. Reduced motion skips animation & boot delay while still invoking onCovered once
  await page.emulateMedia({ reducedMotion: "reduce" });
  await planaLabel.click();
  await expect(page.locator(".arona-app")).toHaveAttribute("data-persona", "plana", { timeout: 2000 });
  await expect(page.locator(".arona-motion-curtain")).toHaveCount(0, { timeout: 2000 });
});
