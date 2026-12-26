// Run capture.mjs --only tag-usage on the disposable Desktop fixture.
import assert from "node:assert/strict";
import { join } from "node:path";

export async function verifyTagUsage(page, dir, openTagPanel) {
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const list = page.locator(".panel-layer .usage");
  const rows = list.locator(".activity-row");
  async function open(tag) {
    await openTagPanel(page, tag);
    await page.locator(".panel-layer .used").click();
    await rows.first().waitFor();
    await page.mouse.move(2, 2);
    await page.evaluate(() => document.fonts.ready);
  }
  await open("Sample");
  assert.equal(await rows.count(), 7);
  await list.screenshot({ path: join(dir, "sample.png") });
  const height = (await list.boundingBox()).height;
  console.log("Seven activities on six dates occupy", height, "pixels");
  assert.equal(height, 336);
  assert.deepEqual(await list.locator("h3").allTextContents(),
    ["28/09/2026", "27/09/2026", "23/09/2026", "19/09/2026", "08/09/2026", "30/08/2026"]);
  assert.deepEqual(await list.locator(".topic").allTextContents(), ["test", "Work", "Work", "Work", "Work", "4", "1"]);
  const alignment = await rows.evaluateAll(buttons => buttons.map(button => {
    const box = button.getBoundingClientRect();
    const parts = [...button.querySelectorAll(".ao-mark,.topic,.time-range,.dur")].map(el => el.getBoundingClientRect());
    return [box.height, parts[0].width, parts[0].height, ...parts.map(p => p.y + p.height / 2 - box.y)];
  }));
  for (const row of alignment) assert.deepEqual(row, [48, 24, 16, 24, 24, 24, 24]);
  assert.ok(await list.locator("section").evaluateAll(days => days.every(day =>
    day.querySelector("h3").getBoundingClientRect().top === day.querySelector(".topic").getBoundingClientRect().top)));
  assert.equal(await list.locator("canvas").count(), 0);
  await page.screenshot({ path: join(dir, "tag.png") });
  await open("Long history");
  await checkLongList(page, list, rows, dir);
  await checkFilter(page, list, rows);
  await checkCollapse(page, list, rows, dir);
  await checkJump(page, rows, dir);
  assert.deepEqual(errors, []);
}

async function checkCollapse(page, list, rows, dir) {
  const used = page.locator(".panel-layer .used");
  await used.click();
  await list.waitFor({ state: "hidden" });
  const pane = page.locator(".panel-layer");
  for (const width of [1280, 480]) {
    await page.setViewportSize({ width, height: width === 480 ? 900 : 800 });
    await page.waitForFunction(() => {
      const panel = document.querySelector(".panel-layer");
      return panel.scrollHeight === panel.clientHeight;
    });
    const box = await pane.boundingBox();
    const button = await used.boundingBox();
    assert.ok(button.y >= box.y && button.y + button.height <= box.y + box.height);
    if (width === 480) await page.screenshot({ path: join(dir, "narrow-closed.png") });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await used.click();
  assert.equal(await rows.count(), 110);
  console.log("Closing 110 activities leaves no excess scroll space at 1280px or 480px");
}

async function checkLongList(page, list, rows, dir) {
  assert.equal(await rows.count(), 110);
  assert.equal((await list.boundingBox()).height, 110 * 48);
  const doing = rows.nth(1);
  assert.match(await doing.innerText(), /Writing\s+11:00–12:00\s+1 h/);
  assert.equal(await doing.locator(".ao-mark path").count(), 1);
  assert.match(await rows.first().innerText(), /Check in\s+09:00\s+Event/);
  assert.equal(await rows.first().locator(".ao-mark rect").count(), 0);
  const overnight = rows.nth(2);
  assert.match(await overnight.innerText(), /22:00–01:00\s+3 h/);
  await page.screenshot({ path: join(dir, "long.png") });
  await page.setViewportSize({ width: 1280, height: 774 });
  await list.evaluate(el => el.scrollIntoView({ block: "start" }));
  const visible = await list.evaluate(el => {
    const pane = el.closest(".panel-layer").getBoundingClientRect();
    const whole = [...el.querySelectorAll(".activity-row")].filter(row => {
      const r = row.getBoundingClientRect();
      return r.top >= pane.top && r.bottom <= pane.bottom;
    });
    return { height: pane.height, count: whole.length };
  });
  console.log("Visible list", visible);
  assert.equal(visible.count, Math.floor(visible.height / 48));
  await page.screenshot({ path: join(dir, "scrolled.png") });
  await list.evaluate(el => { el.closest(".panel-layer").scrollTop = 0; });
  for (const width of [800, 480, 400]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const overflow = await list.evaluate(el => [...el.querySelectorAll(".activity-row,.dur,.time-range")]
      .some(part => part.scrollWidth > part.clientWidth + 1));
    assert.equal(overflow, false, "overflow at " + width);
    const title = overnight.locator(".topic");
    assert.ok(await title.evaluate(el => el.scrollWidth > el.clientWidth && el.title === el.textContent));
    if (width === 480) await page.screenshot({ path: join(dir, "narrow.png") });
  }
  await doing.press("Tab");
  assert.ok(await overnight.evaluate(el => el === document.activeElement));
  assert.ok(await overnight.locator(".topic").evaluate(el => el.scrollWidth === el.clientWidth && el.clientHeight > 16));
  await page.screenshot({ path: join(dir, "full-name.png") });
  await page.keyboard.press("Shift+Tab");
  await page.setViewportSize({ width: 1280, height: 800 });
  console.log("110 activities, Dot, Doing, overnight duration, narrow panels and long name passed");
}

async function checkFilter(page, list, rows) {
  const toggle = page.locator("[data-filter-toggle]");
  await toggle.click();
  const checks = page.locator(".filter .checks input");
  await checks.first().uncheck();
  assert.equal(await rows.count(), 1);
  assert.match(await rows.first().innerText(), /Check in/);
  await page.getByRole("button", { name: "Light green", exact: true }).click();
  assert.match(await list.innerText(), /No matching activities/);
  await page.getByRole("button", { name: "Reset all filters" }).click();
  await page.keyboard.press("Escape");
  assert.equal(await rows.count(), 110);
  assert.ok(await toggle.evaluate(el => document.activeElement === el));
  console.log("Filter, empty result, reset and focus passed");
}

async function checkJump(page, rows, dir) {
  const prompt = page.locator(".jump-ask");
  const last = rows.last();
  await last.click();
  await prompt.getByText("Cancel").click();
  await last.press("Enter");
  await prompt.waitFor();
  await page.screenshot({ path: join(dir, "keyboard.png") });
  assert.ok(await prompt.evaluate(el => el.contains(document.activeElement)), "keyboard focus in prompt");
  assert.ok(await prompt.evaluate(el => {
    const r = el.getBoundingClientRect();
    const pane = el.closest(".panel-layer").getBoundingClientRect();
    return r.left >= pane.left && r.right <= pane.right && r.top >= pane.top && r.bottom <= pane.bottom;
  }), "prompt inside the scrolled panel");
  await page.keyboard.press("Escape");
  await prompt.waitFor({ state: "hidden" });
  assert.ok(await last.evaluate(el => el === document.activeElement));
  await last.press("Space");
  await prompt.getByText("OK", { exact: true }).click();
  await page.locator(".date-label").filter({ hasText: "2026-05-22" }).waitFor();
  assert.equal(await page.locator('.property-editor input[aria-label="Topic"]').inputValue(), "Session 100");
  console.log("Pointer cancel, keyboard open, dismissal, focus return and Show on canvas passed");
}
