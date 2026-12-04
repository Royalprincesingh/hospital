import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import mongoose from 'mongoose';import bcrypt from 'bcryptjs';import {User} from '../src/models.js';import {randomUUID} from 'node:crypto';
const uri=process.env.TEST_MONGO_URI;
test('synthetic five-role patient journey', {timeout:120000}, async t=>{
 if(!uri)throw Error('Set TEST_MONGO_URI to a disposable replica set database named hospital_test');
 const parsed=new URL(uri);if(parsed.pathname!=='/hospital_test')throw Error('Refusing to use a non-test database');
 await mongoose.connect(uri);const suffix=randomUUID().slice(0,8);const password='Synthetic-test-only-2026';const hash=await bcrypt.hash(password,10);let child;
 t.after(async()=>{if(child){child.kill('SIGTERM');await new Promise(r=>{if(child.exitCode!==null)return r();const timer=setTimeout(()=>{child.kill('SIGKILL');r()},5000);child.once('exit',()=>{clearTimeout(timer);r()})})}await mongoose.disconnect()});
 const users={};for(const role of ['admin','receptionist','doctor','pharmacist','accountant','otherDoctor'])users[role]=await User.create({name:'Synthetic '+role,email:role+'-'+suffix+'@example.invalid',passwordHash:hash,role:role==='otherDoctor'?'doctor':role,feePaise:50000});
 const port=Number(process.env.TEST_PORT||5511),base='http://127.0.0.1:'+port+'/api/';child=spawn(process.execPath,['src/server.js'],{cwd:new URL('../',import.meta.url),env:{...process.env,MONGO_URI:uri,JWT_SECRET:randomUUID()+randomUUID(),PORT:String(port),HOST:'127.0.0.1'},stdio:'inherit'});
 const request=async(path,token,body,method=body?'POST':'GET',expected=200)=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});const raw=await r.text();assert.equal(r.status,expected,path+': '+raw);return JSON.parse(raw)};
 let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)break;try{if((await fetch(base+'health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,300))}assert.ok(ready,'API startup');assert.equal((await request('ready')).status,'ready');
 const tokens={};for(const [role,u] of Object.entries(users)){const a=await request('login',null,{email:u.email,password});tokens[role]=a.token;assert.equal(a.user.role,u.role)}
 await request('users',tokens.doctor,undefined,'GET',403);
 await request('patients',null,undefined,'GET',401);
 const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const combinedPayload={patient:{name:'Combined registration '+suffix,age:31,mobile:'0000000000',address:'Synthetic test'},doctor:users.doctor.id,date:day,billing:{expectedFeePaise:50000,payments:[{amountPaise:20000,mode:'cash'},{amountPaise:10000,mode:'upi'}],reference:randomUUID()}};
 const combined=await request('walk-in',tokens.receptionist,combinedPayload,'POST',201);const repeated=await request('walk-in',tokens.receptionist,combinedPayload,'POST',201);assert.equal(repeated.appointment._id,combined.appointment._id);assert.equal(repeated.bill._id,combined.bill._id);assert.equal(combined.bill.amountPaise,50000);assert.equal(combined.bill.payments.reduce((s,p)=>s+p.amountPaise,0),30000);
 const listed=await request('appointments',tokens.receptionist);assert.equal(listed.find(a=>a._id===combined.appointment._id).consultationBill._id,combined.bill._id);
 const doctorList=await request('appointments',tokens.doctor);assert.equal(doctorList.find(a=>a._id===combined.appointment._id).consultationBill,undefined);
 await request('walk-in',tokens.receptionist,{...combinedPayload,billing:{...combinedPayload.billing,expectedFeePaise:49999,reference:randomUUID()}},'POST',409);
 await request('walk-in',tokens.receptionist,{...combinedPayload,billing:{...combinedPayload.billing,payments:[{amountPaise:60000,mode:'cash'}],reference:randomUUID()}},'POST',400);
 const disease=await request('diseases',tokens.admin,{name:'Synthetic diagnosis '+suffix},'POST',201);
 const med=await request('medicines',tokens.admin,{name:'Synthetic medicine '+suffix,batch:'TEST',expiry:'2099-12-31',stock:100},'POST',201);
 const pkg=await request('packages',tokens.admin,{name:'Synthetic package '+suffix,pricePaise:300000,durationDays:30,includedMedicines:[{medicine:med._id,quantity:20}]},'POST',201);
 const ap=await request('walk-in',tokens.receptionist,{patient:{name:'Synthetic patient '+suffix,age:30,mobile:'0000000000',address:'Test only'},doctor:users.doctor.id,date:day},'POST',201);
 const other=await request('appointments',tokens.otherDoctor);assert.ok(!other.some(x=>x._id===ap._id));
 const checked=await request('queue/'+ap._id+'/check-in',tokens.receptionist,{});assert.ok(checked.token>0);
 await request('queue/'+ap._id+'/start',tokens.otherDoctor,{},'POST',409);
 await request('queue/'+ap._id+'/start',tokens.doctor,{});
 const rx=await request('prescriptions',tokens.doctor,{appointment:ap._id,diagnoses:[disease._id],medicines:[{medicine:med._id,quantity:5,instructions:'Synthetic instructions only'}],package:pkg._id},'POST',201);
 const bill=await request('bills',tokens.receptionist,{appointment:ap._id,kind:'consultation',payments:[{amountPaise:20000,mode:'cash'},{amountPaise:10000,mode:'upi'}]},'POST',201);
 const payment={amountPaise:20000,mode:'upi',reference:randomUUID()};await request('bills/'+bill._id+'/payments',tokens.accountant,payment);const paid=await request('bills/'+bill._id+'/payments',tokens.accountant,payment);assert.equal(paid.payments.reduce((s,p)=>s+p.amountPaise,0),50000);
 await request('bills/'+bill._id+'/payments',tokens.accountant,{amountPaise:100,mode:'cash',reference:randomUUID()},'POST',409);
 const pb=await request('bills',tokens.accountant,{appointment:ap._id,kind:'package',payments:[{amountPaise:300000,mode:'upi'}]},'POST',201);
 const enroll=await request('enrollments',tokens.accountant,{bill:pb._id,visitLimit:3,consentConfirmed:true},'POST',201);assert.equal(enroll.visitLimit,3);assert.equal(enroll.medicineAllowances[0].quantity,20);
 const issued=await request('dispense',tokens.pharmacist,{prescription:rx._id,medicine:med._id,enrollment:enroll._id},'POST',201);const usage=await request('enrollments',tokens.accountant);assert.equal(usage.find(e=>e._id===enroll._id).medicineAllowances[0].used,5);
 await request('dispense',tokens.pharmacist,{prescription:rx._id,medicine:med._id},'POST',409);
 const meds=await request('medicines',tokens.pharmacist);assert.equal(meds.find(m=>m._id===med._id).stock,95);
 const ret={kind:'patient',source:issued._id,quantity:2,reason:'Synthetic return',reference:randomUUID()};const returned=await request('pharmacy-returns',tokens.pharmacist,ret,'POST',201);assert.equal(returned.disposition,'quarantine');await request('pharmacy-returns',tokens.pharmacist,ret,'POST',201);await request('pharmacy-returns',tokens.pharmacist,{...ret,quantity:4,reference:randomUUID()},'POST',409);assert.equal((await request('medicines',tokens.pharmacist)).find(m=>m._id===med._id).stock,95);
 const history=await request('patients/'+ap.patient+'/history',tokens.admin);assert.ok(history.prescriptions.some(p=>p._id===rx._id));
 await request('patients/'+ap.patient+'/history',tokens.otherDoctor,undefined,'GET',404);
 for(const format of ['xlsx','pdf']){const res=await fetch(base+'reports?type=collections&from='+day+'&to='+day+'&format='+format,{headers:{Authorization:'Bearer '+tokens.accountant}});assert.equal(res.status,200);const bytes=Buffer.from(await res.arrayBuffer());assert.ok(bytes.length>100);assert.equal(bytes.subarray(0,format==='pdf'?4:2).toString(),format==='pdf'?'%PDF':'PK')}
 assert.match(bill.documentNumber,/^REC-[0-9]{4}-[0-9]{7}$/);const pdf=await fetch(base+'bills/'+bill._id+'/pdf',{headers:{Authorization:'Bearer '+tokens.accountant}});assert.equal(pdf.status,200);assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
 const res=await fetch(base+'prescriptions/'+rx._id+'/pdf',{headers:{Authorization:'Bearer '+tokens.doctor}});assert.equal(res.status,200);assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0,4).toString(),'%PDF');
 const nextDay=n=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const patient={name:'Synthetic booking '+suffix,age:30,mobile:'0000000000',address:'Test only'};
 for(let i=1;i<=10;i++){const date=nextDay(i);const slots=await request('slots?doctor='+users.doctor.id+'&date='+date);assert.ok(slots.slots.length);const payload={patient,doctor:users.doctor.id,date,slot:slots.slots[0].slot};const booked=await request('appointments',null,payload,'POST',201);if(i===1){await request('appointments',null,payload,'POST',409);const moved=await request('appointments/'+booked.id+'/reschedule',tokens.receptionist,{date,slot:slots.slots[1].slot,reason:'Synthetic reschedule'});assert.equal(moved.slot,slots.slots[1].slot)}}
 const homepage=await fetch('http://127.0.0.1:'+port+'/');assert.equal(homepage.status,200);assert.match(await homepage.text(),/application\/ld\+json/);
});
