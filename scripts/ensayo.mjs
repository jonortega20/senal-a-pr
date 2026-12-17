// Takes the page through the demo without Claude Code sessions, to rehearse or to look at the design.
//   node scripts/ensayo.mjs <paso>
// Pasos, in order: reset · diseno · revision · desarrollo · fin. "todo" plays them all, a few seconds apart.
// Uses DEMO_EVENT_URL (default http://localhost:3000) and DEMO_EVENT_TOKEN (default "prueba").
import { setTimeout as sleep } from "node:timers/promises";

const url = process.env.DEMO_EVENT_URL ?? "http://localhost:3000";
const token = process.env.DEMO_EVENT_TOKEN ?? "prueba";
const PR = 128;

async function send(path, body) {
  const response = await fetch(new URL(path, url), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} respondió ${response.status}: ${await response.text()}`);
}

const dev = (event) => send("/api/events", { phase: "dev", ...event });

const PASOS = {
  reset: () => send("/api/reset"),
  diseno: () => send("/api/events", { phase: "design", kind: "status", status: "design_running" }),
  revision: async () => {
    await send("/api/events", { phase: "design", kind: "pr", pr: { number: PR, state: "draft" } });
    await send("/api/events", { phase: "design", kind: "status", status: "waiting_review" });
  },
  desarrollo: async () => {
    await dev({ kind: "status", status: "dev_running" });
    for (const title of ["Editando TableExportActions.tsx", "Editando export-table.ts", "Ejecutando los tests"]) {
      await sleep(1500);
      await dev({ kind: "action", title });
    }
    await sleep(1500);
    await dev({ kind: "commit", title: "feat(tellme): export tables to Excel from the chat" });
    await sleep(1500);
    await dev({ kind: "action", title: "Subiendo los cambios a la PR" });
  },
  fin: async () => {
    await dev({ kind: "pr", pr: { number: PR, state: "ready" } });
    await dev({ kind: "status", status: "done" });
  },
};

const paso = process.argv[2];
if (paso === "todo") {
  for (const name of ["reset", "diseno", "revision", "desarrollo", "fin"]) {
    console.log(name);
    await PASOS[name]();
    await sleep(3000);
  }
} else if (PASOS[paso]) {
  await PASOS[paso]();
  console.log(`hecho: ${paso}`);
} else {
  console.error("Uso: node scripts/ensayo.mjs reset|diseno|revision|desarrollo|fin|todo");
  process.exit(1);
}
