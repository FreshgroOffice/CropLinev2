import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  LineChart, Line, AreaChart, Area, ResponsiveContainer,
  XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine,
} from "recharts";
import {
  LayoutDashboard, PlusCircle, Leaf, Sprout, Tractor, Scissors, SprayCan,
  TrendingUp, TrendingDown, Minus, X, Trash2, Target, Check, Clock,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/*  Operations & their metrics                                        */
/* ------------------------------------------------------------------ */
/* better: true (up=good) | false (down=good) | null (neutral)        */

const ACTIVITIES = {
  hoe: {
    id: "hoe", name: "Rotary Hoe", color: "#2F6B47", icon: Tractor,
    inputs: [
      { key: "travelSpeed", label: "Travel speed", unit: "km/h", step: "any", placeholder: "e.g. 6" },
      { key: "meters",      label: "Meters hoed",  unit: "m",    step: "any", placeholder: "e.g. 1200" },
      { key: "blocks",      label: "Blocks hoed",  unit: "",     step: "1",   placeholder: "e.g. 4" },
    ],
    metrics: [
      { id: "duration",    label: "Hoeing duration", unit: "",     kind: "duration", better: null },
      { id: "travelSpeed", label: "Travel speed",    unit: "km/h", decimals: 1, better: true },
      { id: "meters",      label: "Meters hoed",     unit: "m",    decimals: 0, better: true },
      { id: "blocks",      label: "Blocks hoed",     unit: "",     decimals: 0, better: true },
    ],
  },
  harvest: {
    id: "harvest", name: "Harvest", color: "#C18A2A", icon: Scissors,
    inputs: [
      { key: "kg",          label: "Harvest weight",     unit: "kg",   step: "any", placeholder: "e.g. 540" },
      { key: "labourUnits", label: "Units of labour",    unit: "ppl",  step: "any", placeholder: "e.g. 4" },
      { key: "hourlyCost",  label: "Hourly cost / unit", unit: "$/h",  step: "any", placeholder: "e.g. 32" },
    ],
    metrics: [
      { id: "duration",  label: "Harvest duration", unit: "",     kind: "duration", better: null },
      { id: "kg",        label: "KG harvested",     unit: "kg",   decimals: 1, better: true },
      { id: "kgPerHour", label: "KG per hour",      unit: "kg/h", decimals: 1, better: true, derived: true },
      { id: "costPerKg", label: "Cost per kg",      unit: "$/kg", decimals: 2, better: false, derived: true },
    ],
  },
  spray: {
    id: "spray", name: "Spraying", color: "#3C7A86", icon: SprayCan,
    inputs: [
      { key: "litres", label: "Litres sprayed", unit: "L", step: "any", placeholder: "e.g. 800" },
    ],
    metrics: [
      { id: "duration",      label: "Spraying duration", unit: "",    kind: "duration", better: null },
      { id: "litres",        label: "Litres sprayed",    unit: "L",   decimals: 0, better: null },
      { id: "litresPerHour", label: "Litres per hour",   unit: "L/h", decimals: 1, better: true, derived: true },
    ],
  },
};
const ACTIVITY_ORDER = ["hoe", "harvest", "spray"];
const STORE_KEY = "cropline:ops:v1";

/* ------------------------------------------------------------------ */
/*  Calculations                                                      */
/* ------------------------------------------------------------------ */

function durationMinutes(start, finish) {
  if (!start || !finish) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [fh, fm] = finish.split(":").map(Number);
  if ([sh, sm, fh, fm].some(Number.isNaN)) return null;
  let d = fh * 60 + fm - (sh * 60 + sm);
  if (d < 0) d += 24 * 60; // crossed midnight
  return d;
}

function derive(entry) {
  const dur = durationMinutes(entry.start, entry.finish);
  const hours = dur != null ? dur / 60 : null;
  const i = entry.inputs || {};
  const num = (k) => (i[k] == null || i[k] === "" ? null : Number(i[k]));

  if (entry.activity === "hoe") {
    return { duration: dur, travelSpeed: num("travelSpeed"), meters: num("meters"), blocks: num("blocks") };
  }
  if (entry.activity === "harvest") {
    const kg = num("kg"), units = num("labourUnits"), rate = num("hourlyCost");
    const kgPerHour = hours && hours > 0 && kg != null ? kg / hours : null;
    const costPerKg =
      kg && kg > 0 && hours != null && units != null && rate != null
        ? (hours * units * rate) / kg
        : null;
    return { duration: dur, kg, kgPerHour, costPerKg };
  }
  if (entry.activity === "spray") {
    const litres = num("litres");
    const litresPerHour = hours && hours > 0 && litres != null ? litres / hours : null;
    return { duration: dur, litres, litresPerHour };
  }
  return { duration: dur };
}

/* ------------------------------------------------------------------ */
/*  Formatting                                                        */
/* ------------------------------------------------------------------ */

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);

