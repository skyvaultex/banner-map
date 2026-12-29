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
      assert.equal(await filters.locator("summary").last().textContent(), "States: California");
      assert.equal(await page.locator("#ptc-alert-styles").count(), 1);
      // Independent fixtures from the board's verified /places results.
      const regions = {
        AL: 3634, AK: 3664, AZ: 3655, AR: 3618, CA: 3650, CO: 3651,
        CT: 3635, DE: 3620, DC: 3619, FL: 3621, GA: 3622, HI: 3663,
        ID: 3656, IL: 3637, IN: 3638, IA: 3636, KS: 3623, KY: 3665,
        LA: 3624, ME: 3639, MD: 3625, MA: 3666, MI: 3640, MN: 3641,
        MS: 3627, MO: 3626, MT: 3657, NE: 3642, NV: 3653, NH: 3643,
        NJ: 3644, NM: 3652, NY: 3645, NC: 3628, ND: 3658, OH: 3646,
        OK: 3629, OR: 3659, PA: 3667, RI: 3647, SC: 3630, SD: 3660,
        TN: 3631, TX: 3632, UT: 3654, VT: 3648, VA: 3668, WA: 3661,
        WV: 3633, WI: 3649, WY: 3662,
      };
      for (const [code, id] of Object.entries({ ...regions, ZZ: null })) {
        await page.evaluate(({ code }) => {
          history.replaceState(null, "", "/s/guide");
          document.body.innerHTML = `<article class="pcs-state-page" data-state="${code}"><section class="native-jobs-intro" id="${code.toLowerCase()}-jobs"></section></article>`;
          document.dispatchEvent(new Event("turbo:load"));
        }, { code });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        const card = page.locator(".ptc-state-alert");
        assert.equal(await card.count(), Number(!!id));
        if (id) {
          assert.equal(await card.locator("h2").textContent(), `Never Miss New PT or PTA Jobs In ${code}`);
          assert.equal(await card.locator("p").textContent(), "Sign up for job alerts straight to your inbox.");
          assert.equal(await card.locator("a").getAttribute("href"), `/?alert_state=${code}#section-78084`);
        }
        await page.evaluate(({ code, fixture }) => {
          history.replaceState(null, "", "/?alert_state=" + code + "#section-78084");
          document.body.innerHTML = fixture;
          document.dispatchEvent(new Event("turbo:load"));
        }, { code, fixture });
        await filters.waitFor();
        assert.deepEqual((await values())[2], id ? [`Region-${id}`] : []);
      }
      await page.evaluate((html) => {
        history.replaceState(null, "", "/?alert_state=TX#section-78084");
        document.body.innerHTML = html;
      }, fixture);
      await filters.waitFor();
      await filters.locator("summary").last().click();
      await filters.locator("button").last().click();
      await page.evaluate(() => document.dispatchEvent(new Event("turbo:load")));
      assert.deepEqual((await values())[2], []);
      await page.evaluate((html) => {
        history.replaceState(null, "", "/?alert_state=TX#section-78084");
        document.body.innerHTML = html;
      }, fixture.replace('hiddenInputs">', 'hiddenInputs"><input type="hidden" name="subscriber[preferred_place_ids][]" value="Region-3650">'));
      await filters.waitFor();
      assert.deepEqual((await values())[2], ["Region-3650"]);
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
