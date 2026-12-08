import { recommendedPackages } from './packageSelections.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { formatRecordId } from './recordSequence.js';
import { allocateBillReferences, formatBillReference } from './billReferences.js';
import { nextDoctorToken } from './tokens.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import PDFDocument from 'pdfkit';
import {
  Bill,
  Appointment,
  Prescription,
  Patient,
  User,
  BillingConfig,
  BillingCounter,
  AdminAudit,
  HospitalSettings,
  Enrollment,
} from './models.js';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;
const gstin = z.string().trim().toUpperCase().regex(gstinRegex).or(z.literal(''));
const logoPath = /^\/media\/[0-9a-f-]+\.(png|jpg)$/;

async function assetBytes(url) {
  if (!logoPath.test(url || '')) return null;
  const bytes = await readFile(
    path.join(path.resolve(process.env.MEDIA_DIR || 'uploads'), path.basename(url)),
  );
  if (bytes.length > 5 * 1024 * 1024) throw Error('Image too large');
  return bytes;
}

const configSchema = z
  .object({
    logo: z.string().max(200).regex(logoPath).or(z.literal('')).optional(),
    signature: z.string().max(200).regex(logoPath).or(z.literal('')).optional(),
    supplierName: z.string().trim().min(1).max(160),
    address: z.string().trim().min(1).max(500),
    phone: z.string().trim().max(50).default(''),
    email: z.string().trim().email().or(z.literal('')).default(''),
    gstRegistered: z.boolean().default(false),
    gstin: gstin.default(''),
    billPrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,8}$/)
      .default('REC'),
    financialYearOverride: z.string().trim().max(12).default(''),
    autoNumbering: z.boolean().default(true),
    paperSize: z.enum(['A5', 'A4']).default('A5'),
    footerNote: z.string().trim().max(300).default('Thank you for visiting.'),
    consultationExempt: z.boolean().default(false),
    consultationCode: z.string().regex(/^([0-9]{4,8})?$/).default(''),
    consultationReference: z.string().trim().max(200).default(''),
    packageExempt: z.boolean().default(false),
    packageCode: z.string().regex(/^([0-9]{4,8})?$/).default(''),
    packageReference: z.string().trim().max(200).default(''),
    approvalConfirmed: z.boolean().default(false),
  })
  .superRefine((b, ctx) => {
    if (b.gstRegistered && !b.gstin) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a valid 15-character GSTIN when GST Registered is Yes.',
        path: ['gstin'],
      });
    }
    for (const k of ['consultation', 'package']) {
      if (
        b[k + 'Exempt'] &&
        (!b.gstRegistered || !b.gstin || !b.approvalConfirmed || !b[k + 'Code'] || !b[k + 'Reference'])
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'GST registration, tax approval, SAC/HSN code and exemption reference are required for Bill of Supply.',
          path: [k + 'Exempt'],
        });
      }
    }
  });

export function financialYear(day) {
  const year = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0);
  return String(year).slice(-2) + String(year + 1).slice(-2);
}

function normalizeFY(override, day) {
  const raw = String(override || '').trim();
  if (/^\d{4}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{4})-(\d{2,4})$/);
  if (m) return m[1].slice(-2) + m[2].slice(-2);
  return financialYear(day);
}

export function billNumber(type, day, n, customPrefix = 'REC', fyOverride = '') {
  if (!Number.isInteger(n) || n < 1 || n > 9999999) {
    throw Error('Billing sequence exhausted');
  }
  const prefix =
    type === 'bill-of-supply'
      ? 'BOS'
      : type === 'tax-invoice'
        ? 'INV'
        : customPrefix || 'REC';
  return prefix + '-' + normalizeFY(fyOverride, day) + '-' + String(n).padStart(7, '0');
}

