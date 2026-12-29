"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Hero, MacroChips, MacroDonut, MacroLine, MiniSplit, Segmented, Waiting, addDaysClient, fmtDay, MACRO_COLOUR } from "./ui/bits";
import { getJson } from "./ui/net";
import { add, apply, flush, overlay, waiting, type Change } from "./ui/dayqueue";
import { Sheet } from "./ui/sheet";
import { GetStarted, Tour } from "./ui/tour";
import { IconCheck, IconChevron, IconEye, IconGym, IconMoon, IconClose, IconPill, IconScale, IconSwim, IconTreat, IconTrophy } from "./ui/icons";
import type { Today } from "@/lib/lane";
import type { TopUp, TopUpMeal } from "@/lib/topup";
import type { DayKind, Focus, PlannedSlot, Slot } from "@/lib/day";
import { DAY_KINDS, FOCUS } from "@/lib/day";

type Lib = { recipes: { id: number; name: string; slots: Slot[]; items: { foodId: number }[] }[]; foods: { id: number; name: string }[] };

function KindIcon({ kind, size = 18 }: { kind: DayKind; size?: number }) {
  const swim = <IconSwim size={size} />;
  const gym = <IconGym size={size} />;
  const parts: React.ReactNode[] =
    kind === "rest"
      ? [<IconMoon key="m" size={size} />]
      : kind === "gala"
        ? [<IconTrophy key="t" size={size} />]
        : kind === "gym"
          ? [gym]
          : [
              ...Array.from({ length: kind.startsWith("double") ? 2 : 1 }, (_, i) => <span key={`s${i}`}>{swim}</span>),
              ...(kind.endsWith("gym") ? [<span key="g" style={{ color: "var(--volt-1)" }}>{gym}</span>] : []),
            ];
  return <span className="inline-flex items-center gap-0.5">{parts}</span>;
}

const TREATS = [
  { label: "Pizza", kcal: 1100 },
  { label: "Burger & fries", kcal: 1250 },
  { label: "Chinese takeaway", kcal: 1100 },
  { label: "Christmas dinner", kcal: 1500 },
  { label: "Nando's", kcal: 1000 },
  { label: "Dessert", kcal: 450 },
];

/** Today in the UK, rolling over at 3 a.m. */
function todayNow() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(Date.now() - 3 * 3600_000));
}
const clockNow = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

