import { isAuthorized } from "@/lib/auth";
import { applyEvent, parseEvent } from "@/lib/state";
import { updateState } from "@/lib/store";

export async function POST(request: Request) {
  if (!isAuthorized(request)) return Response.json({ error: "no autorizado" }, { status: 401 });

  const event = parseEvent(await request.json().catch(() => null));
  if (typeof event === "string") return Response.json({ error: event }, { status: 400 });

  const id = crypto.randomUUID();
  const ts = new Date().toISOString();
  await updateState((state) => applyEvent(state, event, id, ts));
  return Response.json({ id, ts, ...event }, { status: 201 });
}
