import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import {
  TreatmentPackage,
  Enrollment,
  Bill,
  Prescription,
  Appointment,
  Dispense,
  Medicine,
  AdminAudit,
} from './models.js';
import { formatRecordId } from './recordSequence.js';
import { formatBillReference } from './billReferences.js';
import { recommendedPackages } from './packageSelections.js';

const todayIST = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const diffDays = (fromDay, toDay) =>
  Math.ceil(
    (Date.parse(toDay + 'T00:00:00Z') - Date.parse(fromDay + 'T00:00:00Z')) /
      86400000,
  );

export function computeTreatmentStatus(enr, today = todayIST()) {
  if (enr.status === 'cancelled') return 'Cancelled';
  const used = enr.visits?.length || 0;
  if (enr.status === 'completed' || used >= enr.visitLimit) return 'Completed';
  if (enr.endDate < today) return 'Expired';
  const rem = diffDays(today, enr.endDate);
  if (rem <= 7) return 'Expiring Soon';
  return 'Active';
}

export function mountTreatments(app, { auth, authExact, fail, id, name, money, qty }) {
  app.get(
    '/api/packages/master',
    auth('admin', 'doctor', 'receptionist', 'accountant'),
    async (req, res) => {
      const canSeeAll = ['admin', 'doctor'].includes(req.user.role);
      const day = todayIST();
      const [pkgs, activeCounts] = await Promise.all([
        TreatmentPackage.find(canSeeAll ? {} : { active: true })
          .populate('includedMedicines.medicine', 'name strength batch unit')
          .sort({ recordNumber: 1, name: 1 })
          .limit(500)
          .lean(),
        Enrollment.aggregate([
          {
            $match: {
              status: { $nin: ['cancelled', 'completed'] },
              endDate: { $gte: day },
            },
          },
          { $group: { _id: '$packageId', count: { $sum: 1 } } },
        ]),
      ]);
      const countMap = new Map(activeCounts.map((x) => [String(x._id), x.count]));
      res.json(
        pkgs.map((p) => ({
          ...p,
          packageCode: formatRecordId(p, 'PKG-'),
          activePatients: countMap.get(String(p._id)) || 0,
        })),
      );
    },
  );

  app.patch('/api/packages/:id', auth('admin'), async (req, res) => {
    const key = id.parse(req.params.id);
    const b = z
      .object({
        name,
        pricePaise: money,
        durationDays: qty,
        includedVisits: qty,
        includedServices: z.array(z.string().trim().min(1).max(120)).max(50),
        description: z.string().trim().max(1000),
        includedMedicines: z
          .array(z.object({ medicine: id, quantity: qty }))
          .max(100),
        active: z.boolean(),
      })
      .partial()
      .strict()
      .parse(req.body);
    if (!Object.keys(b).length) throw fail(400, 'No changes supplied');
    if (b.includedMedicines) {
      const meds = b.includedMedicines.map((x) => x.medicine);
      if (
        new Set(meds).size !== meds.length ||
        (await Medicine.countDocuments({ _id: { $in: meds }, active: true })) !==
          meds.length
      ) {
        throw fail(400, 'Invalid or duplicate medicine batch');
      }
    }
    const saved = await mongoose.connection.transaction(async (session) => {
      const updated = await TreatmentPackage.findByIdAndUpdate(
        key,
        { $set: b },
        { new: true, runValidators: true, session },
      );
      if (!updated) throw fail(404, 'Package not found');
      await AdminAudit.create(
        [
          {
            actor: req.user.id,
            action:
              b.active === false
                ? 'deactivate package: ' + updated.name
                : b.active === true
                  ? 'activate package: ' + updated.name
                  : 'update package: ' + updated.name,
            target: 'packages',
            targetId: key,
          },
        ],
        { session },
      );
      return updated;
    });
    res.json(saved);
  });

  app.delete('/api/packages/:id', auth('admin'), async (req, res) => {
    const key = id.parse(req.params.id);
    const [enrCount, billCount, rxCount] = await Promise.all([
      Enrollment.countDocuments({ packageId: key }),
      Bill.countDocuments({ $or: [{ packageId: key }, { 'lineItems.packageId': key }] }),
      Prescription.countDocuments({ $or: [{ package: key }, { 'packageSelections.packageId': key }] }),
    ]);
    if (enrCount || billCount || rxCount) {
      throw fail(
        409,
        'Package is already used in bills, prescriptions, or enrollments — deactivate it instead',
      );
    }
    const deleted = await mongoose.connection.transaction(async (session) => {
      const removed = await TreatmentPackage.findByIdAndDelete(key, { session });
      if (!removed) throw fail(404, 'Package not found');
      await AdminAudit.create(
        [
          {
            actor: req.user.id,
            action: 'delete package: ' + removed.name,
            target: 'packages',
            targetId: key,
          },
        ],
        { session },
      );
      return removed;
    });
    res.json({ deleted: true, id: String(deleted._id) });
  });

  async function buildTreatmentsDataset(req) {
    const day = todayIST();
    const docScope =
      req.user.role === 'doctor' ? { doctor: req.user.id } : {};

    const [enrollments, pkgBills, prescriptions] = await Promise.all([
      Enrollment.find()
        .populate('patient', 'name mobile age recordNumber')
        .populate('doctor', 'name')
        .populate('bill', 'documentNumber billReference amountPaise payments consentConfirmed')
        .populate('appointment', 'date recordNumber doctor')
        .sort({ createdAt: -1 })
        .limit(1000)
        .lean(),
      Bill.find({ kind: 'package' })
        .populate('patient', 'name mobile age recordNumber')
        .populate('appointment', 'date doctor recordNumber')
        .sort({ createdAt: -1 })
        .limit(1000)
        .lean(),
      Prescription.find({ status: { $ne: 'draft' }, ...docScope })
        .populate({
          path: 'appointment',
          select: 'patient doctor date recordNumber',
          populate: [
            { path: 'patient', select: 'name mobile age recordNumber' },
            { path: 'doctor', select: 'name' },
          ],
        })
        .populate('package', 'name pricePaise durationDays includedVisits')
        .sort({ createdAt: -1 })
        .limit(500)
        .lean(),
    ]);

    const enrolledBillIds = new Set(enrollments.map((e) => String(e.bill?._id || e.bill)));
    const doctorIds = [
      ...new Set(
        pkgBills.map((b) => String(b.appointment?.doctor || '')).filter(Boolean),
      ),
    ];
    const docNameMap = new Map();
    for (const e of enrollments) {
      if (e.doctor?._id) docNameMap.set(String(e.doctor._id), e.doctor.name);
    }
    for (const rx of prescriptions) {
      const d = rx.appointment?.doctor;
      if (d?._id) docNameMap.set(String(d._id), d.name);
    }

    const items = [];
    for (const e of enrollments) {
      const dId = String(e.doctor?._id || e.appointment?.doctor || '');
      if (req.user.role === 'doctor' && dId !== String(req.user.id)) continue;
      const tStatus = computeTreatmentStatus(e, day);
      const usedVisits = e.visits?.length || 0;
      const remVisits = Math.max(0, (e.visitLimit || 0) - usedVisits);
      const remDays =
        tStatus === 'Expired' || tStatus === 'Cancelled' || tStatus === 'Completed'
          ? 0
          : Math.max(0, diffDays(day, e.endDate) + 1);
      const billObj = typeof e.bill === 'object' ? e.bill : null;
      const paid = (billObj?.payments || []).reduce((s, p) => s + (p.amountPaise || 0), 0);
      const amt = e.amountPaidPaise || billObj?.amountPaise || 0;
      items.push({
        _id: e._id,
        kind: 'enrollment',
        treatmentId: formatRecordId(e, 'ENR-'),
        patientId: e.patient?._id,
        patientName: e.patient?.name || '—',
        mobile: e.patient?.mobile || '',
        uhid: e.patient ? formatRecordId(e.patient, 'UHID-') : '—',
        packageId: e.packageId ? String(e.packageId) : '',
        treatmentName: e.packageName,
        doctorId: dId,
        doctorName: e.doctor?.name || docNameMap.get(dId) || '—',
        purchaseDate: e.createdAt
          ? new Date(e.createdAt).toISOString().slice(0, 10)
          : e.startDate,
        startDate: e.startDate,
        validUntil: e.endDate,
        remainingDays: remDays,
        totalVisits: e.visitLimit,
        usedVisits,
        remainingVisits: remVisits,
        amountPaise: amt,
        paymentStatus:
          billObj && paid < billObj.amountPaise ? (paid > 0 ? 'Partial' : 'Unpaid') : 'Paid',
        treatmentStatus: tStatus,
        billId: billObj?._id || e.bill,
        prescriptionId: e.prescription,
      });
    }

    // Pending package bills (partial/unpaid or awaiting consent)
    const billedApptPkg = new Set();
    for (const b of pkgBills) {
      const apptId = String(b.appointment?._id || b.appointment || '');
      if (b.lineItems?.length) {
        b.lineItems.forEach((li) => billedApptPkg.add(apptId + ':' + String(li.packageId)));
      } else if (b.packageId) {
        billedApptPkg.add(apptId + ':' + String(b.packageId));
      }
      if (enrolledBillIds.has(String(b._id))) continue;
      const dId = String(b.appointment?.doctor || '');
      if (req.user.role === 'doctor' && dId !== String(req.user.id)) continue;
      const paid = (b.payments || []).reduce((s, p) => s + (p.amountPaise || 0), 0);
      items.push({
        _id: 'bill-' + b._id,
        kind: 'pending-bill',
        treatmentId: b.documentNumber || formatBillReference(b),
        patientId: b.patient?._id,
        patientName: b.patient?.name || '—',
        mobile: b.patient?.mobile || '',
        uhid: b.patient ? formatRecordId(b.patient, 'UHID-') : '—',
        packageId: b.packageId ? String(b.packageId) : '',
        treatmentName: b.description,
        doctorId: dId,
        doctorName: b.doctorName || docNameMap.get(dId) || '—',
        purchaseDate: b.issuedDate || new Date(b.createdAt).toISOString().slice(0, 10),
        startDate: '—',
        validUntil: '—',
        remainingDays: 0,
        totalVisits: b.packageTerms?.includedVisits || '—',
        usedVisits: 0,
        remainingVisits: b.packageTerms?.includedVisits || '—',
        amountPaise: b.amountPaise,
        paymentStatus: paid >= b.amountPaise ? 'Paid (Consent Pending)' : paid > 0 ? 'Partial' : 'Unpaid',
        treatmentStatus: 'Payment Pending',
        billId: b._id,
      });
    }

    // Recommended unbilled prescriptions
    for (const rx of prescriptions) {
      const apptId = String(rx.appointment?._id || rx.appointment || '');
      const dId = String(rx.appointment?.doctor?._id || rx.appointment?.doctor || '');
      for (const pk of recommendedPackages(rx)) {
        if (billedApptPkg.has(apptId + ':' + String(pk.packageId))) continue;
        items.push({
          _id: 'rx-' + rx._id + '-' + pk.packageId,
          kind: 'recommended',
          treatmentId: formatRecordId(rx, 'RX-'),
          patientId: rx.appointment?.patient?._id,
          patientName: rx.appointment?.patient?.name || '—',
          mobile: rx.appointment?.patient?.mobile || '',
          uhid: rx.appointment?.patient
            ? formatRecordId(rx.appointment.patient, 'UHID-')
            : '—',
          packageId: String(pk.packageId),
          treatmentName: pk.name,
          doctorId: dId,
          doctorName: rx.appointment?.doctor?.name || '—',
          purchaseDate: rx.appointment?.date || new Date(rx.createdAt).toISOString().slice(0, 10),
          startDate: '—',
          validUntil: '—',
          remainingDays: 0,
          totalVisits: pk.includedVisits || 5,
          usedVisits: 0,
          remainingVisits: pk.includedVisits || 5,
          amountPaise: pk.pricePaise || 0,
          paymentStatus: 'Unbilled',
          treatmentStatus: 'Recommended',
          appointmentId: rx.appointment?._id,
          prescriptionId: rx._id,
        });
      }
    }

    const stats = {
      totalPurchased: items.filter((i) => i.kind !== 'recommended').length,
      active: items.filter((i) => ['Active', 'Expiring Soon'].includes(i.treatmentStatus)).length,
      paymentPending: items.filter((i) => i.treatmentStatus === 'Payment Pending').length,
      expiringSoon: items.filter((i) => i.treatmentStatus === 'Expiring Soon').length,
      completed: items.filter((i) => i.treatmentStatus === 'Completed').length,
      expired: items.filter((i) => i.treatmentStatus === 'Expired').length,
    };

    return { stats, items };
  }

  app.get(
    '/api/treatments',
    authExact('admin', 'receptionist', 'doctor', 'accountant'),
    async (req, res) => {
      res.json(await buildTreatmentsDataset(req));
    },
  );

  app.get(
    '/api/treatments/export',
    authExact('admin', 'doctor', 'receptionist', 'accountant'),
    async (req, res) => {
      const { items } = await buildTreatmentsDataset(req);
      const format = String(req.query.format || 'xlsx').toLowerCase();
      const headers = [
        'Treatment ID',
        'Patient Name',
        'UHID',
        'Treatment Name',
        'Doctor',
        'Purchase Date',
        'Start Date',
        'Valid Until',
        'Remaining Days',
        'Visits (Used/Total)',
        'Amount (INR)',
        'Payment Status',
        'Treatment Status',
      ];
      const rows = items.map((r) => [
        r.treatmentId,
        r.patientName,
        r.uhid,
        r.treatmentName,
        r.doctorName,
        r.purchaseDate,
        r.startDate,
        r.validUntil,
        r.remainingDays,
        `${r.usedVisits}/${r.totalVisits}`,
        ((r.amountPaise || 0) / 100).toFixed(2),
        r.paymentStatus,
        r.treatmentStatus,
      ]);

      if (format === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Patient Treatments');
        ws.addRow(headers).font = { bold: true };
        ws.addRows(rows);
        ws.columns.forEach((c) => {
          c.width = 18;
        });
        ws.views = [{ state: 'frozen', ySplit: 1 }];
        res.attachment('patient-treatments.xlsx');
        res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
      }
      if (format === 'pdf') {
        const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
        res.attachment('patient-treatments.pdf');
        res.type('application/pdf');
        doc.pipe(res);
        doc.fontSize(15).text('Hospital OS | Patient Treatments');
        doc.fontSize(9).text('Total records: ' + rows.length);
        doc.moveDown();
        const w = (doc.page.width - 56) / headers.length;
        const draw = (cells, bold = false) => {
          doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
          const vals = cells.map((v) => String(v ?? '—'));
          const h = Math.max(16, ...vals.map((v) => doc.heightOfString(v, { width: w - 4 }) + 6));
          if (doc.y + h > doc.page.height - 28) {
            doc.addPage();
            if (!bold) draw(headers, true);
          }
          const y = doc.y;
          vals.forEach((v, i) => doc.text(v, 28 + i * w, y, { width: w - 4 }));
          doc.moveTo(28, y + h).lineTo(doc.page.width - 28, y + h).strokeColor('#dce5ed').stroke();
          doc.y = y + h;
          doc.x = 28;
        };
        draw(headers, true);
        rows.forEach((r) => draw(r));
        doc.end();
        return;
      }
      throw fail(400, 'Unsupported export format');
    },
  );

  app.get(
    '/api/treatments/:id',
    authExact('admin', 'receptionist', 'doctor', 'accountant'),
    async (req, res) => {
      const key = id.parse(req.params.id);
      const enr = await Enrollment.findById(key)
        .populate('patient', 'name age mobile address recordNumber')
        .populate('doctor', 'name')
        .populate('bill')
        .populate('medicineAllowances.medicine', 'name strength batch unit')
        .populate({
          path: 'visits.appointment',
          select: 'date slot slotEnd token doctor recordNumber status',
          populate: { path: 'doctor', select: 'name' },
        })
        .lean();
      if (!enr) throw fail(404, 'Treatment record not found');

      const apptIds = (enr.visits || []).map((v) => v.appointment?._id).filter(Boolean);
      const [rxList, dispenses] = await Promise.all([
        apptIds.length
          ? Prescription.find({ appointment: { $in: apptIds } })
              .select('appointment recordNumber notes')
              .lean()
          : [],
        Dispense.find({ enrollment: enr._id }).select('medicine quantity').lean(),
      ]);
      const rxMap = new Map(rxList.map((r) => [String(r.appointment), r]));
      const dispMap = new Map();
      for (const d of dispenses) {
        const k = String(d.medicine);
        dispMap.set(k, (dispMap.get(k) || 0) + d.quantity);
      }

      const day = todayIST();
      const status = computeTreatmentStatus(enr, day);
      const usedVisits = enr.visits?.length || 0;
      const remainingVisits = Math.max(0, enr.visitLimit - usedVisits);
      const remainingDays =
        status === 'Expired' || status === 'Cancelled' || status === 'Completed'
          ? 0
          : Math.max(0, diffDays(day, enr.endDate) + 1);
      const bill = enr.bill;
      const receivedPaise = (bill?.payments || []).reduce((s, p) => s + (p.amountPaise || 0), 0);

      res.json({
        _id: enr._id,
        treatmentId: formatRecordId(enr, 'ENR-'),
        treatmentName: enr.packageName,
        startDate: enr.startDate,
        endDate: enr.endDate,
        remainingDays,
        status,
        patient: {
          ...enr.patient,
          uhid: enr.patient ? formatRecordId(enr.patient, 'UHID-') : '—',
        },
        doctorName: enr.doctor?.name || '—',
        payment: {
          treatmentAmountPaise: enr.amountPaidPaise || bill?.amountPaise || 0,
          receivedPaise,
          outstandingPaise: Math.max(0, (bill?.amountPaise || 0) - receivedPaise),
          billId: bill?._id,
          billNumber: bill?.documentNumber || (bill ? formatBillReference(bill) : '—'),
          payments: bill?.payments || [],
        },
        progress: {
          totalVisits: enr.visitLimit,
          usedVisits,
          remainingVisits,
          percentCompleted: enr.visitLimit
            ? Math.min(100, Math.round((usedVisits / enr.visitLimit) * 100))
            : 0,
        },
        medicines: (enr.medicineAllowances || []).map((m) => {
          const disp = dispMap.get(String(m.medicine?._id || m.medicine)) || m.used || 0;
          return {
            medicineId: m.medicine?._id,
            name: m.medicine?.name || 'Medicine',
            strength: m.medicine?.strength || '',
            unit: m.medicine?.unit || 'Units',
            includedQty: m.quantity,
            dispensedQty: disp,
            remainingQty: Math.max(0, m.quantity - disp),
          };
        }),
        sessions: (enr.visits || []).map((v, i) => {
          const rx = rxMap.get(String(v.appointment?._id));
          return {
            sessionNumber: i + 1,
            visitDate: v.appointment?.date || '—',
            appointmentId: v.appointment ? formatRecordId(v.appointment, 'APT-') : '—',
            doctorName: v.appointment?.doctor?.name || enr.doctor?.name || '—',
            prescriptionId: rx?._id || enr.prescription,
            prescriptionRef: rx ? formatRecordId(rx, 'RX-') : '—',
            notes: rx?.notes || '',
            status: 'Completed',
          };
        }),
      });
    },
  );
}
