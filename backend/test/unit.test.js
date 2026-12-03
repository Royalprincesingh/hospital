import test from 'node:test';import assert from 'node:assert/strict';import {checkDoctorDate} from '../src/admin.js';import {User,Appointment,Medicine,roles} from '../src/models.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
test('exactly five staff roles',()=>assert.deepEqual(roles,['admin','receptionist','doctor','pharmacist','accountant']));
test('doctor working days and leave dates',()=>{const d={workingDays:[1],leaveDates:['2026-12-07']};assert.throws(()=>checkDoctorDate(d,'2026-12-07',fail),{status:409});assert.throws(()=>checkDoctorDate(d,'2026-12-08',fail),{status:409});assert.doesNotThrow(()=>checkDoctorDate(d,'2026-12-14',fail))});
test('negative medicine stock rejected',()=>{const m=new Medicine({name:'Test',batch:'B1',expiry:new Date(),stock:-1});assert.ok(m.validateSync()?.errors.stock)});
test('invalid account role rejected',()=>{const u=new User({name:'Test',email:'test@example.invalid',passwordHash:'hash',role:'unknown'});assert.ok(u.validateSync()?.errors.role)});
test('appointment has a unique scoped token index',()=>assert.ok(Appointment.schema.indexes().some(([k,o])=>k.doctor===1&&k.date===1&&k.token===1&&o.unique)));
