import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import {
  Medicine,
  medicineTypes,
  Dispense,
  StockMovement,
  AdminAudit,
} from './models.js';
import { formatRecordId } from './recordSequence.js';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      })
    : '—';
const isoDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

export function computeMedicineMeta(m, issuedMap, now = new Date()) {
  const threshold = Number.isFinite(m.lowStockThreshold) ? m.lowStockThreshold : 10;
  const exp = new Date(m.expiry);
  const thirtyDays = new Date(now.getTime() + 30 * 86400000);
  const isExpired = exp <= now;
  const isExpiringSoon = !isExpired && exp <= thirtyDays;
  const isOutOfStock = (m.stock ?? 0) <= 0;
  const isLowStock = (m.stock ?? 0) > 0 && (m.stock ?? 0) <= threshold;
  let stockStatus = 'Available';
  if (!m.active) stockStatus = 'Disabled';
  else if (isExpired) stockStatus = 'Expired';
  else if (isOutOfStock) stockStatus = 'Out of Stock';
  else if (isLowStock) stockStatus = 'Low Stock';
  else if (isExpiringSoon) stockStatus = 'Expiring Soon';
  const expiryStatus = isExpired ? 'Expired' : isExpiringSoon ? 'Expiring Soon' : 'Valid';
  const issuedQuantity = issuedMap.get(String(m._id)) || 0;
  return {
    ...m,
    strength: m.strength || '',
    medicineType: m.medicineType || 'Tablet',
    unit: m.unit || 'Units',
    lowStockThreshold: threshold,
    issuedQuantity,
    stockStatus,
    expiryStatus,
    isExpired,
    isExpiringSoon,
    isLowStock,
    isOutOfStock,
  };
}

async function getIssuedMap() {
  const agg = await Dispense.aggregate([
    { $group: { _id: '$medicine', issued: { $sum: '$quantity' } } },
  ]);
  return new Map(agg.map((x) => [String(x._id), x.issued]));
}

