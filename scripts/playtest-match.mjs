// Plays one whole match on a running copy of the site, as two people would: two
// browser profiles that share nothing, the second one a phone that opens the invite.
//
//   node scripts/playtest-match.mjs https://duel.etherplay.io [folder for screenshots]
//   LATER=1 node scripts/playtest-match.mjs ...          they agree on a time first
//   PHONE=webkit node scripts/playtest-match.mjs ...     the phone runs Safari's engine
//
// It fails on a page error or a step that does not come, and prints how long each
// action took, from the click to the board that shows it.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const require = createRequire(new URL("../web/package.json", import.meta.url));
const { chromium, webkit, devices } = require("playwright");

const site = (process.argv[2] ?? "https://duel.etherplay.io").replace(
  /\/$/,
  "",
);
const shots = process.argv[3] ?? "/tmp/duel-playtest";
mkdirSync(shots, { recursive: true });
const LONG = { timeout: 120_000 };
const problems = [];

const browser = await chromium.launch();
const iphone = process.env.PHONE === "webkit";
const phones = iphone ? await webkit.launch() : browser;
async function person(name, options, on = browser) {
  const page = await (await on.newContext(options)).newPage();
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error")
      problems.push(`${name} console: ${m.text()}`.slice(0, 300));
  });
  console.log(name, on.browserType().name());
  return { name, page };
}
// The page comes prerendered: a click before the app has started is lost.
const open = async (p, url) => {
  await p.page.goto(url);
  await p.page.waitForFunction(() => "context" in globalThis, null, LONG);
  await p.page.waitForTimeout(500);
};
const room = (p, n) => p.page.locator(`svg g[data-room="${n}"]`);
const button = (p, name) => p.page.getByRole("button", { name, exact: true });
const shot = async (p, what) => {
  const wide = await p.page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  if (wide > 0) problems.push(`${p.name} ${what}: ${wide}px too wide`);
  await p.page.screenshot({ path: `${shots}/${what}-${p.name}.png` });
};

/** Clicks, and follows the action's own line until the action is over. */
async function act(p, what, click) {
  const start = Date.now();
  const steps = {};
  let last, since;
  await click();
  const line = p.page.getByTestId("activity");
  await line.first().waitFor({ timeout: 10_000 });
  for (;;) {
    const text = (await line.count())
      ? await line
          .first()
          .textContent({ timeout: 100 })
          .catch(() => "")
      : "";
    const now = Date.now();
    const step = /failed|refused/.test(text)
      ? "failed"
      : /ready/i.test(text)
        ? "ready"
        : /proving/i.test(text)
          ? "prove"
          : /sending/i.test(text)
            ? "send"
            : /almost/i.test(text)
              ? "confirm"
              : "over";
    if (step !== last) {
      if (last) steps[last] = (steps[last] ?? 0) + now - since;
      last = step;
      since = now;
    }
    if (step === "failed") throw new Error(`${p.name} ${what}: ${text}`);
    if (step === "over") break;
    if (now - start > 180_000)
      throw new Error(`${p.name} ${what}: stuck at ${text}`);
    await p.page.waitForTimeout(40);
  }
  console.log(
    `${p.name.padEnd(8)}${what.padEnd(10)}${((Date.now() - start) / 1000).toFixed(1)}s  ` +
      Object.entries(steps)
        .map(([k, ms]) => `${k} ${(ms / 1000).toFixed(1)}`)
        .join(", "),
  );
}

