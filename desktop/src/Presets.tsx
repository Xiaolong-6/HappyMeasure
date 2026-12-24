import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { call } from "./bridge";
import { compareSettings, exactQuantity } from "./comparison";
import { SettingsTable } from "./CompareSettings";
import { dataHelp } from "./help/actions";
import { hint, tip } from "./help/tip";
import { routing } from "./instrumentProfile";
import {
  type Config,
  type Plan,
  measure,
  normalize,
  num,
  programEnd,
  readPresets,
  savePresets,
  source,
  titleFor,
  wire,
} from "./model";
import { Spark } from "./Setup";
import type { Bench } from "./useBench";
import "./presets.css";

type Preset = ReturnType<typeof readPresets>["items"][number];
type Review = { plan: Plan } | { error: string };
type Action = "Save current setup" | "Rename" | "Duplicate" | "Delete";
const pageSize = 8;

function onCurrentInstrument(config: Config, current: Config) {
  return normalize({ ...config, ...routing(current) });
}

// Queue only this page, one request at a time, with the selected program first.
// An immutable config identifies its own result even after a rename, deletion
// or quick selection change. No preview can replace the active draft's plan.
function usePlans(b: Bench, queue: Preset[]) {
  const [results, set] = useState(() => new Map<Config, Review>());
  const pending = useRef(false);
  const next = queue.find((p) => !results.has(p.config))?.config;
  useEffect(() => {
    if (!next || pending.current || b.active || b.busy) return;
    pending.current = true;
    const finish = (result: Review) => {
      pending.current = false;
      set((old) => new Map(old).set(next, result));
    };
    void call<Plan>("preview", {
      config: onCurrentInstrument(next, b.config),
    }).then(
      (plan) => finish({ plan }),
      (error) =>
        finish({
          error: error instanceof Error ? error.message : String(error),
        }),
    );
  }, [next, results, b.active, b.busy, b.config]);
  return results;
}

function summary(c: Config) {
  const unit = source(c);
  const value = (n: number) => exactQuantity(n, unit);
  if (c.sweep_kind === "STEP")
    return (
      value(c.start) + " → " + value(c.stop) + " · " + value(c.step) + " step"
    );
  if (c.sweep_kind === "TIME")
    return (
      value(c.constant_value) +
      " · " +
      (c.continuous_time ? "Until stopped" : exactQuantity(c.duration_s, "s")) +
      (c.fast_acquisition
        ? " · Best effort"
        : " · Every " + exactQuantity(c.interval_s, "s"))
    );
  return (
    (c.adaptive_segments.trim() ? "Segments" : "Logic") +
    " · " +
    unit +
    (c.hysteresis ? " · Forward + reverse" : " · Forward")
  );
}

function pointCount(result?: Review) {
  if (!result) return "Checking…";
  if ("error" in result) return "Invalid";
  const { total } = result.plan;
  return total == null
    ? "Variable count"
    : num(total) + (total === 1 ? " pt" : " pts");
}

