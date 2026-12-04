import "./dashboard-metrics.css";
import RecentConsultations from "./RecentConsultations.jsx";
import DashboardInsights from "./DashboardInsights.jsx";
import { recordId, prefixes } from "./recordId.js";
import { ModuleIcon } from "./Visuals.jsx";
import React, { useEffect, useState } from "react";
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const download = async (path, token) => {
  const r = await fetch("/api/" + path, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw Error(d.error || "Download failed");
  }
  const blob = await r.blob(),
    url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download =
    (r.headers.get("content-disposition") || "").match(
      /filename="?([^";]+)"?/,
    )?.[1] || "report";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export function Dashboard({ session, api, modules = [], navigate }) {
  const [stats, setStats] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      setStats(await api("dashboard", session.token));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let live = true;
    api("dashboard", session.token)
      .then((s) => {
        if (live) setStats(s);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [session.token]);
  const role = session.user.role;
  const choices = {
    admin: [
      "appointments",
      "queue",
      "patients",
      "bills",
      "medicines",
      "reports",
    ],
    receptionist: [
      "appointments",
      "queue",
      "patients",
      "bills",
      "enrollments",
      "notifications",
    ],
    doctor: [
      "queue",
      "appointments",
      "prescriptions",
      "diseases",
      "packages",
      "medicines",
    ],
    pharmacist: [
      "prescriptions",
      "medicines",
      "purchases",
      "pharmacy-returns",
      "stock-ledger",
      "suppliers",
    ],
    accountant: [
      "bills",
      "expenses",
      "reports",
      "enrollments",
      "packages",
      "notifications",
    ],
  };
  const quick = (choices[role] || []).filter((x) => modules.includes(x));
  const quickLabels = {
    appointments:
      role === "doctor" ? "Consultation" : "Appointments & registration",
    queue: "Patient queue",
    patients: "Patient records",
    bills: "Billing & payments",
    prescriptions:
      role === "pharmacist" ? "Dispense medicines" : "Prescriptions",
    medicines: "Medicine inventory",
    purchases: "Receive stock",
    "pharmacy-returns": "Medicine returns",
    "stock-ledger": "Stock ledger",
    suppliers: "Suppliers",
    expenses: "Expenses",
    reports: "Reports",
    enrollments: "Package enrollments",
    packages: "Treatment packages",
    diseases: "Disease master",
    notifications: "Notifications",
  };
  return (
    <>
      <section
        className="panel dashboard-quick"
        aria-labelledby="quick-actions-heading"
      >
        <div className="section-heading">
          <div>
            <h2 id="quick-actions-heading">Quick actions</h2>
            <p>Go directly to your daily workflows.</p>
          </div>
          <div className="quick-date">
            <span>Hospital date · IST</span>
            <strong>
              {new Date().toLocaleDateString("en-IN", {
                timeZone: "Asia/Kolkata",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </strong>
          </div>
        </div>
        <div className="quick-grid">
          {quick.map((x) => (
            <button
              key={x}
              type="button"
              className="quick-action"
              onClick={() => navigate(x)}
            >
              <span className="quick-icon">
                <ModuleIcon name={x} />
              </span>
              <span className="quick-label">
                {quickLabels[x] || x.replaceAll("-", " ")}
              </span>
              <span className="quick-arrow" aria-hidden="true">
                ↗
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="panel dashboard-metrics">
        <div className="section-heading">
          <div>
            <h2>Today's overview</h2>
            <p>Live operational figures from your hospital records.</p>
          </div>
          <button className="secondary" onClick={refresh} disabled={busy}>
            {busy ? "Refreshing…" : "Refresh overview"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!stats && !error && <p>Loading...</p>}
        <div className="metric-grid">
          {Object.entries(stats || {}).map(([label, value], i) => (
            <article
              key={label}
              className={"metric-card metric-tone-" + (i % 4)}
            >
              <div className="metric-label">
                <small>{label}</small>
                <span className="metric-symbol" aria-hidden="true">
                  {label.includes("INR")
                    ? "₹"
                    : label.includes("stock") || label.includes("Expired")
                      ? "▦"
                      : "↗"}
                </span>
              </div>
              <h2>
                {label.includes("INR") ? "₹" : ""}
                {value.toLocaleString("en-IN")}
              </h2>
              <span>Current overview</span>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
export function DashboardV2({ session, api, modules = [], navigate }) {
  const [stats, setStats] = useState(null),
    [alerts, setAlerts] = useState([]),
    [trends,setTrends]=useState(null),
    [recent,setRecent]=useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    setError("");
    try {
      const [summary, attention, trend, appointments] = await Promise.all([
        api("dashboard", session.token),
        api("notifications", session.token),
        api("dashboard-trends",session.token),
        ["admin","receptionist"].includes(session.user.role)?api("appointments",session.token):Promise.resolve(null),
      ]);
      setStats(summary);
      setAlerts(attention);setTrends(trend);setRecent(appointments);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let live = true;
    Promise.all([
      api("dashboard", session.token),
      api("notifications", session.token),
        api("dashboard-trends",session.token),
        ["admin","receptionist"].includes(session.user.role)?api("appointments",session.token):Promise.resolve(null),
    ])
      .then(([summary, attention, trend, appointments]) => {
        if (live) {
          setStats(summary);
          setAlerts(attention);setTrends(trend);setRecent(appointments);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [session.token]);
  const role = session.user.role;
  const choices = {
    admin: ["bills", "appointments", "queue", "patients"],
    receptionist: ["bills", "appointments", "queue", "patients"],
    doctor: ["queue", "appointments", "prescriptions"],
    pharmacist: ["prescriptions", "medicines", "purchases"],
    accountant: ["bills", "outstanding-dues", "expenses", "reports"],
  };
  const quick = (choices[role] || []).filter((x) => modules.includes(x));
  const quickLabels = {
    appointments:
      role === "doctor" ? "Open consultations" : "Register a patient",
    queue: "Open patient queue",
    patients: "Find a patient",
    bills: "All bills & receipts",
    prescriptions:
      role === "pharmacist" ? "Dispense medicines" : "Review prescriptions",
    medicines: "Check inventory",
    purchases: "Receive stock",
    "outstanding-dues": "Collect outstanding dues",
    expenses: "Record an expense",
    reports: "Open reports",
  };
  const alertTarget = {
    appointments: "appointments",
    waiting: "queue",
    dues: "outstanding-dues",
    stock: "medicines",
    expiry: "medicines",
    dispensing: "prescriptions",
    packages: "enrollments",
  };
  return (
    <div className="compact-dashboard dashboard-redesign">
      <section className="dashboard-banner"><div><small>HOSPITAL WORKSPACE</small><h2>Welcome, {session.user.name}</h2><p>Your daily hospital operations, all in one place.</p></div><div className="dashboard-banner-date"><ModuleIcon name="appointments"/><span>Hospital date · IST<strong>{new Date().toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"long",year:"numeric"})}</strong></span></div><svg className="dashboard-banner-art" viewBox="0 0 240 100" aria-hidden="true"><circle cx="160" cy="50" r="70" fill="#c5edf1"/><rect x="53" y="18" width="126" height="83" rx="8" fill="#fff" stroke="#94c9d7"/><path d="M115 29v24m-12-12h24" stroke="#087e92" strokeWidth="6" strokeLinecap="round"/><path d="M67 65h98M67 77h98M67 89h57" stroke="#a7d7e2" strokeWidth="4" strokeLinecap="round"/><rect x="172" y="49" width="45" height="52" rx="5" fill="#e9f8fc" stroke="#94c9d7"/><path d="M181 64h26m-19-8v16m12-16v16m-19 10h26" stroke="#087e92" strokeWidth="2"/></svg></section>
      <section className="panel dashboard-shortcuts">
        <div className="section-heading">
          <div>
            <h2>Quick access</h2>
            <p>Open a workflow and continue your work.</p>
          </div>
          <button className="quiet-button" onClick={refresh} disabled={busy}>
            {busy ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!stats && !error && <p role="status">Loading dashboard…</p>}
        <div className="compact-actions">
          {quick.map((x, i) => (
            <button
              key={x}
              type="button"
              className={"compact-action " + (i === 0 ? "primary" : "")}
              onClick={() => navigate(x)}
            >
              <span className="quick-icon">
                <ModuleIcon name={x} />
              </span>
              <span>{quickLabels[x] || x.replaceAll("-", " ")}</span>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </section>
      {stats && (() => {
        const meta = {
          "Appointments today": { icon: "appointments", tone: "blue", hint: "Scheduled for today" },
          "Completed today": { icon: "enrollments", tone: "emerald", hint: "Consultations finished" },
          "Confirmed today": { icon: "queue", tone: "cyan", hint: "Ready for check-in" },
          "Collections today (INR)": { icon: "bills", tone: "emerald", hint: "Payments collected" },
          "Expenses today (INR)": { icon: "expenses", tone: "amber", hint: "Recorded outflow" },
          "Low stock batches": { icon: "medicines", tone: "warn", hint: "10 units or fewer" },
          "Expired batches": { icon: "pharmacy-returns", tone: "danger", hint: "Past expiry date" },
        };
        return (
          <section className="compact-metrics hospital-kpi-grid" aria-label="Today's summary">
            {Object.entries(stats).map(([label, value]) => {
              const info = meta[label] || { icon: "reports", tone: "blue", hint: "Today's count" };
              const activeAlert = (info.tone === "warn" || info.tone === "danger") && value > 0;
              const toneClass = info.tone === "warn" || info.tone === "danger"
                ? (activeAlert ? info.tone : "neutral")
                : info.tone;
              return (
                <article key={label} className={"compact-metric-card hospital-kpi-card tone-" + toneClass}>
                  <div className="compact-metric-top hospital-kpi-top">
                    <span>{label.replace(" (INR)", "")}</span>
                    <span className="compact-metric-icon hospital-kpi-icon" aria-hidden="true">
                      <ModuleIcon name={info.icon} size={20} />
                    </span>
                  </div>
                  <strong>
                    {label.includes("INR") ? "₹" : ""}
                    {value.toLocaleString("en-IN")}
                  </strong>
                  <small>{info.hint}</small>
                </article>
              );
            })}
          </section>
        );
      })()}
      {trends&&<DashboardInsights trends={trends}/>}
      {recent&&<RecentConsultations rows={recent} onViewAll={()=>navigate("appointments")}/>}
      <section className="panel dashboard-alert-panel"><div className="section-heading"><div><h2>Needs attention</h2><p>Live alerts for your role.</p></div>{modules.includes("notifications")&&<button className="secondary" type="button" onClick={()=>navigate("notifications")}>All notifications</button>}</div>{stats&&alerts.length===0&&<p className="dashboard-clear">No urgent operational alerts.</p>}      {alerts.length > 0 && (
        <div className="dashboard-alert-list">
          {alerts.map((item) => (
            <button
              type="button"
              className="attention-row"
              key={item.type}
              onClick={() =>
                alertTarget[item.type] && navigate(alertTarget[item.type])
              }
              disabled={!alertTarget[item.type]||!modules.includes(alertTarget[item.type])}
            >
              <span className="attention-count">{item.count}</span>
              <strong>{item.description}</strong>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      )}
</section>
    </div>
  );
}
export default function Reports({ session, api }) {
  const [type, setType] = useState("collections"),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(today),
    [report, setReport] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const types =
    session.user.role === "admin"
      ? [
          "collections",
          "bills",
          "appointments",
          "patients",
          "purchases",
          "stock",
          "consumption",
          "expenses",
          "packages",
        ]
      : ["collections", "bills", "expenses", "packages"];
  const path = (format) =>
    "reports?" + new URLSearchParams({ type, from, to, format });
  const run = async (fn) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <h2>Reports & Analytics</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => setReport(await api(path("json"), session.token)));
        }}
      >
        <label>
          Report
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setReport(null);
            }}
          >
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            required
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setReport(null);
            }}
          />
        </label>
        <label>
          To
          <input
            type="date"
            required
            value={to}
            min={from}
            onChange={(e) => {
              setTo(e.target.value);
              setReport(null);
            }}
          />
        </label>
        <button disabled={busy}>Generate report</button>
      </form>
      {type === "stock" && (
        <p>Stock report shows current inventory, not historical balances.</p>
      )}
      <div className="record-actions">
        <button
          disabled={busy}
          onClick={() => run(() => download(path("xlsx"), session.token))}
        >
          Export Excel
        </button>
        <button
          disabled={busy}
          onClick={() => run(() => download(path("pdf"), session.token))}
        >
          Export PDF
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {report && (
        <>
          <p>{report.rows.length} records</p>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  {report.headers.map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.slice(0, 200).map((row, i) => (
                  <tr key={i}>
                    {row.map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.rows.length > 200 && (
            <p>Showing first 200 rows; exports contain all report rows.</p>
          )}
        </>
      )}
    </section>
  );
}
export function PrescriptionExport({ rows, token }) {
  const [error, setError] = useState("");
  return (
    <section className="panel">
      <h2>Prescription PDFs</h2>
      {error && <p role="alert">{error}</p>}
      {rows.map((p) => (
        <div className="record-actions" key={p._id}>
          <span>{recordId(p, "RX-")}</span>
          <button
            onClick={() =>
              download("prescriptions/" + p._id + "/pdf", token).catch((e) =>
                setError(e.message),
              )
            }
          >
            Download prescription
          </button>
        </div>
      ))}
    </section>
  );
}
export function PackageExpense({ view, session, api, rows, refresh }) {
  const [bills, setBills] = useState([]),
    [appointments, setAppointments] = useState([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [actionOpen, setActionOpen] = useState(false);
  const role = session.user.role,
    token = session.token;
  useEffect(() => {
    let live = true;
    if (view === "enrollments") {
      api("bills", token)
        .then((x) => {
          if (live)
            setBills(
              x.filter(
                (b) =>
                  b.kind === "package" &&
                  b.payments.reduce((s, p) => s + p.amountPaise, 0) >=
                    b.amountPaise,
              ),
            );
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
      if (role !== "accountant")
        api("appointments", token)
          .then((x) => {
            if (live)
              setAppointments(x.filter((a) => a.status === "completed"));
          })
          .catch((e) => {
            if (live) setError(e.message);
          });
    }
    return () => {
      live = false;
    };
  }, [view, token, role]);
  const submit = (path, convert) => async (e) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      b = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, token, convert(b));
      form.reset();
      setActionOpen(false);
      await refresh();
      setNotice("Saved successfully.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!["enrollments", "expenses"].includes(view)) return null;
  return (
    <section className="panel staff-actions">
      <div className="section-heading">
        <h2>
          {view === "expenses"
            ? "Expense management"
            : "Treatment package activation"}
        </h2>
        <button
          type="button"
          aria-expanded={actionOpen}
          onClick={() => setActionOpen((x) => !x)}
        >
          {actionOpen
            ? "Close form"
            : view === "expenses"
              ? "+ New expense"
              : "+ Activate package"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {view === "expenses" ? (
        <>
          {actionOpen && (
            <form
              onSubmit={submit("expenses", (b) => ({
                ...b,
                amountPaise: Math.round(Number(b.amount) * 100),
                amount: undefined,
              }))}
            >
              <label>
                Date
                <input
                  type="date"
                  name="date"
                  defaultValue={today()}
                  required
                />
              </label>
              <label>
                Category
                <input name="category" required />
              </label>
              <label>
                Description
                <input name="description" required />
              </label>
              <label>
                Amount INR
                <input
                  type="number"
                  name="amount"
                  step=".01"
                  min=".01"
                  required
                />
              </label>
              <label>
                Payment mode
                <select name="mode">
                  {["cash", "upi", "card", "bank"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <button disabled={busy}>Record expense</button>
            </form>
          )}
          {rows.map((x) => (
            <p key={x._id}>
              {recordId(x, "EXP-")} · {x.date} · {x.category} · {x.description}{" "}
              · ₹{x.amountPaise / 100}
            </p>
          ))}
        </>
      ) : (
        <>
          {actionOpen && (
            <form
              onSubmit={submit("enrollments", (b) => ({
                bill: b.bill,
                visitLimit: Number(b.visitLimit),
                consentConfirmed: b.consent === "on",
              }))}
            >
              <label>
                Fully paid package bill
                <select name="bill" required>
                  <option value="">Select bill</option>
                  {bills
                    .filter((b) => !rows.some((e) => e.bill === b._id))
                    .map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.patient?.name} — {b.description}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Included visits (confirm package terms)
                <input
                  name="visitLimit"
                  type="number"
                  min="1"
                  max="100000"
                  required
                />
              </label>
              <label>
                <input type="checkbox" name="consent" required /> Patient
                consent confirmed
              </label>
              <button disabled={busy}>Activate package</button>
            </form>
          )}
          {rows.map((e) => (
            <article key={e._id}>
              <h3>
                {recordId(e, "ENR-")} · {e.patient?.name} — {e.packageName}
              </h3>
              <p>
                {e.startDate} to {e.endDate} · {e.visits.length}/{e.visitLimit}{" "}
                visits ·{" "}
                {e.endDate < today()
                  ? "Expired"
                  : e.visits.length >= e.visitLimit
                    ? "Exhausted"
                    : "Active"}
              </p>
              {(e.medicineAllowances || []).map((m) => (
                <p key={m._id}>
                  {m.medicine?.name || "Medicine"} / {m.medicine?.batch || ""} ·{" "}
                  {m.used}/{m.quantity} units used · {m.quantity - m.used}{" "}
                  remaining
                </p>
              ))}
              {role !== "accountant" &&
                e.endDate >= today() &&
                e.visits.length < e.visitLimit && (
                  <form
                    onSubmit={submit(
                      "enrollments/" + e._id + "/visits",
                      (b) => b,
                    )}
                  >
                    <label>
                      Completed visit
                      <select name="appointment" required>
                        <option value="">Select eligible visit</option>
                        {appointments
                          .filter(
                            (a) =>
                              a.patient?._id === e.patient?._id &&
                              a.date >= e.startDate &&
                              a.date <= e.endDate &&
                              !e.visits.some((v) => v.appointment === a._id),
                          )
                          .map((a) => (
                            <option key={a._id} value={a._id}>
                              {a.date} · {a.doctor?.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button disabled={busy}>Record package visit</button>
                  </form>
                )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
