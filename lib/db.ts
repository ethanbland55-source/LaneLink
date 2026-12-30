import { neon } from "@neondatabase/serverless";
import { profileFor } from "./foods";
import { hashPassword, newSalt } from "./auth";
import { LEGACY_DAY_TYPE_MAP, SEED_DAY_TYPES, WEEKDAYS } from "./nutrition";

const url = process.env.DATABASE_URL;
if (!url) {
  // Fail loudly at request time rather than at build time.
  console.warn("DATABASE_URL is not set — every query will throw.");
}

export let sql = neon(url ?? "postgresql://user:pass@localhost/db");

/**
 * Point the queries at a different driver. Tests only.
 *
 * The staging bug that shipped was a fact about the database — ingredient ids
 * do not survive a save — and no amount of reading the TypeScript was going to
 * find it. Anything holding SQL has to be testable against a real Postgres,
 * and Neon's driver only speaks to Neon.
 *
 * `export let` rather than a config flag on purpose: it keeps node-postgres out
 * of the import graph entirely, so nothing about this reaches the bundle. ESM
 * live bindings mean every module that imported `sql` sees the swap.
 */
export function __setSql(next: typeof sql): void {
  sql = next;
  schemaReady = null;
}

let schemaReady: Promise<void> | null = null;

/**
 * Bump this whenever the DDL below changes. Nothing else has to be updated —
 * a database stamped with an older number runs the whole migration again, and
 * every statement in it is `if not exists`, so running it again is harmless.
 */
const SCHEMA_VERSION = "2026-12-30.1-blocks";

/**
 * Creates the tables if they don't exist, adds any columns a newer version
 * needs, and brings existing rows up to date with the current model.
 *
 * The memoised promise makes this free on a *warm* instance, but serverless
 * spends much of its life cold, and the migration is 78 statements — which on
 * Neon's HTTP driver is 78 sequential round trips before the first page can
 * render. So the whole thing now sits behind one cheap version check: a
 * database already stamped with the current version costs a single query.
 *
 * The check is deliberately fail-open. If the stamp can't be read for any
 * reason — the table isn't there yet, a permission oddity — it runs the
 * migration rather than assuming the schema is fine, because a missing column
 * is a much worse failure than a slow first load.
 */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) schemaReady = run();
  return schemaReady;
}

/**
 * A failed migration must not become a permanently broken instance.
 *
 * Two things went wrong here at once and they compounded. The memoised promise
 * is what makes this free on a warm instance — but memoise a *rejected* one and
 * every later request on that instance gets the same instant rejection, for as
 * long as the instance lives. And because every route awaits this before it
 * answers, a single slow or failed migration turned into every page saying
 * "Can't reach the database", indefinitely, with a database that was fine.
 *
 * So: a failure clears the memo, and the next request tries again. And a
 * failure does not fail the request. The migration is maintenance, not a
 * precondition — the tables are almost certainly already there, and if they
 * genuinely are not then the query that follows will say so with a real error
 * instead of this one standing in front of it.
 */
async function run(): Promise<void> {
  try {
    if (await alreadyCurrent()) return;
    await createSchema();
    await backfill();
    await stamp();
  } catch (e) {
    schemaReady = null;
    console.error("schema migration failed — carrying on with the schema as it is:", e);
  }
}

async function alreadyCurrent(): Promise<boolean> {
  try {
    const rows = (await sql`
      select value from schema_meta where key = 'version' limit 1`) as any[];
    return rows[0]?.value === SCHEMA_VERSION;
  } catch {
    return false;
  }
}

async function stamp(): Promise<void> {
  try {
    await sql`
      insert into schema_meta (key, value) values ('version', ${SCHEMA_VERSION})
      on conflict (key) do update set value = ${SCHEMA_VERSION}, updated_at = now()`;
  } catch (e) {
    // Worst case the stamp doesn't stick and the next cold start migrates
    // again — slow, but correct. Never a reason to fail the request.
    console.warn("schema stamp skipped:", e);
  }
}

/**
 * Collects the statements instead of running them one at a time.
 *
 * `createSchema` is 75-odd `await sql\`...\`` lines of pure DDL, and Neon's
 * HTTP driver makes every one of them a separate round trip. Measured, that is
 * 87 requests for a full migration — a quarter of a second against a local
 * socket, but five to ten seconds from a Vercel function to a Neon compute, and
 * every route in the app awaits `ensureSchema()` before it answers. Bump
 * SCHEMA_VERSION and the next cold start runs all 87 again; do it while seven
 * page fetches are in flight and seven cold functions each start their own.
 * That is a schema bump taking the site down, which is what happened.
 *
 * The driver can send a whole array in one request (`sql.transaction`), so the
 * statements are gathered and flushed in batches. The shape of the collector is
 * the point: it is itself a tagged template, so `createSchema` shadows `sql`
 * with it and not one of those 75 lines has to change. Awaiting a collected
 * query resolves immediately, because nothing has run yet.
 */
function collector() {
  const queued: unknown[] = [];
  const tag = (strings: TemplateStringsArray, ...vals: unknown[]) => {
    queued.push((sql as any)(strings, ...vals));
    return Promise.resolve([] as any[]);
  };
  return {
    tag: tag as unknown as typeof sql,
    /**
     * Flushed in chunks rather than as one giant transaction. A chunk that
     * fails rolls back only itself, which keeps the blast radius of a bad
     * statement where it was before — and Neon has a limit on how much it will
     * take in a single request anyway.
     */
    async flush(size = 25) {
      for (let i = 0; i < queued.length; i += size) {
        await (sql as any).transaction(queued.slice(i, i + size));
      }
      return queued.length;
    },
  };
}

