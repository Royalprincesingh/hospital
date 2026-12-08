import React, { useEffect, useMemo, useState } from "react";
import { recordId } from "./recordId.js";
import { PackageMedicineFields } from "./Pharmacy.jsx";
import PrescriptionPreview from "./PrescriptionPreview.jsx";
import Receipt from "./Receipt.jsx";

const inr = (n) =>
  "₹" +
  ((n || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const STATUS_BADGE = {
  Active: "med-badge med-badge-green",
  Completed: "med-badge med-badge-green",
  "Expiring Soon": "med-badge med-badge-orange",
  "Payment Pending": "med-badge med-badge-orange",
  Recommended: "med-badge med-badge-muted",
  Expired: "med-badge med-badge-red",
  Cancelled: "med-badge med-badge-red",
};

export default function TreatmentPackages({ session, api, site }) {
  const role = session.user.role;
  const token = session.token;
  const isAdmin = role === "admin" || role === "doctor";
  const canExport = ["admin", "doctor", "receptionist", "accountant"].includes(role);

  const [tab, setTab] = useState("master"); // master | treatments
  const [packages, setPackages] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [treatmentsData, setTreatmentsData] = useState({ stats: {}, items: [] });

  // Package Master modal state
  const [pkgModal, setPkgModal] = useState(null); // { type: 'add'|'edit'|'view', pkg }
  const [pkgForm, setPkgForm] = useState({
    name: "",
    price: "",
    durationDays: "30",
    includedVisits: "5",
    includedServices: "",
    description: "",
    active: true,
    includedMedicines: [],
  });

  // Patient Treatments filters
  const [tCardFilter, setTCardFilter] = useState("all");
  const [tSearch, setTSearch] = useState("");
  const [tDoctor, setTDoctor] = useState("all");
  const [tPkg, setTPkg] = useState("all");
  const [tPayStatus, setTPayStatus] = useState("all");
  const [tStatus, setTStatus] = useState("all");
  const [tFrom, setTFrom] = useState("");
  const [tTo, setTTo] = useState("");
  const [tPage, setTPage] = useState(1);
  const [tPageSize, setTPageSize] = useState(10);

  // Detail & Lifecycle modals
  const [detail, setDetail] = useState(null);
  const [lifecycleModal, setLifecycleModal] = useState(null); // { type: 'renew'|'cancel', item }
  const [lifeForm, setLifeForm] = useState({
    reason: "",
    extraDays: "30",
    extraVisits: "5",
    refundInr: "0",
  });
  const [previewRx, setPreviewRx] = useState(null);
  const [previewBill, setPreviewBill] = useState(null);
  const [billModal, setBillModal] = useState(null);
  const [quickPay, setQuickPay] = useState({ mode: "cash", amount: "", consent: true });

  const [err, setErr] = useState("");
  const [modalErr, setModalErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    try {
      const [pkgs, trts] = await Promise.all([
        api("packages/master", token),
        api("treatments", token),
      ]);
      setPackages(pkgs);
      setTreatmentsData(trts);
      if (isAdmin) {
        api("medicines", token)
          .then((m) => setMedicines(m))
          .catch(() => {});
      }
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, [token]);

  const openAddPackage = () => {
    setModalErr("");
    setPkgForm({
      name: "",
      price: "",
      durationDays: "30",
      includedVisits: "5",
      includedServices: "",
      description: "",
      active: true,
      includedMedicines: [],
    });
    setPkgModal({ type: "add" });
  };

  const openEditPackage = (p) => {
    setModalErr("");
    setPkgForm({
      name: p.name || "",
      price: String((p.pricePaise || 0) / 100),
      durationDays: String(p.durationDays || 30),
      includedVisits: String(p.includedVisits || 5),
      includedServices: (p.includedServices || []).join(", "),
      description: p.description || "",
      active: p.active !== false,
      includedMedicines: (p.includedMedicines || []).map((m) => ({
        medicine: m.medicine?._id || m.medicine,
        quantity: m.quantity || 1,
      })),
    });
    setPkgModal({ type: "edit", pkg: p });
  };

  const savePackage = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setModalErr("");
    setNotice("");
    try {
      const payload = {
        name: pkgForm.name.trim(),
        pricePaise: Math.round(Number(pkgForm.price) * 100),
        durationDays: Number(pkgForm.durationDays),
        includedVisits: Number(pkgForm.includedVisits || 5),
        includedServices: pkgForm.includedServices
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        description: pkgForm.description.trim(),
        active: Boolean(pkgForm.active),
        includedMedicines: pkgForm.includedMedicines
          .filter((x) => x.medicine)
          .map((x) => ({
            medicine: x.medicine,
            quantity: Number(x.quantity),
          })),
      };
      if (pkgModal.type === "add") {
        await api("packages", token, payload);
        setNotice("Treatment package created.");
      } else {
        await api("packages/" + pkgModal.pkg._id, token, payload, "PATCH");
        setNotice("Treatment package updated. Existing purchased packages keep original terms.");
      }
      setPkgModal(null);
      await loadAll();
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePackageActive = async (p) => {
    if (busy) return;
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      await api("packages/" + p._id, token, { active: p.active === false }, "PATCH");
      setNotice(p.active === false ? "Package activated." : "Package deactivated.");
      await loadAll();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const deletePackage = async (p) => {
    if (busy) return;
    if (!window.confirm(`Delete package "${p.name}"? This cannot be undone.`)) return;
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      await api("packages/" + p._id, token, undefined, "DELETE");
      setNotice("Package deleted.");
      await loadAll();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const openTreatmentDetail = async (item) => {
    if (item.kind !== "enrollment") return;
    setErr("");
    try {
      setDetail(await api("treatments/" + item._id, token));
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const submitLifecycle = async (e) => {
    e.preventDefault();
    if (busy || !lifecycleModal) return;
    setBusy(true);
    setModalErr("");
    setNotice("");
    try {
      const { type, item } = lifecycleModal;
      if (type === "renew") {
        await api("enrollments/" + item._id + "/renew", token, {
          reason: lifeForm.reason.trim(),
          extraDays: Number(lifeForm.extraDays),
          extraVisits: Number(lifeForm.extraVisits || 0),
        });
        setNotice("Treatment validity & visits renewed.");
      } else {
        await api("enrollments/" + item._id + "/cancel", token, {
          reason: lifeForm.reason.trim(),
          refundPaise: Math.round(Number(lifeForm.refundInr || 0) * 100),
        });
        setNotice("Treatment cancelled and audit logged.");
      }
      setLifecycleModal(null);
      await loadAll();
      if (detail?._id === item._id) {
        setDetail(await api("treatments/" + item._id, token));
      }
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const submitQuickBill = async (e) => {
    e.preventDefault();
    if (busy || !billModal) return;
    setBusy(true);
    setModalErr("");
    setNotice("");
    try {
      const amtPaise = Math.round(Number(quickPay.amount || 0) * 100);
      await api("bills", token, {
        appointment: billModal.appointmentId,
        kind: "package",
        items: [{ packageId: billModal.packageId, quantity: 1 }],
        consentConfirmed: quickPay.consent,
        payments: amtPaise > 0 ? [{ amountPaise: amtPaise, mode: quickPay.mode }] : [],
      });
      setBillModal(null);
      setNotice("Treatment billed. Active once full payment & consent are confirmed.");
      await loadAll();
    } catch (e2) {
      setModalErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const downloadFile = async (urlPath, filename) => {
    setErr("");
    try {
      const r = await fetch("/api/" + urlPath, {
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok) throw Error("Export failed");
      const url = URL.createObjectURL(await r.blob());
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

  const doctorOptions = useMemo(() => {
    const m = new Map();
    for (const it of treatmentsData.items || []) {
      if (it.doctorId && it.doctorName && !m.has(it.doctorId)) {
        m.set(it.doctorId, it.doctorName);
      }
    }
    return [...m.entries()];
  }, [treatmentsData.items]);

  const filteredTreatments = useMemo(() => {
    const q = tSearch.trim().toLowerCase();
    return (treatmentsData.items || []).filter((it) => {
      if (tCardFilter === "purchased" && it.kind === "recommended") return false;
      if (
        tCardFilter === "active" &&
        !["Active", "Expiring Soon"].includes(it.treatmentStatus)
      )
        return false;
      if (tCardFilter === "pending" && it.treatmentStatus !== "Payment Pending")
        return false;
      if (tCardFilter === "expiring" && it.treatmentStatus !== "Expiring Soon")
        return false;
      if (tCardFilter === "completed" && it.treatmentStatus !== "Completed")
        return false;
      if (tCardFilter === "expired" && it.treatmentStatus !== "Expired")
        return false;

      if (tDoctor !== "all" && it.doctorId !== tDoctor) return false;
      if (tPkg !== "all" && it.packageId !== tPkg) return false;
      if (tPayStatus !== "all" && it.paymentStatus !== tPayStatus) return false;
      if (tStatus !== "all" && it.treatmentStatus !== tStatus) return false;
      if (tFrom && it.startDate !== "—" && it.startDate < tFrom) return false;
      if (tTo && it.validUntil !== "—" && it.validUntil > tTo) return false;

      if (q) {
        const hit = [
          it.patientName,
          it.mobile,
          it.uhid,
          it.treatmentId,
          it.treatmentName,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [
    treatmentsData.items,
    tCardFilter,
    tSearch,
    tDoctor,
    tPkg,
    tPayStatus,
    tStatus,
    tFrom,
    tTo,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredTreatments.length / tPageSize));
  const safePage = Math.min(tPage, totalPages);
  const pagedTreatments = useMemo(() => {
    const start = (safePage - 1) * tPageSize;
    return filteredTreatments.slice(start, start + tPageSize);
  }, [filteredTreatments, safePage, tPageSize]);

  const s = treatmentsData.stats || {};
  const kpiCards = [
    { key: "purchased", label: "Total Purchased Treatments", val: s.totalPurchased ?? 0, tone: "blue" },
    { key: "active", label: "Active Treatments", val: s.active ?? 0, tone: "green" },
    { key: "pending", label: "Payment Pending", val: s.paymentPending ?? 0, tone: "orange" },
    { key: "expiring", label: "Expiring Soon", val: s.expiringSoon ?? 0, tone: "orange" },
    { key: "completed", label: "Completed Treatments", val: s.completed ?? 0, tone: "green" },
    { key: "expired", label: "Expired Treatments", val: s.expired ?? 0, tone: "red" },
  ];

  return (
    <div className="pkg-dir-page">
      <div className="med-inv-header">
        <div>
          <h1>Treatment Packages</h1>
          <p>Manage package master, patient treatments and automatic session tracking.</p>
        </div>
        {isAdmin && tab === "master" && (
          <button type="button" className="med-add-btn" onClick={openAddPackage}>
            + Add Package
          </button>
        )}
      </div>

      {err && <p role="alert" className="error">{err}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}

      <section className="panel med-inv-panel">
        <div className="med-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "master"}
            className={"med-tab" + (tab === "master" ? " active" : "")}
            onClick={() => setTab("master")}
          >
            Package Master ({packages.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "treatments"}
            className={"med-tab" + (tab === "treatments" ? " active" : "")}
            onClick={() => setTab("treatments")}
          >
            Patient Treatments ({(treatmentsData.items || []).length})
          </button>
        </div>

        {tab === "master" ? (
          <div className="directory-table-wrap med-table-wrap">
            <table className="data-table med-inv-table">
              <thead>
                <tr>
                  <th>Package ID</th>
                  <th>Treatment Name</th>
                  <th>Amount</th>
                  <th>Duration</th>
                  <th>Included Visits</th>
                  <th>Included Medicines</th>
                  <th>Active Patients</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {packages.map((p) => (
                  <tr key={p._id} className={p.active === false ? "med-row-disabled" : ""}>
                    <td data-label="Package ID"><strong>{recordId(p, "PKG-")}</strong></td>
                    <td data-label="Treatment Name"><strong>{p.name}</strong></td>
                    <td data-label="Amount">{inr(p.pricePaise)}</td>
                    <td data-label="Duration">{p.durationDays} days</td>
                    <td data-label="Included Visits">{p.includedVisits || 5}</td>
                    <td data-label="Included Medicines">
                      {(p.includedMedicines || []).length
                        ? p.includedMedicines
                            .map((m) => `${m.medicine?.name || "Med"} × ${m.quantity}`)
                            .join(", ")
                        : "—"}
                    </td>
                    <td data-label="Active Patients">{p.activePatients ?? 0}</td>
                    <td data-label="Status">
                      <span className={"med-badge " + (p.active !== false ? "med-badge-green" : "med-badge-muted")}>
                        {p.active !== false ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td data-label="Actions">
                      <div className="patient-row-actions">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            setModalErr("");
                            setPkgModal({ type: "view", pkg: p });
                          }}
                        >
                          View Details
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => openEditPackage(p)}
                            >
                              Edit Package
                            </button>
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() => togglePackageActive(p)}
                            >
                              {p.active !== false ? "Deactivate" : "Activate"}
                            </button>
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() => deletePackage(p)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!packages.length && <p className="patient-table-empty">No treatment packages configured.</p>}
          </div>
        ) : (
          <>
            <div className="med-kpi-grid">
              {kpiCards.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={"med-kpi-card tone-" + c.tone + (tCardFilter === c.key ? " active" : "")}
                  onClick={() => {
                    setTCardFilter((old) => (old === c.key ? "all" : c.key));
                    setTPage(1);
                  }}
                >
                  <div className="med-kpi-top">
                    <span>{c.label}</span>
                  </div>
                  <strong>{c.val}</strong>
                </button>
              ))}
            </div>

            <div className="med-filter-bar">
              <input
                type="search"
                placeholder="Search patient, mobile, UHID, ID or treatment"
                value={tSearch}
                onChange={(e) => {
                  setTSearch(e.target.value);
                  setTPage(1);
                }}
              />
              <select value={tDoctor} onChange={(e) => { setTDoctor(e.target.value); setTPage(1); }}>
                <option value="all">All Doctors</option>
                {doctorOptions.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
              <select value={tPkg} onChange={(e) => { setTPkg(e.target.value); setTPage(1); }}>
                <option value="all">All Packages</option>
                {packages.map((p) => (
                  <option key={p._id} value={p._id}>{p.name}</option>
                ))}
              </select>
              <select value={tPayStatus} onChange={(e) => { setTPayStatus(e.target.value); setTPage(1); }}>
                <option value="all">All Payment Status</option>
                <option value="Paid">Paid</option>
                <option value="Partial">Partial</option>
                <option value="Unpaid">Unpaid</option>
                <option value="Unbilled">Unbilled</option>
              </select>
              <select value={tStatus} onChange={(e) => { setTStatus(e.target.value); setTPage(1); }}>
                <option value="all">All Treatment Status</option>
                <option value="Active">Active</option>
                <option value="Expiring Soon">Expiring Soon</option>
                <option value="Payment Pending">Payment Pending</option>
                <option value="Recommended">Recommended</option>
                <option value="Completed">Completed</option>
                <option value="Expired">Expired</option>
                <option value="Cancelled">Cancelled</option>
              </select>
              <input type="date" title="Activation From" value={tFrom} onChange={(e) => { setTFrom(e.target.value); setTPage(1); }} />
              <input type="date" title="Expiry To" value={tTo} onChange={(e) => { setTTo(e.target.value); setTPage(1); }} />
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setTCardFilter("all");
                  setTSearch("");
                  setTDoctor("all");
                  setTPkg("all");
                  setTPayStatus("all");
                  setTStatus("all");
                  setTFrom("");
                  setTTo("");
                  setTPage(1);
                }}
              >
                Reset
              </button>
              {canExport && (
                <>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => downloadFile("treatments/export?format=xlsx", "patient-treatments.xlsx")}
                  >
                    Export Excel
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => downloadFile("treatments/export?format=pdf", "patient-treatments.pdf")}
                  >
                    Export PDF
                  </button>
                </>
              )}
            </div>

            <div className="directory-table-wrap med-table-wrap">
              <table className="data-table med-inv-table">
                <thead>
                  <tr>
                    <th>Treatment ID</th>
                    <th>Patient Name</th>
                    <th>UHID</th>
                    <th>Treatment Name</th>
                    <th>Doctor</th>
                    <th>Purchase Date</th>
                    <th>Start Date</th>
                    <th>Valid Until</th>
                    <th>Remaining Days</th>
                    <th>Visits (Used/Rem/Total)</th>
                    <th>Amount</th>
                    <th>Payment</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedTreatments.map((it) => (
                    <tr key={it._id}>
                      <td data-label="Treatment ID"><strong>{it.treatmentId}</strong></td>
                      <td data-label="Patient Name"><strong>{it.patientName}</strong></td>
                      <td data-label="UHID">{it.uhid}</td>
                      <td data-label="Treatment Name">{it.treatmentName}</td>
                      <td data-label="Doctor">{it.doctorName}</td>
                      <td data-label="Purchase Date">{it.purchaseDate}</td>
                      <td data-label="Start Date">{it.startDate}</td>
                      <td data-label="Valid Until">{it.validUntil}</td>
                      <td data-label="Remaining Days">{it.remainingDays}</td>
                      <td data-label="Visits">{`${it.usedVisits} / ${it.remainingVisits} / ${it.totalVisits}`}</td>
                      <td data-label="Amount">{inr(it.amountPaise)}</td>
                      <td data-label="Payment">{it.paymentStatus}</td>
                      <td data-label="Status">
                        <span className={STATUS_BADGE[it.treatmentStatus] || "med-badge"}>
                          {it.treatmentStatus}
                        </span>
                      </td>
                      <td data-label="Actions">
                        <div className="patient-row-actions">
                          {it.kind === "enrollment" && (
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => openTreatmentDetail(it)}
                            >
                              View Details
                            </button>
                          )}
                          {it.kind === "recommended" && (
                            <>
                              {it.appointmentId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModalErr("");
                                    setQuickPay({
                                      mode: "cash",
                                      amount: ((it.amountPaise || 0) / 100).toFixed(2),
                                      consent: true,
                                    });
                                    setBillModal(it);
                                  }}
                                >
                                  Bill &amp; Activate
                                </button>
                              )}
                              {it.prescriptionId && (
                                <button
                                  type="button"
                                  className="secondary"
                                  onClick={async () => {
                                    try {
                                      setPreviewRx(await api("prescriptions/" + it.prescriptionId, token));
                                    } catch (e2) {
                                      setErr(e2.message);
                                    }
                                  }}
                                >
                                  View Rx
                                </button>
                              )}
                            </>
                          )}
                          {it.kind === "pending-bill" && it.billId && (
                            <button
                              type="button"
                              className="secondary"
                              onClick={async () => {
                                try {
                                  setPreviewBill(await api("bills/" + it.billId, token));
                                } catch (e2) {
                                  setErr(e2.message);
                                }
                              }}
                            >
                              View Bill
                            </button>
                          )}
                          {isAdmin && it.kind === "enrollment" && it.treatmentStatus !== "Cancelled" && (
                            <>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => {
                                  setModalErr("");
                                  setLifeForm({ reason: "", extraDays: "30", extraVisits: "5", refundInr: "0" });
                                  setLifecycleModal({ type: "renew", item: it });
                                }}
                              >
                                Renew
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => {
                                  setModalErr("");
                                  setLifeForm({ reason: "", extraDays: "30", extraVisits: "5", refundInr: "0" });
                                  setLifecycleModal({ type: "cancel", item: it });
                                }}
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pagedTreatments.length && (
                <p className="patient-table-empty">No patient treatments match the current filters.</p>
              )}
            </div>

            <div className="med-pagination">
              <div className="med-page-size">
                <span>Rows per page:</span>
                <select value={tPageSize} onChange={(e) => { setTPageSize(Number(e.target.value)); setTPage(1); }}>
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <small>{filteredTreatments.length} records</small>
              </div>
              <div className="med-page-btns">
                <button type="button" className="secondary" disabled={safePage <= 1} onClick={() => setTPage((p) => p - 1)}>
                  Previous
                </button>
                <span>Page {safePage} of {totalPages}</span>
                <button type="button" className="secondary" disabled={safePage >= totalPages} onClick={() => setTPage((p) => p + 1)}>
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {(pkgModal?.type === "add" || pkgModal?.type === "edit") && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label={pkgModal.type === "add" ? "Add Package" : "Edit Package"}>
          <div className="med-modal med-modal-wide">
            <div className="med-modal-head">
              <h2>{pkgModal.type === "add" ? "Add Treatment Package" : "Edit Treatment Package"}</h2>
              <button type="button" className="med-modal-close" onClick={() => setPkgModal(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <form className="med-modal-form" onSubmit={savePackage}>
                {modalErr && <p role="alert" className="error" style={{ gridColumn: "1/-1" }}>{modalErr}</p>}
                <label>Treatment Name<input name="name" required value={pkgForm.name} onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })} /></label>
                <label>Package Amount (INR)<input name="price" type="number" min="0" step=".01" required value={pkgForm.price} onChange={(e) => setPkgForm({ ...pkgForm, price: e.target.value })} /></label>
                <label>Duration in Days<input name="durationDays" type="number" min="1" step="1" required value={pkgForm.durationDays} onChange={(e) => setPkgForm({ ...pkgForm, durationDays: e.target.value })} /></label>
                <label>Included Visits<input name="includedVisits" type="number" min="1" step="1" required value={pkgForm.includedVisits} onChange={(e) => setPkgForm({ ...pkgForm, includedVisits: e.target.value })} /></label>
                <label>Included Services (comma separated)<input name="includedServices" value={pkgForm.includedServices} onChange={(e) => setPkgForm({ ...pkgForm, includedServices: e.target.value })} placeholder="Consultation, Dressing, Therapy" /></label>
                <label>Status<select name="active" value={String(pkgForm.active)} onChange={(e) => setPkgForm({ ...pkgForm, active: e.target.value === "true" })}><option value="true">Active</option><option value="false">Inactive</option></select></label>
                <label style={{ gridColumn: "1/-1" }}>Description<input name="description" value={pkgForm.description} onChange={(e) => setPkgForm({ ...pkgForm, description: e.target.value })} /></label>
                <PackageMedicineFields
                  rows={medicines}
                  value={pkgForm.includedMedicines}
                  onChange={(val) => setPkgForm({ ...pkgForm, includedMedicines: val })}
                />
                <div className="med-modal-actions">
                  <button type="button" className="secondary" onClick={() => setPkgModal(null)}>Cancel</button>
                  <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Package"}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {pkgModal?.type === "view" && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label="Package Details">
          <div className="med-modal">
            <div className="med-modal-head">
              <h2>{pkgModal.pkg.name} ({recordId(pkgModal.pkg, "PKG-")})</h2>
              <button type="button" className="med-modal-close" onClick={() => setPkgModal(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <div className="med-detail-grid">
                <div><small>Amount</small><strong>{inr(pkgModal.pkg.pricePaise)}</strong></div>
                <div><small>Duration</small><strong>{pkgModal.pkg.durationDays} days</strong></div>
                <div><small>Included Visits</small><strong>{pkgModal.pkg.includedVisits || 5}</strong></div>
                <div><small>Active Patients</small><strong>{pkgModal.pkg.activePatients ?? 0}</strong></div>
                <div style={{ gridColumn: "1/-1" }}><small>Included Services</small><strong>{(pkgModal.pkg.includedServices || []).join(", ") || "—"}</strong></div>
                <div style={{ gridColumn: "1/-1" }}><small>Description</small><strong>{pkgModal.pkg.description || "—"}</strong></div>
              </div>
              <div className="med-modal-actions">
                <button type="button" className="secondary" onClick={() => setPkgModal(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {detail && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label="Treatment Details">
          <div className="med-modal med-modal-wide">
            <div className="med-modal-head">
              <h2>{detail.treatmentId} · {detail.treatmentName}</h2>
              <button type="button" className="med-modal-close" onClick={() => setDetail(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <div className="med-detail-grid">
                <div><small>Patient</small><strong>{detail.patient?.name} ({detail.patient?.uhid})</strong></div>
                <div><small>Age / Mobile</small><strong>{detail.patient?.age} yrs · {detail.patient?.mobile}</strong></div>
                <div><small>Doctor</small><strong>{detail.doctorName}</strong></div>
                <div><small>Status</small><span className={STATUS_BADGE[detail.status] || "med-badge"}>{detail.status}</span></div>
                <div><small>Validity</small><strong>{detail.startDate} to {detail.endDate} ({detail.remainingDays}d left)</strong></div>
                <div><small>Bill &amp; Payment</small><strong>{detail.payment.billNumber} · Paid {inr(detail.payment.receivedPaise)} / {inr(detail.payment.treatmentAmountPaise)}</strong></div>
              </div>

              <div className="history-block">
                <h4>Visit Progress ({detail.progress.usedVisits}/{detail.progress.totalVisits} sessions · {detail.progress.percentCompleted}%)</h4>
                <div style={{ height: 10, background: "#E2E8F0", borderRadius: 999, overflow: "hidden" }}>
                  <div style={{ width: detail.progress.percentCompleted + "%", height: "100%", background: "#0891B2" }} />
                </div>
              </div>

              <div className="history-block">
                <h4>Included Medicines ({detail.medicines.length})</h4>
                {detail.medicines.length ? (
                  <table className="data-table">
                    <thead><tr><th>Medicine</th><th>Included</th><th>Dispensed</th><th>Remaining</th></tr></thead>
                    <tbody>
                      {detail.medicines.map((m, i) => (
                        <tr key={i}>
                          <td>{m.name} {m.strength}</td>
                          <td>{m.includedQty}</td>
                          <td>{m.dispensedQty}</td>
                          <td><strong>{m.remainingQty}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p>No included medicines.</p>}
              </div>

              <div className="history-block">
                <h4>Treatment Session History ({detail.sessions.length})</h4>
                {detail.sessions.length ? (
                  <table className="data-table">
                    <thead><tr><th>Session</th><th>Date</th><th>APT</th><th>Doctor</th><th>Rx</th><th>Notes</th></tr></thead>
                    <tbody>
                      {detail.sessions.map((sRow) => (
                        <tr key={sRow.sessionNumber}>
                          <td>#{sRow.sessionNumber}</td>
                          <td>{sRow.visitDate}</td>
                          <td>{sRow.appointmentId}</td>
                          <td>{sRow.doctorName}</td>
                          <td>{sRow.prescriptionRef}</td>
                          <td>{sRow.notes || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p>No sessions recorded yet.</p>}
              </div>

              <div className="med-modal-actions" style={{ flexWrap: "wrap" }}>
                {detail.payment.billId && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={async () => {
                      try {
                        setPreviewBill(await api("bills/" + detail.payment.billId, token));
                      } catch (e2) {
                        setErr(e2.message);
                      }
                    }}
                  >
                    View / Print Treatment Bill
                  </button>
                )}
                {detail.sessions[0]?.prescriptionId && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={async () => {
                      try {
                        setPreviewRx(await api("prescriptions/" + detail.sessions[0].prescriptionId, token));
                      } catch (e2) {
                        setErr(e2.message);
                      }
                    }}
                  >
                    View / Print A4 Prescription
                  </button>
                )}
                <button type="button" className="secondary" onClick={() => setDetail(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {lifecycleModal && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label={lifecycleModal.type === "renew" ? "Renew Treatment" : "Cancel Treatment"}>
          <div className="med-modal">
            <div className="med-modal-head">
              <h2>{lifecycleModal.type === "renew" ? "Renew Treatment" : "Cancel Treatment"} — {lifecycleModal.item.treatmentId}</h2>
              <button type="button" className="med-modal-close" onClick={() => setLifecycleModal(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <form className="med-modal-form" onSubmit={submitLifecycle}>
                {modalErr && <p role="alert" className="error" style={{ gridColumn: "1/-1" }}>{modalErr}</p>}
                {lifecycleModal.type === "renew" ? (
                  <>
                    <label>Extra Days<input type="number" min="1" max="365" required value={lifeForm.extraDays} onChange={(e) => setLifeForm({ ...lifeForm, extraDays: e.target.value })} /></label>
                    <label>Extra Visits<input type="number" min="0" max="100" required value={lifeForm.extraVisits} onChange={(e) => setLifeForm({ ...lifeForm, extraVisits: e.target.value })} /></label>
                  </>
                ) : (
                  <label style={{ gridColumn: "1/-1" }}>Refund Amount (INR)<input type="number" min="0" step=".01" value={lifeForm.refundInr} onChange={(e) => setLifeForm({ ...lifeForm, refundInr: e.target.value })} /></label>
                )}
                <label style={{ gridColumn: "1/-1" }}>Mandatory Audit Reason<input minLength={3} required value={lifeForm.reason} onChange={(e) => setLifeForm({ ...lifeForm, reason: e.target.value })} /></label>
                <div className="med-modal-actions">
                  <button type="button" className="secondary" onClick={() => setLifecycleModal(null)}>Cancel</button>
                  <button type="submit" disabled={busy}>{busy ? "Saving…" : "Confirm"}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {billModal && (
        <div className="med-modal-backdrop" role="dialog" aria-modal="true" aria-label="Bill & Activate Treatment">
          <div className="med-modal">
            <div className="med-modal-head">
              <h2>Bill &amp; Activate — {billModal.treatmentName}</h2>
              <button type="button" className="med-modal-close" onClick={() => setBillModal(null)}>×</button>
            </div>
            <div className="med-modal-body">
              <form className="med-modal-form" onSubmit={submitQuickBill}>
                {modalErr && <p role="alert" className="error" style={{ gridColumn: "1/-1" }}>{modalErr}</p>}
                <div className="med-preview-box">
                  <div><small>Patient</small><strong>{billModal.patientName} ({billModal.uhid})</strong></div>
                  <div><small>Treatment Amount</small><strong>{inr(billModal.amountPaise)}</strong></div>
                </div>
                <label>Payment Amount (INR)<input type="number" min="0" step=".01" max={(billModal.amountPaise || 0) / 100} required value={quickPay.amount} onChange={(e) => setQuickPay({ ...quickPay, amount: e.target.value })} /></label>
                <label>Payment Mode<select value={quickPay.mode} onChange={(e) => setQuickPay({ ...quickPay, mode: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></label>
                <label style={{ gridColumn: "1/-1", display: "flex", alignItems: "center", gap: 8 }}>
                  <input type="checkbox" checked={quickPay.consent} onChange={(e) => setQuickPay({ ...quickPay, consent: e.target.checked })} style={{ width: "auto", minHeight: "auto" }} />
                  Patient consent confirmed (auto-activates upon full payment)
                </label>
                <div className="med-modal-actions">
                  <button type="button" className="secondary" onClick={() => setBillModal(null)}>Cancel</button>
                  <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save Bill & Activate"}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {previewRx && (
        <PrescriptionPreview
          prescription={previewRx}
          site={site}
          onClose={() => setPreviewRx(null)}
        />
      )}
      {previewBill && (
        <Receipt
          bill={previewBill}
          onClose={() => setPreviewBill(null)}
          onDownload={(b) => downloadFile("bills/" + b._id + "/pdf", (b.documentNumber || b._id) + ".pdf")}
        />
      )}
    </div>
  );
}
