import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { recordId } from "./recordId.js";
import "./prescription.css";

const fmtDate = (v) => {
  const d = String(v || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? d.split("-").reverse().join("/")
    : d || "—";
};

export default function PrescriptionPreview({
  prescription: p,
  site,
  autoPrint = false,
  directPrint = false,
  onClose,
  onDownloadPdf,
}) {
  const [zoom, setZoom] = useState(100);
  const [fullScreen, setFullScreen] = useState(false);
  const paperRef = React.useRef(null);
  const printedOnce = React.useRef(false);

  const waitAndPrint = React.useCallback(async () => {
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const imgs = Array.from(paperRef.current?.querySelectorAll("img") || []);
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve) => {
                const timer = setTimeout(resolve, 2000);
                img.addEventListener(
                  "load",
                  () => {
                    clearTimeout(timer);
                    resolve();
                  },
                  { once: true },
                );
                img.addEventListener(
                  "error",
                  () => {
                    clearTimeout(timer);
                    resolve();
                  },
                  { once: true },
                );
              }),
        ),
      );
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
    } finally {
      window.print();
    }
  }, []);

  useEffect(() => {
    if (directPrint) {
      const handleAfterPrint = () => onClose?.();
      window.addEventListener("afterprint", handleAfterPrint, { once: true });
      return () => window.removeEventListener("afterprint", handleAfterPrint);
    }
  }, [directPrint, onClose]);

  useEffect(() => {
    if (autoPrint && !directPrint && !printedOnce.current) {
      printedOnce.current = true;
      waitAndPrint();
    }
  }, [autoPrint, directPrint, waitAndPrint]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const hosp = {
    name: p.hospitalSnapshot?.name || site?.hospitalName || "Hospital OS",
    address: p.hospitalSnapshot?.address || site?.address || "",
    phone: p.hospitalSnapshot?.phone || site?.phone || "",
    email: p.hospitalSnapshot?.email || site?.email || "",
    website: p.hospitalSnapshot?.website || "",
    logo: p.hospitalSnapshot?.logo || site?.logo || "",
  };
  const pt = p.patientSnapshot?.name
    ? p.patientSnapshot
    : p.appointment?.patient || {};
  const docInfo = p.doctorSnapshot?.name ? p.doctorSnapshot : p.doctor || {};
  const uhid = recordId(
    { recordNumber: pt.recordNumber ?? p.appointment?.patient?.recordNumber },
    "UHID-",
  );
  const rxId = recordId(p, "RX-");
  const aptId = p.appointment ? recordId(p.appointment, "APT-") : "—";
  const visitDate =
    p.appointment?.date ||
    (p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : "");

  const vitals = [
    p.vitals?.bp && ["BP", p.vitals.bp],
    p.vitals?.pulse && ["Pulse", p.vitals.pulse],
    p.vitals?.temp && ["Temp", p.vitals.temp],
    p.vitals?.spo2 && ["SpO2", p.vitals.spo2],
    p.vitals?.weight && ["Weight", p.vitals.weight],
    p.vitals?.height && ["Height", p.vitals.height],
  ].filter(Boolean);

  const leftBlocks = [
    ["Chief Complaints", p.clinical?.chiefComplaints],
    ["Symptoms", p.clinical?.symptoms],
    ["Medical History", p.clinical?.medicalHistory],
    ["Allergies", p.clinical?.allergies],
    [
      "Diagnosis",
      (p.diagnoses || [])
        .map((d) => d?.name || d)
        .filter(Boolean)
        .map((n) => "• " + n)
        .join("\n"),
    ],
    ["Examination Findings", p.clinical?.examinationFindings],
    ["Recommended Investigations", p.clinical?.investigations],
    ["Clinical Notes", p.notes],
  ].filter(([, val]) => String(val || "").trim());

  const pkgs = p.packageSelections?.length
    ? p.packageSelections
    : p.package
      ? [
          {
            name: p.package.name,
            durationDays: p.package.durationDays,
            includedVisits: p.package.includedVisits,
          },
        ]
      : [];

  const rightBlocks = [
    ["Treatment Plan", p.clinical?.treatmentPlan],
    ["General Clinical Advice", p.clinical?.advice],
    ["Dietary Advice", p.clinical?.dietaryAdvice],
    ["Precautions", p.clinical?.precautions],
    ["Follow-up Instructions", p.clinical?.followUp],
    [
      "Next Consultation Date",
      p.clinical?.nextVisitDate ? fmtDate(p.clinical.nextVisitDate) : "",
    ],
  ].filter(([, val]) => String(val || "").trim());

  const contactLine = [hosp.phone ? "Tel: " + hosp.phone : "", hosp.email, hosp.website]
    .filter(Boolean)
    .join("  |  ");

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setFullScreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setFullScreen(false);
    }
  };

  return createPortal(
    <div
      className={"rx-preview-backdrop" + (directPrint ? " rx-direct-print" : "")}
      role="dialog"
      aria-modal="true"
      aria-label="Prescription A4 Print Preview"
    >
      <div className="rx-preview-toolbar no-print">
        <div className="rx-preview-toolbar-left">
          <div>
            <strong>OPD Prescription Preview</strong>
            <small> · A4 Portrait (210 × 297 mm) · {rxId}</small>
          </div>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(60, z - 10))}
          >
            Zoom -
          </button>
          <span>{zoom}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(160, z + 10))}
          >
            Zoom +
          </button>
          <button type="button" onClick={() => setZoom(95)}>
            Fit to Page
          </button>
          <button type="button" onClick={toggleFullScreen}>
            {fullScreen ? "Exit Full Screen" : "Full Screen"}
          </button>
        </div>
        <div className="rx-preview-toolbar-right">
          <button
            type="button"
            className="rx-tb-primary"
            onClick={waitAndPrint}
          >
            Print Prescription
          </button>
          {onDownloadPdf && (
            <button type="button" onClick={() => onDownloadPdf(p._id)}>
              Download A4 PDF
            </button>
          )}
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <div className="rx-preview-workspace">
        <article
          ref={paperRef}
          className="rx-a4-paper"
          style={{ transform: `scale(${zoom / 100})` }}
        >
          <div className="rx-lh">
            {hosp.logo && (
              <img
                className="rx-lh-logo"
                src={hosp.logo}
                alt="Hospital logo"
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
            )}
            <div className="rx-lh-info">
              <h2>{hosp.name}</h2>
              {hosp.address && <p>{hosp.address}</p>}
              {contactLine && <p>{contactLine}</p>}
            </div>
          </div>
          <div className="rx-doc-heading">BILL OF SUPPLY</div>

          <section className="rx-doc-bar">
            <div>
              <h3>{docInfo.name || "Doctor"}</h3>
              {(docInfo.qualification || docInfo.department) && (
                <div className="rx-doc-qual">
                  {[docInfo.qualification, docInfo.department]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
              {docInfo.registrationNumber && (
                <div className="rx-doc-reg">
                  Medical Reg. No: {docInfo.registrationNumber}
                </div>
              )}
            </div>
            <div className="rx-ids">
              <div>
                <strong>Prescription ID:</strong> {rxId}
                {p.version > 1 ? ` (v${p.version})` : ""}
              </div>
              <div>
                <strong>Appointment ID:</strong> {aptId}
              </div>
              <div>
                <strong>Consultation Date:</strong> {fmtDate(visitDate)}
              </div>
            </div>
          </section>

          <section className="rx-pt-grid">
            <div className="rx-pt-row">
              <span>Patient Name:</span>
              <strong>{pt.name || "—"}</strong>
            </div>
            <div className="rx-pt-row">
              <span>UHID:</span>
              <strong>{uhid}</strong>
            </div>
            <div className="rx-pt-row">
              <span>Age / Gender:</span>
              <strong>
                {[pt.age !== undefined ? pt.age + " yrs" : "", pt.gender]
                  .filter(Boolean)
                  .join(" / ") || "—"}
              </strong>
            </div>
            <div className="rx-pt-row">
              <span>Mobile:</span>
              <strong>{pt.mobile || "—"}</strong>
            </div>
            <div className="rx-pt-row">
              <span>Appointment:</span>
              <strong>
                {fmtDate(visitDate)}
                {p.appointment?.token
                  ? " · Token " + String(p.appointment.token).padStart(3, "0")
                  : ""}
              </strong>
            </div>
            <div className="rx-pt-row">
              <span>Address:</span>
              <strong>{pt.address || "—"}</strong>
            </div>
          </section>

          {vitals.length > 0 && (
            <section className="rx-vitals-bar" aria-label="Patient Vitals">
              {vitals.map(([k, v]) => (
                <span key={k}>
                  <strong>{k}:</strong>
                  {v}
                </span>
              ))}
            </section>
          )}

          <div className="rx-columns">
            <aside className="rx-col-left">
              {leftBlocks.map(([label, val]) => (
                <div className="rx-block" key={label}>
                  <h4>{label}</h4>
                  <p>{val}</p>
                </div>
              ))}
            </aside>

            <section className="rx-col-right">
              <div className="rx-symbol" aria-label="Rx">
                ℞
              </div>

              {(p.medicines || []).length > 0 ? (
                <table className="rx-med-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Medicine</th>
                      <th>Strength</th>
                      <th>Dose</th>
                      <th>Frequency</th>
                      <th>Duration</th>
                      <th>Qty</th>
                      <th>Instructions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.medicines.map((m, idx) => (
                      <tr key={m._id || idx}>
                        <td>{idx + 1}</td>
                        <td>
                          <strong>{m.medicine?.name || "Medicine"}</strong>
                          {m.genericName && (
                            <div style={{ fontSize: 10, color: "#526577" }}>
                              ({m.genericName})
                            </div>
                          )}
                        </td>
                        <td>{m.strength || m.medicine?.strength || "—"}</td>
                        <td>{m.dosage || "—"}</td>
                        <td>
                          {[m.frequency, m.timing].filter(Boolean).join(" · ") ||
                            "—"}
                        </td>
                        <td>{m.duration || "—"}</td>
                        <td>{m.quantity ?? "—"}</td>
                        <td>{m.instructions || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ color: "#526577", margin: 0 }}>
                  No medicines prescribed for this visit.
                </p>
              )}

              {pkgs.length > 0 && (
                <div className="rx-block">
                  <h4>Recommended Treatment Packages</h4>
                  <div className="rx-pkg-list">
                    {pkgs.map((pk, idx) => (
                      <div className="rx-pkg-item" key={pk.packageId || idx}>
                        <strong>{pk.name}</strong>
                        {pk.durationDays ? ` · ${pk.durationDays} days` : ""}
                        {pk.includedVisits
                          ? ` · ${pk.includedVisits} sessions`
                          : ""}
                        {pk.includedServices?.length
                          ? ` · ${pk.includedServices.join(", ")}`
                          : ""}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {rightBlocks.map(([label, val]) => (
                <div className="rx-block" key={label}>
                  <h4>{label}</h4>
                  <p>{val}</p>
                </div>
              ))}
            </section>
          </div>

          <footer className="rx-sign-row">
            <div className="rx-stamp-box">Hospital Stamp</div>
            <div className="rx-doc-sign">
              {docInfo.signature ? (
                <img
                  src={docInfo.signature}
                  alt="Doctor signature"
                  onError={(e) => {
                    e.currentTarget.hidden = true;
                  }}
                />
              ) : (
                <div style={{ height: 28 }} />
              )}
              <div className="rx-sign-line">{docInfo.name || "Doctor"}</div>
              {(docInfo.qualification || docInfo.registrationNumber) && (
                <small>
                  {[
                    docInfo.qualification,
                    docInfo.registrationNumber
                      ? "Reg: " + docInfo.registrationNumber
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
            </div>
          </footer>

          <div className="rx-paper-footer">
            <span>
              {[hosp.name, hosp.phone, hosp.email].filter(Boolean).join(" · ")}
            </span>
            <span>Page 1</span>
          </div>
        </article>
      </div>
    </div>,
    document.body,
  );
}
