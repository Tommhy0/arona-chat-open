import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

const login = async (page:Page) => {
  // Block all remote traffic; the only allowed origin is the dev frontend.
  await page.route("**/*", route => route.request().url().startsWith("http://127.0.0.1:4317/") ? route.continue() : route.abort());
  await page.goto("/");
  await page.locator('input[type="password"]').fill(process.env.NEXT_UI_TEST_PASSWORD!);
  await page.locator("button.ba-auth-button.primary").click();
  await expect(page.getByRole("status").filter({hasText:"PREVIEW BUILD"})).toBeVisible();
  await expect(page.locator(".next-topbar")).toBeVisible();
  await expect(page.locator(".next-entry-curtain")).toHaveCount(0);
  // Clear the preview sign-in notification before capturing.
  await expect(page.locator(".ba-toast")).toHaveCount(0,{timeout:6500});
};
const shot = async (page:Page, label:string) => {
  await page.waitForTimeout(670);
  await expect(page.locator(".ba-toast")).toHaveCount(0,{timeout:6500});
  await page.waitForTimeout(670);
  await page.screenshot({path:"test-results/next-ui-"+label+".png"});
};
const viewports = [{width:1440,height:900},{width:390,height:844},{width:320,height:640}];
for (const viewport of viewports) {
  test(`responsive workspace ${viewport.width}x${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport);
    await login(page);
    await expect(page.locator(".ba-composer")).toBeVisible();
    await expect(page.locator('.ba-dock-actions[data-ba-dock="actions"] button')).toHaveCount(4);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(viewport.width);
    const dock = await page.locator(".ba-dock-actions").boundingBox();
    const composer = await page.locator(".ba-composer").boundingBox();
    expect(dock!.y).toBeGreaterThan(composer!.y+composer!.height);
    for (const x of await page.locator(".ba-dock-actions button").all()) {
      const box=await x.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const icon=await x.locator(".next-dock-icon").boundingBox();
      const label=await x.locator(".next-dock-label").boundingBox();
      expect(Math.abs(icon!.x+icon!.width/2-label!.x-label!.width/2)).toBeLessThan(1);
    }
    await shot(page,`home-${viewport.width}`);
    const model = page.getByRole("combobox",{name:"Active model"});
    await model.selectOption("openai/gpt-4o");
    await expect(model).toHaveValue("openai/gpt-4o");
    const settingsButton=page.locator(".ba-dock-actions button").filter({hasText:"Settings"});
    await settingsButton.click();
    const settings=page.getByRole("dialog",{name:"Settings"});
    await expect(settings).toBeVisible();
    await page.waitForTimeout(400);
    const tab=page.getByRole("tab",{name:"Model & Chat"});
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected","true");
    const nav=page.locator(".ba-settings-tabs");
    const panel=page.locator(".ba-settings-content");
    const footer=page.locator(".ba-settings-footer");
    const head=page.locator(".ba-settings-header");
    const before=await nav.boundingBox();
    const footerBefore=await footer.boundingBox();
    const headBefore=await head.boundingBox();
    await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
    expect(await panel.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
    expect(await nav.boundingBox()).toEqual(before);
    expect(await footer.boundingBox()).toEqual(footerBefore);
    expect(await head.boundingBox()).toEqual(headBefore);
    expect(await nav.evaluate(el=>el.scrollTop)).toBe(0);
    const motifs=page.locator(".next-settings-motifs");
    if(viewport.width<=520) await expect(motifs).toBeHidden();
    else await expect(motifs).toBeVisible();
    await shot(page,`settings-${viewport.width}`);
    await tab.focus();
    await page.keyboard.press(viewport.width<=520?"ArrowLeft":"ArrowUp");
    await expect(page.getByRole("tab",{name:"Appearance"})).toHaveAttribute("aria-selected","true");
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(settingsButton).toBeFocused();
    await page.getByRole("textbox",{name:"Message assistant"}).fill("Synthetic frontend response test");
    await page.getByRole("button",{name:"Send",exact:true}).click();
    await expect(page.locator(".ba-message.is-user")).toContainText("Synthetic frontend response test");
    await expect(page.locator(".ba-message.is-assistant")).toBeVisible();
    await expect(page.locator(".ba-message.is-assistant")).toContainText(/preview (environment|mode|build)/i,{timeout:15000});
    await expect(page.getByRole("button",{name:"Send",exact:true})).toBeVisible({timeout:20000});
    await shot(page,`chat-${viewport.width}`);
  });
}

test("history and attachment/library routes use existing application state",async({page})=>{
  await page.setViewportSize(viewports[0]);await login(page);
  await page.getByRole("button",{name:"Welcome to SCHALE Terminal"}).click();
  await expect(page.locator(".next-location strong")).toContainText("Welcome to SCHALE Terminal");
  await expect(page.locator(".ba-message.is-user").first()).toContainText("Hello Arona");
  await page.locator(".ba-session-item.is-active").getByRole("button",{name:"Session actions"}).click();
  await page.getByRole("button",{name:"Rename conversation"}).click();
  const rename=page.getByRole("dialog",{name:"Rename conversation"});
  await rename.getByRole("textbox").fill("Synthetic renamed session");
  await rename.getByRole("button",{name:"Save"}).click();
  await expect(page.locator(".next-location strong")).toContainText("Synthetic renamed session");
  await page.locator(".ba-sidebar-actions").getByRole("button",{name:"Attachments",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Attachments"})).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(".ba-sidebar-actions").getByRole("button",{name:"Library",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Library"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".ba-dock-actions button").filter({hasText:"New"}).click();
  await expect(page.locator(".ba-chatlog-empty")).toBeVisible();
});

test("reduced motion disables procedural effects and keyboard modals remain operable",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize(viewports[0]);await login(page);
  expect(await page.locator(".next-light-a").evaluate(el=>getComputedStyle(el).animationName)).toBe("none");
  await page.mouse.click(1436,890);
  await expect(page.locator(".next-click-burst")).toHaveCount(0);
  await page.getByRole("button",{name:"Open settings"}).click();
  const settings=page.getByRole("dialog",{name:"Settings"});await expect(settings).toBeVisible();
  await settings.getByRole("button",{name:"Done"}).focus();
  await page.keyboard.press("Tab");
  await expect(settings.getByRole("button",{name:"Close settings"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
});



test("theme selection keeps the same shell, background pause and click overlay",async({page})=>{
  await page.setViewportSize(viewports[0]);await login(page);
  await page.getByRole("button",{name:"Open settings"}).click();
  await page.getByRole("tab",{name:"Appearance"}).click();
  await page.getByRole("button",{name:/Ethereal Dark/}).click();
  await expect(page.locator("body")).toHaveClass(/theme-ethereal-dark/);
  await page.getByRole("checkbox",{name:"Dynamic background effects"}).uncheck();
  expect(await page.locator(".next-light-a").evaluate(el=>getComputedStyle(el).animationName)).toBe("none");
  await page.keyboard.press("Escape");
  await expect(page.locator(".next-topbar")).toBeVisible();
  await shot(page,"night");
  await page.mouse.click(1420,805);
  await expect(page.locator(".next-click-burst")).toHaveCount(1);
  await expect(page.locator(".next-click-burst")).toHaveCount(0,{timeout:1500});
});

test("switch Plana and Arona in one conversation without relabeling earlier replies",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await login(page);
  const role = page.getByRole("group",{name:"Active persona"});
  const plana=role.getByRole("button",{name:"普拉娜",exact:true});
  const arona=role.getByRole("button",{name:"阿罗娜",exact:true});
  await plana.click();
  await expect(plana).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".next-app")).toHaveAttribute("data-persona","plana");
  const input=page.getByRole("textbox",{name:"Message assistant"});
  await expect(input).toHaveAttribute("placeholder","Message Plana...");
  await input.fill("Synthetic Plana test");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await expect(plana).toBeDisabled();
  await expect(page.locator(".ba-message.is-assistant .ba-message-label").last()).toHaveText("Plana");
  await expect(page.getByRole("button",{name:"Send",exact:true})).toBeVisible({timeout:20000});
  await expect(page.locator(".ba-message.is-assistant").last()).toContainText("并非模型生成");
  await arona.click();
  await expect(arona).toHaveAttribute("aria-pressed","true");
  await input.fill("Synthetic Arona test");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await expect(page.getByRole("button",{name:"Send",exact:true})).toBeVisible({timeout:20000});
  await expect(page.locator(".ba-message.is-assistant .ba-message-label")).toHaveText(["Plana","Arona"]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.reload();
  await expect(arona).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".next-app")).toHaveAttribute("data-persona","arona");
});
