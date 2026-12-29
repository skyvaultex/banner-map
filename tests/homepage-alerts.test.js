const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const source = readFileSync("jobboardly-global.js", "utf8");
const home = "https://www.ptcompactstates.com/";
const script = "https://banner-map.vercel.app/jobboardly-global.js";
const categories = [
  19859, 19860, 19895, 19896, 19897, 19898, 19899, 19900, 19901, 19902, 19903,
  19949, 19950, 19951, 19974, 19975, 19976,
];
function checklist(key, ids) {
  const name = `subscriber[preferred_${key}_ids][]`;
  return `<div data-controller="email-capture-checklist">${ids.map((id) => `<label><input type="checkbox" checked name="${name}" value="${id}">${id}</label><input type="hidden" name="${name}" value="${id}">`).join("")}</div>`;
}
const fixture = `<section id="section-78084"><form data-controller="subscribers" action="/subscribers" method="post">
<input type="email" name="subscriber[email]"><input type="hidden" name="subscriber[_botpoison]">
<div data-subscribers-target="options"><input type="hidden" name="subscriber[receives_summary_frequency]" value="weekly">
<input type="hidden" name="subscriber[receives_summary_email]" value="1"><input type="hidden" name="subscriber[receives_job_post_email]" value="0">
<div>${checklist("category", categories)}${checklist("arrangement", [20266, 20267, 20268, 20269, 20270, 20271, 20272, 20273])}
<div data-controller="place-multi-select"><div data-place-multi-select-target="hiddenInputs"></div></div></div></div></form></section>`;

for (const live of [false, true]) {
  test(
    `homepage alert filters (${live ? "live DOM, local assets" : "fixture"})`,
    {
      skip: !process.env.PTC_BROWSER || (live && !process.env.PTC_LIVE),
      timeout: 45000,
    },
    async (t) => {
      const { chromium } = require("playwright-core");
      const browser = await chromium.launch({
        executablePath: process.env.PTC_BROWSER,
      });
      t.after(() => browser.close());
      const page = await browser.newPage({
        serviceWorkers: "block",
        viewport: { width: 375, height: 812 },
      });
      page.setDefaultTimeout(7000);
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (route.request().method() === "POST") return route.abort();
        if (url.startsWith(script))
          return route.fulfill({
            body: source,
            contentType: "text/javascript",
            headers: { "Access-Control-Allow-Origin": "*" },
          });
        if (url.endsWith("/homepage-alerts.css"))
          return route.fulfill({ path: "homepage-alerts.css" });
        if (live) return route.continue();
        if (url === home)
          return route.fulfill({ body: fixture, contentType: "text/html" });
        return route.abort();
      });
      await page.goto(home, { waitUntil: "domcontentloaded", timeout: 25000 });
      if (!live)
        await page.evaluate((url) => import(url).then(() => {}), script);
      const form = page.locator("#section-78084 form");
      const filters = form.locator(".ptc-alerts");
      await filters.waitFor({ state: "attached" });
      await form.locator("input[type=email]").fill("test@example.com");
      await filters.waitFor();
      await page.waitForFunction(
        () =>
          getComputedStyle(document.querySelector(".ptc-alerts")).display ===
          "grid",
      );
      const values = () =>
        form.evaluate((f) => {
          const data = new FormData(f);
          return [
            ...["category", "arrangement", "place"].map((key) =>
              data.getAll(`subscriber[preferred_${key}_ids][]`),
            ),
            ...[
              "receives_summary_frequency",
              "receives_summary_email",
              "receives_job_post_email",
              "_botpoison",
            ].map((key) => data.getAll(`subscriber[${key}]`)),
          ];
        });
      assert.deepEqual(await values(), [
        categories.filter((id) => id !== 19897).map(String),
        ["20266", "20267", "20268"],
        [],
        ["weekly"],
        ["1"],
        ["0"],
        [""],
      ]);
      assert.equal(await filters.locator("input[name*=place_ids]").count(), 51);
      for (const [i, ids] of [
        ["19859", "19895"],
        ["20266", "20268"],
        ["Region-3650", "Region-3632"],
      ].entries()) {
        const group = filters.locator("details").nth(i);
        await group.locator("summary").click();
        if (i !== 2) await group.locator("button").click();
        for (const id of ids)
          await group.locator(`input[value="${id}"]`).check();
        assert.match(await group.locator("summary").textContent(), /\(2\)/);
        await group.locator("summary").click();
      }
      assert.deepEqual((await values()).slice(0, 3), [
        ["19859", "19895"],
        ["20266", "20268"],
        ["Region-3650", "Region-3632"],
      ]);
      if (live) return;
      await page.evaluate(async (url) => {
        await import(url + "?repeat");
        const section = document.querySelector("section");
        section.replaceWith(section.cloneNode(true));
        document.dispatchEvent(new Event("turbo:load"));
      }, script);
      await filters.locator("summary").last().click();
      await filters.locator('input[value="Region-3632"]').uncheck();
      assert.match(
        await filters.locator("summary").last().textContent(),
        /\(1\)/,
      );
      assert.equal(await page.locator("#ptc-alert-styles").count(), 1);
      for (const html of [
        fixture.replace("19859", "99999"),
        fixture.replace(
          'hiddenInputs">',
          'hiddenInputs"><input type="hidden" name="subscriber[preferred_place_ids][]" value="City-1">',
        ),
        fixture,
      ]) {
        await page.evaluate(async (markup) => {
          document.body.innerHTML = markup;
          document.dispatchEvent(new Event("turbo:frame-load"));
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
        }, html);
        assert.equal(await filters.count(), Number(html === fixture));
        assert.equal(
          await form.locator('[data-controller="place-multi-select"]').count(),
          Number(html !== fixture),
        );
      }
    },
  );
}
