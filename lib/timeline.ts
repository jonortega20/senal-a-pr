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

  // Reversed before the stable sort so that, at the same time, the last one published wins.
  return [...replay, ...live].reverse().sort((a, b) => b.at - a.at);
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
