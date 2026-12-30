"use client";

import { useEffect, useState } from "react";
import { Hero, Segmented, Spinner, fmtDay, addDaysClient } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { IconPlus, IconTrophy } from "../ui/icons";

type Meet = { id: string; name: string; start: string; end: string; course: "SC" | "LC"; priority: "A" | "B" | "C"; fullSend?: boolean; fullSendFrom?: string | null; venue: string | null };
type Week = { weekStart: string; mode: "build" | "taper" | "off"; strengthReps: number; powerReps: number; waveCycle: number; source: string; lines?: string[]; label: string; change: { day: string; mode: "build" | "taper" | "off" } | null };
type Day = { day: string; phase: string; volumePct: number; meet: string | null };
type Season = { today: string; custom: boolean; hasGym: boolean; waveAnchor: string; meets: Meet[]; overrides: { weekStart: string; strengthReps?: number; powerReps?: number; off?: boolean }[]; weeks: Week[]; days: Day[] };
type Ev = { id: number; event: string; course: string; targetMs: number | null; pbMs: number | null };
type Res = { id: number; eventId: number; meetId: number | null; meetName: string | null; day: string; timeMs: number; round: string | null };

const PHASE: Record<string, { c: string; label: string }> = {
  build: { c: "rgba(46,230,214,.16)", label: "Build" },
  taper75: { c: "rgba(46,230,214,.55)", label: "Taper 75%" },
  taper50: { c: "rgba(47,139,255,.8)", label: "Taper 50%" },
  rest: { c: "repeating-linear-gradient(45deg,rgba(255,255,255,.18) 0 3px,transparent 3px 6px)", label: "No swim" },
  meet: { c: "linear-gradient(135deg,#ffd166,#ff9a3c)", label: "Meet" },
  recover: { c: "rgba(255,255,255,.12)", label: "Recover" },
};

function fmtMs(ms: number | null) {
  if (ms == null) return "—";
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), cs = Math.round((ms % 1000) / 10);
  return `${m ? `${m}:${String(s).padStart(2, "0")}` : s}.${String(cs).padStart(2, "0")}`;
}