async function createSchema() {
  // Every statement below is collected, then sent in a handful of requests
  // rather than 87. See collector().
  const batch = collector();
  const sql = batch.tag;

  // Created first so the version stamp has somewhere to live.
  await sql`create table if not exists schema_meta (
    key        text primary key,
    value      text not null,
    updated_at timestamptz not null default now()
  )`;
  await sql`create table if not exists profile (
    id int primary key default 1,
    sex text not null default 'male',
    dob date,
    height_cm numeric not null default 180,
    weight_kg numeric not null default 75,
    activity numeric not null default 1.725,
    goal text not null default 'cut',
    protein_per_kg numeric not null default 2.0,
    fat_per_kg numeric not null default 0.7,
    calorie_override int,
    updated_at timestamptz not null default now()
  )`;
  await sql`create table if not exists meals (
    id serial primary key,
    name text not null,
    sort_order int not null default 0,
    created_at timestamptz not null default now()
  )`;
  await sql`create table if not exists ingredients (
    id serial primary key,
    meal_id int not null references meals(id) on delete cascade,
    name text not null,
    grams numeric not null default 100,
    kcal_100 numeric not null default 0,
    protein_100 numeric not null default 0,
    carbs_100 numeric not null default 0,
    fat_100 numeric not null default 0,
    sort_order int not null default 0
  )`;
  await sql`create table if not exists log_entries (
    id serial primary key,
    day date not null,
    meal_id int,
    meal_name text not null,
    confirmed boolean not null default false,
    kcal numeric not null default 0,
    protein numeric not null default 0,
    carbs numeric not null default 0,
    fat numeric not null default 0,
    items jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now()
  )`;

  // --- Portion limits for the optimiser (first release) -------------------
  await sql`alter table ingredients add column if not exists min_grams numeric`;
  await sql`alter table ingredients add column if not exists max_grams numeric`;
  await sql`alter table ingredients add column if not exists locked boolean not null default false`;
  // Share of this ingredient's meal, by calories. Same idea as meals.share_pct
  // one level down: half the yoghurt bowl's calories in the yoghurt.
  await sql`alter table ingredients add column if not exists share_pct numeric`;
  // Weighed, cooked and portioned into containers on prep day, rather than
  // plated the morning you eat it. See lib/batch.ts.
  await sql`alter table ingredients add column if not exists prepped boolean not null default false`;
  // The most a portion may be on a gala day, when the usual limits are wrong
  // for it — a race-day breakfast still wants only one more rice cake. See
  // lib/gala.ts. Null leaves it to the general rule.
  await sql`alter table ingredients add column if not exists gala_max_grams numeric`;

  // --- Food knowledge, shopping ------------------------------------------
  // fibre_100 / fibre_estimated are still created for databases that predate
  // this version, but nothing reads them: the app tracks four macros.
  await sql`alter table ingredients add column if not exists fibre_100 numeric not null default 0`;
  await sql`alter table ingredients add column if not exists fibre_estimated boolean not null default false`;
  await sql`alter table ingredients add column if not exists food_class text`;
  await sql`alter table ingredients add column if not exists aisle text`;
  await sql`alter table ingredients add column if not exists pack_grams numeric`;

  await sql`alter table meals add column if not exists times_per_day numeric not null default 1`;
  await sql`alter table meals add column if not exists day_types text[]`; // legacy
  await sql`alter table meals add column if not exists day_type_ids int[]`;
  // Cooked ahead in one go and served by weight, rather than plated fresh.
  await sql`alter table meals add column if not exists batch boolean not null default false`;
  // Share of its group's calories, where several meals appear on the same days.
  await sql`alter table meals add column if not exists share_pct numeric`;

  await sql`alter table profile add column if not exists body_fat_pct numeric`;
  await sql`alter table profile add column if not exists fibre_per_1000 numeric not null default 14`;
  await sql`alter table profile add column if not exists carb_floor_per_kg numeric not null default 1.0`;
  await sql`alter table profile add column if not exists cycling boolean not null default false`;
  await sql`alter table profile add column if not exists day_adjust jsonb`; // legacy
  await sql`alter table profile add column if not exists week jsonb`; // legacy
  await sql`alter table profile add column if not exists week_ids jsonb`;
  await sql`alter table profile add column if not exists base_activity numeric not null default 1.3`;
  // Deliberately defaulted to the old model: an existing profile keeps the
  // numbers it had, and opts in to session-based energy from the Plan page.
  // A brand-new profile is inserted as 'sessions' below.
  await sql`alter table profile add column if not exists energy_model text not null default 'flat'`;
  await sql`alter table profile add column if not exists protein_basis text not null default 'bodyweight'`;
  // Body fat: typed in, or estimated from a tape. neck/hip are one-offs; waist
  // is mirrored here from the latest weigh-in so the estimate stays current.
  await sql`alter table profile add column if not exists bf_source text not null default 'none'`;
  await sql`alter table profile add column if not exists neck_cm numeric`;
  await sql`alter table profile add column if not exists hip_cm numeric`;
  await sql`alter table profile add column if not exists waist_cm numeric`;
  await sql`alter table profile add column if not exists phase_name text`;
  await sql`alter table profile add column if not exists phase_start date`;
  await sql`alter table profile add column if not exists phase_weeks int not null default 0`;
  await sql`alter table profile add column if not exists phase_start_adjust numeric`;
  await sql`alter table profile add column if not exists phase_end_adjust numeric`;
  await sql`alter table profile add column if not exists calibrated_tdee numeric`;
  await sql`alter table profile add column if not exists use_calibration boolean not null default false`;
  // The self-correcting part of the calorie target, written once a week by the
  // roll. Defaults to zero, so an account that has never scanned is exactly
  // where it was — the steer can only move what it has evidence about.
  await sql`alter table profile add column if not exists recomp_adjust numeric not null default 0`;
  // On by default, so the steer shapes protein and fat as well as the total —
  // otherwise every calorie it moves lands on carbohydrate. See `shapeMacros`.
  await sql`alter table profile add column if not exists adapt_macros boolean not null default true`;
  // How hard to push toward the goal. Null on purpose for every profile that
  // predates it: the profile route reads a null as "still on the old block"
  // and converts it once, folding what the block was adding into the steer so
  // the calories don't jump. See legacyBlockAdjust in lib/nutrition.ts.
  await sql`alter table profile add column if not exists pace text`;
  await sql`alter table profile add column if not exists shop_days int not null default 7`;
  await sql`alter table profile add column if not exists shop_start_dow int not null default 6`;
  await sql`alter table profile add column if not exists plan_roll_dow int not null default 1`;
  // The figures this week's targets are built on, and when they were last
  // rolled forward. Deliberately separate from weight_kg: the plan must not
  // move under you every time you stand on the scale, only once a week on
  // shopping day, so what you buy and what you eat agree all week.
  await sql`alter table profile add column if not exists plan_weight_kg numeric`;
  await sql`alter table profile add column if not exists plan_bf_pct numeric`;
  await sql`alter table profile add column if not exists plan_updated_on date`;
  await sql`alter table profile add column if not exists auto_roll boolean not null default true`;
  // When the steer last actually moved, and by how much, so it can wait for
  // one change to show on the scale before making another.
  await sql`alter table profile add column if not exists steer_moved_on date`;
  // Where a recomposition stops: reach this body fat and the plan holds it and
  // fuels the training instead of cutting. See ATHLETIC_HOLD in lib/nutrition.ts.
  await sql`alter table profile add column if not exists bf_target_pct numeric`;
  // When to reach it by, and the meets and weeks off the plan works around.
  await sql`alter table profile add column if not exists bf_target_by date`;
  await sql`alter table profile add column if not exists events jsonb not null default '[]'::jsonb`;
  // How much of the deficit a taper or race week carries; the steer's own
  // value is kept. See deficitScaleOn in lib/nutrition.ts.
  await sql`alter table profile add column if not exists deficit_scale numeric not null default 1`;
  await sql`alter table profile add column if not exists next_deficit_scale numeric`;
  // The deficit a target date needs, planned up front. See paceAdjustFor.
  await sql`alter table profile add column if not exists pace_adjust numeric not null default 0`;
  await sql`alter table profile add column if not exists next_pace_adjust numeric`;
  // A week's payback for an extra cheat meal the week before. See paybackAdjust.
  await sql`alter table profile add column if not exists payback_adjust numeric not null default 0`;
  await sql`alter table profile add column if not exists next_payback_adjust numeric`;
  // The one week a second cheat meal was allowed in. A one-off, set by hand.
  await sql`alter table profile add column if not exists extra_cheat_week date`;
  await sql`alter table profile add column if not exists steer_last_step numeric not null default 0`;
  // Next week, decided on review day (the day before shopping) and held here
  // until roll day — or Sunday evening once the day's meals are ticked off.
  // Server-written only. See lib/review.ts.
  await sql`alter table profile add column if not exists next_apply_on date`;
  await sql`alter table profile add column if not exists next_reviewed_on date`;
  await sql`alter table profile add column if not exists next_plan_weight_kg numeric`;
  await sql`alter table profile add column if not exists next_plan_bf_pct numeric`;
  await sql`alter table profile add column if not exists plan_bmr_kcal numeric`;
  await sql`alter table profile add column if not exists next_plan_bmr_kcal numeric`;
  await sql`alter table profile add column if not exists next_recomp_adjust numeric`;
  await sql`alter table profile add column if not exists next_review jsonb`;
  await sql`alter table profile add column if not exists last_review jsonb`;
  // Lean protein and fat toward the days with training in them.
  await sql`alter table profile add column if not exists periodise boolean not null default true`;

  await sql`alter table log_entries add column if not exists day_type text`; // legacy
  await sql`alter table log_entries add column if not exists day_type_id int`;
  // Clock time the meal was actually eaten, 'HH:MM'. Null on anything logged
  // before the app asked, which is why nothing may assume it is there.
  await sql`alter table log_entries add column if not exists at_time text`;

  // A day type is a name and a list of sessions. Everything else — which meals
  // appear, what the day costs, which weekdays use it — hangs off these rows.
  await sql`create table if not exists day_types (
    id          serial primary key,
    name        text not null,
    sort_order  int  not null default 0,
    sessions    jsonb not null default '[]'::jsonb,
    fixed_kcal  numeric,
    percent     numeric,
    created_at  timestamptz not null default now()
  )`;

  // Supplements are a fixed dose you tick off, not an ingredient the fit can
  // resize. Kept in their own table for exactly that reason.
  await sql`create table if not exists supplements (
    id            serial primary key,
    name          text    not null,
    dose          numeric not null default 0,
    unit          text    not null default 'g',
    timing        text    not null default 'anytime',
    meal_id       int references meals(id) on delete set null,
    day_type_ids  int[],
    times_per_day numeric not null default 1,
    kcal          numeric not null default 0,
    protein       numeric not null default 0,
    carbs         numeric not null default 0,
    fat           numeric not null default 0,
    note          text,
    sort_order    int     not null default 0,
    created_at    timestamptz not null default now()
  )`;

  // One row per supplement actually taken on a day.
  await sql`create table if not exists supplement_log (
    day           date not null,
    supplement_id int  not null references supplements(id) on delete cascade,
    taken         int  not null default 1,
    at_time       text,
    created_at    timestamptz not null default now(),
    primary key (day, supplement_id)
  )`;

  await sql`create table if not exists pantry (
    id serial primary key,
    name text not null unique,
    grams numeric not null default 0,
    updated_at timestamptz not null default now()
  )`;
  // The moment the grams figure was true. Everything eaten since is taken off it on
  // the way out, so the cupboard runs itself down as meals are ticked. Rows
  // from before this existed start counting from when they were last edited.
  await sql`alter table pantry add column if not exists counted_at timestamptz`;
  await sql`alter table pantry add column if not exists counted_on date`;
  await sql`update pantry set counted_at = updated_at where counted_at is null`;

  // One row per time you stood on the scale. Waist is optional and weekly is
  // plenty — in a recomposition it's the number that actually moves. The tag
  // records when in the day it was taken, because that's a systematic offset
  // rather than noise and has to be corrected before anything reads the trend.
  await sql`create table if not exists weigh_ins (
    day        date primary key,
    weight_kg  numeric,
    waist_cm   numeric,
    tag        text not null default 'morning',
    note       text,
    created_at timestamptz not null default now()
  )`;
  await sql`alter table weigh_ins add column if not exists tag text not null default 'morning'`;
  // The clock time you actually stood on the scale. Strictly better than the
  // three-bucket tag it replaces — the correction can be a curve rather than
  // a step — but the tag stays for readings taken before this existed.
  await sql`alter table weigh_ins add column if not exists at_time text`;
  // Measurements taken alongside the weigh-in, so body fat can trend rather
  // than being a single figure typed in months ago.
  await sql`alter table weigh_ins add column if not exists neck_cm numeric`;
  await sql`alter table weigh_ins add column if not exists hip_cm numeric`;
  await sql`alter table weigh_ins add column if not exists sf_chest numeric`;
  await sql`alter table weigh_ins add column if not exists sf_abdomen numeric`;
  await sql`alter table weigh_ins add column if not exists sf_thigh numeric`;
  await sql`alter table weigh_ins add column if not exists sf_tricep numeric`;
  await sql`alter table weigh_ins add column if not exists sf_suprailiac numeric`;
  await sql`alter table weigh_ins add column if not exists bf_pct numeric`;
  await sql`alter table weigh_ins add column if not exists bf_method text`;
  // Everything else the scale reports on a scan morning. All optional — body
  // fat is the one a scan is saved on; these fill the picture in. See
  // lib/scan.ts for which of them the app reads and which it only shows.
  await sql`alter table weigh_ins add column if not exists muscle_kg numeric`;
  await sql`alter table weigh_ins add column if not exists water_pct numeric`;
  await sql`alter table weigh_ins add column if not exists bone_kg numeric`;
  await sql`alter table weigh_ins add column if not exists visceral_fat numeric`;
  await sql`alter table weigh_ins add column if not exists subq_fat_pct numeric`;
  await sql`alter table weigh_ins add column if not exists skeletal_pct numeric`;
  await sql`alter table weigh_ins add column if not exists protein_pct numeric`;
  await sql`alter table weigh_ins add column if not exists bmr_kcal numeric`;
  await sql`alter table weigh_ins add column if not exists body_age numeric`;
  // The five segments, muscle and fat in kg each — left arm, right arm, trunk,
  // left leg, right leg. Shown and trended; only their total ever reaches the
  // steer, and then only as a second opinion on `muscle_kg`. The reasoning is
  // in lib/scan.ts's header.
  //
  // Written out one per line rather than generated in a loop, because `sql`
  // here is the statement collector (see `collector()`) and it is a tagged
  // template and nothing else. A loop would need `sql.query`, which the
  // collector does not have and which would skip the batching if it did.
  await sql`alter table weigh_ins add column if not exists seg_la_muscle_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_la_fat_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_ra_muscle_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_ra_fat_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_tr_muscle_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_tr_fat_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_ll_muscle_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_ll_fat_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_rl_muscle_kg numeric`;
  await sql`alter table weigh_ins add column if not exists seg_rl_fat_kg numeric`;

  await sql`create table if not exists shop_checks (
    key text primary key,
    checked boolean not null default false,
    updated_at timestamptz not null default now()
  )`;
  // What ticking a line put into the cupboard, so unticking can take exactly
  // that back out again. See lib/stock.ts.
  await sql`alter table shop_checks add column if not exists bought_grams numeric`;
  await sql`alter table shop_checks add column if not exists name text`;

  // Portions agreed but not yet in force.
  //
  // Keyed by (meal, position, name) and NOT by ingredient id, because
  // ingredient ids are not stable: saving a meal deletes its ingredient rows
  // and inserts fresh ones, so every id changes. Keying on the id meant a
  // staged change was dead the moment anything touched that meal — which
  // included the save the staging flow itself did one line earlier.
  // Only the old id-keyed table goes; a correctly-shaped one keeps whatever is
  // staged in it, because dropping that on every migration would silently
  // throw away a change someone was relying on.
  await sql`do $$ begin
    if exists (select 1 from information_schema.columns
               where table_name = 'pending_portions' and column_name = 'ingredient_id')
    then drop table pending_portions; end if;
  end $$`;
  await sql`create table if not exists pending_portions (
    meal_id    int  not null references meals(id) on delete cascade,
    slot       int  not null,
    name       text not null,
    grams      numeric not null,
    was_grams  numeric,
    staged_on  date not null default current_date,
    apply_on   date not null,
    note       text,
    created_at timestamptz not null default now(),
    primary key (meal_id, slot)
  )`;

  // What the portions were before the last bulk change, so any of them can be
  // undone. Written by the weekly re-fit, by a staged change coming into
  // force, and by Recalculate. See lib/history.ts.
  await sql`create table if not exists portion_history (
    id         serial primary key,
    changed_on date not null default current_date,
    reason     text not null,
    rows       jsonb not null,
    created_at timestamptz not null default now()
  )`;

  // One meal out, entered as macros because that is all a menu tells you.
  // Never resized by the optimiser and never written back into the plan — it
  // is a fact about one day, not a change to the week. See lib/cheat.ts.
  await sql`create table if not exists cheat_meals (
    id         serial primary key,
    day        date not null unique,
    meal_id    int references meals(id) on delete set null,
    name       text not null default 'Cheat meal',
    kcal       numeric not null default 0,
    protein    numeric not null default 0,
    carbs      numeric not null default 0,
    fat        numeric not null default 0,
    note       text,
    created_at timestamptz not null default now()
  )`;

  /* --- Accounts ---------------------------------------------------------
   *
   * The app began as one person's, and every table was written on that
   * assumption: one profile row, one set of meals, one weigh-in per day. Making
   * room for a second person is a `user_id` on everything that is owned, and a
   * filter on every query that reads it.
   *
   * Two details in here matter more than they look:
   *
   *  - **The default is 1, and user 1 is the original owner.** Every existing
   *    row therefore belongs to them the moment the column appears, with no
   *    backfill statement to get wrong and no window where data is orphaned.
   *  - **The keys that were unique per install have to become unique per
   *    person.** One weigh-in a day is right; one weigh-in a day *for everyone
   *    who ever signs up* is a second account silently overwriting the first's
   *    Tuesday. Those are the constraint swaps below, and they are the whole
   *    reason this migration is more than an ALTER or two.
   */
  await sql`create table if not exists users (
    id           serial primary key,
    username     text not null unique,
    display_name text not null,
    pw_hash      text not null,
    pw_salt      text not null,
    created_at   timestamptz not null default now(),
    last_seen    timestamptz
  )`;

  // Written out rather than looped, because a table name cannot be a bound
  // parameter and building this SQL by hand from a list is how injection bugs
  // start — even from a list that is right here in the file.
  await sql`alter table day_types add column if not exists user_id int not null default 1`;
  await sql`alter table meals add column if not exists user_id int not null default 1`;
  await sql`alter table ingredients add column if not exists user_id int not null default 1`;
  await sql`alter table log_entries add column if not exists user_id int not null default 1`;
  await sql`alter table weigh_ins add column if not exists user_id int not null default 1`;
  await sql`alter table supplements add column if not exists user_id int not null default 1`;
  await sql`alter table supplement_log add column if not exists user_id int not null default 1`;
  await sql`alter table pantry add column if not exists user_id int not null default 1`;
  await sql`alter table shop_checks add column if not exists user_id int not null default 1`;
  await sql`alter table pending_portions add column if not exists user_id int not null default 1`;
  await sql`alter table portion_history add column if not exists user_id int not null default 1`;
  await sql`alter table cheat_meals add column if not exists user_id int not null default 1`;

  await sql`create index if not exists day_types_user_idx on day_types(user_id)`;
  await sql`create index if not exists meals_user_idx on meals(user_id)`;
  await sql`create index if not exists ingredients_user_idx on ingredients(user_id)`;
  await sql`create index if not exists log_entries_user_idx on log_entries(user_id, day)`;
  await sql`create index if not exists supplements_user_idx on supplements(user_id)`;
  await sql`create index if not exists supplement_log_user_idx on supplement_log(user_id, day)`;
  await sql`create index if not exists pantry_user_idx on pantry(user_id)`;
  await sql`create index if not exists pending_user_idx on pending_portions(user_id)`;
  await sql`create index if not exists portion_history_user_idx on portion_history(user_id, changed_on desc)`;
  await sql`create index if not exists cheat_meals_user_idx on cheat_meals(user_id)`;

  // One profile row per account, keyed by the account id.
  await sql`alter table profile drop constraint if exists profile_singleton`;
  await sql`alter table profile alter column id drop default`;

  // Was "one weigh-in a day"; now "one weigh-in a day each".
  await sql`alter table weigh_ins drop constraint if exists weigh_ins_pkey`;
  await sql`alter table weigh_ins add constraint weigh_ins_pkey primary key (user_id, day)`;

  await sql`alter table shop_checks drop constraint if exists shop_checks_pkey`;
  await sql`alter table shop_checks add constraint shop_checks_pkey primary key (user_id, key)`;

  await sql`alter table pantry drop constraint if exists pantry_name_key`;
  await sql`create unique index if not exists pantry_user_name_idx on pantry(user_id, name)`;

  await sql`alter table cheat_meals drop constraint if exists cheat_meals_day_key`;
  // One a day, except on a gala day, which may hold as many as were eaten:
  // ordinary days keep using slot 0, so "replace today's" still means one row.
  await sql`alter table cheat_meals add column if not exists slot int not null default 0`;
  await sql`drop index if exists cheat_meals_user_day_idx`;
  await sql`create unique index if not exists cheat_meals_user_day_slot_idx on cheat_meals(user_id, day, slot)`;

  // A race day eaten at a quarter more carbohydrate, and the kind of day it
  // was built on. Read by Today, the cheat meal rules and the steer.
  await sql`create table if not exists gala_days (
    user_id          int  not null,
    day              date not null,
    base_day_type_id int,
    created_at       timestamptz not null default now(),
    primary key (user_id, day)
  )`;

  await sql`create index if not exists pending_apply_idx on pending_portions(apply_on)`;
  await sql`create index if not exists portion_history_idx on portion_history(changed_on desc)`;
  await sql`create index if not exists log_entries_day_idx on log_entries(day)`;
  await sql`create index if not exists ingredients_meal_idx on ingredients(meal_id)`;
  await sql`
    insert into profile (id, energy_model, cycling)
    values (1, 'sessions', true)
    on conflict (id) do nothing`;

  // ======================================================================
  // Lane (v2): one app for food, swimming and the gym.
  // ======================================================================

  // --- Unlock: a trusted device plus a pattern ---------------------------
  // A device is enrolled once with the password; after that it opens with
  // the pattern. The device secret is stored hashed, so a database leak
  // doesn't hand out working devices.
  await sql`create table if not exists devices (
    id          text primary key,
    user_id     int  not null,
    secret_hash text not null,
    label       text not null default '',
    created_at  timestamptz not null default now(),
    last_seen   timestamptz,
    fails       int  not null default 0,
    revoked_at  timestamptz
  )`;
  await sql`create index if not exists devices_user_idx on devices(user_id)`;
  await sql`alter table users add column if not exists pattern_hash text`;
  await sql`alter table users add column if not exists pattern_salt text`;
  await sql`alter table users add column if not exists lock_minutes int not null default 30`;

  // Personal token for the iPhone Shortcut that sends scale readings in.
  await sql`create table if not exists api_tokens (
    id         serial primary key,
    user_id    int  not null,
    token_hash text not null unique,
    label      text not null default 'Shortcut',
    created_at timestamptz not null default now(),
    last_used  timestamptz
  )`;

  // Supplements on the day's timeline: which meal they go with (null = by timing),
  // and whether they're only for training days.
  await sql`alter table supplements add column if not exists slot text`;
  await sql`alter table supplements add column if not exists training_only boolean not null default false`;

  // Fitdays cloud link: the app signs in to your Fitdays account and pulls each
  // measurement automatically. Only the password *digests* Fitdays' own login
  // uses are kept, encrypted with AUTH_SECRET — never the password itself.
  await sql`create table if not exists fitdays_link (
    user_id     int primary key,
    region      text not null default 'eu',
    identifier  text not null,
    secret_enc  text not null,
    client_id   text not null,
    token       text,
    last_sync   timestamptz,
    last_error  text,
    created_at  timestamptz not null default now()
  )`;
  // Every record exactly as Fitdays sent it, so nothing it measures is ever lost.
  await sql`create table if not exists fitdays_records (
    user_id     int  not null,
    record_id   text not null,
    measured_at timestamptz,
    raw         jsonb not null,
    primary key (user_id, record_id)
  )`;

  // Which fields of a weigh-in were worked out by Lane (lib/derive.ts) rather than measured.
  await sql`alter table weigh_ins add column if not exists derived text[] not null default '{}'`;
  // A Fitdays account can hold several people; only this one's readings are yours.
  await sql`alter table fitdays_link add column if not exists account_user_id text`;
  // Raw bioimpedance per segment from the Fitdays report: { khz20: [RA, LA, TR, RL, LL], khz100: [...] } in ohms.
  await sql`alter table weigh_ins add column if not exists impedance jsonb`;

  // --- Profile additions ---------------------------------------------------
  // focus: what the plan is prioritising right now (perform | balanced | lean),
  // focus_auto: let the coach pick it from the scale.
  await sql`alter table profile add column if not exists focus text not null default 'balanced'`;
  await sql`alter table profile add column if not exists focus_auto boolean not null default true`;
  await sql`alter table profile add column if not exists swim_week jsonb`;
  await sql`alter table profile add column if not exists gym_schedule jsonb`;
  await sql`alter table profile add column if not exists wave_anchor date`;
  await sql`alter table profile add column if not exists lane_steer numeric not null default 0`;
  await sql`alter table profile add column if not exists lane_steer_on date`;
  // Other people's accounts: their own gym plan and taper, whether they've filled in
  // who they are, and which of the first-time prompts they've seen.
  await sql`alter table profile add column if not exists gym_plan jsonb`;
  await sql`alter table profile add column if not exists gym_taper jsonb`;
  await sql`alter table profile add column if not exists setup_done boolean not null default false`;
  await sql`alter table profile add column if not exists guide jsonb not null default '{}'::jsonb`;

  // --- Food library: foods, and meals built from them (no fixed grams) ------
  await sql`create table if not exists foods (
    id          serial primary key,
    user_id     int  not null,
    name        text not null,
    kcal_100    numeric not null default 0,
    protein_100 numeric not null default 0,
    carbs_100   numeric not null default 0,
    fat_100     numeric not null default 0,
    unit_grams  numeric,
    unit_name   text,
    min_grams   numeric,
    max_grams   numeric,
    food_class  text,
    created_at  timestamptz not null default now()
  )`;
  await sql`create index if not exists foods_user_idx on foods(user_id)`;
  await sql`create table if not exists recipes (
    id         serial primary key,
    user_id    int  not null,
    name       text not null,
    slots      text[] not null default '{}',
    items      jsonb not null default '[]'::jsonb,
    favourite  boolean not null default false,
    sort_order int not null default 0,
    created_at timestamptz not null default now()
  )`;
  await sql`create index if not exists recipes_user_idx on recipes(user_id)`;

  // --- The day: what kind of day it is, and what was chosen ----------------
  await sql`create table if not exists day_plans (
    user_id    int  not null,
    day        date not null,
    kind       text not null,
    sessions   jsonb not null default '[]'::jsonb,
    choices    jsonb not null default '{}'::jsonb,
    times      jsonb not null default '{}'::jsonb,
    treat      jsonb,
    updated_at timestamptz not null default now(),
    primary key (user_id, day)
  )`;
  // Meals ticked off, with the grams as eaten: { breakfast: { recipeId, name, items: [{ foodId, grams }] } }.
  await sql`alter table day_plans add column if not exists eaten jsonb not null default '{}'::jsonb`;

  // --- Swimming -------------------------------------------------------------
  await sql`create table if not exists swim_sessions (
    id         serial primary key,
    user_id    int  not null,
    day        date not null,
    slot       text not null default 'pm',
    title      text not null default '',
    raw        text not null default '',
    distance_m int  not null default 0,
    load       numeric not null default 0,
    est_min    numeric not null default 0,
    rpe        int,
    source     text not null default 'text',
    at_time    text,
    created_at timestamptz not null default now()
  )`;
  await sql`create index if not exists swim_sessions_user_idx on swim_sessions(user_id, day)`;
  await sql`create table if not exists meets (
    id             serial primary key,
    user_id        int  not null,
    name           text not null,
    start_day      date not null,
    end_day        date not null,
    course         text not null default 'LC',
    priority       text not null default 'B',
    full_send      boolean not null default false,
    full_send_from date,
    venue          text,
    created_at     timestamptz not null default now()
  )`;
  await sql`create index if not exists meets_user_idx on meets(user_id, start_day)`;
  await sql`create table if not exists swim_events (
    id         serial primary key,
    user_id    int  not null,
    event      text not null,
    course     text not null default 'LC',
    target_ms  int,
    sort_order int not null default 0
  )`;
  await sql`create table if not exists swim_results (
    id         serial primary key,
    user_id    int  not null,
    meet_id    int,
    event_id   int  not null,
    day        date not null,
    time_ms    int  not null,
    round      text,
    created_at timestamptz not null default now()
  )`;
  await sql`create index if not exists swim_results_user_idx on swim_results(user_id, event_id)`;

  // --- Gym ------------------------------------------------------------------
  await sql`create table if not exists gym_exercises (
    id         serial primary key,
    user_id    int  not null,
    session    text not null,
    name       text not null,
    kind       text not null,
    sort_order int  not null default 0,
    per_side   boolean not null default false,
    hold_sec   int[],
    core_reps  int[],
    loaded     boolean not null default true,
    archived   boolean not null default false
  )`;
  await sql`create index if not exists gym_exercises_user_idx on gym_exercises(user_id, session)`;
  // A workout is started and ended by a button, not scheduled to a weekday:
  // the session is whichever comes next in the S1 → S2 → S3 rotation.
  await sql`create table if not exists gym_workouts (
    id         serial primary key,
    user_id    int  not null,
    day        date not null,
    session    text not null,
    mode       text not null default 'build',
    started_at timestamptz not null default now(),
    ended_at   timestamptz,
    notes      text
  )`;
  await sql`create index if not exists gym_workouts_user_idx on gym_workouts(user_id, started_at desc)`;
  await sql`create table if not exists gym_sets (
    id          serial primary key,
    user_id     int  not null,
    day         date not null,
    session     text not null,
    exercise_id text not null,
    set_no      int  not null,
    reps        int  not null,
    weight_kg   numeric,
    rest_sec    int,
    workout_id  int,
    done_at     timestamptz not null default now()
  )`;
  await sql`create index if not exists gym_sets_user_idx on gym_sets(user_id, exercise_id, day)`;
  await sql`create unique index if not exists gym_sets_unique_idx on gym_sets(user_id, workout_id, exercise_id, set_no)`;
  await sql`create table if not exists gym_weeks (
    user_id        int  not null,
    week_start     date not null,
    strength_reps  int,
    power_reps     int,
    off            boolean not null default false,
    note           text,
    primary key (user_id, week_start)
  )`;
  await sql`alter table gym_weeks add column if not exists plan jsonb`;
  await sql`create table if not exists training_blocks (
    id         serial primary key,
    user_id    int  not null,
    name       text not null,
    start_day  date not null,
    end_day    date not null,
    days       jsonb not null default '[]'::jsonb
  )`;
  await sql`create index if not exists training_blocks_user_idx on training_blocks(user_id, start_day)`;

  await batch.flush();

  // The owner's account, so an install that predates sign-in pages still has
  // someone to sign in as. Runs after the flush because it reads back an id.
  await ensureOwner();
}

