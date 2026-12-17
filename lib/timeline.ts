import type { DemoEvent, EventInput, Phase, State, Status } from "./state";

export type Step = {
  id: string;
  offset: number | null;
  realTime: string | null;
  agent: string;
  title: string;
  summary: string;
  lines?: { offset: number; text: string }[];
  images?: string[];
};

export type Entry = {
  key: string;
  at: number;
  phase: Phase;
  /** "step" is a replayed design step; the rest are live events. */
  kind: "step" | EventInput["kind"];
  status?: Status;
  images?: string[];
  title: string;
  detail?: string;
  agent?: string;
  realTime?: string | null;
  lines?: string[];
};

export const STATUS_LABEL: Record<Status, string> = {
  idle: "Esperando",
  design_running: "Diseñando",
  waiting_review: "Esperando revisión de diseño",
  dev_running: "Desarrollando",
  done: "Terminado",
};

const QUIET_MS = 90_000;

const eventTitle = (event: DemoEvent) =>
  event.title ??
  (event.status && STATUS_LABEL[event.status]) ??
  (event.pr?.state === "ready" ? "PR lista para revisión" : "PR abierta en borrador");

export function buildTimeline(state: State, steps: Step[], now: number): Entry[] {
  const start = state.designStartedAt ? Date.parse(state.designStartedAt) : Infinity;
  const hasHappened = (offset: number) => start + offset * 1000 <= now;

  const replay = steps.flatMap((step): Entry[] => {
    // The step without offset is the PR: it arrives as a real event, not from the replay.
    if (step.offset === null || !hasHappened(step.offset)) return [];
    return [
      {
        key: step.id,
        at: start + step.offset * 1000,
        phase: "design",
        kind: "step",
        images: step.images,
        title: step.title,
        detail: step.summary,
        agent: step.agent,
        realTime: step.realTime,
        lines: (step.lines ?? []).filter((line) => hasHappened(line.offset)).map((line) => line.text),
      },
    ];
  });

  const live = state.events.map((event): Entry => ({
    key: event.id,
    at: Date.parse(event.ts),
    phase: event.phase,
    kind: event.kind,
    status: event.status,
    title: eventTitle(event),
    detail: event.detail,
  }));

  // Oldest first, like a chat. At the same moment the start goes first, then the replay, then live
  // events in the order they were published (the sort is stable).
  const rank = (entry: Entry) => (entry.status === "design_running" ? 0 : entry.kind === "step" ? 1 : 2);
  return [...replay, ...live].sort((a, b) => a.at - b.at || rank(a) - rank(b));
}

/** When the last step and line of the replay play, in ms; null before the design starts. */
export function replayEnd(state: State, steps: Step[]): number | null {
  if (!state.designStartedAt) return null;
  const offsets = steps.flatMap((step) =>
    step.offset === null ? [] : [step.offset, ...(step.lines ?? []).map((line) => line.offset)],
  );
  return Date.parse(state.designStartedAt) + Math.max(0, ...offsets) * 1000;
}

/**
 * The design never ends on the page before its replay does. Whatever arrives earlier (the draft PR,
 * the review, even development) waits, and then shows right after the last step, in its order.
 */
export function holdUntilReplayEnds(state: State, steps: Step[], now: number): State {
  const end = replayEnd(state, steps);
  if (end === null) return state;
  const isStart = (event: DemoEvent) => event.kind === "status" && event.status === "design_running";
  const early = (event: DemoEvent) => !isStart(event) && Date.parse(event.ts) < end;

  if (now < end)
    return {
      ...state,
      status: "design_running",
      devStartedAt: null,
      pr: null,
      events: state.events.filter((event) => !early(event)),
    };

  const endIso = new Date(end).toISOString();
  return {
    ...state,
    devStartedAt: state.devStartedAt && Date.parse(state.devStartedAt) < end ? endIso : state.devStartedAt,
    events: state.events.map((event) => (early(event) ? { ...event, ts: endIso } : event)),
  };
}

/** Development has gone quiet: the page says Claude is still working instead of inventing steps. */
export function isQuiet(state: State, now: number): boolean {
  if (state.status !== "dev_running") return false;
  const last = state.events.findLast((event) => event.phase === "dev");
  return now - Date.parse(last?.ts ?? state.devStartedAt ?? "") > QUIET_MS;
}

/** Milliseconds per phase, or null when its start or end is missing. */
export function phaseDurations(state: State): Record<Phase, number | null> {
  const endOf = (status: Status) => state.events.findLast((event) => event.status === status)?.ts;
  const between = (from: string | null, to: string | undefined) =>
    from && to ? Date.parse(to) - Date.parse(from) : null;
  return {
    design: between(state.designStartedAt, endOf("waiting_review")),
    dev: between(state.devStartedAt, endOf("done")),
  };
}
