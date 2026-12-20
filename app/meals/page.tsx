"use client";

import { useEffect, useMemo, useState } from "react";
import { Hero, MacroChips, Segmented, Spinner } from "../ui/bits";
import { Sheet } from "../ui/sheet";
import { IconPlus, IconTrash } from "../ui/icons";
import type { Food, Recipe, RecipeItem, Slot } from "@/lib/day";
import { SLOT_LABEL, ALL_SLOTS } from "@/lib/day";

type Lib = { foods: Food[]; recipes: Recipe[] };

/**
 * Meals and the foods they're made of. Deliberately small: a food is its
 * macros per 100 g; a meal is a name, when you'd eat it, and a list of foods.
 * No weights anywhere — each day's plan sets them.
 */
export default function Meals() {
  const [lib, setLib] = useState<Lib | null>(null);
  const [tab, setTab] = useState<"meals" | "foods">("meals");
  const [editMeal, setEditMeal] = useState<Partial<Recipe> | null>(null);
  const [editFood, setEditFood] = useState<Partial<Food> | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/library").then((r) => r.json()).then(setLib);
  }, []);

  async function save(body: any) {
    setErr("");
    const r = await fetch("/api/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) return setErr(j.error || "Couldn't save."), false;
    setLib(j);
    return true;
  }
  async function remove(type: "food" | "recipe", id: number) {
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
      <Hero eyebrow="Fuel · library" title="Meals" />
      <div className="rise rise-1 flex items-center gap-3">
        <Segmented
          className="flex-1"
          options={[
            { value: "meals", label: `Meals · ${lib.recipes.length}` },
            { value: "foods", label: `Foods · ${lib.foods.length}` },
          ]}
          value={tab}
          onChange={setTab}
        />
        <button
          className="btn btn-hot btn-icon"
          aria-label={tab === "meals" ? "New meal" : "New food"}
          onClick={() => (tab === "meals" ? setEditMeal({ name: "", slots: [], items: [], favourite: false }) : setEditFood({ name: "" }))}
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
            </button>
          ))}
          {!lib.recipes.length && <Empty text="No meals yet. Add foods first, then build a meal from them." />}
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
              </div>
              <MacroChips m={{ kcal: f.kcal_100, protein: f.protein_100, carbs: f.carbs_100, fat: f.fat_100 }} compact />
            </button>
          ))}
          {!lib.foods.length && <Empty text="No foods yet." />}
        </div>
      )}

      <Sheet open={!!editMeal} onClose={() => setEditMeal(null)} title={editMeal?.id ? "Edit meal" : "New meal"}>
        {editMeal && (
          <MealForm
            meal={editMeal}
            foods={lib.foods}
            err={err}
            onSave={async (m) => (await save({ type: "recipe", ...m })) && setEditMeal(null)}
            onDelete={editMeal.id ? async () => (await remove("recipe", editMeal.id!)) && setEditMeal(null) : undefined}
            onNewFood={() => setEditFood({ name: "" })}
          />
        )}
      </Sheet>
      <Sheet open={!!editFood} onClose={() => setEditFood(null)} title={editFood?.id ? "Edit food" : "New food"}>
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

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-[var(--color-mut)]">{text}</p>;
}

function MealForm({
  meal,
  foods,
  err,
  onSave,
  onDelete,
  onNewFood,
}: {
  meal: Partial<Recipe>;
  foods: Food[];
  err: string;
  onSave: (m: Partial<Recipe>) => void;
  onDelete?: () => void;
  onNewFood: () => void;
}) {
  const [name, setName] = useState(meal.name ?? "");
  const [slots, setSlots] = useState<Slot[]>(meal.slots ?? []);
  const [items, setItems] = useState<RecipeItem[]>(meal.items ?? []);
  const [fav, setFav] = useState(!!meal.favourite);
  const [q, setQ] = useState("");
  const [limits, setLimits] = useState<number | null>(null);
  const byId = new Map(foods.map((f) => [f.id, f]));
  const matches = useMemo(
    () => foods.filter((f) => !items.some((i) => i.foodId === f.id) && f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8),
    [foods, items, q]
  );

  return (
    <div className="space-y-4">
      <input className="field" placeholder="Meal name (e.g. Chicken & rice)" value={name} onChange={(e) => setName(e.target.value)} />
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
                            const v = e.target.value.replace(/[^\d.]/g, "");
                            setItems((x) => x.map((y, j) => (j === i ? { ...y, [k]: v ? Number(v) : null } : y)));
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
        <input className="field mt-2" placeholder="Add a food…" value={q} onChange={(e) => setQ(e.target.value)} />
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
            <button className="chip" onClick={onNewFood}>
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

function FoodForm({ food, err, onSave, onDelete }: { food: Partial<Food>; err: string; onSave: (f: Partial<Food>) => void; onDelete?: () => void }) {
  const [f, setF] = useState<Partial<Food>>(food);
  const set = (k: keyof Food) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: k === "name" || k === "unit_name" ? e.target.value : e.target.value === "" ? null : Number(e.target.value.replace(/[^\d.]/g, "")) }));
  const kcalCalc = Math.round((Number(f.protein_100) || 0) * 4 + (Number(f.carbs_100) || 0) * 4 + (Number(f.fat_100) || 0) * 9);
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
