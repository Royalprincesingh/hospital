import mongoose from 'mongoose';
import { z } from 'zod';
import {
  Appointment,
  Prescription,
  Medicine,
  Dispense,
  Enrollment,
  StockMovement,
  Purchase,
  PharmacyReturn,
} from './models.js';
import { formatRecordId } from './recordSequence.js';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export async function dispenseMedicine(b, actor, fail) {
  return mongoose.connection.transaction(async (session) => {
    const p = await Prescription.findById(b.prescription).session(session);
    if (!p || p.status === 'draft') {
      throw fail(409, 'Only finalized prescriptions can be dispensed');
    }
    const line = p.medicines.find((m) => String(m.medicine) === b.medicine);
    if (!line) throw fail(400, 'Medicine not prescribed');

    const existing = await Dispense.findOne({
      prescription: b.prescription,
      medicine: b.medicine,
    }).session(session);
    const alreadyDispensed = existing?.quantity || 0;
    const remaining = line.quantity - alreadyDispensed;
    if (remaining <= 0) throw fail(409, 'Medicine already dispensed');

    const qtyToDispense = b.quantity ?? remaining;
    if (!Number.isInteger(qtyToDispense) || qtyToDispense < 1) {
      throw fail(400, 'Dispense quantity must be a positive whole number');
    }
    if (qtyToDispense > remaining) {
      throw fail(409, 'Quantity exceeds remaining prescribed quantity');
    }

    if (b.enrollment) {
      const a = await Appointment.findById(p.appointment).session(session);
      if (!a) throw fail(404, 'Appointment unavailable');
      const e = await Enrollment.findOne({
        _id: b.enrollment,
        patient: a.patient,
        status: { $ne: 'cancelled' },
        startDate: { $lte: today() },
        endDate: { $gte: today() },
      }).session(session);
      if (!e) throw fail(409, 'Package unavailable for this patient');
      const allowance = e.medicineAllowances.find(
        (x) => String(x.medicine) === b.medicine,
      );
      if (!allowance || allowance.quantity - allowance.used < qtyToDispense) {
        throw fail(409, 'Package medicine allowance insufficient');
      }
      allowance.used += qtyToDispense;
      await e.save({ session });
    }

    const m = await Medicine.findOneAndUpdate(
      { _id: b.medicine, active: true, expiry: { $gt: new Date() }, stock: { $gte: qtyToDispense } },
      { $inc: { stock: -qtyToDispense } },
      { session, new: true },
    );
    if (!m) throw fail(409, 'Stock insufficient or expired');

    let issued;
    if (existing) {
      existing.quantity += qtyToDispense;
      if (b.enrollment && !existing.enrollment) existing.enrollment = b.enrollment;
      existing.issuedBy = actor;
      await existing.save({ session });
      issued = existing;
    } else {
      const [created] = await Dispense.create(
        [
          {
            prescription: b.prescription,
            medicine: b.medicine,
            enrollment: b.enrollment,
            quantity: qtyToDispense,
            issuedBy: actor,
          },
        ],
        { session },
      );
      issued = created;
    }

    await StockMovement.create(
      [
        {
          medicine: m.id,
          kind: 'dispense',
          quantity: -qtyToDispense,
          balance: m.stock,
          reference: issued.id,
          issuedBy: actor,
        },
      ],
      { session },
    );
    return issued;
  });
}