export async function activateEnrollmentFromBill(bill, actor, session) {
  if (!bill || bill.kind !== 'package' || !bill.consentConfirmed) return null;
  const paid = (bill.payments || []).reduce((n, p) => n + (p.amountPaise || 0), 0);
  if (paid < bill.amountPaise) return null;
  const existing = await Enrollment.find({ bill: bill._id }).session(session);
  if (existing.length) return existing[0];

  const a = await Appointment.findById(bill.appointment).session(session);
  const rx = a ? await Prescription.findOne({ appointment: a._id }).session(session) : null;
  const items = bill.lineItems?.length
    ? bill.lineItems
    : [
        {
          packageId: bill.packageId,
          name: bill.description,
          quantity: 1,
          amountPaise: bill.amountPaise,
          durationDays: bill.packageTerms?.durationDays || 30,
          includedVisits: bill.packageTerms?.includedVisits || 5,
          includedMedicines: bill.packageTerms?.includedMedicines || [],
        },
      ];

  const startDate = today();
  const created = [];
  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    const qty = Math.max(1, it.quantity || 1);
    const days = Math.max(1, (it.durationDays || 30) * qty);
    const end = new Date(startDate + 'T00:00:00Z');
    end.setUTCDate(end.getUTCDate() + days - 1);
    const [enrollment] = await Enrollment.create(
      [
        {
          bill: bill._id,
          lineItemIndex: idx,
          appointment: a?._id,
          prescription: rx?._id,
          doctor: a?.doctor,
          patient: bill.patient,
          packageId: it.packageId,
          packageName: it.name,
          quantity: qty,
          amountPaidPaise: items.length === 1 ? paid : it.amountPaise || 0,
          startDate,
          endDate: end.toISOString().slice(0, 10),
          visitLimit: Math.max(1, (it.includedVisits || 5) * qty),
          medicineAllowances: (it.includedMedicines || []).map((m) => ({
            medicine: m.medicine,
            quantity: m.quantity * qty,
            used: 0,
          })),
          status: 'active',
          activatedBy: actor,
          consentConfirmed: true,
        },
      ],
      { session },
    );
    created.push(enrollment);
    await AdminAudit.create(
      [
        {
          actor,
          action: 'auto-activate treatment: ' + it.name,
          target: 'enrollments',
          targetId: enrollment.id,
        },
      ],
      { session },
    );
  }
  return created[0] || null;
}

