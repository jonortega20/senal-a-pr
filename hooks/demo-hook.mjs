// Claude Code hook: node demo-hook.mjs prompt | tool | stop, with the hook's JSON on stdin.
// Everything it sends is public: never commands, contents, paths or output, only fixed phrases,
// file names and commit titles. It never blocks Claude: always exits 0 with an empty stdout.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative } from "node:path";

const deadline = AbortSignal.timeout(2000);
const { DEMO_PHASE, DEMO_EVENT_URL, DEMO_EVENT_TOKEN, CLAUDE_PROJECT_DIR } = process.env;

try {
  if (DEMO_EVENT_URL && DEMO_EVENT_TOKEN && ["design", "dev"].includes(DEMO_PHASE)) {
    await main(process.argv[2], JSON.parse(readFileSync(0, "utf8")));
  }
} catch {
  // Losing an event is fine, disturbing the session is not.
}
process.exit(0);

async function main(mode, input) {
  const session = String(input.session_id ?? "sin-sesion").replace(/[^\w-]/g, "");
  const memoryFile = join(tmpdir(), `demo-hook-${session}.json`);
  const memory = readMemory(memoryFile);
  const remember = (change) => writeFileSync(memoryFile, JSON.stringify({ ...memory, ...change }));

  if (mode === "prompt") {
    if (memory.started) return;
    const status = DEMO_PHASE === "design" ? "design_running" : "dev_running";
    // Remembered only if it arrived, so the next prompt retries after a network failure.
    if (await publish({ kind: "status", status })) remember({ started: true });
    return;
  }
  if (mode !== "tool") return;

  const events = DEMO_PHASE === "design" ? designEvents(input) : devEvents(input);
  const title = events[0]?.title;
  if (title) {
    if (memory.title === title && Date.now() - memory.at < 10_000) return;
    remember({ title, at: Date.now() });
  }
  // In parallel, so that both fit in the 2 seconds.
  await Promise.all(events.map(publish));
}

function readMemory(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

async function publish(event) {
  try {
    const response = await fetch(new URL("/api/events", DEMO_EVENT_URL), {
      method: "POST",
      headers: { Authorization: `Bearer ${DEMO_EVENT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ phase: DEMO_PHASE, ...event }),
      signal: deadline,
    });
    return response.ok;
  } catch {
    return false;
  }
}

function designEvents({ tool_name, tool_input, tool_response, cwd }) {
  if (tool_name !== "Bash") return [];
  const create = parseCommands(tool_input.command).find((c) => /^gh pr create\b/.test(c));
  if (!create || !/\s(--draft|-d)(\s|$)/.test(create)) return [];
  const number = outputOf(tool_response).match(/\/pull\/(\d+)/)?.[1] ?? currentPr(cwd);
  return [...prEvent(number, "draft"), { kind: "status", status: "waiting_review" }];
}

function devEvents({ tool_name, tool_input, tool_response, cwd }) {
  if (tool_name !== "Bash") {
    const file = tool_input.file_path;
    return file && isInProject(file, cwd) ? [action(`Editando ${basename(file)}`)] : [];
  }

  const commands = parseCommands(tool_input.command);
  const some = (pattern) => commands.find((c) => pattern.test(c));
  const runs = (name) => commands.some((c) => isRunning(c, name));

  const ready = some(/^gh pr ready\b/);
  if (ready && !ready.includes("--undo")) {
    const number =
      ready.match(/ready\s+(\d+)/)?.[1] ??
      outputOf(tool_response).match(/#(\d+)/)?.[1] ??
      currentPr(cwd);
    return [...prEvent(number, "ready"), { kind: "status", status: "done" }];
  }
  if (some(/^git\s+(-[Cc]\s+\S+\s+)*commit\b/)) {
    const title = commitTitle(tool_response, cwd);
    return title ? [{ kind: "commit", title: title.slice(0, 200) }] : [];
  }
  if (some(/^git\s+(-[Cc]\s+\S+\s+)*push\b/)) return [action("Subiendo los cambios a la PR")];
  if (runs(/^(test:)?vitest(:|$)|^test(:|$)/)) return [action("Ejecutando los tests")];
  if (runs(/^tsc$|(^|:)typecheck(:|$)/)) return [action("Comprobando tipos")];
  if (runs(/^oxlint$|^lint(:|$)/)) return [action("Pasando el linter")];
  return [];
}

function action(title) {
  return { kind: "action", title };
}

function prEvent(number, state) {
  return number ? [{ kind: "pr", pr: { number: Number(number), state } }] : [];
}

/** Splits a Bash line into commands without quoted text: a commit message saying "vitest" doesn't count. */
function parseCommands(line = "") {
  return line
    .replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\s*\1\b/g, "")
    .replace(/\\\n/g, " ")
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "Q")
    .split(/&&|\|\||[;|\n]/)
    .map((c) => c.trim().replace(/^[({\s]*((\w+=\S*|env|time|timeout\s+\S+)\s+)*/, ""));
}

/** Matches "vitest run" or "pnpm -C apps/x exec vitest run", but not "cat vitest.config.ts". */
function isRunning(command, name) {
  const [program, ...args] = command.split(/\s+/);
  if (name.test(program)) return true;
  return /^(pnpm|npx|npm|yarn|bun|bunx|turbo)$/.test(program) && args.some((arg) => name.test(arg));
}

function isInProject(file, cwd) {
  const roots = [CLAUDE_PROJECT_DIR, cwd].filter(Boolean);
  return roots.some((root) => {
    const path = relative(root, file);
    return !path.startsWith("..") && !isAbsolute(path);
  });
}

function outputOf(response) {
  if (typeof response === "string") return response;
  return `${response?.stdout ?? ""}\n${response?.stderr ?? ""}`;
}

function commitTitle(response, cwd) {
  // Git prints "[branch 1a2b3c4] title". If it was piped away, use the last commit only if it is recent:
  // after a failed commit it would be the previous one.
  const printed = outputOf(response).match(/^\[[^\]\n]+ [0-9a-f]{7,}\] (.+)$/m)?.[1];
  if (printed) return printed;
  const [seconds, title] = run("git", ["log", "-1", "--format=%ct%n%s"], cwd).split("\n");
  return Date.now() / 1000 - Number(seconds) < 120 ? title : undefined;
}

function currentPr(cwd) {
  return run("gh", ["pr", "view", "--json", "number", "--jq", ".number"], cwd).trim();
}

function run(program, args, cwd) {
  try {
    return execFileSync(program, args, {
      cwd,
      timeout: 1000,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return "";
  }
}
