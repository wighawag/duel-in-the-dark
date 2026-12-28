// Plays one whole match on a running copy of the site, as two people would: two
// browser profiles that share nothing, the second one a phone that opens the invite.
//
//   node scripts/playtest-match.mjs https://duel.etherplay.io [folder for screenshots]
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
const says = (p, text) => p.page.getByText(text).first().waitFor(LONG);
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
          .textContent()
          .catch(() => "")
      : "";
    const now = Date.now();
    const step = /failed|refused/.test(text)
      ? "failed"
      : /ready/.test(text)
        ? "ready"
        : /proving/i.test(text)
          ? "prove"
          : /sending/.test(text)
            ? "send"
            : /almost/.test(text)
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
  a = await person("desktop", { viewport: { width: 1280, height: 800 } });
  b = await person(
    "phone",
    iphone
      ? devices["iPhone 13"]
      : { ...devices["Pixel 7"], viewport: { width: 360, height: 740 } },
    phones,
  );

  await open(a, `${site}/duel/`);
  await button(a, "Create, starting in the Cryo Bay").waitFor(LONG);
  await shot(a, "1-lobby");
  await room(a, 5).click();
  await act(a, "create", () =>
    button(a, "Create, starting in the Galley").click(),
  );
  const link = (await a.page.getByTestId("invite").textContent(LONG)).trim();
  console.log("invite", link);
  await shot(a, "2-invite");

  await open(b, link);
  await button(b, "Join, starting in the Cryo Bay").waitFor(LONG);
  await shot(b, "2-invited");
  await room(b, 7).click();
  await act(b, "join", () =>
    button(b, "Join, starting in the Cargo Hold").click(),
  );
  await says(a, "You are in the Galley");
  await says(b, "You are in the Cargo Hold");

  // Whoever starts shoots the other, who listens and sets a trap, and is shot again.
  const mine = (p) =>
    p.page.getByText(/Your turn: 2 action points/).isVisible();
  let first;
  while (!first) {
    first = (await mine(a)) ? a : (await mine(b)) ? b : undefined;
    await a.page.waitForTimeout(200);
  }
  const [p, q, target] = first === a ? [a, b, 7] : [b, a, 5];
  const shoot = async () => {
    await says(p, /Your turn: 2 action points/);
    await button(p, "Shoot").click();
    await shot(p, "3-shoot");
    await act(p, "shoot", () => room(p, target).click());
    const answer = button(q, "Answer (proven, truthfully)");
    await answer.waitFor(LONG);
    await shot(q, "4-answer");
    await act(q, "answer", () => answer.click());
  };
  await shoot();
  await says(p, /move out of the room/);
  await act(p, "move", () => room(p, 6).click());

  await says(q, /Your turn: 2 action points/);
  // in the middle of a match, a reload goes on with it
  await open(q, link);
  await says(q, /Your turn: 2 action points/);
  await act(q, "trap", () => button(q, "Set a trap").click());
  await act(q, "listen", () => button(q, "Listen").click());
  await says(p, /Click the room you name/);
  await act(p, "answer", () =>
    p.page.locator('svg g[data-kind="reveal"]').first().click(),
  );

  await shoot();
  await says(p, "You won: two hits.");
  await says(q, "You lost: two hits.");
  await shot(p, "5-won");
  await shot(q, "5-lost");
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
