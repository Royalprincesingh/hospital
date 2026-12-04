import { ModuleIcon } from "./Visuals.jsx";
import { recordId, prefixes } from "./recordId.js";
import { billReference } from "./billReference.js";
import Receipt from "./Receipt.jsx";
import React, { useState, useRef, useEffect } from "react";
import { SlotPicker, RescheduleForm } from "./Scheduling.jsx";
import { requestId } from "./requestId.js";
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const inr = (p) =>
  "₹" +
  ((p || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const sum = (b) => (b?.payments || []).reduce((s, p) => s + p.amountPaise, 0);
const modes = ["cash", "upi", "card"];
const toPayments = (values) =>
  modes
    .map((mode) => ({
      mode,
      amountPaise: Math.round(Number(values[mode] || 0) * 100),
    }))
    .filter((p) => p.amountPaise > 0);
const empty = () => ({ cash: "0", upi: "0", card: "0" });
const full = (fee) => ({ ...empty(), cash: (fee / 100).toFixed(2) });
const amountOf = (v) => toPayments(v).reduce((n, p) => n + p.amountPaise, 0);
function PaymentFields({ values, onChange, fee, allowUnpaid = true }) {
  const [mode, setMode] = useState("cash");
  const paid = amountOf(values);
  const choose = (m) => {
    setMode(m);
    if (m === "unpaid") onChange(empty());
    else if (m === "split") onChange(values);
    else onChange({ ...empty(), [m]: (fee / 100).toFixed(2) });
  };
  return (
    <div className="payment-box">
      <div className="fee-total">
        <span>Amount payable</span>
        <strong>{inr(fee)}</strong>
      </div>
      <div className="payment-modes" role="group" aria-label="Payment method">
        {[
          ["cash", "Cash", "₹"],
          ["upi", "UPI", "↗"],
          ["card", "Card", "▤"],
          ["split", "Split", "◫"],
          ...(allowUnpaid ? [["unpaid", "Pay later", "○"]] : []),
        ].map(([key, label, icon]) => (
          <button
            key={key}
            type="button"
            className={"payment-mode" + (mode === key ? " selected" : "")}
            aria-pressed={mode === key}
            onClick={() => choose(key)}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </div>
      {mode !== "unpaid" && (
        <div
          className={
            "payment-inputs" +
            (mode === "split" ? " split-inputs" : " single-input")
          }
        >
          {(mode === "split" ? modes : [mode]).map((m) => (
            <label key={m}>
              {mode === "split"
                ? m.toUpperCase() + " (INR)"
                : "Received amount (INR)"}
              <input
                aria-label={m + " payment"}
                type="number"
                name={m}
                min="0"
                max={fee / 100}
                step=".01"
                required={mode !== "split"}
                value={values[m]}
                onChange={(e) => onChange({ ...values, [m]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      <div className="payment-summary">
        <div>
          <small>Received</small>
          <strong>{inr(paid)}</strong>
        </div>
        <div>
          <small>Balance due</small>
          <strong>{inr(Math.max(0, fee - paid))}</strong>
        </div>
        <div>
          <small>Payment status</small>
          <strong
            className={
              paid > fee
                ? "pay-danger"
                : paid === fee
                  ? "pay-good"
                  : paid
                    ? "pay-warn"
                    : "pay-danger"
            }
          >
            {paid > fee
              ? "Overpayment"
              : paid === fee
                ? "Paid"
                : paid
                  ? "Partial"
                  : "Unpaid"}
          </strong>
        </div>
      </div>
      <p className="payment-hint">
        Confirm the amount actually received before saving. No payment is
        collected electronically by this form.
      </p>
    </div>
  );
}
function PaymentDialog({ title, patient, busy, error, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    return () => {
      if (el?.open) el.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="payment-dialog"
      aria-labelledby="payment-dialog-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="payment-dialog-header">
        <div>
          <h2 id="payment-dialog-heading">{title}</h2>
          <p>{patient}</p>
        </div>
        <button
          type="button"
          className="secondary"
          aria-label="Close payment dialog"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {children}
    </dialog>
  );
}
export default function ReceptionDesk({
  session,
  api,
  rows,
  doctors,
  refresh,
  navigate,
}) {
  const token = session.token,
    [doctor, setDoctor] = useState(""),
    [formOpen, setFormOpen] = useState(false),
    [paymentFilter, setPaymentFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [dateFilter,setDateFilter]=useState(""),
    [doctorFilter,setDoctorFilter]=useState("all"),
    [visitFilter,setVisitFilter]=useState("all"),
    [scheduleDay,setScheduleDay]=useState(today),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [receipt, setReceipt] = useState(null),
    [editing, setEditing] = useState(null),
    [registration, setRegistration] = useState(null),
    [history, setHistory] = useState(null);
  const pending = useRef(null),
    paymentRef = useRef(null),
    lock = useRef(false);
  const fee = doctors.find((d) => d._id === doctor)?.feePaise ?? 0;
  const run = async (fn) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const register = (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      b = Object.fromEntries(new FormData(form)),
      payload = {
        patient: {
          name: b.name,
          age: Number(b.age),
          mobile: b.mobile,
          address: b.address,
        },
        doctor: b.doctor,
        date: b.date,
        slot: b.slot || undefined,
      };
    if (e.nativeEvent.submitter?.value === "registration-only") {
      run(async () => {
        await api("walk-in", token, payload);
        form.reset();
        setDoctor("");
        setFormOpen(false);
        setDateFilter(payload.date);setDoctorFilter("all");setVisitFilter("all");setPaymentFilter("all");setQuery("");
        setNotice("Patient registered. Token assigned; bill not yet issued.");
        await refresh();
      });
      return;
    }
    setError("");
    setRegistration({ form, payload, fee, values: full(fee) });
  };
  const saveRegistration = (e) => {
    e.preventDefault();
    const { form, payload, fee, values } = registration,
      payments = toPayments(values);
    if (amountOf(values) > fee) return;
    const sig = JSON.stringify([payload, fee, payments]);
    if (pending.current?.sig !== sig)
      pending.current = { sig, reference: requestId() };
    run(async () => {
      const result = await api("walk-in", token, {
        ...payload,
        billing: {
          expectedFeePaise: fee,
          payments,
          reference: pending.current.reference,
        },
      });
      setReceipt({
        bill: result.bill,
        appointment: result.appointment,
        patient: { ...payload.patient, _id: result.appointment.patient },
      });
      setDateFilter(payload.date);setDoctorFilter("all");setVisitFilter("all");setQuery("");setPaymentFilter("all");
      pending.current = null;
      setRegistration(null);
      form.reset();
      setDoctor("");
      setFormOpen(false);
      setNotice(
        "Patient registered, token assigned and consultation bill saved.",
      );
      await refresh();
    });
  };
  const download = async (bill) => {
    try {
      const r = await fetch("/api/bills/" + bill._id + "/pdf", {
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok) throw Error("PDF download failed");
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = (bill.documentNumber || bill._id) + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.message);
    }
  };
  const update = (path, body, method = "POST") =>
    run(async () => {
      await api(path, token, body, method);
      await refresh();
      setNotice("Saved successfully.");
    });
  const paymentStatus = (a) =>
    !a.consultationBill
      ? "Not billed"
      : a.consultationBill.amountPaise === sum(a.consultationBill)
        ? "Paid"
        : sum(a.consultationBill) > 0
          ? "Partial"
          : "Unpaid";
  const filtered = rows.filter(
    (a) =>
      (!dateFilter || a.date===dateFilter) && (doctorFilter==="all"||String(a.doctor?._id)===doctorFilter) && (visitFilter==="all"||a.status===visitFilter) &&
      (paymentFilter === "all" || paymentStatus(a) === paymentFilter) &&
      [
        a.patient?.name,
        a.patient?.mobile,
        a.patient?._id,
        recordId(a.patient, "UHID-"),
        recordId(a, "APT-"),
        a.doctor?.name,
        a.date,
        a.status,
        a.token, a.token?String(a.token).padStart(3,"0"):null,
        a.consultationBill?.documentNumber,
        a.consultationBill ? billReference(a.consultationBill) : null,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const todays=rows.filter(a=>a.date===today());
  const counts=(list,status)=>list.filter(a=>a.status===status).length;
  const schedule=rows.filter(a=>a.date===scheduleDay);
  const resetFilters=()=>{setQuery("");setDateFilter("");setDoctorFilter("all");setVisitFilter("all");setPaymentFilter("all")};
  const shiftDay=delta=>{const d=new Date(scheduleDay+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+delta);setScheduleDay(d.toISOString().slice(0,10))};
  const exportRows=()=>{const csvCell=value=>{let v=String(value??"");if(/^[\s]*[=+@-]/.test(v)||/^[\t\r\n]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"'};const data=[["Patient","UHID","Appointment","Doctor","Date","Token","Fee (INR)","Received (INR)","Due (INR)","Payment","Visit status"],...filtered.map(a=>{const fee=a.consultationBill?.amountPaise??a.feePaise,received=sum(a.consultationBill);return [a.patient?.name,recordId(a.patient,"UHID-"),recordId(a,"APT-"),a.doctor?.name,a.date,a.token,fee/100,received/100,(fee-received)/100,paymentStatus(a),a.status]})].map(row=>row.map(csvCell).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob(["\uFEFF",data],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download="appointments-"+(dateFilter||"loaded")+".csv";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)};
  return (
    <div className="reception-redesign">
      <div className="reception-hero"><div><small>RECEPTION & OPD</small><h2>Patient appointments</h2><p>Register, confirm and manage patient visits in one place.</p></div><svg aria-hidden="true" viewBox="0 0 220 90" className="reception-hero-art"><circle cx="150" cy="42" r="64" fill="#c7eef4"/><rect x="54" y="21" width="111" height="64" rx="7" fill="#fff" stroke="#99ccd9"/><path d="M104 30v21m-10-10h20" stroke="#0891b2" strokeWidth="5" strokeLinecap="round"/><path d="M66 60h87M66 70h55" stroke="#99ccd9" strokeWidth="3" strokeLinecap="round"/><rect x="157" y="44" width="40" height="41" rx="7" fill="#fff" stroke="#99ccd9"/><path d="M165 56h24M170 49v7m14-7v7M165 66h6m6 0h6m-18 8h6m6 0h6" stroke="#0891b2" strokeWidth="2" strokeLinecap="round"/></svg></div>
      <div className="reception-metrics" aria-label="Today's appointment metrics">{[["Today's appointments",todays.length,"appointments","blue","all"],["Confirmed",counts(todays,"confirmed"),"patients","green","confirmed"],["Pending",counts(todays,"requested"),"notifications","amber","requested"],["Completed",counts(todays,"completed"),"enrollments","violet","completed"]].map(([label,value,icon,tone,status])=><button type="button" key={label} className={"reception-metric "+tone} onClick={()=>{resetFilters();setDateFilter(today());setVisitFilter(status)}}><span className="reception-metric-icon"><ModuleIcon name={icon}/></span><span><small>{label}</small><strong>{value}</strong></span></button>)}</div>
      <div className="reception-workspace"><div className="reception-main">
      <section className="panel reception-panel reception-toolbar">
        <div className="section-heading">
          <div>
            <h2>Reception desk</h2>
            <p>Manage appointments, consultation fees and patient arrivals.</p>
          </div>
          <button
            type="button"
            aria-expanded={formOpen}
            aria-controls="new-patient-form"
            disabled={busy}
            onClick={() => setFormOpen((v) => !v)}
          >
            {formOpen ? "Close registration" : "+ New patient"}
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="notice">
            {notice}
          </p>
        )}
        {formOpen && (
          <form
            id="new-patient-form"
            className="reception-form"
            onSubmit={register}
          >
            <label>
              Patient name
              <input name="name" required />
            </label>
            <label>
              Age
              <input name="age" type="number" min="0" max="130" required />
            </label>
            <label>
              Mobile
              <input name="mobile" pattern="[0-9]{10}" required />
            </label>
            <label>
              Address
              <input name="address" required />
            </label>
            <label>
              Doctor
              <select
                name="doctor"
                aria-label="Doctor"
                value={doctor}
                onChange={(e) => setDoctor(e.target.value)}
                required
              >
                <option value="">Select doctor</option>
                {doctors.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} — {inr(d.feePaise)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Appointment date
              <input
                name="date"
                type="date"
                defaultValue={dateFilter&&dateFilter>=today()?dateFilter:today()}
                min={today()}
                required
              />
            </label>
            <SlotPicker api={api} token={token} />
            <div className="registration-fee">
              <span>Consultation fee</span>
              <strong>{doctor ? inr(fee) : "Select doctor"}</strong>
            </div>
            <div className="reception-actions">
              <button disabled={busy || !doctor} type="submit" value="billing">
                Register &amp; Print Bill
              </button>
              <button
                type="submit"
                value="registration-only"
                className="secondary"
                disabled={busy || !doctor}
              >
                Register walk-in patient
              </button>
            </div>
            <small className="registration-help">
              Register & Print Bill opens payment confirmation. Register walk-in
              patient saves without billing.
            </small>
          </form>
        )}
      </section>
      <section className="panel reception-records">
        <div className="reception-filterbar">
          <label>Search records<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Patient, UHID, mobile or token"/></label>
          <label>Appointment date<input type="date" aria-label="Filter appointment date" value={dateFilter} onChange={e=>setDateFilter(e.target.value)}/></label>
          <label>Doctor<select aria-label="Filter doctor" value={doctorFilter} onChange={e=>setDoctorFilter(e.target.value)}><option value="all">All doctors</option>{doctors.map(d=><option key={d._id} value={d._id}>{d.name}</option>)}</select></label>
          <label>Visit status<select aria-label="Filter visit status" value={visitFilter} onChange={e=>setVisitFilter(e.target.value)}><option value="all">All statuses</option>{["requested","confirmed","consulting","completed","cancelled"].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</select></label>
          <label>Payment status<select aria-label="Filter payment status" value={paymentFilter} onChange={e=>setPaymentFilter(e.target.value)}><option value="all">All payments</option>{["Not billed","Paid","Partial","Unpaid"].map(x=><option key={x}>{x}</option>)}</select></label>
          <button className="secondary" type="button" onClick={resetFilters}>Reset</button>
        </div>
        <div className="section-heading reception-record-heading"><div><h2>Appointment records</h2><p>{filtered.length} of {rows.length} loaded appointments · {dateFilter||"All dates"}</p></div><button type="button" className="secondary" onClick={exportRows} disabled={!filtered.length}>Export CSV</button></div>
        {!filtered.length && <p>No matching appointments.</p>}
        <div className="appointment-table-wrap">
          <table className="appointment-table">
            <thead>
              <tr>
                {[
                  "Patient",
                  "Doctor / Visit",
                  "Fee",
                  "Received",
                  "Due",
                  "Payment",
                  "Visit status",
                  "Token",
                  "Actions",
                ].map((x) => (
                  <th key={x} scope="col">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => {
                const bill = a.consultationBill,
                  total = bill?.amountPaise ?? a.feePaise,
                  received = sum(bill),
                  due = total - received,
                  status = !bill
                    ? "Not billed"
                    : due === 0
                      ? "Paid"
                      : received
                        ? "Partial"
                        : "Unpaid";
                return (
                  <tr key={a._id} className="visit-record">
                    <td data-label="Patient">
                      <div className="reception-patient"><span className="reception-avatar" aria-hidden="true">{a.patient?.name?.trim()?.[0]?.toUpperCase()||"P"}</span><div><strong>{a.patient?.name}</strong><small>{recordId(a.patient,"UHID-")} · {a.patient?.mobile}</small></div></div>
                    </td>
                    <td data-label="Doctor / Visit">
                      <strong>{a.doctor?.name}</strong>
                      <small>
                        {recordId(a, "APT-")} · {a.date}
                        {a.slot ? " · " + a.slot : ""}
                      </small>
                    </td>
                    <td data-label="Fee">{inr(total)}</td>
                    <td data-label="Received" className="pay-good">
                      {inr(received)}
                    </td>
                    <td
                      data-label="Due"
                      className={due > 0 ? "pay-danger" : ""}
                    >
                      {inr(due)}
                    </td>
                    <td data-label="Payment">
                      <strong
                        className={
                          status === "Paid"
                            ? "pay-good"
                            : status === "Unpaid"
                              ? "pay-danger"
                              : "pay-warn"
                        }
                      >
                        {status}
                      </strong>
                      {bill && <small>Ref {billReference(bill)}</small>}
                    </td>
                    <td data-label="Visit status">
                      <span className={"status-chip status-" + a.status}>
                        {a.status}
                      </span>
                    </td><td data-label="Token"><span className="reception-token">{a.token?String(a.token).padStart(3,"0"):"—"}</span></td>
                    <td data-label="Actions">
                      <div className="reception-actions reception-primary-actions">
                        {a.status === "requested" ? (
                          <button
                            disabled={busy}
                            onClick={() =>
                              update(
                                "appointments/" + a._id + "/status",
                                { status: "confirmed" },
                                "PATCH",
                              )
                            }
                          >
                            Confirm
                          </button>
                        ) : a.status === "confirmed" &&
                          a.date === today() &&
                          !a.checkedInAt && !bill ? (
                          <button
                            disabled={busy}
                            onClick={() =>
                              update("queue/" + a._id + "/check-in", {})
                            }
                          >
                            Mark arrived
                          </button>
                        ) : bill && due > 0 ? (
                          <button
                            disabled={busy}
                            onClick={() =>
                              setEditing({
                                id: a._id,
                                kind: "collect",
                                values: full(due),
                              })
                            }
                          >
                            Collect Payment
                          </button>
                        ) : !bill &&
                          ["confirmed", "consulting", "completed"].includes(
                            a.status,
                          ) ? (
                          <button
                            disabled={busy}
                            onClick={() =>
                              setEditing({
                                id: a._id,
                                values: full(total),
                                kind: "create",
                              })
                            }
                          >
                            Create bill
                          </button>
                        ) : bill ? (
                          <button
                            className="secondary"
                            onClick={() =>
                              setReceipt({
                                bill,
                                appointment: a,
                                patient: a.patient,
                              })
                            }
                          >
                            View bill
                          </button>
                        ) : null}
                        <details className="row-actions-menu">
                          <summary>More</summary>
                          <div className="row-actions-popover">
                            {bill && a.status==="confirmed" && a.date===today() && !a.checkedInAt && <button type="button" disabled={busy} onClick={()=>update("queue/"+a._id+"/check-in",{})}>Mark arrived</button>}
                            {!bill && a.status==="confirmed" && a.date===today() && !a.checkedInAt && <button type="button" disabled={busy} onClick={()=>setEditing({id:a._id,kind:"create",values:full(total)})}>Create bill</button>}
                            {bill && (
                              <button
                                type="button"
                                className="secondary"
                                onClick={() =>
                                  setReceipt({
                                    bill,
                                    appointment: a,
                                    patient: a.patient,
                                  })
                                }
                              >
                                View / Print Bill
                              </button>
                            )}
                            <button
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() =>
                                run(async () =>
                                  setHistory(
                                    await api(
                                      "patients/" + a.patient._id + "/history",
                                      token,
                                    ),
                                  ),
                                )
                              }
                            >
                              Patient History
                            </button>
                            {!bill &&
                              !a.checkedInAt &&
                              ["requested", "confirmed"].includes(a.status) && (
                                <RescheduleForm
                                  appointment={a}
                                  api={api}
                                  token={token}
                                  refresh={refresh}
                                />
                              )}
                            {!bill &&
                              ["requested", "confirmed"].includes(a.status) && (
                                <button
                                  type="button"
                                  className="danger-button"
                                  onClick={() =>
                                    setEditing({
                                      id: a._id,
                                      kind: "cancel",
                                      reason: "",
                                    })
                                  }
                                >
                                  Cancel appointment
                                </button>
                              )}
                          </div>
                        </details>
                      </div>
                      {bill &&
                        ["requested", "confirmed"].includes(a.status) && (
                          <small>
                            Resolve the existing bill before cancellation or
                            rescheduling.
                          </small>
                        )}
                      {editing?.id === a._id && (
                        <PaymentDialog
                          title={
                            editing.kind === "cancel"
                              ? "Cancel appointment"
                              : editing.kind === "collect"
                                ? "Collect outstanding payment"
                                : "Create consultation bill"
                          }
                          patient={
                            a.patient?.name +
                            " · " +
                            (a.doctor?.name || "Consultation")
                          }
                          busy={busy}
                          error={error}
                          onClose={() => {
                            setEditing(null);
                            setError("");
                          }}
                        >
                          <form
                            className="inline-payment"
                            onSubmit={(e) => {
                              e.preventDefault();
                              run(async () => {
                                if (editing.kind === "create") {
                                  const saved = await api("bills", token, {
                                    appointment: a._id,
                                    kind: "consultation",
                                    payments: toPayments(editing.values),
                                  });
                                  setReceipt({
                                    bill: saved,
                                    appointment: a,
                                    patient: a.patient,
                                  });
                                  setPaymentFilter("all");
                                } else if (editing.kind === "collect") {
                                  const body = {
                                      payments: toPayments(editing.values),
                                    },
                                    sig = JSON.stringify([bill._id, body]);
                                  if (paymentRef.current?.sig !== sig)
                                    paymentRef.current = {
                                      sig,
                                      reference: requestId(),
                                    };
                                  const saved = await api(
                                    "bills/" + bill._id + "/payments",
                                    token,
                                    {
                                      ...body,
                                      reference: paymentRef.current.reference,
                                    },
                                  );
                                  paymentRef.current = null;
                                  setReceipt({
                                    bill: saved,
                                    appointment: a,
                                    patient: a.patient,
                                  });
                                  setPaymentFilter("all");
                                } else
                                  await api(
                                    "queue/" + a._id + "/cancel",
                                    token,
                                    { reason: editing.reason },
                                  );
                                setEditing(null);
                                setNotice("Saved successfully.");
                                await refresh();
                              });
                            }}
                          >
                            {editing.kind === "create" ? (
                              <PaymentFields
                                values={editing.values}
                                onChange={(v) =>
                                  setEditing({ ...editing, values: v })
                                }
                                fee={total}
                              />
                            ) : editing.kind === "collect" ? (
                              <PaymentFields
                                values={editing.values}
                                onChange={(v) =>
                                  setEditing({ ...editing, values: v })
                                }
                                fee={due}
                                allowUnpaid={false}
                              />
                            ) : (
                              <label>
                                Cancellation reason
                                <input
                                  required
                                  minLength={3}
                                  maxLength={300}
                                  value={editing.reason}
                                  onChange={(e) =>
                                    setEditing({
                                      ...editing,
                                      reason: e.target.value,
                                    })
                                  }
                                />
                              </label>
                            )}
                            <div className="reception-actions">
                              <button
                                disabled={
                                  busy ||
                                  (editing.kind === "create" &&
                                    amountOf(editing.values) > total) ||
                                  (editing.kind === "collect" &&
                                    (amountOf(editing.values) <= 0 ||
                                      amountOf(editing.values) > due))
                                }
                              >
                                {editing.kind === "cancel"
                                  ? "Confirm cancellation"
                                  : "Save & Print Bill"}
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => setEditing(null)}
                              >
                                Close
                              </button>
                            </div>
                          </form>
                        </PaymentDialog>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {history && (
        <section className="panel">
          <div className="section-heading">
            <h2>Patient history — {history.patient.name}</h2>
            <button className="secondary" onClick={() => setHistory(null)}>
              Close history
            </button>
          </div>
          <p>{recordId(history.patient, "UHID-")}</p>
          {history.appointments.map((a) => (
            <p key={a._id}>
              {a.date} · {a.doctor?.name} · {a.status}
            </p>
          ))}
          {history.bills.map((b) => (
            <p key={b._id}>
              {b.description} · {inr(b.amountPaise)} · Received {inr(sum(b))} ·
              Due {inr(b.amountPaise - sum(b))}
            </p>
          ))}
        </section>
      )}
      </div><div className="reception-side"><section className="panel reception-schedule"><h2><ModuleIcon name="appointments"/> Today's schedule</h2><div className="schedule-date"><button type="button" className="secondary" aria-label="Previous schedule day" onClick={()=>shiftDay(-1)}>‹</button><input aria-label="Schedule date" type="date" value={scheduleDay} onChange={e=>{if(e.target.value)setScheduleDay(e.target.value)}}/><button type="button" className="secondary" aria-label="Next schedule day" onClick={()=>shiftDay(1)}>›</button></div>{[["All appointments","all","appointments"],["Pending confirmation","requested","notifications"],["Confirmed","confirmed","patients"],["In consultation","consulting","prescriptions"],["Completed","completed","enrollments"]].map(([label,status,icon])=><button key={status} className="schedule-item" type="button" onClick={()=>{resetFilters();setDateFilter(scheduleDay);setVisitFilter(status)}}><span><ModuleIcon name={icon}/>{label}</span><strong>{status==="all"?schedule.length:counts(schedule,status)}</strong></button>)}<small>Counts from loaded appointments.</small></section><section className="panel reception-quick"><h2>Quick actions</h2><div className="reception-quick-grid">{[["Register patient","patients",()=>{setFormOpen(true);document.querySelector(".reception-toolbar")?.scrollIntoView({block:"start",behavior:"smooth"})}],["Patient directory","appointments",()=>navigate("patients")],["Patient queue","queue",()=>navigate("queue")],["Create billing","bills",()=>navigate("bills")]].map(([label,icon,action])=><button type="button" key={label} onClick={action}><ModuleIcon name={icon}/><span>{label}</span></button>)}</div></section></div></div>
      {registration && (
        <PaymentDialog
          title="Confirm consultation payment"
          patient={registration.payload.patient.name}
          busy={busy}
          error={error}
          onClose={() => {
            setRegistration(null);
            setError("");
          }}
        >
          <form onSubmit={saveRegistration}>
            <PaymentFields
              fee={registration.fee}
              values={registration.values}
              onChange={(v) => setRegistration({ ...registration, values: v })}
            />
            <div className="reception-actions">
              <button
                disabled={
                  busy || amountOf(registration.values) > registration.fee
                }
              >
                Save &amp; Print Bill
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => setRegistration(null)}
              >
                Close
              </button>
            </div>
          </form>
        </PaymentDialog>
      )}
      {receipt && (
        <Receipt
          {...receipt}
          onClose={() => setReceipt(null)}
          onDownload={download}
        />
      )}
    </div>
  );
}
