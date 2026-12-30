"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Hero, MacroChips, Segmented, Spinner } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { IconPlus, IconTrash } from "../ui/icons";
import type { Food, Recipe, RecipeItem, Slot } from "@/lib/day";
import type { Supp } from "@/lib/library";
import { SUPPLEMENT_LIBRARY, TIMING_LABEL, type SuppTiming } from "@/lib/supplements";
import { SLOT_LABEL, ALL_SLOTS } from "@/lib/day";

type Lib = { foods: Food[]; recipes: Recipe[]; supplements: Supp[] };

/**
 * Meals and the foods they're made of. Deliberately small: a food is its
 * macros per 100 g; a meal is a name, when you'd eat it, and a list of foods.
 * No weights anywhere — each day's plan sets them.
 */
export default function Meals() {
  const [lib, setLib] = useState<Lib | null>(null);
  const [tab, setTab] = useState<"meals" | "foods" | "supps">("meals");
  const [editSupp, setEditSupp] = useState<Partial<Supp> | null>(null);
  const [editMeal, setEditMeal] = useState<Partial<Recipe> | null>(null);
  const [editFood, setEditFood] = useState<Partial<Food> | null>(null);
  const [err, setErr] = useState("");

  // The food just made while building a meal goes straight into that meal.
  const [made, setMade] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/library").then((r) => r.json()).then(setLib);
    // Sent here to add something: open it.
    const want = new URLSearchParams(location.search).get("new");
    if (!want) return;
    history.replaceState(null, "", "/meals");
    if (want === "food") (setTab("foods"), setEditFood({ name: "" }));
    else setEditMeal({ name: "", slots: (ALL_SLOTS as string[]).includes(want) ? [want as Slot] : [], items: [], favourite: false });
  }, []);

  async function save(body: any) {
    setErr("");
    const r = await fetch("/api/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) return setErr(j.error || "Couldn't save."), false;
    if (body.type === "food" && !body.id && editMeal) setMade((j as Lib).foods.reduce((a, f) => Math.max(a, f.id), 0));
    setLib(j);
    return true;
  }
  async function remove(type: "food" | "recipe" | "supp", id: number) {
    setErr("");
    const r = await fetch(`/api/library?type=${type}&id=${id}`, { method: "DELETE" });
    const j = await r.json();
    if (!r.ok) return setErr(j.error || "Couldn't delete."), false;
    setLib(j);
    return true;
  }

  if (!lib) return <div className="grid min-h-[60vh] place-items-center"><Spinner /></div>;
  const foodById = new Map(lib.foods.map((f) => [f.id, f]));

  return (
    <div className="space-y-5">
      <Hero back="/" eyebrow="Fuel · library" title="Meals" />
      <div className="rise rise-1 flex items-center gap-3">
        <Segmented
          className="tour-meal-tabs flex-1"
          options={[
            { value: "meals", label: `Meals · ${lib.recipes.length}` },
            { value: "foods", label: `Foods · ${lib.foods.length}` },
            { value: "supps", label: `Supps · ${lib.supplements.length}` },
          ]}
          value={tab}
          onChange={setTab}
        />
        <button
          data-tour="meal-add"
          className="btn btn-hot btn-icon"
          aria-label={tab === "meals" ? "New meal" : tab === "foods" ? "New food" : "New supplement"}
          onClick={() =>
            tab === "meals"
              ? setEditMeal({ name: "", slots: [], items: [], favourite: false })
              : tab === "foods"
                ? setEditFood({ name: "" })
                : setEditSupp({ name: "", dose: 0, unit: "g", timing: "anytime", slot: null, trainingOnly: false })
          }
        >
          <IconPlus />
        </button>
      </div>

      {tab === "meals" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {lib.recipes.map((r, i) => (
            <button key={r.id} className="rise panel press p-4 text-left" style={{ animationDelay: `${0.05 + i * 0.03}s` }} onClick={() => setEditMeal(r)}>
              <div className="flex flex-wrap gap-1.5">
                {r.slots.filter((s) => !(r.slots.length === 1 && SLOT_LABEL[s].toLowerCase().replace(/[^a-z]/g, "") === r.name.toLowerCase().replace(/[^a-z]/g, ""))).map((s) => (
                  <span key={s} className="eyebrow" style={{ color: "var(--a1)" }}>
                    {SLOT_LABEL[s]}
                  </span>
                ))}
                {r.favourite && <span className="eyebrow">★</span>}
              </div>
              <div className="mt-1 text-base font-extrabold wide">{r.name}</div>
              <div className="mt-1 text-[0.8rem] text-[var(--color-mut)]">
                {r.items.map((it) => foodById.get(it.foodId)?.name ?? "?").join(" · ")}
              </div>
              <Problem text={mealProblem(r, foodById)} />
            </button>
          ))}
          {!lib.recipes.length && <Empty text={lib.foods.length ? "No meals yet. Tap + to make one from your foods." : "No meals yet. Add some foods first, then build a meal from them."} />}
        </div>
      ) : tab === "supps" ? (
        <div className="panel divide-y divide-white/5 px-4">
          {lib.supplements.map((sp) => (
            <button key={sp.id} className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => setEditSupp(sp)}>
              <div className="min-w-0">
                <div className="truncate font-bold">{sp.name}</div>
                <div className="text-[0.72rem] text-[var(--color-dim)]">
                  {sp.slot ? SLOT_LABEL[sp.slot] : TIMING_LABEL[sp.timing as SuppTiming]}
                  {sp.trainingOnly ? " · training days" : ""}
                </div>
              </div>
              <span className="num shrink-0 text-sm font-extrabold">
                {sp.dose} {sp.unit}
              </span>
            </button>
          ))}
          {!lib.supplements.length && <Empty text="No supplements." />}
        </div>
      ) : (
        <div className="panel divide-y divide-white/5 px-4">
          {lib.foods.map((f) => (
            <button key={f.id} className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => setEditFood(f)}>
              <div className="min-w-0">
                <div className="truncate font-bold">{f.name}</div>
                <div className="text-[0.72rem] text-[var(--color-dim)]">
                  per 100 g{f.unit_grams ? ` · 1 ${f.unit_name ?? "unit"} = ${f.unit_grams} g` : ""}
                </div>
                <Problem text={empty(f) ? "No calories set — tap to add them" : ""} />
              </div>
              <MacroChips m={{ kcal: f.kcal_100, protein: f.protein_100, carbs: f.carbs_100, fat: f.fat_100 }} compact />
            </button>
          ))}
          {!lib.foods.length && <Empty text="No foods yet. Tap + and copy one off the packet." />}
        </div>
      )}

      <Sheet open={!!editMeal} onClose={() => (setErr(""), setEditMeal(null))} title={editMeal?.id ? "Edit meal" : "New meal"}>
        {editMeal && (
          <MealForm
            meal={editMeal}
            foods={lib.foods}
            made={made}
            err={err}
            onSave={async (m) => (await save({ type: "recipe", ...m })) && setEditMeal(null)}
            onDelete={editMeal.id ? async () => (await remove("recipe", editMeal.id!)) && setEditMeal(null) : undefined}
            onNewFood={(name) => (setErr(""), setEditFood({ name }))}
          />
        )}
      </Sheet>
      <Sheet open={!!editSupp} onClose={() => (setErr(""), setEditSupp(null))} title={editSupp?.id ? "Edit supplement" : "New supplement"}>
        {editSupp && (
          <SuppForm
            supp={editSupp}
            err={err}
            onSave={async (x) => (await save({ type: "supp", ...x })) && setEditSupp(null)}
            onDelete={editSupp.id ? async () => (await remove("supp", editSupp.id!)) && setEditSupp(null) : undefined}
          />
        )}
      </Sheet>
      <Sheet open={!!editFood} onClose={() => (setErr(""), setEditFood(null))} title={editFood?.id ? "Edit food" : "New food"}>
        {editFood && (
          <FoodForm
            food={editFood}
            err={err}
            onSave={async (f) => (await save({ type: "food", ...f })) && setEditFood(null)}
            onDelete={editFood.id ? async () => (await remove("food", editFood.id!)) && setEditFood(null) : undefined}
          />
        )}
      </Sheet>
    </div>
  );
}

