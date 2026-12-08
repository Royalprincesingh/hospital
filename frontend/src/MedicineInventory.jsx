import React, { useEffect, useMemo, useRef, useState } from "react";
import { recordId } from "./recordId.js";
import { requestId } from "./requestId.js";

const MEDICINE_TYPES = [
  "Tablet",
  "Capsule",
  "Syrup",
  "Injection",
  "Cream",
  "Drops",
  "Other",
];

const ADJUST_REASONS = [
  "Damaged Stock",
  "Missing Stock",
  "Expired Stock",
  "Physical Stock Correction",
  "Other",
];

const STATUS_CLASS = {
  Available: "med-badge med-badge-green",
  "Low Stock": "med-badge med-badge-orange",
  "Expiring Soon": "med-badge med-badge-orange",
  "Out of Stock": "med-badge med-badge-red",
  Expired: "med-badge med-badge-red",
  Disabled: "med-badge med-badge-muted",
};

const todayISO = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : "—";

const toInputDate = (d) => (d ? String(d).slice(0, 10) : "");

function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="med-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={"med-modal" + (wide ? " med-modal-wide" : "")}>
        <div className="med-modal-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="med-modal-close"
            aria-label="Close modal"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="med-modal-body">{children}</div>
      </div>
    </div>
  );
}

