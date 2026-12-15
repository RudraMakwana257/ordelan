import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const [deps, input] = process.argv.slice(2);
assert.ok(deps, "Pass the directory containing the isolated browser tools");
const file = input
  ? resolve(input)
  : fileURLToPath(new URL("./gate-a-phone-walkthrough.html", import.meta.url));
const tool = (path) => pathToFileURL(resolve(deps, "node_modules", path)).href;
const { default: pkg } = await import(
  tool("@sparticuz/chromium/build/esm/index.js")
);
const { chromium } = await import(tool("playwright/index.mjs"));

const browser = await chromium.launch({
  executablePath: await pkg.executablePath(),
  args: pkg.args.filter((arg) => arg !== "--single-process"),
});

try {
  await checkReflow();
  await checkInspection();
  await checkPartnerReturn();
  await checkReportSafety();
  await checkExtraConflict();
} finally {
  await browser.close();
}

async function checkReflow() {
  const url = pathToFileURL(file).href;
  {
    let network = 0,
      count = 0;
    const failures = [];
    for (const width of [320, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 640 },
      });
      await context.route(/^https?:/, async (route) => {
        network++;
        await route.abort();
      });
      const page = await context.newPage();
      await page.goto(url);
      const result = await page.evaluate(() => {
        const entries = [];
        const allStates = Object.keys(steps);
        for (const fontSize of ["100%", "200%"]) {
          document.documentElement.style.fontSize = fontSize;
          const px = getComputedStyle(document.documentElement).fontSize;
          for (const lang of locales) {
            picker.value = lang;
            for (const scenario of allStates) {
              const variants =
                scenario === "catalogue"
                  ? [false, true]
                  : [scenario === "servicesHome"];
              for (const services of variants) {
                separateServices = services;
                current = scenario;
                reportReason = scenario.startsWith("report")
                  ? "incomplete"
                  : undefined;
                render();
                const doc = document.documentElement;
                const outside = Array.from(
                  document.querySelectorAll(
                    "main h1,main p,main button,main label,main legend,nav [aria-current],header label,header select,header button",
                  ),
                )
                  .filter((e) => {
                    if (e.getClientRects().length === 0) return false;
                    const b = e.getBoundingClientRect();
                    return (
                      b.left < -0.5 ||
                      b.right > innerWidth + 0.5 ||
                      e.scrollWidth > e.clientWidth + 1
                    );
                  })
                  .map((e) => [
                    e.tagName,
                    (e.innerText || e.textContent).trim().slice(0, 70),
                    e.scrollWidth,
                    e.clientWidth,
                  ]);
                const range = document.createRange();
                const cursor = document.createTreeWalker(
                  document.querySelector(".phone"),
                  NodeFilter.SHOW_TEXT,
                );
                const escapedText = [];
                while (cursor.nextNode()) {
                  const n = cursor.currentNode;
                  if (!n.nodeValue.trim() || n.parentElement.closest("select"))
                    continue;
                  range.selectNodeContents(n);
                  if (
                    Array.from(range.getClientRects()).some(
                      (b) =>
                        b.width > 0 &&
                        (b.left < -0.5 || b.right > innerWidth + 0.5),
                    )
                  )
                    escapedText.push(n.nodeValue.trim().slice(0, 70));
                }
                entries.push({
                  fontSize,
                  px,
                  lang,
                  scenario,
                  services,
                  overflow: doc.scrollWidth > innerWidth,
                  scrollWidth: doc.scrollWidth,
                  outside,
                  escapedText,
                });
              }
            }
          }
        }
        return entries;
      });
      assert(result.some((x) => x.fontSize === "200%" && x.px === "32px"));
      count += result.length;
      for (const i of result.filter(
        (j) => j.overflow || j.outside.length || j.escapedText.length,
      ))
        failures.push({ width, ...i });
      await context.close();
    }
    assert.equal(network, 0);
    assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 12)));
    console.log(`Passed ${count} layout combinations; zero HTTP requests`);
  }
}

