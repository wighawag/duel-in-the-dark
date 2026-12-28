// What Cloudflare Pages is told about the playtest's build, after `pnpm build playnet`:
// the domain opens the game itself, not the template's home page. (No cross-origin
// isolation headers: a proof takes well under a second without them.)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../web/build/_redirects", import.meta.url));
const redirects = readFileSync(file, "utf8");
if (!redirects.startsWith("/ /duel/"))
  writeFileSync(file, `/ /duel/ 302\n${redirects}`);
