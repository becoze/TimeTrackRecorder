// Run with capture.mjs --only tag-tree on the disposable Library fixture.
import assert from "node:assert/strict";
import { join } from "node:path";
import { checkCountMotion, checkTagSelection, checkTagHeader } from "./tagPanel.mjs";

export async function verifyTagTree(page, dir, base) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  const tree = page.locator(".tree-card");
  const row = name => tree.locator("[data-cat-row]").filter({ has: page.getByRole("button", { name, exact: true }) });
  const grip = name => row(name).locator("[data-row-grip]");
  const arrow = name => row(name).locator(".chev");
  const guide = tree.locator(".insert-line");
  const label = guide.locator("span");
  const wait = ms => page.waitForTimeout(ms);
  const shot = name => page.screenshot({ path: join(dir, name + ".png") });
  const tag = name => row(name).locator(".tag-btn");
  const level = name => row(name).getAttribute("data-cat-depth");
  const open = async () => {
    await page.goto(base + "/library/categories");
    await tag("Work").waitFor();
    await page.evaluate(() => document.fonts.ready);
  };
  async function layout() {
    const metrics = await tree.evaluate(card => {
      const left = card.getBoundingClientRect().left;
      const mid = box => box.y + box.height / 2;
      return [...card.querySelectorAll("[data-cat-row]")].map(row => {
        const chip = row.querySelector(".cat-tag").getBoundingClientRect();
        const grip = row.querySelector("[data-row-grip]").getBoundingClientRect();
        const arrow = row.querySelector(".chev")?.getBoundingClientRect();
        return {
          height: row.getBoundingClientRect().height,
          chipX: chip.x - left,
          grip: [grip.width, grip.height, mid(grip) - mid(chip)],
          arrow: arrow && [arrow.x + arrow.width / 2 - left, arrow.width, arrow.height, mid(arrow) - mid(chip)],
        };
      });
    });
    console.log("Tag rows", JSON.stringify(metrics.slice(0, 3)));
    assert.deepEqual(metrics.slice(0, 3), [
      { height: 56, chipX: 40, grip: [32, 32, 0], arrow: [24, 32, 32, 0] },
      { height: 56, chipX: 56, grip: [32, 32, 0], arrow: [40, 32, 32, 0] },
      { height: 56, chipX: 72, grip: [32, 32, 0], arrow: undefined },
    ]);
  }
  async function drag(name, target, dx, offset) {
    const g = await grip(name).boundingBox();
    const r = await row(target).boundingBox();
    const x = g.x + g.width / 2;
    await page.mouse.move(x, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(x + dx, r.y + offset);
    await guide.waitFor();
    await wait(400);
    return x;
  }
  async function drop(cancel = false) {
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.locator(".cat-ghost").waitFor({ state: "detached" });
    await wait(420);
  }
  try {
    await open();
    await shot("tag-tree");
    await layout();
    await checkTagSelection(page, row);
    await arrow("Work").click();
    assert.equal(await arrow("Work").getAttribute("aria-expanded"), "false");
    assert.equal(await row("Work").locator("..").locator(".kids-clip").first().evaluate(el => el.clientHeight), 0);
    await arrow("Work").click();
    await drag("Home", "Work", 0, 8);
    assert.equal(await label.count(), 0);
    await shot("tag-sort");
    await drop(true);
    const x = await drag("Home", "Health", 16, 44);
    assert.equal(await label.innerText(), "Under Health");
    await shot("tag-nest");
    const y = (await row("Health").boundingBox()).y + 44;
    await page.mouse.move(x, y);
    await label.waitFor({ state: "detached" });
    await page.mouse.move(x + 16, y);
    assert.equal(await label.innerText(), "Under Health");
    await drop();
    assert.equal(await level("Home"), "1");
    await drag("Home", "Dev", 0, 44);
    assert.equal(await label.innerText(), "Under Dev");
    await drop(true);
    await drag("Home", "Work", 0, 44);
    assert.equal(await label.innerText(), "Under Work");
    await shot("tag-reparent");
    await drop();
    assert.equal(await level("Home"), "1");
    await drag("Home", "Health", 0, 44);
    assert.equal(await label.innerText(), "Under Health");
    await drop();
    await drag("Home", "Health", -16, 44);
    assert.equal(await label.innerText(), "Top level");
    await shot("tag-outdent");
    await drop();
    assert.equal(await level("Home"), "0");
    await grip("Home").press("ArrowUp");
    await wait(200);
    assert.ok((await grip("Home").boundingBox()).y < (await grip("Health").boundingBox()).y);
    await grip("Home").press("ArrowDown");
    await wait(200);
    await arrow("Work").click();
    await drag("Home", "Work", 16, 44);
    assert.equal(await label.innerText(), "Under Work");
    await drop();
    assert.equal(await arrow("Work").getAttribute("aria-expanded"), "true");
    await drag("Dev", "Health", 0, 44);
    assert.equal(await label.innerText(), "Under Health");
    await drop();
    await open();
    assert.equal(await level("Dev"), "1");
    assert.equal(await level("Rust"), "2");
    assert.equal(await row("Health").locator("..").locator("[data-cat-row]").count(), 3);
    await page.mouse.move(6, 6);
    await tree.screenshot({ path: join(dir, "tag-list.png") });
    console.log("Checked reorder, Escape, nesting, changing parent, moving out and saving a branch");
    await page.setViewportSize({ width: 832, height: 528 });
    await tag("Rust").click();
    const field = page.getByLabel("Tag name", { exact: true });
    const long = "An exceptionally long nested tag name";
    await field.fill(long);
    await field.press("Enter");
    await tag(long).waitFor();
    await tag(long).locator(".cat-tag").hover();
    await page.mouse.move(6, 6);
    const chip = await tag(long).boundingBox();
    assert.ok(chip.x + chip.width <= (await grip(long).boundingBox()).x);
    const countsFit = await row(long).locator(".counts").evaluate(el => {
      const [own, direct, total, nested] = el.children;
      const previous = [own.textContent, total.textContent];
      own.textContent = "123";
      total.textContent = " · 456";
      const fits = el.scrollWidth <= el.clientWidth && [direct, nested].every(label =>
        label.lastElementChild.offsetWidth > 0 && label.scrollWidth <= label.clientWidth + 1);
      [own.textContent, total.textContent] = previous;
      return fits;
    });
    assert.ok(countsFit, "Three-digit counts should fit on the deepest narrow row");
    assert.ok(await tree.locator(".tree-scroll").evaluate(el => el.scrollWidth <= el.clientWidth));
    await tree.screenshot({ path: join(dir, "tag-small.png") });
    await drag(long, "Work", 0, 44);
    assert.equal(await label.innerText(), "Under Work");
    const copy = await page.locator(".cat-ghost").boundingBox();
    assert.ok(copy.y > (await guide.boundingBox()).y);
    await tree.screenshot({ path: join(dir, "tag-small-drag.png") });
    await drop(true);
    await field.fill("Rust");
    await field.press("Enter");
    await tag("Rust").waitFor();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(base + "/library/templates");
    await page.locator("[data-tpl-row]", { hasText: "Code review" }).click();
    await page.locator(".template-dock .cat-add").click();
    const picker = page.locator("[data-tag-pick]");
    await picker.waitFor();
    assert.equal((await picker.locator(".lib-row").first().boundingBox()).height, 32);
    assert.equal(await picker.locator("[data-row-grip], .lib-row__stat").count(), 0);
    await shot("tag-picker");
    await page.keyboard.press("Escape");
    await page.goto(base + "/settings");
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    const reduce = page.getByRole("switch", { name: "Reduce motion" });
    if (await reduce.isChecked()) await reduce.click();
    await wait(250);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open();
    await page.locator(".shell:not([data-still])").waitFor();
    await checkCountMotion(page, row("Health"), dir);
    await checkTagHeader(page, tag("Work"), shot);
    await arrow("Work").click();
    await wait(80);
    await arrow("Work").click();
    await wait(500);
    assert.equal(await arrow("Work").getAttribute("aria-expanded"), "true");
    await drag("Home", "Health", 0, 44);
    await drop(true);
    await shot("tag-branch");
    assert.deepEqual(errors, []);
    console.log("Checked narrow layout, compact picker, reduced motion, fold reversal and cancellation with motion");
  } catch (error) {
    await shot("tag-failure");
    throw error;
  }
}
