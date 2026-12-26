// Opt-in walkthrough on the disposable capture database. Run capture.mjs --only routines.
import { join } from "node:path";
import assert from "node:assert/strict";

export async function verifyRoutines(page, dir, base) {
  const errors = [];
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  page.setDefaultTimeout(7000);
  const button = name => page.getByRole("button", { name, exact: true });
  const wait = ms => page.waitForTimeout(ms);
  async function duration(label, hours, minutes) {
    const field = page.getByRole("group", { name: label, exact: true });
    await field.locator(".picker__hit").click();
    await field.getByLabel("Hours").fill(String(hours));
    await field.getByLabel("Minutes").fill(String(minutes));
    await field.getByLabel("Minutes").press("Enter");
    await wait(350);
  }
  function groupBars(row) {
    return row.locator("i").evaluateAll(bars => bars.map(bar => ({
      colour: getComputedStyle(bar).backgroundColor,
      width: bar.getBoundingClientRect().width,
      height: bar.getBoundingClientRect().height,
    })));
  }
  async function see(name) {
    await wait(800);
    await page.screenshot({ animations: "disabled", path: join(dir, name + ".png") });
    console.log("Checked", name);
  }
  const canvasBounds = () => page.locator(".pane-main").evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });
  try {
    const home = await navigation(page, base);
    await page.goto(base + "/library/categories");
    await page.locator("[data-cat-row] .tag-btn").first().click();
    await button("Create Template").waitFor();
    await see("tag");
    await page.locator(".used").click();
    await page.locator(".usage .activity-row").first().waitFor();
    await see("tag-history");
    await page.locator(".usage .activity-row").first().click();
    await page.locator(".jump-ask").getByText("Cancel").click();
    await page.locator(".used").click();
    await button("Create Template").click();
    const field = page.locator(".overview input");
    await field.fill("Review the draft");
    await field.press("Enter");
    const template = page.locator(".template-dock");
    for (const [hours, mins] of [[0, 1], [1, 30], [24, 0], [100, 0], [168, 0]]) {
      await duration("Default duration", hours, mins);
      await button("Default duration, " + (hours * 60 + mins) + " minutes").waitFor();
    }
    await template.getByLabel("Edit time").click();
    await see("duration-wheel");
    await page.keyboard.press("Escape");
    await button("Default duration, 10080 minutes").waitFor();
    await duration("Default duration", 168, 1);
    await page.locator(".duration-picker [role=alert]").waitFor();
    await button("Default duration, 10080 minutes").waitFor();
    await button("Clear").click();
    await button("Default duration, unset").waitFor();
    await duration("Default duration", 0, 35);
    await see("template");
    await page.locator(".template-dock .cat-add").click();
    const picker = page.locator(".tag-pop");
    assert.equal((await picker.locator(".lib-row").first().boundingBox()).height, 32);
    await see("template-tags");
    await page.keyboard.press("Escape");
    await button("Open note").click();
    await button("Fold").click();
    await button("Create Group").click();
    await page.locator(".activity-row").first().waitFor();
    assert.match(await page.locator(".dur-grid").innerText(), /35m/);
    await page.locator(".entries button", { hasText: "Walk" }).first().click();
    await page.locator(".member-pane").waitFor();
    await button("duration, 30 minutes").waitFor();
    await duration("duration", 0, 15);
    await see("member");
    assert.deepEqual(await canvasBounds(), home);
    await button("Close editor").click();
    await page.locator(".activity-row").nth(1).waitFor();
    assert.match(await page.locator(".dur-grid").innerText(), /50m/);
    await see("sandbox");
    assert.deepEqual(await canvasBounds(), home);
    await page.locator(".summary .fold").click();
    await see("folded");
    await page.locator(".summary .activity-row").first().click();
    await button("Close editor").click();
    await page.locator(".summary.folded .activity-row.linked").first().waitFor();
    await button("Groups").click();
    await page.locator(".preview").waitFor();
    await see("group");
    await page.setViewportSize({ width: 1060, height: 680 });
    await see("group-compact");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator(".preview .del__trash").click();
    await see("group-delete");
    const edit = await button("Edit Group").boundingBox();
    const cross = await page.locator(".preview .confirm-btn--tick").boundingBox();
    assert.ok(cross.x > edit.x + edit.width);
    await page.keyboard.press("Escape");
    await button("Duplicate").click();
    await page.locator(".preview .fold", { hasText: "copy" }).waitFor();
    const grip = page.locator("[data-group-row] [data-row-grip]").last();
    await grip.press("ArrowUp");
    await wait(350);
    assert.match(await page.locator("[data-group-row]").nth(1).innerText(), /copy/);
    await page.goto(base + "/settings");
    await button("Data and backup").click();
    await see("backup");
    await button("Import (replace)…").click();
    await page.getByText("Replace all local data?").waitFor();
    await button("Cancel").click();
    await button("Timeline").click();
    await see("settings");
    await settings(page, button, see, dir);
    await page.goto(base + "/");
    await button("Insert group / plan").click();
    await see("menu");
    await button("Create Pomodoro").click();
    const builder = page.locator(".builder");
    await builder.waitFor();
    await page.getByLabel("Group name").fill("Writing blocks");
    await builder.getByLabel("Long breaks").click();
    await builder.getByLabel("Include a final break").click();
    await see("pomodoro");
    await builder.locator(".form-body").evaluate(e => { e.scrollTop = 0; });
    await see("pomodoro-start");
    assert.deepEqual(await canvasBounds(), home);
    console.log("Home, Summary, member and Pomodoro", home);
    await button("Cancel").click();
    await button("Keep editing").click();
    await button("Create").click();
    await page.locator(".member-pane").waitFor();
    await page.locator(".map-tools [aria-label^='Undo']").first().click();
    await page.locator(".summary").waitFor();
    assert.equal(await page.locator(".summary .activity-row").count(), 0);
    await page.locator(".map-tools [aria-label^='Redo']").first().click();
    await page.locator(".summary .activity-row").nth(7).waitFor();
    await page.locator(".sandbox-head .back").click();
    const plan = page.locator(".pop[data-insert-plan] .row", { hasText: "Writing blocks" });
    await plan.waitFor();
    await see("return");
    const homeBars = await groupBars(plan);
    assert.equal(homeBars.length, 3);
    assert.deepEqual(homeBars[0], homeBars[2]);
    assert.notEqual(homeBars[0].colour, homeBars[1].colour);
    assert.ok(homeBars[0].width > homeBars[1].width);
    await plan.click();
    await page.locator(".plan-members").waitFor();
    await wait(1400);
    await see("plan");
    await page.getByTitle("Focus this plan", { exact: true }).first().click();
    await page.getByTitle("Return to automatic focus").first().waitFor();
    await page.clock.setFixedTime(new Date(2026, 9, 1, 12, 26, 0));
    await wait(1300);
    assert.match(await page.locator(".countdown__topic").innerText(), /Break/i);
    await see("handover");
    await page.locator(".plan-member", { hasText: "Break" }).first().click();
    await page.getByTitle("Return to automatic focus").first().click();
    await page.getByTitle("Focus this plan", { exact: true }).first().waitFor();
    await page.goto(base + "/library");
    const writingGroup = page.locator("[data-group-row]", { hasText: "Writing blocks" });
    await writingGroup.locator(".lib-row__stat").waitFor();
    await see("group-pattern");
    assert.deepEqual(await groupBars(writingGroup), homeBars);
    await writingGroup.dblclick();
    await page.locator(".activity-row").nth(7).waitFor();
    await page.locator("[data-pomodoro-builder]").click();
    await builder.waitFor();
    await button("Start, 130 minutes").waitFor();
    assert.equal(await builder.getByLabel("Long breaks").isChecked(), true);
    await button("Cancel").click();
    await page.locator(".summary").waitFor();
    await page.locator(".sandbox-head .back").click();
    await page.locator(".sandbox").waitFor({ state: "detached" });
    await page.locator(".tree-foot").getByText("Create Group").click();
    await page.locator(".sandbox .summary").waitFor();
    await page.locator(".library").waitFor({ state: "detached" });
    await button("Compact Templates").click();
    await wait(400);
    const box = await page.locator(".timeline-canvas-wrap").boundingBox();
    const walk = await page.locator(".entries button", { hasText: "Walk" }).boundingBox();
    await page.mouse.move(walk.x + 10, walk.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 190, box.y + box.height / 2 + 90, { steps: 12 });
    await page.mouse.up();
    await page.locator(".member-pane").waitFor();
    const start = page.locator(".member-pane [aria-label=start] .picker__hit");
    const before = await start.getAttribute("aria-label");
    assert.match(before, /^start, [1-9]/);
    await duration("start", 167, 50);
    await page.getByText(/whole minutes from 0h/).waitFor();
    assert.equal(await start.getAttribute("aria-label"), before);
    await page.getByLabel("Search Templates").fill("Walk");
    assert.equal(await page.locator(".entries button").count(), 1);
    await see("drop");
    await button("Compact Templates").click();
    await button("Save as Template").click();
    await page.getByText("Saved as Template", { exact: true }).waitFor();
    await button("Close editor").click();
    await page.locator(".map-tools [aria-label^='Undo']").first().click();
    await wait(400);
    assert.equal(await page.locator(".summary .activity-row").count(), 0);
    await page.locator(".sandbox-head .back").click();
    await page.locator("[data-group-row]").first().waitFor();
    assert.equal(await page.locator("[data-group-row]").count(), 4);
    await page.locator(".sandbox").waitFor({ state: "detached" });
    await verifyEmptyLibrary(page, base, see);
    assert.deepEqual(errors, []);
  } catch (error) {
    await see("failure");
    throw error;
  }
}

