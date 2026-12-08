import "./dashboard-metrics.css";
import RecentConsultations from "./RecentConsultations.jsx";
import DashboardInsights from "./DashboardInsights.jsx";
import { recordId, prefixes } from "./recordId.js";
import { ModuleIcon } from "./Visuals.jsx";
import React, { useEffect, useState } from "react";
import hospitalHeroImg from "./assets/hospital-hero-3d.png";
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
      "pharmacy-returns",
      "stock-ledger",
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
  const [data, setData] = useState(null),
    [alerts, setAlerts] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [now, setNow] = useState(() => new Date());
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      const [overview, attention] = await Promise.all([
        api("dashboard/overview", session.token),
        api("notifications", session.token),
      ]);
      setData(overview);
      setAlerts(attention);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let live = true;
    Promise.all([
      api("dashboard/overview", session.token),
      api("notifications", session.token),
    ])
      .then(([overview, attention]) => {
        if (live) {
          setData(overview);
          setAlerts(attention);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    const clock = setInterval(() => setNow(new Date()), 30000);
    return () => {
      live = false;
      clearInterval(clock);
    };
  }, [session.token]);

  const role = session.user.role;
  const s = data?.summary || {};
  const trend = data?.trend || [];
  const breakdown = data?.breakdown || [];
  const queuePreview = data?.queuePreview || [];
  const recent = data?.recent || [];

  const istHour = Number(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }).format(now),
  );
  const greeting =
    istHour < 12 ? "Good Morning" : istHour < 17 ? "Good Afternoon" : "Good Evening";
  const dateLabel = now.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const timeLabel = now.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });

  const kpisByRole = {
    admin: [
      { title: "Today's Appointments", val: s.appointmentsToday || 0, pill: "Scheduled", tone: "violet", icon: "appointments" },
      { title: "OPD Confirmed", val: s.confirmedToday || 0, pill: (s.completedToday || 0) + " completed", tone: "green", icon: "users" },
      { title: "Today's Collection", val: "₹" + (s.collectionsToday || 0).toLocaleString("en-IN"), pill: "Received", tone: "amber", icon: "bills" },
      { title: "Active Treatments", val: s.activeTreatments || 0, pill: "Enrollments", tone: "blue", icon: "packages" },
    ],
    receptionist: [
      { title: "Today's Appointments", val: s.appointmentsToday || 0, pill: "Scheduled", tone: "violet", icon: "appointments" },
      { title: "Confirmed Ready", val: s.confirmedToday || 0, pill: (s.pendingToday || 0) + " pending", tone: "green", icon: "users" },
      { title: "Completed Today", val: s.completedToday || 0, pill: "Finished", tone: "amber", icon: "enrollments" },
      { title: "Active Treatments", val: s.activeTreatments || 0, pill: "Enrollments", tone: "blue", icon: "packages" },
    ],
    doctor: [
      { title: "My Appointments", val: s.appointmentsToday || 0, pill: "Today", tone: "violet", icon: "appointments" },
      { title: "Waiting Patients", val: s.confirmedToday || 0, pill: "Ready", tone: "green", icon: "queue" },
      { title: "In Consultation", val: s.consultingToday || 0, pill: "Active", tone: "amber", icon: "prescriptions" },
      { title: "Completed Today", val: s.completedToday || 0, pill: "Finished", tone: "blue", icon: "enrollments" },
    ],
    pharmacist: [
      { title: "Medicine Stock", val: s.medicineUnits || 0, pill: (s.medicineBatches || 0) + " batches", tone: "blue", icon: "medicines" },
      { title: "Active Batches", val: s.medicineBatches || 0, pill: "In stock", tone: "green", icon: "packages" },
      { title: "Low Stock Batches", val: s.lowStockBatches || 0, pill: (s.lowStockBatches || 0) > 0 ? "Needs restock" : "Healthy", tone: "amber", icon: "purchases" },
      { title: "Expired Batches", val: s.expiredBatches || 0, pill: (s.expiredBatches || 0) > 0 ? "Action needed" : "All clear", tone: (s.expiredBatches || 0) > 0 ? "danger" : "violet", icon: "pharmacy-returns" },
    ],
    accountant: [
      { title: "Today's Collection", val: "₹" + (s.collectionsToday || 0).toLocaleString("en-IN"), pill: "Received", tone: "green", icon: "bills" },
      { title: "Yesterday's Collection", val: "₹" + (s.collectionsYesterday || 0).toLocaleString("en-IN"), pill: "Previous day", tone: "blue", icon: "reports" },
      { title: "Expenses Today", val: "₹" + (s.expensesToday || 0).toLocaleString("en-IN"), pill: "Outflow", tone: "amber", icon: "expenses" },
      { title: "Active Treatments", val: s.activeTreatments || 0, pill: "Enrollments", tone: "violet", icon: "packages" },
    ],
  };
  const topKpis = kpisByRole[role === "doctor" ? "admin" : role] || kpisByRole.admin;

  const quickTilesByRole = {
    admin: [
      ["appointments", "Register Patient", "patients", "blue"],
      ["queue", "Patient Queue", "queue", "cyan"],
      ["bills", "Create Billing", "bills", "violet"],
      ["medicines", "Add Medicine", "medicines", "amber"],
    ],
    receptionist: [
      ["appointments", "Register Patient", "patients", "blue"],
      ["queue", "Patient Queue", "queue", "cyan"],
      ["bills", "Create Billing", "bills", "violet"],
      ["patients", "Patient Directory", "appointments", "amber"],
    ],
    doctor: [
      ["queue", "Patient Queue", "queue", "blue"],
      ["appointments", "Consultations", "prescriptions", "cyan"],
      ["prescriptions", "Prescriptions", "bills", "violet"],
      ["medicines", "Medicines", "medicines", "amber"],
    ],
    pharmacist: [
      ["prescriptions", "Dispense Rx", "prescriptions", "blue"],
      ["medicines", "Medicine Stock", "medicines", "cyan"],
      ["stock-ledger", "Stock Ledger", "stock-ledger", "violet"],
      ["pharmacy-returns", "Returns", "pharmacy-returns", "amber"],
    ],
    accountant: [
      ["bills", "All Bills", "bills", "blue"],
      ["outstanding-dues", "Outstanding Dues", "outstanding-dues", "cyan"],
      ["expenses", "Record Expense", "expenses", "violet"],
      ["reports", "Reports", "reports", "amber"],
    ],
  };
  const quickTiles = (quickTilesByRole[role === "doctor" ? "admin" : role] || quickTilesByRole.admin).filter(([target]) => modules.includes(target));

  const alertTarget = {
    appointments: "appointments",
    waiting: "queue",
    dues: "outstanding-dues",
    stock: "medicines",
    expiry: "medicines",
    dispensing: "prescriptions",
    packages: "patients",
  };
  const alertTone = {
    stock: "red",
    expiry: "amber",
    appointments: "blue",
    waiting: "blue",
    dues: "green",
    dispensing: "violet",
    packages: "amber",
  };

  // Trend chart geometry
  const maxTrend = Math.max(5, ...trend.map((d) => d.count));
  const chartW = 420,
    chartH = 150,
    padL = 28,
    padR = 16,
    padT = 22,
    padB = 24;
  const pts = trend.map((d, i) => {
    const x = padL + (trend.length > 1 ? (i * (chartW - padL - padR)) / (trend.length - 1) : 0);
    const y = padT + (chartH - padT - padB) * (1 - d.count / maxTrend);
    return { ...d, x, y };
  });
  const lineD = pts.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
  const areaD = pts.length ? lineD + " L" + pts[pts.length - 1].x.toFixed(1) + "," + (chartH - padB) + " L" + pts[0].x.toFixed(1) + "," + (chartH - padB) + " Z" : "";

  // Donut chart geometry
  const totalBreakdown = breakdown.reduce((n, b) => n + b.count, 0);
  const radius = 42,
    circ = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return (
    <div className="dash2-layout">
      <div className="dash2-main">
        <section className="dash2-hero">
          <div className="dash2-hero-copy">
            <h1>
              {greeting}, <span>{session.user.name}</span> <span aria-hidden="true">👋</span>
            </h1>
            <p>Here&apos;s what&apos;s happening at your hospital today.</p>
            <div className="dash2-datetime">
              <span>{dateLabel}</span>
              <span className="dash2-sep" aria-hidden="true">|</span>
              <span>{timeLabel} IST</span>
              <button type="button" className="dash2-refresh" onClick={load} disabled={busy}>
                {busy ? "Refreshing…" : "Refresh"}
              </button>
            </div>
          </div>
          <img src={hospitalHeroImg} alt="" aria-hidden="true" className="dash2-hero-art" />
        </section>

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <section className="dash2-kpi-grid" aria-label="Today's summary">
          {topKpis.map((k) => (
            <article key={k.title} className={"dash2-kpi tone-" + k.tone}>
              <div className="dash2-kpi-top">
                <span className="dash2-kpi-icon" aria-hidden="true">
                  <ModuleIcon name={k.icon} />
                </span>
                <span className="dash2-kpi-title">{k.title}</span>
              </div>
              <div className="dash2-kpi-bottom">
                <strong>{k.val}</strong>
                <span className={"dash2-pill" + (k.tone === "danger" ? " alert" : "")}>{k.pill}</span>
              </div>
            </article>
          ))}
        </section>

        {["admin", "receptionist", "doctor"].includes(role) && (
          <section className="dash2-charts-row">
            <article className="panel dash2-chart-card">
              <div className="dash2-card-head">
                <h3>
                  <ModuleIcon name="reports" /> OPD Trend (Last 7 Days)
                </h3>
              </div>
              <div className="dash2-svg-wrap">
                <svg viewBox={"0 0 " + chartW + " " + chartH} className="dash2-trend-svg" role="img" aria-label="OPD 7-day trend chart">
                  <defs>
                    <linearGradient id="opdTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>
                  {[0, 0.5, 1].map((f, idx) => {
                    const y = padT + (chartH - padT - padB) * (1 - f);
                    const tick = Math.round(maxTrend * f);
                    return (
                      <g key={idx}>
                        <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#e6edf5" strokeWidth="1" />
                        <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9.5" fill="#74889a">
                          {tick}
                        </text>
                      </g>
                    );
                  })}
                  {areaD && <path d={areaD} fill="url(#opdTrendGrad)" />}
                  {lineD && <path d={lineD} fill="none" stroke="#10b981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
                  {pts.map((p, idx) => {
                    const isLast = idx === pts.length - 1;
                    return (
                      <g key={p.date}>
                        {isLast && (
                          <>
                            <line x1={p.x} y1={p.y} x2={p.x} y2={chartH - padB} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1" />
                            <rect x={p.x - 14} y={Math.max(2, p.y - 20)} width="28" height="16" rx="5" fill="#10b981" />
                            <text x={p.x} y={Math.max(13, p.y - 9)} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff">
                              {p.count}
                            </text>
                          </>
                        )}
                        <circle cx={p.x} cy={p.y} r={isLast ? 4.2 : 3.2} fill="#fff" stroke="#10b981" strokeWidth="2.2" />
                        <text x={p.x} y={chartH - 6} textAnchor="middle" fontSize="9.5" fill="#64748b">
                          {p.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </article>

            <article className="panel dash2-chart-card">
              <div className="dash2-card-head">
                <h3>
                  <ModuleIcon name="queue" /> Today&apos;s Visits by Status
                </h3>
              </div>
              <div className="dash2-donut-wrap">
                <svg viewBox="0 0 112 112" className="dash2-donut-svg" role="img" aria-label="Today's visit status distribution">
                  <circle cx="56" cy="56" r={radius} fill="none" stroke="#eef3f8" strokeWidth="15" />
                  {totalBreakdown > 0 &&
                    breakdown.map((seg) => {
                      const len = (seg.count / totalBreakdown) * circ;
                      const dash = `${len} ${circ - len}`;
                      const offset = -offsetAcc;
                      offsetAcc += len;
                      return (
                        <circle
                          key={seg.label}
                          cx="56"
                          cy="56"
                          r={radius}
                          fill="none"
                          stroke={seg.color}
                          strokeWidth="15"
                          strokeDasharray={dash}
                          strokeDashoffset={offset}
                          transform="rotate(-90 56 56)"
                        />
                      );
                    })}
                  <text x="56" y="54" textAnchor="middle" fontSize="18" fontWeight="800" fill="#0f2438">
                    {totalBreakdown}
                  </text>
                  <text x="56" y="69" textAnchor="middle" fontSize="10" fill="#64748b">
                    Visits
                  </text>
                </svg>
                <div className="dash2-legend">
                  {breakdown.map((seg) => {
                    const pct = totalBreakdown ? Math.round((seg.count / totalBreakdown) * 100) : 0;
                    return (
                      <div key={seg.label} className="dash2-legend-row">
                        <span className="dash2-dot" style={{ background: seg.color }} />
                        <span className="dash2-legend-label">{seg.label}</span>
                        <strong>{totalBreakdown ? pct + "%" : seg.count}</strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            </article>
          </section>
        )}

        {["admin", "doctor"].includes(role) && (
          <section className="dash2-subkpi-grid">
            <article className="dash2-subkpi">
              <span className="dash2-sub-icon tone-amber"><ModuleIcon name="bills" /></span>
              <div>
                <small>Today&apos;s Collections</small>
                <strong>₹{(s.collectionsToday || 0).toLocaleString("en-IN")}</strong>
                <span>Yesterday: ₹{(s.collectionsYesterday || 0).toLocaleString("en-IN")}</span>
              </div>
            </article>
            <article className="dash2-subkpi">
              <span className="dash2-sub-icon tone-blue"><ModuleIcon name="patients" /></span>
              <div>
                <small>Total Patients</small>
                <strong>{(s.totalPatients || 0).toLocaleString("en-IN")}</strong>
                <span>Registered UHIDs</span>
              </div>
            </article>
            <article className="dash2-subkpi">
              <span className="dash2-sub-icon tone-violet"><ModuleIcon name="packages" /></span>
              <div>
                <small>Active Treatments</small>
                <strong>{(s.activeTreatments || 0).toLocaleString("en-IN")}</strong>
                <span>Ongoing packages</span>
              </div>
            </article>
            <article className="dash2-subkpi">
              <span className="dash2-sub-icon tone-green"><ModuleIcon name="medicines" /></span>
              <div>
                <small>Medicine Stock</small>
                <strong>{(s.medicineUnits || 0).toLocaleString("en-IN")}</strong>
                <span>{(s.lowStockBatches || 0) > 0 ? s.lowStockBatches + " low batch" : "In stock"}</span>
              </div>
            </article>
          </section>
        )}

        <section className="panel dash2-recent">
          <div className="dash2-card-head">
            <h3>
              <ModuleIcon name="appointments" /> {role === "accountant" ? "Recent Bills" : role === "pharmacist" ? "Recent Prescriptions" : "Recent Consultations"}
            </h3>
            <button
              type="button"
              className="dash2-view-all"
              onClick={() => navigate(role === "accountant" ? "bills" : role === "pharmacist" ? "prescriptions" : "appointments")}
            >
              View All →
            </button>
          </div>
          {recent.length ? (
            <div className="directory-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Patient Name</th>
                    <th>UHID</th>
                    <th>Doctor</th>
                    <th>Type</th>
                    {role !== "doctor" && role !== "pharmacist" && <th>Amount</th>}
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r, i) => (
                    <tr key={r.id || i}>
                      <td data-label="#">{i + 1}</td>
                      <td data-label="Patient Name"><strong>{r.patient}</strong></td>
                      <td data-label="UHID">{r.uhid}</td>
                      <td data-label="Doctor">{r.doctor}</td>
                      <td data-label="Type">{r.type}</td>
                      {role !== "doctor" && role !== "pharmacist" && (
                        <td data-label="Amount">{r.amountPaise !== null && r.amountPaise !== undefined ? "₹" + (r.amountPaise / 100).toLocaleString("en-IN") : "—"}</td>
                      )}
                      <td data-label="Status">
                        {["Unbilled", "Unpaid", "Partial"].includes(r.status) &&
                        ["admin", "doctor", "receptionist", "accountant"].includes(role) ? (
                          <button
                            type="button"
                            className="status-chip status-requested"
                            style={{ border: 0, cursor: "pointer" }}
                            title={r.status === "Unbilled" ? "Click to create bill" : "Click to collect due payment"}
                            onClick={() => {
                              if (r.status === "Unbilled" && r.id) {
                                sessionStorage.setItem("prefillBillAppointment", String(r.id));
                              }
                              navigate(r.status === "Unbilled" ? "bills" : "outstanding-dues");
                            }}
                          >
                            {r.status}
                          </button>
                        ) : (
                          <span className={"status-chip " + (["Paid", "completed", "Prescribed"].includes(r.status) ? "status-confirmed" : "status-requested")}>
                            {r.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="records-empty">
              <strong>No recent records yet</strong>
              <p>New consultations and billing records will appear here.</p>
            </div>
          )}
        </section>
      </div>

      <div className="dash2-rail" role="complementary" aria-label="Quick actions and live queue">
        <section className="panel dash2-rail-card">
          <div className="dash2-card-head">
            <h3>
              <span className="dash2-rail-badge green"><ModuleIcon name="dashboard" /></span> Quick Actions
            </h3>
          </div>
          <div className="dash2-quick-grid">
            {quickTiles.map(([target, label, icon, tone]) => (
              <button key={target + label} type="button" className={"dash2-quick-tile tone-" + tone} onClick={() => navigate(target)}>
                <span className="dash2-tile-icon"><ModuleIcon name={icon} /></span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>

        {["admin", "receptionist", "doctor"].includes(role) && (
          <section className="panel dash2-rail-card">
            <div className="dash2-card-head">
              <h3>
                <span className="dash2-rail-badge blue"><ModuleIcon name="queue" /></span> Appointment Queue
              </h3>
              <button type="button" className="dash2-view-all" onClick={() => navigate("queue")}>
                View All →
              </button>
            </div>
            {queuePreview.length ? (
              <div className="dash2-queue-list">
                {queuePreview.map((q, idx) => (
                  <button key={q.id} type="button" className="dash2-queue-item" onClick={() => navigate("queue")}>
                    <span className="dash2-q-num">{q.token || idx + 1}</span>
                    <div className="dash2-q-info">
                      <strong>{q.patient}</strong>
                      <small>{q.doctor} · {q.slot}</small>
                    </div>
                    <span className={"status-chip " + (q.status === "confirmed" ? "status-confirmed" : "status-requested")}>
                      {q.checkedIn && q.status === "confirmed" ? "Waiting" : q.status}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="dash2-rail-empty">No patients waiting in queue today.</p>
            )}
          </section>
        )}

        <section className="panel dash2-rail-card">
          <div className="dash2-card-head">
            <h3>
              <span className="dash2-rail-badge amber"><ModuleIcon name="notifications" /></span> Alerts &amp; Reminders
            </h3>
          </div>
          {alerts.length ? (
            <div className="dash2-alerts-list">
              {alerts.map((a) => (
                <button
                  key={a.type}
                  type="button"
                  className="dash2-alert-row"
                  onClick={() => alertTarget[a.type] && navigate(alertTarget[a.type])}
                  disabled={!alertTarget[a.type]}
                >
                  <span className={"dash2-alert-icon tone-" + (alertTone[a.type] || "blue")}>
                    <ModuleIcon name={alertTarget[a.type] || "notifications"} />
                  </span>
                  <span className="dash2-alert-text">
                    <strong>{a.count}</strong> {a.description}
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="dash2-rail-empty">All clear — no pending alerts.</p>
          )}
        </section>
      </div>
    </div>
  );
}
export default function Reports({ session, api }) {
  const [type, setType] = useState("collections"),
    [from, setFrom] = useState(today),
    [to, setTo] = useState(today),
    [doctor, setDoctor] = useState("all"),
    [mode, setMode] = useState("all"),
    [doctors, setDoctors] = useState([]),
    [report, setReport] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api("doctors", session.token)
      .then((d) => {
        if (live) setDoctors(d);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, session.token]);
  const types =
    ["admin", "doctor"].includes(session.user.role)
      ? [
          "collections",
          "bills",
          "appointments",
          "patients",
          "stock",
          "consumption",
          "expenses",
          "packages",
        ]
      : ["collections", "bills", "expenses", "packages"];
  const path = (format) => {
    const params = { type, from, to, format };
    if (doctor !== "all") params.doctor = doctor;
    if (mode !== "all") params.mode = mode;
    return "reports?" + new URLSearchParams(params);
  };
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
        <label>
          Doctor
          <select
            value={doctor}
            onChange={(e) => {
              setDoctor(e.target.value);
              setReport(null);
            }}
          >
            <option value="all">All Doctors</option>
            {doctors.map((d) => (
              <option key={d._id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Payment Method
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setReport(null);
            }}
          >
            <option value="all">All Methods</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank">Bank</option>
            <option value="unpaid">Unpaid / Unbilled</option>
          </select>
        </label>
        <div style={{ display: "flex", gap: 8, alignItems: "end" }}>
          <button disabled={busy}>Generate report</button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              setDoctor("all");
              setMode("all");
              setReport(null);
            }}
          >
            Reset
          </button>
        </div>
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
              {report.rows.length > 0 && report.headers.some((h) => /(INR|Units)/i.test(h)) && (
                <tfoot>
                  <tr style={{ fontWeight: 700, background: "#f0f7ff" }}>
                    {report.headers.map((h, j) => {
                      if (j === 0) return <td key={j}>Total ({report.rows.length})</td>;
                      if (/(INR|Units)/i.test(h)) {
                        const sum = report.rows.reduce((acc, r) => acc + (Number(r[j]) || 0), 0);
                        return <td key={j}>{/INR/i.test(h) ? "₹" + sum.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : sum}</td>;
                      }
                      return <td key={j}></td>;
                    })}
                  </tr>
                </tfoot>
              )}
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
  if (view !== "expenses") return null;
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
