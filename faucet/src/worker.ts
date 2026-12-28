/**
 * The gas of the players of playnet, whose money is worth nothing: given for an address,
 * without a captcha, so that a player is never asked for anything. It is the faucet of
 * faucet.etherplay.io, which asks for one, with other settings (`wrangler.toml`).
 */
import type {D1Database} from '@cloudflare/workers-types';
import {createServer, type Env} from 'faucet-server-app';
import {RemoteD1} from 'remote-sql-d1';

export default createServer<Env & {DB: D1Database}>({
	getDB: (c) => new RemoteD1(c.env.DB as never),
	getEnv: (c) => c.env,
});