export default function SeasonPage() {
  const [d, setD] = useState<Season | null>(null);
  const [ev, setEv] = useState<{ events: Ev[]; results: Res[] } | null>(null);
  const [tab, setTab] = useState<"plan" | "meets" | "times">("plan");
  const [meet, setMeet] = useState<Partial<Meet> | null>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [evEdit, setEvEdit] = useState<Partial<Ev> | null>(null);
  const [resFor, setResFor] = useState<Ev | null>(null);

  const load = () => fetch("/api/season").then((r) => r.json()).then(setD);
  const loadEv = () => fetch("/api/events").then((r) => r.json()).then(setEv);
  useEffect(() => {
    load();
    loadEv();
  }, []);

  async function post(body: any) {
    const r = await fetch("/api/season", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) setD(await r.json());
  }
  async function postEv(body: any) {
    const r = await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) setEv(await r.json());
  }

  if (!d) return <div className="grid min-h-[60vh] place-items-center"><Spinner /></div>;
  const next = d.meets.find((m) => m.end >= d.today);
  const daysTo = next ? Math.round((Date.parse(next.start) - Date.parse(d.today)) / 86400000) : null;
  const dayMap = new Map(d.days.map((x) => [x.day, x]));

  return (
    <div className="space-y-5">
      <Hero back="/" eyebrow={d.weeks.find((w) => w.weekStart <= d.today && addDaysClient(w.weekStart, 6) >= d.today)?.label ?? ""} title="Season" />

      {next && (
        <section className="rise rise-1 panel-hot relative overflow-hidden p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="eyebrow">Next meet · {next.priority === "A" ? "taper" : next.fullSend ? "full send" : "train through"}</div>
              <div className="mt-1 truncate text-xl font-extrabold wide">{next.name}</div>
              <div className="text-[0.8rem] text-[var(--color-mut)]">
                {fmtDay(next.start, { weekday: "short", day: "numeric", month: "short" })} · {next.course}
              </div>
            </div>
            <div className="text-right">
              <div className="display num grad-text text-[3rem]" style={{ backgroundImage: "linear-gradient(100deg,#ff9a3c,#2ee6d6 55%,#d9ff3a)" }}>
                {daysTo! > 0 ? daysTo : "Now"}
              </div>
              {daysTo! > 0 && <div className="eyebrow">days</div>}
            </div>
          </div>
          {next.priority !== "A" && (
            <button className="btn btn-sm mt-4 w-full" onClick={() => post({ fullSend: next.id, on: !next.fullSend })} style={next.fullSend ? { background: "linear-gradient(100deg,#ff9a3c,#ff5e62)", color: "#1f0c02", borderColor: "transparent" } : {}}>
              {next.fullSend ? "Full send is on — tap to undo" : "Full send — taper for this one"}
            </button>
          )}
        </section>
      )}

      <Segmented
        className="tour-season-tabs rise rise-2"
        options={[
          { value: "plan", label: "Plan" },
          { value: "meets", label: `Meets · ${d.meets.length}` },
          { value: "times", label: "Times" },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === "plan" && (
        <section className="space-y-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-1">
            {Object.entries(PHASE).map(([k, v]) => (
              <span key={k} className="flex items-center gap-1.5 text-[0.68rem] font-bold text-[var(--color-mut)]">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: v.c }} /> {v.label}
              </span>
            ))}
          </div>
          {d.weeks.map((w) => {
            const days = Array.from({ length: 7 }, (_, i) => addDaysClient(w.weekStart, i));
            const meetHere = d.meets.find((m) => days.some((x) => x >= m.start && x <= m.end));
            const isNow = days.includes(d.today);
            const over = d.overrides.some((o) => o.weekStart === w.weekStart);
            return (
              <button
                key={w.weekStart}
                data-tour={isNow ? "season-week" : undefined}
                onClick={() => setWeek(w)}
                className="press panel flex w-full items-center gap-3 p-3 text-left"
                style={isNow ? { borderColor: "color-mix(in oklab, var(--a2) 60%, transparent)", boxShadow: "0 0 24px -8px var(--a2)" } : {}}
              >
                <div className="w-12 shrink-0">
                  <div className="num text-sm font-extrabold">{fmtDay(w.weekStart, { day: "numeric" })}</div>
                  <div className="text-[0.65rem] font-bold uppercase text-[var(--color-dim)]">{fmtDay(w.weekStart, { month: "short" })}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="grid grid-cols-7 gap-1">
                    {days.map((x) => {
                      const p = dayMap.get(x);
                      return (
                        <div
                          key={x}
                          className="h-5 rounded-md"
                          style={{ background: PHASE[p?.phase ?? "build"].c, outline: x === d.today ? "2px solid white" : "none", outlineOffset: 1 }}
                          title={`${x} ${PHASE[p?.phase ?? "build"].label}`}
                        />
                      );
                    })}
                  </div>
                  {meetHere && (
                    <div className="mt-1 flex items-center gap-1 truncate text-[0.72rem] font-bold" style={{ color: "#ffd166" }}>
                      <IconTrophy size={12} /> {meetHere.name}
                    </div>
                  )}
                </div>
                <div className="w-[4.8rem] shrink-0 text-right">
                  {w.lines ? (
                    w.lines.slice(0, 3).map((l, k) => (
                      <span key={k} className="num block truncate text-[0.7rem] font-extrabold" style={{ color: w.mode === "taper" ? "var(--volt-1)" : "var(--color-mut)" }}>
                        {l}
                      </span>
                    ))
                  ) : w.mode === "off" ? (
                    <span className="text-[0.75rem] font-extrabold text-[var(--color-dim)]">No gym</span>
                  ) : w.mode === "taper" ? (
                    <span className="num text-[0.75rem] font-extrabold" style={{ color: "var(--volt-1)" }}>
                      2×3 @80%
                    </span>
                  ) : (
                    <span className="num block text-[0.75rem] font-extrabold">
                      <span style={{ color: "var(--volt-1)" }}>S×{w.strengthReps}</span> <span className="text-[var(--color-mut)]">P×{w.powerReps}</span>
                    </span>
                  )}
                  {w.change && (
                    <span className="block text-[0.62rem] font-bold text-[var(--color-mut)]">
                      {w.change.mode === "taper" ? (d.custom ? "taper" : "2×3") : w.change.mode === "off" ? "off" : "build"} from {fmtDay(w.change.day, { weekday: "short" })}
                    </span>
                  )}
                  {over && <span className="text-[0.6rem] font-bold uppercase tracking-wider text-[var(--color-dim)]">set</span>}
                </div>
              </button>
            );
          })}
        </section>
      )}

      {tab === "meets" && (
        <section className="space-y-2">
          <button className="btn btn-hot w-full" onClick={() => setMeet({ priority: "A", course: "LC", start: d.today, end: d.today })}>
            <IconPlus size={18} /> Add meet
          </button>
          {d.meets.map((m) => (
            <button key={m.id} className="press panel flex w-full items-center gap-3 p-4 text-left" onClick={() => setMeet(m)}>
              <span className="display grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-lg" style={{ background: m.priority === "A" ? "linear-gradient(135deg,#ffd166,#ff9a3c)" : "rgba(255,255,255,.08)", color: m.priority === "A" ? "#1f0c02" : "var(--color-mut)" }}>
                {m.priority}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-extrabold">{m.name}</span>
                <span className="text-[0.78rem] text-[var(--color-mut)]">
                  {fmtDay(m.start, { day: "numeric", month: "short", year: "numeric" })}
                  {m.end !== m.start ? ` – ${fmtDay(m.end, { day: "numeric", month: "short" })}` : ""} · {m.course}
                  {m.fullSend ? " · full send" : ""}
                </span>
              </span>
            </button>
          ))}
        </section>
      )}

      {tab === "times" && ev && (
        <section className="space-y-2">
          <button className="btn btn-hot w-full" onClick={() => setEvEdit({ course: "LC" })}>
            <IconPlus size={18} /> Add event
          </button>
          {ev.events.map((e) => {
            const gap = e.pbMs != null && e.targetMs != null ? e.pbMs - e.targetMs : null;
            const res = ev.results.filter((r) => r.eventId === e.id).slice(0, 4);
            return (
              <div key={e.id} className="panel p-4">
                <div className="flex items-start justify-between gap-3">
                  <button className="min-w-0 text-left" onClick={() => setEvEdit(e)}>
                    <div className="truncate text-base font-extrabold wide">{e.event}</div>
                    <div className="eyebrow">{e.course}</div>
                  </button>
                  <div className="text-right">
                    <div className="display num text-2xl">{fmtMs(e.pbMs)}</div>
                    <div className="num text-[0.72rem] font-bold text-[var(--color-mut)]">
                      {e.targetMs != null ? `target ${fmtMs(e.targetMs)}` : "PB"}
                      {gap != null && (
                        <span style={{ color: gap <= 0 ? "var(--color-good)" : "var(--color-warn)" }}> {gap <= 0 ? "✓" : `+${(gap / 1000).toFixed(2)}`}</span>
                      )}
                    </div>
                  </div>
                </div>
                {res.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {res.map((r) => (
                      <div key={r.id} className="num flex justify-between text-[0.78rem] text-[var(--color-mut)]">
                        <span>
                          {fmtDay(r.day, { day: "numeric", month: "short", year: "2-digit" })}
                          {r.meetName ? ` · ${r.meetName}` : ""}
                        </span>
                        <span className="font-bold" style={{ color: r.timeMs === e.pbMs ? "var(--color-good)" : undefined }}>
                          {fmtMs(r.timeMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <button className="btn btn-sm mt-3 w-full" onClick={() => setResFor(e)}>
                  Add time
                </button>
              </div>
            );
          })}
        </section>
      )}

      <Sheet open={!!meet} onClose={() => setMeet(null)} title={meet?.id ? "Edit meet" : "New meet"}>
        {meet && (
          <MeetForm
            m={meet}
            onSave={async (m) => {
              await post({ meet: m });
              setMeet(null);
            }}
            onDelete={
              meet.id
                ? async () => {
                    await post({ deleteMeet: meet.id });
                    setMeet(null);
                  }
                : undefined
            }
          />
        )}
      </Sheet>

      <Sheet open={!!week} onClose={() => setWeek(null)} title={week ? `Week of ${fmtDay(week.weekStart, { day: "numeric", month: "short" })}` : ""}>
        {week && (
          <WeekForm
            w={week}
            custom={d.custom}
            hasGym={d.hasGym}
            o={d.overrides.find((o) => o.weekStart === week.weekStart)}
            onSave={async (body) => {
              await post(body);
              setWeek(null);
            }}
          />
        )}
      </Sheet>

      <Sheet open={!!evEdit} onClose={() => setEvEdit(null)} title={evEdit?.id ? "Edit event" : "New event"}>
        {evEdit && (
          <EventForm
            e={evEdit}
            onSave={async (e) => {
              await postEv({ event: e });
              setEvEdit(null);
            }}
            onDelete={
              evEdit.id
                ? async () => {
                    await postEv({ deleteEvent: evEdit.id });
                    setEvEdit(null);
                  }
                : undefined
            }
          />
        )}
      </Sheet>

      <Sheet open={!!resFor} onClose={() => setResFor(null)} title={resFor ? `${resFor.event} time` : ""}>
        {resFor && (
          <ResultForm
            e={resFor}
            meets={d.meets}
            today={d.today}
            onSave={async (r) => {
              await postEv({ result: r });
              setResFor(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function MeetForm({ m, onSave, onDelete }: { m: Partial<Meet>; onSave: (m: Partial<Meet>) => void; onDelete?: () => void }) {
  const [f, setF] = useState(m);
  return (
    <div className="space-y-4">
      <input className="field" placeholder="Meet name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[0.7rem] font-bold text-[var(--color-mut)]">
          First day
          <input type="date" className="field mt-1 [color-scheme:dark]" value={f.start ?? ""} onChange={(e) => setF({ ...f, start: e.target.value, end: f.end && f.end >= e.target.value ? f.end : e.target.value })} />
        </label>
        <label className="text-[0.7rem] font-bold text-[var(--color-mut)]">
          Last day
          <input type="date" className="field mt-1 [color-scheme:dark]" value={f.end ?? ""} onChange={(e) => setF({ ...f, end: e.target.value })} />
        </label>
      </div>
      <Segmented options={[{ value: "LC", label: "Long course" }, { value: "SC", label: "Short course" }]} value={(f.course ?? "LC") as "LC" | "SC"} onChange={(v) => setF({ ...f, course: v })} />
      <div>
        <div className="eyebrow mb-2">Priority</div>
        <Segmented
          options={[
            { value: "A", label: "A · Taper" },
            { value: "B", label: "B · Train through" },
            { value: "C", label: "C · Practice" },
          ]}
          value={(f.priority ?? "A") as "A" | "B" | "C"}
          onChange={(v) => setF({ ...f, priority: v })}
        />
      </div>
      <div className="flex gap-2">
        {onDelete && (
          <button className="btn" onClick={onDelete}>
            Delete
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={!f.name || !f.start} onClick={() => onSave(f)}>
          Save meet
        </button>
      </div>
    </div>
  );
}

function WeekForm({ w, o, onSave, custom, hasGym }: { w: Week; custom: boolean; hasGym: boolean; o?: { strengthReps?: number; powerReps?: number; off?: boolean }; onSave: (b: any) => void }) {
  const [sr, setSr] = useState<number>(o?.strengthReps ?? w.strengthReps);
  const [pr, setPr] = useState<number>(o?.powerReps ?? w.powerReps);
  const [off, setOff] = useState(!!o?.off);
  if (!hasGym) return <p className="text-sm text-[var(--color-mut)]">Set up a gym plan and its weeks show here.</p>;
  if (w.mode !== "build" && !(custom && o?.off))
    return <p className="text-sm text-[var(--color-mut)]">{w.mode === "taper" ? custom ? `Taper week: ${w.lines?.[0] ?? ""}.` : "Taper week: everything 2 × 3 at 80%." : "No gym — the meet's too close."}</p>;
  return (
    <div className="space-y-4">
      {!custom && <><div>
        <div className="eyebrow mb-2">S1 · Strength reps</div>
        <Segmented options={[8, 5, 3].map((n) => ({ value: String(n), label: `× ${n}` }))} value={String(sr)} onChange={(v) => setSr(Number(v))} />
      </div>
      <div>
        <div className="eyebrow mb-2">S2 · S3 · Power wave</div>
        <Segmented options={[3, 4, 5].map((n) => ({ value: String(n), label: `× ${n}` }))} value={String(pr)} onChange={(v) => setPr(Number(v))} />
      </div></>}
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" className="h-5 w-5 accent-[var(--a1)]" checked={off} onChange={(e) => setOff(e.target.checked)} /> Week off
      </label>
      {!custom && <p className="text-[0.75rem] text-[var(--color-dim)]">Weeks after this follow on from it.</p>}
      <div className="flex gap-2">
        {o && (
          <button className="btn" onClick={() => onSave({ clearWeek: w.weekStart })}>
            Reset
          </button>
        )}
        <button className="btn btn-hot flex-1" onClick={() => onSave({ week: { weekStart: w.weekStart, strengthReps: sr, powerReps: pr, off } })}>
          Save week
        </button>
      </div>
    </div>
  );
}

const COMMON = ["50 Free", "100 Free", "200 Free", "400 Free", "50 Fly", "100 Fly", "200 Fly", "50 Back", "100 Back", "200 Back", "50 Breast", "100 Breast", "200 Breast", "200 IM", "400 IM"];

function EventForm({ e, onSave, onDelete }: { e: Partial<Ev>; onSave: (e: any) => void; onDelete?: () => void }) {
  const [name, setName] = useState(e.event ?? "");
  const [course, setCourse] = useState<"LC" | "SC">((e.course as any) ?? "LC");
  const [target, setTarget] = useState(e.targetMs != null ? fmtMs(e.targetMs) : "");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {COMMON.map((c) => (
          <button key={c} className="chip" data-on={name === c} onClick={() => setName(c)}>
            {c}
          </button>
        ))}
      </div>
      <input className="field" placeholder="Event" value={name} onChange={(x) => setName(x.target.value)} />
      <Segmented options={[{ value: "LC", label: "LC" }, { value: "SC", label: "SC" }]} value={course} onChange={setCourse} />
      <input className="field num" placeholder="Target time (e.g. 54.90)" value={target} onChange={(x) => setTarget(x.target.value)} />
      <div className="flex gap-2">
        {onDelete && (
          <button className="btn" onClick={onDelete}>
            Delete
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={!name} onClick={() => onSave({ id: e.id, event: name, course, target })}>
          Save
        </button>
      </div>
    </div>
  );
}

function ResultForm({ e, meets, today, onSave }: { e: Ev; meets: Meet[]; today: string; onSave: (r: any) => void }) {
  const recent = meets.filter((m) => m.start <= today).slice(-6).reverse();
  const [meetId, setMeetId] = useState<string | null>(recent[0]?.id ?? null);
  const [day, setDay] = useState(recent[0]?.start ?? today);
  const [time, setTime] = useState("");
  return (
    <div className="space-y-4">
      {recent.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {recent.map((m) => (
            <button
              key={m.id}
              className="chip"
              data-on={meetId === m.id}
              onClick={() => {
                setMeetId(m.id);
                setDay(m.start);
              }}
            >
              {m.name}
            </button>
          ))}
          <button className="chip" data-on={meetId == null} onClick={() => setMeetId(null)}>
            Other
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <input type="date" className="field [color-scheme:dark]" value={day} onChange={(x) => setDay(x.target.value)} />
        <input className="field num" inputMode="decimal" placeholder="58.32" value={time} onChange={(x) => setTime(x.target.value)} autoFocus />
      </div>
      <button className="btn btn-hot w-full" disabled={!time} onClick={() => onSave({ eventId: e.id, meetId, day, time })}>
        Save time
      </button>
    </div>
  );
}
