import DoctorBillActions from "./DoctorBillActions.jsx";
import { recordId, prefixes } from "./recordId.js";
import { billReference } from "./billReference.js";
import React, { useState, useMemo, useEffect } from "react";
import { ModuleIcon } from "./Visuals.jsx";
const groups = [
  ["Daily work", ["appointments", "queue", "patients", "prescriptions"]],
  ["Finance", ["bills", "outstanding-dues", "expenses", "enrollments"]],
  [
    "Pharmacy & stock",
    ["medicines", "purchases", "stock-ledger", "pharmacy-returns", "suppliers"],
  ],
  ["Management", ["packages", "reports", "notifications"]],
  [
    "Settings",
    [
      "users",
      "master-management",
      "diseases",
      "site-settings",
      "billing-settings",
      "admin-audit",
    ],
  ],
];
const labels = {
  queue: "Patient Queue",
  appointments: "Appointments",
  patients: "Patient Directory",
  prescriptions: "Prescriptions",
  packages: "Treatment Packages",
  enrollments: "Patient Enrollments",
  bills: "Billing & Payments",
  "outstanding-dues": "Outstanding Dues",
  expenses: "Expenses",
  medicines: "Medicine Inventory",
  suppliers: "Suppliers",
  purchases: "Purchases",
  "stock-ledger": "Stock Ledger",
  "pharmacy-returns": "Medicine Returns",
  reports: "Reports",
  users: "Staff Management",
  "master-management": "Master Data",
  diseases: "Disease Master",
  "site-settings": "Website Management",
  "billing-settings": "Billing Settings",
  "admin-audit": "Audit Logs",
  notifications: "Notifications",
};
const title = (s) => s.replaceAll("-", " ");
const descriptions = {
  appointments: "Register, confirm and manage patient visits.",
  queue: "Manage arrival, consultation and waiting-room tokens.",
  patients: "Search patient records and review visit history.",
  bills: "Create billing records, collect dues and download receipts.",
  medicines: "Track available batches, expiry dates and stock levels.",
  prescriptions: "Review consultation prescriptions and dispensing.",
  packages: "Manage treatment packages and medicine allowances.",
  enrollments: "Track active patient packages and utilization.",
  reports: "Review operational and financial reports.",
  expenses: "Record and review hospital expenses.",
  purchases: "Receive supplier stock and record purchase details.",
};
export function WorkspaceNavigation({
  user,
  modules,
  view,
  navigate,
  api,
  token,
}) {
  const [compact, setCompact] = useState(false),
    [mobileOpen, setMobileOpen] = useState(false),
    [counts, setCounts] = useState({});
  useEffect(() => {
    let live = true;
    const refresh = () =>
      api("notifications", token)
        .then((items) => {
          if (live)
            setCounts(Object.fromEntries(items.map((x) => [x.type, x.count])));
        })
        .catch(() => {
          if (live) setCounts({});
        });
    refresh();
    const interval = setInterval(refresh, 30000);
    return () => {
      live = false;
      clearInterval(interval);
    };
  }, [api, token, view]);
  const label = (x) =>
    x === "dashboard"
      ? "Dashboard"
      : x === "appointments" && user.role === "doctor"
        ? "Consultations"
        : labels[x] || title(x);
  const count = (x) =>
    ({
      appointments: counts.appointments,
      queue: counts.waiting,
      "outstanding-dues": counts.dues,
      prescriptions: user.role === "pharmacist" ? counts.dispensing : undefined,
    })[x];
  const item = (x) => (
    <button
      key={x}
      data-module={x}
      title={label(x)}
      aria-label={label(x)}
      aria-current={view === x ? "page" : undefined}
      onClick={() => {
        navigate(x);
        setMobileOpen(false);
      }}
    >
      <ModuleIcon name={x} />
      <span className="nav-item-label">{label(x)}</span>
      {count(x) > 0 && (
        <span className="nav-count" aria-hidden="true">
          {count(x) > 99 ? "99+" : count(x)}
        </span>
      )}
    </button>
  );
  const visibleGroups = groups
    .map(([name, items]) => [name, items.filter((x) => modules.includes(x))])
    .filter(([, items]) => items.length);
  return (
    <aside
      className={
        "hospital-sidebar" +
        (compact ? " sidebar-compact" : "") +
        (mobileOpen ? " mobile-open" : "")
      }
      aria-label="Hospital modules"
    >
      <div className="sidebar-toolbar">
        <button
          type="button"
          className="mobile-menu-toggle"
          aria-expanded={mobileOpen}
          aria-controls="hospital-nav-list"
          onClick={() => setMobileOpen((x) => !x)}
        >
          <ModuleIcon name="queue" />
          <span>Menu</span>
          <span aria-hidden="true">{mobileOpen ? "−" : "+"}</span>
        </button>
        <button
          type="button"
          className="sidebar-collapse"
          title={compact ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!compact}
          onClick={() => setCompact((x) => !x)}
        >
          {compact ? "»" : "«"}
        </button>
      </div>
      <div className="workspace-brand">
        <span className="user-avatar">
          {user.name?.trim().charAt(0).toUpperCase() || "S"}
        </span>
        <div>
          <h3>{user.name}</h3>
          <small>
            {user.role}
            {Number.isSafeInteger(user.recordNumber)
              ? " · " + recordId(user, "STF-")
              : ""}
          </small>
        </div>
      </div>
      <div id="hospital-nav-list" className="sidebar-nav-list">
        <div className="nav-group">
          <span className="nav-group-title">Overview</span>
          {item("dashboard")}
        </div>
        {visibleGroups.map(([name, items]) => (
          <div className="nav-group" key={name}>
            <span className="nav-group-title">{name}</span>
            {items.map(item)}
          </div>
        ))}
      </div>
    </aside>
  );
}
export function WorkspaceHeading({ view, user }) {
  return (
    <div className="page-heading">
      <span className="breadcrumb">
        {user.role.toUpperCase()} DESK <span aria-hidden="true">/</span>{" "}
        {view === "dashboard" ? "HOME" : title(view).toUpperCase()}
      </span>
      <h1>{view === "dashboard" ? "Dashboard" : title(view)}</h1>
      {view !== "dashboard" && (
        <p>{descriptions[view] || "View and manage your hospital records."}</p>
      )}
    </div>
  );
}
function identity(r, view) {
  return (
    r.name ||
    r.patient?.name ||
    r.description ||
    r.medicine?.name ||
    r.packageName ||
    r.supplier?.name ||
    r.documentNumber ||
    recordId(r, prefixes[view] || "")
  );
}
function details(r, view) {
  if (view === "admin-audit")
    return (
      recordId(r, "AUD-") +
      " · " +
      (r.actor?.name || "Staff") +
      " · " +
      r.action +
      " · " +
      r.target +
      " · " +
      new Date(r.createdAt).toLocaleString("en-IN")
    );
  if (view === "patients")
    return [
      recordId(r, "UHID-"),
      r.age !== undefined ? "Age " + r.age : null,
      r.mobile,
      r.address,
      r.createdAt
        ? "Reg " + new Date(r.createdAt).toLocaleDateString("en-IN")
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  if (view === "medicines")
    return (
      recordId(r, "MED-") +
      " · Batch " +
      r.batch +
      " · Stock " +
      r.stock +
      " · Expiry " +
      String(r.expiry).slice(0, 10)
    );
  if (view === "appointments")
    return [recordId(r, "APT-"), r.date, r.slot, r.doctor?.name]
      .filter(Boolean)
      .join(" · ");
  return [
    r.recordNumber !== undefined ? recordId(r, prefixes[view] || "") : null,
    r.billReference !== undefined
      ? "Bill " + billReference(r)
      : r.documentNumber,
    r.batch,
    r.date,
    r.invoice,
    r.email,
    r.role,
    r.amountPaise !== undefined
      ? "₹" + (r.amountPaise / 100).toLocaleString("en-IN")
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function RecordDirectory({ view, rows, role, onConfirm, session, api }) {
  const [query, setQuery] = useState("");
  const doctorVisit = view === "appointments" && role === "doctor";
  const filtered = useMemo(
    () =>
      rows.filter((r) =>
        [identity(r, view), details(r, view), r.status, r._id]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      ),
    [rows, query, view],
  );
  return (
    <section className="panel records-panel">
      <div className="section-heading">
        <div>
          <h2>Records</h2>
          <p>{rows.length} records loaded</p>
        </div>
        <label className="records-search">
          <span>Search records</span>
          <input
            type="search"
            placeholder="Search loaded records"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {filtered.length ? (
        <div className="directory-table-wrap">
          <table
            className={
              "directory-table" + (doctorVisit ? " doctor-bill-table" : "")
            }
          >
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Record</th>
                <th scope="col">Details</th>
                <th scope="col">Status</th>
                {doctorVisit && <th scope="col">Print bill</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r._id}>
                  <td data-label="Reference">
                    {r.billReference !== undefined
                      ? billReference(r)
                      : recordId(r, prefixes[view] || "")}
                  </td>
                  <td data-label="Record">
                    <strong>{identity(r, view)}</strong>
                  </td>
                  <td data-label="Details">{details(r, view)}</td>
                  <td data-label="Status">
                    {r.status ? (
                      <span className={"status-chip status-" + r.status}>
                        {r.status}
                      </span>
                    ) : typeof r.active === "boolean" ? (
                      <span
                        className={
                          "status-chip " +
                          (r.active ? "status-confirmed" : "status-cancelled")
                        }
                      >
                        {r.active ? "Active" : "Disabled"}
                      </span>
                    ) : r.billReference !== undefined ? (
                      <span
                        className={
                          "status-chip " +
                          (r.amountPaise ===
                          (r.payments || []).reduce(
                            (n, p) => n + p.amountPaise,
                            0,
                          )
                            ? "status-confirmed"
                            : "status-requested")
                        }
                      >
                        {r.amountPaise ===
                        (r.payments || []).reduce(
                          (n, p) => n + p.amountPaise,
                          0,
                        )
                          ? "Paid"
                          : (r.payments || []).length
                            ? "Partial"
                            : "Unpaid"}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  {doctorVisit && (
                    <td data-label="Print bill">
                      <DoctorBillActions
                        appointment={r}
                        session={session}
                        api={api}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="records-empty">
          <ModuleIcon name={view} />
          <strong>
            {query ? "No matching records" : "No records available"}
          </strong>
          <p>
            {query
              ? "Try a different search."
              : "New records will appear here."}
          </p>
        </div>
      )}
    </section>
  );
}
