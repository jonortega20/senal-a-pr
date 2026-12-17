import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEvent, EMPTY, MAX_EVENTS, parseEvent } from "../lib/state.ts";
import { buildTimeline, holdUntilReplayEnds, isQuiet, phaseDurations } from "../lib/timeline.ts";

const at = (seconds) => new Date(Date.UTC(2026, 11, 17, 10, 0, seconds)).toISOString();
const play = (...events) =>
  events.reduce((state, [seconds, event], i) => applyEvent(state, parseEvent(event), `e${i}`, at(seconds)), EMPTY);
const status = (value, phase = "dev") => ({ phase, kind: "status", status: value });
const steps = [
  { id: "a", offset: 0, title: "A", lines: [{ offset: 4, text: "a1" }, { offset: 8, text: "a2" }] },
  { id: "b", offset: 18, title: "B" },
  { id: "pr", offset: null, title: "PR" },
];

test("el guion entero deja el estado de la spec", () => {
  const state = play(
    [0, status("design_running", "design")],
    [480, { phase: "design", kind: "pr", pr: { number: 12, state: "draft" } }],
    [481, status("waiting_review", "design")],
    [600, status("dev_running")],
    [660, { phase: "dev", kind: "pr", pr: { number: 12, state: "ready" } }],
    [661, status("done")],
  );
  assert.equal(state.status, "done");
  assert.equal(state.designStartedAt, at(0));
  assert.equal(state.devStartedAt, at(600));
  assert.deepEqual(state.pr, { number: 12, state: "ready" });
  assert.deepEqual(phaseDurations(state), { design: 481_000, dev: 61_000 });
});

test("repetir el arranque no rebobina el replay", () => {
  const state = play([0, status("design_running", "design")], [90, status("design_running", "design")]);
  assert.equal(state.designStartedAt, at(0));
});

test("con más de 200 eventos se pierden acciones, no los cambios de estado", () => {
  const actions = Array.from({ length: 300 }, (_, i) => [i + 1, { phase: "dev", kind: "action", title: `t${i}` }]);
  const state = play([0, status("dev_running")], ...actions);
  assert.equal(state.events.length, MAX_EVENTS);
  assert.equal(state.events[0].status, "dev_running");
  assert.equal(state.events.at(-1).title, "t299");
});

test("parseEvent rechaza lo que no es de la spec y tira los campos de más", () => {
  for (const bad of [
    null,
    { phase: "x", kind: "action", title: "t" },
    { phase: "dev", kind: "action" },
    { phase: "dev", kind: "action", title: "dos\nlíneas" },
    { phase: "dev", kind: "status", status: "idle" },
    { phase: "dev", kind: "pr", pr: { number: "12", state: "draft" } },
  ])
    assert.equal(typeof parseEvent(bad), "string", JSON.stringify(bad));
  assert.deepEqual(parseEvent({ phase: "dev", kind: "action", title: "t", command: "secreto" }), {
    phase: "dev",
    kind: "action",
    title: "t",
  });
});

test("el replay enseña solo los pasos y líneas cuyo momento ha pasado", () => {
  const state = play([0, status("design_running", "design")]);
  const see = (seconds) =>
    buildTimeline(state, steps, Date.parse(at(seconds)))
      .filter((entry) => !entry.key.startsWith("e"))
      .map((entry) => [entry.key, entry.lines]);
  assert.deepEqual(see(5), [["a", ["a1"]]]);
  assert.deepEqual(see(17), [["a", ["a1", "a2"]]]);
  assert.deepEqual(see(18), [["a", ["a1", "a2"]], ["b", []]]);
  assert.deepEqual(buildTimeline(EMPTY, steps, Date.now()), []);
});

test("a los 90 segundos sin eventos de desarrollo avisa de que sigue trabajando", () => {
  const state = play([0, status("dev_running")], [30, { phase: "dev", kind: "action", title: "t" }]);
  assert.equal(isQuiet(state, Date.parse(at(119))), false);
  assert.equal(isQuiet(state, Date.parse(at(121))), true);
});

test("la historia va de lo más antiguo a lo último, como un chat", () => {
  const state = play([0, status("design_running", "design")]);
  const keys = buildTimeline(state, steps, Date.parse(at(20))).map((entry) => entry.key);
  assert.deepEqual(keys, ["e0", "a", "b"]);
});

test("la PR que llega antes de que acabe el replay espera al último paso", () => {
  const state = play(
    [0, status("design_running", "design")],
    [10, { phase: "design", kind: "pr", pr: { number: 7, state: "draft" } }],
    [11, status("waiting_review", "design")],
  );
  const during = holdUntilReplayEnds(state, steps, Date.parse(at(15)));
  assert.equal(during.status, "design_running");
  assert.equal(during.pr, null);
  assert.deepEqual(during.events.map((event) => event.id), ["e0"]);

  const after = holdUntilReplayEnds(state, steps, Date.parse(at(18)));
  assert.equal(after.status, "waiting_review");
  assert.deepEqual(after.pr, { number: 7, state: "draft" });
  const keys = buildTimeline(after, steps, Date.parse(at(18))).map((entry) => entry.key);
  assert.deepEqual(keys, ["e0", "a", "b", "e1", "e2"]);
  assert.equal(phaseDurations(after).design, 18_000);
});

test("la PR que llega después del replay no se toca", () => {
  const state = play([0, status("design_running", "design")], [30, status("waiting_review", "design")]);
  assert.equal(holdUntilReplayEnds(state, steps, Date.parse(at(40))).events[1].ts, at(30));
});
