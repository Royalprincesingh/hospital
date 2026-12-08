import DoctorBillActions from "./DoctorBillActions.jsx";
import { recordId, prefixes } from "./recordId.js";
import { billReference } from "./billReference.js";
import React, { useState, useMemo, useEffect } from "react";
import { ModuleIcon } from "./Visuals.jsx";
const groups = [
  ["Daily work", ["appointments", "queue", "patients", "prescriptions"]],
  ["Finance", ["bills", "outstanding-dues", "expenses"]],
  [
    "Pharmacy & stock",
    ["medicines", "stock-ledger", "pharmacy-returns"],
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
        : x === "prescriptions" && user.role === "pharmacist"
          ? "Medicine Dispensing"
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
      <div className="workspace-brand sidebar-profile">
        <span className="user-avatar" title={user.name}>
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
    </aside>
  );
}
export function WorkspaceHeading({ view, user }) {
  return (
    <div className="page-heading">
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
export function RecordDirectory({ view, rows, role, onConfirm, session, api, onRefresh }) {
  const [query, setQuery] = useState("");
  const [editDisease, setEditDisease] = useState(null);
  const [editName, setEditName] = useState("");
  const [editUser, setEditUser] = useState(null);
  const [userForm, setUserForm] = useState({ name: "", department: "", active: true, password: "", showPwd: false });
  const [dirMsg, setDirMsg] = useState("");
  const [dirErr, setDirErr] = useState("");
  const [dirBusy, setDirBusy] = useState(false);
  const doctorVisit = view === "appointments" && ["doctor", "admin"].includes(role);
  const canEditDisease = view === "diseases" && ["admin", "doctor"].includes(role);
  const canEditUser = view === "users" && ["admin", "doctor"].includes(role);
  const canDeleteAppointment = view === "appointments" && ["admin", "doctor", "receptionist"].includes(role);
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
      {dirErr && <p role="alert" className="error">{dirErr}</p>}
      {dirMsg && <p role="status" className="notice">{dirMsg}</p>}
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
                {(canEditDisease || canEditUser || canDeleteAppointment) && <th scope="col">Actions</th>}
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
                  {canDeleteAppointment && (
                    <td data-label="Actions">
                      <div className="patient-row-actions">
                        <button
                          type="button"
                          className="secondary"
                          disabled={dirBusy}
                          onClick={async () => {
                            if (dirBusy) return;
                            if (!window.confirm(`Delete appointment for ${r.patient?.name || "this patient"}?`)) return;
                            setDirBusy(true);
                            setDirErr("");
                            setDirMsg("");
                            try {
                              await api("appointments/" + r._id, session.token, undefined, "DELETE");
                              setDirMsg("Appointment deleted.");
                              await onRefresh?.();
                            } catch (e) {
                              setDirErr(e.message);
                            } finally {
                              setDirBusy(false);
                            }
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  )}
                  {canEditDisease && (
                    <td data-label="Actions">
                      <div className="patient-row-actions">
                        <button
                          type="button"
                          className="secondary"
                          disabled={dirBusy}
                          onClick={() => {
                            setDirErr("");
                            setDirMsg("");
                            setEditName(r.name || "");
                            setEditDisease(r);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={dirBusy}
                          onClick={async () => {
                            if (dirBusy) return;
                            setDirBusy(true);
                            setDirErr("");
                            setDirMsg("");
                            try {
                              const out = await api("diseases/" + r._id, session.token, undefined, "DELETE");
                              setDirMsg(out.message || "Disease removed.");
                              await onRefresh?.();
                            } catch (e) {
                              setDirErr(e.message);
                            } finally {
                              setDirBusy(false);
                            }
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  )}
                  {canEditUser && (
                    <td data-label="Actions">
                      <div className="patient-row-actions">
                        <button
                          type="button"
                          className="secondary"
                          disabled={dirBusy}
                          onClick={() => {
                            setDirErr("");
                            setDirMsg("");
                            setUserForm({
                              name: r.name || "",
                              department: r.department || "",
                              active: r.active !== false,
                              password: "",
                              showPwd: false,
                            });
                            setEditUser(r);
                          }}
                        >
                          Edit
                        </button>
                        {r.role !== "admin" && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={dirBusy}
                            onClick={async () => {
                              if (dirBusy) return;
                              setDirBusy(true);
                              setDirErr("");
                              setDirMsg("");
                              try {
                                const out = await api("users/" + r._id, session.token, undefined, "DELETE");
                                setDirMsg(out.message || "Staff account removed.");
                                await onRefresh?.();
                              } catch (e) {
                                setDirErr(e.message);
                              } finally {
                                setDirBusy(false);
                              }
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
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
      {editDisease && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit Disease">
          <div className="med-modal">
            <div className="med-modal-head">
              <h2>Edit Disease — {recordId(editDisease, "DIS-")}</h2>
              <button type="button" className="med-modal-close" onClick={() => setEditDisease(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <form
                className="med-modal-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (dirBusy) return;
                  setDirBusy(true);
                  setDirErr("");
                  setDirMsg("");
                  try {
                    await api(
                      "masters/diseases/" + editDisease._id,
                      session.token,
                      { name: editName.trim() },
                      "PATCH",
                    );
                    setEditDisease(null);
                    setDirMsg("Disease updated.");
                    await onRefresh?.();
                  } catch (e2) {
                    setDirErr(e2.message);
                  } finally {
                    setDirBusy(false);
                  }
                }}
              >
                <label style={{ gridColumn: "1/-1" }}>
                  Disease Name
                  <input required value={editName} onChange={(e) => setEditName(e.target.value)} />
                </label>
                <div className="med-modal-actions">
                  <button type="button" className="secondary" onClick={() => setEditDisease(null)}>Cancel</button>
                  <button type="submit" disabled={dirBusy}>{dirBusy ? "Saving…" : "Save"}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {editUser && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit Staff">
          <div className="med-modal">
            <div className="med-modal-head">
              <h2>Edit Staff — {recordId(editUser, "STF-")}</h2>
              <button type="button" className="med-modal-close" onClick={() => setEditUser(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <form
                className="med-modal-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (dirBusy) return;
                  setDirBusy(true);
                  setDirErr("");
                  setDirMsg("");
                  try {
                    await api(
                      "masters/users/" + editUser._id,
                      session.token,
                      {
                        name: userForm.name.trim(),
                        department: userForm.department.trim(),
                        ...(editUser.role !== "admin" ? { active: userForm.active } : {}),
                      },
                      "PATCH",
                    );
                    if (userForm.password.trim()) {
                      await api(
                        "masters/users/" + editUser._id + "/reset-password",
                        session.token,
                        { password: userForm.password },
                      );
                    }
                    setEditUser(null);
                    setDirMsg(userForm.password.trim() ? "Staff account & password updated." : "Staff account updated.");
                    await onRefresh?.();
                  } catch (e2) {
                    setDirErr(e2.message);
                  } finally {
                    setDirBusy(false);
                  }
                }}
              >
                <label>
                  Full Name
                  <input required value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} />
                </label>
                <label>
                  Department / Specialization
                  <input value={userForm.department} onChange={(e) => setUserForm({ ...userForm, department: e.target.value })} />
                </label>
                {editUser.role !== "admin" && (
                  <label style={{ gridColumn: "1/-1" }}>
                    Status
                    <select value={String(userForm.active)} onChange={(e) => setUserForm({ ...userForm, active: e.target.value === "true" })}>
                      <option value="true">Active</option>
                      <option value="false">Disabled</option>
                    </select>
                  </label>
                )}
                <label style={{ gridColumn: "1/-1" }}>
                  New Password (optional, 12–72 characters)
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type={userForm.showPwd ? "text" : "password"}
                      minLength={12}
                      maxLength={72}
                      placeholder="Leave blank to keep current password"
                      value={userForm.password}
                      onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                    />
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setUserForm((u) => ({ ...u, showPwd: !u.showPwd }))}
                    >
                      {userForm.showPwd ? "Hide" : "Show"}
                    </button>
                  </div>
                </label>
                <div className="med-modal-actions">
                  <button type="button" className="secondary" onClick={() => setEditUser(null)}>Cancel</button>
                  <button type="submit" disabled={dirBusy}>{dirBusy ? "Saving…" : "Save"}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