// Delete only the test Groups on the disposable capture database. The inserted Plan must survive.
async function verifyEmptyLibrary(page, base, see) {
  const groups = page.locator("[data-group-row]");
  for (let i = 3; i >= 0; i--) {
    await groups.nth(i).click();
    await page.locator(".preview .del__trash").click();
    await page.locator(".preview .confirm-btn--tick").click();
    await groups.nth(i).waitFor({ state: "detached" });
  }
  await see("empty-groups");
  await page.goto(base + "/");
  await page.locator(".countdown__topic", { hasText: "Break" }).waitFor();
  await page.getByRole("button", { name: "Insert group / plan" }).click();
  const menu = page.locator(".pop[data-insert-plan]");
  await menu.waitFor();
  assert.equal(await menu.locator(".row").count(), 0);
  await see("empty-menu");
  await menu.getByText("Create Group").click();
  await page.locator(".sandbox .summary").waitFor();
  await page.locator(".sandbox-head .back").click();
  await menu.getByText("Create Pomodoro").click();
  await page.locator(".builder").waitFor();
  await page.locator(".sandbox-head .back").click();
  await menu.waitFor();
  assert.equal(await menu.locator(".row").count(), 0);
  await menu.getByText("Manage Groups").click();
  await page.locator(".library .overview").waitFor();
  assert.equal(await groups.count(), 0);
}