export default function Fuel() {
  const [day, setDay] = useState<string | null>(null);
  const [t, setT] = useState<Today | null>(null);
  const [lib, setLib] = useState<Lib | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | "focus" | "treat" | "energy" | "extra" | { swap: PlannedSlot }>(null);
  const [pickKind, setPickKind] = useState(false);
  const router = useRouter();

  const [unsent, setUnsent] = useState(false);
  const shown = useRef<string | null>(null);
  const saves = useRef(0);

  const show = useCallback((j: Today) => {
    shown.current = j.day;
    setT(j);
    setDay(j.day);
  }, []);

  /** Send anything waiting; each answer is the day as saved. */
  const sync = useCallback(async () => {
    const done = await flush((j) => {
      saves.current++;
      if (j.day === shown.current) show(j);
    });
    setUnsent(!done);
    return done;
  }, [show]);

  const load = useCallback(
    async (d?: string) => {
      setErr(false);
      try {
        for (;;) {
          const before = saves.current;
          const j = await getJson<Today>(`/api/today${d ? `?day=${d}` : ""}`);
          if (before !== saves.current) continue; // something saved meanwhile, so this copy is already old
          show(overlay(j));
          break;
        }
      } catch {
        setErr(true);
      }
      if (waiting()) sync();
    },
    [show, sync]
  );

  useEffect(() => {
    const again = () => load(day ?? undefined);
    window.addEventListener("lane:data", again);
    return () => window.removeEventListener("lane:data", again);
  }, [load, day]);

  useEffect(() => {
    load();
    getJson("/api/library").then(setLib).catch(() => {});
  }, [load]);

  // Coming back to the app: move on if the day has rolled over, and send anything left.
  const opened = useRef(todayNow());
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible") return;
      const now = todayNow();
      if (now !== opened.current) {
        const was = opened.current;
        opened.current = now;
        if (shown.current === was || !shown.current) load();
      }
      if (waiting()) sync();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    const timer = setInterval(back, 10_000);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      clearInterval(timer);
    };
  }, [load, sync]);

  /** Shows at once, is kept on the phone, and is sent until the server has it. */
  function change(body: Change) {
    if (!day) return Promise.resolve(false);
    add(day, body);
    setT((x) => (x && x.day === day ? apply(x, body) : x));
    return sync();
  }

  async function put(body: Change) {
    setBusy(true);
    await change(body);
    setBusy(false);
  }

  async function setFocus(body: { focus?: Focus; focusAuto?: boolean }) {
    await fetch("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    load(day ?? undefined);
  }

  const today = todayNow();
  const guide = t?.guide ?? null;
  const setUp = !guide || guide.setup;
  useEffect(() => {
    if (!setUp) router.replace("/welcome");
  }, [setUp, router]);

  /** Remember a first-time prompt as seen. */
  function seen(g: { tour?: boolean; hidden?: boolean; noGym?: boolean }) {
    setT((x) => (x?.guide ? { ...x, guide: { ...x.guide, ...g } } : x));
    fetch("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ guide: g }) }).catch(() => {});
  }

  if (!t || !setUp) {
    return <Waiting failed={err} retry={() => load(day ?? undefined)} />;
  }

  const plan = t.plan;
  const offer = t.topUp && t.topUp.added == null && t.day >= today ? t.topUp : null;
  const rel = t.day === today ? "Today" : t.day === addDaysClient(today, 1) ? "Tomorrow" : t.day === addDaysClient(today, -1) ? "Yesterday" : null;
  const kind = DAY_KINDS.find((k) => k.id === t.row.kind)!;

  // Timeline: meals and sessions, in time order where times are known.
  type Row = { key: string; at: string | null; order: number } & ({ type: "meal"; s: PlannedSlot } | { type: "swim" | "gym"; at: string | null; idx: number });
  const rows: Row[] = [];
  if (plan) {
    plan.slots.forEach((s, i) => rows.push({ key: `m${i}`, type: "meal", s, at: s.at, order: i * 10 }));
  }
  // Put sessions right before their pre/post feeds.
  t.row.sessions.forEach((s, i) => {
    const anchorSlot = s.type === "swim" ? "post_swim" : "post_gym";
    const posts = rows.filter((r) => r.type === "meal" && r.s.slot === anchorSlot);
    const target = s.type === "swim" ? posts[t.row.sessions.filter((x, j) => x.type === "swim" && j < i).length] : posts[0];
    const order = target ? target.order - 5 : 1000 + i;
    rows.push({ key: `s${i}`, type: s.type, at: s.at, idx: i, order });
  });
  rows.sort((a, b) => a.order - b.order);

  return (
    <div className="space-y-5">
      <Hero
        eyebrow={
          <span className="inline-flex items-center gap-1">
            <button className="hit -ml-1 rounded-full p-1 text-[var(--color-mut)]" aria-label="Previous day" onClick={() => load(addDaysClient(t.day, -1))}>
              <IconChevron dir="left" size={14} />
            </button>
            {rel ? `${rel} · ` : ""}
            {fmtDay(t.day, { weekday: "long", day: "numeric", month: "short" })}
            <button className="hit rounded-full p-1 text-[var(--color-mut)]" aria-label="Next day" onClick={() => load(addDaysClient(t.day, 1))}>
              <IconChevron size={14} />
            </button>
          </span>
        }
        title="Fuel"
      />

      {guide && !guide.hidden && <GetStarted g={guide} onHide={() => seen({ hidden: true })} onNoGym={() => seen({ noGym: true })} />}
      {guide && !guide.tour && <Tour onDone={() => (window.scrollTo({ top: 0, behavior: "smooth" }), seen({ tour: true }))} />}

      {/* ---- What kind of day ------------------------------------------------ */}
      {!t.row.set || pickKind ? (
        <section data-tour="day" className="rise rise-1 panel-hot p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-lg font-extrabold wide">What's {rel === "Today" ? "today" : "the day"}?</div>

            </div>
            {pickKind && (
              <button className="btn btn-sm btn-ghost" onClick={() => setPickKind(false)}>
                Done
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DAY_KINDS.map((k) => {
              const on = k.id === t.row.kind;
              return (
                <button
                  key={k.id}
                  disabled={busy}
                  onClick={async () => {
                    await put({ kind: k.id });
                    setPickKind(false);
                  }}
                  className="press relative overflow-hidden rounded-2xl border p-3 text-left"
                  style={{
                    borderColor: on ? "color-mix(in oklab, var(--a1) 60%, transparent)" : "var(--color-line)",
                    background: on ? "linear-gradient(140deg, color-mix(in oklab, var(--a1) 24%, transparent), transparent)" : "rgba(255,255,255,.03)",
                  }}
                >
                  <div className="opacity-90" style={{ color: on ? "var(--a1)" : "var(--color-mut)" }}><KindIcon kind={k.id} /></div>
                  <div className="mt-1 text-sm font-extrabold">{k.label}</div>
                </button>
              );
            })}
          </div>
        </section>
      ) : (
        <section data-tour="day" className="rise rise-1 flex flex-wrap items-center gap-2">
          <button className="chip press" data-on="true" onClick={() => setPickKind(true)}>
            <KindIcon kind={t.row.kind} size={14} /> {kind.label}
            <IconChevron dir="down" size={12} />
          </button>
          {t.row.sessions.map((s, i) => (
            <span key={i} className="chip" style={{ color: s.type === "swim" ? "var(--lane-1)" : "var(--volt-1)" }}>
              {s.type === "swim" ? <IconSwim size={14} /> : <IconGym size={14} />}
              {s.type === "swim" ? (t.row.sessions.filter((x) => x.type === "swim").length > 1 ? (s.slot === "am" ? "AM swim" : "PM swim") : "Swim") : "Gym"}
              <TimeTap
                value={s.at}
                custom
                label={s.type === "swim" ? "swim time" : "gym time"}
                onChange={(v) => put({ sessions: t.row.sessions.map((x, j) => (j === i ? { ...x, at: v } : x)) })}
              />
            </span>
          ))}
          {t.swimDay.phase !== "build" && (
            <Link href="/season" className="chip" style={{ color: "var(--lane-1)" }}>
              {t.swimDay.label}
            </Link>
          )}
        </section>
      )}

      {/* ---- The day's numbers --------------------------------------------- */}
      {plan ? (
        <section data-tour="numbers" className="rise rise-2 panel overflow-hidden p-5">
          <div className="grid items-center gap-5 sm:grid-cols-[auto_1fr]">
            <button className="press mx-auto" onClick={() => setSheet("energy")} aria-label="How this was worked out">
              <MacroDonut m={plan.target} />
            </button>
            <div className="space-y-3">
              <MacroLine name="Protein" value={plan.totals.protein} target={plan.target.protein} colour={MACRO_COLOUR.protein} perKg={plan.perKg.protein} />
              <MacroLine name="Carbs" value={plan.totals.carbs} target={plan.target.carbs} colour={MACRO_COLOUR.carbs} perKg={plan.perKg.carbs} />
              <MacroLine name="Fat" value={plan.totals.fat} target={plan.target.fat} colour={MACRO_COLOUR.fat} perKg={plan.perKg.fat} />
            </div>
          </div>
          <button
            onClick={() => setSheet("focus")}
            className="press mt-5 flex w-full items-center gap-3 rounded-2xl border border-[var(--color-line)] bg-black/20 p-3 text-left"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: "linear-gradient(120deg,var(--a1),var(--a2))", color: "var(--a-ink)" }}>
              <span className="display text-sm">{FOCUS[plan.focus].label[0]}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold">
                {FOCUS[plan.focus].label}
                <span className="font-semibold text-[var(--color-mut)]"> · {t.focusAuto ? "auto" : "you chose"}</span>
              </span>
              <span className="block truncate text-[0.78rem] text-[var(--color-mut)]">
                {t.coach.headline}
              </span>
            </span>
            <IconChevron size={16} className="text-[var(--color-mut)]" />
          </button>
          {plan.notes.filter((n) => !(offer && / kcal short/.test(n))).map((n) => (
            <p key={n} className="mt-2 text-[0.78rem] text-[var(--color-warn)]">
              {n}
            </p>
          ))}
        </section>
      ) : (
        <section className="rise rise-2 panel-hot p-5">
          <div className="text-lg font-extrabold wide">Treat day 🎉</div>

          <button className="btn btn-sm mt-3" onClick={() => put({ treat: null })}>
            Back to the plan
          </button>
        </section>
      )}

      {offer && <TopUpCard t={offer} busy={busy} onAdd={(id) => put({ extra: id })} onOther={() => setSheet("extra")} />}

      {/* ---- Timeline -------------------------------------------------------- */}
      {plan && (
        <section className="relative space-y-3">
          {unsent && <p className="text-center text-[0.8rem] font-bold text-[var(--color-warn)]">Not saved yet — still trying</p>}
          <div className="absolute bottom-6 left-[19px] top-6 w-px bg-gradient-to-b from-transparent via-white/10 to-transparent" aria-hidden />
          {rows.map((r, i) =>
            r.type === "meal" ? (
              <MealCard key={r.key} s={r.s.key === "snack" ? { ...r.s, label: "Extra" } : r.s} i={i} custom={!!(t.row.times as any)?.[r.s.key]} onEaten={t.day <= today ? (on) => change({ eaten: { key: r.s.key, on, at: on && t.day === today ? clockNow() : null } }) : null} onSwap={() => setSheet(r.s.key === "snack" ? "extra" : { swap: r.s })} onTime={(v) => change({ times: { [r.s.key]: v } })} />
            ) : (
              <SessionRow key={r.key} type={r.type} at={r.at} t={t} i={i} />
            )
          )}
        </section>
      )}

      {/* ---- Scale & treat -------------------------------------------------- */}
      <section className="rise rise-4 grid grid-cols-2 gap-3">
        <Link href="/body" className="panel press p-4">
          <IconScale className="text-[var(--a1)]" />
          <div className="mt-2 text-sm font-extrabold">Body</div>
          <div className="num text-[0.78rem] text-[var(--color-mut)]">
            {t.body.weightKg} kg{t.body.bfPct != null ? ` · ${t.body.bfPct}%` : ""}
          </div>

        </Link>
        <button className="panel press p-4 text-left" onClick={() => setSheet("treat")}>
          <IconTreat className="text-[var(--a1)]" />
          <div className="mt-2 text-sm font-extrabold">Treat</div>
          {t.row.treat && <div className="text-[0.78rem] text-[var(--color-mut)]">{t.row.treat.label}</div>}
        </button>
      </section>

      <Link href="/meals" data-tour="meals" className="rise rise-4 panel press flex items-center justify-between p-4">
        <div>
          <div className="text-sm font-extrabold">Meals & foods</div>
        </div>
        <IconChevron className="text-[var(--color-mut)]" />
      </Link>

      {/* ---- Sheets --------------------------------------------------------- */}
      <Sheet open={sheet === "focus"} onClose={() => setSheet(null)} title="What the plan is prioritising">
        <FocusSheet t={t} onSet={setFocus} />
      </Sheet>
      <Sheet open={sheet === "energy"} onClose={() => setSheet(null)} title="How today's numbers were worked out">
        {plan && <EnergySheet t={t} />}
      </Sheet>
      <Sheet open={sheet === "extra"} onClose={() => setSheet(null)} title="Extra meal">
        <div className="space-y-2">
          {t.topUp?.meals.map((m) => (
            <button
              key={m.recipeId}
              disabled={busy}
              className="press w-full rounded-2xl border p-3.5 text-left"
              style={{ borderColor: m.recipeId === t.topUp?.added ? "color-mix(in oklab, var(--a1) 60%, transparent)" : "var(--color-line)" }}
              onClick={async () => {
                await put({ extra: m.recipeId });
                setSheet(null);
              }}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate font-extrabold">{m.name}</span>
                <span className="num shrink-0 text-[0.8rem] font-bold text-[var(--color-mut)]">{m.macros.kcal} kcal</span>
              </span>
              <span className="mt-0.5 block text-[0.75rem] text-[var(--color-mut)]">{portions(m)}</span>
            </button>
          ))}
          {t.topUp?.added != null && (
            <button
              className="btn mt-2 w-full"
              disabled={busy}
              onClick={async () => {
                await put({ extra: null });
                setSheet(null);
              }}
            >
              Take it off today
            </button>
          )}
        </div>
      </Sheet>
      <Sheet open={sheet === "treat"} onClose={() => setSheet(null)} title="Treat">
        <TreatSheet
          t={t}
          onSave={async (tr) => {
            await put({ treat: tr });
            setSheet(null);
          }}
        />
      </Sheet>
      <Sheet open={typeof sheet === "object" && sheet !== null} onClose={() => setSheet(null)} title={typeof sheet === "object" && sheet ? sheet.swap.label : ""}>
        {typeof sheet === "object" && sheet && (
          <SwapSheet
            s={sheet.swap}
            lib={lib}
            onPick={async (id) => {
              await put({ choices: { [sheet.swap.slot]: id } });
              setSheet(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

/* -------------------------------------------------------------------- */

const portions = (m: TopUpMeal) => m.items.map((i) => `${i.name} ${i.grams} g`).join(" · ");

/** Short on the day: one of your meals, already sized. Nothing changes until it's added. */
function TopUpCard({ t, busy, onAdd, onOther }: { t: TopUp; busy: boolean; onAdd: (id: number) => void; onOther: () => void }) {
  const m = t.meals[0];
  if (!m) return null;
  return (
    <section className="rise rise-2 panel-hot p-4">
      <div className="eyebrow">{t.short} kcal short</div>
      <div className="mt-1 text-lg font-extrabold wide">Add {m.name}?</div>
      <p className="mt-1 text-[0.8rem] text-[var(--color-mut)]">{portions(m)}</p>
      <div className="mt-3">
        <MacroChips m={m.macros} compact />
      </div>
      <div className="mt-4 flex gap-2">
        {t.meals.length > 1 && (
          <button className="btn" disabled={busy} onClick={onOther}>
            Other meals
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={busy} onClick={() => onAdd(m.recipeId)}>
          {busy ? "Adding…" : "Add"}
        </button>
      </div>
    </section>
  );
}

function MealCard({ s, i, custom, onEaten, onSwap, onTime }: { s: PlannedSlot; i: number; custom: boolean; onEaten: ((on: boolean) => void) | null; onSwap: () => void; onTime: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="rise relative pl-12" style={{ animationDelay: `${0.12 + i * 0.04}s` }}>
      <div
        className="absolute left-[11px] top-5 h-[17px] w-[17px] rounded-full border-2"
        style={{ borderColor: "var(--a1)", background: s.treat || s.eaten ? "var(--a1)" : "var(--color-ink)", transition: "background .25s", boxShadow: "0 0 14px color-mix(in oklab, var(--a1) 60%, transparent)" }}
      />
      <div className="panel p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="eyebrow">{s.label}</span>
              <TimeTap value={s.at} custom={custom} onChange={onTime} label={`${s.label} time`} />
            </div>
            {s.recipeName == null && (
              <Link href={`/meals?new=${s.slot}`} className="mt-0.5 block text-[1.05rem] font-extrabold wide" style={{ color: "var(--a1)" }}>
                No {s.label.toLowerCase()} yet — add one
              </Link>
            )}
            <button hidden={s.recipeName == null} className="mt-0.5 block max-w-full truncate text-left text-[1.05rem] font-extrabold wide" onClick={onSwap}>
              {s.recipeName == null ? null : s.recipeName.toLowerCase().replace(/[^a-z]/g, "") === s.label.toLowerCase().replace(/[^a-z]/g, "") && s.items.length ? (
                s.items.map((it) => it.name).join(", ")
              ) : (
                s.recipeName
              )}
              {s.pinned && <span className="ml-2 align-middle text-[0.65rem] font-bold text-[var(--a1)]">PINNED</span>}
            </button>
          </div>
          {s.items.length > 0 && (
            <button
              className={`btn btn-icon btn-sm !h-[38px] !min-h-0 !w-[38px] !p-0 ${onEaten ? "" : "-mr-1"}`}
              aria-label={open ? "Hide amounts" : "Show amounts"}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              style={open ? { background: "color-mix(in oklab, var(--a1) 22%, transparent)", color: "var(--color-text)" } : {}}
            >
              <IconEye size={18} off={open} />
            </button>
          )}
          {onEaten && (s.items.length > 0 || s.treat) && (
            <button
              className="tick press"
              aria-label={`${s.label} eaten`}
              aria-pressed={s.eaten}
              onClick={() => onEaten(!s.eaten)}
            >
              <IconCheck size={19} />
            </button>
          )}
        </div>
        {s.supps.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {s.supps.map((sp) => (
              <span key={sp.id} className="inline-flex h-6 items-center gap-1 rounded-full bg-white/[.06] px-2 text-[0.7rem] font-bold text-[var(--color-mut)]">
                <IconPill size={12} /> {sp.name.replace(/\s*\(.*\)/, "")} <span className="num text-[var(--color-dim)]">{fmtDose(sp.dose, sp.unit)}</span>
              </span>
            ))}
          </div>
        )}
        <div className="mt-3 transition-opacity duration-300" style={{ opacity: s.eaten ? 0.45 : 1 }}>
          {(s.recipeName != null || s.supps.length > 0) && (
            <>
              <MiniSplit m={s.macros} />
              <div className="mt-2">
                <MacroChips m={s.macros} compact />
              </div>
            </>
          )}
        </div>
        {open && (
          <ul className="pop mt-3 divide-y divide-white/5 rounded-2xl bg-black/25 px-3">
            {s.items.map((it) => (
              <li key={it.foodId} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 truncate text-sm font-semibold">{it.name}</span>
                <span className="num shrink-0 text-right">
                  <span className="text-[1.05rem] font-extrabold">{it.units ? `${it.units} ${it.unitName ?? "×"}${it.units > 1 && it.unitName ? "s" : ""}` : `${it.grams} g`}</span>
                  {it.units ? <span className="ml-1 text-[0.7rem] text-[var(--color-mut)]">{it.grams} g</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function SessionRow({ type, at, t, i }: { type: "swim" | "gym"; at: string | null; t: Today; i: number }) {
  const swim = type === "swim";
  const logged = swim ? t.swims[0] : t.gymToday;
  const colour = swim ? "var(--lane-1)" : "var(--volt-1)";
  return (
    <Link href={swim ? "/swim" : "/gym"} className="rise relative block pl-12" style={{ animationDelay: `${0.12 + i * 0.04}s` }}>
      <div className="absolute left-[7px] top-1/2 grid h-[25px] w-[25px] -translate-y-1/2 place-items-center rounded-full" style={{ background: colour, color: "#05070a" }}>
        {swim ? <IconSwim size={15} /> : <IconGym size={15} />}
      </div>
      <div
        className="press flex items-center justify-between rounded-2xl border px-4 py-3"
        style={{ borderColor: `color-mix(in oklab, ${colour} 35%, transparent)`, background: `linear-gradient(100deg, color-mix(in oklab, ${colour} 14%, transparent), transparent)` }}
      >
        <div>
          <div className="text-sm font-extrabold" style={{ color: colour }}>
            {swim ? "Swim" : t.gym.none ? "Gym" : `Gym · ${t.gym.name ?? t.gym.session}`}
            {at ? <span className="num ml-2 text-[var(--color-mut)]">{at}</span> : null}
          </div>
          {(() => {
            const sub = swim
              ? logged && "distance" in logged
                ? `${(logged.distance / 1000).toFixed(1)} km · ${logged.estMin} min`
                : "Add set"
              : t.gym.none && !t.gymToday
                ? "Set up your plan"
                : t.gym.mode === "off"
                ? t.gym.name != null ? "No gym" : "Off — meet week"
                : t.gymToday
                  ? t.gymToday.endedAt
                    ? "Done"
                    : "In progress"
                  : null;
            return sub ? <div className="text-[0.75rem] text-[var(--color-mut)]">{sub}</div> : null;
          })()}
        </div>
        <IconChevron size={16} className="text-[var(--color-mut)]" />
      </div>
    </Link>
  );
}

function FocusSheet({ t, onSet }: { t: Today; onSet: (b: { focus?: Focus; focusAuto?: boolean }) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const run = async (b: { focus?: Focus; focusAuto?: boolean }) => {
    setBusy(true);
    await onSet(b);
    setBusy(false);
  };
  const active = t.plan?.focus ?? t.coach.focus;
  if (t.growing) return <p className="text-sm text-[var(--color-mut)]">You're under 18, so your plan always keeps you fully fuelled.</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-2xl bg-black/25 p-3">
        <div>
          <div className="text-sm font-extrabold">Let the coach decide</div>
          <div className="text-[0.75rem] text-[var(--color-mut)]">{t.coach.focusWhy}</div>
        </div>
        <button
          role="switch"
          aria-checked={t.focusAuto}
          disabled={busy}
          onClick={() => run({ focusAuto: !t.focusAuto })}
          className="relative h-8 w-14 shrink-0 rounded-full transition"
          style={{ background: t.focusAuto ? "linear-gradient(100deg,var(--a1),var(--a2))" : "rgba(255,255,255,.12)" }}
        >
          <span className="absolute top-1 h-6 w-6 rounded-full bg-white transition-all" style={{ left: t.focusAuto ? 28 : 4 }} />
        </button>
      </div>
      <div className="space-y-2">
        {(Object.keys(FOCUS) as Focus[]).map((f) => (
          <button
            key={f}
            disabled={busy}
            onClick={() => run({ focus: f, focusAuto: false })}
            className="press w-full rounded-2xl border p-4 text-left"
            style={{
              borderColor: active === f ? "color-mix(in oklab, var(--a1) 60%, transparent)" : "var(--color-line)",
              background: active === f ? "linear-gradient(140deg, color-mix(in oklab, var(--a1) 20%, transparent), transparent)" : "transparent",
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-extrabold wide">{FOCUS[f].label}</span>
              {active === f && <span className="eyebrow" style={{ color: "var(--a1)" }}>Active</span>}
            </div>
            <div className="mt-0.5 text-[0.8rem] text-[var(--color-mut)]">{FOCUS[f].blurb}</div>
            <div className="num mt-1 text-[0.72rem] text-[var(--color-dim)]">
              Rest days {Math.round(FOCUS[f].restAdjust * 100)}% · training days {FOCUS[f].trainAdjust > 0 ? "+" : ""}
              {Math.round(FOCUS[f].trainAdjust * 100)}% · protein {FOCUS[f].proteinFfm} g/kg lean
            </div>
          </button>
        ))}
      </div>
      <p className="text-[0.75rem] text-[var(--color-dim)]">Tapers and meets always run on Perform.</p>
      {t.coach.rate && (
        <div className="rounded-2xl bg-black/25 p-3 text-[0.8rem]">
          <div className="font-extrabold">{t.coach.headline}</div>
          <div className="text-[var(--color-mut)]">{t.coach.detail}</div>
        </div>
      )}
    </div>
  );
}

function EnergySheet({ t }: { t: Today }) {
  const e = t.plan!.energy;
  const rows: [string, string][] = [
    [`Resting (${e.bmrMethod})`, `${e.bmr}`],
    ["Everyday movement", `+${e.neat}`],
    ...e.training.map((x): [string, string] => [x.label, `+${x.kcal}`]),
    ["Maintenance today", `${e.maintenance}`],
    [`Focus (${FOCUS[t.plan!.focus].label})`, `${e.focusAdjust >= 0 ? "+" : ""}${Math.round(e.focusAdjust * 100)}%`],
    ["Learned from your scale", `${e.steer >= 0 ? "+" : ""}${Math.round(e.steer * 100)}%`],
  ];
  return (
    <div className="space-y-4">
      <div className="divide-y divide-white/5 rounded-2xl bg-black/25 px-4">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between py-2.5 text-sm">
            <span className="text-[var(--color-mut)]">{k}</span>
            <span className="num font-bold">{v}</span>
          </div>
        ))}
        <div className="flex justify-between py-3">
          <span className="font-extrabold">Target</span>
          <span className="num display text-xl">{e.target}</span>
        </div>
      </div>
      <div className="num text-[0.8rem] text-[var(--color-mut)]">
        Protein {t.plan!.perKg.proteinPerFfm} g/kg lean · Carbs {t.plan!.perKg.carbs} g/kg · Fat {t.plan!.perKg.fat} g/kg
      </div>
    </div>
  );
}

function TreatSheet({ t, onSave }: { t: Today; onSave: (tr: any) => Promise<void> }) {
  const slots = t.plan?.slots ?? [];
  const [slot, setSlot] = useState<string>(t.row.treat?.slot ?? (slots.find((s) => s.slot === "dinner") ? "dinner" : "extra"));
  const [label, setLabel] = useState(t.row.treat?.label ?? "");
  const [kcal, setKcal] = useState<string>(t.row.treat ? String(t.row.treat.kcal) : "");
  const [whole, setWhole] = useState(!!t.row.treat?.whole);
  return (
    <div className="space-y-4">
      <Segmented
        options={[
          { value: "meal", label: "Treat meal" },
          { value: "day", label: "Whole day off" },
        ]}
        value={whole ? "day" : "meal"}
        onChange={(v) => setWhole(v === "day")}
      />
      {whole ? (
        <p className="text-sm text-[var(--color-mut)]">No plan today. The scale handles the rest.</p>
      ) : (
        <>
          <div>
            <div className="eyebrow mb-2">Instead of</div>
            <div className="flex flex-wrap gap-2">
              {slots.map((s) => (
                <button key={s.slot} className="chip" data-on={slot === s.slot} onClick={() => setSlot(s.slot)}>
                  {s.label}
                </button>
              ))}
              <button className="chip" data-on={slot === "extra"} onClick={() => setSlot("extra")}>
                On top
              </button>
            </div>
          </div>
          <div>
            <div className="eyebrow mb-2">Quick pick</div>
            <div className="flex flex-wrap gap-2">
              {TREATS.map((q) => (
                <button
                  key={q.label}
                  className="chip"
                  data-on={label === q.label}
                  onClick={() => {
                    setLabel(q.label);
                    setKcal(String(q.kcal));
                  }}
                >
                  {q.label} <span className="num text-[var(--color-dim)]">{q.kcal}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-[1fr_8rem] gap-2">
            <input className="field" placeholder="What is it?" value={label} onChange={(e) => setLabel(e.target.value)} />
            <input className="field num" inputMode="numeric" placeholder="kcal" value={kcal} onChange={(e) => setKcal(e.target.value.replace(/[^\d]/g, ""))} />
          </div>
        </>
      )}
      <div className="flex gap-2">
        {t.row.treat && (
          <button className="btn" onClick={() => onSave(null)}>
            Remove
          </button>
        )}
        <button
          className="btn btn-hot flex-1"
          disabled={!whole && (!label || !Number(kcal))}
          onClick={() => onSave(whole ? { slot: "extra", label: "Treat day", kcal: 0, whole: true } : { slot, label, kcal: Number(kcal) })}
        >
          Save
        </button>
      </div>
    </div>
  );
}

function SwapSheet({ s, lib, onPick }: { s: PlannedSlot; lib: Lib | null; onPick: (id: number | null) => Promise<void> }) {
  const all = lib?.recipes ?? [];
  const here = all.filter((r) => r.slots.includes(s.slot));
  const other = all.filter((r) => !r.slots.includes(s.slot));
  const foodName = (id: number) => lib?.foods.find((f) => f.id === id)?.name ?? "";
  const Option = ({ r }: { r: (typeof all)[number] }) => (
    <button
      className="press w-full rounded-2xl border p-3.5 text-left"
      style={{ borderColor: r.id === s.recipeId ? "color-mix(in oklab, var(--a1) 60%, transparent)" : "var(--color-line)" }}
      onClick={() => onPick(r.id)}
    >
      <div className="truncate font-extrabold">{r.name}</div>
      <div className="truncate text-[0.72rem] text-[var(--color-dim)]">{r.items.map((i) => foodName(i.foodId)).join(" · ")}</div>
    </button>
  );
  return (
    <div className="space-y-2">
      <button className="press w-full rounded-2xl border border-[var(--color-line)] p-3.5 text-left" onClick={() => onPick(null)} data-on={!s.pinned}>
        <div className="font-extrabold">Let the plan pick</div>
      </button>
      {here.map((r) => (
        <Option key={r.id} r={r} />
      ))}
      {other.length > 0 && <div className="eyebrow pt-2">Other meals</div>}
      {other.map((r) => (
        <Option key={r.id} r={r} />
      ))}
      <Link href="/meals" className="btn btn-sm mt-2 w-full">
        Add or edit meals
      </Link>
    </div>
  );
}

/** A time you can set, change or clear. `custom` = the value was set by you (clearable); otherwise it's worked out from a session. */
function TimeTap({ value, onChange, label, custom = true }: { value: string | null; onChange: (v: string | null) => void; label: string; custom?: boolean }) {
  // Plain text on top, the native picker invisible underneath: no clipped
  // time boxes, and tapping still opens the iOS wheel.
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span className="relative inline-flex">
        <span className={`num text-[0.72rem] font-bold ${value ? (custom ? "text-[var(--color-text)]" : "text-[var(--color-dim)]") : "text-[var(--color-dim)]"}`}>
          {value ?? "+ time"}
        </span>
        <input
          type="time"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          aria-label={label}
        />
      </span>
      {value && custom && (
        <button className="hit grid h-[18px] w-[18px] place-items-center rounded-full bg-white/10 text-[var(--color-mut)]" onClick={() => onChange(null)} aria-label={`Clear ${label}`}>
          <IconClose size={9} />
        </button>
      )}
    </span>
  );
}

function fmtDose(d: number, unit: string) {
  if (unit === "capsule" || unit === "scoop") return `${d} ${unit}${d === 1 ? "" : "s"}`;
  return `${d >= 1000 && unit === "IU" ? d.toLocaleString() : d} ${unit}`;
}