export function mountInventory(app, { authExact, fail, date, id, name }) {
  const medCreateSchema = z.object({
    name,
    strength: z.string().trim().max(80).default(''),
    medicineType: z.enum(medicineTypes).default('Tablet'),
    batch: name,
    expiry: date,
    stock: z.number().int().nonnegative().max(10000000),
    unit: z.string().trim().min(1).max(40).default('Units'),
    lowStockThreshold: z.number().int().nonnegative().max(100000).default(10),
  });

  const medUpdateSchema = z
    .object({
      name,
      strength: z.string().trim().max(80),
      medicineType: z.enum(medicineTypes),
      batch: name,
      expiry: date,
      unit: z.string().trim().min(1).max(40),
      lowStockThreshold: z.number().int().nonnegative().max(100000),
      active: z.boolean(),
    })
    .partial();

  app.get(
    '/api/medicines',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const includeInactive =
        req.query.includeInactive === '1' &&
        ['admin', 'doctor', 'pharmacist'].includes(req.user.role);
      const filter = includeInactive ? {} : { active: true };
      const [rows, issuedMap] = await Promise.all([
        Medicine.find(filter).sort({ recordNumber: 1, name: 1 }).limit(1000).lean(),
        getIssuedMap(),
      ]);
      const now = new Date();
      res.json(rows.map((m) => computeMedicineMeta(m, issuedMap, now)));
    },
  );

  app.get(
    '/api/inventory/summary',
    authExact('admin', 'doctor', 'pharmacist'),
    async (_, res) => {
      const rows = await Medicine.find({ active: true }).lean();
      const now = new Date();
      const thirtyDays = new Date(now.getTime() + 30 * 86400000);
      let availableStock = 0;
      let lowStock = 0;
      let outOfStock = 0;
      let expiringSoon = 0;
      let expiredBatches = 0;
      for (const m of rows) {
        const threshold = Number.isFinite(m.lowStockThreshold) ? m.lowStockThreshold : 10;
        const exp = new Date(m.expiry);
        const expired = exp <= now;
        const expSoon = !expired && exp <= thirtyDays;
        if (expired) expiredBatches++;
        if (expSoon) expiringSoon++;
        if ((m.stock ?? 0) <= 0) outOfStock++;
        else if ((m.stock ?? 0) <= threshold && !expired) lowStock++;
        else if (!expired && (m.stock ?? 0) > threshold) availableStock++;
      }
      res.json({
        totalMedicines: rows.length,
        availableStock,
        lowStock,
        outOfStock,
        expiringSoon,
        expiredBatches,
      });
    },
  );

  app.get(
    '/api/medicines/export',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const includeInactive = req.query.includeInactive === '1';
      const q = String(req.query.q || '').trim().toLowerCase();
      const tab = String(req.query.tab || 'all');
      const stockFilter = String(req.query.stockStatus || 'all');
      const expiryFilter = String(req.query.expiryStatus || 'all');
      const [rows, issuedMap] = await Promise.all([
        Medicine.find(includeInactive ? {} : { active: true })
          .sort({ recordNumber: 1, name: 1 })
          .limit(5000)
          .lean(),
        getIssuedMap(),
      ]);
      const now = new Date();
      const enriched = rows
        .map((m) => computeMedicineMeta(m, issuedMap, now))
        .filter((m) => {
          if (tab === 'low' && !(m.active && !m.isExpired && m.isLowStock)) return false;
          if (tab === 'out' && !(m.active && m.isOutOfStock)) return false;
          if (tab === 'expiring' && !(m.active && m.isExpiringSoon)) return false;
          if (tab === 'expired' && !(m.active && m.isExpired)) return false;
          if (stockFilter !== 'all' && m.stockStatus !== stockFilter) return false;
          if (expiryFilter !== 'all' && m.expiryStatus !== expiryFilter) return false;
          if (q) {
            const medId = formatRecordId(m, 'MED-').toLowerCase();
            const hit = [m.name, m.strength, m.batch, medId].some((v) =>
              String(v || '').toLowerCase().includes(q),
            );
            if (!hit) return false;
          }
          return true;
        });

      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Medicine Inventory');
      const headers = [
        'S.No',
        'Medicine ID',
        'Medicine Name',
        'Strength',
        'Type',
        'Batch Number',
        'Expiry Date',
        'Available Quantity',
        'Unit',
        'Issued Quantity',
        'Stock Status',
      ];
      sheet.addRow(headers).font = { bold: true };
      enriched.forEach((m, idx) => {
        sheet.addRow([
          idx + 1,
          formatRecordId(m, 'MED-'),
          m.name,
          m.strength || '—',
          m.medicineType,
          m.batch,
          isoDate(m.expiry),
          m.stock,
          m.unit,
          m.issuedQuantity,
          m.stockStatus,
        ]);
      });
      sheet.columns.forEach((c) => {
        c.width = 18;
      });
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      res.attachment('medicine-inventory.xlsx');
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.send(Buffer.from(await workbook.xlsx.writeBuffer()));
    },
  );

  app.post(
    '/api/medicines',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const b = medCreateSchema.parse(req.body);
      const dup = await Medicine.exists({
        name: { $regex: '^' + escapeRegex(b.name) + '$', $options: 'i' },
        batch: { $regex: '^' + escapeRegex(b.batch) + '$', $options: 'i' },
      });
      if (dup) {
        throw fail(
          409,
          'A batch with this medicine name and batch number already exists. Use Add Stock to update existing batch stock.',
        );
      }
      const result = await mongoose.connection.transaction(async (session) => {
        const [m] = await Medicine.create([b], { session });
        await StockMovement.create(
          [
            {
              medicine: m.id,
              kind: 'opening',
              quantity: m.stock,
              balance: m.stock,
              reference: m.id,
              reason: 'Opening stock',
              issuedBy: req.user.id,
            },
          ],
          { session },
        );
        await AdminAudit.create(
          [
            {
              actor: req.user.id,
              action: 'create medicine: ' + m.name + ' (' + m.batch + ')',
              target: 'medicines',
              targetId: m.id,
            },
          ],
          { session },
        );
        return m;
      });
      res.status(201).json(result);
    },
  );

  app.patch(
    '/api/medicines/:id',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const key = id.parse(req.params.id);
      const b = medUpdateSchema.strict().parse(req.body);
      if (!Object.keys(b).length) throw fail(400, 'No changes supplied');
      const updated = await mongoose.connection.transaction(async (session) => {
        const current = await Medicine.findById(key).session(session);
        if (!current) throw fail(404, 'Medicine batch not found');
        const nextName = b.name ?? current.name;
        const nextBatch = b.batch ?? current.batch;
        if (b.name !== undefined || b.batch !== undefined) {
          const dup = await Medicine.exists({
            _id: { $ne: key },
            name: { $regex: '^' + escapeRegex(nextName) + '$', $options: 'i' },
            batch: { $regex: '^' + escapeRegex(nextBatch) + '$', $options: 'i' },
          }).session(session);
          if (dup) throw fail(409, 'Another batch already uses this medicine name and batch number');
        }
        const saved = await Medicine.findByIdAndUpdate(
          key,
          { $set: b },
          { new: true, runValidators: true, session },
        );
        const actionLabel =
          b.active === false
            ? 'disable medicine'
            : b.active === true
              ? 'enable medicine'
              : 'update medicine';
        await AdminAudit.create(
          [
            {
              actor: req.user.id,
              action: actionLabel + ': ' + saved.name + ' (' + saved.batch + ')',
              target: 'medicines',
              targetId: key,
            },
          ],
          { session },
        );
        return saved;
      });
      res.json(updated);
    },
  );

  app.post(
    '/api/medicines/:id/add-stock',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const key = id.parse(req.params.id);
      const b = z
        .object({
          quantity: z.number().int().positive().max(100000),
          supplierRef: z.string().trim().max(160).optional(),
          date: date.optional(),
          remarks: z.string().trim().max(500).optional(),
          reference: z.string().uuid(),
        })
        .parse(req.body);

      const result = await mongoose.connection.transaction(async (session) => {
        const old = await StockMovement.findOne({
          kind: 'restock',
          reference: b.reference,
        }).session(session);
        if (old) {
          if (String(old.medicine) !== key || old.quantity !== b.quantity) {
            throw fail(409, 'Reference already used for a different stock entry');
          }
          const med = await Medicine.findById(key).session(session);
          return { movement: old, medicine: med };
        }
        const m = await Medicine.findOneAndUpdate(
          { _id: key, active: true, expiry: { $gt: new Date() } },
          { $inc: { stock: b.quantity } },
          { new: true, session },
        );
        if (!m) throw fail(409, 'Medicine batch is disabled or expired');
        const reason = b.supplierRef
          ? 'Restock (' + b.supplierRef + ')'
          : 'Incoming stock added';
        const [movement] = await StockMovement.create(
          [
            {
              medicine: m.id,
              kind: 'restock',
              quantity: b.quantity,
              balance: m.stock,
              reference: b.reference,
              reason,
              remarks: b.remarks || '',
              issuedBy: req.user.id,
            },
          ],
          { session },
        );
        await AdminAudit.create(
          [
            {
              actor: req.user.id,
              action: 'add stock +' + b.quantity + ' (' + m.name + ' / ' + m.batch + ')',
              target: 'medicines',
              targetId: m.id,
            },
          ],
          { session },
        );
        return { movement, medicine: m };
      });
      res.status(201).json(result);
    },
  );

  app.post(
    '/api/stock-adjustments',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const b = z
        .object({
          medicine: id,
          quantity: z
            .number()
            .int()
            .min(-100000)
            .max(100000)
            .refine((n) => n !== 0),
          reason: z.string().trim().min(3).max(500),
          remarks: z.string().trim().max(500).optional(),
          reference: z.string().uuid(),
        })
        .parse(req.body);
      const result = await mongoose.connection.transaction(async (session) => {
        const old = await StockMovement.findOne({
          kind: 'adjustment',
          reference: b.reference,
        }).session(session);
        if (old) {
          if (
            String(old.medicine) !== b.medicine ||
            old.quantity !== b.quantity ||
            old.reason !== b.reason
          ) {
            throw fail(409, 'Reference already used');
          }
          return old;
        }
        const m = await Medicine.findOneAndUpdate(
          {
            _id: b.medicine,
            active: true,
            ...(b.quantity < 0
              ? { stock: { $gte: -b.quantity } }
              : { expiry: { $gt: new Date() } }),
          },
          { $inc: { stock: b.quantity } },
          { new: true, session },
        );
        if (!m) {
          throw fail(
            409,
            'Adjustment would result in negative stock or batch is disabled/expired',
          );
        }
        const [movement] = await StockMovement.create(
          [
            {
              medicine: b.medicine,
              kind: 'adjustment',
              quantity: b.quantity,
              balance: m.stock,
              reason: b.reason,
              remarks: b.remarks || '',
              reference: b.reference,
              issuedBy: req.user.id,
            },
          ],
          { session },
        );
        await AdminAudit.create(
          [
            {
              actor: req.user.id,
              action:
                'stock adjustment ' +
                (b.quantity > 0 ? '+' : '') +
                b.quantity +
                ': ' +
                b.reason,
              target: 'medicines',
              targetId: m.id,
            },
          ],
          { session },
        );
        return movement;
      });
      res.status(201).json(result);
    },
  );

  app.get(
    '/api/medicines/:id/history',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const key = id.parse(req.params.id);
      const med = await Medicine.findById(key).lean();
      if (!med) throw fail(404, 'Medicine batch not found');
      const rows = await StockMovement.find({ medicine: key })
        .populate('supplier', 'name')
        .populate('issuedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(200)
        .lean();
      const dispenseIds = rows
        .filter((m) => m.kind === 'dispense' && m.reference)
        .map((m) => m.reference);
      const dispenseMap = new Map();
      if (dispenseIds.length) {
        const dispenses = await Dispense.find({ _id: { $in: dispenseIds } })
          .populate({
            path: 'prescription',
            select: 'appointment recordNumber',
            populate: {
              path: 'appointment',
              select: 'date doctor patient recordNumber',
              populate: [
                { path: 'patient', select: 'name mobile recordNumber' },
                { path: 'doctor', select: 'name' },
              ],
            },
          })
          .lean();
        for (const d of dispenses) {
          const appt = d.prescription?.appointment;
          dispenseMap.set(String(d._id), {
            patient: appt?.patient || null,
            doctor: appt?.doctor || null,
            prescriptionNumber: d.prescription?.recordNumber ?? null,
          });
        }
      }
      res.json({
        medicine: med,
        movements: rows.map((m) => ({
          ...m,
          ...(m.kind === 'dispense'
            ? dispenseMap.get(String(m.reference)) || {}
            : {}),
        })),
      });
    },
  );

  async function queryDispensingHistory(query) {
    const q = String(query.q || '').trim().toLowerCase();
    const from = query.from ? date.parse(query.from) : '';
    const to = query.to ? date.parse(query.to) : '';
    const filter = {};
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from + 'T00:00:00+05:30');
      if (to) {
        const end = new Date(to + 'T00:00:00+05:30');
        end.setUTCDate(end.getUTCDate() + 1);
        filter.createdAt.$lt = end;
      }
    }
    const rows = await Dispense.find(filter)
      .populate('medicine', 'name batch strength medicineType unit recordNumber')
      .populate('issuedBy', 'name')
      .populate({
        path: 'prescription',
        select: 'recordNumber appointment',
        populate: {
          path: 'appointment',
          select: 'date patient doctor recordNumber',
          populate: [
            { path: 'patient', select: 'name mobile recordNumber' },
            { path: 'doctor', select: 'name' },
          ],
        },
      })
      .sort({ createdAt: -1 })
      .limit(2000)
      .lean();

    const mapped = rows.map((d) => {
      const pt = d.prescription?.appointment?.patient;
      const doc = d.prescription?.appointment?.doctor;
      return {
        _id: d._id,
        createdAt: d.createdAt,
        issueDate: fmtDate(d.createdAt),
        patientName: pt?.name || '—',
        uhid: pt ? formatRecordId(pt, 'UHID-') : '—',
        prescriptionId: d.prescription ? formatRecordId(d.prescription, 'RX-') : '—',
        medicineName: d.medicine?.name || '—',
        medicineStrength: d.medicine?.strength || '',
        batchNumber: d.medicine?.batch || '—',
        issuedQuantity: d.quantity,
        unit: d.medicine?.unit || 'Units',
        doctorName: doc?.name || '—',
        dispensedBy: d.issuedBy?.name || '—',
      };
    });

    if (!q) return mapped;
    return mapped.filter((r) =>
      [
        r.patientName,
        r.uhid,
        r.prescriptionId,
        r.medicineName,
        r.batchNumber,
        r.doctorName,
        r.dispensedBy,
      ].some((v) => String(v).toLowerCase().includes(q)),
    );
  }

  app.get(
    '/api/dispensing-history',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const items = await queryDispensingHistory(req.query);
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = [10, 25, 50].includes(Number(req.query.limit))
        ? Number(req.query.limit)
        : 10;
      const total = items.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * limit;
      res.json({
        items: items.slice(start, start + limit),
        total,
        page: safePage,
        limit,
        totalPages,
      });
    },
  );

  app.get(
    '/api/dispensing-history/export',
    authExact('admin', 'doctor', 'pharmacist'),
    async (req, res) => {
      const items = await queryDispensingHistory(req.query);
      const format = String(req.query.format || 'xlsx').toLowerCase();
      const headers = [
        'Issue Date',
        'Patient Name',
        'UHID',
        'Prescription ID',
        'Medicine',
        'Batch Number',
        'Issued Quantity',
        'Doctor',
        'Dispensed By',
      ];
      const rows = items.map((r) => [
        r.issueDate,
        r.patientName,
        r.uhid,
        r.prescriptionId,
        r.medicineName + (r.medicineStrength ? ' ' + r.medicineStrength : ''),
        r.batchNumber,
        r.issuedQuantity + ' ' + r.unit,
        r.doctorName,
        r.dispensedBy,
      ]);

      if (format === 'xlsx') {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Dispensing History');
        sheet.addRow(headers).font = { bold: true };
        sheet.addRows(rows);
        sheet.columns.forEach((c) => {
          c.width = 20;
        });
        sheet.views = [{ state: 'frozen', ySplit: 1 }];
        res.attachment('dispensing-history.xlsx');
        res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return res.send(Buffer.from(await workbook.xlsx.writeBuffer()));
      }

      if (format === 'pdf') {
        const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
        res.attachment('dispensing-history.pdf');
        res.type('application/pdf');
        doc.pipe(res);
        doc.fontSize(16).text('Hospital OS | Medicine Dispensing History');
        doc.fontSize(10).text('Total records: ' + rows.length);
        doc.moveDown();
        const width = (doc.page.width - 64) / headers.length;
        const renderRow = (cells, bold = false) => {
          doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
          const values = cells.map((v) => String(v ?? ''));
          const height = Math.max(
            18,
            ...values.map((v) => doc.heightOfString(v, { width: width - 6 }) + 8),
          );
          if (doc.y + height > doc.page.height - 32) {
            doc.addPage();
            if (!bold) renderRow(headers, true);
          }
          const y = doc.y;
          values.forEach((v, i) =>
            doc.text(v, 32 + i * width, y, { width: width - 6 }),
          );
          doc
            .moveTo(32, y + height)
            .lineTo(doc.page.width - 32, y + height)
            .strokeColor('#d5dbe0')
            .stroke();
          doc.y = y + height;
          doc.x = 32;
        };
        renderRow(headers, true);
        rows.forEach((row) => renderRow(row));
        doc.end();
        return;
      }

      throw fail(400, 'Unsupported export format');
    },
  );
}
