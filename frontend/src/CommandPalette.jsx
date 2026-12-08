import React, { useEffect, useMemo, useRef, useState } from "react";
import { recordId } from "./recordId.js";

const VIEW_LABELS = {
  dashboard: "Dashboard",
  queue: "Patient Queue",
  appointments: "Appointments / Consultations",
  patients: "Patient Directory",
  prescriptions: "Prescriptions",
  bills: "Billing & Payments",
  "outstanding-dues": "Outstanding Dues",
  expenses: "Expenses",
  medicines: "Medicine Inventory",
  "stock-ledger": "Stock Ledger",
  "pharmacy-returns": "Medicine Returns",
  packages: "Treatment Packages",
  reports: "Reports",
  notifications: "Notifications",
  users: "Staff Management",
  "master-management": "Master Data",
  diseases: "Disease Master",
  "site-settings": "Website Management",
  "billing-settings": "Billing Settings",
  "admin-audit": "Audit Logs",
};

export default function CommandPalette({
  open,
  onClose,
  onOpen,
  session,
  api,
  modules,
  navigate,
  onOpenPassword,
  onSignOut,
}) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [data, setData] = useState({ patients: [], medicines: [], packages: [] });
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) onClose();
        else onOpen();
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, onOpen]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);
    let alive = true;
    const role = session?.user?.role;
    const token = session?.token;
    if (!token) return;
    setLoading(true);
    const canPatients = ["admin", "doctor", "receptionist"].includes(role);
    const canMeds = ["admin", "doctor", "pharmacist"].includes(role);
    const canPkgs = ["admin", "doctor", "receptionist", "accountant"].includes(role);
    Promise.all([
      canPatients ? api("patients", token).catch(() => []) : Promise.resolve([]),
      canMeds ? api("medicines", token).catch(() => []) : Promise.resolve([]),
      canPkgs ? api("packages", token).catch(() => []) : Promise.resolve([]),
    ])
      .then(([patients, medicines, packages]) => {
        if (alive) {
          setData({
            patients: Array.isArray(patients) ? patients : [],
            medicines: Array.isArray(medicines) ? medicines : [],
            packages: Array.isArray(packages) ? packages : [],
          });
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, session?.token, session?.user?.role, api]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    const navViews = ["dashboard", ...(modules || [])];
    for (const v of navViews) {
      const label = VIEW_LABELS[v] || v;
      list.push({
        id: "nav-" + v,
        group: "Go to Page",
        title: label,
        subtitle: "Open " + label,
        keywords: v + " " + label,
        run: () => navigate(v),
      });
    }

    list.push({
      id: "act-pwd",
      group: "Action",
      title: "Change Password",
      subtitle: "Update your login password",
      keywords: "password security change",
      run: () => onOpenPassword(),
    });
    list.push({
      id: "act-signout",
      group: "Action",
      title: "Sign Out",
      subtitle: "Log out of current session",
      keywords: "logout signout exit",
      run: () => onSignOut(),
    });

    if (q.length >= 1) {
      for (const p of data.patients) {
        const uhid = recordId(p, "UHID-");
        list.push({
          id: "pt-" + p._id,
          group: "Patient",
          title: p.name,
          subtitle: [uhid, p.mobile, p.address].filter(Boolean).join(" · "),
          keywords: [p.name, uhid, p.mobile, p.address].filter(Boolean).join(" "),
          run: () => navigate("patients"),
        });
      }
      for (const m of data.medicines) {
        const medId = recordId(m, "MED-");
        list.push({
          id: "med-" + m._id,
          group: "Medicine",
          title: m.name + (m.strength ? " " + m.strength : ""),
          subtitle: [medId, m.batch, "Stock " + (m.stock ?? 0)].filter(Boolean).join(" · "),
          keywords: [m.name, m.strength, m.batch, medId].filter(Boolean).join(" "),
          run: () => navigate("medicines"),
        });
      }
      for (const pkg of data.packages) {
        const pkgId = recordId(pkg, "PKG-");
        list.push({
          id: "pkg-" + pkg._id,
          group: "Package",
          title: pkg.name,
          subtitle: [pkgId, "₹" + ((pkg.pricePaise || 0) / 100).toLocaleString("en-IN")].join(" · "),
          keywords: [pkg.name, pkgId, pkg.description].filter(Boolean).join(" "),
          run: () => navigate("packages"),
        });
      }
    }

    if (!q) return list.slice(0, 12);
    return list
      .filter((item) =>
        (item.title + " " + item.subtitle + " " + item.keywords)
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 20);
  }, [query, modules, data, navigate, onOpenPassword, onSignOut]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (item) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="med-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Global command search"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="med-modal"
        style={{ width: "min(620px, 100%)", padding: 0, overflow: "hidden" }}
      >
        <div style={{ padding: "14px 16px", borderBottom: "1px solid #E2E8F0", display: "flex", gap: 10, alignItems: "center" }}>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, patients, medicines, packages, or actions…"
            style={{ flex: 1, margin: 0 }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(Math.max(items.length - 1, 0), i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && items.length) {
                e.preventDefault();
                execute(items[Math.min(activeIdx, items.length - 1)]);
              }
            }}
          />
          <button type="button" className="med-modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div style={{ maxHeight: "360px", overflowY: "auto", padding: "8px" }}>
          {loading && !items.length && (
            <div style={{ padding: "16px", color: "#64748B", fontSize: 13 }}>Loading…</div>
          )}
          {!items.length && !loading && (
            <div style={{ padding: "16px", color: "#64748B", fontSize: 13 }}>
              No matching pages, records, or actions.
            </div>
          )}
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => execute(item)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                textAlign: "left",
                padding: "10px 12px",
                border: 0,
                borderRadius: 8,
                background: idx === activeIdx ? "#EFF6FF" : "transparent",
                color: "#0F172A",
                cursor: "pointer",
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{item.title}</div>
                {item.subtitle && (
                  <div style={{ fontSize: 12, color: "#64748B" }}>{item.subtitle}</div>
                )}
              </div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: "#475569",
                  background: "#F1F5F9",
                  padding: "3px 8px",
                  borderRadius: 999,
                  whiteSpace: "nowrap",
                }}
              >
                {item.group}
              </span>
            </button>
          ))}
        </div>
        <div
          style={{
            padding: "8px 14px",
            borderTop: "1px solid #E2E8F0",
            background: "#F8FAFC",
            display: "flex",
            justifyContent: "space-between",
            fontSize: 11.5,
            color: "#64748B",
          }}
        >
          <span>↑↓ Navigate · Enter Execute · Esc Close</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
