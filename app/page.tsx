"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import design from "@/data/design-steps.json";
import type { State, Status } from "@/lib/state";
import { buildTimeline, type Entry, holdUntilReplayEnds, phaseDurations } from "@/lib/timeline";

const POLL_MS = 2000;

/** Development only: ?avance=300 moves the clock 300 s ahead to look at the replay without waiting. */
function previewOffset() {
  if (process.env.NODE_ENV === "production") return 0;
  return Number(new URLSearchParams(location.search).get("avance") ?? 0) * 1000 || 0;
}

/** Follows the server's clock, not the phone's, so every phone shows the same step at once. */
function useDemo() {
  const [state, setState] = useState<State | null>(null);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let skew = previewOffset();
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
          if (serverTime) skew = serverTime - Date.now() + previewOffset();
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

/**
 * Like a chat: while the reader is at the bottom, the page follows what's new. Someone who scrolled
 * up to read stays where they are and gets a button to jump to the latest.
 */
function useFollow(ready: boolean) {
  const following = useRef(true);
  const [behind, setBehind] = useState(false);

  useEffect(() => {
    if (!ready) return;
    const root = document.documentElement;
    const toBottom = (smooth: boolean) => {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: root.scrollHeight, behavior: smooth && !still ? "smooth" : "auto" });
    };
    const onScroll = () => {
      following.current = root.scrollHeight - (window.scrollY + window.innerHeight) < 160;
      if (following.current) setBehind(false);
    };
    // The first measure is the page as it loads: someone arriving mid-demo starts at the top.
    let first = true;
    let height = root.scrollHeight;
    const observer = new ResizeObserver(() => {
      const grew = root.scrollHeight > height;
      height = root.scrollHeight;
      if (first) {
        first = false;
        onScroll();
        return;
      }
      if (!grew) return;
      if (following.current) toBottom(true);
      else setBehind(true);
    });
    observer.observe(document.body);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [ready]);

  const jump = () => {
    following.current = true;
    setBehind(false);
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
  };
  return { behind, jump };
}

