import { recordId } from "./recordId.js";
import { billReference } from "./billReference.js";
import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import "./receipt.css";

const money = (n) =>
  "₹" +
  ((n || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const date = (v) => {
  const d = String(v || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? d.split("-").reverse().join("/")
    : d || "—";
};

function Info({ label, value }) {
  return (
    <div className="receipt-info">
      <dt>{label}</dt>
      <dd>{value ?? "—"}</dd>
    </div>
  );
}

export default function Receipt({ bill, patient, appointment, onClose, onDownload }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el.open) el.showModal();
    return () => {
      if (el.open) el.close();
    };
  }, []);

  const visit =
    (typeof bill.appointment === "object" && bill.appointment?.date
      ? bill.appointment
      : null) || appointment;
  const p = bill.patientSnapshot?.name ? bill.patientSnapshot : patient || {};
  const s = bill.supplierSnapshot || {};
  const statutory = bill.documentType === "bill-of-supply" && !!s.gstin;
  const taxInvoice = bill.documentType === "tax-invoice" && !!s.gstin;
  const docTitle = taxInvoice ? "TAX INVOICE" : "BILL OF SUPPLY";
  const paper = bill.paperSize === "A4" ? "A4" : "A5";
  const total = bill.amountPaise;
  const payments = bill.payments || [];
  const received = payments.reduce((n, x) => n + x.amountPaise, 0);
  const due = total - received;
  const status =
    total === 0 ? "No charge" : due === 0 ? "Paid" : received > 0 ? "Partial" : "Unpaid";
  const uhid = recordId(
    {
      recordNumber:
        bill.patientSnapshot?.recordNumber ??
        patient?.recordNumber ??
        bill.patient?.recordNumber,
    },
    "UHID-",
  );
  const modes = ["cash", "upi", "card"].map((mode) => [
    mode,
    payments
      .filter((x) => x.mode === mode)
      .reduce((n, x) => n + x.amountPaise, 0),
  ]);
  const kind =
    bill.kind === "consultation"
      ? "OPD / Consultation"
      : bill.kind === "package"
        ? "Treatment package"
        : "Hospital services";

  const contactParts = [
    s.phone ? "Tel: " + s.phone : null,
    s.email ? s.email : null,
    (statutory || taxInvoice) && s.gstin ? "GSTIN: " + s.gstin : null,
  ].filter(Boolean);

  return createPortal(
    <dialog
      ref={ref}
      className="receipt-dialog"
      aria-label="Bill preview"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="receipt-toolbar no-print">
        <div>
          <strong>Bill preview</strong>
          <small>{paper} · Portrait</small>
        </div>
      </div>

      <div className="print-sheet hospital-receipt">
        <div className="receipt-brand">
          <div className={"receipt-letterhead" + (s.logo ? " has-logo" : "")}>
            {s.logo && (
              <img
                className="receipt-logo"
                src={s.logo}
                alt="Hospital logo"
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
            )}
            <div className="receipt-hospital-identity">
              <h2>{s.name || "Hospital OS"}</h2>
              {s.address && <p>{s.address}</p>}
              {contactParts.length > 0 && <p>{contactParts.join(" | ")}</p>}
            </div>
          </div>
          <h3 className="receipt-main-title">{docTitle}</h3>
        </div>

        <div className="receipt-document">
          <h3>{kind}</h3>
          <strong className={"receipt-status " + (due === 0 ? "receipt-paid" : "receipt-due")}>
            {status}
          </strong>
        </div>

        {!statutory && !taxInvoice && (
          <p className="receipt-disclaimer">Not a statutory tax document</p>
        )}

        <div className="receipt-reference">
          <div>
            <small>Bill number</small>
            <strong>{bill.documentNumber || "Not assigned"}</strong>
          </div>
          <div>
            <small>Bill reference</small>
            <strong>{billReference(bill)}</strong>
          </div>
          <div>
            <small>Issue date</small>
            <strong>{date(bill.issuedDate || bill.createdAt)}</strong>
          </div>
        </div>

        <div className="receipt-meta">
          <section>
            <h4>Patient details</h4>
            <dl>
              <Info label="UHID" value={uhid} />
              <Info label="Patient name" value={p.name} />
              <Info label="Age" value={p.age} />
              <Info label="Mobile" value={p.mobile} />
              {p.address && <Info label="Address" value={p.address} />}
              {p.gstin && <Info label="Recipient GSTIN" value={p.gstin} />}
            </dl>
          </section>
          <section>
            <h4>Visit details</h4>
            <dl>
              <Info label="Doctor" value={bill.doctorName} />
              {visit?.date && (
                <>
                  <Info label="Appointment date" value={date(visit.date)} />
                  <Info
                    label="Time (IST)"
                    value={
                      visit.slot
                        ? visit.slot + (visit.slotEnd ? " – " + visit.slotEnd : "")
                        : "Walk-in"
                    }
                  />
                  <Info label="Visit status" value={visit.status} />
                </>
              )}
            </dl>
            {visit?.date && (
              <div className="receipt-token">
                <small>Doctor token number</small>
                <strong>
                  {visit.token ? String(visit.token).padStart(3, "0") : "Not assigned"}
                </strong>
              </div>
            )}
          </section>
        </div>

        <table className="receipt-services">
          <thead>
            <tr>
              <th>Service description</th>
              <th>Qty</th>
              <th>Rate</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {bill.lineItems?.length ? (
              bill.lineItems.map((li, idx) => (
                <tr key={idx}>
                  <td>
                    {li.name}
                    {(statutory || taxInvoice) && bill.serviceCode && (
                      <small>SAC / HSN: {bill.serviceCode}</small>
                    )}
                    {li.durationDays && (
                      <small>Duration: {li.durationDays} days</small>
                    )}
                  </td>
                  <td>{li.quantity || 1}</td>
                  <td>{money(li.ratePaise)}</td>
                  <td>{money(li.amountPaise)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td>
                  {bill.description}
                  {(statutory || taxInvoice) && bill.serviceCode && (
                    <small>SAC / HSN: {bill.serviceCode}</small>
                  )}
                  {bill.packageTerms?.durationDays && (
                    <small>Duration: {bill.packageTerms.durationDays} days</small>
                  )}
                </td>
                <td>1</td>
                <td>{money(total)}</td>
                <td>{money(total)}</td>
              </tr>
            )}
          </tbody>
        </table>

        {statutory && bill.exemptionReference && (
          <p className="receipt-disclaimer">Exemption: {bill.exemptionReference}</p>
        )}

        <div className="receipt-settlement">
          <div className="receipt-payment">
            <h4>Payment breakdown</h4>
            {modes.map(([mode, n]) => (
              <div className="receipt-line" key={mode}>
                <span>{mode.toUpperCase()}</span>
                <b>{money(n)}</b>
              </div>
            ))}
          </div>
          <div className="receipt-totals">
            <div className="receipt-line">
              <span>Total amount</span>
              <b>{money(total)}</b>
            </div>
            <div className="receipt-line">
              <span>Received</span>
              <b>{money(received)}</b>
            </div>
            <div className="receipt-line receipt-balance">
              <span>Balance due</span>
              <b>{money(due)}</b>
            </div>
          </div>
        </div>

        <div className="receipt-signature">
          <div>
            {bill.footerNote || "Thank you for visiting."}
            <br />
            Payment balance as of{" "}
            {date(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }))}
          </div>
          <div className="receipt-authority">
            <strong>For {s.name || "Hospital OS"}</strong>
            {s.signature && (
              <img
                className="receipt-signature-img"
                src={s.signature}
                alt="Authorised signature"
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
            )}
            <span>Authorised signature</span>
          </div>
        </div>
      </div>

      <div className="receipt-footer no-print">
        <button className="secondary" onClick={onClose}>
          Close
        </button>
        <button className="secondary" onClick={() => onDownload(bill)}>
          Download {paper} PDF
        </button>
        <button onClick={() => window.print()}>Print / Save PDF</button>
      </div>
    </dialog>,
    document.body,
  );
}
