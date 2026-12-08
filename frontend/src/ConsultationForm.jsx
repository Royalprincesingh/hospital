import React, { useState, useRef } from "react";
import { recordId } from "./recordId.js";
import "./consultation.css";

const blank = (id) => ({
  id,
  medicine: "",
  genericName: "",
  strength: "",
  dosage: "",
  frequency: "",
  timing: "",
  duration: "",
  quantity: 1,
  instructions: "",
});

const money = (n) =>
  "₹" +
  ((n || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

function MedicineSearchSelect({ index, value, options, onSelect, onNextField }) {
  const selected = options.find((m) => m._id === value) || null;
  const selectedLabel = selected
    ? selected.name + (selected.strength ? " " + selected.strength : "") + " / " + selected.batch
    : "";
  const [query, setQuery] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  React.useEffect(() => {
    if (!open) setQuery(selectedLabel);
  }, [selectedLabel, open]);

  const q = query === selectedLabel ? "" : query.trim().toLowerCase();
  const filtered = options.filter(
    (m) =>
      !q ||
      [m.name, m.strength, m.batch, recordId(m, "MED-")]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
  );

  const pick = (m) => {
    onSelect(m);
    setQuery(m.name + (m.strength ? " " + m.strength : "") + " / " + m.batch);
    setOpen(false);
    requestAnimationFrame(() => onNextField?.());
  };

  return (
    <div
      className="searchable-select-wrap"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label>
        Medicine {index + 1}
        <div className="searchable-select-box">
          <input
            type="text"
            className="med-search-input"
            value={query}
            placeholder="Search medicine name, batch or ID"
            onFocus={() => {
              setOpen(true);
              setActiveIdx(0);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActiveIdx(0);
              if (!e.target.value) onSelect(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setOpen(false);
                return;
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActiveIdx((x) => Math.min(Math.max(filtered.length - 1, 0), x + 1));
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((x) => Math.max(0, x - 1));
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                if (open && filtered.length) {
                  pick(filtered[Math.min(activeIdx, filtered.length - 1)]);
                } else if (value) {
                  setOpen(false);
                  onNextField?.();
                } else if (filtered.length) {
                  pick(filtered[0]);
                }
              }
            }}
          />
          <button
            type="button"
            className="searchable-select-toggle"
            tabIndex={-1}
            aria-label={"Toggle Medicine " + (index + 1) + " list"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "▲" : "▼"}
          </button>
        </div>
      </label>
      <select
        aria-label={"Medicine " + (index + 1)}
        tabIndex={-1}
        className="searchable-native-select"
        value={value}
        required
        onChange={(e) => {
          const found = options.find((m) => m._id === e.target.value) || null;
          onSelect(found);
        }}
      >
        <option value="">Select medicine</option>
        {options.map((m) => (
          <option key={m._id} value={m._id}>
            {m.name} / {m.batch}
          </option>
        ))}
      </select>
      {open && (
        <div className="searchable-select-menu" role="listbox">
          {filtered.length ? (
            filtered.map((m, idx) => (
              <button
                type="button"
                key={m._id}
                role="option"
                aria-selected={m._id === value}
                className={m._id === value || idx === activeIdx ? "selected" : ""}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(m)}
              >
                <strong>
                  {m.name}
                  {m.strength ? " " + m.strength : ""}
                </strong>
                <span>
                  {m.batch} · Stock {m.stock}
                </span>
              </button>
            ))
          ) : (
            <div className="searchable-select-empty">No matching medicines</div>
          )}
        </div>
      )}
    </div>
  );
}

const TIMING_OPTIONS = ["Before Food", "After Food", "As Directed"];

function TimingSelect({ value, onChange, onNextField }) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(() => {
    const idx = TIMING_OPTIONS.indexOf(value);
    return idx >= 0 ? idx : 0;
  });

  const pick = (opt) => {
    onChange(opt);
    setOpen(false);
    onNextField?.();
  };

  return (
    <div className="searchable-select">
      <label>
        Timing
        <div className="searchable-select-box">
          <input
            type="text"
            readOnly
            className="timing-select-input"
            value={value}
            placeholder="Select timing"
            style={{ cursor: "pointer" }}
            onFocus={() => {
              const idx = TIMING_OPTIONS.indexOf(value);
              setActiveIdx(idx >= 0 ? idx : 0);
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setOpen(false);
                return;
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActiveIdx((x) => Math.min(TIMING_OPTIONS.length - 1, x + 1));
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setOpen(true);
                setActiveIdx((x) => Math.max(0, x - 1));
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                pick(TIMING_OPTIONS[Math.min(activeIdx, TIMING_OPTIONS.length - 1)]);
              }
            }}
          />
          <button
            type="button"
            className="searchable-select-toggle"
            tabIndex={-1}
            aria-label="Toggle Timing list"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "▲" : "▼"}
          </button>
        </div>
      </label>
      {open && (
        <div className="searchable-select-menu" role="listbox">
          {TIMING_OPTIONS.map((opt, idx) => (
            <button
              type="button"
              key={opt}
              role="option"
              aria-selected={opt === value}
              className={idx === activeIdx ? "selected" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(opt)}
            >
              <strong>{opt}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ConsultationForm({
  visit,
  look,
  history,
  historyError,
  busy,
  onSave,
  initialRx = null,
  amendMode = false,
  onCancelEdit = null,
}) {
  const [diagnoses, setDiagnoses] = useState(
    () => (initialRx?.diagnoses || []).map((d) => d._id || d),
  );
  const [query, setQuery] = useState("");
  const [notes, setNotes] = useState(() => initialRx?.notes || "");
  const [vitals, setVitals] = useState(() => ({
    bp: initialRx?.vitals?.bp || "",
    pulse: initialRx?.vitals?.pulse || "",
    temp: initialRx?.vitals?.temp || "",
    spo2: initialRx?.vitals?.spo2 || "",
    weight: initialRx?.vitals?.weight || "",
    height: initialRx?.vitals?.height || "",
  }));
  const [clinical, setClinical] = useState(() => ({
    chiefComplaints: initialRx?.clinical?.chiefComplaints || "",
    symptoms: initialRx?.clinical?.symptoms || "",
    medicalHistory: initialRx?.clinical?.medicalHistory || "",
    allergies: initialRx?.clinical?.allergies || "",
    examinationFindings: initialRx?.clinical?.examinationFindings || "",
    investigations: initialRx?.clinical?.investigations || "",
    treatmentPlan: initialRx?.clinical?.treatmentPlan || "",
    advice: initialRx?.clinical?.advice || "",
    dietaryAdvice: initialRx?.clinical?.dietaryAdvice || "",
    precautions: initialRx?.clinical?.precautions || "",
    followUp: initialRx?.clinical?.followUp || "",
    nextVisitDate: initialRx?.clinical?.nextVisitDate || "",
  }));
  const [lines, setLines] = useState(() =>
    (initialRx?.medicines || []).map((m, idx) => ({
      id: idx + 1,
      medicine: m.medicine?._id || m.medicine || "",
      genericName: m.genericName || "",
      strength: m.strength || m.medicine?.strength || "",
      dosage: m.dosage || "",
      frequency: m.frequency || "",
      timing: m.timing || "",
      duration: m.duration || "",
      quantity: m.quantity || 1,
      instructions: m.instructions || "",
    })),
  );
  const [pkg, setPkg] = useState(
    () =>
      (initialRx?.packageSelections || []).map((p) => p.packageId) ||
      (initialRx?.package ? [initialRx.package._id || initialRx.package] : []),
  );
  const [packageQuery, setPackageQuery] = useState("");
  const [activeEnr, setActiveEnr] = useState(initialRx?.activeEnrollment || "");
  const [amendReason, setAmendReason] = useState("");
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const next = useRef((initialRx?.medicines || []).length + 1);
  const lock = useRef(false);

  const diseases = look.diseases || [];
  const medicines = look.medicines || [];
  const packages = look.packages || [];
  const selected = packages.filter((p) => pkg.includes(p._id));
  const packageTotal = selected.reduce((n, p) => n + p.pricePaise, 0);
  const activeEnrollments = visit.activeEnrollments || [];
  const prevCount = history
    ? history.appointments.filter((a) => a._id !== visit._id).length
    : 0;

  const change = (id, key, value) =>
    setLines((rows) => rows.map((x) => (x.id === id ? { ...x, [key]: value } : x)));
  const jump = (id) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const saveNow = async (shouldPrint = false, status = "finalized") => {
    if (busy || lock.current) return;
    setError("");
    if (!diagnoses.length) {
      setError("Select at least one diagnosis.");
      return;
    }
    if (
      lines.some(
        (l) =>
          !l.medicine ||
          !Number.isSafeInteger(Number(l.quantity)) ||
          Number(l.quantity) < 1 ||
          !l.instructions.trim(),
      )
    ) {
      setError("Complete all medicine rows or remove unused rows.");
      return;
    }
    if (new Set(lines.map((l) => l.medicine)).size !== lines.length) {
      setError("The same medicine batch cannot be prescribed twice.");
      return;
    }
    if (amendMode && amendReason.trim().length < 3) {
      setError("Enter an amendment reason (at least 3 characters).");
      return;
    }
    lock.current = true;
    try {
      await onSave(
        {
          appointment: visit._id,
          activeEnrollment: activeEnr || undefined,
          status,
          ...(amendMode ? { reason: amendReason.trim() } : {}),
          diagnoses,
          notes,
          vitals,
          clinical,
          medicines: lines.map((l) => ({
            medicine: l.medicine,
            genericName: l.genericName.trim(),
            strength: l.strength.trim(),
            dosage: l.dosage.trim(),
            frequency: l.frequency.trim(),
            timing: l.timing.trim(),
            duration: l.duration.trim(),
            quantity: Number(l.quantity),
            instructions: l.instructions.trim(),
          })),
          packages: pkg,
        },
        {
          print: shouldPrint,
          diagnosesNames: diagnoses
            .map((id) => diseases.find((d) => d._id === id)?.name)
            .filter(Boolean),
          medRows: lines.map((l) => {
            const m = medicines.find((x) => x._id === l.medicine);
            return {
              name: m ? m.name + " (" + m.batch + ")" : "—",
              quantity: l.quantity,
              instructions: l.instructions.trim(),
            };
          }),
          packagesList: selected,
        },
      );
    } finally {
      lock.current = false;
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    await saveNow(true, "finalized");
  };

  return (
    <div className="clinical-workspace">
      <div className="clinical-topbar">
        <div className="clinical-topbar-title">
          <span className="clinical-head-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4.5 5.5v4a4.5 4.5 0 0 0 9 0v-4" />
              <path d="M9 14v2a4 4 0 0 0 8 0v-3" />
              <circle cx="17" cy="11" r="2" />
            </svg>
          </span>
          <div>
            <h2>
              {amendMode
                ? "Amend Finalized Prescription"
                : initialRx
                  ? "Edit Draft Prescription"
                  : "New Consultation"}
            </h2>
            <p>
              Record clinical findings, diagnosis, medicines and treatment plan.
            </p>
          </div>
        </div>
        <div className="clinical-topbar-actions">
          {onCancelEdit && (
            <button type="button" className="secondary" onClick={onCancelEdit}>
              Cancel
            </button>
          )}
          {!amendMode && (
            <button
              type="button"
              className="secondary"
              disabled={busy || !diagnoses.length}
              onClick={() => saveNow(false, "draft")}
            >
              Save Draft
            </button>
          )}
          <button
            type="button"
            className="clinical-primary-btn"
            disabled={busy || !diagnoses.length}
            onClick={() => saveNow(true, "finalized")}
          >
            {busy ? "Saving…" : amendMode ? "✓ Save Amendment & Print A4" : "✓ Save & Print A4"}
          </button>
        </div>
      </div>

      <div className="consultation-context clinical-patient-bar">
        <div className="clinical-patient-id">
          <span className="clinical-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 19a7 7 0 0 1 14 0" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <strong>{visit.patient?.name}</strong>
            <span>
              {recordId(visit.patient, "UHID-")} · Age {visit.patient?.age} yrs
              {visit.patient?.gender ? " · " + visit.patient.gender : ""}
            </span>
          </div>
        </div>
        <div className="clinical-meta-chip">
          <small>Mobile</small>
          <strong>{visit.patient?.mobile || "—"}</strong>
        </div>
        <div className="clinical-meta-chip">
          <small>Visit · {recordId(visit, "APT-")}</small>
          <strong>
            {visit.date || "Today"} · Token{" "}
            {visit.token ? String(visit.token).padStart(3, "0") : "—"}
          </strong>
        </div>
        <div className="clinical-meta-chip">
          <small>Previous Visits</small>
          <strong>{history ? prevCount : "…"}</strong>
        </div>
        <button
          type="button"
          className="secondary clinical-history-btn"
          onClick={() => setHistoryOpen((x) => !x)}
        >
          {historyOpen ? "Hide History" : "View History"}
        </button>
        <details open={historyOpen} onToggle={(e) => setHistoryOpen(e.currentTarget.open)}>
          <summary>Previous visits &amp; clinical history</summary>
          {historyError && <p role="alert">{historyError}</p>}
          {!history && !historyError && <p>Loading history…</p>}
          {history && (
            <>
              <p>{prevCount} previous assigned visits</p>
              {history.prescriptions.length ? (
                history.prescriptions.map((p) => (
                  <article key={p._id}>
                    <strong>
                      {recordId(p, "RX-")} · {p.diagnoses.map((d) => d.name).join(", ")}
                    </strong>
                    {p.notes && <p>{p.notes}</p>}
                    {p.medicines.map((m, i) => (
                      <p key={m._id || i}>
                        {m.medicine?.name} · {m.quantity} · {m.instructions}
                      </p>
                    ))}
                  </article>
                ))
              ) : (
                <p>No previous prescriptions for this doctor.</p>
              )}
            </>
          )}
        </details>
      </div>

      {activeEnrollments.length > 0 && !amendMode && (
        <div className="clinical-active-enr">
          <div>
            <strong>Active Treatment Packages ({activeEnrollments.length})</strong>
            <small>
              Select a package if this session is an included treatment visit (auto-deducts 1
              visit on finalization).
            </small>
          </div>
          <select
            aria-label="Session treatment coverage"
            value={activeEnr}
            onChange={(e) => setActiveEnr(e.target.value)}
          >
            <option value="">Normal Paid Consultation (No package visit deduction)</option>
            {activeEnrollments.map((e) => (
              <option key={e._id} value={e._id}>
                {e.packageName} — {e.visitLimit - (e.visits?.length || 0)}/{e.visitLimit} visits
                left · Exp {e.endDate}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="clinical-stepper" role="navigation" aria-label="Consultation steps">
        <button
          type="button"
          className="clinical-step active"
          onClick={() => jump("rx-step-1")}
        >
          <span>1</span> Vitals &amp; Diagnosis
        </button>
        <span className="clinical-step-sep" aria-hidden="true">
          ›
        </span>
        <button
          type="button"
          className={"clinical-step" + (lines.length ? " done" : "")}
          onClick={() => jump("rx-step-2")}
        >
          <span>2</span> Medicines
        </button>
        <span className="clinical-step-sep" aria-hidden="true">
          ›
        </span>
        <button
          type="button"
          className={"clinical-step" + (selected.length ? " done" : "")}
          onClick={() => jump("rx-step-3")}
        >
          <span>3</span> Packages &amp; Advice
        </button>
      </div>

      <form id="clinical-rx-form" className="clinical-form" onSubmit={submit}>
        {amendMode && (
          <div className="clinical-section" style={{ borderColor: "#f59e0b", background: "#fffbeb" }}>
            <label>
              Amendment Reason (required for audit log)
              <input
                required
                minLength={3}
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
                placeholder="Explain why this finalized prescription is being amended"
              />
            </label>
          </div>
        )}

        <fieldset id="rx-step-1" disabled={busy} className="clinical-section clinical-card-accent">
          <div className="clinical-card-head">
            <span className="clinical-card-icon teal" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <rect x="5" y="4" width="14" height="16" rx="2" />
                <path d="M9 4V2.5h6V4M12 10v4M10 12h4" strokeLinecap="round" />
              </svg>
            </span>
            <div>
              <h3>Clinical Findings &amp; Diagnosis</h3>
              <p>Optional history and clinical findings, plus required diagnosis.</p>
            </div>
          </div>

          <div className="clinical-diag-grid">
            <div className="clinical-diag-col">
              <label>
                Search diagnosis
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search disease master (e.g. Fever, Diabetes, Hypertension)"
                />
              </label>
              <div className="diagnosis-options" aria-label="Diagnoses">
                {diseases
                  .filter((d) => d.name.toLowerCase().includes(query.trim().toLowerCase()))
                  .map((d) => (
                    <label
                      key={d._id}
                      className={
                        diagnoses.includes(d._id) ? "diagnosis-option chosen" : "diagnosis-option"
                      }
                    >
                      <input
                        type="checkbox"
                        checked={diagnoses.includes(d._id)}
                        onChange={(e) =>
                          setDiagnoses((old) =>
                            e.target.checked
                              ? [...old, d._id]
                              : old.filter((x) => x !== d._id),
                          )
                        }
                      />
                      {d.name}
                    </label>
                  ))}
                {!diseases.some((d) =>
                  d.name.toLowerCase().includes(query.trim().toLowerCase()),
                ) && (
                  <p>No matching diagnoses. Contact administration to update Disease Master.</p>
                )}
              </div>
              <div className="diagnosis-selected">
                {diagnoses.map((id) => (
                  <button
                    className="secondary"
                    type="button"
                    key={id}
                    onClick={() => setDiagnoses((old) => old.filter((x) => x !== id))}
                  >
                    {diseases.find((d) => d._id === id)?.name || "Diagnosis"} ×
                  </button>
                ))}
              </div>
              <small>{diagnoses.length} selected · At least one required</small>
            </div>
            <div className="clinical-notes-col">
              <label>
                Chief Complaints
                <input
                  value={clinical.chiefComplaints}
                  onChange={(e) =>
                    setClinical((c) => ({ ...c, chiefComplaints: e.target.value }))
                  }
                  placeholder="Primary reason for visit"
                />
              </label>
              <label>
                Clinical notes
                <textarea
                  name="notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={4000}
                  placeholder="Symptoms, examination findings and summary..."
                />
              </label>
            </div>
          </div>

          <details>
            <summary>Additional Clinical History, Allergies &amp; Investigations (Optional)</summary>
            <div className="clinical-advice-grid" style={{ padding: "12px 0" }}>
              {[
                ["symptoms", "Symptoms", "Fever, cough, headache..."],
                ["medicalHistory", "Medical History", "Past conditions or surgeries"],
                ["allergies", "Allergies", "Drug or food allergies"],
                ["examinationFindings", "Examination Findings", "Physical exam observations"],
                ["investigations", "Recommended Investigations", "CBC, X-Ray, HbA1c..."],
              ].map(([k, lbl, ph]) => (
                <label key={k}>
                  {lbl}
                  <input
                    value={clinical[k]}
                    placeholder={ph}
                    onChange={(e) => setClinical((c) => ({ ...c, [k]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          </details>
        </fieldset>

        <fieldset id="rx-step-2" disabled={busy} className="clinical-section">
          <div className="clinical-section-top">
            <div className="clinical-card-head">
              <span className="clinical-card-icon cyan" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect
                    x="6"
                    y="7"
                    width="12"
                    height="10"
                    rx="5"
                    transform="rotate(-35 12 12)"
                  />
                  <path d="M9.5 9.5l5 5" />
                </svg>
              </span>
              <div>
                <h3>Prescribed Medicines</h3>
                <p>Add medicines with dosage, frequency, timing and duration (optional).</p>
              </div>
            </div>
            <button
              id="add-medicine-btn"
              className="secondary"
              type="button"
              onClick={() => setLines((rows) => [...rows, blank(++next.current)])}
            >
              + Add medicine
            </button>
          </div>

          {!lines.length && (
            <div className="clinical-empty-box">
              <div>
                <strong>No medicines prescribed yet.</strong>
                <p>Click &ldquo;+ Add medicine&rdquo; to include medicines for this visit.</p>
              </div>
            </div>
          )}

          {lines.map((l, i) => {
            const availableOpts = medicines.filter(
              (m) => m._id === l.medicine || !lines.some((x) => x.id !== l.id && x.medicine === m._id),
            );
            const focusSibling = (selector, rowEl) => rowEl?.querySelector(selector)?.focus();
            const handleRowEnter = (e) => {
              if (e.key !== "Enter") return;
              if (
                e.target.classList?.contains("med-search-input") ||
                e.target.classList?.contains("timing-select-input")
              )
                return;
              e.preventDefault();
              const wrap = e.currentTarget;
              const fields = Array.from(
                wrap.querySelectorAll('input:not([tabindex="-1"]), select:not([tabindex="-1"])'),
              );
              const idx = fields.indexOf(e.target);
              if (idx >= 0 && idx < fields.length - 1) {
                fields[idx + 1].focus();
              } else {
                const nextRow = document.querySelector('[data-med-row="' + (i + 1) + '"]');
                if (nextRow) focusSibling("input.med-search-input", nextRow);
                else document.getElementById("add-medicine-btn")?.focus();
              }
            };
            return (
              <div
                key={l.id}
                className="clinical-med-row-wrap medicine-line"
                data-med-row={i}
                onKeyDown={handleRowEnter}
              >
                <div className="clinical-med-row">
                  <MedicineSearchSelect
                    index={i}
                    value={l.medicine}
                    options={availableOpts}
                    onSelect={(medObj) => {
                      setLines((rows) =>
                        rows.map((x) =>
                          x.id === l.id
                            ? {
                                ...x,
                                medicine: medObj ? medObj._id : "",
                                strength: medObj?.strength || x.strength,
                              }
                            : x,
                        ),
                      );
                    }}
                    onNextField={() => {
                      const row = document.querySelector('[data-med-row="' + i + '"]');
                      focusSibling('input[type="number"]', row);
                    }}
                  />
                  <label>
                    Quantity
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={l.quantity}
                      onChange={(e) => change(l.id, "quantity", e.target.value)}
                    />
                  </label>
                  <label>
                    Additional instructions
                    <input
                      className="med-instructions-input"
                      required
                      value={l.instructions}
                      onChange={(e) => change(l.id, "instructions", e.target.value)}
                      placeholder="Dose, frequency, duration"
                    />
                  </label>
                  <button
                    className="secondary"
                    type="button"
                    aria-label={"Remove medicine " + (i + 1)}
                    onClick={() => setLines((rows) => rows.filter((x) => x.id !== l.id))}
                  >
                    Remove
                  </button>
                </div>
                <div className="clinical-med-grid-extra">
                  <label>
                    Generic Name
                    <input
                      value={l.genericName}
                      placeholder="e.g. Acetaminophen"
                      onChange={(e) => change(l.id, "genericName", e.target.value)}
                    />
                  </label>
                  <label>
                    Dosage
                    <input
                      value={l.dosage}
                      placeholder="e.g. 1 tab"
                      onChange={(e) => change(l.id, "dosage", e.target.value)}
                    />
                  </label>
                  <label>
                    Frequency
                    <input
                      value={l.frequency}
                      placeholder="e.g. Twice daily (BD)"
                      onChange={(e) => change(l.id, "frequency", e.target.value)}
                    />
                  </label>
                  <TimingSelect
                    value={l.timing}
                    onChange={(val) => change(l.id, "timing", val)}
                    onNextField={() =>
                      focusSibling(
                        ".med-duration-input",
                        document.querySelector('[data-med-row="' + i + '"]'),
                      )
                    }
                  />
                  <label>
                    Duration
                    <input
                      className="med-duration-input"
                      value={l.duration}
                      placeholder="e.g. 5 days"
                      onChange={(e) => change(l.id, "duration", e.target.value)}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </fieldset>

        <fieldset id="rx-step-3" disabled={busy} className="clinical-section clinical-card-accent">
          <div className="clinical-card-head">
            <span className="clinical-card-icon teal" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M12 3l8 4.5-8 4.5-8-4.5L12 3z" />
                <path d="M4 12l8 4.5 8-4.5M4 16.5l8 4.5 8-4.5" strokeLinecap="round" />
              </svg>
            </span>
            <div>
              <h3>Treatment Packages &amp; Clinical Advice</h3>
              <p>Recommend treatment packages and add follow-up advice (optional).</p>
            </div>
          </div>

          <label>
            Search treatment packages
            <input
              type="search"
              value={packageQuery}
              onChange={(e) => setPackageQuery(e.target.value)}
              placeholder="Search by package name (e.g. 30 Days Therapy, Physiotherapy)"
            />
          </label>
          <div className="clinical-package-options">
            {packages
              .filter((p) => p.name.toLowerCase().includes(packageQuery.trim().toLowerCase()))
              .map((p) => (
                <label
                  key={p._id}
                  className={
                    "clinical-package-option" + (pkg.includes(p._id) ? " chosen" : "")
                  }
                >
                  <input
                    type="checkbox"
                    checked={pkg.includes(p._id)}
                    disabled={!pkg.includes(p._id) && pkg.length >= 30}
                    onChange={(e) =>
                      setPkg((old) =>
                        e.target.checked
                          ? [...old, p._id]
                          : old.filter((id) => id !== p._id),
                      )
                    }
                  />
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {p.durationDays} days · {p.includedVisits || 5} included visits
                    </small>
                  </span>
                  <b>{money(p.pricePaise)}</b>
                </label>
              ))}
            {!packages.filter((p) =>
              p.name.toLowerCase().includes(packageQuery.trim().toLowerCase()),
            ).length && <p>No matching packages.</p>}
          </div>

          {selected.length > 0 && (
            <div className="clinical-package-summary">
              <div className="clinical-package-name">
                <small>Selected packages</small>
                {selected.map((p) => (
                  <div className="selected-package-line" key={p._id}>
                    <span>
                      {p.name} · {p.durationDays} days
                    </span>
                    <b>{money(p.pricePaise)}</b>
                    <button
                      type="button"
                      className="secondary"
                      aria-label={"Remove " + p.name}
                      onClick={() => setPkg((old) => old.filter((id) => id !== p._id))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div className="clinical-package-price">
                <small>Total package amount (INR)</small>
                <strong data-testid="package-amount">{money(packageTotal)}</strong>
              </div>
              <small className="clinical-package-note">
                Package prices appear only in Billing &amp; Payments, never on the clinical
                prescription.
              </small>
            </div>
          )}

          <div className="clinical-advice-grid">
            {[
              ["treatmentPlan", "Treatment Plan", "Overall care plan"],
              ["advice", "General Clinical Advice", "Rest, hydration..."],
              ["dietaryAdvice", "Dietary Advice", "Low salt, soft diet..."],
              ["precautions", "Precautions", "Avoid heavy lifting..."],
              ["followUp", "Follow-up Instructions", "Review with reports"],
            ].map(([k, lbl, ph]) => (
              <label key={k}>
                {lbl}
                <input
                  value={clinical[k]}
                  placeholder={ph}
                  onChange={(e) => setClinical((c) => ({ ...c, [k]: e.target.value }))}
                />
              </label>
            ))}
            <label>
              Next Consultation Date
              <input
                type="date"
                value={clinical.nextVisitDate}
                onChange={(e) =>
                  setClinical((c) => ({ ...c, nextVisitDate: e.target.value }))
                }
              />
            </label>
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <div className="clinical-submit">
          <div>
            <strong>
              {diagnoses.length} diagnoses · {lines.length} medicines
            </strong>
            {selected.length > 0 && (
              <span className="clinical-selected-price">
                {selected.length} packages · {money(packageTotal)}
              </span>
            )}
            <small>
              Finalizing completes this consultation and opens the A4 prescription preview.
            </small>
          </div>
          <div className="clinical-submit-actions">
            {!amendMode && (
              <button
                type="button"
                className="secondary"
                disabled={busy || !diagnoses.length}
                onClick={() => saveNow(false, "draft")}
              >
                Save Draft
              </button>
            )}
            <button
              type="submit"
              className="clinical-primary-btn"
              disabled={busy || !diagnoses.length}
            >
              {busy ? "Saving…" : amendMode ? "Save Amendment & Print A4" : "Save & Print A4"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
