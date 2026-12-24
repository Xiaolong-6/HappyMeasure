import { tip, type Tip } from "./help/tip";
import {
  setupHelp,
  quantityHelp,
  editorHelp,
  complianceHelp,
} from "./help/measurement";
import { useState, type KeyboardEvent } from "react";
import { ArrowRight, ArrowRightLeft, ChevronDown } from "lucide-react";
import { exactQuantity } from "./comparison";
import { measure, parse, source, type Config, type Patch } from "./model";

// Enter follows numeric fields, skipping disabled inputs and closed details.
// Tab keeps the native focus order, including buttons and checkboxes.
function nextField(event: KeyboardEvent<HTMLInputElement>) {
  if (
    event.key !== "Enter" ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.nativeEvent.isComposing
  )
    return;
  const target = event.currentTarget;
  const fields = Array.from(
    target
      .closest("fieldset")!
      .querySelectorAll<HTMLInputElement>("input:not([type=checkbox]):enabled"),
  ).filter((el) => el.getClientRects().length);
  event.preventDefault();
  const next = fields[fields.indexOf(target) + (event.shiftKey ? -1 : 1)];
  if (next) next.focus();
  else target.blur();
}

// Preserve exactly what the operator typed until blur, including invalid
// input. A bare number always has the base unit, regardless of the previous
// value's SI prefix. Show that unit as soon as the explicit suffix is gone.
export function Quantity({
  label,
  help,
  value,
  unit = "",
  set,
  disabled = false,
  integer = false,
}: {
  label: string;
  help: Tip;
  value: number;
  unit?: string;
  set: (n: number) => void;
  disabled?: boolean;
  integer?: boolean;
}) {
  const [buffer, write] = useState<{
    raw: string;
    parsed: number;
    unit: string;
  }>();
  const valid = Number.isFinite(value);
  const raw =
    buffer && buffer.unit === unit && Object.is(value, buffer.parsed)
      ? buffer.raw
      : valid
        ? exactQuantity(value, unit)
        : "";
  const implicit = unit && !raw.trim().endsWith(unit) ? unit : "";
  const description = unit
    ? (valid ? exactQuantity(value, unit) + " · " : "") +
      "Base unit " +
      unit +
      " · SI prefixes accepted with unit"
    : "";
  return (
    <label
      className="field unitField"
      {...tip(quantityHelp(help, unit, exactQuantity(value, unit)))}
    >
      <span>{label}</span>
      <span className="unitInput" data-unit={implicit}>
        <input
          className="quantity"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-invalid={!valid}
          aria-description={description || undefined}
          disabled={disabled}
          value={raw}
          onKeyDown={nextField}
          onFocus={(e) => e.target.select()}
          onBlur={() => {
            if (valid) write(undefined);
          }}
          onChange={(e) => {
            const text = e.target.value;
            const n = parse(text.replace("−", "-"), unit);
            const parsed = integer && !Number.isInteger(n) ? NaN : n;
            write({ raw: text, parsed, unit });
            set(parsed);
          }}
        />
      </span>
    </label>
  );
}

type Edit = { c: Config; patch: Patch };

export function Electrical({
  c,
  patch,
  switchMode,
}: Edit & { switchMode: (mode: Config["mode"]) => void }) {
  const voltage = c.mode === "VOLT";
  return (
    <div className="electrical">
      <label className="directionPicker" {...tip(setupHelp.direction)}>
        <span className="signalLabels" aria-hidden>
          <span>Source</span>
          <span>Measure</span>
        </span>
        <span className="signalPath" aria-hidden>
          <b>{voltage ? "Voltage" : "Current"}</b>
          <ArrowRight />
          <b>{voltage ? "Current" : "Voltage"}</b>
          <ChevronDown />
        </span>
        <select
          value={c.mode}
          aria-label="Source → Measure"
          onChange={(e) => switchMode(e.target.value as Config["mode"])}
        >
          <option value="VOLT">Voltage → Current</option>
          <option value="CURR">Current → Voltage</option>
        </select>
      </label>
      <Quantity
        label="Compliance"
        help={complianceHelp(c.mode)}
        unit={measure(c)}
        value={c.compliance}
        set={(v) => patch({ compliance: v })}
      />
    </div>
  );
}

export function SweepFields({ c, patch }: Edit) {
  const unit = source(c);
  return (
    <div className="parameterBank triple sweepFields">
      <Quantity
        label="Start"
        help={setupHelp.start}
        unit={unit}
        value={c.start}
        set={(v) => patch({ start: v })}
      />
      <button
        type="button"
        className="swapEndpoints"
        {...tip(setupHelp.swap)}
        aria-label="Swap start and stop"
        disabled={
          !Number.isFinite(c.start) ||
          !Number.isFinite(c.stop) ||
          c.start === c.stop
        }
        onClick={() => patch({ start: c.stop, stop: c.start })}
      >
        <ArrowRightLeft />
      </button>
      <Quantity
        label="Stop"
        help={setupHelp.stop}
        unit={unit}
        value={c.stop}
        set={(v) => patch({ stop: v })}
      />
      <Quantity
        label="Step"
        help={setupHelp.step}
        unit={unit}
        value={c.step}
        set={(v) => patch({ step: v })}
      />
    </div>
  );
}

// Increment only an explicit numeric suffix. Preserve padding in labels such
// as "DUT 009", and always leave the recorded trace's name untouched.
export function RunLabels({ c, patch }: Edit) {
  const next = c.device_name.replace(
    /(?<!\d)(\d{1,32})(\s*)$/,
    (_, id, tail) =>
      (BigInt(id) + 1n).toString().padStart(id.length, "0") + tail,
  );
  return (
    <div className="pair runLabels">
      <div className="deviceLabel">
        <label className="field" {...tip(setupHelp.device)}>
          <span>Device</span>
          <input
            value={c.device_name}
            onKeyDown={nextField}
            onChange={(e) => patch({ device_name: e.target.value })}
          />
        </label>
        {next !== c.device_name && (
          <button
            type="button"
            aria-label="Increment device number"
            {...tip(editorHelp.nextDevice(next))}
            onClick={() => patch({ device_name: next })}
          >
            +1
          </button>
        )}
      </div>
      <label className="field" {...tip(setupHelp.comment)}>
        <span>Comment</span>
        <input
          value={c.operator}
          placeholder="Optional note"
          onKeyDown={nextField}
          onChange={(e) => patch({ operator: e.target.value })}
        />
      </label>
    </div>
  );
}
