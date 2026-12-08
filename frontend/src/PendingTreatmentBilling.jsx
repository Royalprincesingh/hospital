import React, { useMemo, useState } from "react";
import { recordId } from "./recordId.js";
import Receipt from "./Receipt.jsx";

const inr = (n) =>
  "₹" +
  ((n || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function PendingTreatmentBilling({
  session,
  api,
  billableAppointments,
  onBilled,
}) {
  const role = session.user.role;
  const token = session.token;
  const canDiscount = ["admin", "doctor", "accountant"].includes(role);

  const [selectedVisitId, setSelectedVisitId] = useState(null);
  const [itemMap, setItemMap] = useState({}); // { packageId: { checked, qty } }
  const [discountInr, setDiscountInr] = useState("0");
  const [consentConfirmed, setConsentConfirmed] = useState(true);
  const [pay, setPay] = useState({ cash: "0", upi: "0", card: "0" });
  const [printBill, setPrintBill] = useState(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const pendingVisits = useMemo(
    () =>
      (billableAppointments || [])
        .map((a) => ({
          ...a,
          unbilledPackages: (a.recommendedPackages || []).filter((p) => !p.billed),
        }))
        .filter((a) => a.unbilledPackages.length > 0),
    [billableAppointments],
  );

  const activeVisit = pendingVisits.find((v) => v._id === selectedVisitId) || null;

  const startBilling = (v) => {
    setErr("");
    setNotice("");
    setSelectedVisitId(v._id);
    const map = {};
    let total = 0;
    for (const p of v.unbilledPackages) {
      map[p.packageId] = { checked: true, qty: 1 };
      total += p.pricePaise;
    }
    setItemMap(map);
    setDiscountInr("0");
    setConsentConfirmed(true);
    setPay({ cash: (total / 100).toFixed(2), upi: "0", card: "0" });
  };

  const selectedItems = useMemo(() => {
    if (!activeVisit) return [];
    return activeVisit.unbilledPackages
      .filter((p) => itemMap[p.packageId]?.checked)
      .map((p) => {
        const q = Math.max(1, Number(itemMap[p.packageId]?.qty) || 1);
        return {
          ...p,
          quantity: q,
          amountPaise: p.pricePaise * q,
        };
      });
  }, [activeVisit, itemMap]);

  const grossPaise = selectedItems.reduce((n, x) => n + x.amountPaise, 0);
  const discountPaise = canDiscount
    ? Math.min(grossPaise, Math.round(Number(discountInr || 0) * 100))
    : 0;
  const netPaise = Math.max(0, grossPaise - discountPaise);

  const fillMode = (mode) => {
    if (mode === "split") {
      const half = Math.floor(netPaise / 2);
      setPay({
        cash: (half / 100).toFixed(2),
        upi: ((netPaise - half) / 100).toFixed(2),
        card: "0",
      });
      return;
    }
    const amt = (netPaise / 100).toFixed(2);
    setPay({
      cash: mode === "cash" ? amt : "0",
      upi: mode === "upi" ? amt : "0",
      card: mode === "card" ? amt : "0",
    });
  };

  const downloadBillPdf = async (b) => {
    const r = await fetch("/api/bills/" + b._id + "/pdf", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) return;
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = (b.documentNumber || b._id) + ".pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const submitCombinedBill = async (e) => {
    e.preventDefault();
    if (busy || !activeVisit || !selectedItems.length) return;
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      const payments = [
        { amountPaise: Math.round(Number(pay.cash || 0) * 100), mode: "cash" },
        { amountPaise: Math.round(Number(pay.upi || 0) * 100), mode: "upi" },
        { amountPaise: Math.round(Number(pay.card || 0) * 100), mode: "card" },
      ].filter((p) => p.amountPaise > 0);
      const created = await api("bills", token, {
        appointment: activeVisit._id,
        kind: "package",
        items: selectedItems.map((x) => ({
          packageId: x.packageId,
          quantity: x.quantity,
        })),
        discountPaise: discountPaise > 0 ? discountPaise : undefined,
        consentConfirmed,
        payments,
      });
      const full = await api("bills/" + created._id, token);
      setPrintBill(full);
      setSelectedVisitId(null);
      setNotice(
        "Combined treatment bill created. Treatments activate automatically upon full payment and patient consent.",
      );
      await onBilled?.();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      {err && <p role="alert" className="error">{err}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}

      {!pendingVisits.length ? (
        <p className="patient-table-empty">
          No pending treatment recommendations awaiting billing.
        </p>
      ) : (
        <div className="directory-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Appointment</th>
                <th>Patient</th>
                <th>UHID</th>
                <th>Doctor</th>
                <th>Recommended Treatments</th>
                <th>Total Amount</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pendingVisits.map((v) => {
                const total = v.unbilledPackages.reduce((n, p) => n + p.pricePaise, 0);
                return (
                  <tr key={v._id}>
                    <td><strong>{recordId(v, "APT-")}</strong> · {v.date}</td>
                    <td><strong>{v.patient?.name}</strong></td>
                    <td>{v.patient ? recordId(v.patient, "UHID-") : "—"}</td>
                    <td>{v.doctorName}</td>
                    <td>{v.unbilledPackages.map((p) => `${p.name} (${inr(p.pricePaise)})`).join(", ")}</td>
                    <td><strong>{inr(total)}</strong></td>
                    <td>
                      <button type="button" onClick={() => startBilling(v)}>
                        Create Combined Bill
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeVisit && (
        <form onSubmit={submitCombinedBill} className="payment-box">
          <h3>
            Combined Treatment Bill — {activeVisit.patient?.name} (
            {activeVisit.patient ? recordId(activeVisit.patient, "UHID-") : ""})
          </h3>
          <div className="directory-table-wrap" style={{ gridColumn: "1/-1" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Include</th>
                  <th>Treatment</th>
                  <th>Qty</th>
                  <th>Rate</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {activeVisit.unbilledPackages.map((p) => {
                  const st = itemMap[p.packageId] || { checked: true, qty: 1 };
                  return (
                    <tr key={p.packageId}>
                      <td>
                        <input
                          type="checkbox"
                          checked={st.checked}
                          onChange={(e) =>
                            setItemMap((m) => ({
                              ...m,
                              [p.packageId]: { ...st, checked: e.target.checked },
                            }))
                          }
                        />
                      </td>
                      <td><strong>{p.name}</strong> ({p.durationDays}d · {p.includedVisits} visits)</td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          max="20"
                          style={{ width: 70 }}
                          value={st.qty}
                          onChange={(e) =>
                            setItemMap((m) => ({
                              ...m,
                              [p.packageId]: { ...st, qty: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td>{inr(p.pricePaise)}</td>
                      <td><strong>{inr(p.pricePaise * Math.max(1, Number(st.qty) || 1))}</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ gridColumn: "1/-1", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <strong>Payable Total: {inr(netPaise)}</strong>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" className="secondary" onClick={() => fillMode("cash")}>Cash</button>
              <button type="button" className="secondary" onClick={() => fillMode("upi")}>UPI</button>
              <button type="button" className="secondary" onClick={() => fillMode("card")}>Card</button>
              <button type="button" className="secondary" onClick={() => fillMode("split")}>Split (Cash + UPI)</button>
            </div>
          </div>

          {canDiscount && (
            <label>
              Discount (INR)
              <input
                type="number"
                min="0"
                step=".01"
                max={grossPaise / 100}
                value={discountInr}
                onChange={(e) => setDiscountInr(e.target.value)}
              />
            </label>
          )}
          <label>Cash (INR)<input type="number" min="0" step=".01" value={pay.cash} onChange={(e) => setPay({ ...pay, cash: e.target.value })} /></label>
          <label>UPI (INR)<input type="number" min="0" step=".01" value={pay.upi} onChange={(e) => setPay({ ...pay, upi: e.target.value })} /></label>
          <label>Card (INR)<input type="number" min="0" step=".01" value={pay.card} onChange={(e) => setPay({ ...pay, card: e.target.value })} /></label>

          <label style={{ gridColumn: "1/-1", display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={consentConfirmed}
              onChange={(e) => setConsentConfirmed(e.target.checked)}
              style={{ width: "auto", minHeight: "auto" }}
            />
            Patient consent confirmed (treatments activate automatically once fully paid)
          </label>

          <div style={{ gridColumn: "1/-1", display: "flex", gap: 10 }}>
            <button type="submit" disabled={busy || !selectedItems.length}>
              {busy ? "Saving…" : "Save & Print Bill"}
            </button>
            <button type="button" className="secondary" onClick={() => setSelectedVisitId(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {printBill && (
        <Receipt
          bill={printBill}
          patient={printBill.patient}
          onClose={() => setPrintBill(null)}
          onDownload={downloadBillPdf}
        />
      )}
    </div>
  );
}