export async function issueBill(b, actor, fail, existingSession) {
  const issue = async (session) => {
    const a = await Appointment.findById(b.appointment).session(session);
    if (!a || !['confirmed', 'consulting', 'completed'].includes(a.status)) {
      throw fail(409, 'Appointment not confirmed');
    }
    await User.updateOne({ _id: a.doctor }, { $inc: { bookingVersion: 1 } }, { session });
    if (!a.token) {
      a.token = await nextDoctorToken(a.doctor, a.date, session);
      await a.save({ session });
    }
    const patient = await Patient.findById(a.patient).session(session);
    const doctor = await User.findById(a.doctor).session(session);
    if (!patient || !doctor) throw fail(409, 'Patient or doctor unavailable');
    let amountPaise = a.feePaise,
      description = 'Doctor consultation',
      packageTerms,
      packageId,
      lineItems = [];
    if (b.kind === 'consultation' && (b.packageId || b.items?.length)) {
      throw fail(400, 'Package not applicable to consultation');
    }
    if (b.kind === 'package') {
      const p = await Prescription.findOne({ appointment: a.id })
        .populate('package')
        .session(session);
      const choices = recommendedPackages(p);
      if (!choices.length) throw fail(400, 'No prescribed package');

      const requestedItems = b.items?.length
        ? b.items
        : [{ packageId: b.packageId || (choices.length === 1 ? String(choices[0].packageId) : ''), quantity: 1 }];

      if (!requestedItems[0]?.packageId) {
        throw fail(400, 'Select the treatment package to bill');
      }

      const existingPackageBills = await Bill.find({ appointment: a.id, kind: 'package' })
        .select('packageId lineItems.packageId')
        .session(session);
      const alreadyBilledIds = new Set();
      let legacyUnscopedBill = false;
      for (const eb of existingPackageBills) {
        if (eb.lineItems?.length) {
          eb.lineItems.forEach((li) => li.packageId && alreadyBilledIds.add(String(li.packageId)));
        } else if (eb.packageId) {
          alreadyBilledIds.add(String(eb.packageId));
        } else {
          legacyUnscopedBill = true;
        }
      }
      if (legacyUnscopedBill) throw fail(409, 'Bill already exists');

      let totalPkgPaise = 0;
      for (const reqItem of requestedItems) {
        const selected = choices.find(
          (x) => String(x.packageId) === String(reqItem.packageId),
        );
        if (!selected) throw fail(400, 'Package was not prescribed');
        if (alreadyBilledIds.has(String(selected.packageId))) {
          throw fail(409, 'Bill already exists for ' + selected.name);
        }
        alreadyBilledIds.add(String(selected.packageId));
        const q = Math.max(1, Number(reqItem.quantity) || 1);
        const lineAmt = selected.pricePaise * q;
        totalPkgPaise += lineAmt;
        lineItems.push({
          packageId: selected.packageId,
          name: selected.name,
          quantity: q,
          ratePaise: selected.pricePaise,
          amountPaise: lineAmt,
          durationDays: selected.durationDays,
          includedVisits: selected.includedVisits || 5,
          includedServices: selected.includedServices || [],
          includedMedicines: selected.includedMedicines.map((m) => ({
            medicine: m.medicine,
            quantity: m.quantity,
          })),
        });
      }

      amountPaise = totalPkgPaise;
      if (lineItems.length === 1) {
        const single = lineItems[0];
        packageId = single.packageId;
        description = single.quantity > 1 ? `${single.name} × ${single.quantity}` : single.name;
        packageTerms = {
          durationDays: single.durationDays * single.quantity,
          includedVisits: single.includedVisits * single.quantity,
          includedServices: single.includedServices,
          includedMedicines: single.includedMedicines.map((m) => ({
            medicine: m.medicine,
            quantity: m.quantity * single.quantity,
          })),
        };
      } else {
        description = lineItems
          .map((li) => (li.quantity > 1 ? `${li.name} × ${li.quantity}` : li.name))
          .join(', ');
      }
    }
    const discountPaise = b.discountPaise || 0;
    if (discountPaise > amountPaise) throw fail(400, 'Discount exceeds bill amount');
    const originalAmountPaise = amountPaise;
    amountPaise = Math.max(0, amountPaise - discountPaise);
    if (b.payments.reduce((s, p) => s + p.amountPaise, 0) > amountPaise) {
      throw fail(400, 'Overpayment');
    }
    if (
      b.kind === 'consultation' &&
      (await Bill.exists({ appointment: a.id, kind: 'consultation' }).session(session))
    ) {
      throw fail(409, 'Bill already exists');
    }
    const cfg = await BillingConfig.findOne({ key: 'primary' }).session(session);
    const site = await HospitalSettings.findOne({ key: 'primary' }).session(session);
    const prefixKey = b.kind === 'package' ? 'package' : 'consultation';
    const gstActive = Boolean((cfg?.gstRegistered ?? Boolean(cfg?.gstin)) && cfg?.gstin);
    const exempt = Boolean(
      gstActive &&
        cfg?.approvalConfirmed &&
        cfg?.[prefixKey + 'Exempt'] &&
        cfg?.[prefixKey + 'Code'] &&
        cfg?.[prefixKey + 'Reference'],
    );
    const documentType = exempt ? 'bill-of-supply' : gstActive ? 'tax-invoice' : 'internal';
    const issuedDate = today();
    const fy = normalizeFY(cfg?.financialYearOverride, issuedDate);
    const counter = await BillingCounter.findOneAndUpdate(
      { key: documentType + '-' + fy },
      { $inc: { value: 1 } },
      { upsert: true, new: true, session },
    );
    const documentNumber = billNumber(
      documentType,
      issuedDate,
      counter.value,
      cfg?.billPrefix || 'REC',
      cfg?.financialYearOverride,
    );
    const billReference = await allocateBillReferences(1, session);
    const [bill] = await Bill.create(
      [
        {
          billReference,
          appointment: a.id,
          kind: b.kind,
          packageId,
          patient: a.patient,
          description,
          amountPaise,
          originalAmountPaise,
          discountPaise,
          consentConfirmed: Boolean(b.consentConfirmed),
          packageTerms,
          lineItems,
          payments: b.payments
            .filter((p) => p.amountPaise > 0)
            .map((p) => ({ ...p, receivedBy: actor })),
          issuedBy: actor,
          documentNumber,
          documentType,
          paperSize: cfg?.paperSize === 'A4' ? 'A4' : 'A5',
          footerNote: cfg?.footerNote || 'Thank you for visiting.',
          issuedDate,
          supplierSnapshot: {
            name: cfg?.supplierName || site?.hospitalName || 'Hospital OS',
            address: cfg?.address || site?.address || '',
            phone: cfg?.phone || site?.phone || '',
            email: cfg?.email || site?.email || '',
            gstin: gstActive ? cfg.gstin : '',
            logo: cfg?.logo ?? (logoPath.test(site?.logo || '') ? site.logo : ''),
            signature: cfg?.signature || '',
          },
          patientSnapshot: {
            recordNumber: patient.recordNumber,
            name: patient.name,
            age: patient.age,
            mobile: patient.mobile,
            address: patient.address,
            gstin: b.recipientGSTIN || '',
          },
          doctorName: doctor.name,
          serviceCode: exempt ? cfg[prefixKey + 'Code'] : cfg?.[prefixKey + 'Code'] || '',
          exemptionReference: exempt ? cfg[prefixKey + 'Reference'] : '',
        },
      ],
      { session },
    );
    if (bill.kind === 'package') await activateEnrollmentFromBill(bill, actor, session);
    return bill;
  };
  return existingSession ? issue(existingSession) : mongoose.connection.transaction(issue);
}

