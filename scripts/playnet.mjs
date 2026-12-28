// What the playtest needs on playnet (chain 7529638, whose money is worth nothing),
// one step at a time. The page itself is built by Cloudflare from a push (sites.json).
//
//   node scripts/playnet.mjs contracts   deploys the game's contracts
//   node scripts/playnet.mjs faucet      funds the players' faucet and deploys it
//
// Keys stay in two files outside the repo, and nothing here ever shows one:
// PLAYNET_ENV holds FUND_KEY (Roar & Riposte's file), the chain's money: only read;
// DUEL_PLAYNET_ENV holds the faucet's own key, made here on first use.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const fundFile =
  process.env.PLAYNET_ENV ??
  join(homedir(), "dev/worktrees/gojiras-riposte/playnet.env.local");
const ownFile =
  process.env.DUEL_PLAYNET_ENV ??
  join(homedir(), ".config/duel-in-the-dark/playnet.env.local");

function read(file, name) {
  if (!existsSync(file)) return undefined;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*"?([^"\s]+)"?\s*$/.exec(line);
    if (m?.[1] === name) return m[2];
  }
}
function fundKey() {
  const key = read(fundFile, "FUND_KEY");
  if (!key) throw new Error(`FUND_KEY is not in ${fundFile}`);
  return key;
}
const run = (folder, command, args, options = {}) =>
  execFileSync(command, args, {
    cwd: join(root, folder),
    encoding: "utf8",
    stdio: ["ignore", "inherit", "inherit"],
    ...options,
  });

function contracts() {
  run("contracts", "pnpm", ["run", "deploy", "playnet", "--skip-prompts"], {
    env: { ...process.env, FUND_KEY: fundKey() },
  });
}

async function fundedFaucetKey() {
  const require = createRequire(join(root, "contracts/package.json"));
  const viem = require("viem");
  const { generatePrivateKey, privateKeyToAccount } = require("viem/accounts");
  if (!read(ownFile, "FAUCET_PRIVATE_KEY")) {
    mkdirSync(dirname(ownFile), { recursive: true, mode: 0o700 });
    writeFileSync(ownFile, `FAUCET_PRIVATE_KEY=${generatePrivateKey()}\n`, {
      mode: 0o600,
      flag: "wx",
    });
  }
  const key = read(ownFile, "FAUCET_PRIVATE_KEY");
  const { address } = privateKeyToAccount(key);
  const transport = viem.http("https://playnet.etherplay.io");
  const client = viem.createPublicClient({ transport });
  const wants = viem.parseEther("10");
  const has = await client.getBalance({ address });
  if (has < wants / 2n) {
    const hash = await viem
      .createWalletClient({
        transport,
        account: privateKeyToAccount(fundKey()),
      })
      .sendTransaction({ to: address, value: wants - has, chain: null });
    await client.waitForTransactionReceipt({ hash });
  }
  console.log(
    `the faucet, ${address}, holds ${viem.formatEther(await client.getBalance({ address }))}`,
  );
  return key;
}

async function faucet() {
  const key = await fundedFaucetKey();
  const name = "duel-in-the-dark-faucet";
  const wrangler = (args, options) =>
    run("faucet", "pnpm", ["exec", "wrangler", ...args], options);
  // its database, on first use
  const toml = join(root, "faucet/wrangler.toml");
  const none = '"00000000-0000-0000-0000-000000000000"';
  if (readFileSync(toml, "utf8").includes(none)) {
    const find = () => {
      const said = wrangler(["d1", "list", "--json"], {
        stdio: ["ignore", "pipe", "inherit"],
      });
      return JSON.parse(said.slice(said.indexOf("["))).find(
        (one) => one.name === name,
      );
    };
    if (!find()) wrangler(["d1", "create", name]);
    writeFileSync(
      toml,
      readFileSync(toml, "utf8").replace(none, `"${find().uuid}"`),
    );
  }
  run("faucet", "pnpm", ["cf:schema"]);
  run("faucet", "pnpm", ["cf:deploy"]);
  wrangler(["secret", "put", "FAUCET_PRIVATE_KEY"], {
    input: key,
    stdio: ["pipe", "ignore", "inherit"],
  });
}

const step = { contracts, faucet }[process.argv[2]];
if (!step) throw new Error("one of contracts, faucet");
await step();
