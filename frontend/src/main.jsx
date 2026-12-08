import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import StaffActions from "./StaffActions.jsx";
import "./staff.css";
import AdvancedOperations from "./AdvancedOperations.jsx";
import Reports, {
  DashboardV2 as Dashboard,
  PackageExpense,
  PrescriptionExport,
} from "./Reports.jsx";
import { SiteAdmin, MasterAdmin } from "./SiteAdmin.jsx";
import "./site.css";
import {
  Queue,
  Notifications,
  StockAdjust,
  TokenDisplay,
} from "./Operations.jsx";
import "./workspace.css";
import BillingSettings from "./BillingSettings.jsx";
import { PharmacyReturns } from "./Pharmacy.jsx";
import { api } from "./api.js";
import { BrandMark, ClinicalVisual } from "./Visuals.jsx";
import "./premium.css";
import {
  WorkspaceNavigation,
  RecordDirectory,
  WorkspaceHeading,
} from "./WorkspaceUI.jsx";
import "./hospital-theme.css";
import ReceptionDesk from "./ReceptionDesk.jsx";
import "./reception.css";
import MedicineInventory from "./MedicineInventory.jsx";
import PrescriptionsDirectory from "./PrescriptionsDirectory.jsx";
import MedicineDispensing from "./MedicineDispensing.jsx";
import TreatmentPackages from "./TreatmentPackages.jsx";
import CommandPalette from "./CommandPalette.jsx";
const menus = {
  admin: [
    "queue",
    "notifications",
    "appointments",
    "patients",
    "prescriptions",
    "users",
    "diseases",
    "packages",
    "medicines",
    "bills",
    "outstanding-dues",
    "stock-ledger",
    "pharmacy-returns",
    "expenses",
    "reports",
    "site-settings",
    "billing-settings",
    "master-management",
    "admin-audit",
  ],
  receptionist: [
    "queue",
    "notifications",
    "appointments",
    "patients",
    "prescriptions",
    "packages",
    "bills",
    "outstanding-dues",
  ],
};
const SESSION_KEY = "hospital_os_session",
  VIEW_KEY = "hospital_os_view";