/**
 * Account 1: whoever was already using this before accounts existed.
 *
 * All their data is already tagged `user_id = 1` by the column defaults above,
 * so this exists purely to give them a way back in. The credentials come from
 * the environment if they were ever set, and from the old built-in defaults if
 * not — because the alternative is an app that migrates itself and then locks
 * its only user out, which is a worse failure than a weak first password. The
 * sign-in page says so until it's changed.
 *
 * The sequence is nudged past 1 afterwards so the next person to sign up gets
 * their own id rather than a duplicate-key error.
 */
async function ensureOwner(): Promise<void> {
  const existing = (await sql`select id from users where id = 1`) as any[];
  if (existing.length) return;

  const username = (process.env.AUTH_USER || "admin").trim().toLowerCase();
  const password = process.env.AUTH_PASSWORD || "1234";
  const salt = newSalt();
  const hash = await hashPassword(password, salt);

  await sql`
    insert into users (id, username, display_name, pw_hash, pw_salt)
    values (1, ${username}, ${username}, ${hash}, ${salt})
    on conflict (id) do nothing`;
  await sql`select setval('users_id_seq', greatest((select max(id) from users), 1))`;
}

/**
 * Bring rows written by an older version up to the current model.
 *
 * Every ingredient gets classified once — which aisle it's in and what size
 * the packet is — so the shopping list never has to guess.
 *
 * It only ever touches rows that haven't been classified yet, so it costs one
 * query on a warm instance and never overwrites anything you've typed.
 */