async function navigation(page, base) {
  // The capture database and the simulated OS both start with motion disabled.
  await page.goto(base + "/settings");
  await page.getByRole("button", { name: "Appearance" }).click();
  const reduce = page.getByRole("switch", { name: "Reduce motion" });
  if (await reduce.isChecked()) await reduce.click();
  await page.waitForSelector('[aria-label="Reduce motion"][aria-checked=false]');
  await page.waitForTimeout(250);
  await page.goto(base + "/");
  await page.locator(".home .pane-main").waitFor();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForSelector(".shell:not([data-still])");
  for (const [width, height] of [[832, 528], [1060, 680], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    const result = await page.evaluate(async () => {
      const main = document.querySelector("main");
      const toolbar = document.querySelector(".toolbar");
      const links = [...toolbar.querySelectorAll(".toolbar-left a")];
      const wait = t => new Promise(resolve => setTimeout(resolve, t));
      let samples = 0, fades = 0, overflow = 0, shift = 0, done = false;
      function check() {
        const rect = main.getBoundingClientRect();
        shift = Math.max(shift, Math.abs(rect.top - 48), Math.abs(rect.x), innerWidth - main.clientWidth);
        overflow = Math.max(overflow, main.scrollHeight - main.clientHeight, main.scrollWidth - main.clientWidth);
        if (document.querySelector(".page-enter-active, .page-leave-active")) fades++;
        samples++;
        if (!done) requestAnimationFrame(check);
      }
      check();
      for (const id of [1, 2, 0, 2, 1, 0]) {
        links[id].click();
        await wait(300);
      }
      for (const id of [1, 2, 1, 0]) { links[id].click(); await wait(36); }
      await wait(400);
      done = true;
      return { samples, fades, overflow, shift };
    });
    console.log("Navigation", width, result);
    assert.ok(result.fades > 0);
    assert.equal(result.shift, 0);
    assert.equal(result.overflow, 0);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  return page.locator(".pane-main").evaluate(el => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });
}

async function settings(page, button, see, dir) {
  await page.setViewportSize({ width: 832, height: 528 });
  await see("settings-small");
  const options = page.locator(".settings .options");
  await options.hover();
  await page.mouse.wheel(0, 90);
  const handle = page.locator(".panel-handle.shown");
  await handle.waitFor();
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + 6, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + 6, box.y + 240, { steps: 12 });
  await page.mouse.up();
  const bottom = await options.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
  assert.ok(bottom <= 1);
  await page.mouse.move(20, 14);
  await handle.waitFor({ state: "detached" });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await options.evaluate(el => { el.scrollTop = 0; });
  await touchPreview(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await options.evaluate(el => { el.scrollTop = 0; });
  await createExamples(page, button, dir);
  await button("Appearance").click();
  assert.equal(await page.locator(".illustration.run").count(), 0);
  await see("appearance");
  const motion = page.locator(".motion");
  await motion.hover();
  await page.locator(".motion.run").waitFor();
  const reduce = page.getByRole("switch", { name: "Reduce motion" });
  await reduce.click();
  await page.locator(".motion.run").waitFor({ state: "detached" });
  await reduce.click();
  await page.locator(".motion.run").waitFor();
  await page.getByRole("radio", { name: "Squircle" }).click();
  await page.waitForSelector("html[data-corners=squircle]");
  await page.getByRole("radio", { name: "Round" }).click();
  await button("Desktop").click();
  await see("desktop");
  const exit = page.getByRole("switch", { name: "Right-click exit" });
  await exit.click();
  await page.locator(".exit.run .editor:not(.dismiss)").waitFor();
  await page.locator(".exit.run").waitFor({ state: "detached" });
  await exit.click();
  await page.locator(".exit.run .dismiss").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button("Timeline").click();
  await button("Show Draw").click();
  await page.locator(".illustration.draw").hover();
  assert.equal(await page.locator(".illustration.run").count(), 0);
}

async function touchPreview(page) {
  const cdp = await page.context().newCDPSession(page);
  const box = await page.locator(".illustration.draw").boundingBox();
  const finger = { x: box.x + 80, y: box.y + 112 };
  const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  try {
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    assert.equal(await page.locator(".draw.run").count(), 0);
    await touch("touchStart", [finger]);
    await page.locator(".draw.run").waitFor();
    await touch("touchMove", [{ ...finger, y: finger.y - 80 }]);
    await touch("touchEnd", []);
    await page.waitForFunction(() => document.querySelector(".settings .options").scrollTop > 0);
    assert.equal(await page.locator(".draw.run").count(), 1);
    await page.locator(".draw.run").waitFor({ state: "detached" });
    console.log("Touch began playback on contact and the panel scrolled");
  } finally {
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await cdp.detach();
  }
}

async function createExamples(page, button, dir) {
  const preview = page.locator(".illustration:is(.draw,.precision)");
  const choice = (label, name) => page.getByRole("radiogroup", { name: label, exact: true })
    .getByRole("radio", { name, exact: true });
  const clip = await preview.boundingBox();
  async function frame(text, name, delay = 80) {
    await page.waitForFunction(cue => document.querySelector(".instruction b")?.innerText === cue, text);
    await page.waitForTimeout(delay);
    await page.screenshot({ clip, path: join(dir, name + ".png") });
    assert.equal(await preview.locator(".instruction b").innerText(), text);
  }
  await preview.hover();
  await page.mouse.move(20, 14); // A pass over the preview runs to completion.
  await frame("Press and hold", "draw-press");
  await frame("Keep holding and drag", "draw-hold", 550);
  await frame("Release to finish", "draw-release");
  await preview.getByText("One continuous drag").waitFor();
  await choice("Create method", "Precision").click();
  await frame("Press to start", "precision-press");
  await frame("Release to set start", "precision-lift");
  await frame("Move without holding", "precision-move", 400);
  await frame("Press again", "precision-second");
  await frame("Release to finish", "precision-release");
  await preview.getByText("Two separate clicks").waitFor();
  await choice("Create method", "Draw").click();
  await page.locator(".draw.run").waitFor();
  await choice("Group create method", "Precision").click();
  await page.locator(".precision.run").waitFor();
  await choice("Group create method", "Draw").click();
  await page.locator(".draw.run").waitFor();
  await button("Show Precision").click();
  await page.locator(".precision.run").waitFor();
  assert.equal(await choice("Create method", "Draw").isChecked(), true);
  assert.equal(await choice("Group create method", "Draw").isChecked(), true);
  await preview.hover();
  await preview.getByText("Two separate clicks").waitFor();
  await page.waitForTimeout(350);
  assert.equal(await page.locator(".illustration.run").count(), 0);
  await preview.press("Enter");
  await page.locator(".precision.run").waitFor();
  console.log("Draw and Precision cues, pass through, settings changes, idle and keyboard checked");
}
