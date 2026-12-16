import { setTimeout as sleep } from "node:timers/promises";
import { EMPTY, type State } from "./state";

const KEY = "demo:state";
const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;

// Writes only if nobody changed the state since it was read: several hooks publish at once.
const COMPARE_AND_SET = `
if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1`;

async function redis(...command: (string | number)[]) {
  const response = await fetch(url!, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Upstash respondió ${response.status}`);
  return (await response.json()).result;
}

// Local runs without Upstash use memory. On Vercel each instance would have its own, so it fails instead.
const local = globalThis as { demoState?: string };
function useMemory() {
  if (url && token) return false;
  if (process.env.VERCEL) throw new Error("Faltan las variables de Upstash");
  return true;
}

async function readRaw(): Promise<string> {
  return (useMemory() ? local.demoState : await redis("GET", KEY)) ?? "";
}

async function swap(before: string, after: string): Promise<boolean> {
  if (!useMemory()) return (await redis("EVAL", COMPARE_AND_SET, 1, KEY, before, after)) === 1;
  if ((local.demoState ?? "") !== before) return false;
  local.demoState = after;
  return true;
}

export async function readState(): Promise<State> {
  const raw = await readRaw();
  return raw ? JSON.parse(raw) : EMPTY;
}

export async function updateState(change: (state: State) => State): Promise<State> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const before = await readRaw();
    const next = change(before ? JSON.parse(before) : EMPTY);
    if (await swap(before, JSON.stringify(next))) return next;
    await sleep(Math.random() * 100);
  }
  throw new Error("demasiadas escrituras a la vez");
}
