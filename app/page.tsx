"use client";

import { useEffect, useState } from "react";
import design from "@/data/design-steps.json";
import type { State } from "@/lib/state";
import { buildTimeline, isQuiet, phaseDurations, STATUS_LABEL } from "@/lib/timeline";

const POLL_MS = 2000;

/** Follows the server's clock, not the phone's, so every phone shows the same step at once. */
function useDemo() {
  const [state, setState] = useState<State | null>(null);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let skew = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      // A locked phone or a background tab doesn't spend requests.
      if (!document.hidden) {
        try {
          const response = await fetch("/api/state", {
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) throw new Error(String(response.status));
          const next: State = await response.json();
          const serverTime = Date.parse(response.headers.get("date") ?? "");
          if (serverTime) skew = serverTime - Date.now();
          if (stopped) return;
          setState(next);
          setNow(Date.now() + skew);
          setOnline(true);
        } catch {
          if (!stopped) setOnline(false);
        }
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }

    function onVisible() {
      if (document.hidden) return;
      clearTimeout(timer);
      poll();
    }

    poll();
    const clock = setInterval(() => setNow(Date.now() + skew), 1000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return { state, online, now };
}

const clock = (at: number) =>
  new Date(at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function duration(ms: number | null) {
  if (ms === null) return "sin dato";
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export default function Page() {
  const { state, online, now } = useDemo();
  if (!state) return <main>{online ? "Conectando…" : "Sin conexión, reintentando…"}</main>;

  const timeline = buildTimeline(state, design.steps, now);
  const total = phaseDurations(state);

  return (
    <main>
      <header>
        <h1>{design.run.title}</h1>
        <p aria-live="polite">
          <strong>{STATUS_LABEL[state.status]}</strong> · {online ? "en vivo" : "reconectando…"}
        </p>
      </header>

      {state.pr && (
        <section>
          <h2>PR #{state.pr.number}</h2>
          <p>{state.pr.state === "ready" ? "Lista para revisión" : "Draft"}</p>
        </section>
      )}

      {state.status === "done" && (
        <section>
          <h2>Terminado</h2>
          <p>Diseño: {duration(total.design)}</p>
          <p>Desarrollo: {duration(total.dev)}</p>
        </section>
      )}

      {isQuiet(state, now) && <p>Claude está trabajando…</p>}

      {state.designStartedAt && (
        <p>
          El diseño es la repetición acelerada de un trabajo real de {design.run.realDuration}. El
          desarrollo es en directo.
        </p>
      )}

      <ol>
        {timeline.map((entry) => (
          <li key={entry.key}>
            <small>
              {entry.phase === "design" ? "Diseño" : "Desarrollo"} · {entry.agent ?? clock(entry.at)}
              {entry.realTime && ` · hora real ${entry.realTime}`}
            </small>
            <h3>{entry.title}</h3>
            {entry.detail && <p>{entry.detail}</p>}
            {entry.lines && entry.lines.length > 0 && (
              <ul>
                {entry.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </main>
  );
}