const today = () => new Date().toISOString().slice(0, 10);

const fmtNum = (v, d = 1) =>
  v == null || Number.isNaN(v)
    ? "—"
    : Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });

function fmtDuration(min) {
  if (min == null || Number.isNaN(min)) return "—";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function fmtMetric(metric, raw) {
  if (raw == null || Number.isNaN(raw)) return "—";
  if (metric.kind === "duration") return fmtDuration(raw);
  return fmtNum(raw, metric.decimals ?? 1);
}

const fmtDate = (iso) => {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/* ------------------------------------------------------------------ */
/*  Persistence                                                       */
/* ------------------------------------------------------------------ */

// Persists to Claude artifact storage when available, otherwise to
// localStorage so the app keeps your data when run as a standalone site.
async function loadState() {
  try {
    if (typeof window !== "undefined" && window.storage) {
      const r = await window.storage.get(STORE_KEY);
      return r ? JSON.parse(r.value) : null;
    }
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    }
  } catch { /* fall through */ }
  return null;
}
async function saveState(data) {
  try {
    if (typeof window !== "undefined" && window.storage) {
      await window.storage.set(STORE_KEY, JSON.stringify(data));
      return;
    }
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    }
  } catch (e) { console.error("Save failed", e); }
}

/* ------------------------------------------------------------------ */
/*  Root                                                              */
/* ------------------------------------------------------------------ */

