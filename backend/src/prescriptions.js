import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  Appointment,
  Disease,
  Medicine,
  TreatmentPackage,
  Prescription,
  Enrollment,
  HospitalSettings,
  BillingConfig,
  AdminAudit,
} from './models.js';
import { formatRecordId } from './recordSequence.js';

const logoPath = /^\/media\/[0-9a-f-]+\.(png|jpg|webp)$/;

async function readAsset(url) {
  if (!logoPath.test(url || '')) return null;
  try {
    const bytes = await readFile(
      path.join(path.resolve(process.env.MEDIA_DIR || 'uploads'), path.basename(url)),
    );
    return bytes.length <= 5 * 1024 * 1024 ? bytes : null;
  } catch {
    return null;
  }
}

const optStr = (max = 2000) => z.string().trim().max(max).optional().default('');

const vitalsSchema = z
  .object({
    bp: optStr(40),
    pulse: optStr(40),
    temp: optStr(40),
    spo2: optStr(40),
    weight: optStr(40),
    height: optStr(40),
  })
  .optional()
  .default({});

const clinicalSchema = z
  .object({
    chiefComplaints: optStr(2000),
    symptoms: optStr(2000),
    medicalHistory: optStr(2000),
    allergies: optStr(1000),
    examinationFindings: optStr(2000),
    investigations: optStr(2000),
    treatmentPlan: optStr(2000),
    advice: optStr(2000),
    dietaryAdvice: optStr(2000),
    precautions: optStr(2000),
    followUp: optStr(2000),
    nextVisitDate: z
      .string()
      .trim()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/)
      .optional()
      .default(''),
  })
  .optional()
  .default({});