async function checkInspection() {
  const source = readFileSync(file, "utf8");
  const data = source
    .match(/const locales = \[[^]*?\n    const screen =/)[0]
    .replace(/\n    const screen =$/, "");
  const { copy, labels, fixture } = runInNewContext(
    data + "\n({copy,labels,fixture})",
    Object.create(null),
    { timeout: 100 },
  );
  const text = (key, i) =>
    (copy[key] ?? labels[key])[i].replace(/\{(\w+)\}/g, (_, k) => fixture[k]);
  let requests = 0,
    cases = 0;
  {
    for (const width of [320, 390]) {
      const ctx = await browser.newContext({
        viewport: { width, height: 840 },
      });
      await ctx.route(/^https?:/, async (route) => {
        requests++;
        await route.abort();
      });
      const page = await ctx.newPage(),
        errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const actions = page.locator("#screen .actions button");
      const heading = page.locator("#screen h1");
      const focused = async (x) =>
        assert.equal(
          await x.evaluate((e) => e === document.activeElement),
          true,
        );
      for (const [i, locale] of [
        "en",
        "hi",
        "gu",
        "hi-Latn",
        "gu-Latn",
      ].entries()) {
        for (const path of [0, 1]) {
          await page.goto(pathToFileURL(file).href);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "200%";
          });
          await page.locator("#locale").selectOption(locale);
          await actions.nth(path).click();
          if (path === 0) await actions.first().click();
          else await page.locator("nav.tabs button").click();
          assert.equal(await heading.innerText(), text("carpenter", i));
          await page.keyboard.press("Tab");
          await focused(actions.first());
          await page.keyboard.press("Tab");
          await focused(actions.nth(1));
          await page.keyboard.press("Enter");
          assert.equal(await heading.innerText(), text("inspectionDetails", i));
          await focused(heading);
          assert.deepEqual(
            await page.locator("#screen > p").allTextContents(),
            [text("inspection", i), text("inspectionScope", i)],
          );
          await page.keyboard.press("Tab");
          await focused(actions.first());
          await page.keyboard.press("Enter");
          assert.equal(await heading.innerText(), text("carpenter", i));
          await focused(actions.nth(1));
          await page.keyboard.press("Shift+Tab");
          await focused(actions.first());
          await page.keyboard.press("Enter");
          assert.deepEqual(
            await page.locator("#screen > p").allTextContents(),
            [text("pending", i), text("fixed", i)],
          );
          await page.keyboard.press("Tab");
          await page.keyboard.press("Enter");
          assert.deepEqual(
            await page.locator("#screen > p").allTextContents(),
            [text("confirmed", i), text("fixed", i)],
          );
          await page.keyboard.press("Tab");
          await page.keyboard.press("Enter");
          assert.equal(await heading.innerText(), text("urgentSafety", i));
          await page.keyboard.press("Tab");
          await page.keyboard.press("Enter");
          await focused(actions.first());
          assert.deepEqual(errors, []);
          cases++;
        }
      }
      await ctx.close();
    }
    assert.equal(requests, 0);
    console.log(
      `Passed ${cases} inspection, booking, and Safety Help keyboard paths; zero HTTP requests`,
    );
  }
}