let a, b;
try {
  a = await person("desktop", {
    viewport: { width: 1280, height: 800 },
    timezoneId: "Europe/London",
    locale: "en-GB",
  });
  b = await person(
    "phone",
    iphone
      ? { timezoneId: "Europe/Paris", locale: "en-GB", ...devices["iPhone 13"] }
      : {
          timezoneId: "Europe/Paris",
          locale: "en-GB",
          ...devices["Pixel 7"],
          viewport: { width: 360, height: 740 },
        },
    phones,
  );

  await open(a, `${site}/duel/`);
  await button(a, "Tap a room to hide in").waitFor(LONG);
  await shot(a, "1-lobby");
  const later = !!process.env.LATER;
  if (later) {
    await button(a, "Pick times").click();
    await shot(a, "1-offer");
    await act(a, "offer", () => button(a, "Get the link").click());
  } else {
    await room(a, 5).click();
    await act(a, "create", () => button(a, "Hide in the Galley").click());
  }
  const link = (await a.page.getByTestId("invite").textContent(LONG)).trim();
  console.log("invite", link);
  await shot(a, "2-invite");

  await open(b, link);
  if (later) {
    // seven in the evening in London is eight in Paris
    const time = b.page.getByRole("button", { name: /20:30$/ }).nth(1);
    await time.waitFor(LONG);
    await time.click();
    await shot(b, "2-times");
    await act(b, "accept", () =>
      b.page.getByRole("button", { name: /^Play .* at 20:30$/ }).click(),
    );
    await b.page
      .getByTestId("agreed")
      .filter({ hasText: "20:30" })
      .waitFor(LONG);
    await a.page
      .getByTestId("agreed")
      .filter({ hasText: "19:30" })
      .waitFor(LONG);
    await shot(b, "2-agreed");
    await shot(a, "2-agreed");
    // a closed page changes nothing
    await open(b, link);
    await room(b, 7).click();
    await act(b, "hide", () => button(b, "Hide in the Cargo Hold").click());
    await shot(b, "2-hidden");
    await room(a, 5).click();
    await act(a, "hide", () => button(a, "Hide in the Galley").click());
  } else {
    await button(b, "Tap a room to hide in").waitFor(LONG);
    await shot(b, "2-invited");
    await room(b, 7).click();
    await act(b, "join", () => button(b, "Hide in the Cargo Hold").click());
  }
  const status = (p, text) =>
    p.page.getByTestId("status").filter({ hasText: text }).waitFor(LONG);
  const news = (p, text) =>
    p.page.getByTestId("news").filter({ hasText: text }).waitFor(LONG);

  // Whoever starts shoots the other, who sets a trap and listens, and is shot
  // again. What leaves no choice (hit or miss) is answered by the page itself.
  const mine = (p) => p.page.getByText("Your turn").isVisible();
  let first;
  while (!first) {
    first = (await mine(a)) ? a : (await mine(b)) ? b : undefined;
    await a.page.waitForTimeout(200);
  }
  const [p, q, target] = first === a ? [a, b, 7] : [b, a, 5];
  await shot(p, "3-turn");
  const shoot = async (last = false) => {
    await status(p, "Your turn");
    await room(p, target).click();
    await shot(p, "4-shoot");
    await act(p, "shoot", () =>
      button(p, `Shoot the ${target === 7 ? "Cargo Hold" : "Galley"}`).click(),
    );
    const start = Date.now();
    if (last) await status(p, "You won");
    else {
      await news(p, "Hit!");
      await news(q, "You are hit!");
    }
    console.log(
      `        answered  ${((Date.now() - start) / 1000).toFixed(1)}s`,
    );
  };
  await shoot();
  await status(p, "They saw you");
  await shot(p, "5-escape");
  await act(p, "move", () => room(p, 6).click());

  await status(q, "Your turn");
  // in the middle of a match, a reload goes on with it
  await open(q, link);
  await status(q, "Your turn");
  await shot(q, "6-hit");
  await act(q, "trap", () => button(q, "Set a trap").click());
  await act(q, "listen", () => button(q, "Listen").click());
  await status(p, "They listen");
  await shot(p, "7-name");
  await act(p, "answer", () =>
    p.page.locator('svg g[data-kind="reveal"]').first().click(),
  );
  await news(q, "They are next to");
  await shot(q, "8-heard");

  await shoot(true);
  await status(p, "You won");
  await status(q, "You lost");
  await shot(p, "9-won");
  console.log(`${p.name} won.`);
} catch (error) {
  problems.push(String(error).slice(0, 600));
  for (const p of [a, b])
    if (p)
      await p.page
        .screenshot({ path: `${shots}/failed-${p.name}.png`, fullPage: true })
        .catch(() => {});
} finally {
  if (iphone) await phones.close();
  await browser.close();
}
console.log(
  problems.length
    ? `PROBLEMS\n${[...new Set(problems)].join("\n")}`
    : "no page error",
);
process.exit(problems.length ? 1 : 0);