export function mountPrescriptions(app, { authExact, fail, id, qty }) {
  const medLineSchema = z.object({
    medicine: id,
    genericName: optStr(160),
    strength: optStr(80),
    dosage: optStr(80),
    frequency: optStr(80),
    timing: optStr(60),
    duration: optStr(80),
    quantity: qty,
    instructions: z.string().trim().min(1).max(1000),
  });

  const rxBodySchema = z.object({
    appointment: id,
    activeEnrollment: id.optional(),
    status: z.enum(['draft', 'finalized']).optional().default('finalized'),
    diagnoses: z.array(id).min(1),
    notes: z.string().max(4000).optional().default(''),
    vitals: vitalsSchema,
    clinical: clinicalSchema,
    medicines: z.array(medLineSchema),
    package: id.optional(),
    packages: z.array(id).max(30).optional(),
  });

  const buildSnapshots = async (a, doctorUser, session) => {
    const [site, billCfg] = await Promise.all([
      HospitalSettings.findOne({ key: 'primary' }).session(session).lean(),
      BillingConfig.findOne({ key: 'primary' }).session(session).lean(),
    ]);
    await a.populate('patient');
    const pt = a.patient;
    return {
      patientSnapshot: pt
        ? {
            recordNumber: pt.recordNumber,
            name: pt.name,
            age: pt.age,
            gender: pt.gender || '',
            mobile: pt.mobile,
            address: pt.address,
          }
        : undefined,
      doctorSnapshot: {
        name: doctorUser.name,
        qualification: doctorUser.qualification || '',
        department: doctorUser.department || '',
        registrationNumber: doctorUser.registrationNumber || '',
        signature: doctorUser.signature || '',
      },
      hospitalSnapshot: {
        name: site?.hospitalName || billCfg?.supplierName || 'Hospital OS',
        address: site?.address || billCfg?.address || '',
        phone: site?.phone || billCfg?.phone || '',
        email: site?.email || billCfg?.email || '',
        website: '',
        logo: site?.logo || billCfg?.logo || '',
      },
    };
  };

  app.post('/api/prescriptions', authExact('admin', 'doctor'), async (req, res) => {
    const b = rxBodySchema.parse(req.body);
    if (b.package && b.packages) throw fail(400, 'Use one package selection format');
    const packageIds = b.packages ?? (b.package ? [b.package] : []);
    if (new Set(packageIds).size !== packageIds.length) {
      throw fail(400, 'Duplicate treatment package');
    }
    if (new Set(b.medicines.map((m) => m.medicine)).size !== b.medicines.length) {
      throw fail(400, 'Duplicate medicine');
    }

    const p = await mongoose.connection.transaction(async (session) => {
      const scope = req.user.role === 'doctor' ? { doctor: req.user.id } : {};
      const a =
        b.status === 'finalized'
          ? await Appointment.findOneAndUpdate(
              { _id: b.appointment, ...scope, status: 'consulting' },
              { $set: { status: 'completed' } },
              { session, new: true },
            )
          : await Appointment.findOne({
              _id: b.appointment,
              ...scope,
              status: 'consulting',
            }).session(session);
      if (!a) throw fail(409, 'Appointment not available');

      if (
        (await Disease.countDocuments({ _id: { $in: b.diagnoses }, active: true }).session(
          session,
        )) !== new Set(b.diagnoses).size
      ) {
        throw fail(400, 'Invalid diagnosis');
      }
      if (
        (await Medicine.countDocuments({
          _id: { $in: b.medicines.map((m) => m.medicine) },
          active: true,
        }).session(session)) !== b.medicines.length
      ) {
        throw fail(400, 'Invalid medicine');
      }
      const selected = await TreatmentPackage.find({
        _id: { $in: packageIds },
        active: true,
      }).session(session);
      if (selected.length !== packageIds.length) throw fail(400, 'Invalid package');

      if (b.status === 'finalized' && b.activeEnrollment) {
        const enr = await Enrollment.findById(b.activeEnrollment).session(session);
        if (!enr || String(enr.patient) !== String(a.patient)) {
          throw fail(404, 'Active treatment not found for this patient');
        }
        if (enr.status === 'cancelled') throw fail(409, 'Treatment has been cancelled');
        if (a.date < enr.startDate || a.date > enr.endDate) {
          throw fail(409, 'Treatment package has expired');
        }
        if (enr.visits.some((v) => String(v.appointment) === String(a.id))) {
          throw fail(409, 'Visit already deducted for this appointment');
        }
        if (enr.visits.length >= enr.visitLimit) {
          throw fail(409, 'No remaining visits in this treatment package');
        }
        enr.visits.push({ appointment: a.id, recordedBy: req.user.id });
        if (enr.visits.length >= enr.visitLimit) enr.status = 'completed';
        await enr.save({ session });
      }

      const snapshots = packageIds.map((pid) => {
        const pkg = selected.find((x) => x.id === pid);
        return {
          packageId: pkg.id,
          name: pkg.name,
          pricePaise: pkg.pricePaise,
          durationDays: pkg.durationDays,
          includedVisits: pkg.includedVisits || 5,
          includedServices: pkg.includedServices || [],
          includedMedicines: pkg.includedMedicines.map((m) => ({
            medicine: m.medicine,
            quantity: m.quantity,
          })),
        };
      });

      const docSnapshots = await buildSnapshots(a, req.user, session);
      const { packages, package: legacy, ...clinicalData } = b;
      const existingDraft = await Prescription.findOne({
        appointment: a.id,
        status: 'draft',
      }).session(session);

      if (existingDraft) {
        Object.assign(existingDraft, {
          ...clinicalData,
          package: packageIds.length === 1 ? packageIds[0] : undefined,
          packageSelections: snapshots,
          ...docSnapshots,
        });
        await existingDraft.save({ session });
        return existingDraft;
      }

      const [created] = await Prescription.create(
        [
          {
            ...clinicalData,
            package: packageIds.length === 1 ? packageIds[0] : undefined,
            packageSelections: snapshots,
            doctor: req.user.id,
            ...docSnapshots,
          },
        ],
        { session },
      );
      return created;
    });

    res.status(201).json(p);
  });

  app.patch('/api/prescriptions/:id', authExact('admin', 'doctor'), async (req, res) => {
    const key = id.parse(req.params.id);
    const b = rxBodySchema.omit({ appointment: true }).parse(req.body);
    const packageIds = b.packages ?? (b.package ? [b.package] : []);
    if (new Set(packageIds).size !== packageIds.length) {
      throw fail(400, 'Duplicate treatment package');
    }
    if (new Set(b.medicines.map((m) => m.medicine)).size !== b.medicines.length) {
      throw fail(400, 'Duplicate medicine');
    }

    const updated = await mongoose.connection.transaction(async (session) => {
      const rxScope = req.user.role === 'doctor' ? { doctor: req.user.id } : {};
      const rx = await Prescription.findOne({ _id: key, ...rxScope }).session(session);
      if (!rx) throw fail(404, 'Prescription not found');
      if (rx.status !== 'draft') {
        throw fail(409, 'Finalized prescriptions cannot be overwritten; use amendment');
      }
      if (
        (await Disease.countDocuments({ _id: { $in: b.diagnoses }, active: true }).session(
          session,
        )) !== new Set(b.diagnoses).size
      ) {
        throw fail(400, 'Invalid diagnosis');
      }
      if (
        (await Medicine.countDocuments({
          _id: { $in: b.medicines.map((m) => m.medicine) },
          active: true,
        }).session(session)) !== b.medicines.length
      ) {
        throw fail(400, 'Invalid medicine');
      }
      const selected = await TreatmentPackage.find({
        _id: { $in: packageIds },
        active: true,
      }).session(session);
      if (selected.length !== packageIds.length) throw fail(400, 'Invalid package');

      const a =
        b.status === 'finalized'
          ? await Appointment.findOneAndUpdate(
              { _id: rx.appointment, doctor: req.user.id, status: 'consulting' },
              { $set: { status: 'completed' } },
              { session, new: true },
            )
          : await Appointment.findById(rx.appointment).session(session);
      if (!a) throw fail(409, 'Appointment not available');

      const snapshots = packageIds.map((pid) => {
        const pkg = selected.find((x) => x.id === pid);
        return {
          packageId: pkg.id,
          name: pkg.name,
          pricePaise: pkg.pricePaise,
          durationDays: pkg.durationDays,
          includedVisits: pkg.includedVisits || 5,
          includedServices: pkg.includedServices || [],
          includedMedicines: pkg.includedMedicines.map((m) => ({
            medicine: m.medicine,
            quantity: m.quantity,
          })),
        };
      });
      const docSnapshots = await buildSnapshots(a, req.user, session);
      Object.assign(rx, {
        diagnoses: b.diagnoses,
        notes: b.notes,
        vitals: b.vitals,
        clinical: b.clinical,
        medicines: b.medicines,
        status: b.status,
        activeEnrollment: b.activeEnrollment,
        package: packageIds.length === 1 ? packageIds[0] : undefined,
        packageSelections: snapshots,
        ...docSnapshots,
      });
      await rx.save({ session });
      return rx;
    });
    res.json(updated);
  });

  app.post('/api/prescriptions/:id/amend', authExact('admin', 'doctor'), async (req, res) => {
    const key = id.parse(req.params.id);
    const b = rxBodySchema
      .omit({ appointment: true, status: true })
      .extend({ reason: z.string().trim().min(3).max(500) })
      .parse(req.body);
    const packageIds = b.packages ?? (b.package ? [b.package] : []);
    if (new Set(packageIds).size !== packageIds.length) {
      throw fail(400, 'Duplicate treatment package');
    }
    if (new Set(b.medicines.map((m) => m.medicine)).size !== b.medicines.length) {
      throw fail(400, 'Duplicate medicine');
    }

    const updated = await mongoose.connection.transaction(async (session) => {
      const rxScope = req.user.role === 'doctor' ? { doctor: req.user.id } : {};
      const rx = await Prescription.findOne({ _id: key, ...rxScope }).session(session);
      if (!rx) throw fail(404, 'Prescription not found');
      if (rx.status === 'draft') {
        throw fail(409, 'Draft prescriptions can be edited directly without amendment');
      }
      if (
        (await Disease.countDocuments({ _id: { $in: b.diagnoses }, active: true }).session(
          session,
        )) !== new Set(b.diagnoses).size
      ) {
        throw fail(400, 'Invalid diagnosis');
      }
      if (
        (await Medicine.countDocuments({
          _id: { $in: b.medicines.map((m) => m.medicine) },
          active: true,
        }).session(session)) !== b.medicines.length
      ) {
        throw fail(400, 'Invalid medicine');
      }
      const selected = await TreatmentPackage.find({
        _id: { $in: packageIds },
        active: true,
      }).session(session);
      if (selected.length !== packageIds.length) throw fail(400, 'Invalid package');

      rx.amendments.push({
        version: rx.version || 1,
        amendedBy: req.user.id,
        reason: b.reason,
        snapshot: {
          diagnoses: rx.diagnoses,
          notes: rx.notes,
          vitals: rx.vitals,
          clinical: rx.clinical,
          medicines: rx.medicines,
          packageSelections: rx.packageSelections,
        },
      });
      rx.version = (rx.version || 1) + 1;
      rx.status = 'amended';
      rx.diagnoses = b.diagnoses;
      rx.notes = b.notes;
      rx.vitals = b.vitals;
      rx.clinical = b.clinical;
      rx.medicines = b.medicines;
      rx.package = packageIds.length === 1 ? packageIds[0] : undefined;
      rx.packageSelections = packageIds.map((pid) => {
        const pkg = selected.find((x) => x.id === pid);
        return {
          packageId: pkg.id,
          name: pkg.name,
          pricePaise: pkg.pricePaise,
          durationDays: pkg.durationDays,
          includedVisits: pkg.includedVisits || 5,
          includedServices: pkg.includedServices || [],
          includedMedicines: pkg.includedMedicines.map((m) => ({
            medicine: m.medicine,
            quantity: m.quantity,
          })),
        };
      });
      await rx.save({ session });
      await AdminAudit.create(
        [
          {
            actor: req.user.id,
            action: 'amend prescription v' + rx.version + ': ' + b.reason,
            target: 'prescriptions',
            targetId: key,
          },
        ],
        { session },
      );
      return rx;
    });
    res.json(updated);
  });

  app.get(
    '/api/prescriptions',
    authExact('admin', 'doctor', 'pharmacist', 'receptionist'),
    async (req, res) => {
      const role = req.user.role;
      const filter =
        role === 'doctor'
          ? { doctor: req.user.id }
          : ['pharmacist', 'receptionist'].includes(role)
            ? { status: { $ne: 'draft' } }
            : {};
      const query = Prescription.find(filter)
        .populate({
          path: 'appointment',
          select: 'patient date slot slotEnd token recordNumber',
          populate: {
            path: 'patient',
            select: 'name age gender mobile address recordNumber',
          },
        })
        .populate('doctor', 'name qualification department registrationNumber signature')
        .populate('diagnoses', 'name')
        .populate('medicines.medicine', 'name strength medicineType batch unit')
        .populate('package', 'name durationDays includedVisits')
        .sort({ createdAt: -1 })
        .limit(500);
      const rows = await query.lean();
      if (role === 'receptionist') {
        return res.json(
          rows.map((p) => ({
            _id: p._id,
            recordNumber: p.recordNumber,
            status: p.status || 'finalized',
            version: p.version || 1,
            createdAt: p.createdAt,
            appointment: p.appointment,
            doctor: p.doctor,
            doctorSnapshot: p.doctorSnapshot,
            patientSnapshot: p.patientSnapshot,
            diagnoses: [],
            medicines: [],
          })),
        );
      }
      res.json(rows);
    },
  );

  const loadReadableRx = async (req) => {
    const p = await Prescription.findById(id.parse(req.params.id))
      .populate({
        path: 'appointment',
        select: 'patient date slot slotEnd token recordNumber',
        populate: {
          path: 'patient',
          select: 'name age gender mobile address recordNumber',
        },
      })
      .populate('doctor', 'name qualification department registrationNumber signature')
      .populate('diagnoses', 'name')
      .populate('medicines.medicine', 'name strength medicineType batch unit')
      .populate('package', 'name durationDays includedVisits')
      .lean();
    if (!p) throw fail(404, 'Prescription unavailable');
    if (req.user.role === 'doctor' && String(p.doctor?._id || p.doctor) !== String(req.user.id)) {
      throw fail(404, 'Prescription unavailable');
    }
    if (['pharmacist', 'receptionist'].includes(req.user.role) && p.status === 'draft') {
      throw fail(403, 'Draft prescriptions cannot be printed or dispensed');
    }
    return p;
  };

  app.get(
    '/api/prescriptions/summary',
    authExact('admin', 'doctor', 'receptionist'),
    async (req, res) => {
      const role = req.user.role;
      const base =
        role === 'doctor'
          ? { doctor: req.user.id }
          : role === 'receptionist'
            ? { status: { $ne: 'draft' } }
            : {};
      const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const start = new Date(day + 'T00:00:00+05:30');
      const end = new Date(start.getTime() + 86400000);
      const [totalPrescriptions, todaysPrescriptions, withMedicines, withoutMedicines] =
        await Promise.all([
          Prescription.countDocuments(base),
          Prescription.countDocuments({ ...base, createdAt: { $gte: start, $lt: end } }),
          Prescription.countDocuments({ ...base, 'medicines.0': { $exists: true } }),
          Prescription.countDocuments({ ...base, 'medicines.0': { $exists: false } }),
        ]);
      res.json({
        totalPrescriptions,
        todaysPrescriptions,
        withMedicines,
        withoutMedicines,
      });
    },
  );

  app.get(
    '/api/prescriptions/:id',
    authExact('admin', 'doctor', 'pharmacist', 'receptionist'),
    async (req, res) => {
      const p = await loadReadableRx(req);
      const [site, billCfg] = await Promise.all([
        HospitalSettings.findOne({ key: 'primary' }).lean(),
        BillingConfig.findOne({ key: 'primary' }).lean(),
      ]);
      const pt = p.patientSnapshot?.name ? p.patientSnapshot : p.appointment?.patient;
      const docInfo = p.doctorSnapshot?.name ? p.doctorSnapshot : p.doctor;
      res.json({
        ...p,
        hospitalSnapshot: {
          name: p.hospitalSnapshot?.name || site?.hospitalName || billCfg?.supplierName || 'Hospital OS',
          address: p.hospitalSnapshot?.address || site?.address || billCfg?.address || '',
          phone: p.hospitalSnapshot?.phone || site?.phone || billCfg?.phone || '',
          email: p.hospitalSnapshot?.email || site?.email || billCfg?.email || '',
          website: p.hospitalSnapshot?.website || '',
          logo: p.hospitalSnapshot?.logo || site?.logo || billCfg?.logo || '',
        },
        patientSnapshot: pt
          ? {
              recordNumber: pt.recordNumber ?? p.appointment?.patient?.recordNumber,
              name: pt.name,
              age: pt.age,
              gender: pt.gender || '',
              mobile: pt.mobile,
              address: pt.address,
            }
          : p.patientSnapshot,
        doctorSnapshot: docInfo
          ? {
              name: docInfo.name,
              qualification: docInfo.qualification || '',
              department: docInfo.department || '',
              registrationNumber: docInfo.registrationNumber || '',
              signature: docInfo.signature || '',
            }
          : p.doctorSnapshot,
      });
    },
  );

  app.get(
    '/api/prescriptions/:id/pdf',
    authExact('admin', 'doctor', 'receptionist'),
    async (req, res) => {
      const p = await loadReadableRx(req);
      const [site, billCfg] = await Promise.all([
        HospitalSettings.findOne({ key: 'primary' }).lean(),
        BillingConfig.findOne({ key: 'primary' }).lean(),
      ]);
      const hosp = {
        name:
          p.hospitalSnapshot?.name ||
          site?.hospitalName ||
          billCfg?.supplierName ||
          'Hospital OS',
        address: p.hospitalSnapshot?.address || site?.address || billCfg?.address || '',
        phone: p.hospitalSnapshot?.phone || site?.phone || billCfg?.phone || '',
        email: p.hospitalSnapshot?.email || site?.email || billCfg?.email || '',
        website: p.hospitalSnapshot?.website || '',
        logo: p.hospitalSnapshot?.logo || site?.logo || billCfg?.logo || '',
      };
      const pt = p.patientSnapshot?.name
        ? p.patientSnapshot
        : p.appointment?.patient || {};
      const docInfo = p.doctorSnapshot?.name ? p.doctorSnapshot : p.doctor || {};
      const uhid = formatRecordId(
        { recordNumber: pt.recordNumber ?? p.appointment?.patient?.recordNumber },
        'UHID-',
      );
      const rxId = formatRecordId(p, 'RX-');
      const aptId = p.appointment ? formatRecordId(p.appointment, 'APT-') : '—';
      const visitDate = p.appointment?.date || (p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : '—');
      const fmtD = (v) =>
        /^\d{4}-\d{2}-\d{2}$/.test(String(v || '').slice(0, 10))
          ? String(v).slice(0, 10).split('-').reverse().join('/')
          : String(v || '—');

      res.set('Cache-Control', 'no-store');
      res.attachment('Prescription-' + rxId + '-' + uhid + '.pdf');
      res.type('application/pdf');

      // Exact A4 Portrait (210 × 297 mm = 595.28 × 841.89 pt), 12–15 mm (~38 pt) margins
      const doc = new PDFDocument({
        size: 'A4',
        margin: 38,
        bufferPages: true,
      });
      doc.pipe(res);

      const x = 38;
      const W = doc.page.width - 76; // ~519.28 pt
      const bottomLimit = doc.page.height - 52;
      const navy = '#0B1F3A';
      const ink = '#102E48';
      const teal = '#0891B2';
      const muted = '#526577';
      const border = '#DCE5ED';
      const tint = '#F4F8FC';

      const setFont = (bold, size, color = ink) =>
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
      const drawText = (val, xx, yy, ww, bold = false, size = 9, color = ink, align = 'left') => {
        setFont(bold, size, color);
        const s = String(val ?? '—');
        const h = doc.heightOfString(s, { width: ww });
        doc.text(s, xx, yy, { width: ww, align, lineBreak: true });
        return h;
      };

      // --- 1. LETTERHEAD ---
      let y = 36;
      let hasLogo = false;
      if (hosp.logo) {
        const logoBytes = await readAsset(hosp.logo);
        if (logoBytes) {
          try {
            const img = doc.openImage(logoBytes);
            if (img.width <= 3000 && img.height <= 3000) {
              doc.image(logoBytes, x, y, { fit: [68, 68], align: 'left', valign: 'center' });
              hasLogo = true;
            }
          } catch {}
        }
      }
      const lx = x + (hasLogo ? 80 : 0);
      const lw = W - (hasLogo ? 80 : 0);
      let hy = y;
      hy += drawText(hosp.name, lx, hy, lw, true, 18, navy) + 2;
      if (hosp.address) hy += drawText(hosp.address, lx, hy, lw, false, 9, muted) + 2;
      const contactLine = [
        hosp.phone ? 'Tel: ' + hosp.phone : '',
        hosp.email ? hosp.email : '',
        hosp.website ? hosp.website : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      if (contactLine) hy += drawText(contactLine, lx, hy, lw, false, 8.5, muted) + 2;
      y = Math.max(hy, y + (hasLogo ? 70 : 0)) + 6;
      doc.strokeColor(navy).lineWidth(1.6).moveTo(x, y).lineTo(x + W, y).stroke();
      doc.lineWidth(1);
      y += 6;
      y += drawText('BILL OF SUPPLY', x, y, W, true, 11, navy, 'center') + 4;
      doc.strokeColor(border).moveTo(x, y).lineTo(x + W, y).stroke();
      y += 8;

      // --- 2. DOCTOR & PRESCRIPTION IDENTIFIER BAR ---
      const docRight = [
        'Rx ID: ' + rxId + (p.version > 1 ? ' (v' + p.version + ')' : ''),
        'Apt ID: ' + aptId,
        'Date: ' + fmtD(visitDate),
      ].join('   |   ');
      const dLeftW = W * 0.56;
      const dRightW = W * 0.42;
      let dyL = drawText(docInfo.name || 'Doctor', x, y, dLeftW, true, 11, navy);
      const qualLine = [docInfo.qualification, docInfo.department].filter(Boolean).join(' · ');
      if (qualLine) dyL += drawText(qualLine, x, y + dyL + 1, dLeftW, false, 8.5, teal) + 1;
      if (docInfo.registrationNumber) {
        dyL += drawText('Reg. No: ' + docInfo.registrationNumber, x, y + dyL + 1, dLeftW, false, 8.5, muted) + 1;
      }
      const dyR = drawText(docRight, x + dLeftW + W * 0.02, y + 2, dRightW, true, 8.5, navy, 'right');
      y += Math.max(dyL, dyR) + 8;

      // --- 3. PATIENT INFORMATION (2-COL COMPACT) ---
      const pLeft = [
        ['Patient Name', pt.name || '—'],
        ['UHID', uhid],
        ['Age / Gender', [pt.age !== undefined ? pt.age + ' yrs' : '', pt.gender].filter(Boolean).join(' / ') || '—'],
      ];
      const pRight = [
        ['Mobile', pt.mobile || '—'],
        ['Appointment', fmtD(visitDate) + (p.appointment?.token ? '  ·  Token ' + String(p.appointment.token).padStart(3, '0') : '')],
        ['Address', pt.address || '—'],
      ];
      const pBoxH = 54;
      doc.rect(x, y, W, pBoxH).fillAndStroke(tint, border);
      const colW = (W - 24) / 2;
      pLeft.forEach(([k, v], i) => {
        drawText(k + ':', x + 10, y + 8 + i * 15, 72, false, 8.5, muted);
        drawText(v, x + 82, y + 8 + i * 15, colW - 72, true, 8.5, ink);
      });
      pRight.forEach(([k, v], i) => {
        drawText(k + ':', x + colW + 18, y + 8 + i * 15, 70, false, 8.5, muted);
        drawText(v, x + colW + 88, y + 8 + i * 15, colW - 70, true, 8.5, ink);
      });
      y += pBoxH + 8;

      // --- 4. PATIENT VITALS (COMPACT HORIZONTAL STRIP) ---
      const vitalsList = [
        p.vitals?.bp && ['BP', p.vitals.bp],
        p.vitals?.pulse && ['Pulse', p.vitals.pulse],
        p.vitals?.temp && ['Temp', p.vitals.temp],
        p.vitals?.spo2 && ['SpO2', p.vitals.spo2],
        p.vitals?.weight && ['Weight', p.vitals.weight],
        p.vitals?.height && ['Height', p.vitals.height],
      ].filter(Boolean);
      if (vitalsList.length) {
        doc.rect(x, y, W, 22).fillAndStroke('#FFFFFF', border);
        const vStr = 'VITALS:   ' + vitalsList.map(([k, v]) => k + ': ' + v).join('    |    ');
        drawText(vStr, x + 8, y + 6, W - 16, true, 8, navy);
        y += 28;
      }

      // --- 5. TWO-COLUMN CLINICAL LAYOUT (30% LEFT / 70% RIGHT) ---
      const leftW = W * 0.29;
      const gapW = 14;
      const rightX = x + leftW + gapW;
      const rightW = W - leftW - gapW;
      const bodyStartY = y;

      // Left column blocks
      let ly = bodyStartY;
      const leftBlocks = [
        ['Chief Complaints', p.clinical?.chiefComplaints],
        ['Symptoms', p.clinical?.symptoms],
        ['Medical History', p.clinical?.medicalHistory],
        ['Allergies', p.clinical?.allergies],
        ['Diagnosis', (p.diagnoses || []).map((d) => d.name).filter(Boolean).map((n) => '• ' + n).join('\n')],
        ['Examination Findings', p.clinical?.examinationFindings],
        ['Investigations', p.clinical?.investigations],
        ['Clinical Notes', p.notes],
      ].filter(([, val]) => String(val || '').trim());

      for (const [label, val] of leftBlocks) {
        setFont(true, 8, teal);
        const lh = doc.heightOfString(label.toUpperCase(), { width: leftW });
        setFont(false, 8.5, ink);
        const vh = doc.heightOfString(String(val), { width: leftW });
        if (ly + lh + vh + 10 > bottomLimit) {
          doc.addPage();
          ly = 36;
          drawText(
            hosp.name + '  —  OPD PRESCRIPTION (' + rxId + ')  ·  ' + (pt.name || '') + ' (' + uhid + ')',
            x,
            ly,
            W,
            true,
            9,
            navy,
          );
          ly += 20;
        }
        ly += drawText(label.toUpperCase(), x, ly, leftW, true, 8, teal) + 2;
        ly += drawText(val, x, ly, leftW, false, 8.5, ink) + 9;
      }

      // Right column: Rx + Medicines Table + Packages + Advice
      doc.switchToPage(0);
      let ry = bodyStartY;
      // Draw crisp Rx symbol
      setFont(true, 18, teal);
      doc.text('Rx', rightX, ry);
      ry += 22;

      const medHeaders = ['#', 'Medicine', 'Strength', 'Dose', 'Frequency', 'Duration', 'Qty', 'Instructions'];
      const medWidths = [16, rightW * 0.22, rightW * 0.11, rightW * 0.09, rightW * 0.14, rightW * 0.11, 22, rightW - (38 + rightW * 0.67)];

      const drawContHeader = () => {
        doc.addPage();
        let cy = 36;
        drawText(
          hosp.name + '  —  OPD PRESCRIPTION (' + rxId + ')  ·  ' + (pt.name || '') + ' (' + uhid + ')',
          x,
          cy,
          W,
          true,
          9,
          navy,
        );
        cy += 16;
        doc.strokeColor(border).moveTo(x, cy).lineTo(x + W, cy).stroke();
        return cy + 10;
      };

      const renderMedHeader = (yy, xx = rightX, widths = medWidths) => {
        const totalW = widths.reduce((a, b) => a + b, 0);
        doc.rect(xx, yy, totalW, 18).fill('#E8F3FF');
        let cx = xx;
        medHeaders.forEach((h, i) => {
          drawText(h, cx + 3, yy + 5, widths[i] - 6, true, 7.5, navy);
          cx += widths[i];
        });
        return yy + 18;
      };

      if ((p.medicines || []).length) {
        ry = renderMedHeader(ry);
        p.medicines.forEach((m, idx) => {
          const medName =
            (m.medicine?.name || 'Medicine') +
            (m.genericName ? '\n(' + m.genericName + ')' : '');
          const strength = m.strength || m.medicine?.strength || '—';
          const dose = m.dosage || '—';
          const freq = [m.frequency, m.timing].filter(Boolean).join('\n') || '—';
          const dur = m.duration || '—';
          const qtyStr = String(m.quantity || '—');
          const inst = m.instructions || '—';
          const cells = [String(idx + 1), medName, strength, dose, freq, dur, qtyStr, inst];

          setFont(false, 8);
          const rowH = Math.max(
            18,
            ...cells.map((v, ci) => doc.heightOfString(v, { width: medWidths[ci] - 6 }) + 8),
          );
          if (ry + rowH > bottomLimit) {
            ry = drawContHeader();
            ry = renderMedHeader(ry, rightX, medWidths);
          }
          let cx = rightX;
          cells.forEach((v, ci) => {
            drawText(v, cx + 3, ry + 4, medWidths[ci] - 6, ci === 1, 8, ink);
            cx += medWidths[ci];
          });
          doc.strokeColor(border).moveTo(rightX, ry + rowH).lineTo(rightX + rightW, ry + rowH).stroke();
          ry += rowH;
        });
        ry += 10;
      } else {
        ry += drawText('No medicines prescribed for this visit.', rightX, ry, rightW, false, 8.5, muted) + 10;
      }

      // Recommended Treatment Packages (NO financial info!)
      const pkgs = p.packageSelections?.length
        ? p.packageSelections
        : p.package
          ? [{ name: p.package.name, durationDays: p.package.durationDays, includedVisits: p.package.includedVisits, includedServices: p.package.includedServices }]
          : [];
      if (pkgs.length) {
        if (ry + 40 > bottomLimit) ry = drawContHeader();
        ry += drawText('RECOMMENDED TREATMENT PACKAGES', rightX, ry, rightW, true, 8, teal) + 3;
        for (const pack of pkgs) {
          const svc = pack.includedServices?.length ? ' · Includes: ' + pack.includedServices.join(', ') : '';
          const line =
            '• ' +
            pack.name +
            (pack.durationDays ? ' — ' + pack.durationDays + ' days' : '') +
            (pack.includedVisits ? ' (' + pack.includedVisits + ' sessions)' : '') +
            svc;
          const lh = drawText(line, rightX, ry, rightW, false, 8.5, ink);
          ry += lh + 2;
        }
        ry += 8;
      }

      // Treatment Plan & Clinical Advice / Follow-up
      const rightBlocks = [
        ['Treatment Plan', p.clinical?.treatmentPlan],
        ['Clinical Advice', p.clinical?.advice],
        ['Dietary Advice', p.clinical?.dietaryAdvice],
        ['Precautions', p.clinical?.precautions],
        ['Follow-up Instructions', p.clinical?.followUp],
        ['Next Consultation Date', p.clinical?.nextVisitDate ? fmtD(p.clinical.nextVisitDate) : ''],
      ].filter(([, val]) => String(val || '').trim());

      for (const [label, val] of rightBlocks) {
        setFont(false, 8.5);
        const est = 14 + doc.heightOfString(String(val), { width: rightW });
        if (ry + est > bottomLimit) ry = drawContHeader();
        ry += drawText(label.toUpperCase(), rightX, ry, rightW, true, 8, teal) + 2;
        ry += drawText(val, rightX, ry, rightW, false, 8.5, ink) + 8;
      }

      // Subtle vertical divider on page 1 between left & right columns
      doc.switchToPage(0);
      const colBottom = Math.min(bottomLimit - 70, Math.max(ly, ry, bodyStartY + 120));
      doc.strokeColor(border).moveTo(x + leftW + gapW / 2, bodyStartY).lineTo(x + leftW + gapW / 2, colBottom).stroke();

      // Switch back to last page for Doctor Signature + Stamp + Footer
      const range = doc.bufferedPageRange();
      doc.switchToPage(range.count - 1);
      let sigTop = Math.max(ry + 16, doc.page.height - 130);
      if (sigTop > doc.page.height - 105) {
        doc.addPage();
        sigTop = doc.page.height - 130;
      }

      // Hospital Stamp Box (left) & Doctor Signature (right)
      doc.rect(x, sigTop, 130, 56).strokeColor(border).stroke();
      drawText('Hospital Stamp', x + 6, sigTop + 22, 118, false, 8, muted, 'center');

      const sigX = x + W - 210;
      if (docInfo.signature) {
        const sigBytes = await readAsset(docInfo.signature);
        if (sigBytes) {
          try {
            const img = doc.openImage(sigBytes);
            if (img.width <= 3000 && img.height <= 3000) {
              doc.image(sigBytes, sigX + 55, sigTop - 2, { fit: [100, 28], align: 'center', valign: 'bottom' });
            }
          } catch {}
        }
      }
      doc.strokeColor(muted).moveTo(sigX, sigTop + 30).lineTo(x + W, sigTop + 30).stroke();
      drawText(docInfo.name || 'Doctor', sigX, sigTop + 34, 210, true, 9, navy, 'center');
      const sigMeta = [
        docInfo.qualification,
        docInfo.registrationNumber ? 'Reg: ' + docInfo.registrationNumber : '',
      ]
        .filter(Boolean)
        .join(' · ');
      if (sigMeta) drawText(sigMeta, sigX, sigTop + 46, 210, false, 7.5, muted, 'center');

      // Page numbers & Hospital contact footer on every page
      const totalPages = doc.bufferedPageRange().count;
      for (let i = 0; i < totalPages; i++) {
        doc.switchToPage(i);
        const fy = doc.page.height - 34;
        doc.strokeColor(border).moveTo(x, fy - 4).lineTo(x + W, fy - 4).stroke();
        drawText(
          [hosp.name, hosp.phone, hosp.email].filter(Boolean).join('  ·  '),
          x,
          fy,
          W - 80,
          false,
          7.5,
          muted,
        );
        drawText(`Page ${i + 1} of ${totalPages}`, x + W - 80, fy, 80, false, 7.5, muted, 'right');
      }

      doc.end();
    },
  );
}