/** Water has none either, but a food with nothing at all is usually one that was never filled in. */
const empty = (f: Food) => !f.kcal_100 && !f.protein_100 && !f.carbs_100 && !f.fat_100;
function mealProblem(r: Recipe, foods: Map<number, Food>): string {
  if (!r.items.length) return "Nothing in it yet";
  const none = r.items.map((i) => foods.get(i.foodId)).find((f) => f && empty(f));
  if (none) return `${none.name} has no calories set`;
  return r.slots.length ? "" : "No time picked, so it's only used if you choose it";
}
function Problem({ text }: { text: string }) {
  return text ? <div className="mt-1 text-[0.75rem] font-bold text-[var(--color-warn)]">{text}</div> : null;
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-[var(--color-mut)]">{text}</p>;
}

function MealForm({
  meal,
  foods,
  made,
  err,
  onSave,
  onDelete,
  onNewFood,
}: {
  meal: Partial<Recipe>;
  foods: Food[];
  made: number | null;
  err: string;
  onSave: (m: Partial<Recipe>) => void;
  onDelete?: () => void;
  onNewFood: (name: string) => void;
}) {
  const [name, setName] = useState(meal.name ?? "");
  const [slots, setSlots] = useState<Slot[]>(meal.slots ?? []);
  const [items, setItems] = useState<RecipeItem[]>(meal.items ?? []);
  const [fav, setFav] = useState(!!meal.favourite);
  const [q, setQ] = useState("");
  const [limits, setLimits] = useState<number | null>(null);
  const byId = new Map(foods.map((f) => [f.id, f]));
  const first = useRef(made);
  useEffect(() => {
    if (made == null || made === first.current) return;
    first.current = made;
    setItems((x) => (x.some((i) => i.foodId === made) ? x : [...x, { foodId: made }]));
    setQ("");
  }, [made]);
  const matches = useMemo(
    () => foods.filter((f) => !items.some((i) => i.foodId === f.id) && f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8),
    [foods, items, q]
  );

  return (
    <div className="space-y-4">
      <input className="field" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
      <div>
        <div className="eyebrow mb-2">When you'd eat it</div>
        <div className="flex flex-wrap gap-2">
          {ALL_SLOTS.map((s) => (
            <button key={s} className="chip" data-on={slots.includes(s)} onClick={() => setSlots((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]))}>
              {SLOT_LABEL[s]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="eyebrow mb-2">Foods</div>
        <div className="space-y-2">
          {items.map((it, i) => {
            const f = byId.get(it.foodId);
            return (
              <div key={it.foodId} className="sunk p-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-bold">{f?.name ?? "?"}</span>
                  <button className="text-[0.72rem] font-bold text-[var(--color-mut)]" onClick={() => setLimits(limits === i ? null : i)}>
                    {it.fixed ? `fixed ${it.fixed} g` : it.min || it.max ? `${it.min ?? "–"}–${it.max ?? "–"} g` : "auto"}
                  </button>
                  <button className="btn btn-icon btn-sm btn-ghost" aria-label="Remove" onClick={() => setItems((x) => x.filter((_, j) => j !== i))}>
                    <IconTrash size={16} />
                  </button>
                </div>
                {limits === i && (
                  <div className="pop mt-2 grid grid-cols-3 gap-2">
                    {(["min", "max", "fixed"] as const).map((k) => (
                      <label key={k} className="text-[0.7rem] font-bold text-[var(--color-mut)]">
                        {k === "fixed" ? "Always (g)" : `${k} (g)`}
                        <input
                          className="field num mt-1 min-h-[38px] py-1.5"
                          inputMode="numeric"
                          value={(it as any)[k] ?? ""}
                          onChange={(e) => {
                            const v = typed(e.target.value);
                            setItems((x) => x.map((y, j) => (j === i ? ({ ...y, [k]: v || null } as RecipeItem) : y)));
                          }}
                        />
                      </label>
                    ))}
                    <p className="col-span-3 text-[0.7rem] text-[var(--color-dim)]">Leave blank and the plan chooses a sensible amount each day.</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {foods.length > 0 && <input className="field mt-2" placeholder="Add a food…" value={q} onChange={(e) => setQ(e.target.value)} />}
        {!foods.length && (
          <button className="btn mt-2 w-full" onClick={() => onNewFood("")}>
            <IconPlus size={18} /> Add your first food
          </button>
        )}
        {q && (
          <div className="mt-2 flex flex-wrap gap-2">
            {matches.map((f) => (
              <button
                key={f.id}
                className="chip"
                onClick={() => {
                  setItems((x) => [...x, { foodId: f.id }]);
                  setQ("");
                }}
              >
                + {f.name}
              </button>
            ))}
            <button className="chip" onClick={() => onNewFood(q)}>
              New food…
            </button>
          </div>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={fav} onChange={(e) => setFav(e.target.checked)} className="h-5 w-5 accent-[var(--a1)]" />
        Favourite — pick this one first when it fits
      </label>
      {err && <p className="text-sm font-semibold text-[var(--color-bad)]">{err}</p>}
      <div className="flex gap-2">
        {onDelete && (
          <button className="btn" onClick={onDelete}>
            Delete
          </button>
        )}
        <button className="btn btn-hot flex-1" onClick={() => onSave({ id: meal.id, name, slots, items, favourite: fav })}>
          Save meal
        </button>
      </div>
    </div>
  );
}

/** Kept as typed until it's saved, so the point in 1.5 survives. */
const typed = (v: string) => v.replace(",", ".").replace(/[^\d.]/g, "");

function FoodForm({ food, err, onSave, onDelete }: { food: Partial<Food>; err: string; onSave: (f: Partial<Food>) => void; onDelete?: () => void }) {
  const [f, setF] = useState<Partial<Food>>(food);
  const set = (k: keyof Food) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: k === "name" || k === "unit_name" ? e.target.value : typed(e.target.value) || null }) as Partial<Food>);
  const kcalCalc = Math.round((Number(f.protein_100) || 0) * 4 + (Number(f.carbs_100) || 0) * 4 + (Number(f.fat_100) || 0) * 9);
  const kcal = Number(f.kcal_100) || 0;
  const odd = kcal > 20 && kcalCalc > 20 && (kcal > kcalCalc * 1.6 || kcal < kcalCalc * 0.6);
  return (
    <div className="space-y-4">
      <input className="field" placeholder="Food name" value={f.name ?? ""} onChange={set("name")} />
      <div>
        <div className="eyebrow mb-2">Per 100 g (from the label)</div>
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              ["kcal_100", "kcal", "var(--color-text)"],
              ["protein_100", "Protein", "var(--color-protein)"],
              ["carbs_100", "Carbs", "var(--color-carbs)"],
              ["fat_100", "Fat", "var(--color-fat)"],
            ] as const
          ).map(([k, l, c]) => (
            <label key={k} className="text-[0.7rem] font-bold" style={{ color: c }}>
              {l}
              <input className="field num mt-1 px-2" inputMode="decimal" value={(f as any)[k] ?? ""} placeholder={k === "kcal_100" ? String(kcalCalc || "") : ""} onChange={set(k)} />
            </label>
          ))}
        </div>
      </div>
      {odd && <p className="text-[0.8rem] font-semibold text-[var(--color-warn)]">Those don't add up — the macros come to about {kcalCalc} kcal. Check it's kcal, not kJ.</p>}
      <div>
        <div className="eyebrow mb-2">Comes in units? (optional)</div>
        <div className="grid grid-cols-2 gap-2">
          <input className="field" placeholder="e.g. bagel" value={f.unit_name ?? ""} onChange={set("unit_name")} />
          <input className="field num" inputMode="numeric" placeholder="grams each" value={f.unit_grams ?? ""} onChange={set("unit_grams")} />
        </div>
      </div>
      {err && <p className="text-sm font-semibold text-[var(--color-bad)]">{err}</p>}
      <div className="flex gap-2">
        {onDelete && (
          <button className="btn" onClick={onDelete}>
            Delete
          </button>
        )}
        <button className="btn btn-hot flex-1" onClick={() => onSave(f)}>
          Save food
        </button>
      </div>
    </div>
  );
}

const UNITS = ["g", "mg", "mcg", "IU", "capsule", "scoop", "ml"];
const TIMINGS = Object.keys(TIMING_LABEL) as SuppTiming[];

function SuppForm({ supp, err, onSave, onDelete }: { supp: Partial<Supp>; err: string; onSave: (s: Partial<Supp>) => void; onDelete?: () => void }) {
  const [f, setF] = useState<Partial<Supp>>(supp);
  const [macros, setMacros] = useState(!!(supp.kcal || supp.protein || supp.carbs || supp.fat));
  const num = (k: keyof Supp) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: typed(e.target.value) || 0 }) as Partial<Supp>);
  return (
    <div className="space-y-4">
      {!supp.id && (
        <div className="scroll-x flex gap-1.5">
          {SUPPLEMENT_LIBRARY.map((x) => (
            <button
              key={x.name}
              className="chip shrink-0"
              data-on={f.name === x.name}
              onClick={() => setF({ ...f, name: x.name, dose: x.dose, unit: x.unit, timing: x.timing, kcal: x.kcal, protein: x.protein, carbs: x.carbs, fat: x.fat })}
            >
              {x.name}
            </button>
          ))}
        </div>
      )}
      <input className="field" placeholder="Name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input className="field num" inputMode="decimal" placeholder="Dose" value={f.dose || ""} onChange={num("dose")} />
        <select className="field w-28" value={f.unit ?? "g"} onChange={(e) => setF({ ...f, unit: e.target.value })}>
          {UNITS.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <div>
        <div className="eyebrow mb-2">When</div>
        <div className="flex flex-wrap gap-2">
          {TIMINGS.map((t) => (
            <button key={t} className="chip" data-on={!f.slot && f.timing === t} onClick={() => setF({ ...f, timing: t, slot: null })}>
              {TIMING_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="eyebrow mb-2">Or with a meal</div>
        <div className="flex flex-wrap gap-2">
          {ALL_SLOTS.map((sl) => (
            <button key={sl} className="chip" data-on={f.slot === sl} onClick={() => setF({ ...f, slot: f.slot === sl ? null : sl })}>
              {SLOT_LABEL[sl]}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" className="h-5 w-5 accent-[var(--a1)]" checked={!!f.trainingOnly} onChange={(e) => setF({ ...f, trainingOnly: e.target.checked })} />
        Training days only
      </label>
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" className="h-5 w-5 accent-[var(--a1)]" checked={macros} onChange={(e) => setMacros(e.target.checked)} />
        Has calories
      </label>
      {macros && (
        <div className="grid grid-cols-4 gap-2">
          {(["kcal", "protein", "carbs", "fat"] as const).map((k) => (
            <label key={k} className="text-[0.7rem] font-bold capitalize text-[var(--color-mut)]">
              {k}
              <input className="field num mt-1 px-2" inputMode="decimal" value={(f as any)[k] || ""} onChange={num(k)} />
            </label>
          ))}
        </div>
      )}
      {err && <p className="text-sm font-semibold text-[var(--color-bad)]">{err}</p>}
      <div className="flex gap-2">
        {onDelete && (
          <button className="btn" onClick={onDelete}>
            Delete
          </button>
        )}
        <button className="btn btn-hot flex-1" disabled={!f.name} onClick={() => onSave(macros ? f : { ...f, kcal: 0, protein: 0, carbs: 0, fat: 0 })}>
          Save
        </button>
      </div>
    </div>
  );
}
