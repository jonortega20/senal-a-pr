export const MAX_EVENTS = 200;

export type Phase = "design" | "dev";
export type Status = "idle" | "design_running" | "waiting_review" | "dev_running" | "done";
export type PullRequest = { number: number; state: "draft" | "ready" };
export type EventInput = {
  phase: Phase;
  kind: "status" | "action" | "commit" | "pr";
  title?: string;
  detail?: string;
  status?: Exclude<Status, "idle">;
  pr?: PullRequest;
};
export type DemoEvent = EventInput & { id: string; ts: string };
export type State = {
  status: Status;
  designStartedAt: string | null;
  devStartedAt: string | null;
  pr: PullRequest | null;
  events: DemoEvent[];
};

export const EMPTY: State = {
  status: "idle",
  designStartedAt: null,
  devStartedAt: null,
  pr: null,
  events: [],
};

const oneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  options.includes(value as T);

const isLine = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= 200 && !/[\r\n]/.test(value);

/** Returns the event with only the spec's fields, or a string with the error. */
export function parseEvent(body: unknown): EventInput | string {
  if (typeof body !== "object" || body === null) return "el cuerpo tiene que ser un objeto JSON";
  const { phase, kind, title, detail, status, pr } = body as Record<string, any>;

  if (!oneOf(phase, ["design", "dev"])) return "phase: design | dev";
  if (!oneOf(kind, ["status", "action", "commit", "pr"])) return "kind: status | action | commit | pr";
  if (title !== undefined && !isLine(title)) return "title: una línea de 200 caracteres como mucho";
  if (detail !== undefined && !isLine(detail)) return "detail: una línea de 200 caracteres como mucho";
  const event: EventInput = { phase, kind, ...(title && { title }), ...(detail && { detail }) };

  if (kind === "status") {
    if (!oneOf(status, ["design_running", "waiting_review", "dev_running", "done"]))
      return "status: design_running | waiting_review | dev_running | done";
    return { ...event, status };
  }
  if (kind === "pr") {
    if (!Number.isInteger(pr?.number) || pr.number < 1 || !oneOf(pr.state, ["draft", "ready"]))
      return "pr: { number, state: draft | ready }";
    return { ...event, pr: { number: pr.number, state: pr.state } };
  }
  if (!title) return "title es obligatorio";
  return event;
}

export function applyEvent(state: State, input: EventInput, id: string, ts: string): State {
  const next: State = { ...state, events: [...state.events, { id, ts, ...input }] };

  if (input.status) next.status = input.status;
  // Set once: repeating the event must not rewind the replay everyone is watching. Reset does that.
  if (input.status === "design_running") next.designStartedAt ??= ts;
  if (input.status === "dev_running") next.devStartedAt ??= ts;
  if (input.pr) next.pr = input.pr;

  if (next.events.length > MAX_EVENTS) {
    // Drop the oldest action, never a status change: the final card needs those for the durations.
    const oldest = next.events.findIndex((e) => e.kind === "action" || e.kind === "commit");
    next.events.splice(Math.max(oldest, 0), 1);
  }
  return next;
}
