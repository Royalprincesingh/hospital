import React, { useEffect, useMemo, useState } from "react";

const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : "—";

export default function MedicineDispensing({ session, api }) {
  const token = session.token;
  const [queue, setQueue] = useState([]);
  const [tab, setTab] = useState("Pending"); // Pending | Partial | Completed
  const [query, setQuery] = useState("");
  const [activeRx, setActiveRx] = useState(null);
  const [options, setOptions] = useState({ enrollments: [], issued: [] });
  const [qtyMap, setQtyMap] = useState({});
  const [enrMap, setEnrMap] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [modalErr, setModalErr] = useState("");
  const [notice, setNotice] = useState("");

  const loadQueue = async () => {
    try {
      const data = await api("dispensing-queue", token);
      setQueue(data);
      return data;
    } catch (e) {
      setErr(e.message);
      return [];
    }
  };

  useEffect(() => {
    loadQueue();
  }, [token]);

  const openModal = async (rx) => {
    setModalErr("");
    setActiveRx(rx);
    const nextQty = {};
    for (const line of rx.lines || []) {
      const medId = line.medicine?._id || line.medicine;
      nextQty[medId] = String(
        Math.max(1, Math.min(line.remainingQty, line.medicine?.stock ?? line.remainingQty)),
      );
    }
    setQtyMap(nextQty);
    try {
      const opts = await api("dispensing-options/" + rx._id, token);
      setOptions(opts);
    } catch (e) {
      setModalErr(e.message);
    }
  };

  const handleDispenseLine = async (line) => {
    if (busy || !activeRx) return;
    const medId = line.medicine?._id || line.medicine;
    const qtyNum = Number(qtyMap[medId]);
    if (!Number.isInteger(qtyNum) || qtyNum < 1) {
      setModalErr("Quantity to dispense must be a positive whole number.");
      return;
    }
    if (qtyNum > line.remainingQty) {
      setModalErr("Quantity exceeds remaining prescribed quantity.");
      return;
    }
    if (qtyNum > (line.medicine?.stock ?? 0)) {
      setModalErr("Quantity exceeds available batch stock.");
      return;
    }
    setBusy(true);
    setModalErr("");
    setNotice("");
    try {
      await api("dispense", token, {
        prescription: activeRx._id,
        medicine: medId,
        quantity: qtyNum,
        enrollment: enrMap[medId] || undefined,
      });
      setNotice("Dispensed " + qtyNum + " units of " + (line.medicine?.name || "medicine") + ".");
      const updated = await loadQueue();
      const refreshed = updated.find((x) => x._id === activeRx._id);
      if (refreshed) {
        setActiveRx(refreshed);
        const opts = await api("dispensing-options/" + refreshed._id, token);
        setOptions(opts);
      } else {
        setActiveRx(null);
      }
    } catch (e) {
      setModalErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return queue.filter((rx) => {
      if (rx.dispensingStatus !== tab) return false;
      if (!q) return true;
      return [rx.prescriptionId, rx.patientName, rx.uhid, rx.doctorName]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [queue, tab, query]);

  const counts = useMemo(
    () => ({
      Pending: queue.filter((x) => x.dispensingStatus === "Pending").length,
      Partial: queue.filter((x) => x.dispensingStatus === "Partial").length,
      Completed: queue.filter((x) => x.dispensingStatus === "Completed").length,
    }),
    [queue],
  );

  return (
    <div className="disp-dir-page">
      <div className="med-inv-header">
        <div>
          <h1>Medicine Dispensing</h1>
          <p>Dispense prescribed medicines, verify batches and update stock.</p>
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

      <section className="panel med-inv-panel">
        <div className="med-tabs" role="tablist" aria-label="Dispensing status tabs">
          {[
            ["Pending", "Pending Dispensing"],
            ["Partial", "Partially Dispensed"],
            ["Completed", "Completed Dispensing"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={"med-tab" + (tab === id ? " active" : "")}
              onClick={() => setTab(id)}
            >
              {label} ({counts[id]})
            </button>
          ))}
        </div>

        <div className="med-filter-bar">
          <input
            type="search"
            aria-label="Search dispensing queue"
            placeholder="Search by RX ID, patient name, UHID or doctor"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="directory-table-wrap med-table-wrap">
          <table className="data-table med-inv-table">
            <thead>
              <tr>
                <th>Prescription ID</th>
                <th>Patient Name</th>
                <th>UHID</th>
                <th>Doctor</th>
                <th>Prescription Date</th>
                <th>Total Medicines</th>
                <th>Pending Medicines</th>
                <th>Dispensing Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((rx) => (
                <tr key={rx._id}>
                  <td data-label="Prescription ID">
                    <strong>{rx.prescriptionId}</strong>
                  </td>
                  <td data-label="Patient Name">
                    <strong>{rx.patientName}</strong>
                  </td>
                  <td data-label="UHID">{rx.uhid}</td>
                  <td data-label="Doctor">{rx.doctorName}</td>
                  <td data-label="Prescription Date">{rx.prescriptionDate}</td>
                  <td data-label="Total Medicines">{rx.totalMedicines}</td>
                  <td data-label="Pending Medicines">{rx.pendingMedicines}</td>
                  <td data-label="Dispensing Status">
                    <span
                      className={
                        "med-badge " +
                        (rx.dispensingStatus === "Completed"
                          ? "med-badge-green"
                          : rx.dispensingStatus === "Partial"
                            ? "med-badge-orange"
                            : "med-badge-red")
                      }
                    >
                      {rx.dispensingStatus}
                    </span>
                  </td>
                  <td data-label="Actions">
                    <button
                      type="button"
                      className={rx.dispensingStatus === "Completed" ? "secondary" : ""}
                      onClick={() => openModal(rx)}
                    >
                      {rx.dispensingStatus === "Completed"
                        ? "View Details"
                        : "Dispense Medicines"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <p className="patient-table-empty">
              No prescriptions in {tab.toLowerCase()} dispensing.
            </p>
          )}
        </div>
      </section>

      {activeRx && (
        <div
          className="med-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Dispense Medicines"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setActiveRx(null);
          }}
        >
          <div className="med-modal med-modal-wide">
            <div className="med-modal-head">
              <h2>
                Dispense Medicines — {activeRx.prescriptionId} ({activeRx.patientName} ·{" "}
                {activeRx.uhid})
              </h2>
              <button
                type="button"
                className="med-modal-close"
                aria-label="Close modal"
                onClick={() => setActiveRx(null)}
              >
                ×
              </button>
            </div>
            <div className="med-modal-body">
              {modalErr && (
                <p role="alert" className="error">
                  {modalErr}
                </p>
              )}
              <div className="directory-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Medicine</th>
                      <th>Batch / Expiry</th>
                      <th>Prescribed</th>
                      <th>Dispensed</th>
                      <th>Remaining</th>
                      <th>Available Stock</th>
                      <th>Package Allowance</th>
                      <th>Qty to Dispense</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeRx.lines || []).map((line) => {
                      const med = line.medicine || {};
                      const medId = String(med._id || line.medicine);
                      const isExpired = med.expiry && new Date(med.expiry) <= new Date();
                      const eligiblePackages = (options.enrollments || []).filter((e) =>
                        (e.medicineAllowances || []).some(
                          (m) =>
                            String(m.medicine) === medId &&
                            m.quantity - m.used >= Number(qtyMap[medId] || 1),
                        ),
                      );
                      return (
                        <tr key={line._id || medId}>
                          <td data-label="Medicine">
                            <strong>{med.name || "—"}</strong>
                            {med.strength && <small style={{ display: "block" }}>{med.strength}</small>}
                          </td>
                          <td data-label="Batch / Expiry">
                            {med.batch || "—"}
                            <small style={{ display: "block", color: isExpired ? "#DC2626" : "#64748B" }}>
                              Exp: {fmtDate(med.expiry)} {isExpired ? "(Expired)" : ""}
                            </small>
                          </td>
                          <td data-label="Prescribed">{line.prescribedQty}</td>
                          <td data-label="Dispensed">{line.dispensedQty}</td>
                          <td data-label="Remaining">
                            <strong>{line.remainingQty}</strong>
                          </td>
                          <td data-label="Available Stock">
                            <strong>{med.stock ?? 0}</strong> {med.unit || "Units"}
                          </td>
                          <td data-label="Package Allowance">
                            {line.remainingQty > 0 ? (
                              <select
                                aria-label="Package allowance"
                                value={enrMap[medId] || ""}
                                onChange={(e) =>
                                  setEnrMap((m) => ({ ...m, [medId]: e.target.value }))
                                }
                              >
                                <option value="">No package coverage</option>
                                {eligiblePackages.map((e) => {
                                  const al = e.medicineAllowances.find(
                                    (x) => String(x.medicine) === medId,
                                  );
                                  return (
                                    <option key={e._id} value={e._id}>
                                      {e.packageName} ({al.quantity - al.used} left)
                                    </option>
                                  );
                                })}
                              </select>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td data-label="Qty to Dispense">
                            {line.remainingQty > 0 ? (
                              <input
                                type="number"
                                min="1"
                                max={Math.min(line.remainingQty, med.stock ?? 0)}
                                style={{ width: 84 }}
                                value={qtyMap[medId] ?? "1"}
                                onChange={(e) =>
                                  setQtyMap((m) => ({ ...m, [medId]: e.target.value }))
                                }
                              />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td data-label="Action">
                            {line.remainingQty > 0 ? (
                              <button
                                type="button"
                                disabled={busy || isExpired || (med.stock ?? 0) < 1}
                                onClick={() => handleDispenseLine(line)}
                              >
                                Confirm Dispense
                              </button>
                            ) : (
                              <span className="med-badge med-badge-green">Dispensed</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="med-modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setActiveRx(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
