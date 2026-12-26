// Library Tag filter interaction check. Run capture.mjs --only tag-filter on the disposable fixture.
import assert from "node:assert/strict";
import { join } from "node:path";

export async function verifyTagFilter(page, dir, openTagPanel) {
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const toggle = page.locator("[data-filter-toggle]");
  const panel = page.locator(".filter-pop .filter");
  const results = page.locator(".panel-layer .usage");
  const byName = name => panel.locator(`[aria-label="${name}"]`);
  const from = byName("Day from"), to = byName("Day to");
  const day = n => panel.locator(".dp__day").filter({ hasText: new RegExp(`^${n}$`) });
  const previous = byName("Previous month");
  const next = byName("Next month");
  const swatch = name => panel.getByRole("button", { name, exact: true });
  const minimum = byName("Minimum minutes"), maximum = byName("Maximum minutes");
  const reset = name => panel.locator(`[title="Reset ${name}"]`);
  const wait = ms => page.waitForTimeout(ms);
  const shot = async name => {
    await page.mouse.move(2, 2);
    await panel.screenshot({ path: join(dir, name + ".png") });
  };
  async function checkLayout(width, height) {
    const box = await panel.boundingBox();
    const pane = await page.locator(".panel-layer").boundingBox();
    const area = await panel.evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]);
    console.log("Panel and available space", box, pane, "overflow", area);
    assert.equal(box.width, 312);
    assert.equal(area[0], 0);
    assert.ok(box.y >= pane.y && box.y + box.height <= pane.y + pane.height);
    assert.ok(box.x >= 0 && box.x + box.width <= width && box.y + box.height <= height);
    return box;
  }
  async function checkCalendar(box, short) {
    await from.locator(".picker__hit").click();
    await next.click(); // November 2026 has a sixth week.
    const last = await day(30).boundingBox();
    assert.equal(last.width, 40);
    assert.equal(last.height, short ? 32 : 40);
    assert.ok(last.y + last.height < box.y + box.height);
    assert.ok(await to.isVisible());
    assert.ok(await minimum.isHidden());
    assert.deepEqual(await panel.boundingBox(), box);
    assert.ok(await panel.evaluate(el => el.scrollHeight <= el.clientHeight));
    await shot(short ? "short-month" : "six-weeks");
    await page.keyboard.press("Escape");
    assert.ok(await from.locator(".picker__hit").evaluate(el => el === document.activeElement));
    assert.deepEqual(await panel.boundingBox(), box);
  }
  async function checkRange() {
    await from.locator(".picker__hit").click();
    await previous.click(); // September 2026 contains the sample activity on the 15th.
    await day(9).click();
    await to.locator(".picker__hit").click();
    await previous.click();
    await day(15).click();
    assert.equal(await panel.locator(".dp__day.mid").count(), 5);
    await shot("range");
    await byName("Confirm date").click();
    assert.match(await results.innerText(), /Morning run/);
    await to.locator(".picker__hit").click();
    await day(14).click();
    await page.keyboard.press("Enter");
    assert.match(await results.innerText(), /No matching/);
    await reset("day").click();
    await byName("Time from").locator(".picker__hit").click();
    await page.keyboard.type("09");
    await page.keyboard.type("30");
    await byName("Confirm time").click();
    await toggle.click();
    await panel.waitFor({ state: "hidden" });
    await toggle.click();
    assert.match(await byName("Time to").innerText(), /23\s*:\s*59/);
    assert.match(await results.innerText(), /No matching/);
    await reset("time").click();
    assert.match(await results.innerText(), /Morning run/);
    await byName("Time from").locator("[aria-label='Edit time']").click();
    await byName("Type time").click();
    await page.keyboard.press("Escape");
    assert.ok(await minimum.isVisible());
    assert.equal(await panel.locator('[role="spinbutton"]').count(), 0);
    await panel.locator(".checks input").first().uncheck();
    assert.match(await results.innerText(), /No matching/);
    await reset("event type").click();
    assert.match(await results.innerText(), /Morning run/);
  }
  async function checkDuration() {
    const space = await panel.locator(".dur").evaluate(row => {
      const [a, b] = [...row.querySelectorAll("input")].map(el => el.getBoundingClientRect());
      const [low, high] = [...row.querySelectorAll(".thumb")].map(el => {
        const r = el.getBoundingClientRect();
        const radius = parseFloat(getComputedStyle(el, "::before").width) / 2;
        return { x: r.x + r.width / 2, radius };
      });
      return [low.x - low.radius - a.right, b.x - high.x - high.radius];
    });
    assert.deepEqual(space, [8, 8]);
    const track = await panel.locator(".ruler").boundingBox();
    for (const [which, fraction] of [["min", 0.25], ["max", 0.75]]) {
      const thumb = await byName("Duration " + which).boundingBox();
      await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
      await page.mouse.down();
      await page.mouse.move(track.x + fraction * track.width, track.y + track.height / 2);
      await page.mouse.up();
    }
    assert.equal(await minimum.inputValue(), "30");
    assert.equal(await maximum.inputValue(), "91");
    await byName("Duration max").press("ArrowLeft");
    assert.equal(await maximum.inputValue(), "90");
    await shot("duration");
    await maximum.fill("45");
    await maximum.press("Tab");
    assert.match(await results.innerText(), /No matching/);
    await reset("duration").click();
    assert.equal(await maximum.inputValue(), ">120");
    assert.match(await results.innerText(), /Morning run/);
    console.log("Duration gaps", space, "dragged and typed bounds, keys and reset passed");
  }
  async function checkPalette() {
    assert.equal(await panel.locator(".choice").count(), 20);
    const positions = () => panel.locator(".choice").evaluateAll(buttons => buttons.map(b => [b.title, b.offsetLeft, b.offsetTop]));
    const before = await positions();
    await swatch("Light green").click();
    assert.match(await results.innerText(), /No matching/);
    assert.equal(await panel.locator(".count").innerText(), "0 of 20 selected");
    await swatch("Light green").press("Space");
    assert.match(await results.innerText(), /Morning run/);
    for (const name of ["Violet", "Soft red", "Orange"]) await swatch(name).click();
    assert.deepEqual(await positions(), before);
    assert.equal(await panel.locator(".count").innerText(), "4 of 20 selected");
    await shot("palette");
    await reset("colour").click();
    assert.equal(await panel.locator(".count").innerText(), "1 of 20 selected");
    assert.equal(await swatch("Light green").getAttribute("aria-pressed"), "true");
    await swatch("Orange").click();
    await byName("Reset all filters").click();
    assert.equal(await swatch("Orange").getAttribute("aria-pressed"), "false");
    assert.equal(await toggle.evaluate(el => el.classList.contains("on")), false);
  }
  async function checkOutside() {
    await from.locator(".picker__hit").click();
    await previous.click();
    await day(16).click();
    await page.mouse.click(6, 6);
    await panel.waitFor({ state: "hidden" });
    await toggle.click();
    await from.locator(".picker__hit").waitFor();
    assert.match(await from.innerText(), /16\s*\/\s*09\s*\/\s*2026/);
    assert.match(await results.innerText(), /No matching/);
    assert.equal(await to.innerText(), await from.innerText());
    await reset("day").click();
  }
  async function checkMotion() {
    const settings = new URL("/settings", page.url()).href;
    await page.goto(settings);
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    const reduce = page.getByRole("switch", { name: "Reduce motion" });
    if (await reduce.isChecked()) await reduce.click();
    await wait(300);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openTagPanel(page, "Health");
    await page.locator(".shell:not([data-still])").waitFor();
    await page.locator(".panel-layer .used").click();
    await wait(350);
    await toggle.click();
    await panel.waitFor();
    const initial = await panel.boundingBox();
    await swatch("Orange").click();
    const disc = swatch("Orange").locator(".disc");
    assert.notEqual(await disc.evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    await from.locator(".picker__hit").click();
    await wait(70);
    await to.locator(".picker__hit").click();
    await wait(550);
    assert.equal(await panel.locator(".dp__weeks").count(), 1);
    assert.ok(await to.locator(".dp__weeks").isVisible());
    await page.keyboard.press("Escape");
    await wait(500);
    assert.ok(await minimum.isVisible());
    assert.equal((await disc.boundingBox()).width, 24);
    assert.deepEqual(await panel.boundingBox(), initial);
  }
  try {
    await openTagPanel(page, "Health");
    await page.locator(".panel-layer .used").click();
    await toggle.click();
    await panel.waitFor();
    await wait(160);
    await shot("filter");
    const box = await checkLayout(1280, 800);
    await checkCalendar(box, false);
    await checkRange();
    await checkDuration();
    await checkPalette();
    assert.equal(await swatch("Orange").locator(".disc").evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    await checkOutside();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    assert.ok(await toggle.evaluate(el => el === document.activeElement));
    await toggle.click();
    await page.setViewportSize({ width: 832, height: 528 });
    await wait(280);
    const compact = await checkLayout(832, 528);
    await checkCalendar(compact, true);
    await panel.hover();
    await page.mouse.wheel(0, 260);
    await wait(200);
    assert.ok(await panel.evaluate(el => el.scrollTop > 0));
    await page.locator(".panel-handle.shown").waitFor();
    await page.screenshot({ path: join(dir, "short-window.png") });
    await swatch("Dark grey").click();
    await shot("short-colours");
    await page.mouse.click(6, 6);
    await panel.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await checkMotion();
    assert.deepEqual(errors, []);
    console.log("Fixed calendar, six weeks, range, live results, resets, colours, short view, motion and focus passed");
  } catch (error) {
    await page.screenshot({ path: join(dir, "filter-failure.png") });
    throw error;
  }
}