async function checkPartnerReturn() {
  const source = readFileSync(file, "utf8");
  const data = source
    .match(/const locales = \[[^]*?\n    const screen =/)[0]
    .replace(/\n    const screen =$/, "");
  const { copy, labels } = runInNewContext(
    data + "\n({copy,labels})",
    Object.create(null),
    { timeout: 100 },
  );
  const expected =
    copy.sampleAddress ??
    Array(5).fill(
      "Sample address: Demo Building, Test Lane. This is not a real visit address.",
    );
  let requests = 0,
    cases = 0;
  {
    for (const width of [320, 390]) {
      const ctx = await browser.newContext({
        viewport: { width, height: 840 },
      });
      await ctx.route(/^https?:/, async (route) => {
        requests++;
        await route.abort();
      });
      const page = await ctx.newPage(),
        errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const actions = page.locator("#screen .actions button");
      const heading = page.locator("#screen h1");
      async function action(index) {
        for (let i = 0; i <= index; i++) await page.keyboard.press("Tab");
        assert.equal(
          await actions
            .nth(index)
            .evaluate((e) => e === document.activeElement),
          true,
        );
        await page.keyboard.press("Enter");
      }
      for (const [i, locale] of [
        "en",
        "hi",
        "gu",
        "hi-Latn",
        "gu-Latn",
      ].entries()) {
        async function offer() {
          await page.goto(pathToFileURL(file).href);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "200%";
          });
          await page.locator("#locale").selectOption(locale);
          await actions.nth(2).click();
          await action(1);
          assert.equal(await heading.innerText(), labels.jobOffer[i]);
          assert.equal(await actions.count(), 2);
          assert.equal(
            (await page.locator("#screen").innerText()).includes(expected[i]),
            false,
          );
        }
        await offer();
        await action(1);
        assert.equal(
          await page.locator("#screen p").innerText(),
          copy.expired[i],
        );
        assert.equal(await actions.count(), 0);
        await offer();
        await action(0);
        assert.equal(
          await page.locator("#screen p").innerText(),
          copy.accepted[i],
        );
        assert.equal(
          await actions.count(),
          2,
          `accepted actions in ${locale} at ${width}`,
        );
        assert.equal(
          (await page.locator("#screen").innerText()).includes(expected[i]),
          false,
        );
        await action(0);
        assert.equal(await heading.innerText(), copy.jobDetails[i]);
        assert.equal(await page.locator("#screen p").innerText(), expected[i]);
        await action(1);
        assert.equal(await heading.innerText(), labels.urgentSafety[i]);
        await action(0);
        assert.equal(await heading.innerText(), copy.jobDetails[i]);
        assert.equal(
          await actions.nth(1).evaluate((e) => e === document.activeElement),
          true,
        );
        await page.keyboard.press("Shift+Tab");
        assert.equal(
          await actions.first().innerText(),
          copy.backToAcceptedJob[i],
        );
        assert.equal(
          await actions.first().evaluate((e) => e === document.activeElement),
          true,
        );
        await page.keyboard.press("Enter");
        assert.equal(
          await page.locator("#screen p").innerText(),
          copy.accepted[i],
        );
        assert.equal(
          await actions.first().evaluate((e) => e === document.activeElement),
          true,
        );
        await page.keyboard.press("Enter");
        assert.equal(await heading.innerText(), copy.jobDetails[i]);
        await action(0);
        assert.equal(
          await page.locator("#screen p").innerText(),
          copy.accepted[i],
        );
        assert.equal(
          await actions.first().evaluate((e) => e === document.activeElement),
          true,
        );
        assert.deepEqual(errors, []);
        cases++;
      }
      await ctx.close();
    }
    assert.equal(requests, 0);
    console.log(
      `Passed ${cases} keyboard direct return, safety detour, and expired cases; zero HTTP requests`,
    );
  }
}

async function checkReportSafety() {
  const source = readFileSync(file, "utf8");
  const data = source
    .match(/const locales = \[[^]*?\n    const screen =/)[0]
    .replace(/\n    const screen =$/, "");
  const { copy, labels, locales } = runInNewContext(
    data + "\n({copy, labels, locales})",
    Object.create(null),
    { timeout: 100 },
  );
  let requests = 0;
  let cases = 0;
  for (const width of [320, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 640 },
    });
    await context.route(/^https?:/, async (route) => {
      requests++;
      await route.abort();
    });
    const page = await context.newPage();
    const heading = page.locator("#screen h1");
    const messages = page.locator("#screen > p");
    for (const [i, locale] of locales.entries()) {
      const button = (key) =>
        page.getByRole("button", {
          name: (copy[key] ?? labels[key])[i],
          exact: true,
        });
      async function activate(key) {
        const control = button(key);
        assert.equal(
          await control.count(),
          1,
          `${key} in ${locale} at ${width}`,
        );
        await control.focus();
        await page.keyboard.press("Enter");
      }
      for (const reason of ["noShow", "incomplete"]) {
        await page.goto(pathToFileURL(file).href);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";
        });
        await page.locator("#locale").selectOption(locale);
        await activate("report");
        await activate("sendReport");
        assert.equal(await heading.innerText(), labels.report[i]);
        assert.equal(await messages.count(), 0);
        const radios = page.getByRole("radio");
        const error = page.locator("#report-reason-error");
        assert.equal(
          await error.isVisible(),
          true,
          `missing reason in ${locale} at ${width}`,
        );
        assert.equal(await error.innerText(), copy.missingReportReason[i]);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `missing reason fits in ${locale} at ${width}`,
        );
        assert.equal(
          await radios.first().evaluate((el) => el === document.activeElement),
          true,
        );
        assert.equal(
          await radios.first().getAttribute("aria-describedby"),
          "report-reason-error",
        );
        assert.equal(await radios.first().getAttribute("aria-invalid"), "true");
        const choice = page.locator(`input[value="${reason}"]`);
        await choice.focus();
        await page.keyboard.press("Space");
        assert.equal(await choice.isChecked(), true);
        assert.equal(await error.isVisible(), false);
        assert.equal(await radios.first().getAttribute("aria-invalid"), null);
        await activate("sendReport");
        assert.deepEqual(await messages.allTextContents(), [
          copy[reason][i],
          copy.offline[i],
        ]);
        await activate("reconnect");
        for (const [status, beforeSend] of [
          ["readyToRetry", true],
          ["received", false],
        ]) {
          assert.deepEqual(await messages.allTextContents(), [
            copy[reason][i],
            (copy[status] ?? labels[status])[i],
          ]);
          await activate("urgentSafety");
          assert.equal(await heading.innerText(), labels.urgentSafety[i]);
          await activate("returnToWalkthrough");
          assert.deepEqual(await messages.allTextContents(), [
            copy[reason][i],
            (copy[status] ?? labels[status])[i],
          ]);
          assert.equal(
            await button("urgentSafety").evaluate(
              (el) => el === document.activeElement,
            ),
            true,
          );
          assert.equal(await button("sendReport").count(), beforeSend ? 1 : 0);
          if (beforeSend) await activate("sendReport");
        }
        cases++;
      }
    }
    await context.close();
  }
  assert.equal(requests, 0);
  console.log(
    `Passed ${cases} report retry and receipt Safety Help keyboard paths; zero HTTP requests`,
  );
}

