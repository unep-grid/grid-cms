import assert from "node:assert/strict";
import { chromium } from "playwright";

const cms = "http://localhost:8080";
const site = "http://localhost:8081";
const url = cms + "/content/news/el-nino-2025";
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL,
  args: ["--enable-unsafe-swiftshader"],
});
const errors = [];
async function login(user) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    httpCredentials: {
      username: "gridcms",
      password: process.env.STAGING_PASSWORD,
      origin: cms,
    },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.text().includes("Unknown widget")) {
      errors.push(m.text());
    }
  });
  await page.goto(cms);
  await page.click('a[href="/auth/login"]');
  await page.locator("a.user").filter({ hasText: user }).click();
  await page.getByText("Dashboard", { exact: true }).first().waitFor();
  await page.goto(url);
  await page.locator("#title").waitFor();
  return page;
}
try {
  assert.equal((await fetch(cms)).status, 401);
  assert.equal((await fetch(site + "/api/me")).status, 404);
  const alice = await login("Alice");
  const leo = await login("Léo");
  await leo.fill("#title", "Léo draft");
  await alice.fill("#title", "Staging test");
  await alice
    .frameLocator("iframe")
    .getByText("Staging test", { exact: true })
    .first()
    .waitFor();
  async function publish(page, status) {
    const response = page.waitForResponse(
      (r) => r.url() === cms + "/api/commit",
    );
    await page.getByRole("button", { name: "Save & publish" }).click();
    assert.equal((await response).status(), status);
  }
  await publish(alice, 200);
  await publish(leo, 409);
  await leo.getByRole("dialog").waitFor();
  await alice.setViewportSize({ width: 390, height: 844 });
  await alice.reload();
  await alice.locator("#title").waitFor();
  assert.equal(await alice.inputValue("#title"), "Staging test");
  assert.equal(
    await alice.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  const published = site + "/en/news/el-nino-returns/";
  await alice.goto(published);
  await alice.locator("h1").filter({ hasText: "Staging test" }).waitFor();
  await alice.setViewportSize({ width: 1440, height: 900 });
  await alice.goto(cms + "/stories/2026-11-planet");
  await alice
    .frameLocator("iframe")
    .locator(".zs-logos img")
    .first()
    .waitFor({ state: "attached" });
  await alice.goto(site + "/fr/");
  await alice.locator(".zs-logos img").first().waitFor({ state: "attached" });
  await alice.waitForFunction(() =>
    [...document.querySelectorAll(".zs-logos img")].every(
      (i) => i.naturalWidth > 0,
    ),
  );
  const upload = await alice.request.post(cms + "/api/media", {
    headers: { "X-GridCMS": "1" },
    multipart: {
      file: {
        name: "example.png",
        mimeType: "image/png",
        buffer: await alice.screenshot(),
      },
    },
  });
  assert.equal(upload.status(), 200);
  const image = await upload.json();
  assert.equal(image.type, "image/webp");
  assert.ok(image.variants.length > 0);
  const response = await fetch(site + image.src);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.deepEqual(errors, []);
  console.log(
    "Staging login, preview, publication, conflict, mobile layout, stories and media passed.",
  );
} finally {
  await browser.close();
}
