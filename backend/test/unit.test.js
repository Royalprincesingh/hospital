import test from 'node:test';import assert from 'node:assert/strict';import {checkDoctorDate} from '../src/admin.js';import {User,Appointment,Medicine,roles} from '../src/models.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
test('exactly two staff roles',()=>assert.deepEqual(roles,['admin','receptionist']));
test('doctor working days and leave dates',()=>{const d={workingDays:[1],leaveDates:['2026-12-07']};assert.throws(()=>checkDoctorDate(d,'2026-12-07',fail),{status:409});assert.throws(()=>checkDoctorDate(d,'2026-12-08',fail),{status:409});assert.doesNotThrow(()=>checkDoctorDate(d,'2026-12-14',fail))});
test('negative medicine stock rejected',()=>{const m=new Medicine({name:'Test',batch:'B1',expiry:new Date(),stock:-1});assert.ok(m.validateSync()?.errors.stock)});
test('invalid account role rejected',()=>{const u=new User({name:'Test',email:'test@example.invalid',passwordHash:'hash',role:'unknown'});assert.ok(u.validateSync()?.errors.role)});
test('legacy staff roles are rejected',()=>{for(const role of ['doctor','pharmacist','accountant']){const u=new User({name:'Test',email:role+'@example.invalid',passwordHash:'hash',role});assert.ok(u.validateSync()?.errors.role)}});
test('appointment has a unique scoped token index',()=>assert.ok(Appointment.schema.indexes().some(([k,o])=>k.doctor===1&&k.date===1&&k.token===1&&o.unique)));

import {billNumber,financialYear} from '../src/billing.js';import {scheduleSlots,slotSchema} from '../src/scheduling.js';
test('financial year boundary and 16 character bill number',()=>{assert.equal(financialYear('2027-03-31'),'2627');assert.equal(financialYear('2027-04-01'),'2728');assert.equal(billNumber('bill-of-supply','2026-12-03',1),'BOS-2627-0000001');assert.equal(billNumber('internal','2026-12-03',1).length,16);assert.throws(()=>billNumber('internal','2026-12-03',10000000))});
test('slot generation excludes incomplete trailing slots',()=>{assert.deepEqual(scheduleSlots({sessionStart:'09:00',sessionEnd:'09:50',slotMinutes:20}),[{slot:'09:00',slotEnd:'09:20'},{slot:'09:20',slotEnd:'09:40'}]);assert.equal(slotSchema.safeParse('24:00').success,false)});