export function mountBilling(app, { auth, fail, id }) {
  const validateImageAsset = async (url, label) => {
    if (!url) return;
    try {
      const bytes = await assetBytes(url);
      const image = new PDFDocument({ autoFirstPage: false }).openImage(bytes);
      if (!image || image.width > 3000 || image.height > 3000 || image.width < 1 || image.height < 1) {
        throw Error('Invalid dimensions');
      }
    } catch {
      throw fail(400, `Upload a valid PNG or JPEG ${label} up to 3000 × 3000 pixels.`);
    }
  };

  app.get('/api/billing-settings', auth('admin'), async (_, res) => {
    const c = await BillingConfig.findOne({ key: 'primary' }).lean();
    const site = await HospitalSettings.findOne({ key: 'primary' }).lean();
    const base = {
      supplierName: site?.hospitalName || 'Hospital OS',
      address: site?.address || '',
      phone: site?.phone || '',
      email: site?.email || '',
      gstRegistered: Boolean(c?.gstRegistered ?? c?.gstin),
      gstin: '',
      logo: logoPath.test(site?.logo || '') ? site.logo : '',
      signature: '',
      billPrefix: 'REC',
      financialYearOverride: financialYear(today()),
      autoNumbering: true,
      paperSize: 'A5',
      footerNote: 'Thank you for visiting.',
      consultationExempt: false,
      consultationCode: '',
      consultationReference: '',
      packageExempt: false,
      packageCode: '',
      packageReference: '',
      approvalConfirmed: false,
    };
    res.json({
      ...base,
      ...Object.fromEntries(
        Object.keys(base)
          .filter((k) => c?.[k] !== undefined && c?.[k] !== null)
          .map((k) => [k, c[k]]),
      ),
    });
  });

  app.put('/api/billing-settings', auth('admin'), async (req, res) => {
    const b = configSchema.parse(req.body);
    if (!b.gstRegistered) b.gstin = '';
    await validateImageAsset(b.logo, 'logo');
    await validateImageAsset(b.signature, 'signature');
    await mongoose.connection.transaction(async (session) => {
      await BillingConfig.updateOne(
        { key: 'primary' },
        { $set: { ...b, updatedBy: req.user.id } },
        { upsert: true, runValidators: true, session },
      );
      await AdminAudit.create(
        [
          {
            actor: req.user.id,
            action: 'update billing settings',
            target: 'billing-settings',
            targetId: 'primary',
          },
        ],
        { session },
      );
    });
    res.json(b);
  });

  const readableBill = async (req) => {
    const b = await Bill.findById(id.parse(req.params.id))
      .populate('patient', 'name age mobile address recordNumber')
      .populate('appointment', 'date slot slotEnd token status doctor');
    if (
      !b ||
      (req.user.role === 'doctor' &&
        String(b.appointment?.doctor) !== String(req.user.id) &&
        String(b.issuedBy) !== String(req.user.id))
    ) {
      throw fail(404, 'Bill not found');
    }
    return b;
  };

  app.get('/api/bills/:id', auth('admin', 'receptionist', 'accountant', 'doctor'), async (req, res) =>
    res.json(await readableBill(req)),
  );

  app.get('/api/bills/:id/pdf', auth('admin', 'receptionist', 'accountant', 'doctor'), async (req, res) => {
    const b = await readableBill(req);
    const p = b.patientSnapshot?.name ? b.patientSnapshot : b.patient;
    const s = b.supplierSnapshot || {};
    const statutory = b.documentType === 'bill-of-supply' && b.documentNumber && s.gstin;
    const taxInvoice = b.documentType === 'tax-invoice' && b.documentNumber && s.gstin;
    const title = taxInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY';
    const doc = new PDFDocument({ size: b.paperSize === 'A4' ? 'A4' : 'A5', margin: 26 });
    res.attachment((b.documentNumber || b.id) + '.pdf');
    res.type('application/pdf');
    doc.pipe(res);

    const x = 26,
      w = doc.page.width - 52,
      gap = 12,
      col = (w - gap) / 2,
      ink = '#222635',
      muted = '#575b66',
      rule = '#d4d6df',
      pale = '#e9eef3';
    const str = (v) => String(v ?? '—');
    const inr = (n) => 'INR ' + ((n || 0) / 100).toFixed(2);
    const fmt = (v) => {
      const d = String(v || '').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : d || '—';
    };
    const font = (bold, size, color = ink) =>
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
    const text = (v, xx, yy, ww, bold = false, size = 9, align = 'left', color = ink) => {
      font(bold, size, color);
      const value = str(v),
        h = doc.heightOfString(value, { width: ww });
      doc.text(value, xx, yy, { width: ww, align, lineBreak: true });
      return h;
    };
    const line = (yy) => doc.strokeColor(rule).moveTo(x, yy).lineTo(x + w, yy).stroke();
    let y = 26;
    const ensure = (h) => {
      if (y + h > doc.page.height - 26) {
        doc.addPage();
        y = 26;
        text(title + ' — ' + (b.documentNumber || 'Not assigned'), x, y, w, true, 10);
        y += 18;
      }
    };
    const center = (v, bold, size) => {
      y += text(v, x, y, w, bold, size, 'center') + 2;
    };
    const received = b.payments.reduce((n, p) => n + p.amountPaise, 0),
      due = b.amountPaise - received,
      status =
        b.amountPaise === 0 ? 'NO CHARGE' : due === 0 ? 'PAID' : received ? 'PARTIAL' : 'UNPAID';

    let hasLogo = false;
    const headerY = y;
    if (s.logo) {
      try {
        const bytes = await assetBytes(s.logo);
        if (bytes) {
          const image = doc.openImage(bytes);
          if (image.width <= 3000 && image.height <= 3000) {
            doc.image(bytes, x, headerY, { fit: [48, 48], align: 'center', valign: 'center' });
            hasLogo = true;
          }
        }
      } catch {
        /* Missing historical asset must not prevent printing. */
      }
    }
    const headerX = x + (hasLogo ? 58 : 0),
      headerW = w - (hasLogo ? 58 : 0),
      headerAlign = hasLogo ? 'left' : 'center';
    const headerText = (v, bold, size) => {
      y += text(v, headerX, y, headerW, bold, size, headerAlign) + 2;
    };
    headerText(s.name || 'Hospital OS', true, 17);
    if (s.address) headerText(s.address, false, 9);
    const contact = [
      s.phone ? 'Tel: ' + s.phone : '',
      s.email ? s.email : '',
      (statutory || taxInvoice) && s.gstin ? 'GSTIN: ' + s.gstin : '',
    ]
      .filter(Boolean)
      .join(' | ');
    if (contact) headerText(contact, false, 8);
    y = Math.max(y, headerY + (hasLogo ? 48 : 0)) + 7;
    doc.strokeColor('#273b52').lineWidth(1.4).moveTo(x, y).lineTo(x + w, y).stroke();
    doc.lineWidth(1);
    y += 7;
    center(title, true, 14);
    y += 4;

    doc.rect(x, y, w, 21).fill(pale);
    text(b.kind === 'package' ? 'TREATMENT PACKAGE' : 'OPD / CONSULTATION', x + 6, y + 5, w - 90, true, 9);
    text(status, x + w - 84, y + 5, 78, true, 9, 'right');
    y += 24;
    if (!statutory && !taxInvoice) {
      y += text('Not a statutory tax document', x, y, w, false, 8, 'left', muted) + 4;
    }

    const refrow = [
      ['Bill number', b.documentNumber || 'Not assigned'],
      ['Bill reference', formatBillReference(b)],
      ['Issue date', fmt(b.issuedDate || b.createdAt.toISOString())],
    ];
    const widths = [w * 0.48, w * 0.23, w * 0.29];
    let offset = x,
      refH = 0;
    for (let i = 0; i < refrow.length; i++) {
      const [k, v] = refrow[i],
        ww = widths[i] - 5,
        h1 = text(k, offset, y, ww, false, 8, 'left', muted),
        h2 = text(v, offset, y + h1 + 2, ww, true, 9);
      refH = Math.max(refH, h1 + h2 + 2);
      offset += widths[i];
    }
    y += refH + 8;
    line(y);
    y += 7;

    const patientRows = [
      ['UHID', formatRecordId({ recordNumber: b.patientSnapshot?.recordNumber ?? b.patient?.recordNumber }, 'UHID-')],
      ['Patient name', p?.name],
      ['Age', p?.age],
      ['Mobile', p?.mobile],
      ...(p?.address ? [['Address', p.address]] : []),
      ...(p?.gstin ? [['Recipient GSTIN', p.gstin]] : []),
    ];
    const visitRows = [
      ['Doctor', b.doctorName],
      ...(b.appointment?.date
        ? [
            ['Appointment date', fmt(b.appointment.date)],
            [
              'Time (IST)',
              b.appointment.slot
                ? b.appointment.slot + (b.appointment.slotEnd ? ' - ' + b.appointment.slotEnd : '')
                : 'Walk-in',
            ],
            ['Visit status', b.appointment.status],
          ]
        : []),
    ];
    const measureRows = (rows) =>
      rows.reduce((n, [k, v]) => {
        font(false, 8);
        const a = doc.heightOfString(k, { width: col * 0.43 });
        font(true, 9);
        return n + Math.max(a, doc.heightOfString(str(v), { width: col * 0.57 - 5 })) + 4;
      }, 0);
    const fields = (rows, xx, yy) => {
      for (const [k, v] of rows) {
        const h1 = text(k, xx, yy, col * 0.43, false, 8, 'left', muted),
          h2 = text(v, xx + col * 0.43 + 5, yy, col * 0.57 - 5, true, 9);
        yy += Math.max(h1, h2) + 4;
      }
      return yy;
    };
    const detailHeight = 16 + Math.max(measureRows(patientRows), measureRows(visitRows) + (b.appointment?.date ? 26 : 0));
    if (detailHeight < doc.page.height - 70) ensure(detailHeight);
    text('PATIENT DETAILS', x, y, col, true, 9);
    text('VISIT DETAILS', x + col + gap, y, col, true, 9);
    const leftEnd = fields(patientRows, x, y + 16);
    let rightEnd = fields(visitRows, x + col + gap, y + 16);
    if (b.appointment?.date) {
      doc.rect(x + col + gap, rightEnd, col, 24).fill(pale);
      text('Doctor token number', x + col + gap + 5, rightEnd + 7, col - 48, false, 8);
      text(
        b.appointment.token ? String(b.appointment.token).padStart(3, '0') : '—',
        x + w - 42,
        rightEnd + 3,
        37,
        true,
        14,
        'right',
      );
      rightEnd += 26;
    }
    y = Math.max(leftEnd, rightEnd) + 6;
    line(y);
    y += 8;

    const sw = [w * 0.48, w * 0.08, w * 0.22, w * 0.22];
    const pdfLines = b.lineItems?.length
      ? b.lineItems.map((li) => [
          li.name +
            ((statutory || taxInvoice) && b.serviceCode ? '\nSAC / HSN: ' + b.serviceCode : '') +
            (li.durationDays ? '\nDuration: ' + li.durationDays + ' days' : ''),
          String(li.quantity || 1),
          inr(li.ratePaise),
          inr(li.amountPaise),
        ])
      : [
          [
            (b.description || 'Hospital service') +
              ((statutory || taxInvoice) && b.serviceCode ? '\nSAC / HSN: ' + b.serviceCode : '') +
              (b.packageTerms?.durationDays ? '\nDuration: ' + b.packageTerms.durationDays + ' days' : ''),
            '1',
            inr(b.amountPaise),
            inr(b.amountPaise),
          ],
        ];
    ensure(22 + pdfLines.length * 24);
    doc.rect(x, y, w, 20).fill(pale);
    offset = x;
    ['Service description', 'Qty', 'Rate', 'Amount'].forEach((v, i) => {
      text(v, offset + 5, y + 5, sw[i] - 10, true, 8, i ? 'right' : 'left');
      offset += sw[i];
    });
    y += 20;
    for (const rowCells of pdfLines) {
      font(false, 9);
      const rowH = Math.max(24, doc.heightOfString(rowCells[0], { width: sw[0] - 10 }) + 10);
      ensure(rowH);
      offset = x;
      rowCells.forEach((v, i) => {
        text(v, offset + 5, y + 5, sw[i] - 10, false, 9, i ? 'right' : 'left');
        offset += sw[i];
      });
      y += rowH;
      line(y);
    }
    y += 6;

    if (statutory && b.exemptionReference) {
      font(false, 8);
      ensure(doc.heightOfString('Exemption: ' + b.exemptionReference, { width: w }) + 6);
      y += text('Exemption: ' + b.exemptionReference, x, y, w, false, 8) + 6;
    }

    ensure(130);
    const top = y;
    doc.rect(x, top, col, 66).strokeColor(rule).stroke();
    doc.rect(x + col + gap, top, col, 66).strokeColor(rule).stroke();
    text('PAYMENT BREAKDOWN', x + 6, top + 6, col - 12, true, 8);
    const pairs = (k, v, xx, yy, bold = false) => {
      text(k, xx + 6, yy, col * 0.49 - 6, bold, 9);
      text(v, xx + col * 0.49, yy, col * 0.51 - 6, true, 9, 'right');
    };
    ['cash', 'upi', 'card'].forEach((mode, i) =>
      pairs(
        mode.toUpperCase(),
        inr(b.payments.filter((p) => p.mode === mode).reduce((n, p) => n + p.amountPaise, 0)),
        x,
        top + 20 + i * 13,
      ),
    );
    pairs('Total amount', inr(b.amountPaise), x + col + gap, top + 8);
    pairs('Received', inr(received), x + col + gap, top + 24);
    doc.strokeColor(rule).moveTo(x + col + gap + 6, top + 39).lineTo(x + w - 6, top + 39).stroke();
    pairs('Balance due', inr(due), x + col + gap, top + 46, true);
    y = top + 84;

    const footerNote = b.footerNote || 'Thank you for visiting.';
    text(footerNote + '\nPayment balance as of ' + fmt(today()), x, y, col, false, 8, 'left', muted);
    const authorityH = text('For ' + (s.name || 'Hospital OS'), x + col + gap, y, col, true, 8, 'center');
    let signY = y + authorityH + 20;
    if (s.signature) {
      try {
        const sigBytes = await assetBytes(s.signature);
        if (sigBytes) {
          const sigImg = doc.openImage(sigBytes);
          if (sigImg.width <= 3000 && sigImg.height <= 3000) {
            doc.image(sigBytes, x + col + gap + (col - 80) / 2, y + authorityH + 2, {
              fit: [80, 24],
              align: 'center',
              valign: 'bottom',
            });
            signY = y + authorityH + 28;
          }
        }
      } catch {
        /* Missing historical signature must not prevent printing. */
      }
    }
    doc.strokeColor(rule).moveTo(x + col + gap, signY).lineTo(x + w, signY).stroke();
    text('Authorised signature', x + col + gap, signY + 4, col, false, 8, 'center', muted);
    doc.end();
  });
}