const readSession = () => {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s?.token && ["admin", "receptionist"].includes(s?.user?.role) ? s : null;
  } catch {
    return null;
  }
};
const saveSession = (s) => {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
};
const readView = (s) => {
  if (!s) return "login";
  try {
    const v = sessionStorage.getItem(VIEW_KEY);
    return v && (v === "dashboard" || (menus[s.user.role] || []).includes(v))
      ? v
      : "dashboard";
  } catch {
    return "dashboard";
  }
};
const saveView = (v) => {
  try {
    if (v && v !== "login") sessionStorage.setItem(VIEW_KEY, v);
    else sessionStorage.removeItem(VIEW_KEY);
  } catch {}
};
function App() {
  const [initial] = useState(readSession),
    [session, setSession] = useState(initial),
    [view, setView] = useState(() => readView(initial)),
    [doctors, setDoctors] = useState([]),
    [rows, setRows] = useState([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [site, setSite] = useState(null),
    [pwdOpen, setPwdOpen] = useState(false),
    [cmdOpen, setCmdOpen] = useState(false),
    [pwdBusy, setPwdBusy] = useState(false),
    [pwdErr, setPwdErr] = useState("");
  const run = async (fn) => {
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
  };
  const signOut = () => {
    saveSession(null);
    saveView(null);
    setPwdOpen(false);
    setSession(null);
    setView("login");
    setRows([]);
    setError("");
    setNotice("");
  };
  useEffect(() => {
    let live = true;
    if (!initial?.token) return;
    fetch("/api/me", {
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + initial.token,
      },
    })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 401 || r.status === 403) {
          signOut();
          return;
        }
        if (r.ok) {
          const u = await r.json();
          if (live && u?.role) {
            const next = {
              token: initial.token,
              user: {
                name: u.name,
                role: u.role,
                recordNumber: u.recordNumber,
              },
            };
            saveSession(next);
            setSession(next);
          }
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    if (!session) {
      setDoctors([]);
      setSite(null);
      document.title = "Hospital OS";
      return;
    }
    Promise.allSettled([
      api("doctors", session.token),
      api("site", session.token),
    ]).then(([d, s]) => {
      if (!live) return;
      if (d.status === "fulfilled") setDoctors(d.value);
      if (s.status === "fulfilled") setSite(s.value);
    });
    return () => {
      live = false;
    };
  }, [session]);
  useEffect(() => {
    let live = true;
    setRows([]);
    if (
      session &&
      ![
        "dashboard",
        "reports",
        "site-settings",
        "master-management",
        "billing-settings",
        "queue",
        "notifications",
        "token-display",
      ].includes(view)
    ) {
      api(view, session.token)
        .then((r) => {
          if (live) setRows(r);
        })
        .catch((e) => {
          if (live) {
            if (e.message === "Unauthorized") signOut();
            else setError(e.message);
          }
        });
    }
    return () => {
      live = false;
    };
  }, [view, session]);
  const form = (e) => Object.fromEntries(new FormData(e.currentTarget));
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
        return;
      const el = e.target,
        f = el?.form;
      if (!f) return;
      if (el.tagName === "SELECT" && !el.multiple && !el.value) {
        e.preventDefault();
        try {
          el.showPicker?.();
        } catch {}
        return;
      }
      if (
        !["INPUT", "SELECT"].includes(el.tagName) ||
        ["submit", "button", "reset", "file", "search", "checkbox", "radio"].includes(
          el.type,
        )
      )
        return;
      const fields = Array.from(f.elements).filter(
        (x) =>
          !x.disabled &&
          x.type !== "hidden" &&
          x.tabIndex !== -1 &&
          x.getClientRects().length > 0 &&
          ["INPUT", "SELECT", "TEXTAREA"].includes(x.tagName) &&
          !["submit", "button", "reset"].includes(x.type),
      );
      const i = fields.indexOf(el);
      if (i === -1) return;
      if (i < fields.length - 1) {
        e.preventDefault();
        fields[i + 1].focus();
        return;
      }
      if (!f.closest(".login-form")) {
        const btn = Array.from(f.elements).find(
          (x) =>
            !x.disabled &&
            x.getClientRects().length > 0 &&
            (x.tagName === "BUTTON" || x.type === "submit") &&
            x.type !== "button",
        );
        if (btn) {
          e.preventDefault();
          btn.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const go = (next) => {
    if (next === view) return;
    window.scrollTo(0, 0);
    setRows([]);
    setError("");
    setNotice("");
    saveView(next);
    setView(next);
  };
  return session &&
    new URLSearchParams(window.location.search).get("display") === "tokens" ? (
    <TokenDisplay token={session.token} />
  ) : (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className={session ? "app-header" : "public-header"}>
        <strong>
          {session && site?.logo ? (
            <img src={site.logo} alt="" className="brand-logo" />
          ) : (
            <BrandMark />
          )}
          {session ? site?.hospitalName || "HOSPITAL OS" : "HOSPITAL OS"}
        </strong>
        <nav aria-label="Primary navigation">
          {session && (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => setCmdOpen(true)}
                title="Global search & quick actions (Cmd+K / Ctrl+K)"
              >
                Search (⌘K)
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setPwdErr("");
                  setPwdOpen(true);
                }}
              >
                Change password
              </button>
              <button onClick={signOut}>Sign out</button>
            </>
          )}
        </nav>
      </header>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {!session ? (
        <main className="login-main" id="main-content">
          <section className="login-shell">
            <div className="login-story">
              <span className="eyebrow">HOSPITAL WORKSPACE</span>
              <h2>Care begins with a connected team.</h2>
              <p>
                Appointments, consultations, billing and pharmacy — in one
                coordinated workspace.
              </p>
              <ClinicalVisual />
              <small>For authorized hospital staff only.</small>
            </div>
            <div className="login-form">
              <BrandMark />
              <span className="eyebrow">WELCOME BACK</span>
              <h1>Staff Login</h1>
              <p>Sign in with your assigned hospital account.</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const b = form(e);
                  run(async () => {
                    const auth = await api("login", null, b);
                    saveSession(auth);
                    saveView("dashboard");
                    setSession(auth);
                    setView("dashboard");
                  });
                }}
              >
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    required
                  />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <button>Sign in</button>
              </form>
              <p className="login-help">
                Need access? Contact your hospital administrator.
              </p>
            </div>
          </section>
        </main>
      ) : (
        <div className="workspace">
          <WorkspaceNavigation
            api={api}
            token={session.token}
            user={session.user}
            modules={menus[session.user.role]}
            view={view}
            navigate={go}
          />
          <main className="staff-main" id="main-content">
            <WorkspaceHeading view={view} user={session.user} />
            {view === "dashboard" ? (
              <Dashboard
                key={session.token}
                session={session}
                api={api}
                modules={menus[session.user.role]}
                navigate={go}
              />
            ) : view === "queue" ? (
              <Queue
                session={session}
                api={api}
                onConsult={() => go("appointments")}
              />
            ) : view === "notifications" ? (
              <Notifications session={session} api={api} />
            ) : view === "reports" ? (
              <Reports session={session} api={api} />
            ) : view === "billing-settings" ? (
              <BillingSettings session={session} api={api} />
            ) : view === "site-settings" ? (
              <SiteAdmin
                session={session}
                api={api}
                site={site}
                onSave={setSite}
              />
            ) : view === "master-management" ? (
              <MasterAdmin
                session={session}
                api={api}
                onChange={async () =>
                  setDoctors(await api("doctors", session.token))
                }
              />
            ) : view === "appointments" &&
              ["admin", "receptionist"].includes(session.user.role) ? (
              <>
                {session.user.role === "admin" && (
                  <StaffActions
                    key={"staff-consult"}
                    view="appointments"
                    session={session}
                    api={api}
                    refresh={async () => {
                      setRows(await api("appointments", session.token));
                      setDoctors(await api("doctors", session.token));
                    }}
                    rows={rows}
                    doctors={doctors}
                  />
                )}
                <ReceptionDesk
                  session={session}
                  api={api}
                  rows={rows}
                  doctors={doctors}
                  refresh={async () => {
                    setRows(await api("appointments", session.token));
                    setDoctors(await api("doctors", session.token));
                  }}
                />
              </>
            ) : view === "packages" ? (
              <TreatmentPackages session={session} api={api} site={site} />
            ) : view === "medicines" ? (
              <MedicineInventory
                session={session}
                api={api}
                rows={rows}
                refresh={async () => setRows(await api("medicines", session.token))}
              />
            ) : view === "prescriptions" ? (
              session.user.role === "pharmacist" ? (
                <MedicineDispensing session={session} api={api} />
              ) : (
                <PrescriptionsDirectory
                  session={session}
                  api={api}
                  rows={rows}
                  site={site}
                  refresh={async () =>
                    setRows(await api("prescriptions", session.token))
                  }
                />
              )
            ) : (
              <>
                <StaffActions
                  key={"staff-" + view}
                  view={view}
                  session={session}
                  api={api}
                  refresh={async () => {
                    setRows(await api(view, session.token));
                    setDoctors(await api("doctors", session.token));
                  }}
                  rows={rows}
                  doctors={doctors}
                />
                {view === "pharmacy-returns" && (
                  <PharmacyReturns
                    session={session}
                    api={api}
                    rows={rows}
                    refresh={async () =>
                      setRows(await api("pharmacy-returns", session.token))
                    }
                  />
                )}
                <PackageExpense
                  key={"package-" + view}
                  view={view}
                  session={session}
                  api={api}
                  rows={rows}
                  refresh={async () => setRows(await api(view, session.token))}
                />
                <AdvancedOperations
                  key={"advanced-" + view}
                  view={view}
                  session={session}
                  api={api}
                  rows={rows}
                  doctors={doctors}
                  refresh={async () => setRows(await api(view, session.token))}
                />
                {!["patients", "prescriptions", "medicines"].includes(view) && <RecordDirectory
                  key={view}
                  session={session}
                  api={api}
                  view={view}
                  rows={rows}
                  role={session.user.role}
                  onRefresh={async () => setRows(await api(view, session.token))}
                  onConfirm={(id) =>
                    run(async () => {
                      await api(
                        "appointments/" + id + "/status",
                        session.token,
                        { status: "confirmed" },
                        "PATCH",
                      );
                      setRows(await api("appointments", session.token));
                    })
                  }
                />}
                {view === "medicines" && ["admin", "pharmacist", "doctor"].includes(session.user.role) && rows.length > 0 && (
                  <StockAdjust
                    session={session}
                    api={api}
                    rows={rows}
                    refresh={async () =>
                      setRows(await api("medicines", session.token))
                    }
                  />
                )}
              </>
            )}
          </main>
        </div>
      )}
      {session && (
        <CommandPalette
          open={cmdOpen}
          onOpen={() => setCmdOpen(true)}
          onClose={() => setCmdOpen(false)}
          session={session}
          api={api}
          modules={menus[session.user.role]}
          navigate={go}
          onOpenPassword={() => {
            setPwdErr("");
            setPwdOpen(true);
          }}
          onSignOut={signOut}
        />
      )}
      {pwdOpen && session && (
        <div
          className="print-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Change password"
        >
          <div className="print-sheet">
            <h3>Change Password</h3>
            {pwdErr && (
              <p role="alert" className="error">
                {pwdErr}
              </p>
            )}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const b = form(e);
                setPwdErr("");
                setPwdBusy(true);
                try {
                  await api("change-password", session.token, b);
                  setPwdOpen(false);
                  setNotice("Password updated.");
                } catch (err) {
                  setPwdErr(err.message);
                } finally {
                  setPwdBusy(false);
                }
              }}
            >
              <label>
                Current password
                <input name="currentPassword" type="password" required />
              </label>
              <label>
                New password (12–72 characters)
                <input
                  name="newPassword"
                  type="password"
                  minLength={12}
                  maxLength={72}
                  required
                />
              </label>
              <div className="record-actions">
                <button disabled={pwdBusy}>Update password</button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setPwdOpen(false)}
                >
                  Close
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