function ReviewProgram({
  b,
  item,
  result,
  editing,
}: {
  b: Bench;
  editing: boolean;
  item: Preset;
  result?: Review;
}) {
  const [all, showAll] = useState(false);
  const config = onCurrentInstrument(item.config, b.config);
  const plan = result && "plan" in result ? result.plan : undefined;
  const { rows, differences } = plan
    ? compareSettings(b.config, config)
    : { rows: [], differences: 0 };
  const changed = rows.filter((r) => r.status === "changed");
  const endpoint = programEnd(config, plan);
  const labelChanges = changed.some((r) => r.identity);
  const unsupported =
    b.device &&
    !b.device.fast &&
    !b.device.debug &&
    (config.fast_acquisition || config.custom_acquisition);
  return (
    <>
      {result && "error" in result ? (
        <p className="warning" role="alert">
          {result.error}
        </p>
      ) : (
        <div className="presetPlan">
          {plan && <Spark values={plan.values} positions={plan.positions} />}
          <div>
            <b>
              {titleFor(config)} · {pointCount(result)}
            </b>
            <p>{summary(config)}</p>
            {endpoint && (
              <p>
                {endpoint} · requested{" "}
                {exactQuantity(config.stop, source(config))}
              </p>
            )}
          </div>
        </div>
      )}
      {plan && (
        <>
          <div className="deskRow">
            <b>
              {differences
                ? differences +
                  (differences === 1 ? " setting change" : " setting changes")
                : "Same measurement settings"}
            </b>
            {!!changed.length && (
              <button aria-pressed={all} onClick={() => showAll(!all)}>
                {all ? "Changes only" : "All settings"}
              </button>
            )}
          </div>
          <div className="settingsScroll" key={String(all)}>
            <SettingsTable
              rows={all || !changed.length ? rows : changed}
              left="Current"
              right="Preset"
            />
          </div>
          {labelChanges && (
            <p>
              Device and Comment load with the program and are excluded from the
              count.
            </p>
          )}
          {unsupported && (
            <p className="warning">
              This meter requires Standard acquisition. Choose Standard in Setup
              before starting.
            </p>
          )}
        </>
      )}
      <div className="between presetLoad">
        <p>
          Keep current instrument
          <br />
          <b>{wire(b.config)}</b>
        </p>
        <button
          className="primary"
          {...tip(dataHelp.load)}
          disabled={!plan || editing || b.busy || !!b.active}
          onClick={() => {
            b.replaceDraft(item.config, "Preset · " + item.name);
            b.setSetup(true);
            b.open("");
          }}
        >
          Load preset
        </button>
      </div>
    </>
  );
}

