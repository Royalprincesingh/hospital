import React, { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { recordId } from "./recordId.js";
import PrescriptionPreview from "./PrescriptionPreview.jsx";
import ConsultationForm from "./ConsultationForm.jsx";
import PatientProfile from "./PatientProfile.jsx";

const todayISO = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default function PrescriptionsDirectory({
  session,
  api,
  rows,
  refresh,
  site,
}) {
  const role = session.user.role;
  const token = session.token;
  const isDoctor = role === "doctor";
  const canPrescribe = ["admin", "doctor"].includes(role);
  const canPrint = ["admin", "doctor", "receptionist"].includes(role);
  const canViewHistory = ["admin", "doctor", "receptionist"].includes(role);

  const [summary, setSummary] = useState(null);
  const [medFilter, setMedFilter] = useState("all"); // all | today | with-meds | no-meds
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [openMenuId, setOpenMenuId] = useState(null);
  const [previewRx, setPreviewRx] = useState(null);
  const [directPrintRx, setDirectPrintRx] = useState(null);
  const [editingRx, setEditingRx] = useState(null);
  const [amendMode, setAmendMode] = useState(false);
  const [look, setLook] = useState({});
  const [doctors, setDoctors] = useState([]);
  const [patientHistory, setPatientHistory] = useState(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadSummary = () => {
    api("prescriptions/summary", token)
      .then((s) => setSummary(s))
      .catch(() => {});
  };

  useEffect(() => {
    loadSummary();
  }, [rows, token]);

  useEffect(() => {
    const closeMenu = (e) => {
      if (!e.target.closest?.(".rx-action-cell")) setOpenMenuId(null);
    };
    document.addEventListener("click", closeMenu);
    return () => document.removeEventListener("click", closeMenu);
  }, []);

  useEffect(() => {
    if (!isDoctor && !canViewHistory) return;
    let live = true;
    if (canPrescribe) {
      Promise.all([
        api("diseases", token),
        api("medicines", token),
        api("packages", token),
      ])
        .then(([diseases, medicines, packages]) => {
          if (live) setLook({ diseases, medicines, packages });
        })
        .catch(() => {});
    }
    if (canViewHistory) {
      api("doctors", token)
        .then((d) => {
          if (live) setDoctors(d);
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [isDoctor, canViewHistory, token, api]);

  const downloadRxPdf = async (rxId, rxObj = null) => {
    setErr("");
    try {
      const r = await fetch("/api/prescriptions/" + rxId + "/pdf?size=A4", {
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw Error(d.error || "PDF download failed");
      }
      const disp = r.headers.get("content-disposition") || "";
      const match = disp.match(/filename="?([^";]+)"?/i);
      const pt = rxObj?.patientSnapshot?.name
        ? rxObj.patientSnapshot
        : rxObj?.appointment?.patient;
      const fallbackName =
        rxObj && pt
          ? `Prescription-${recordId(rxObj, "RX-")}-${recordId(pt, "UHID-")}.pdf`
          : "Prescription-A4.pdf";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = match?.[1] || fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setErr(e.message);
    }
  };

  const openPreview = async (rx) => {
    setErr("");
    try {
      const full = await api("prescriptions/" + rx._id, token);
      setPreviewRx(full);
    } catch (e) {
      setErr(e.message);
    }
  };

  const printDirect = async (rx) => {
    setErr("");
    if (role !== "receptionist") {
      flushSync(() => {
        setDirectPrintRx(rx);
      });
      window.print();
      return;
    }
    try {
      const full = await api("prescriptions/" + rx._id, token);
      flushSync(() => {
        setDirectPrintRx(full);
      });
      window.print();
    } catch (e) {
      setErr(e.message);
    }
  };

  const openPatientHistory = async (patientId) => {
    if (!patientId) return;
    setErr("");
    try {
      setPatientHistory(await api("patients/" + patientId + "/history", token));
    } catch (e) {
      setErr(e.message);
    }
  };

  const stats = useMemo(() => {
    if (summary) return summary;
    const day = todayISO();
    return {
      totalPrescriptions: rows.length,
      todaysPrescriptions: rows.filter(
        (r) =>
          (r.appointment?.date ||
            (r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : "")) ===
          day,
      ).length,
      withMedicines: rows.filter((r) => (r.medicines || []).length > 0).length,
      withoutMedicines: rows.filter((r) => (r.medicines || []).length === 0).length,
    };
  }, [summary, rows]);

  const doctorOptions = useMemo(() => {
    const map = new Map();
    for (const p of rows) {
      const id = String(p.doctor?._id || p.doctor || "");
      const name = p.doctorSnapshot?.name || p.doctor?.name;
      if (id && name && !map.has(id)) map.set(id, name);
    }
    return [...map.entries()];
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const today = todayISO();
    return rows.filter((p) => {
      const pt = p.patientSnapshot?.name
        ? p.patientSnapshot
        : p.appointment?.patient;
      const docId = String(p.doctor?._id || p.doctor || "");
      const rxDate =
        p.appointment?.date ||
        (p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : "");
      const rxStatus = p.status || "finalized";

      if (medFilter === "today" && rxDate !== today) return false;
      if (medFilter === "with-meds" && (p.medicines || []).length === 0) return false;
      if (medFilter === "no-meds" && (p.medicines || []).length > 0) return false;
      if (fromDate && rxDate < fromDate) return false;
      if (toDate && rxDate > toDate) return false;
      if (!isDoctor && doctorFilter !== "all" && docId !== doctorFilter) return false;
      if (statusFilter !== "all" && rxStatus !== statusFilter) return false;

      if (q) {
        const hit = [
          recordId(p, "RX-"),
          pt?.name,
          pt?.mobile,
          pt?.recordNumber !== undefined ? recordId(pt, "UHID-") : "",
        ]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [rows, medFilter, query, fromDate, toDate, doctorFilter, statusFilter, isDoctor]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const resetFilters = () => {
    setMedFilter("all");
    setQuery("");
    setFromDate("");
    setToDate("");
    setDoctorFilter("all");
    setStatusFilter("all");
    setPage(1);
  };

  if (editingRx) {
    const visitObj = {
      ...(editingRx.appointment || {}),
      patient: editingRx.patientSnapshot?.name
        ? editingRx.patientSnapshot
        : editingRx.appointment?.patient,
    };
    return (
      <section className="panel staff-actions">
        {err && (
          <p role="alert" className="error">
            {err}
          </p>
        )}
        <ConsultationForm
          visit={visitObj}
          look={look}
          history={null}
          historyError=""
          busy={busy}
          initialRx={editingRx}
          amendMode={amendMode}
          onCancelEdit={() => {
            setEditingRx(null);
            setAmendMode(false);
          }}
          onSave={async (payload, meta) => {
            if (busy) return;
            setBusy(true);
            setErr("");
            setNotice("");
            try {
              const endpoint = amendMode
                ? "prescriptions/" + editingRx._id + "/amend"
                : "prescriptions/" + editingRx._id;
              const method = amendMode ? "POST" : "PATCH";
              const saved = await api(endpoint, token, payload, method);
              setEditingRx(null);
              setAmendMode(false);
              setNotice(
                amendMode
                  ? "Prescription amendment saved with audit trail."
                  : payload.status === "draft"
                    ? "Draft updated."
                    : "Prescription finalized.",
              );
              await refresh();
              loadSummary();
              if (meta?.print) {
                const full = await api("prescriptions/" + saved._id, token);
                setPreviewRx(full);
              }
            } catch (e) {
              setErr(e.message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </section>
    );
  }

  const kpiCards = [
    {
      key: "all",
      label: "Total Prescriptions",
      value: stats.totalPrescriptions,
      tone: "blue",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8 8h8M8 12h8M8 16h5" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      key: "today",
      label: "Today's Prescriptions",
      value: stats.todaysPrescriptions,
      tone: "green",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M8 3v4M16 3v4M3 10h18" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      key: "with-meds",
      label: "Prescriptions with Medicines",
      value: stats.withMedicines,
      tone: "blue",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="6" y="7" width="12" height="10" rx="5" transform="rotate(-35 12 12)" />
          <path d="M9.5 9.5l5 5" />
        </svg>
      ),
    },
    {
      key: "no-meds",
      label: "Prescriptions without Medicines",
      value: stats.withoutMedicines,
      tone: "orange",
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M9 12h6" strokeLinecap="round" />
        </svg>
      ),
    },
  ];

  return (
    <div className="rx-dir-page">
      <div className="med-inv-header">
        <div>
          <h1>Prescriptions</h1>
          <p>View, print and manage patient prescriptions.</p>
        </div>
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

      <div className="rx-kpi-grid" role="region" aria-label="Prescription summary">
        {kpiCards.map((c) => (
          <button
            key={c.key}
            type="button"
            className={
              "med-kpi-card tone-" + c.tone + (medFilter === c.key ? " active" : "")
            }
            onClick={() => {
              setMedFilter(c.key);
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
        ))}
      </div>

      <section className="panel med-inv-panel">
        <div className="med-filter-bar">
          <input
            type="search"
            aria-label="Search prescriptions"
            placeholder="Search by patient name, UHID, mobile or RX ID"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
          <input
            type="date"
            aria-label="From date"
            title="From Date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />
          <input
            type="date"
            aria-label="To date"
            title="To Date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
          />
          {!isDoctor && (
            <select
              aria-label="Filter by doctor"
              value={doctorFilter}
              onChange={(e) => {
                setDoctorFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Doctors</option>
              {doctorOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Status</option>
            <option value="finalized">Finalized</option>
            {role !== "receptionist" && <option value="draft">Draft</option>}
            <option value="amended">Amended</option>
          </select>
          <button type="button" className="secondary" onClick={resetFilters}>
            Reset Filters
          </button>
        </div>

        <div className="directory-table-wrap med-table-wrap">
          <table className="data-table med-inv-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Prescription ID</th>
                <th>Patient Name</th>
                <th>UHID</th>
                <th>Age</th>
                <th>Doctor</th>
                <th>Consultation Date</th>
                {role !== "receptionist" && <th>Diagnosis</th>}
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginated.map((p, idx) => {
                const serial = (safePage - 1) * pageSize + idx + 1;
                const pt = p.patientSnapshot?.name
                  ? p.patientSnapshot
                  : p.appointment?.patient;
                const doc = p.doctorSnapshot?.name ? p.doctorSnapshot : p.doctor;
                const rxDate =
                  p.appointment?.date ||
                  (p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : "—");
                const statusLabel =
                  p.status === "draft"
                    ? "Draft"
                    : p.status === "amended"
                      ? `Amended v${p.version || 2}`
                      : "Finalized";
                const ptId = p.appointment?.patient?._id || p.appointment?.patient;
                return (
                  <tr key={p._id}>
                    <td data-label="#">{serial}</td>
                    <td data-label="Prescription ID">
                      <strong>{recordId(p, "RX-")}</strong>
                    </td>
                    <td data-label="Patient Name">
                      <strong>{pt?.name || "—"}</strong>
                    </td>
                    <td data-label="UHID">
                      {pt?.recordNumber !== undefined ? recordId(pt, "UHID-") : "—"}
                    </td>
                    <td data-label="Age">
                      {pt?.age !== undefined ? pt.age + " yrs" : "—"}
                    </td>
                    <td data-label="Doctor">{doc?.name || "—"}</td>
                    <td data-label="Consultation Date">{rxDate}</td>
                    {role !== "receptionist" && (
                      <td data-label="Diagnosis">
                        {(p.diagnoses || []).map((d) => d.name).join(", ") || "—"}
                      </td>
                    )}
                    <td data-label="Status">
                      <span
                        className={
                          "med-badge " +
                          (p.status === "draft" ? "med-badge-orange" : "med-badge-green")
                        }
                      >
                        {statusLabel}
                      </span>
                    </td>
                    <td data-label="Actions" className="rx-action-cell med-action-cell">
                      <div className="rx-row-btns">
                        {canPrint && p.status !== "draft" && (
                          <>
                            <button
                              type="button"
                              className="secondary rx-icon-btn"
                              title="View Prescription"
                              onClick={() => openPreview(p)}
                            >
                              View
                            </button>
                            <button
                              type="button"
                              className="secondary rx-icon-btn"
                              title="Print Prescription"
                              onClick={() => printDirect(p)}
                            >
                              Print
                            </button>
                          </>
                        )}
                        <div className="med-menu-wrap">
                          <button
                            type="button"
                            className="secondary med-dots-btn"
                            aria-label={"More actions for " + recordId(p, "RX-")}
                            onClick={() =>
                              setOpenMenuId(openMenuId === p._id ? null : p._id)
                            }
                          >
                            ⋯
                          </button>
                          {openMenuId === p._id && (
                            <div className="med-row-menu" role="menu">
                              {canPrint && p.status !== "draft" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    downloadRxPdf(p._id, p);
                                  }}
                                >
                                  Download A4 PDF
                                </button>
                              )}
                              {canViewHistory && ptId && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    openPatientHistory(ptId);
                                  }}
                                >
                                  Patient History
                                </button>
                              )}
                              {canPrescribe && p.status === "draft" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setAmendMode(false);
                                    setEditingRx(p);
                                  }}
                                >
                                  Edit Draft
                                </button>
                              )}
                              {canPrescribe && p.status !== "draft" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setAmendMode(true);
                                    setEditingRx(p);
                                  }}
                                >
                                  Amend Prescription
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!paginated.length && (
            <p className="patient-table-empty">
              No prescriptions match the current filters.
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
              Showing {paginated.length ? (safePage - 1) * pageSize + 1 : 0}–
              {(safePage - 1) * pageSize + paginated.length} of {filtered.length}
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
      </section>

      {previewRx && (
        <PrescriptionPreview
          prescription={previewRx}
          site={site}
          onClose={() => setPreviewRx(null)}
          onDownloadPdf={canPrint ? (id) => downloadRxPdf(id, previewRx) : null}
        />
      )}
      {directPrintRx && (
        <PrescriptionPreview
          prescription={directPrintRx}
          site={site}
          directPrint
          onClose={() => setDirectPrintRx(null)}
        />
      )}

      {patientHistory && (
        <PatientProfile
          history={patientHistory}
          doctors={doctors}
          role={role}
          token={token}
          api={api}
          busy={busy}
          onClose={() => setPatientHistory(null)}
          onReload={async () =>
            setPatientHistory(
              await api("patients/" + patientHistory.patient._id + "/history", token),
            )
          }
          onBookVisit={() => {}}
          onDownloadReport={() => {}}
        />
      )}
    </div>
  );
}