export function mountPharmacy(app, { auth, authExact, fail, id, qty }) {
  app.get('/api/dispensing-queue', authExact('pharmacist'), async (_, res) => {
    const rxList = await Prescription.find({
      status: { $ne: 'draft' },
      'medicines.0': { $exists: true },
    })
      .populate({
        path: 'appointment',
        select: 'patient date recordNumber',
        populate: { path: 'patient', select: 'name age mobile recordNumber' },
      })
      .populate('doctor', 'name')
      .populate('medicines.medicine', 'name strength batch expiry stock unit active')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    const rxIds = rxList.map((r) => r._id);
    const dispenses = rxIds.length
      ? await Dispense.find({ prescription: { $in: rxIds } })
          .select('prescription medicine quantity enrollment')
          .lean()
      : [];
    const dispMap = new Map();
    for (const d of dispenses) {
      dispMap.set(String(d.prescription) + ':' + String(d.medicine), d);
    }

    const out = rxList.map((rx) => {
      const pt = rx.patientSnapshot?.name ? rx.patientSnapshot : rx.appointment?.patient;
      const doc = rx.doctorSnapshot?.name ? rx.doctorSnapshot : rx.doctor;
      let completedLines = 0;
      let partialOrDone = false;
      const lines = (rx.medicines || []).map((line) => {
        const medId = String(line.medicine?._id || line.medicine);
        const d = dispMap.get(String(rx._id) + ':' + medId);
        const dispensedQty = d?.quantity || 0;
        const remainingQty = Math.max(0, line.quantity - dispensedQty);
        if (remainingQty === 0) completedLines++;
        if (dispensedQty > 0) partialOrDone = true;
        return {
          _id: line._id,
          medicine: line.medicine,
          prescribedQty: line.quantity,
          dispensedQty,
          remainingQty,
          instructions: line.instructions,
        };
      });
      const totalMedicines = lines.length;
      const pendingMedicines = totalMedicines - completedLines;
      const dispensingStatus =
        pendingMedicines === 0
          ? 'Completed'
          : partialOrDone
            ? 'Partial'
            : 'Pending';
      return {
        _id: rx._id,
        recordNumber: rx.recordNumber,
        prescriptionId: formatRecordId(rx, 'RX-'),
        patientName: pt?.name || '—',
        uhid: pt?.recordNumber !== undefined ? formatRecordId(pt, 'UHID-') : '—',
        doctorName: doc?.name || '—',
        prescriptionDate:
          rx.appointment?.date ||
          (rx.createdAt ? new Date(rx.createdAt).toISOString().slice(0, 10) : '—'),
        totalMedicines,
        pendingMedicines,
        dispensingStatus,
        lines,
      };
    });

    res.json(out);
  });

  app.get('/api/dispensing-options/:id', authExact('pharmacist'), async (req, res) => {
    const p = await Prescription.findById(id.parse(req.params.id));
    if (!p) throw fail(404, 'Prescription unavailable');
    const a = await Appointment.findById(p.appointment);
    if (!a) throw fail(404, 'Appointment unavailable');
    const [enrollments, issued] = await Promise.all([
      Enrollment.find({
        patient: a.patient,
        status: { $ne: 'cancelled' },
        startDate: { $lte: today() },
        endDate: { $gte: today() },
      }).select('packageName medicineAllowances endDate recordNumber'),
      Dispense.find({ prescription: p.id }).select('medicine quantity enrollment'),
    ]);
    res.json({ enrollments, issued });
  });

  app.get('/api/pharmacy-returns', auth('admin', 'pharmacist'), async (_, res) =>
    res.json(
      await PharmacyReturn.find()
        .populate('medicine', 'name batch')
        .sort({ createdAt: -1 })
        .limit(500),
    ),
  );

  app.get('/api/return-sources', auth('admin', 'pharmacist'), async (_, res) => {
    const [dispenses, purchases] = await Promise.all([
      Dispense.find().populate('medicine', 'name batch').sort({ createdAt: -1 }).limit(500),
      Purchase.find()
        .populate('medicine', 'name batch')
        .populate('supplier', 'name')
        .sort({ createdAt: -1 })
        .limit(500),
    ]);
    res.json({ dispenses, purchases });
  });

  app.post('/api/pharmacy-returns', auth('admin', 'pharmacist'), async (req, res) => {
    const b = z
      .object({
        kind: z.enum(['patient', 'supplier']),
        source: id,
        quantity: qty,
        reason: z.string().trim().min(3).max(500),
        reference: z.string().uuid(),
      })
      .parse(req.body);
    const result = await mongoose.connection.transaction(async (session) => {
      const previous = await PharmacyReturn.findOne({ reference: b.reference }).session(session);
      if (previous) {
        if (
          previous.kind !== b.kind ||
          String(previous.dispense || previous.purchase) !== b.source ||
          previous.quantity !== b.quantity ||
          previous.reason !== b.reason
        ) {
          throw fail(409, 'Return reference already used');
        }
        return previous;
      }
      const Model = b.kind === 'patient' ? Dispense : Purchase;
      const src = await Model.findById(b.source).session(session);
      if (!src || b.quantity > src.quantity - (src.returnedQuantity || 0)) {
        throw fail(409, 'Return exceeds original quantity');
      }
      src.returnedQuantity = (src.returnedQuantity || 0) + b.quantity;
      await src.save({ session });
      const [record] = await PharmacyReturn.create(
        [
          {
            kind: b.kind,
            ...(b.kind === 'patient' ? { dispense: src.id } : { purchase: src.id }),
            medicine: src.medicine,
            quantity: b.quantity,
            reason: b.reason,
            reference: b.reference,
            disposition: b.kind === 'patient' ? 'quarantine' : 'supplier-return',
            recordedBy: req.user.id,
          },
        ],
        { session },
      );
      if (b.kind === 'supplier') {
        const m = await Medicine.findOneAndUpdate(
          { _id: src.medicine, stock: { $gte: b.quantity } },
          { $inc: { stock: -b.quantity } },
          { session, new: true },
        );
        if (!m) throw fail(409, 'Insufficient physical stock for supplier return');
        await StockMovement.create(
          [
            {
              medicine: m.id,
              kind: 'supplier-return',
              quantity: -b.quantity,
              balance: m.stock,
              supplier: src.supplier,
              reference: record.id,
              reason: b.reason,
              issuedBy: req.user.id,
            },
          ],
          { session },
        );
      }
      return record;
    });
    res.status(201).json(result);
  });
}