export function Presets({ b }: { b: Bench }) {
  const [{ items, damaged, raw }, store] = useState(readPresets);
  const [query, search] = useState("");
  const [page, go] = useState(0);
  const [choice, pick] = useState<Preset>();
  const [action, edit] = useState<Action>();
  const [input, type] = useState("");
  const [issue, report] = useState("");
  const matches = items.filter((p) =>
    [p.name, titleFor(p.config), p.config.device_name, p.config.operator].some(
      (text) => text.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const offset = page * pageSize;
  const visible = matches.slice(offset, offset + pageSize);
  const selected = choice && visible.includes(choice) ? choice : visible[0];
  const plans = usePlans(b, selected ? [selected, ...visible] : []);
  const task = items.length ? action : "Save current setup";
  const name = input.trim();
  const taken = items.some((p) => p.name === name);
  const invalid =
    task !== "Delete" &&
    (!name || taken || (task === "Save current setup" && !b.preview));

  function begin(next?: Action) {
    edit(next);
    type(
      next === "Rename"
        ? selected.name
        : next === "Duplicate"
          ? selected.name + " (copy)"
          : "",
    );
    report("");
  }
  function apply() {
    if (!task || invalid || b.busy || b.active) return;
    if (readPresets().raw !== raw) {
      report(
        "Presets changed elsewhere. Reopen Presets to review the latest list.",
      );
      return;
    }
    const updated =
      task === "Delete"
        ? undefined
        : {
            name,
            config: task === "Save current setup" ? b.config : selected.config,
          };
    const list = !updated
      ? items.filter((p) => p !== selected)
      : task === "Rename"
        ? items.map((p) => (p === selected ? updated : p))
        : [updated, ...items];
    if (!savePresets(list)) {
      report("Could not save presets. Check available storage and try again.");
      return;
    }
    store({ items: list, damaged: false, raw: JSON.stringify(list) });
    pick(updated);
    go(updated ? Math.floor(list.indexOf(updated) / pageSize) : 0);
    search("");
    begin();
  }
  return (
    <>
      {damaged && (
        <p className="warning" role="alert">
          Some presets could not be read. The original data will be preserved
          before saving changes.
        </p>
      )}
      {!!items.length && !task && (
        <div className="deskTools">
          <label className="deskSearch">
            <Search />
            <input
              type="search"
              aria-label="Search presets"
              placeholder="Find by name, program, device or comment"
              value={query}
              onChange={(event) => {
                search(event.target.value);
                pick(undefined);
                go(0);
                begin();
              }}
            />
          </label>
          <button
            className="outline"
            onClick={() => begin("Save current setup")}
          >
            <Plus /> Save current setup…
          </button>
        </div>
      )}
      {!items.length && (
        <div className="deskEmpty">
          <SlidersHorizontal />
          <strong>No saved presets</strong>
          <p>
            Save the current setup to reuse its program, device and comment.
          </p>
        </div>
      )}
      {task && (
        <form
          className="presetForm"
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          {task === "Delete" ? (
            <div role="alert">
              <b>Delete “{selected.name}”?</b>
              <p>Existing traces and the current setup stay unchanged.</p>
            </div>
          ) : (
            <label {...tip(dataHelp.preset)}>
              <input
                key={task}
                autoFocus={!!items.length}
                aria-label="Preset name"
                placeholder="Preset name"
                value={input}
                onChange={(e) => type(e.target.value)}
              />
              {name &&
                taken &&
                (task !== "Rename" || name !== selected.name) && (
                  <small role="alert">That name is already in use.</small>
                )}
            </label>
          )}
          <button
            type="submit"
            className={task === "Delete" ? "danger" : "primary"}
            disabled={invalid || b.busy || !!b.active}
            {...tip(task === "Save current setup" ? dataHelp.save : undefined)}
          >
            {task === "Save current setup" && <Save />}
            {task === "Delete" ? "Confirm delete" : task}
          </button>
          {!!items.length && (
            <button type="button" className="outline" onClick={() => begin()}>
              Cancel
            </button>
          )}
        </form>
      )}
      {task === "Save current setup" && !b.preview && (
        <p role="status">{b.invalid || "Waiting for a valid setup."}</p>
      )}
      {issue && (
        <p role="alert" className="warning">
          {issue}
        </p>
      )}
      {items.length > 0 && !selected && (
        <div className="deskEmpty">
          <strong>No matching presets</strong>
          <button
            className="outline"
            onClick={() => {
              search("");
              go(0);
            }}
          >
            Clear search
          </button>
        </div>
      )}
      {selected && (
        <div className="deskSplit presetSplit">
          <section>
            <div className="between presetBar">
              <b>
                {matches.length === 1
                  ? "1 preset"
                  : num(matches.length) + " presets"}
              </b>
              {matches.length > pageSize && (
                <div className="row">
                  <small>
                    {offset + 1}–{offset + visible.length}
                  </small>
                  <button
                    aria-label="Previous presets"
                    disabled={!page}
                    onClick={() => {
                      go(page - 1);
                      begin();
                    }}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    aria-label="Next presets"
                    disabled={offset + visible.length === matches.length}
                    onClick={() => {
                      go(page + 1);
                      begin();
                    }}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
            </div>
            <div className="deskList" key={page + query}>
              {visible.map((item, i) => {
                const result = plans.get(item.config);
                return (
                  <button
                    key={i}
                    className="deskRow presetChoice"
                    aria-pressed={selected === item}
                    data-invalid={result && "error" in result}
                    onClick={() => {
                      pick(item);
                      begin();
                    }}
                  >
                    <span className="between">
                      <b>{item.name}</b>
                      <strong>{pointCount(result)}</strong>
                    </span>
                    <span>{summary(item.config)}</span>
                    <small>
                      {titleFor(item.config)} · Limit{" "}
                      {exactQuantity(
                        item.config.compliance,
                        measure(item.config),
                      )}
                    </small>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="deskDetail">
            <div className="between presetBar">
              <b>Review · {selected.name}</b>
              <div className="row">
                <button
                  aria-label="Rename preset"
                  {...tip(
                    hint(
                      "Rename preset",
                      "Change the saved name without changing the program.",
                    ),
                  )}
                  onClick={() => begin("Rename")}
                >
                  <Pencil />
                </button>
                <button
                  aria-label="Duplicate preset"
                  {...tip(
                    hint(
                      "Duplicate preset",
                      "Save a copy under a different name.",
                    ),
                  )}
                  onClick={() => begin("Duplicate")}
                >
                  <Copy />
                </button>
                <button
                  aria-label="Delete preset"
                  {...tip(
                    hint(
                      "Delete preset",
                      "Review the name before removing this preset.",
                    ),
                  )}
                  onClick={() => begin("Delete")}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            <ReviewProgram
              key={items.indexOf(selected)}
              editing={!!task}
              b={b}
              item={selected}
              result={plans.get(selected.config)}
            />
          </section>
        </div>
      )}
    </>
  );
}
