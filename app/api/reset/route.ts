import { isAuthorized } from "@/lib/auth";
import { EMPTY } from "@/lib/state";
import { updateState } from "@/lib/store";

export async function POST(request: Request) {
  if (!isAuthorized(request)) return Response.json({ error: "no autorizado" }, { status: 401 });
  return Response.json(await updateState(() => EMPTY));
}
