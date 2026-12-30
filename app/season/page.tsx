"use client";

import { useEffect, useState } from "react";
import { Hero, Segmented, Spinner, fmtDay, addDaysClient } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { IconGym, IconPlus, IconSwim, IconTrash, IconTrophy } from "../ui/icons";
import { blockOn, itemsOn, partsText, type Block, type BlockItem, type TaperWeek, type Part, type Track, type WeekPlan } from "@/lib/gymweek";
import { trackOn, type GymTaper } from "@/lib/gymcustom";
import { nextTaperMeet } from "@/lib/season";
import { Parts, Small, type Num, type PartDraft } from "../ui/parts";
import { TaperCard } from "../ui/taper";

type Meet = { id: string; name: string; start: string; end: string; course: "SC" | "LC"; priority: "A" | "B" | "C"; fullSend?: boolean; fullSendFrom?: string | null; venue: string | null };
type Week = { weekStart: string; mode: "build" | "taper" | "off"; strengthReps: number; powerReps: number; waveCycle: number; source: string; lines?: string[]; label: string; /** From a taper set up week by week. */ set?: TaperWeek | null; change: { day: string; mode: "build" | "taper" | "off" } | null };
type Day = { day: string; phase: string; volumePct: number; meet: string | null };
type Over = { weekStart: string; strengthReps?: number; powerReps?: number; off?: boolean; plan?: WeekPlan | null };
type Season = { today: string; custom: boolean; hasGym: boolean; waveAnchor: string; meets: Meet[]; overrides: Over[]; blocks: Block[]; sessions: { id: string; name: string; track: Track; trackFrom?: string }[]; taper: GymTaper; weeks: Week[]; days: Day[] };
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
  const [block, setBlock] = useState<Draft | null>(null);
  const [taper, setTaper] = useState(false);
  const [evEdit, setEvEdit] = useState<Partial<Ev> | null>(null);
  const [resFor, setResFor] = useState<Ev | null>(null);

  const load = () => fetch("/api/season").then((r) => r.json()).then(setD);
  const loadEv = () => fetch("/api/events").then((r) => r.json()).then(setEv);
  useEffect(() => {
    load();
    loadEv();
  }, []);

  /** What went wrong, or null once it's saved. */
  async function post(body: any): Promise<string | null> {
    try {
      const r = await fetch("/api/season", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return j.error || "Didn't save — try again.";
      setD(j);
      return null;
    } catch {
      return "Didn't save — try again.";
    }
  }
  const newBlock = (): Draft => {
    const last = d!.blocks[d!.blocks.length - 1];
    const start = last && last.end >= d!.today ? addDaysClient(last.end, 1) : d!.weeks.find((w) => w.weekStart > d!.today)?.weekStart ?? d!.today;
    return { name: `Block ${d!.blocks.length + 1}`, start, end: addDaysClient(start, 13), days: last ? structuredClone(last.days) : Array.from({ length: 7 }, () => []) };
  };
  async function postEv(body: any) {
    const r = await fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) setEv(await r.json());
  }

  if (!d) return <div className="grid min-h-[60vh] place-items-center"><Spinner /></div>;
  const next = d.meets.find((m) => m.end >= d.today);
  const daysTo = next ? Math.round((Date.parse(next.start) - Date.parse(d.today)) / 86400000) : null;
  const thisWeek = d.weeks.find((w) => w.weekStart <= d.today && addDaysClient(w.weekStart, 6) >= d.today);
  const dayMap = new Map(d.days.map((x) => [x.day, x]));

  return (
    <div className="space-y-5">
      <Hero back="/" eyebrow={d.overrides.find((o) => o.weekStart === thisWeek?.weekStart)?.plan?.focus ?? (thisWeek?.lines ?? [thisWeek?.label]).join(" · ")} title="Season" />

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
          <div data-tour="season-blocks" className="flex flex-wrap gap-1.5 pb-1 pt-1.5">
            {d.blocks.filter((b) => b.end >= d.weeks[0].weekStart).map((b) => (
              <button key={b.id} className="chip" data-on={b.start <= d.today && d.today <= b.end} onClick={() => setBlock(b)}>
                {b.name} · {span(b)}
              </button>
            ))}
            <button className="chip" onClick={() => setBlock(newBlock())}>
              <IconPlus size={13} /> Timetable
            </button>
            <button className="chip" onClick={() => setTaper(true)}>
              Taper
            </button>
          </div>
          {d.weeks.map((w) => {
            const days = Array.from({ length: 7 }, (_, i) => addDaysClient(w.weekStart, i));
            const meetHere = d.meets.find((m) => days.some((x) => x >= m.start && x <= m.end));
            const isNow = days.includes(d.today);
            const o = d.overrides.find((x) => x.weekStart === w.weekStart);
            const about = [o?.plan?.focus, o?.plan?.effort ? `RPE ${o.plan.effort}` : null].filter(Boolean).join(" · ");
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
                  {about && <div className="mt-1 truncate text-[0.72rem] font-bold text-[var(--color-mut)]">{about}</div>}
                  {meetHere && (
                    <div className="mt-1 flex items-center gap-1 truncate text-[0.72rem] font-bold" style={{ color: "#ffd166" }}>
                      <span className="shrink-0"><IconTrophy size={12} /></span> <span className="truncate">{meetHere.name}</span>
                    </div>
                  )}
                </div>
                <div className="w-[5rem] shrink-0 text-right">
                  {w.lines ? (
                    w.lines.slice(0, 3).map((l, k) => (
                      <span key={k} className="num block truncate text-[0.68rem] font-extrabold"  style={{ letterSpacing: 0, wordSpacing: "0.12em", color: w.mode === "taper" ? "var(--volt-1)" : "var(--color-mut)" }}>
                        {l}
                      </span>
                    ))
                  ) : w.mode === "off" ? (
                    <span className="text-[0.75rem] font-extrabold text-[var(--color-dim)]">No gym</span>
                  ) : (
                    <span className="num block text-[0.75rem] font-extrabold">
                      <span style={{ color: "var(--volt-1)" }}>S×{w.strengthReps}</span> <span className="text-[var(--color-mut)]">P×{w.powerReps}</span>
                    </span>
                  )}
                  {w.change && (
                    <span className="block text-[0.62rem] font-bold text-[var(--color-mut)]">
                      {w.change.mode === "taper" ? "taper" : w.change.mode === "off" ? "off" : "build"} from {fmtDay(w.change.day, { weekday: "short" })}
                    </span>
                  )}
                  {o && !about && <span className="block text-[0.6rem] font-bold uppercase tracking-wider text-[var(--color-dim)]">set</span>}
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
            key={week.weekStart}
            w={week}
            d={d}
            onBlock={(b) => (setWeek(null), setBlock(b))}
            onSave={async (body) => {
              const e = await post(body);
              if (!e) setWeek(null);
              return e;
            }}
          />
        )}
      </Sheet>

      <Sheet open={!!block} onClose={() => setBlock(null)} title={block?.id ? "Edit timetable" : "New timetable"} wide>
        {block && (
          <BlockForm
            key={block.id ?? "new"}
            b={block}
            sessions={d.sessions}
            onSave={async (body) => {
              const e = await post(body);
              if (!e) setBlock(null);
              return e;
            }}
          />
        )}
      </Sheet>

      <Sheet open={taper} onClose={() => setTaper(false)} title="Before a meet">
        <TaperCard
          bare
          t={d.taper}
          meet={nextTaperMeet(d.today, d.meets)}
          tracks={d.hasGym ? (["strength", "power"] as Track[]).filter((t) => d.sessions.some((x) => x.track === t)) : []}
          onSave={async (t) => {
            try {
              const r = await fetch("/api/gym/plan", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ taper: t }) });
              if (!r.ok) return (await r.json().catch(() => ({}))).error || "Didn't save — try again.";
              await load();
              return null;
            } catch {
              return "Didn't save — try again.";
            }
          }}
        />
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