export default function MedicineInventory({ session, api, rows, refresh }) {
  const role = session.user.role;
  const token = session.token;
  const canManage = role === "admin" || role === "doctor" || role === "pharmacist";

  const [summary, setSummary] = useState(null);
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [stockFilter, setStockFilter] = useState("all");
  const [expiryFilter, setExpiryFilter] = useState("all");
  const [showDisabled, setShowDisabled] = useState(false);
  const [allBatches, setAllBatches] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [openMenuId, setOpenMenuId] = useState(null);
  const [modal, setModal] = useState(null); // { type: 'add'|'view'|'edit'|'add-stock'|'adjust'|'history'|'disable', med }
  const [modalErr, setModalErr] = useState("");
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Add / Edit Medicine state
  const [form, setForm] = useState({
    name: "",
    strength: "",
    medicineType: "Tablet",
    batch: "",
    expiry: "",
    stock: "0",
    unit: "Tablets",
    lowStockThreshold: "10",
  });

  // Add Stock state
  const [addQty, setAddQty] = useState("10");
  const [supplierRef, setSupplierRef] = useState("");
  const [stockDate, setStockDate] = useState(todayISO());
  const [stockRemarks, setStockRemarks] = useState("");
  const addStockRef = useRef(null);

  // Adjust Stock state
  const [adjType, setAdjType] = useState("Decrease");
  const [adjQty, setAdjQty] = useState("1");
  const [adjReason, setAdjReason] = useState("Damaged Stock");
  const [adjRemarks, setAdjRemarks] = useState("");
  const adjRef = useRef(null);

  // Stock History state
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Dispensing History tab state
  const [dispQuery, setDispQuery] = useState("");
  const [dispFrom, setDispFrom] = useState("");
  const [dispTo, setDispTo] = useState("");
  const [dispPage, setDispPage] = useState(1);
  const [dispLimit, setDispLimit] = useState(10);
  const [dispData, setDispData] = useState({
    items: [],
    total: 0,
    page: 1,
    totalPages: 1,
  });
  const [dispLoading, setDispLoading] = useState(false);

  const loadSummary = async () => {
    try {
      const s = await api("inventory/summary", token);
      setSummary(s);
    } catch {
      // fallback computed from rows if summary fails
    }
  };

  const loadMedicinesList = async (withDisabled = showDisabled) => {
    const query = withDisabled && canManage ? "medicines?includeInactive=1" : "medicines";
    const data = await api(query, token);
    setAllBatches(data);
  };

  useEffect(() => {
    loadSummary();
  }, [rows, token]);

  useEffect(() => {
    let live = true;
    if (showDisabled && canManage) {
      api("medicines?includeInactive=1", token)
        .then((d) => {
          if (live) setAllBatches(d);
        })
        .catch(() => {
          if (live) setAllBatches(rows);
        });
    } else {
      setAllBatches(rows);
    }
    return () => {
      live = false;
    };
  }, [rows, showDisabled, canManage, token]);

  useEffect(() => {
    const closeMenu = (e) => {
      if (!e.target.closest?.(".med-action-cell")) setOpenMenuId(null);
    };
    document.addEventListener("click", closeMenu);
    return () => document.removeEventListener("click", closeMenu);
  }, []);

  const loadDispensing = async (p = dispPage, l = dispLimit) => {
    if (!canManage) return;
    setDispLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(p),
        limit: String(l),
      });
      if (dispQuery.trim()) params.set("q", dispQuery.trim());
      if (dispFrom) params.set("from", dispFrom);
      if (dispTo) params.set("to", dispTo);
      const data = await api("dispensing-history?" + params.toString(), token);
      setDispData(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setDispLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "dispensing" && canManage) {
      loadDispensing(dispPage, dispLimit);
    }
  }, [tab, dispPage, dispLimit, dispQuery, dispFrom, dispTo, canManage]);

  const stats = useMemo(() => {
    if (summary) return summary;
    const now = Date.now();
    const thirty = now + 30 * 86400000;
    const activeRows = rows.filter((m) => m.active !== false);
    return {
      totalMedicines: activeRows.length,
      availableStock: activeRows.filter(
        (m) =>
          (m.stock ?? 0) > (m.lowStockThreshold ?? 10) &&
          Date.parse(m.expiry) > now,
      ).length,
      lowStock: activeRows.filter(
        (m) =>
          (m.stock ?? 0) > 0 &&
          (m.stock ?? 0) <= (m.lowStockThreshold ?? 10) &&
          Date.parse(m.expiry) > now,
      ).length,
      outOfStock: activeRows.filter((m) => (m.stock ?? 0) <= 0).length,
      expiringSoon: activeRows.filter(
        (m) => Date.parse(m.expiry) > now && Date.parse(m.expiry) <= thirty,
      ).length,
      expiredBatches: activeRows.filter((m) => Date.parse(m.expiry) <= now)
        .length,
    };
  }, [summary, rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allBatches.filter((m) => {
      if (tab === "available" && m.stockStatus !== "Available") return false;
      if (tab === "low" && !(m.active !== false && !m.isExpired && m.isLowStock))
        return false;
      if (tab === "out" && !(m.active !== false && m.isOutOfStock))
        return false;
      if (
        tab === "expiring" &&
        !(m.active !== false && m.isExpiringSoon)
      )
        return false;
      if (tab === "expired" && !(m.active !== false && m.isExpired))
        return false;
      if (stockFilter !== "all" && m.stockStatus !== stockFilter) return false;
      if (expiryFilter !== "all" && m.expiryStatus !== expiryFilter)
        return false;
      if (q) {
        const medId = recordId(m, "MED-").toLowerCase();
        const hit = [m.name, m.strength, m.batch, medId].some((v) =>
          String(v || "")
            .toLowerCase()
            .includes(q),
        );
        if (!hit) return false;
      }
      return true;
    });
  }, [allBatches, tab, search, stockFilter, expiryFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const resetFilters = () => {
    setTab("all");
    setSearch("");
    setStockFilter("all");
    setExpiryFilter("all");
    setPage(1);
  };

  const refreshAll = async () => {
    await refresh();
    await loadSummary();
    await loadMedicinesList(showDisabled);
  };

  const openAddModal = () => {
    setModalErr("");
    setForm({
      name: "",
      strength: "",
      medicineType: "Tablet",
      batch: "",
      expiry: "",
      stock: "0",
      unit: "Tablets",
      lowStockThreshold: "10",
    });
    setModal({ type: "add" });
  };

  const openEditModal = (med) => {
    setOpenMenuId(null);
    setModalErr("");
    setForm({
      name: med.name || "",
      strength: med.strength || "",
      medicineType: med.medicineType || "Tablet",
      batch: med.batch || "",
      expiry: toInputDate(med.expiry),
      stock: String(med.stock ?? 0),
      unit: med.unit || "Units",
      lowStockThreshold: String(med.lowStockThreshold ?? 10),
    });
    setModal({ type: "edit", med });
  };

  const openAddStockModal = (med) => {
    setOpenMenuId(null);
    setModalErr("");
    setAddQty("10");
    setSupplierRef("");
    setStockDate(todayISO());
    setStockRemarks("");
    addStockRef.current = null;
    setModal({ type: "add-stock", med });
  };

  const openAdjustModal = (med) => {
    setOpenMenuId(null);
    setModalErr("");
    setAdjType("Decrease");
    setAdjQty("1");
    setAdjReason("Damaged Stock");
    setAdjRemarks("");
    adjRef.current = null;
    setModal({ type: "adjust", med });
  };

  const openHistoryModal = async (med) => {
    setOpenMenuId(null);
    setModalErr("");
    setHistoryData(null);
    setHistoryLoading(true);
    setModal({ type: "history", med });
    try {
      const data = await api("medicines/" + med._id + "/history", token);
      setHistoryData(data);
    } catch (e) {
      setModalErr(e.message);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleSaveMedicine = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setModalErr("");
    try {
      if (modal.type === "add") {
        await api("medicines", token, {
          name: form.name.trim(),
          strength: form.strength.trim(),
          medicineType: form.medicineType,
          batch: form.batch.trim(),
          expiry: form.expiry,
          stock: Number(form.stock),
          unit: form.unit.trim() || "Units",
          lowStockThreshold: Number(form.lowStockThreshold || 10),
        });
        setNotice("Medicine batch added to inventory.");
      } else if (modal.type === "edit") {
        await api(
          "medicines/" + modal.med._id,
          token,
          {
            name: form.name.trim(),
            strength: form.strength.trim(),
            medicineType: form.medicineType,
            batch: form.batch.trim(),
            expiry: form.expiry,
            unit: form.unit.trim() || "Units",
            lowStockThreshold: Number(form.lowStockThreshold || 10),
          },
          "PATCH",
        );
        setNotice("Medicine details updated.");
      }
      setModal(null);
      await refreshAll();
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddStock = async (e) => {
    e.preventDefault();
    if (busy) return;
    const qtyNum = Number(addQty);
    if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
      setModalErr("Incoming quantity must be a positive whole number.");
      return;
    }
    const payload = {
      quantity: qtyNum,
      supplierRef: supplierRef.trim() || undefined,
      date: stockDate || undefined,
      remarks: stockRemarks.trim() || undefined,
    };
    const sig = JSON.stringify([modal.med._id, payload]);
    if (addStockRef.current?.sig !== sig) {
      addStockRef.current = { sig, reference: requestId() };
    }
    setBusy(true);
    setModalErr("");
    try {
      await api("medicines/" + modal.med._id + "/add-stock", token, {
        ...payload,
        reference: addStockRef.current.reference,
      });
      addStockRef.current = null;
      setModal(null);
      setNotice("Stock added and recorded in Stock Ledger.");
      await refreshAll();
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustStock = async (e) => {
    e.preventDefault();
    if (busy) return;
    const qtyNum = Number(adjQty);
    if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
      setModalErr("Quantity must be a positive whole number.");
      return;
    }
    const delta = adjType === "Decrease" ? -qtyNum : qtyNum;
    if (modal.med.stock + delta < 0) {
      setModalErr("Final stock cannot be negative.");
      return;
    }
    const payload = {
      medicine: modal.med._id,
      quantity: delta,
      reason: adjReason,
      remarks: adjRemarks.trim() || undefined,
    };
    const sig = JSON.stringify(payload);
    if (adjRef.current?.sig !== sig) {
      adjRef.current = { sig, reference: requestId() };
    }
    setBusy(true);
    setModalErr("");
    try {
      await api("stock-adjustments", token, {
        ...payload,
        reference: adjRef.current.reference,
      });
      adjRef.current = null;
      setModal(null);
      setNotice("Stock adjustment recorded in audit and Stock Ledger.");
      await refreshAll();
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async () => {
    if (busy || !modal?.med) return;
    setBusy(true);
    setModalErr("");
    try {
      await api(
        "medicines/" + modal.med._id,
        token,
        { active: modal.med.active === false },
        "PATCH",
      );
      setNotice(
        modal.med.active === false
          ? "Medicine batch re-enabled."
          : "Medicine batch disabled.",
      );
      setModal(null);
      await refreshAll();
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const downloadExport = async (urlPath, filename) => {
    setErr("");
    try {
      const r = await fetch("/api/" + urlPath, {
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw Error(d.error || "Export failed");
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const exportInventoryExcel = () => {
    const params = new URLSearchParams({
      tab,
      stockStatus: stockFilter,
      expiryStatus: expiryFilter,
    });
    if (search.trim()) params.set("q", search.trim());
    if (showDisabled) params.set("includeInactive", "1");
    downloadExport(
      "medicines/export?" + params.toString(),
      "medicine-inventory.xlsx",
    );
  };

  const exportDispensing = (format) => {
    const params = new URLSearchParams({ format });
    if (dispQuery.trim()) params.set("q", dispQuery.trim());
    if (dispFrom) params.set("from", dispFrom);
    if (dispTo) params.set("to", dispTo);
    downloadExport(
      "dispensing-history/export?" + params.toString(),
      "dispensing-history." + format,
    );
  };

  const kpiCards = [
    {
      key: "all",
      label: "Total Medicines",
      value: stats.totalMedicines,
      tone: "blue",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M8 10h8M8 14h5" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      key: "available",
      label: "Available Stock",
      value: stats.availableStock,
      tone: "green",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
    {
      key: "low",
      label: "Low Stock",
      value: stats.lowStock,
      tone: "orange",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 9v4M12 17h.01" strokeLinecap="round" />
          <path d="M10.3 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        </svg>
      ),
    },
    {
      key: "out",
      label: "Out of Stock",
      value: stats.outOfStock,
      tone: "red",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M15 9l-6 6M9 9l6 6" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      key: "expiring",
      label: "Expiring Soon",
      value: stats.expiringSoon,
      tone: "orange",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      key: "expired",
      label: "Expired Batches",
      value: stats.expiredBatches,
      tone: "red",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M8 3v4M16 3v4M3 10h18" strokeLinecap="round" />
        </svg>
      ),
    },
  ];

  const tabs = [
    { id: "all", label: "All Medicines" },
    { id: "low", label: "Low Stock" },
    { id: "out", label: "Out of Stock" },
    { id: "expiring", label: "Expiring Soon" },
    { id: "expired", label: "Expired" },
    ...(canManage ? [{ id: "dispensing", label: "Dispensing History" }] : []),
  ];

  const addPreviewStock =
    modal?.type === "add-stock"
      ? (modal.med.stock ?? 0) + Math.max(0, Number(addQty) || 0)
      : 0;

  const adjDelta =
    adjType === "Decrease"
      ? -(Number(adjQty) || 0)
      : Number(adjQty) || 0;
  const adjPreviewStock =
    modal?.type === "adjust" ? (modal.med.stock ?? 0) + adjDelta : 0;

  return (
    <div className="med-inv-page">
      <div className="med-inv-header">
        <div>
          <h1>Medicine Inventory</h1>
          <p>Manage medicine batches, stock levels and expiry dates.</p>
        </div>
        {canManage && (
          <button
            type="button"
            className="med-add-btn"
            onClick={openAddModal}
          >
            + Add Medicine
          </button>
        )}
      </div>

      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}

      <div className="med-kpi-grid" role="region" aria-label="Inventory summary">
        {kpiCards.map((c) => {
          const active = tab === c.key;
          return (
            <button
              key={c.key}
              type="button"
              className={
                "med-kpi-card tone-" + c.tone + (active ? " active" : "")
              }
              onClick={() => {
                setTab(c.key);
                setStockFilter("all");
                setExpiryFilter("all");
                setPage(1);
              }}
            >
              <div className="med-kpi-top">
                <span>{c.label}</span>
                <span className="med-kpi-icon" aria-hidden="true">
                  {c.icon}
                </span>
              </div>
              <strong>{c.value}</strong>
            </button>
          );
        })}
      </div>

      <section className="panel med-inv-panel">
        <div className="med-tabs" role="tablist" aria-label="Inventory views">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={"med-tab" + (tab === t.id ? " active" : "")}
              onClick={() => {
                setTab(t.id);
                setPage(1);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== "dispensing" ? (
          <>
            <div className="med-filter-bar">
              <input
                type="search"
                aria-label="Search medicines"
                placeholder="Search by medicine name, ID or batch number"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
              <select
                aria-label="Stock status filter"
                value={stockFilter}
                onChange={(e) => {
                  setStockFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Stock Statuses</option>
                <option value="Available">Available</option>
                <option value="Low Stock">Low Stock</option>
                <option value="Out of Stock">Out of Stock</option>
                <option value="Expiring Soon">Expiring Soon</option>
                <option value="Expired">Expired</option>
                {showDisabled && <option value="Disabled">Disabled</option>}
              </select>
              <select
                aria-label="Expiry status filter"
                value={expiryFilter}
                onChange={(e) => {
                  setExpiryFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Expiry Statuses</option>
                <option value="Valid">Valid</option>
                <option value="Expiring Soon">Expiring Soon</option>
                <option value="Expired">Expired</option>
              </select>
              {canManage && (
                <label className="med-toggle-disabled">
                  <input
                    type="checkbox"
                    checked={showDisabled}
                    onChange={(e) => {
                      setShowDisabled(e.target.checked);
                      setPage(1);
                    }}
                  />
                  Show disabled
                </label>
              )}
              <button
                type="button"
                className="secondary"
                onClick={resetFilters}
              >
                Reset Filters
              </button>
              {canManage && (
                <button
                  type="button"
                  className="secondary"
                  onClick={exportInventoryExcel}
                >
                  Export Excel
                </button>
              )}
            </div>

            <div className="directory-table-wrap med-table-wrap">
              <table className="data-table med-inv-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Medicine ID</th>
                    <th>Medicine Name</th>
                    <th>Batch Number</th>
                    <th>Expiry Date</th>
                    <th>Available Quantity</th>
                    <th>Issued Quantity</th>
                    <th>Stock Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((m, idx) => {
                    const serial = (safePage - 1) * pageSize + idx + 1;
                    return (
                      <tr
                        key={m._id}
                        className={m.active === false ? "med-row-disabled" : ""}
                      >
                        <td data-label="#">{serial}</td>
                        <td data-label="Medicine ID">
                          <strong>{recordId(m, "MED-")}</strong>
                        </td>
                        <td data-label="Medicine Name">
                          <div className="med-name-cell">
                            <strong>{m.name}</strong>
                            {(m.strength || m.medicineType) && (
                              <small>
                                {[m.strength, m.medicineType]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            )}
                          </div>
                        </td>
                        <td data-label="Batch Number">{m.batch}</td>
                        <td data-label="Expiry Date">{fmtDate(m.expiry)}</td>
                        <td data-label="Available Quantity">
                          <strong>{m.stock}</strong>{" "}
                          <small>{m.unit || "Units"}</small>
                        </td>
                        <td data-label="Issued Quantity">
                          {m.issuedQuantity ?? 0}
                        </td>
                        <td data-label="Stock Status">
                          <span
                            className={
                              STATUS_CLASS[m.stockStatus] || "med-badge"
                            }
                          >
                            {m.stockStatus}
                          </span>
                        </td>
                        <td data-label="Actions" className="med-action-cell">
                          {canManage ? (
                            <div className="med-menu-wrap" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                              {m.active !== false && (
                                <button
                                  type="button"
                                  className="secondary"
                                  style={{ minHeight: "32px", padding: "4px 10px", fontSize: "12px", whiteSpace: "nowrap" }}
                                  onClick={() => openAddStockModal(m)}
                                >
                                  + Add Stock
                                </button>
                              )}
                              <button
                                type="button"
                                className="secondary med-dots-btn"
                                aria-label={"Actions for " + m.name}
                                aria-expanded={openMenuId === m._id}
                                onClick={() =>
                                  setOpenMenuId(
                                    openMenuId === m._id ? null : m._id,
                                  )
                                }
                              >
                                ⋯
                              </button>
                              {openMenuId === m._id && (
                                <div className="med-row-menu" role="menu">
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setModal({ type: "view", med: m });
                                    }}
                                  >
                                    View Details
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => openEditModal(m)}
                                  >
                                    Edit Medicine
                                  </button>
                                  {m.active !== false && (
                                    <>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => openAddStockModal(m)}
                                      >
                                        Add Stock
                                      </button>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => openAdjustModal(m)}
                                      >
                                        Adjust Stock
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => openHistoryModal(m)}
                                  >
                                    Stock History
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="med-menu-danger"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setModalErr("");
                                      setModal({ type: "disable", med: m });
                                    }}
                                  >
                                    {m.active === false
                                      ? "Enable Medicine"
                                      : "Disable Medicine"}
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => setModal({ type: "view", med: m })}
                            >
                              View Details
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!paginated.length && (
                <p className="patient-table-empty">
                  No medicine batches match the current filters.
                </p>
              )}
            </div>

            <div className="med-pagination">
              <div className="med-page-size">
                <span>Rows per page:</span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <small>
                  Showing {paginated.length ? (safePage - 1) * pageSize + 1 : 0}
                  –{(safePage - 1) * pageSize + paginated.length} of{" "}
                  {filtered.length}
                </small>
              </div>
              <div className="med-page-btns">
                <button
                  type="button"
                  className="secondary"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="med-filter-bar">
              <input
                type="search"
                aria-label="Search dispensing history"
                placeholder="Search by patient, UHID, RX ID, medicine or doctor"
                value={dispQuery}
                onChange={(e) => {
                  setDispQuery(e.target.value);
                  setDispPage(1);
                }}
              />
              <input
                type="date"
                aria-label="From date"
                value={dispFrom}
                onChange={(e) => {
                  setDispFrom(e.target.value);
                  setDispPage(1);
                }}
              />
              <input
                type="date"
                aria-label="To date"
                value={dispTo}
                onChange={(e) => {
                  setDispTo(e.target.value);
                  setDispPage(1);
                }}
              />
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setDispQuery("");
                  setDispFrom("");
                  setDispTo("");
                  setDispPage(1);
                }}
              >
                Reset Filters
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => exportDispensing("xlsx")}
              >
                Export Excel
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => exportDispensing("pdf")}
              >
                Export PDF
              </button>
            </div>

            <div className="directory-table-wrap med-table-wrap">
              <table className="data-table med-inv-table">
                <thead>
                  <tr>
                    <th>Issue Date</th>
                    <th>Patient Name</th>
                    <th>UHID</th>
                    <th>Prescription ID</th>
                    <th>Medicine</th>
                    <th>Batch Number</th>
                    <th>Issued Quantity</th>
                    <th>Doctor</th>
                    <th>Dispensed By</th>
                  </tr>
                </thead>
                <tbody>
                  {dispData.items.map((r) => (
                    <tr key={r._id}>
                      <td data-label="Issue Date">{r.issueDate}</td>
                      <td data-label="Patient Name">
                        <strong>{r.patientName}</strong>
                      </td>
                      <td data-label="UHID">{r.uhid}</td>
                      <td data-label="Prescription ID">{r.prescriptionId}</td>
                      <td data-label="Medicine">
                        {r.medicineName}
                        {r.medicineStrength ? " " + r.medicineStrength : ""}
                      </td>
                      <td data-label="Batch Number">{r.batchNumber}</td>
                      <td data-label="Issued Quantity">
                        <strong>{r.issuedQuantity}</strong>{" "}
                        <small>{r.unit}</small>
                      </td>
                      <td data-label="Doctor">{r.doctorName}</td>
                      <td data-label="Dispensed By">{r.dispensedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {dispLoading && (
                <p className="patient-table-empty">Loading dispensing records…</p>
              )}
              {!dispLoading && !dispData.items.length && (
                <p className="patient-table-empty">
                  No dispensing records match the current filters.
                </p>
              )}
            </div>

            <div className="med-pagination">
              <div className="med-page-size">
                <span>Rows per page:</span>
                <select
                  aria-label="Dispensing rows per page"
                  value={dispLimit}
                  onChange={(e) => {
                    setDispLimit(Number(e.target.value));
                    setDispPage(1);
                  }}
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <small>{dispData.total} total records</small>
              </div>
              <div className="med-page-btns">
                <button
                  type="button"
                  className="secondary"
                  disabled={dispData.page <= 1}
                  onClick={() => setDispPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {dispData.page} of {dispData.totalPages}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={dispData.page >= dispData.totalPages}
                  onClick={() =>
                    setDispPage((p) => Math.min(dispData.totalPages, p + 1))
                  }
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {(modal?.type === "add" || modal?.type === "edit") && (
        <Modal
          title={modal.type === "add" ? "Add Medicine" : "Edit Medicine"}
          onClose={() => setModal(null)}
        >
          <form className="med-modal-form" onSubmit={handleSaveMedicine}>
            {modalErr && (
              <p role="alert" className="error" style={{ gridColumn: "1/-1" }}>
                {modalErr}
              </p>
            )}
            <label>
              Medicine Name
              <input
                name="name"
                required
                placeholder="e.g. Paracetamol"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label>
              Strength
              <input
                name="strength"
                placeholder="e.g. 500mg"
                value={form.strength}
                onChange={(e) => setForm({ ...form, strength: e.target.value })}
              />
            </label>
            <label>
              Medicine Type
              <select
                name="medicineType"
                value={form.medicineType}
                onChange={(e) =>
                  setForm({ ...form, medicineType: e.target.value })
                }
              >
                {MEDICINE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Batch Number
              <input
                name="batch"
                required
                placeholder="e.g. B-2026-01"
                value={form.batch}
                onChange={(e) => setForm({ ...form, batch: e.target.value })}
              />
            </label>
            <label>
              Expiry Date
              <input
                name="expiry"
                type="date"
                required
                value={form.expiry}
                onChange={(e) => setForm({ ...form, expiry: e.target.value })}
              />
            </label>
            {modal.type === "add" && (
              <label>
                Opening Stock Quantity
                <input
                  name="stock"
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                />
              </label>
            )}
            <label>
              Unit
              <input
                name="unit"
                required
                placeholder="e.g. Tablets, Bottles, Vials"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
              />
            </label>
            <label>
              Low Stock Alert Quantity
              <input
                name="lowStockThreshold"
                type="number"
                min="0"
                step="1"
                required
                value={form.lowStockThreshold}
                onChange={(e) =>
                  setForm({ ...form, lowStockThreshold: e.target.value })
                }
              />
            </label>
            <div className="med-modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setModal(null)}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save Medicine"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal?.type === "view" && (
        <Modal
          title={modal.med.name + " (" + recordId(modal.med, "MED-") + ")"}
          onClose={() => setModal(null)}
        >
          <div className="med-detail-grid">
            <div>
              <small>Medicine ID</small>
              <strong>{recordId(modal.med, "MED-")}</strong>
            </div>
            <div>
              <small>Medicine Name</small>
              <strong>{modal.med.name}</strong>
            </div>
            <div>
              <small>Strength</small>
              <strong>{modal.med.strength || "—"}</strong>
            </div>
            <div>
              <small>Medicine Type</small>
              <strong>{modal.med.medicineType || "Tablet"}</strong>
            </div>
            <div>
              <small>Batch Number</small>
              <strong>{modal.med.batch}</strong>
            </div>
            <div>
              <small>Expiry Date</small>
              <strong>{fmtDate(modal.med.expiry)}</strong>
            </div>
            <div>
              <small>Available Stock</small>
              <strong>
                {modal.med.stock} {modal.med.unit || "Units"}
              </strong>
            </div>
            <div>
              <small>Issued Quantity</small>
              <strong>{modal.med.issuedQuantity ?? 0}</strong>
            </div>
            <div>
              <small>Low Stock Alert</small>
              <strong>{modal.med.lowStockThreshold ?? 10}</strong>
            </div>
            <div>
              <small>Status</small>
              <span
                className={
                  STATUS_CLASS[modal.med.stockStatus] || "med-badge"
                }
              >
                {modal.med.stockStatus}
              </span>
            </div>
          </div>
          <div className="med-modal-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setModal(null)}
            >
              Close
            </button>
          </div>
        </Modal>
      )}

      {modal?.type === "add-stock" && (
        <Modal title="Add Stock" onClose={() => setModal(null)}>
          <form className="med-modal-form" onSubmit={handleAddStock}>
            {modalErr && (
              <p role="alert" className="error" style={{ gridColumn: "1/-1" }}>
                {modalErr}
              </p>
            )}
            <div className="med-preview-box">
              <div>
                <small>Medicine</small>
                <strong>{modal.med.name}</strong>
              </div>
              <div>
                <small>Batch Number</small>
                <strong>{modal.med.batch}</strong>
              </div>
              <div>
                <small>Current Stock</small>
                <strong>
                  {modal.med.stock} {modal.med.unit || "Units"}
                </strong>
              </div>
              <div>
                <small>Updated Stock Preview</small>
                <strong className="med-preview-highlight">
                  {addPreviewStock} {modal.med.unit || "Units"}
                </strong>
              </div>
            </div>
            <label>
              Incoming Quantity
              <input
                name="quantity"
                type="number"
                min="1"
                step="1"
                required
                value={addQty}
                onChange={(e) => setAddQty(e.target.value)}
              />
            </label>
            <label>
              Date
              <input
                name="date"
                type="date"
                value={stockDate}
                onChange={(e) => setStockDate(e.target.value)}
              />
            </label>
            <label>
              Supplier / Purchase Reference (optional)
              <input
                name="supplierRef"
                placeholder="e.g. INV-2026-104"
                value={supplierRef}
                onChange={(e) => setSupplierRef(e.target.value)}
              />
            </label>
            <label>
              Remarks (optional)
              <input
                name="remarks"
                placeholder="Notes for stock ledger"
                value={stockRemarks}
                onChange={(e) => setStockRemarks(e.target.value)}
              />
            </label>
            <div className="med-modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setModal(null)}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy}>
                {busy ? "Adding…" : "Add Stock"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal?.type === "adjust" && (
        <Modal title="Adjust Stock" onClose={() => setModal(null)}>
          <form className="med-modal-form" onSubmit={handleAdjustStock}>
            {modalErr && (
              <p role="alert" className="error" style={{ gridColumn: "1/-1" }}>
                {modalErr}
              </p>
            )}
            <div className="med-preview-box">
              <div>
                <small>Medicine</small>
                <strong>
                  {modal.med.name} ({modal.med.batch})
                </strong>
              </div>
              <div>
                <small>Current Stock</small>
                <strong>
                  {modal.med.stock} {modal.med.unit || "Units"}
                </strong>
              </div>
              <div>
                <small>Final Stock Preview</small>
                <strong
                  className={
                    adjPreviewStock < 0
                      ? "med-preview-danger"
                      : "med-preview-highlight"
                  }
                >
                  {adjPreviewStock} {modal.med.unit || "Units"}
                </strong>
              </div>
            </div>
            <label>
              Adjustment Type
              <select
                name="adjType"
                value={adjType}
                onChange={(e) => setAdjType(e.target.value)}
              >
                <option value="Decrease">Decrease</option>
                <option value="Increase">Increase</option>
              </select>
            </label>
            <label>
              Quantity
              <input
                name="quantity"
                type="number"
                min="1"
                step="1"
                required
                value={adjQty}
                onChange={(e) => setAdjQty(e.target.value)}
              />
            </label>
            <label>
              Reason
              <select
                name="reason"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              >
                {ADJUST_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Remarks
              <input
                name="remarks"
                placeholder="Additional details"
                value={adjRemarks}
                onChange={(e) => setAdjRemarks(e.target.value)}
              />
            </label>
            <div className="med-modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setModal(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || adjPreviewStock < 0}
              >
                {busy ? "Recording…" : "Save Adjustment"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modal?.type === "history" && (
        <Modal
          title={"Stock History — " + modal.med.name + " (" + modal.med.batch + ")"}
          onClose={() => setModal(null)}
          wide
        >
          {modalErr && (
            <p role="alert" className="error">
              {modalErr}
            </p>
          )}
          {historyLoading ? (
            <p>Loading stock movements…</p>
          ) : (
            <div className="directory-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Movement</th>
                    <th>Change</th>
                    <th>Balance</th>
                    <th>Details / Patient</th>
                    <th>Staff</th>
                  </tr>
                </thead>
                <tbody>
                  {(historyData?.movements || []).map((mv) => (
                    <tr key={mv._id}>
                      <td data-label="Date">{fmtDate(mv.createdAt)}</td>
                      <td data-label="Movement">
                        <span className="status-chip">{mv.kind}</span>
                      </td>
                      <td data-label="Change">
                        <strong>
                          {mv.quantity > 0 ? "+" + mv.quantity : mv.quantity}
                        </strong>
                      </td>
                      <td data-label="Balance">{mv.balance}</td>
                      <td data-label="Details">
                        {mv.patient
                          ? mv.patient.name + " (" + recordId(mv.patient, "UHID-") + ")"
                          : [mv.reason, mv.remarks].filter(Boolean).join(" — ") ||
                            "—"}
                      </td>
                      <td data-label="Staff">{mv.issuedBy?.name || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!historyData?.movements?.length && (
                <p className="patient-table-empty">No stock movements recorded.</p>
              )}
            </div>
          )}
          <div className="med-modal-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setModal(null)}
            >
              Close
            </button>
          </div>
        </Modal>
      )}

      {modal?.type === "disable" && (
        <Modal
          title={
            modal.med.active === false ? "Enable Medicine" : "Disable Medicine"
          }
          onClose={() => setModal(null)}
        >
          {modalErr && (
            <p role="alert" className="error">
              {modalErr}
            </p>
          )}
          <p>
            {modal.med.active === false
              ? `Re-enable ${modal.med.name} (${modal.med.batch}) so it appears in active inventory and prescriptions?`
              : `Disable ${modal.med.name} (${modal.med.batch})? Historical prescriptions, dispensing records, and stock movements will be preserved.`}
          </p>
          <div className="med-modal-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setModal(null)}
            >
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={handleToggleActive}>
              {busy
                ? "Updating…"
                : modal.med.active === false
                  ? "Enable Medicine"
                  : "Disable Medicine"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
