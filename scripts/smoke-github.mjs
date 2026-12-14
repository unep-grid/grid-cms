import assert from "node:assert/strict";
import { chromium } from "playwright";

const cms = "http://localhost:8080";
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(cms);
  await page.getByRole("link", { name: "Continue with GitHub" }).waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /GitLab/);
  const start = await page.request.get(cms + "/auth/login", {
    maxRedirects: 0,
  });
  const url = new URL(start.headers().location);
  assert.equal(
    url.origin + url.pathname,
    "https://github.com/login/oauth/authorize",
  );
  assert.equal(url.searchParams.get("redirect_uri"), cms + "/auth/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(url.searchParams.get("state"));
  assert.ok(!url.searchParams.has("client_secret"));
  await page.goto(cms + "/auth/callback?code=amartin&state=invalid");
  await page.getByRole("alert").waitFor();
  assert.equal((await page.request.get(cms + "/api/me")).status(), 401);
  assert.ok(
    !(await page.context().cookies()).some(
      (c) => c.name === "gridcms_session" || c.name === "gridcms_github",
    ),
  );
  console.log("GitHub sign-in page, OAuth redirect and invalid state passed.");
} finally {
  await browser.close();
}