type Draft = Omit<Block, "id"> & { id?: number };
const span = (b: { start: string; end: string }) => {
  const same = b.start.slice(0, 7) === b.end.slice(0, 7);
  return `${fmtDay(b.start, same ? { day: "numeric" } : { day: "numeric", month: "short" })}–${fmtDay(b.end, { day: "numeric", month: "short" })}`;
};

function WeekForm({ w, d, onSave, onBlock }: { w: Week; d: Season; onSave: (b: any) => Promise<string | null>; onBlock: (b: Block) => void }) {
  const o = d.overrides.find((x) => x.weekStart === w.weekStart);
  const saved = (x: Over | undefined, t: Track): PartDraft[] | null => {
    const parts = x?.plan?.[t];
    if (parts?.length) return parts;
    // Weeks set before they could hold more than reps.
    const reps = x && !x.plan ? (t === "strength" ? x.strengthReps : x.powerReps) : null;
    return reps ? [{ sets: 3, reps, load: "normal", value: null }] : null;
  };
  const [line, setLine] = useState<Record<Track, PartDraft[] | null>>({ strength: saved(o, "strength"), power: saved(o, "power") });
  const [focus, setFocus] = useState(o?.plan?.focus ?? "");
  const [effort, setEffort] = useState<Num>(o?.plan?.effort ?? null);
  const [volume, setVolume] = useState<Num>(o?.plan?.volume ?? null);
  const [note, setNote] = useState(o?.plan?.note ?? "");
  const [off, setOff] = useState(!!o?.off);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (body: any) => {
    setBusy(true);
    setErr((await onSave(body)) ?? "");
    setBusy(false);
  };
  /** What it would be without anything written, for the owner's plan. Others have their cycles. */
  const wrote = !!(saved(o, "strength") || saved(o, "power"));
  const auto = (t: Track): PartDraft[] =>
    w.set?.[t].length ? w.set[t]
      : w.mode === "taper" && !wrote && !d.taper.weeks ? [{ sets: d.taper.sets, reps: d.taper.reps ?? 3, load: "pct", value: d.taper.pct }]
        : [{ sets: 3, reps: d.custom ? 5 : t === "strength" ? w.strengthReps : w.powerReps, load: "normal", value: null }];
  const autoText = (t: Track) =>
    w.set?.off ? "No gym" : w.set?.[t].length ? partsText(w.set[t]) : wrote ? "Automatic"
      : d.custom ? (w.mode === "build" ? "As in your plan" : w.lines?.[0] ?? "") : w.mode === "off" ? "No gym" : partsText(auto(t) as Part[]);

  /** Which sessions each line is for, that week. A line nobody follows isn't shown. */
  const follows = (t: Track) => d.sessions.filter((s) => trackOn({ ...s, exercises: [] }, w.weekStart) === t).map((s) => s.name);
  const tracks = (["strength", "power"] as Track[]).filter((t) => follows(t).length || line[t]);
  const before = d.overrides.find((x) => x.weekStart === addDaysClient(w.weekStart, -7));
  const focuses = [...new Set(d.overrides.flatMap((x) => (x.plan?.focus ? [x.plan.focus] : [])))].filter((x) => x !== focus).slice(0, 6);
  const days = Array.from({ length: 7 }, (_, i) => addDaysClient(w.weekStart, i));
  const b = days.map((x) => blockOn(x, d.blocks)).find(Boolean);
  const nameOf = (id: string | null) => d.sessions.find((x) => x.id === id)?.name ?? "Gym";

  return (
    <div className="space-y-5">
      {b && (
        <button className="sunk press block w-full space-y-1 p-3 text-left" onClick={() => onBlock(b)}>
          <span className="eyebrow mb-1.5 block">{b.name}</span>
          {days.map((x) => {
            const items = itemsOn(x, d.blocks);
            return (
              <span key={x} className="flex gap-3 text-[0.8rem]">
                <span className="w-8 shrink-0 font-bold text-[var(--color-dim)]">{fmtDay(x, { weekday: "short" })}</span>
                <span className="min-w-0 flex-1 text-[var(--color-mut)]">
                  {items?.length ? items.map((y, i) => (
                    <span key={i} className="block">
                      <span style={{ color: y.type === "gym" ? "var(--volt-1)" : "var(--lane-1)" }}>{y.type === "gym" ? "Gym" : "Swim"}</span> {y.half.toUpperCase()} · {y.type === "gym" ? nameOf(y.session) : y.label || "Swim"}
                    </span>
                  )) : "Off"}
                </span>
              </span>
            );
          })}
        </button>
      )}

      {before && (
        <button
          className="btn btn-sm w-full"
          onClick={() => {
            setLine({ strength: saved(before, "strength"), power: saved(before, "power") });
            setFocus(before.plan?.focus ?? "");
            setEffort(before.plan?.effort ?? null);
            setVolume(before.plan?.volume ?? null);
            setOff(!!before.off);
          }}
        >
          Copy the week before
        </button>
      )}

      <div>
        <div className="eyebrow mb-2">Swimming</div>
        <input className="field" placeholder="Focus, like Race prep" aria-label="Swimming focus" value={focus} onChange={(e) => setFocus(e.target.value)} />
        {focuses.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {focuses.map((x) => <button key={x} className="chip" onClick={() => setFocus(x)}>{x}</button>)}
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Small label="Volume, % of normal" placeholder="Automatic" value={volume} onChange={setVolume} />
          <Small label="Week's effort, RPE" placeholder="1 to 10" value={effort} onChange={setEffort} />
        </div>
      </div>

      {d.hasGym && (
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="h-5 w-5 accent-[var(--a1)]" checked={off} onChange={(e) => setOff(e.target.checked)} /> No gym this week
        </label>
      )}

      {d.hasGym && !off && tracks.map((t) => (
        <div key={t}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="eyebrow block">Gym · {t === "strength" ? "Strength" : "Power"}</span>
              <span className="mt-0.5 block truncate text-[0.75rem] text-[var(--color-dim)]">{follows(t).join(", ")}</span>
            </span>
            <button className="chip shrink-0" onClick={() => setLine({ ...line, [t]: line[t] ? null : auto(t) })}>
              {line[t] ? "Use automatic" : "Change"}
            </button>
          </div>
          {line[t] ? <Parts name={t} parts={line[t]!} onChange={(x) => setLine({ ...line, [t]: x })} /> : <div className="num text-base font-extrabold">{autoText(t)}</div>}
        </div>
      ))}

      <textarea className="field min-h-[64px]" placeholder="Notes" aria-label="Notes" value={note} onChange={(e) => setNote(e.target.value)} />

      {err && <p className="text-sm font-semibold text-[var(--color-bad)]" role="alert">{err}</p>}
      <div className="flex gap-2">
        {o && (
          <button className="btn" disabled={busy} onClick={() => save({ clearWeek: w.weekStart })}>
            Reset
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={busy} onClick={() => save({ week: { weekStart: w.weekStart, strength: line.strength ?? [], power: line.power ?? [], focus, effort, volume, note, off } })}>
          Save week
        </button>
      </div>
    </div>
  );
}

function BlockForm({ b: init, sessions, onSave }: { b: Draft; sessions: { id: string; name: string }[]; onSave: (b: any) => Promise<string | null> }) {
  const [b, setB] = useState(init);
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const setDay = (i: number, items: BlockItem[]) => setB({ ...b, days: Array.from({ length: 7 }, (_, j) => (j === i ? items : b.days[j] ?? [])) });
  const save = async (body: any) => {
    setBusy(true);
    setErr((await onSave(body)) ?? "");
    setBusy(false);
  };
  return (
    <div className="space-y-5">
      <input className="field" placeholder="Name" aria-label="Block name" value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        {(["start", "end"] as const).map((k) => (
          <label key={k} className="min-w-0 text-[0.7rem] font-bold text-[var(--color-mut)]">
            {k === "start" ? "First day" : "Last day"}
            <input type="date" className="field mt-1 min-w-0 [color-scheme:dark]" value={b[k]} onChange={(e) => setB({ ...b, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="space-y-2">
        {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name, i) => {
          const items = b.days[i] ?? [];
          const set = (k: number, x: Partial<BlockItem>) => setDay(i, items.map((y, j) => (j === k ? { ...y, ...x } : y)));
          return (
            <div key={name} className="sunk p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold">{name}</span>
                <span className="flex gap-1.5">
                  <button className="chip" aria-label={`Add a swim on ${name}`} onClick={() => setDay(i, [...items, { type: "swim", half: "pm", label: "", session: null }])}>
                    <IconPlus size={12} /> Swim
                  </button>
                  {sessions.length > 0 && (
                    <button className="chip" aria-label={`Add gym on ${name}`} onClick={() => setDay(i, [...items, { type: "gym", half: "am", label: "", session: sessions[0].id }])}>
                      <IconPlus size={12} /> Gym
                    </button>
                  )}
                </span>
              </div>
              {items.map((x, k) => (
                <div key={k} className="mt-2 flex items-center gap-2">
                  <span className="shrink-0" style={{ color: x.type === "gym" ? "var(--volt-1)" : "var(--lane-1)" }}>{x.type === "gym" ? <IconGym size={18} /> : <IconSwim size={18} />}</span>
                  <button className="chip shrink-0" aria-label={`${name} ${x.type} is ${x.half}, change`} onClick={() => set(k, { half: x.half === "am" ? "pm" : "am" })}>
                    {x.half.toUpperCase()}
                  </button>
                  {x.type === "gym" ? (
                    <select className="field min-h-[42px] min-w-0 flex-1 py-1.5 [color-scheme:dark]" aria-label={`${name} gym session`} value={x.session ?? ""} onChange={(e) => set(k, { session: e.target.value })}>
                      {!sessions.some((s) => s.id === x.session) && <option value={x.session ?? ""}>Pick a session</option>}
                      {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  ) : (
                    <input className="field min-h-[42px] min-w-0 flex-1 py-1.5" placeholder="Where and what" aria-label={`${name} swim`} value={x.label} onChange={(e) => set(k, { label: e.target.value })} />
                  )}
                  <button className="btn btn-icon btn-sm btn-ghost shrink-0" aria-label={`Remove ${name} ${x.type}`} onClick={() => setDay(i, items.filter((_, j) => j !== k))}>
                    <IconTrash size={15} />
                  </button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {err && <p className="text-sm font-semibold text-[var(--color-bad)]" role="alert">{err}</p>}
      <div className="flex gap-2">
        {b.id && (
          <button className="btn" disabled={busy} onClick={() => (sure ? save({ deleteBlock: b.id }) : setSure(true))}>
            {sure ? "Really delete?" : "Delete"}
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={busy} onClick={() => save({ block: b })}>
          Save timetable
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