/**
 * Seed the day types, then move anything written against the old fixed
 * rest/easy/session/double model onto them.
 */
async function migrateDayTypes() {
  const existing = await sql`select id, name from day_types order by sort_order, id`;
  let rows = existing as any[];

  if (rows.length === 0) {
    for (const [i, seed] of SEED_DAY_TYPES.entries()) {
      await sql`
        insert into day_types (name, sort_order, sessions)
        values (${seed.name}, ${i}, ${JSON.stringify(seed.sessions)}::jsonb)`;
    }
    rows = (await sql`select id, name from day_types order by sort_order, id`) as any[];
  }

  const idByName = new Map<string, number>(rows.map((r) => [String(r.name), Number(r.id)]));
  const legacyId = (label: string): number | null =>
    idByName.get(LEGACY_DAY_TYPE_MAP[label] ?? "") ?? null;

  // --- the week -----------------------------------------------------------
  const prof = (await sql`select week, week_ids from profile where id = 1`) as any[];
  const p = prof[0];
  if (p && !p.week_ids) {
    const old = (p.week ?? {}) as Record<string, string>;
    const week: Record<string, number> = {};
    for (const d of WEEKDAYS) {
      const mapped = old[d] ? legacyId(old[d]) : null;
      // No previous week to convert: a sensible swim week to start from.
      week[d] =
        mapped ??
        idByName.get(
          d === "sun"
            ? "Rest"
            : d === "sat"
              ? "Double swim"
              : d === "wed"
                ? "Gym only"
                : d === "tue" || d === "fri"
                  ? "Swim + gym"
                  : "Swim only"
        ) ??
        Number(rows[0]?.id ?? 0);
    }
    await sql`update profile set week_ids = ${JSON.stringify(week)}::jsonb where id = 1`;
  }

  // --- meals --------------------------------------------------------------
  const meals = (await sql`
    select id, day_types from meals
    where day_type_ids is null and day_types is not null`) as any[];
  for (const m of meals) {
    const ids = (m.day_types as string[])
      .map(legacyId)
      .filter((x): x is number => typeof x === "number");
    if (!ids.length) continue;
    await sql`update meals set day_type_ids = ${`{${ids.join(",")}}`}::int[] where id = ${m.id}`;
  }
}

async function backfill() {
  try {
    await migrateDayTypes();
  } catch (e) {
    console.warn("day type migration skipped:", e);
  }
  try {
    const rows = await sql`
      select id, name, kcal_100, protein_100, carbs_100, fat_100
      from ingredients
      where food_class is null`;
    if (!rows.length) return;

    for (const r of rows as any[]) {
      const p = profileFor(r.name, {
        kcal_100: Number(r.kcal_100) || 0,
        protein_100: Number(r.protein_100) || 0,
        carbs_100: Number(r.carbs_100) || 0,
        fat_100: Number(r.fat_100) || 0,
      });
      await sql`
        update ingredients set
          food_class = ${p.cls},
          aisle = ${p.aisle},
          pack_grams = ${p.packGrams}
        where id = ${r.id}`;
    }
  } catch (e) {
    // A backfill failure must never take the app down — the new columns all
    // have defaults, so the worst case is a less clever shopping list.
    console.warn("ingredient backfill skipped:", e);
  }
}
