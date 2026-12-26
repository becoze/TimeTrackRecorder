// Exercised by capture.mjs --only tag-tree, before and after the tree moves.
import assert from "node:assert/strict";
import { join } from "node:path";

const middle = r => r.x + r.width / 2;
const visibleText = row => row.locator(".counts > span").evaluateAll(parts =>
  parts.filter(el => getComputedStyle(el).opacity === "1").map(el => el.innerText).join(""));

async function checkCentre(page) {
  const panel = await page.locator(".panel-layer .panel").boundingBox();
  const button = await page.locator(".panel-layer .used").boundingBox();
  assert.ok(Math.abs(middle(button) - middle(panel)) < 1);
  return { x: middle(button), y: button.y };
}

export async function checkTagSelection(page, row) {
  const work = row("Work");
  const box = await work.boundingBox();
  const field = page.getByLabel("Tag name", { exact: true });
  const used = page.locator(".panel-layer .used");
  await page.mouse.move(2, 2);
  assert.equal(await visibleText(work), "2 · 2");
  const x = box.x + box.width - 48;
  await page.mouse.move(x, box.y + 16);
  assert.equal(await visibleText(work), "2 on tag · 2 with nested");
  assert.equal(await work.locator(".counts").evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  await page.mouse.click(x, box.y + 16);
  await page.mouse.move(2, 2);
  assert.equal(await field.inputValue(), "Work");
  assert.equal(await visibleText(work), "2 on tag · 2 with nested");
  const closed = await checkCentre(page);
  await used.click();
  const open = await checkCentre(page);
  assert.ok(open.y < closed.y);
  assert.equal(await page.locator(".hero").evaluate(el => el.getAnimations({ subtree: true }).length), 0);
  const filter = await page.locator("[data-filter-toggle]").boundingBox();
  assert.ok(filter.x > open.x && Math.abs(filter.y - open.y) < 1);
  await used.click();
  await row("Health").locator("[data-row-grip]").click();
  await work.locator(".chev").click();
  assert.equal(await field.inputValue(), "Work");
  await work.locator(".chev").click();
  await page.mouse.click(box.x + 46, box.y + 46);
  await field.waitFor({ state: "hidden" });
  const nested = await row("Rust").boundingBox();
  await page.mouse.click(box.x + 4, nested.y + 48);
  assert.equal(await field.inputValue(), "Rust");
  await page.mouse.click(nested.x + nested.width - 6, nested.y + 52);
  await field.waitFor({ state: "hidden" });
  await page.mouse.move(2, 2);
  await work.locator("[data-row-grip]").press("Shift+Tab");
  assert.ok(await work.locator(".tag-btn").evaluate(el => el === document.activeElement));
  assert.equal(await visibleText(work), "2 on tag · 2 with nested");
  await page.keyboard.press("Enter");
  assert.equal(await field.inputValue(), "Work");
  await page.keyboard.press("Enter");
  await field.waitFor({ state: "hidden" });
  console.log("Full rows, labelled counts, controls, keyboard and reduced motion passed", { closed, open });
}

export async function checkCountMotion(page, row, dir) {
  const counts = row.locator(".counts");
  const read = () => counts.evaluate(el => {
    const [first, label, second, last] = el.children;
    const box = node => node.getBoundingClientRect();
    const opacity = node => Number(getComputedStyle(node).opacity);
    return {
      first: box(first).x, second: box(second).x, top: box(first).y,
      numbers: [el, first, second].map(opacity), words: [label, last].map(opacity),
    };
  });
  const pause = (progress = 0.15) => counts.evaluate((el, fraction) => {
    for (const motion of el.getAnimations({ subtree: true })) {
      motion.pause();
      motion.currentTime = motion.effect.getTiming().duration * fraction;
    }
  }, progress);
  const finish = () => counts.evaluate(el => el.getAnimations({ subtree: true }).forEach(a => a.finish()));
  const save = name => row.screenshot({ path: join(dir, "counts-" + name + ".png") });
  await page.mouse.move(2, 2);
  await finish();
  const closed = await read();
  await save("compact");
  await row.hover();
  await pause();
  const opening = await read();
  await save("opening");
  await finish();
  const open = await read();
  await save("open");
  await page.mouse.move(2, 2);
  await pause();
  const closing = await read();
  await save("closing");
  await finish();
  assert.deepEqual(await read(), closed);
  assert.deepEqual(closed.words, [0, 0]);
  assert.deepEqual(open.words, [1, 1]);
  for (const pose of [closed, opening, open, closing]) {
    assert.equal(pose.first, closed.first);
    assert.equal(pose.top, closed.top);
    assert.deepEqual(pose.numbers, [1, 1, 1]);
  }
  for (const step of [opening, closing]) {
    assert.ok(step.second > closed.second && step.second < open.second);
    assert.ok(step.words.every(n => n > 0 && n < 1));
  }
  await row.hover();
  await pause();
  await page.mouse.move(2, 2);
  await pause(0);
  const reversed = await read();
  assert.ok(Math.abs(reversed.second - opening.second) < 1, "Reversing the hover should keep the current position");
  assert.deepEqual(reversed.numbers, [1, 1, 1]);
  await finish();
  assert.deepEqual(await read(), closed);
  console.log("Tag counts stayed visible", { closed, opening, open, closing });
}

export async function checkTagHeader(page, tag, shot) {
  await tag.click();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(180);
  await shot("tag-closed");
  const used = page.locator(".panel-layer .used");
  const name = page.locator(".tag-name");
  const actions = page.locator(".tag-actions");
  const start = await name.boundingBox();
  const closed = await checkCentre(page);
  // Pause the actual WebView animations between layouts, then reverse without settling.
  await used.evaluate(el => el.click());
  const count = await page.locator(".panel-layer").evaluate(el => {
    const moves = el.getAnimations({ subtree: true }).filter(a => a.constructor === Animation);
    for (const a of moves) {
      a.pause();
      a.currentTime = 60;
    }
    return moves.length;
  });
  assert.equal(count, 4);
  const mid = await name.boundingBox();
  const tools = await actions.boundingBox();
  assert.ok(mid.x < start.x && mid.y < start.y && mid.width < start.width);
  assert.ok(mid.y + mid.height <= tools.y || mid.x + mid.width <= tools.x);
  const moving = await checkCentre(page);
  assert.ok(moving.y < closed.y);
  await shot("tag-moving");
  await used.evaluate(el => el.click());
  await page.waitForTimeout(400);
  assert.deepEqual(await name.boundingBox(), start);
  assert.deepEqual(await checkCentre(page), closed);
  await used.click();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(450);
  const end = await name.boundingBox();
  const open = await checkCentre(page);
  assert.ok(end.width < mid.width && end.y < mid.y && open.y < moving.y);
  await shot("tag-open");
  await used.click();
  await page.waitForTimeout(350);
  await tag.click();
  console.log("Tag and Activities travelled and reversed", { start, mid, end, closed, moving, open });
}
