import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const HOOK = fileURLToPath(new URL("../hooks/demo-hook.mjs", import.meta.url));
let server, url, received, reply;

before(async () => {
  server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    received.push(JSON.parse(body));
    if (reply === "hang") return;
    response.writeHead(reply).end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

async function hook(mode, input, { phase = "dev", answer = 201, env = {} } = {}) {
  received = [];
  reply = answer;
  const started = Date.now();
  const child = spawn("node", [HOOK, mode], {
    env: {
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR,
      DEMO_PHASE: phase,
      DEMO_EVENT_URL: url,
      DEMO_EVENT_TOKEN: "x",
      ...env,
    },
  });
  let stdout = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stdin.end(
    typeof input === "string" ? input : JSON.stringify({ session_id: randomUUID(), cwd: "/repo", ...input }),
  );
  const code = await new Promise((done) => child.on("close", done));
  assert.equal(code, 0);
  assert.equal(stdout, "");
  return { events: received, ms: Date.now() - started };
}
const bash = async (command, stdout = "", options) =>
  (await hook("tool", { tool_name: "Bash", tool_input: { command }, tool_response: { stdout } }, options)).events;
const action = (title) => [{ phase: "dev", kind: "action", title }];
const byKind = (events) => events.toSorted((a, b) => a.kind.localeCompare(b.kind));

test("traduce los comandos del frontend a las frases de la tabla", async () => {
  const table = {
    "Ejecutando los tests": [
      "pnpm test",
      "pnpm -C apps/web exec vitest run src/a.test.ts 2>&1 | tail -20",
      "cd apps/x && npx vitest",
      "CI=1 timeout 60 pnpm test",
    ],
    "Comprobando tipos": ["pnpm typecheck", "pnpm exec turbo run typecheck --filter=web", "npx tsc --noEmit"],
    "Pasando el linter": ["pnpm exec oxlint src", "pnpm lint:fix"],
    "Subiendo los cambios a la PR": ["git push -u origin rama", "git -C /repo push"],
  };
  for (const [title, commands] of Object.entries(table))
    for (const command of commands) assert.deepEqual(await bash(command), action(title), command);
});

test("cualquier otra cosa no publica nada", async () => {
  for (const command of [
    "ls -la",
    "cat vitest.config.ts",
    "grep -rn 'pnpm test' .",
    'echo "git push"',
    "git status",
    "gh pr view 3",
    "gh pr ready 3 --undo",
  ])
    assert.deepEqual(await bash(command), [], command);
});

test("al editar solo sale el nombre, y nada si el archivo está fuera del proyecto", async () => {
  const edit = async (file_path) =>
    (await hook("tool", { tool_name: "Edit", tool_input: { file_path, new_string: "secreto" } })).events;
  assert.deepEqual(await edit("/repo/src/cliente/tabla.tsx"), action("Editando tabla.tsx"));
  assert.deepEqual(await edit("/Users/x/.claude/memory/cliente.md"), []);
  assert.deepEqual(await edit("/repo-otro/cliente.md"), []);
});

test("un commit publica solo la primera línea del mensaje", async () => {
  const command = [
    `git add -A && git commit -m "$(cat <<'EOF'`,
    "feat: copia la tabla",
    "",
    "no hace falta vitest, don't worry",
    "EOF",
    `)"`,
  ].join("\n");
  const output = "[rama 1a2b3c4] feat: copia la tabla\n 2 files changed";
  assert.deepEqual(await bash(command, output), [{ phase: "dev", kind: "commit", title: "feat: copia la tabla" }]);
  assert.deepEqual(await bash("git commit -m x | tail -1", "lint failed"), []);
});

test("gh pr ready cierra la demo", async () => {
  const expected = [
    { phase: "dev", kind: "pr", pr: { number: 7, state: "ready" } },
    { phase: "dev", kind: "status", status: "done" },
  ];
  assert.deepEqual(byKind(await bash("gh pr ready 7")), expected);
  const output = '✓ Pull request a/b#7 is marked as "ready for review"';
  assert.deepEqual(byKind(await bash("gh pr ready", output)), expected);
});

test("en diseño solo cuentan el arranque y la PR en draft", async () => {
  const options = { phase: "design" };
  const output = "https://github.com/a/b/pull/42\n";
  assert.deepEqual(byKind(await bash("gh pr create --draft --title 'x' --body 'y'", output, options)), [
    { phase: "design", kind: "pr", pr: { number: 42, state: "draft" } },
    { phase: "design", kind: "status", status: "waiting_review" },
  ]);
  assert.deepEqual(await bash("gh pr create --title x", output, options), []);
  assert.deepEqual(await bash("pnpm test", "", options), []);
});

test("el arranque sale una vez por sesión, y se reintenta si no llegó", async () => {
  const input = { session_id: randomUUID(), prompt: "texto privado" };
  const start = [{ phase: "dev", kind: "status", status: "dev_running" }];
  assert.deepEqual((await hook("prompt", input, { answer: 500 })).events, start);
  assert.deepEqual((await hook("prompt", input)).events, start);
  assert.deepEqual((await hook("prompt", input)).events, []);
});

test("no repite la misma frase en menos de 10 segundos", async () => {
  const input = { session_id: randomUUID(), tool_name: "Bash", tool_input: { command: "pnpm test" } };
  assert.equal((await hook("tool", input)).events.length, 1);
  assert.equal((await hook("tool", input)).events.length, 0);
});

test("ni un servidor colgado ni una entrada rota frenan a Claude", async () => {
  const input = { tool_name: "Bash", tool_input: { command: "pnpm test" } };
  const slow = await hook("tool", input, { answer: "hang" });
  assert.ok(slow.ms < 2500, `${slow.ms} ms`);
  await hook("tool", "esto no es JSON");
  await hook("tool", input, { env: { DEMO_EVENT_URL: "" } });
  await hook("stop", {});
});