async function checkExtraConflict() {
  const source = readFileSync(file, "utf8");
  const data = source
    .match(/const locales = \[[^]*?\n    const screen =/)[0]
    .replace(/\n    const screen =$/, "");
  const { copy, labels, locales, fixture } = runInNewContext(
    data + "\n({copy, labels, locales, fixture})",
    Object.create(null),
    { timeout: 100 },
  );
  let requests = 0;
  let cases = 0;
  for (const width of [320, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 640 },
    });
    await context.route(/^https?:/, async (route) => {
      requests++;
      await route.abort();
    });
    try {
      const page = await context.newPage();
      const heading = page.locator("#screen h1");
      const message = page.locator("#screen > p");
      const actions = page.locator("#screen button");
      for (const [i, locale] of locales.entries()) {
        const local = (key) =>
          (copy[key] ?? labels[key])[i].replace(
            /\{(\w+)\}/g,
            (_, name) => fixture[name],
          );
        const button = (key) =>
          page.getByRole("button", { name: local(key), exact: true });
        const enterOnlyAction = async (key) => {
          assert.deepEqual(await actions.allTextContents(), [local(key)]);
          await page.keyboard.press("Tab");
          assert.equal(
            await button(key).evaluate((el) => el === document.activeElement),
            true,
            `${key} focus in ${locale} at ${width}`,
          );
          await page.keyboard.press("Enter");
        };

        await page.goto(pathToFileURL(file).href);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";
        });
        await page.locator("#locale").selectOption(locale);
        await button("extraTitle").focus();
        await page.keyboard.press("Enter");
        assert.equal(await heading.innerText(), local("extraTitle"));
        assert.equal(await message.innerText(), local("extra"));
        assert.ok((await message.innerText()).includes(fixture.proposedTotal));
        assert.ok(
          (await message.innerText()).includes(fixture.proposedMinutes),
        );
        await enterOnlyAction("checkTime");

        assert.equal(await message.innerText(), local("conflict"));
        await enterOnlyAction("askSupport");
        assert.equal(await heading.innerText(), local("support"));
        assert.equal(await message.innerText(), local("separateVisit"));
        await enterOnlyAction("returnToWalkthrough");

        assert.equal(await heading.innerText(), local("extraTitle"));
        const returned = await message.innerText();
        assert.equal(returned, local("conflict"));
        assert.ok(returned.includes(fixture.basePrice));
        assert.ok(returned.includes(fixture.baseMinutes));
        assert.ok(!returned.includes(fixture.proposedTotal));
        assert.deepEqual(await actions.allTextContents(), [
          local("askSupport"),
        ]);
        assert.equal(
          await button("askSupport").evaluate(
            (el) => el === document.activeElement,
          ),
          true,
          `support focus restored in ${locale} at ${width}`,
        );
        cases++;
      }
    } finally {
      await context.close();
    }
  }
  assert.equal(requests, 0);
  console.log(
    `Passed ${cases} extra-work conflict and support return keyboard paths; zero HTTP requests`,
  );
}
