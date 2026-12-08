import React, { useState } from "react";
import { recordId } from "./recordId.js";
import { billReference } from "./billReference.js";
import { SlotPicker } from "./Scheduling.jsx";
import Receipt from "./Receipt.jsx";
import PrescriptionPreview from "./PrescriptionPreview.jsx";

const inr = (n) => "₹" + ((n || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sumPayments = (b) => (b?.payments || []).reduce((s, p) => s + (p.amountPaise || 0), 0);
const fmtDate = (d) => d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—";
const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function enrollmentStatus(e) {
  if (e.status === "cancelled") return { label: "Cancelled", cls: "status-cancelled" };
  const used = e.visits?.length || 0;
  if (e.status === "completed" || used >= e.visitLimit) return { label: "Completed", cls: "status-confirmed" };
  const today = todayIST();
  if (e.endDate < today) return { label: "Expired", cls: "status-cancelled" };
  const daysLeft = Math.ceil((Date.parse(e.endDate + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
  if (daysLeft <= 7) return { label: "Expiring Soon (" + daysLeft + "d)", cls: "status-requested" };
  return { label: "Active", cls: "status-confirmed" };
}

export default function PatientProfile({
  history,
  doctors,
  role,
  token,
  api,
  busy,
  onClose,
  onDownloadReport,
  onBookVisit,
  onReload,
}) {
  const [tab, setTab] = useState("overview");
  const [printBill, setPrintBill] = useState(null);
  const [previewRx, setPreviewRx] = useState(null);
  const [actionErr, setActionErr] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [adminAction, setAdminAction] = useState(null); // { id, type: 'renew'|'cancel' }

  const { patient, appointments = [], prescriptions = [], bills = [], enrollments = [], dispenses = [] } = history;
  const isAdmin = ["admin", "doctor"].includes(role);

  const activeTreatments = enrollments.filter((e) => {
    const st = enrollmentStatus(e).label;
    return st === "Active" || st.startsWith("Expiring Soon");
  });
  const completedTreatments = enrollments.filter((e) => {
    const st = enrollmentStatus(e).label;
    return st === "Completed" || st === "Expired" || st === "Cancelled";
  });

  const totalBilled = bills.reduce((s, b) => s + (b.amountPaise || 0), 0);
  const totalPaid = bills.reduce((s, b) => s + sumPayments(b), 0);
  const totalDue = Math.max(0, totalBilled - totalPaid);

  const openBill = async (billId) => {
    setActionErr("");
    try {
      setPrintBill(await api("bills/" + billId, token));
    } catch (e) {
      setActionErr(e.message);
    }
  };

  const downloadBillPdf = async (b) => {
    setActionErr("");
    try {
      const r = await fetch("/api/bills/" + b._id + "/pdf", { headers: { Authorization: "Bearer " + token } });
      if (!r.ok) throw Error("PDF download failed");
      const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
      a.href = url;
      a.download = (b.documentNumber || b._id) + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setActionErr(e.message);
    }
  };

  const runAdminLifecycle = async (e) => {
    e.preventDefault();
    if (actionBusy || !adminAction) return;
    const b = Object.fromEntries(new FormData(e.currentTarget));
    setActionBusy(true);
    setActionErr("");
    setActionMsg("");
    try {
      if (adminAction.type === "renew") {
        await api("enrollments/" + adminAction.id + "/renew", token, {
          reason: b.reason,
          extraDays: Number(b.extraDays),
          extraVisits: Number(b.extraVisits || 0),
        });
        setActionMsg("Treatment renewed and audit logged.");
      } else {
        await api("enrollments/" + adminAction.id + "/cancel", token, {
          reason: b.reason,
          refundPaise: Math.round(Number(b.refundInr || 0) * 100),
        });
        setActionMsg("Treatment cancelled and audit logged.");
      }
      setAdminAction(null);
      await onReload();
    } catch (err) {
      setActionErr(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const tabs = [
    ["overview", "Overview"],
    ["visits", `Visit History (${appointments.length})`],
    ["prescriptions", `Prescriptions (${prescriptions.length})`],
    ["active", `Active Treatments (${activeTreatments.length})`],
    ["completed", `Completed Treatments (${completedTreatments.length})`],
    ["billing", `Billing & Payments (${bills.length})`],
    ["medicines", `Medicine History (${dispenses.length})`],
  ];

  const renderTreatmentCard = (e) => {
    const st = enrollmentStatus(e);
    const used = e.visits?.length || 0;
    const rem = Math.max(0, e.visitLimit - used);
    const pct = Math.min(100, Math.round((used / Math.max(1, e.visitLimit)) * 100));
    const billObj = e.bill;
    const billId = billObj?._id || billObj;
    return (
      <div className="treatment-card" key={e._id}>
        <div className="treatment-card-head">
          <div>
            <strong>{recordId(e, "ENR-")} · {e.packageName}</strong>
            <small>Amount Paid: {inr(e.amountPaidPaise ?? billObj?.amountPaise ?? 0)} · {e.startDate} to {e.endDate}</small>
          </div>
          <span className={"status-chip " + st.cls}>{st.label}</span>
        </div>
        <div className="treatment-progress-wrap">
          <div className="treatment-progress-labels">
            <span>Completed: {used} / {e.visitLimit} visits</span>
            <strong>{rem} visits remaining</strong>
          </div>
          <div className="treatment-progress-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: pct + "%" }} />
          </div>
        </div>
        {e.medicineAllowances?.length > 0 && (
          <div className="treatment-meds">
            <small>Included Medicines</small>
            {e.medicineAllowances.map((m) => (
              <div key={m._id || m.medicine?._id} className="treatment-med-row">
                <span>{m.medicine?.name || "Medicine"} ({m.medicine?.batch || ""})</span>
                <span>{m.used}/{m.quantity} used · <strong>{Math.max(0, m.quantity - m.used)} remaining</strong></span>
              </div>
            ))}
          </div>
        )}
        {e.cancelReason && <p className="treatment-note">Reason: {e.cancelReason}{e.refundedPaise ? ` · Refund: ${inr(e.refundedPaise)}` : ""}</p>}
        <div className="patient-row-actions">
          {billId && (
            <button type="button" className="secondary" onClick={() => openBill(billId)}>View / Print Bill</button>
          )}
          {isAdmin && st.label !== "Cancelled" && (
            <button type="button" className="secondary" onClick={() => setAdminAction({ id: e._id, type: "renew", name: e.packageName })}>Renew</button>
          )}
          {isAdmin && st.label !== "Cancelled" && st.label !== "Completed" && (
            <button type="button" className="secondary" onClick={() => setAdminAction({ id: e._id, type: "cancel", name: e.packageName })}>Cancel / Refund</button>
          )}
        </div>
      </div>
    );
  };

  return (
    <article className="patient-history-card">
      <div className="section-heading">
        <div>
          <h3>{patient.name}</h3>
          <p>{recordId(patient, "UHID-")} · Registered {fmtDate(patient.createdAt)}</p>
        </div>
        <div className="patient-row-actions">
          <button type="button" disabled={busy} onClick={() => onDownloadReport(patient, "pdf")}>Download PDF</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => onDownloadReport(patient, "xlsx")}>Export Excel</button>
          <button type="button" className="secondary" onClick={onClose}>Close Profile</button>
        </div>
      </div>

      <div className="patient-profile-tabs" role="tablist" aria-label="Patient profile sections">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "profile-tab active" : "profile-tab"}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {actionErr && <p role="alert" className="error">{actionErr}</p>}
      {actionMsg && <p role="status" className="notice">{actionMsg}</p>}

      {adminAction && (
        <form className="history-block" onSubmit={runAdminLifecycle}>
          <h4>{adminAction.type === "renew" ? "Renew Treatment" : "Cancel / Refund Treatment"} — {adminAction.name}</h4>
          {adminAction.type === "renew" ? (
            <>
              <label>Extra days<input name="extraDays" type="number" min="1" max="365" defaultValue="15" required /></label>
              <label>Extra visits<input name="extraVisits" type="number" min="0" max="100" defaultValue="2" required /></label>
            </>
          ) : (
            <label>Refund amount (INR)<input name="refundInr" type="number" min="0" step=".01" defaultValue="0" /></label>
          )}
          <label>Mandatory audit reason<input name="reason" minLength={3} maxLength={500} required placeholder="Reason for renewal/cancellation" /></label>
          <div className="patient-row-actions">
            <button disabled={actionBusy}>Confirm</button>
            <button type="button" className="secondary" onClick={() => setAdminAction(null)}>Cancel</button>
          </div>
        </form>
      )}

      {tab === "overview" && (
        <>
          <div className="patient-detail-grid">
            <div><small>UHID</small><strong>{recordId(patient, "UHID-")}</strong></div>
            <div><small>Age</small><strong>{patient.age} yrs</strong></div>
            <div><small>Mobile</small><strong>{patient.mobile}</strong></div>
            <div><small>Address</small><strong>{patient.address || "—"}</strong></div>
            <div><small>Total Visits</small><strong>{appointments.length}</strong></div>
            <div><small>Active Treatments</small><strong>{activeTreatments.length}</strong></div>
            <div><small>Total Paid</small><strong>{inr(totalPaid)}</strong></div>
            <div><small>Outstanding Due</small><strong>{inr(totalDue)}</strong></div>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); onBookVisit(e.currentTarget); }}>
            <h3>New Visit / Book Return Appointment</h3>
            <label>Doctor<select required name="doctor"><option value="">Select Doctor</option>{doctors.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}</select></label>
            <label>Visit date<input required name="date" type="date" /></label>
            <SlotPicker api={api} token={token} />
            <button disabled={busy}>Book return visit</button>
          </form>
        </>
      )}

      {tab === "visits" && (
        <div className="history-block">
          <h4>Visit History ({appointments.length})</h4>
          {appointments.length ? (
            <div className="directory-table-wrap">
              <table className="data-table">
                <thead><tr><th>Ref</th><th>Date</th><th>Time</th><th>Token</th><th>Doctor</th><th>Fee</th><th>Status</th></tr></thead>
                <tbody>
                  {appointments.map((a) => (
                    <tr key={a._id}>
                      <td data-label="Ref"><strong>{recordId(a, "APT-")}</strong></td>
                      <td data-label="Date">{a.date}</td>
                      <td data-label="Time">{a.slot ? a.slot + (a.slotEnd ? "–" + a.slotEnd : "") : "Walk-in"}</td>
                      <td data-label="Token">{a.token ? "Token " + String(a.token).padStart(3, "0") : "—"}</td>
                      <td data-label="Doctor">{a.doctor?.name || "—"}</td>
                      <td data-label="Fee">{inr(a.feePaise)}</td>
                      <td data-label="Status"><span className={"status-chip status-" + a.status}>{a.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p>No visits recorded.</p>}
        </div>
      )}

      {tab === "prescriptions" && (
        <div className="history-block">
          <h4>Prescriptions ({prescriptions.length})</h4>
          {prescriptions.length ? (
            <div className="directory-table-wrap">
              <table className="data-table">
                <thead><tr><th>Ref</th><th>Diagnoses</th><th>Vitals &amp; Complaints</th><th>Medicines</th><th>Packages</th><th>Advice &amp; Follow-up</th><th>Actions</th></tr></thead>
                <tbody>
                  {prescriptions.map((p) => {
                    const pkgs = (p.packageSelections?.length ? p.packageSelections.map((x) => x.name) : p.package ? [p.package.name] : []).filter(Boolean);
                    const vitStr = [p.vitals?.bp && "BP " + p.vitals.bp, p.vitals?.pulse && "Pulse " + p.vitals.pulse, p.vitals?.temp && "Temp " + p.vitals.temp, p.vitals?.spo2 && "SpO2 " + p.vitals.spo2].filter(Boolean).join(", ");
                    const advStr = [p.clinical?.advice, p.clinical?.followUp, p.clinical?.nextVisitDate && "Next: " + p.clinical.nextVisitDate].filter(Boolean).join(" · ");
                    return (
                      <tr key={p._id}>
                        <td data-label="Ref"><strong>{recordId(p, "RX-")}</strong></td>
                        <td data-label="Diagnoses">{(p.diagnoses || []).map((d) => d.name).join(", ")}</td>
                        <td data-label="Vitals & Complaints">{[vitStr, p.clinical?.chiefComplaints, p.notes].filter(Boolean).join(" — ") || "—"}</td>
                        <td data-label="Medicines">{p.medicines?.length ? p.medicines.map((m) => (m.medicine?.name || "Medicine") + " × " + m.quantity + (m.dosage ? " (" + m.dosage + ")" : "") + " — " + m.instructions).join("; ") : "—"}</td>
                        <td data-label="Packages">{pkgs.length ? pkgs.join(", ") : "—"}</td>
                        <td data-label="Advice & Follow-up">{advStr || "—"}</td>
                        <td data-label="Actions">
                          <button type="button" className="secondary" onClick={async () => { try { setPreviewRx(await api("prescriptions/" + p._id, token)); } catch (e) { setActionErr(e.message); } }}>
                            View / Print A4
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p>No prescriptions recorded.</p>}
        </div>
      )}

      {tab === "active" && (
        <div className="history-block">
          <h4>Active Treatments ({activeTreatments.length})</h4>
          {activeTreatments.length ? activeTreatments.map(renderTreatmentCard) : <p>No active treatment packages.</p>}
        </div>
      )}

      {tab === "completed" && (
        <div className="history-block">
          <h4>Completed / Past Treatments ({completedTreatments.length})</h4>
          {completedTreatments.length ? completedTreatments.map(renderTreatmentCard) : <p>No completed, expired, or cancelled treatments.</p>}
        </div>
      )}

      {tab === "billing" && (
        <div className="history-block">
          <h4>Billing &amp; Payments ({bills.length})</h4>
          {bills.length ? (
            <div className="directory-table-wrap">
              <table className="data-table">
                <thead><tr><th>Bill</th><th>Document No</th><th>Description</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {bills.map((b) => {
                    const paid = sumPayments(b), due = Math.max(0, b.amountPaise - paid);
                    return (
                      <tr key={b._id}>
                        <td data-label="Bill"><strong>Bill {billReference(b)}</strong></td>
                        <td data-label="Document No">{b.documentNumber || "—"}</td>
                        <td data-label="Description">{b.description}</td>
                        <td data-label="Total">{inr(b.amountPaise)}</td>
                        <td data-label="Paid">{inr(paid)}</td>
                        <td data-label="Due">{inr(due)}</td>
                        <td data-label="Status"><span className={"status-chip " + (due === 0 ? "status-confirmed" : "status-requested")}>{due === 0 ? "Paid" : paid ? "Partial" : "Unpaid"}</span></td>
                        <td data-label="Action"><button type="button" className="secondary" onClick={() => openBill(b._id)}>View / Print</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p>No billing records.</p>}
        </div>
      )}

      {tab === "medicines" && (
        <div className="history-block">
          <h4>Medicine History ({dispenses.length})</h4>
          {dispenses.length ? (
            <div className="directory-table-wrap">
              <table className="data-table">
                <thead><tr><th>Date</th><th>Medicine</th><th>Batch</th><th>Qty</th><th>Coverage</th></tr></thead>
                <tbody>
                  {dispenses.map((d) => (
                    <tr key={d._id}>
                      <td data-label="Date">{fmtDate(d.createdAt)}</td>
                      <td data-label="Medicine"><strong>{d.medicine?.name || "—"}</strong></td>
                      <td data-label="Batch">{d.medicine?.batch || "—"}</td>
                      <td data-label="Qty">{d.quantity}</td>
                      <td data-label="Coverage">{d.enrollment ? d.enrollment.packageName + " (Included)" : "Separately billed"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p>No medicines dispensed yet.</p>}
        </div>
      )}

      {printBill && <Receipt bill={printBill} patient={patient} onClose={() => setPrintBill(null)} onDownload={downloadBillPdf} />}
      {previewRx && (
        <PrescriptionPreview
          prescription={previewRx}
          onClose={() => setPreviewRx(null)}
          onDownloadPdf={async (rxId) => {
            const r = await fetch("/api/prescriptions/" + rxId + "/pdf?size=A4", { headers: { Authorization: "Bearer " + token } });
            if (!r.ok) return;
            const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
            a.href = url;
            a.download = "Prescription-" + recordId(previewRx, "RX-") + "-" + recordId(patient, "UHID-") + ".pdf";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        />
      )}
    </article>
  );
}
