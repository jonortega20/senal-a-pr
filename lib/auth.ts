import { createHash, timingSafeEqual } from "node:crypto";

const digest = (text: string) => createHash("sha256").update(text).digest();

export function isAuthorized(request: Request): boolean {
  const token = process.env.DEMO_EVENT_TOKEN;
  if (!token) return false;
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest(`Bearer ${token}`),
  );
}
