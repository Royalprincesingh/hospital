import React, { useEffect, useState } from "react";

export default function BillingSettings({ session, api }) {
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadingField, setUploadingField] = useState("");

  useEffect(() => {
    let live = true;
    api("billing-settings", session.token)
      .then((x) => {
        if (live) setDraft(x);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [session.token]);

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  const uploadImage = async (field, file) => {
    if (!file) return;
    setUploadingField(field);
    setError("");
    setMessage("");
    try {
      if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 5 * 1024 * 1024) {
        throw Error("Choose a PNG or JPEG image up to 5 MB.");
      }
      const response = await fetch("/api/media", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.token,
          "Content-Type": file.type,
        },
        body: file,
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Image upload failed");
      set(field, data.url);
      setMessage(
        (field === "logo" ? "Hospital logo" : "Authorised signature") +
          " uploaded. Click Save Settings to apply.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setUploadingField("");
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (busy || uploadingField) return;
    setError("");
    setMessage("");
    if (draft.gstRegistered && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test((draft.gstin || "").trim().toUpperCase())) {
      setError("Enter a valid 15-character GSTIN when GST Registered is Yes.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        ...draft,
        gstin: draft.gstRegistered ? (draft.gstin || "").trim().toUpperCase() : "",
        billPrefix: (draft.billPrefix || "REC").trim().toUpperCase(),
      };
      const saved = await api("billing-settings", session.token, payload, "PUT");
      setDraft(saved);
      setMessage("Billing settings saved. Existing bills and numbers remain unchanged.");
    } catch (e2) {
      setError(e2.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel billing-settings-panel">
      <div className="section-heading">
        <div>
          <h2>Hospital Billing Settings</h2>
          <p>
            Configure hospital identity, GST registration, and bill format. Document type is
            selected automatically for future bills.
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}

      {draft && (
        <form className="billing-settings-form" onSubmit={handleSave}>
          <fieldset className="billing-card-section">
            <legend>Hospital Details</legend>
            <label>
              Hospital Name
              <input
                name="supplierName"
                required
                value={draft.supplierName || ""}
                onChange={(e) => set("supplierName", e.target.value)}
              />
            </label>
            <label>
              Contact Number
              <input
                name="phone"
                value={draft.phone || ""}
                onChange={(e) => set("phone", e.target.value)}
              />
            </label>
            <label>
              Email Address
              <input
                name="email"
                type="email"
                placeholder="billing@hospital.org"
                value={draft.email || ""}
                onChange={(e) => set("email", e.target.value)}
              />
            </label>
            <label>
              Hospital Address
              <input
                name="address"
                required
                value={draft.address || ""}
                onChange={(e) => set("address", e.target.value)}
              />
            </label>
            <div className="billing-logo-field">
              <label>
                Hospital Logo Upload (PNG or JPEG)
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  disabled={busy || Boolean(uploadingField)}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    uploadImage("logo", file);
                  }}
                />
              </label>
              {draft.logo && (
                <div className="billing-logo-preview">
                  <img src={draft.logo} alt="Hospital logo preview" />
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || Boolean(uploadingField)}
                    onClick={() => set("logo", "")}
                  >
                    Remove logo
                  </button>
                </div>
              )}
              <small>Maximum 5 MB, PNG or JPEG up to 3000 × 3000 px.</small>
            </div>
          </fieldset>

          <fieldset className="billing-card-section">
            <legend>GST Settings</legend>
            <label>
              GST Registered
              <select
                name="gstRegistered"
                value={draft.gstRegistered ? "yes" : "no"}
                onChange={(e) => set("gstRegistered", e.target.value === "yes")}
              >
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </label>
            {draft.gstRegistered && (
              <label>
                GSTIN
                <input
                  name="gstin"
                  required
                  maxLength={15}
                  placeholder="22AAAAA0000A1Z5"
                  value={draft.gstin || ""}
                  onChange={(e) => set("gstin", e.target.value.toUpperCase())}
                />
              </label>
            )}
          </fieldset>

          <fieldset className="billing-card-section">
            <legend>Bill Settings</legend>
            <label>
              Bill Prefix
              <input
                name="billPrefix"
                required
                maxLength={8}
                placeholder="REC"
                value={draft.billPrefix || "REC"}
                onChange={(e) => set("billPrefix", e.target.value.toUpperCase())}
              />
            </label>
            <label>
              Financial Year
              <input
                name="financialYearOverride"
                maxLength={12}
                placeholder="e.g. 2627 or 2026-27"
                value={draft.financialYearOverride || ""}
                onChange={(e) => set("financialYearOverride", e.target.value)}
              />
            </label>
            <label>
              Automatic Bill Number
              <select
                name="autoNumbering"
                value={draft.autoNumbering !== false ? "yes" : "no"}
                onChange={(e) => set("autoNumbering", e.target.value === "yes")}
              >
                <option value="yes">Enabled</option>
                <option value="no">Manual / Disabled</option>
              </select>
            </label>
            <label>
              Paper Size
              <select
                name="paperSize"
                value={draft.paperSize || "A5"}
                onChange={(e) => set("paperSize", e.target.value)}
              >
                <option value="A5">A5</option>
                <option value="A4">A4</option>
              </select>
            </label>
            <label style={{ gridColumn: "1 / -1" }}>
              Footer Note
              <input
                name="footerNote"
                maxLength={300}
                placeholder="Thank you for visiting."
                value={draft.footerNote || ""}
                onChange={(e) => set("footerNote", e.target.value)}
              />
            </label>
            <div className="billing-logo-field">
              <label>
                Authorised Signature Upload (PNG or JPEG)
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  disabled={busy || Boolean(uploadingField)}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    uploadImage("signature", file);
                  }}
                />
              </label>
              {draft.signature && (
                <div className="billing-logo-preview">
                  <img src={draft.signature} alt="Authorised signature preview" />
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || Boolean(uploadingField)}
                    onClick={() => set("signature", "")}
                  >
                    Remove signature
                  </button>
                </div>
              )}
              <small>Printed above the Authorised Signature line on bills.</small>
            </div>
          </fieldset>

          {draft.gstRegistered && (
            <details className="billing-advanced-details" style={{ gridColumn: "1 / -1" }}>
              <summary>Advanced Tax Classification (Admin Only)</summary>
              <div className="billing-advanced-body">
                {["consultation", "package"].map((k) => (
                  <div key={k} className="billing-advanced-group">
                    <strong>{k === "consultation" ? "Consultation Services" : "Treatment Packages"}</strong>
                    <label className="billing-check-inline">
                      <input
                        type="checkbox"
                        checked={Boolean(draft[k + "Exempt"])}
                        onChange={(e) => set(k + "Exempt", e.target.checked)}
                      />
                      Eligible GST-exempt service (Bill of Supply)
                    </label>
                    <label>
                      SAC / HSN
                      <input
                        value={draft[k + "Code"] || ""}
                        onChange={(e) => set(k + "Code", e.target.value)}
                      />
                    </label>
                    <label>
                      Exemption Reference
                      <input
                        value={draft[k + "Reference"] || ""}
                        onChange={(e) => set(k + "Reference", e.target.value)}
                      />
                    </label>
                  </div>
                ))}
                <label className="billing-check-inline" style={{ gridColumn: "1 / -1" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(draft.approvalConfirmed)}
                    onChange={(e) => set("approvalConfirmed", e.target.checked)}
                  />
                  Tax professional has verified SAC/HSN codes and exemption applicability.
                </label>
              </div>
            </details>
          )}

          <div className="billing-save-bar">
            <button type="submit" disabled={busy || Boolean(uploadingField)}>
              {busy ? "Saving…" : "Save Settings"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