function duration(ms: number | null) {
  if (ms === null) return "sin dato";
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

function stopwatch(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

/** Live events read like Linear's activity: "ahora", "hace 40 s", "hace 3 min". */
function relative(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 10) return "ahora";
  if (seconds < 60) return `hace ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h`;
}

/** Short labels for the properties; the activity keeps the long ones from lib/timeline. */
const SHORT_STATUS: Record<Status, string> = {
  idle: "Esperando",
  design_running: "Diseñando",
  waiting_review: "En revisión",
  dev_running: "Desarrollando",
  done: "Terminado",
};

/* ---------- Icons: 14 px on a 16 px box, like Linear's issue statuses ---------- */

const STATUS_TONE: Record<Status, string> = {
  idle: "var(--t4)",
  design_running: "var(--yellow)",
  waiting_review: "var(--green)",
  dev_running: "var(--yellow)",
  done: "var(--indigo)",
};

function StatusIcon({ status }: { status: Status }) {
  const tone = STATUS_TONE[status];
  if (status === "idle")
    return (
      <svg className="icon" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r="6" fill="none" stroke={tone} strokeWidth="1.5" strokeDasharray="2.2 2.2" />
      </svg>
    );
  if (status === "done")
    return (
      <svg className="icon" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r="7" fill={tone} />
        <path d="M5 8.2 7.1 10.2 11 6" fill="none" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  // In progress fills half the circle, in review three quarters, with a clean gap to the ring.
  const pie =
    status === "waiting_review" ? "M8 8V4.5A3.5 3.5 0 1 1 4.5 8Z" : "M8 8V4.5A3.5 3.5 0 0 1 8 11.5Z";
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke={tone} strokeWidth="1.5" />
      <path d={pie} fill={tone} />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden>
      <g fill="none" stroke="var(--t3)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="8" cy="8" r="6" />
        <path d="M8 5v3l2 1.5" />
      </g>
    </svg>
  );
}

function PrIcon({ ready }: { ready: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden style={{ color: ready ? "var(--green)" : "var(--t3)" }}>
      <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <circle cx="4.5" cy="3.5" r="1.6" />
        <circle cx="4.5" cy="12.5" r="1.6" />
        <circle cx="11.5" cy="12.5" r="1.6" />
        <path d="M4.5 5.1v5.8M11.5 10.9V7a2.5 2.5 0 0 0-2.5-2.5H7" />
        <path d="M8.6 2.9 7 4.5l1.6 1.6" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** One hue per agent, like Linear's avatars, so ux-critic and ui-designer don't look the same. */
function hue(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

function initials(name: string) {
  const words = name.split(/[^\p{L}]+/u).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return words.length > 1 ? letters.toUpperCase() : letters.charAt(0).toUpperCase() + letters.slice(1);
}

function EntryIcon({ entry }: { entry: Entry }) {
  if (entry.kind === "step") {
    const agent = entry.agent ?? "?";
    if (agent === "Charlie")
      return (
        <span className="avatar avatar-accent" aria-hidden>
          C
        </span>
      );
    return (
      <span className="avatar" style={{ "--h": hue(agent) } as CSSProperties} aria-hidden>
        {initials(agent)}
      </span>
    );
  }
  if (entry.kind === "status" && entry.status)
    return (
      <span className="glyph">
        <StatusIcon status={entry.status} />
      </span>
    );
  if (entry.kind === "pr")
    return (
      <span className="glyph">
        <PrIcon ready={entry.title.includes("lista")} />
      </span>
    );
  if (entry.kind === "commit")
    return (
      <span className="glyph" aria-hidden>
        <svg className="icon" viewBox="0 0 16 16">
          <g fill="none" stroke="var(--t2)" strokeWidth="1.4">
            <circle cx="8" cy="8" r="2.6" />
            <path d="M1.5 8h3.9M10.6 8h3.9" strokeLinecap="round" />
          </g>
        </svg>
      </span>
    );
  return (
    <span className="glyph" aria-hidden>
      <svg className="icon" viewBox="0 0 16 16">
        <g fill="none" stroke="var(--t3)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m4 5.5 2.5 2.5L4 10.5M8.5 11h3.5" />
        </g>
      </svg>
    </span>
  );
}

/* ---------- Page ---------- */

const replaySteps = design.steps.filter((step) => step.offset !== null);
const realDuration = design.run.realDuration.split(" (")[0];
const replayMinutes = Math.round(design.run.replayDuration / 60);

function Header({ online, done = false }: { online: boolean | null; done?: boolean }) {
  return (
    <>
      <nav className="crumbs">
        <span>Embat</span>
        <Chevron />
        <span>De la señal a la PR</span>
        {online !== null && (
          <span className={`live${online ? "" : " live-off"}${done ? " live-done" : ""}`}>
            <span className="live-dot" />
            {online ? "En directo" : "Reconectando…"}
          </span>
        )}
      </nav>
      <header className="issue">
        <p className="issue-id">{design.run.id}</p>
        <h1>{design.run.title}</h1>
        <p className="issue-order">{design.run.order}</p>
      </header>
    </>
  );
}

export default function Page() {
  const { state: raw, online, now } = useDemo();
  const { behind, jump } = useFollow(raw !== null);
  // Whatever arrives before the replay ends waits for its last step (lib/timeline).
  const state = raw && holdUntilReplayEnds(raw, design.steps, now);

  if (!state)
    return (
      <main className="page">
        <Header online={null} />
        <p className="connecting">{online ? "Conectando…" : "Sin conexión, reintentando…"}</p>
      </main>
    );

  const timeline = buildTimeline(state, design.steps, now);
  const total = phaseDurations(state);
  const designStart = state.designStartedAt ? Date.parse(state.designStartedAt) : null;
  const devStart = state.devStartedAt ? Date.parse(state.devStartedAt) : null;
  const shownSteps = designStart
    ? replaySteps.filter((step) => designStart + (step.offset ?? 0) * 1000 <= now).length
    : 0;
  const working = state.status === "design_running" || state.status === "dev_running";
  const latest = timeline.at(-1)?.key;

  return (
    <main className="page">
      <Header online={online} done={state.status === "done"} />

      <dl className="props">
        <div aria-live="polite">
          <dt>Estado</dt>
          <dd>
            <StatusIcon status={state.status} />
            <span>{SHORT_STATUS[state.status]}</span>
          </dd>
        </div>
        <div>
          <dt>Diseño</dt>
          <dd className="num">
            <ClockIcon />
            <span>
              {total.design !== null
                ? duration(total.design)
                : designStart
                  ? stopwatch(now - designStart)
                  : "—"}
            </span>
            {designStart && total.design === null && (
              <span className="meter" aria-label={`${shownSteps} de ${replaySteps.length} pasos`}>
                <span style={{ width: `${(shownSteps / replaySteps.length) * 100}%` }} />
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Desarrollo</dt>
          <dd className="num">
            <ClockIcon />
            <span>{total.dev !== null ? duration(total.dev) : devStart ? stopwatch(now - devStart) : "—"}</span>
          </dd>
        </div>
        <div>
          <dt>PR</dt>
          <dd className="num">
            {state.pr ? (
              <>
                <PrIcon ready={state.pr.state === "ready"} />
                <span>
                  #{state.pr.number} <span className="muted">{state.pr.state === "ready" ? "Lista" : "Borrador"}</span>
                </span>
              </>
            ) : (
              <>
                <PrIcon ready={false} />
                <span className="muted">Sin abrir</span>
              </>
            )}
          </dd>
        </div>
      </dl>

      {state.status === "done" && (
        <section className="result">
          <StatusIcon status="done" />
          <div>
            <h2 className="num">De la señal a la PR en {duration((total.design ?? 0) + (total.dev ?? 0))}</h2>
            <p className="num">
              Diseño {duration(total.design)} · Desarrollo {duration(total.dev)}
            </p>
          </div>
        </section>
      )}

      <section className="activity">
        <header>
          <h2>Actividad</h2>
          {designStart && (
            <p>
              Diseño: {realDuration} en {replayMinutes} min ·{" "}
              {state.status === "done" ? (
                <>
                  Desarrollo: <span className="num">{duration(total.dev)}</span>
                </>
              ) : (
                "Desarrollo en directo"
              )}
            </p>
          )}
        </header>

        {state.status === "idle" && timeline.length === 0 ? (
          <div className="empty">
            <StatusIcon status="idle" />
            <p>Empieza en un momento</p>
            <span>Deja la página abierta: se actualiza sola.</span>
          </div>
        ) : (
          <ol className="feed">
            {timeline.map((entry) => {
              const isLatest = entry.key === latest;
              const when = entry.realTime ? `${entry.realTime} real` : relative(now - entry.at);
              if (entry.kind !== "step")
                return (
                  <li key={entry.key} className="entry entry-compact">
                    <EntryIcon entry={entry} />
                    <div className="entry-body">
                      <p className="entry-title">{entry.title}</p>
                      <p className="entry-meta">
                        <span className={isLatest ? "is-now num" : "num"}>{when}</span>
                      </p>
                    </div>
                  </li>
                );
              return (
                <li key={entry.key} className="entry">
                  <EntryIcon entry={entry} />
                  <div className="entry-body">
                    <p className="entry-title">{entry.title}</p>
                    <p className="entry-meta">
                      <span className="entry-agent">{entry.agent}</span>
                      <span className="num">{when}</span>
                      {isLatest && now - entry.at < 30_000 && <span className="is-now">ahora</span>}
                    </p>
                    {entry.detail && <p className="entry-detail">{entry.detail}</p>}
                    {entry.lines && entry.lines.length > 0 && (
                      <ul className="entry-lines">
                        {entry.lines.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                    {entry.images && entry.images.length > 0 && (
                      <div className="entry-images">
                        {entry.images.map((name) => (
                          <a key={name} href={`/steps/${name}.webp`} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/steps/${name}.webp`}
                              alt="Captura del prototipo"
                              loading="lazy"
                              onError={(event) => event.currentTarget.parentElement?.remove()}
                            />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
            {working && (
              <li className="entry entry-compact">
                <span className="glyph">
                  <span className="spinner" aria-hidden />
                </span>
                <div className="entry-body">
                  <p className="entry-title shimmer">Claude está trabajando…</p>
                </div>
              </li>
            )}
          </ol>
        )}
      </section>

      {behind && (
        <button type="button" className="jump" onClick={jump}>
          Ver lo último
          <svg className="icon" viewBox="0 0 16 16" aria-hidden>
            <path d="M8 3.5v9M4 8.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}

      <footer className="foot">mad.builders café · AI Founders Week</footer>
    </main>
  );
}

function Chevron() {
  return (
    <svg className="chevron" viewBox="0 0 16 16" aria-hidden>
      <path d="m6 4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
