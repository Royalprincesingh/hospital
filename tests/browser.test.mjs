import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {User} from '../backend/src/models.js';
test('Browser smoke: website booking, five roles, all visible navigation modules and mobile', {timeout:180000},async t=>{
 const uri=process.env.TEST_MONGO_URI;
 if(!uri||new URL(uri).pathname!=='/hospital_test')throw Error('Disposable hospital_test replica set required');
 await mongoose.connect(uri);
 let child,browser;
 t.after(async()=>{if(browser)await browser.close();if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},5000);child.once('exit',()=>{clearTimeout(timer);resolve()})})}await mongoose.disconnect()});
 const suffix=randomUUID().slice(0,8),password='Synthetic-browser-only-2026',hash=await bcrypt.hash(password,10),users={};
 for(const role of ['admin','receptionist','doctor','pharmacist','accountant'])users[role]=await User.create({name:'Browser '+role+' '+suffix,email:role+'-browser-'+suffix+'@example.invalid',passwordHash:hash,role,feePaise:50000});
 const port=5512,base='http://127.0.0.1:'+port;
 child=spawn(process.execPath,['src/server.js'],{cwd:new URL('../backend/',import.meta.url),env:{...process.env,MONGO_URI:uri,JWT_SECRET:randomUUID()+randomUUID(),PORT:String(port),HOST:'127.0.0.1'},stdio:'inherit'});
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,300))}assert.ok(ready,'API ready');
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('response',r=>{if(r.url().includes('/api/')&&r.status()>=400)errors.push(r.status()+' '+r.url())});
 await page.goto(base);await page.getByRole('heading',{name:'Book an appointment',exact:true}).waitFor();
 const form=page.locator('#appointment form'),date=new Date();date.setUTCDate(date.getUTCDate()+2);const day=date.toISOString().slice(0,10),patient='Browser patient '+suffix;
 await form.getByLabel('Full name').fill(patient);await form.getByLabel('Age',{exact:true}).fill('32');await form.getByLabel('Mobile number').fill('0000000000');await form.getByLabel('Address').fill('Synthetic test only');await form.locator('select[name=doctor]').selectOption(users.doctor.id);await form.getByLabel('Appointment date').fill(day);
 await form.locator('select[name=slot] option').nth(1).waitFor({state:'attached'});await form.locator('select[name=slot]').selectOption({index:1});
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/appointments')&&r.request().method()==='POST'&&r.status()===201),form.getByRole('button',{name:'Request appointment'}).click()]);
 await page.getByText('Appointment requested. Reference:',{exact:false}).waitFor();
 const login=async role=>{await page.getByRole('button',{name:'Staff Login',exact:true}).click();await page.getByLabel('Email',{exact:true}).fill(users[role].email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Welcome, '+users[role].name,exact:true}).waitFor()};
 const menus={admin:['queue','notifications','appointments','patients','users','diseases','packages','medicines','bills','suppliers','purchases','stock ledger','pharmacy returns','enrollments','expenses','reports','site settings','billing settings','master management','admin audit'],receptionist:['queue','notifications','appointments','patients','packages','bills','enrollments'],doctor:['queue','notifications','appointments','diseases','packages','medicines','prescriptions'],pharmacist:['notifications','medicines','prescriptions','suppliers','purchases','stock ledger','pharmacy returns'],accountant:['notifications','bills','packages','enrollments','expenses','reports']};
 const endpoint={queue:'queue?',notifications:'notifications',reports:null,'site settings':null,'billing settings':'billing-settings','master management':'masters/users'};
 for(const role of Object.keys(menus)){
 await login(role);
 for(const menu of menus[role]){console.log('Browser check: '+role+' / '+menu);
 const key=Object.hasOwn(endpoint,menu)?endpoint[menu]:menu.replaceAll(' ','-');
 const response=key?page.waitForResponse(r=>r.url().includes('/api/'+key)&&r.request().method()==='GET'&&r.ok()):null;
 await page.locator('aside').getByRole('button',{name:menu,exact:true}).click();
 await page.getByRole('heading',{name:menu,exact:true,level:1}).waitFor();
 if(response)await response;
 if(role==='receptionist'&&menu==='appointments'){const row=page.locator('article').filter({hasText:patient}).filter({has:page.getByRole('button',{name:'Confirm',exact:true})});await Promise.all([page.waitForResponse(r=>r.url().includes('/status')&&r.request().method()==='PATCH'&&r.ok()),row.getByRole('button',{name:'Confirm',exact:true}).click()]);}
 }
 await page.setViewportSize({width:390,height:844});await page.locator('aside').getByRole('button',{name:'Dashboard',exact:true}).click();await page.getByRole('heading',{name:'Today\'s overview',exact:true}).waitFor();assert.ok(await page.locator('aside').isVisible());await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 }
 assert.deepEqual(errors,[]);
});