export default function Cropline() {
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState("dashboard");
  const [entries, setEntries] = useState([]);
  const [targets, setTargets] = useState({});
  const [detail, setDetail] = useState(null); // {activity, metricId}

  useEffect(() => {
    (async () => {
      const s = await loadState();
      if (s) { setEntries(s.entries ?? []); setTargets(s.targets ?? {}); }
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    saveState({ entries, targets });
  }, [loaded, entries, targets]);

  const sorted = useMemo(
    () =>
      [...entries].sort((a, b) =>
        (a.date + (a.start || "")).localeCompare(b.date + (b.start || ""))
      ),
    [entries]
  );

  const seriesFor = useCallback(
    (activity, metricId) =>
      sorted
        .filter((e) => e.activity === activity)
        .map((e) => ({ e, v: derive(e)[metricId] }))
        .filter((x) => x.v != null && !Number.isNaN(x.v))
        .map(({ e, v }) => ({ date: e.date, label: fmtDate(e.date), v })),
    [sorted]
  );

  const addEntry = (entry) => setEntries((e) => [...e, { ...entry, id: uid() }]);
  const deleteEntry = (id) => setEntries((e) => e.filter((x) => x.id !== id));
  const setTarget = (key, val) =>
    setTargets((t) => {
      const next = { ...t };
      if (val == null || val === "") delete next[key];
      else next[key] = Number(val);
      return next;
    });

  if (!loaded)
    return (
      <div style={styles.shell}>
        <Style />
        <div className="hk-loading"><Sprout size={22} /> <span>Opening your field log…</span></div>
      </div>
    );

  return (
    <div style={styles.shell}>
      <Style />
      <header className="hk-top">
        <div className="hk-brand">
          <span className="hk-mark"><Leaf size={18} strokeWidth={2.2} /></span>
          <div><h1>Cropline</h1><p>Field operations log</p></div>
        </div>
        <nav className="hk-tabs" role="tablist" aria-label="Views">
          <TabBtn icon={LayoutDashboard} label="Dashboard" id="dashboard" tab={tab} setTab={setTab} />
          <TabBtn icon={PlusCircle} label="Log work" id="log" tab={tab} setTab={setTab} />
        </nav>
      </header>

      <main className="hk-main">
        {tab === "dashboard" ? (
          <Dashboard
            entries={entries}
            sorted={sorted}
            seriesFor={seriesFor}
            targets={targets}
            onOpen={(activity, metricId) => setDetail({ activity, metricId })}
            goLog={() => setTab("log")}
          />
        ) : (
          <LogView entries={sorted} addEntry={addEntry} deleteEntry={deleteEntry} />
        )}
      </main>

      {detail && (
        <DetailModal
          activity={detail.activity}
          metric={ACTIVITIES[detail.activity].metrics.find((m) => m.id === detail.metricId)}
          series={seriesFor(detail.activity, detail.metricId)}
          target={targets[`${detail.activity}:${detail.metricId}`]}
          onTarget={(v) => setTarget(`${detail.activity}:${detail.metricId}`, v)}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function TabBtn({ icon: Icon, label, id, tab, setTab }) {
  const active = tab === id;
  return (
    <button role="tab" aria-selected={active}
      className={"hk-tab" + (active ? " is-active" : "")} onClick={() => setTab(id)}>
      <Icon size={16} strokeWidth={2} /><span>{label}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Dashboard                                                         */
/* ------------------------------------------------------------------ */

function Dashboard({ entries, sorted, seriesFor, targets, onOpen, goLog }) {
  if (entries.length === 0)
    return (
      <Empty title="Nothing logged yet"
        body="Record a rotary hoe, harvest or spray run and your metrics will build up here automatically."
        action="Log your first run" onAction={goLog} />
    );

  const range = [sorted[0]?.date, sorted.at(-1)?.date];
  const counts = ACTIVITY_ORDER.map((a) => entries.filter((e) => e.activity === a).length);

  return (
    <>
      <div className="hk-overview">
        <div><span className="hk-eyebrow">Runs logged</span><strong>{entries.length}</strong></div>
        <div><span className="hk-eyebrow">Hoe / Harvest / Spray</span>
          <strong>{counts[0]} · {counts[1]} · {counts[2]}</strong></div>
        <div><span className="hk-eyebrow">Period</span>
          <strong>{range[0] ? `${fmtDate(range[0])} – ${fmtDate(range[1])}` : "—"}</strong></div>
        <button className="hk-btn-ghost" onClick={goLog}><PlusCircle size={15} /> Log work</button>
      </div>

      {ACTIVITY_ORDER.map((aid) => {
        const act = ACTIVITIES[aid];
        const Icon = act.icon;
        const has = entries.some((e) => e.activity === aid);
        return (
          <section className="hk-act-section" key={aid}>
            <div className="hk-act-head">
              <span className="hk-act-icon" style={{ background: act.color }}><Icon size={15} color="#fff" /></span>
              <h2>{act.name}</h2>
              {!has && <span className="hk-act-empty">no runs yet</span>}
            </div>
            <div className="hk-grid">
              {act.metrics.map((m) => (
                <MetricCard key={m.id} metric={m} color={act.color}
                  series={seriesFor(aid, m.id)}
                  target={targets[`${aid}:${m.id}`]}
                  onOpen={() => onOpen(aid, m.id)} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

function MetricCard({ metric, color, series, target, onOpen }) {
  const latest = series.at(-1);
  const prev = series.at(-2);
  const change = latest && prev ? latest.v - prev.v : null;
  const pct = change != null && prev?.v ? (change / prev.v) * 100 : null;

  let mood = "flat";
  if (change != null && Math.abs(change) > 1e-9 && metric.better != null)
    mood = (change > 0) === metric.better ? "good" : "bad";
  else if (change != null && Math.abs(change) > 1e-9) mood = "neutral";

  const TrendIcon = change == null || Math.abs(change) < 1e-9 ? Minus : change > 0 ? TrendingUp : TrendingDown;

  const changeText =
    change == null ? "first reading"
      : metric.kind === "duration" ? `${change > 0 ? "+" : "−"}${fmtDuration(Math.abs(change))}`
      : pct != null ? `${change > 0 ? "+" : ""}${fmtNum(pct, 1)}%`
      : `${change > 0 ? "+" : ""}${fmtNum(change, metric.decimals)}`;

  return (
    <button className="hk-card" onClick={onOpen} aria-label={`Open ${metric.label} detail`}>
      <span className="hk-card-spine" style={{ background: color }} />
      <div className="hk-card-head">
        <span className="hk-card-name">{metric.label}</span>
        {metric.derived && <span className="hk-auto">auto</span>}
      </div>

      <div className="hk-readout">
        <span className="hk-value">{latest ? fmtMetric(metric, latest.v) : "—"}</span>
        {metric.unit && latest && metric.kind !== "duration" && <span className="hk-unit">{metric.unit}</span>}
      </div>

      <div className="hk-card-meta">
        <span className={"hk-change m-" + mood}>
          <TrendIcon size={13} strokeWidth={2.4} />{latest ? changeText : "no data yet"}
        </span>
        {target != null && (
          <span className="hk-target"><Target size={11} /> {fmtMetric(metric, target)}{metric.kind !== "duration" ? metric.unit : ""}</span>
        )}
      </div>

      <div className="hk-spark">
        {series.length >= 2 ? (
          <ResponsiveContainer width="100%" height={42}>
            <LineChart data={series} margin={{ top: 4, bottom: 4, left: 2, right: 2 }}>
              {target != null && <ReferenceLine y={target} stroke={color} strokeDasharray="2 3" strokeOpacity={0.5} />}
              <Line type="monotone" dataKey="v" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="hk-spark-empty">{latest ? "Log another run to see a trend" : ""}</div>
        )}
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Detail modal                                                      */
/* ------------------------------------------------------------------ */

function DetailModal({ activity, metric, series, target, onTarget, onClose }) {
  const [t, setT] = useState(target ?? "");
  const color = ACTIVITIES[activity].color;

  useEffect(() => {
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const vals = series.map((s) => s.v);
  const stat = vals.length
    ? { latest: vals.at(-1), avg: vals.reduce((a, b) => a + b, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals) }
    : null;

  return (
    <div className="hk-backdrop" onClick={onClose}>
      <div className="hk-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${metric.label} detail`}>
        <div className="hk-modal-head">
          <div className="hk-modal-title">
            <span className="hk-dot" style={{ background: color }} />
            <h2>{metric.label}</h2>
            <span className="hk-card-cat">{ACTIVITIES[activity].name}{metric.unit ? ` · ${metric.unit}` : ""}</span>
          </div>
          <button className="hk-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        {stat ? (
          <>
            <div className="hk-stats">
              <Stat label="Latest"  v={fmtMetric(metric, stat.latest)} u={metric.kind === "duration" ? "" : metric.unit} accent={color} />
              <Stat label="Average" v={fmtMetric(metric, stat.avg)}    u={metric.kind === "duration" ? "" : metric.unit} />
              <Stat label="Lowest"  v={fmtMetric(metric, stat.min)}    u={metric.kind === "duration" ? "" : metric.unit} />
              <Stat label="Highest" v={fmtMetric(metric, stat.max)}    u={metric.kind === "duration" ? "" : metric.unit} />
            </div>
            <div className="hk-detail-chart">
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={series} margin={{ top: 10, right: 12, left: -8, bottom: 4 }}>
                  <defs>
                    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={color} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#DCE1D5" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#7A8A7E" }} tickLine={false} axisLine={{ stroke: "#DCE1D5" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#7A8A7E" }} tickLine={false} axisLine={false} width={44} />
                  <Tooltip content={<ChartTip metric={metric} />} />
                  {target != null && <ReferenceLine y={target} stroke={color} strokeDasharray="4 4" label={{ value: "target", fontSize: 10, fill: color, position: "right" }} />}
                  <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2.2} fill="url(#fill)" isAnimationActive={false} dot={{ r: 2.5, fill: color }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <p className="hk-modal-empty">No readings for this metric yet.</p>
        )}

        <div className="hk-target-row">
          <label htmlFor="tgt"><Target size={14} /> Target {metric.kind !== "duration" && metric.unit ? `(${metric.unit})` : ""}</label>
          <input id="tgt" type="number" step="any" value={t} placeholder="optional"
            onChange={(e) => setT(e.target.value)} className="hk-input" />
          <button className="hk-btn-primary" onClick={() => onTarget(t === "" ? null : t)}><Check size={14} /> Save target</button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, v, u, accent }) {
  return (
    <div className="hk-stat">
      <span className="hk-stat-label">{label}</span>
      <span className="hk-stat-val" style={accent ? { color: accent } : undefined}>
        {v}{u && <em>{u}</em>}
      </span>
    </div>
  );
}

function ChartTip({ active, payload, label, metric }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="hk-tip">
      <span className="hk-tip-date">{label}</span>
      <span className="hk-tip-val">{fmtMetric(metric, payload[0].value)} {metric.kind === "duration" ? "" : metric.unit}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Log work                                                          */
/* ------------------------------------------------------------------ */

function LogView({ entries, addEntry, deleteEntry }) {
  const [activity, setActivity] = useState("hoe");
  const [date, setDate] = useState(today());
  const [start, setStart] = useState("");
  const [finish, setFinish] = useState("");
  const [inputs, setInputs] = useState({});
  const [note, setNote] = useState("");
  const [flash, setFlash] = useState(false);

  const act = ACTIVITIES[activity];

  const switchActivity = (a) => { setActivity(a); setInputs({}); };
  const setInput = (k, v) => setInputs((i) => ({ ...i, [k]: v }));

  // live preview
  const preview = derive({ activity, start, finish, inputs });
  const autoMetrics = act.metrics.filter((m) => m.kind === "duration" || m.derived);

  const filledInput = act.inputs.some((f) => inputs[f.key] !== "" && inputs[f.key] != null);
  const canSave = !!start && !!finish && filledInput;

  const submit = () => {
    if (!canSave) return;
    const clean = {};
    for (const f of act.inputs) {
      const v = inputs[f.key];
      if (v !== "" && v != null && !Number.isNaN(Number(v))) clean[f.key] = Number(v);
    }
    addEntry({ activity, date, start, finish, inputs: clean, note });
    setInputs({}); setNote(""); setStart(""); setFinish("");
    setFlash(true); setTimeout(() => setFlash(false), 1400);
  };

  const recent = [...entries].reverse().slice(0, 10);

  return (
    <div className="hk-log">
      <section className="hk-panel">
        <div className="hk-seg" role="tablist" aria-label="Operation">
          {ACTIVITY_ORDER.map((a) => {
            const A = ACTIVITIES[a]; const Icon = A.icon; const on = a === activity;
            return (
              <button key={a} role="tab" aria-selected={on}
                className={"hk-seg-btn" + (on ? " on" : "")}
                style={on ? { background: A.color, borderColor: A.color } : undefined}
                onClick={() => switchActivity(a)}>
                <Icon size={15} /> {A.name}
              </button>
            );
          })}
        </div>

        <div className="hk-time-grid">
          <div className="hk-field">
            <label htmlFor="d">Date</label>
            <input id="d" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} className="hk-input" />
          </div>
          <div className="hk-field">
            <label htmlFor="s"><Clock size={12} /> Start time</label>
            <input id="s" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="hk-input" />
          </div>
          <div className="hk-field">
            <label htmlFor="f"><Clock size={12} /> Finish time</label>
            <input id="f" type="time" value={finish} onChange={(e) => setFinish(e.target.value)} className="hk-input" />
          </div>
        </div>

        <div className="hk-fields">
          {act.inputs.map((f) => (
            <div className="hk-field" key={f.key}>
              <label htmlFor={"in-" + f.key}>{f.label}</label>
              <div className="hk-field-input">
                <input id={"in-" + f.key} type="number" step={f.step} inputMode="decimal"
                  value={inputs[f.key] ?? ""} placeholder={f.placeholder}
                  onChange={(e) => setInput(f.key, e.target.value)} className="hk-input" />
                {f.unit && <span className="hk-field-unit">{f.unit}</span>}
              </div>
            </div>
          ))}
        </div>

        <div className="hk-note">
          <label htmlFor="note">Note <span>(optional)</span></label>
          <input id="note" type="text" value={note} placeholder="e.g. Block B, north rows"
            onChange={(e) => setNote(e.target.value)} className="hk-input" />
        </div>

        <div className="hk-calc">
          <span className="hk-calc-title">Calculated</span>
          <div className="hk-calc-grid">
            {autoMetrics.map((m) => (
              <div className="hk-calc-cell" key={m.id}>
                <span className="hk-calc-label">{m.label}</span>
                <span className="hk-calc-val" style={{ color: act.color }}>
                  {fmtMetric(m, preview[m.id])}
                  {preview[m.id] != null && m.kind !== "duration" && metricUnitSuffix(m)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="hk-log-actions">
          <button className="hk-btn-primary lg" onClick={submit} disabled={!canSave}>
            <PlusCircle size={16} /> Save {act.name.toLowerCase()} run
          </button>
          {flash && <span className="hk-flash"><Check size={14} /> Saved</span>}
          {!canSave && <span className="hk-hint">Enter start, finish and at least one value</span>}
        </div>
      </section>

      <section className="hk-panel">
        <div className="hk-panel-head"><h2>Recent runs</h2></div>
        {recent.length === 0 ? (
          <p className="hk-modal-empty">Your logged runs will appear here.</p>
        ) : (
          <ul className="hk-entries">
            {recent.map((e) => {
              const A = ACTIVITIES[e.activity]; const d = derive(e);
              const shown = A.metrics.filter((m) => m.id !== "duration").slice(0, 3);
              return (
                <li key={e.id} className="hk-entry">
                  <span className="hk-entry-tag" style={{ background: A.color }}>{A.name}</span>
                  <div className="hk-entry-body">
                    <div className="hk-entry-line">
                      <span className="hk-entry-date">{fmtDate(e.date)}</span>
                      <span className="hk-entry-time">{e.start}–{e.finish} · {fmtDuration(d.duration)}</span>
                    </div>
                    <div className="hk-entry-vals">
                      {shown.map((m) => d[m.id] != null && (
                        <span className="hk-chip" key={m.id}>
                          {m.label} <strong>{fmtMetric(m, d[m.id])}{m.kind !== "duration" ? m.unit : ""}</strong>
                        </span>
                      ))}
                    </div>
                    {e.note && <div className="hk-entry-note">{e.note}</div>}
                  </div>
                  <button className="hk-icon-btn danger" onClick={() => deleteEntry(e.id)} aria-label="Delete run"><Trash2 size={15} /></button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function metricUnitSuffix(m) {
  return m.unit ? <em className="hk-calc-unit">{m.unit}</em> : null;
}

/* ------------------------------------------------------------------ */
/*  Empty                                                             */
/* ------------------------------------------------------------------ */

function Empty({ title, body, action, onAction }) {
  return (
    <div className="hk-empty">
      <span className="hk-empty-mark"><Sprout size={26} /></span>
      <h2>{title}</h2><p>{body}</p>
      {action && <button className="hk-btn-primary" onClick={onAction}>{action}</button>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Styles                                                            */
/* ------------------------------------------------------------------ */

const styles = {
  shell: { minHeight: "100%", background: "var(--bg)", color: "var(--ink)", fontFamily: "'Inter', system-ui, sans-serif" },
};

function Style() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Inter:wght@400;450;500;600;700&display=swap');
      :root{
        --bg:#ECEEE6; --surface:#FBFCF9; --surface-2:#F4F6EF;
        --ink:#18271D; --ink-soft:#46554A; --muted:#7A8A7E;
        --line:#DCE1D5; --green:#2F6B47; --green-deep:#234E35; --clay:#BC5A37;
      }
      *{box-sizing:border-box}
      .hk-loading{display:flex;align-items:center;gap:10px;justify-content:center;min-height:60vh;color:var(--muted);font-size:15px}

      .hk-top{display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;
        padding:18px 26px;border-bottom:1px solid var(--line);background:var(--surface);position:sticky;top:0;z-index:5}
      .hk-brand{display:flex;align-items:center;gap:12px}
      .hk-mark{display:grid;place-items:center;width:38px;height:38px;border-radius:11px;
        background:linear-gradient(150deg,var(--green),var(--green-deep));color:#fff;box-shadow:0 2px 8px rgba(35,78,53,.25)}
      .hk-brand h1{font-family:'Fraunces',serif;font-size:21px;font-weight:600;margin:0;letter-spacing:-.01em;line-height:1}
      .hk-brand p{margin:3px 0 0;font-size:12px;color:var(--muted);letter-spacing:.02em}
      .hk-tabs{display:flex;gap:4px;background:var(--surface-2);padding:4px;border-radius:12px;border:1px solid var(--line)}
      .hk-tab{display:flex;align-items:center;gap:7px;border:0;background:transparent;cursor:pointer;padding:8px 14px;
        border-radius:9px;font-size:13.5px;font-weight:500;color:var(--ink-soft);font-family:inherit;transition:background .15s,color .15s}
      .hk-tab:hover{color:var(--ink)}
      .hk-tab.is-active{background:var(--surface);color:var(--green-deep);box-shadow:0 1px 3px rgba(24,39,29,.08);font-weight:600}
      .hk-tab span{white-space:nowrap}
      .hk-main{max-width:1080px;margin:0 auto;padding:26px 26px 60px}

      .hk-overview{display:flex;flex-wrap:wrap;align-items:center;gap:28px;background:var(--surface);
        border:1px solid var(--line);border-radius:16px;padding:16px 22px;margin-bottom:26px}
      .hk-overview>div{display:flex;flex-direction:column;gap:3px}
      .hk-overview strong{font-family:'Fraunces',serif;font-size:18px;font-weight:600;font-variant-numeric:tabular-nums}
      .hk-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);font-weight:600}
      .hk-overview .hk-btn-ghost{margin-left:auto}

      .hk-act-section{margin-bottom:30px}
      .hk-act-head{display:flex;align-items:center;gap:10px;margin-bottom:14px}
      .hk-act-icon{display:grid;place-items:center;width:30px;height:30px;border-radius:9px}
      .hk-act-head h2{font-family:'Fraunces',serif;font-size:19px;font-weight:600;margin:0}
      .hk-act-empty{font-size:11.5px;color:var(--muted);font-weight:500;background:var(--surface-2);
        border:1px solid var(--line);padding:2px 9px;border-radius:20px}

      .hk-grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
      .hk-card{position:relative;text-align:left;cursor:pointer;overflow:hidden;background:var(--surface);
        border:1px solid var(--line);border-radius:16px;padding:18px 18px 12px;font-family:inherit;color:inherit;
        transition:transform .14s,box-shadow .14s,border-color .14s}
      .hk-card:hover{transform:translateY(-2px);box-shadow:0 8px 22px rgba(24,39,29,.10);border-color:#cdd5c5}
      .hk-card-spine{position:absolute;left:0;top:0;bottom:0;width:4px}
      .hk-card-head{display:flex;align-items:center;gap:7px;margin-bottom:14px;min-height:18px}
      .hk-card-name{font-size:13.5px;font-weight:600;color:var(--ink)}
      .hk-auto{margin-left:auto;font-size:9.5px;text-transform:uppercase;letter-spacing:.06em;font-weight:700;
        color:var(--green);background:#e7efe7;border-radius:5px;padding:2px 6px}
      .hk-readout{display:flex;align-items:baseline;gap:6px}
      .hk-value{font-family:'Fraunces',serif;font-size:31px;font-weight:600;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
      .hk-unit{font-size:13px;color:var(--muted);font-weight:500}
      .hk-card-meta{display:flex;align-items:center;gap:10px;margin-top:10px;flex-wrap:wrap}
      .hk-change{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
      .hk-change.m-good{color:var(--green)} .hk-change.m-bad{color:var(--clay)}
      .hk-change.m-neutral,.hk-change.m-flat{color:var(--muted)}
      .hk-target{display:inline-flex;align-items:center;gap:3px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
      .hk-spark{margin-top:6px;height:42px}
      .hk-spark-empty{font-size:11px;color:var(--muted);padding-top:14px}

      .hk-btn-primary{display:inline-flex;align-items:center;gap:7px;border:0;cursor:pointer;background:var(--green);
        color:#fff;font-family:inherit;font-weight:600;font-size:13.5px;padding:9px 16px;border-radius:10px;transition:background .15s,opacity .15s}
      .hk-btn-primary:hover{background:var(--green-deep)}
      .hk-btn-primary:disabled{opacity:.4;cursor:not-allowed}
      .hk-btn-primary.lg{padding:11px 20px;font-size:14px}
      .hk-btn-ghost{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);cursor:pointer;
        background:var(--surface);color:var(--ink-soft);font-family:inherit;font-weight:600;font-size:13px;padding:8px 14px;border-radius:10px;transition:border-color .15s,color .15s}
      .hk-btn-ghost:hover{border-color:var(--green);color:var(--green)}
      .hk-icon-btn{display:grid;place-items:center;border:0;background:transparent;cursor:pointer;color:var(--muted);padding:6px;border-radius:8px;transition:background .15s,color .15s}
      .hk-icon-btn:hover{background:var(--surface-2);color:var(--ink)}
      .hk-icon-btn.danger:hover{background:#f6e4dd;color:var(--clay)}

      .hk-input{width:100%;font-family:inherit;font-size:14px;color:var(--ink);background:var(--surface);
        border:1px solid var(--line);border-radius:10px;padding:9px 12px;transition:border-color .15s,box-shadow .15s}
      .hk-input:focus{outline:none;border-color:var(--green);box-shadow:0 0 0 3px rgba(47,107,71,.12)}

      .hk-log{display:grid;gap:20px;grid-template-columns:1fr}
      @media(min-width:880px){.hk-log{grid-template-columns:1.1fr .9fr;align-items:start}}
      .hk-panel{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:22px}
      .hk-panel-head{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:18px}
      .hk-panel-head h2{font-family:'Fraunces',serif;font-size:18px;font-weight:600;margin:0}

      .hk-seg{display:flex;gap:6px;background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:5px;margin-bottom:20px}
      .hk-seg-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;border:1px solid transparent;
        background:transparent;cursor:pointer;font-family:inherit;font-size:13px;font-weight:600;color:var(--ink-soft);
        padding:9px 8px;border-radius:9px;transition:background .14s,color .14s}
      .hk-seg-btn:hover{color:var(--ink)}
      .hk-seg-btn.on{color:#fff}

      .hk-time-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:13px;margin-bottom:16px}
      @media(max-width:520px){.hk-time-grid{grid-template-columns:1fr}}
      .hk-fields{display:grid;gap:13px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
      .hk-field label{display:flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;color:var(--ink-soft);margin-bottom:6px}
      .hk-field-input{position:relative;display:flex;align-items:center}
      .hk-field-unit{position:absolute;right:11px;font-size:12px;color:var(--muted);pointer-events:none}
      .hk-note{margin-top:16px}
      .hk-note label{display:block;font-size:12.5px;font-weight:600;color:var(--ink-soft);margin-bottom:6px}
      .hk-note label span{color:var(--muted);font-weight:400}

      .hk-calc{margin-top:20px;background:var(--surface-2);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
      .hk-calc-title{font-size:11px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);font-weight:700}
      .hk-calc-grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));margin-top:10px}
      .hk-calc-cell{display:flex;flex-direction:column;gap:3px}
      .hk-calc-label{font-size:11.5px;color:var(--ink-soft);font-weight:500}
      .hk-calc-val{font-family:'Fraunces',serif;font-size:21px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.1}
      .hk-calc-unit{font-style:normal;font-size:11px;color:var(--muted);margin-left:3px;font-family:'Inter'}

      .hk-log-actions{display:flex;align-items:center;gap:14px;margin-top:20px;flex-wrap:wrap}
      .hk-flash{display:inline-flex;align-items:center;gap:5px;color:var(--green);font-size:13px;font-weight:600}
      .hk-hint{font-size:12.5px;color:var(--muted)}

      .hk-entries{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
      .hk-entry{display:flex;gap:11px;align-items:flex-start;padding:13px 4px;border-bottom:1px solid var(--line)}
      .hk-entry:last-child{border-bottom:0}
      .hk-entry-tag{flex:none;font-size:10.5px;font-weight:700;color:#fff;padding:3px 9px;border-radius:7px;letter-spacing:.01em;white-space:nowrap}
      .hk-entry-body{flex:1;min-width:0}
      .hk-entry-line{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:6px}
      .hk-entry-date{font-family:'Fraunces',serif;font-weight:600;font-size:14px;font-variant-numeric:tabular-nums}
      .hk-entry-time{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}
      .hk-entry-vals{display:flex;flex-wrap:wrap;gap:6px}
      .hk-chip{font-size:11.5px;color:var(--ink-soft);background:var(--surface-2);border:1px solid var(--line);border-radius:7px;padding:3px 8px}
      .hk-chip strong{color:var(--ink);font-variant-numeric:tabular-nums}
      .hk-entry-note{font-size:12px;color:var(--muted);margin-top:5px;font-style:italic}

      .hk-backdrop{position:fixed;inset:0;background:rgba(24,39,29,.42);backdrop-filter:blur(2px);display:grid;place-items:center;padding:18px;z-index:50;animation:fade .15s ease}
      .hk-modal{width:min(640px,100%);max-height:90vh;overflow:auto;background:var(--surface);border:1px solid var(--line);
        border-radius:20px;padding:24px;box-shadow:0 24px 60px rgba(24,39,29,.28);animation:pop .18s ease}
      .hk-modal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:18px}
      .hk-modal-title{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
      .hk-modal-title h2{font-family:'Fraunces',serif;font-size:21px;font-weight:600;margin:0}
      .hk-dot{width:9px;height:9px;border-radius:50%;flex:none}
      .hk-card-cat{font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600}
      .hk-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}
      @media(max-width:520px){.hk-stats{grid-template-columns:repeat(2,1fr)}}
      .hk-stat{background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:11px 13px;display:flex;flex-direction:column;gap:4px}
      .hk-stat-label{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600}
      .hk-stat-val{font-family:'Fraunces',serif;font-size:19px;font-weight:600;font-variant-numeric:tabular-nums}
      .hk-stat-val em{font-style:normal;font-size:11px;color:var(--muted);margin-left:3px;font-family:'Inter'}
      .hk-detail-chart{margin-bottom:6px}
      .hk-modal-empty{color:var(--muted);font-size:14px;padding:30px 0;text-align:center}
      .hk-target-row{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-top:18px;padding-top:18px;border-top:1px solid var(--line)}
      .hk-target-row label{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--ink-soft)}
      .hk-target-row .hk-input{width:130px}
      .hk-tip{background:var(--ink);color:#fff;border-radius:9px;padding:7px 11px;font-size:12px;display:flex;flex-direction:column;gap:2px}
      .hk-tip-date{color:#b9c5bb;font-size:11px}
      .hk-tip-val{font-weight:600;font-variant-numeric:tabular-nums}

      .hk-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:70px 20px}
      .hk-empty-mark{display:grid;place-items:center;width:60px;height:60px;border-radius:18px;background:var(--surface-2);border:1px solid var(--line);color:var(--green)}
      .hk-empty h2{font-family:'Fraunces',serif;font-size:20px;font-weight:600;margin:4px 0 0}
      .hk-empty p{color:var(--muted);font-size:14px;margin:0 0 8px;max-width:44ch;line-height:1.5}

      @keyframes fade{from{opacity:0}to{opacity:1}}
      @keyframes pop{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
      :focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:6px}
      @media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
    `}</style>
  );
}
