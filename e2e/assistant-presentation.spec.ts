import {expect, test, type Page} from "@playwright/test";

import turns from "./fixtures/turns.json" with {type: "json"};
import {mockAssistant, type MockTurn} from "./support/ai-mock";

type Fixture = MockTurn & {user: string};
const fixtures = turns as unknown as Record<"recommend" | "compare" | "spec_lookup" | "legacy", Fixture>;

/** Same-currency canonical text the server keeps in `answer` (evaluator reads it); the UI must not repeat it. */
const CANONICAL_PRICE = /\d{1,3}(,\d{3}){1,3} VND/;

async function open(page: Page, scripted: MockTurn[]) {
  await mockAssistant(page, scripted);
  const hydrated = page.waitForResponse((response) => response.url().includes("/api/ai/models"));
  await page.goto("/vi/assistant");
  await hydrated;
}

async function ask(page: Page, message: string) {
  const box = page.locator("textarea");
  await box.fill(message);
  await box.press("Enter");
}

const log = (page: Page) => page.getByRole("log");
const cards = (page: Page) => page.locator("[data-product-card]");

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
}

test("a comparison shows the narrative once with cards and table, not the canonical product list", async ({page}, info) => {
  const fixture = fixtures.compare;
  await open(page, [fixture]);
  await ask(page, fixture.user);
  await expect(cards(page)).toHaveCount(fixture.products!.length);

  const text = await log(page).innerText();
  expect(text).not.toContain("\\n");
  expect(text).not.toMatch(CANONICAL_PRICE);
  expect(text).not.toContain("· Còn hàng");
  for (const card of await cards(page).all()) await expect(card).toContainText("Còn hàng");
  // Category-defined labels with units, not humanized raw keys.
  await expect(cards(page).first()).toContainText("Dung lượng VRAM");
  await expect(cards(page).first()).toContainText("16 GB");
  // The comparison table carries price and availability rows.
  const table = page.getByRole("table").filter({hasText: "Tình trạng"});
  await expect(table).toContainText("Giá");
  await expect(table).toContainText("Dung lượng VRAM");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({path: info.outputPath("compare.png"), fullPage: true});
});

test("a spec lookup keeps the asked fields, without repeating price or stock the cards show", async ({page}, info) => {
  const fixture = fixtures.spec_lookup;
  await open(page, [fixture]);
  await ask(page, fixture.user);
  await expect(cards(page)).toHaveCount(fixture.products!.length);

  const text = await log(page).innerText();
  expect(text).toContain("socket: AM5");
  expect(text).toContain("chipset: B650");
  expect(text).not.toMatch(CANONICAL_PRICE);
  expect(text).not.toMatch(/\b[a-z]+_[a-z_]+\b/); // no snake_case keys such as ram_type
  await expectNoHorizontalOverflow(page);
  await page.screenshot({path: info.outputPath("spec-lookup.png"), fullPage: true});
});

test("a recommendation renders its narrative and one card per product, with working product links", async ({page}, info) => {
  const fixture = fixtures.recommend;
  await open(page, [fixture]);
  await ask(page, fixture.user);
  await expect(cards(page)).toHaveCount(fixture.products!.length);
  await expect(log(page)).toContainText("Tai nghe");
  const link = page.locator("[data-product-card] a[href*='/products/e2e-']").first();
  await expect(link).toHaveAttribute("target", "_blank");
  expect(await link.getAttribute("href")).toMatch(/^\/vi\/products\/e2e-/);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({path: info.outputPath("recommend.png"), fullPage: true});
});

test("a legacy response without presentation still shows the full answer", async ({page}) => {
  const fixture = fixtures.legacy;
  await open(page, [fixture]);
  await ask(page, fixture.user);
  await expect(cards(page)).toHaveCount(fixture.products!.length);
  await expect(log(page)).toContainText(fixture.answer.split("\n")[0].slice(0, 40));
});

test("the prompt is shown at once and the answer follows without leaving a blank state", async ({page}) => {
  const fixture = {...fixtures.recommend, delayMs: 1200};
  await open(page, [fixture]);
  await ask(page, fixture.user);
  await expect(log(page)).toContainText(fixture.user);
  await expect(cards(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(fixture.products!.length);
  await expect(log(page)).toContainText("Tai nghe");
});

test("reloading restores the same narrative and cards the live turn showed", async ({page}) => {
  const fixture = fixtures.spec_lookup;
  await open(page, [fixture]);
  await ask(page, fixture.user);
  await expect(cards(page)).toHaveCount(fixture.products!.length);
  const live = await log(page).innerText();

  const hydrated = page.waitForResponse((response) => response.url().includes("/api/ai/models"));
  await page.reload();
  await hydrated;
  await expect(cards(page)).toHaveCount(fixture.products!.length);
  const restored = await log(page).innerText();
  expect(restored.replace(/\s+/g, " ")).toBe(live.replace(/\s+/g, " "));
});

test("a failed run shows a retryable error in the assistant bubble, never an empty one", async ({page}) => {
  await open(page, [{answer: "", failWith: "REACT_VALIDATION_EXHAUSTED"}]);
  await ask(page, "Tìm cho mình card đồ họa RTX 9999 Ultra giá dưới 5 triệu");
  const alert = log(page).getByRole("alert");
  await expect(alert).toContainText("Chưa thể hoàn tất câu trả lời");
  await expect(alert.getByRole("button", {name: "Thử lại"})).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
});
