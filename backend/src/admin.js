import express from 'express';
import mongoose from 'mongoose';
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {User,Disease,TreatmentPackage,Medicine,Supplier,HospitalSettings,AdminAudit} from './models.js';
export const publicDoctorFields='name department feePaise qualification bio photo publicProfile workingDays leaveDates dailyLimit';
export function checkDoctorDate(doctor,date,fail){const day=new Date(date+'T00:00:00Z').getUTCDay();if(!doctor.workingDays.includes(day)||doctor.leaveDates.includes(date))throw fail(409,'Doctor is unavailable on the selected date')}
const image=z.string().max(200).regex(/^\/media\/[0-9a-f-]+\.(png|jpg|webp)$/).or(z.literal(''));
const str=(max)=>z.string().trim().max(max);
const settings=z.object({hospitalName:str(160).min(1),address:str(500),phone:str(50),email:z.string().email().or(z.literal('')),logo:image,heroTitle:str(200),heroDescription:str(1000),heroImage:image,about:str(5000),seoTitle:str(160),seoDescription:str(320),services:z.array(z.object({title:str(160).min(1),description:str(1000),image})).max(30),gallery:z.array(z.object({image:image.refine(x=>!!x),caption:str(160)})).max(50)});
const defaults={hospitalName:'Hospital OS',address:'',phone:'',email:'',logo:'',heroTitle:'Care that puts you first.',heroDescription:'Book your consultation with our medical team.',heroImage:'',about:'',seoTitle:'Hospital OS',seoDescription:'Hospital appointments and healthcare services.',services:[],gallery:[]};
export function mountAdmin(app,{auth,fail,date,id,name,money,qty}){
 const dir=path.resolve(process.env.MEDIA_DIR||'uploads');
 app.use('/media',express.static(dir,{index:false,dotfiles:'deny',maxAge:'1d',setHeaders:res=>res.setHeader('X-Content-Type-Options','nosniff')}));
 app.post('/api/media',auth('admin'),express.raw({type:['image/jpeg','image/png','image/webp'],limit:'5mb'}),async(req,res)=>{const b=req.body,t=req.get('content-type');if(!Buffer.isBuffer(b)||b.length<16)throw fail(400,'Invalid image');const jpg=t==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255,png=t==='image/png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),webp=t==='image/webp'&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';if(!jpg&&!png&&!webp)throw fail(400,'Only JPEG, PNG and WebP images are supported');await mkdir(dir,{recursive:true});const file=randomUUID()+'.'+(jpg?'jpg':png?'png':'webp');await writeFile(path.join(dir,file),b,{flag:'wx'});res.status(201).json({url:'/media/'+file})});
 const read=async()=>{const s=await HospitalSettings.findOne({key:'primary'}).lean();return {...defaults,...(s?Object.fromEntries(Object.keys(defaults).map(k=>[k,s[k]??defaults[k]])): {})}};
 app.get('/api/site',async(_,res)=>res.json(await read()));
 app.put('/api/site',auth('admin'),async(req,res)=>{const b=settings.parse(req.body);await mongoose.connection.transaction(async session=>{await HospitalSettings.updateOne({key:'primary'},{$set:{...b,updatedBy:req.user.id}},{upsert:true,runValidators:true,session});await AdminAudit.create([{actor:req.user.id,action:'update',target:'site',targetId:'primary'}],{session})});res.json(await read())});
 const active=z.boolean();
 const schemas={users:[User,z.object({name,active,department:str(160),qualification:str(200),bio:str(2000),photo:image,registrationNumber:str(100),publicProfile:z.boolean(),feePaise:money,workingDays:z.array(z.number().int().min(0).max(6)).max(7).transform(a=>[...new Set(a)]),leaveDates:z.array(date).max(365),dailyLimit:z.number().int().min(1).max(500)}).partial()],diseases:[Disease,z.object({name,active}).partial()],packages:[TreatmentPackage,z.object({name,active}).partial()],medicines:[Medicine,z.object({active}).partial()],suppliers:[Supplier,z.object({name,active,mobile:str(30),address:str(500)}).partial()]};
 app.get('/api/masters/:kind',auth('admin'),async(req,res)=>{const item=schemas[req.params.kind];if(!Array.isArray(item))throw fail(404,'Unknown master');res.json(await item[0].find().sort({createdAt:-1}).limit(500))});
 app.patch('/api/masters/:kind/:id',auth('admin'),async(req,res)=>{const item=schemas[req.params.kind];if(!Array.isArray(item))throw fail(404,'Unknown master');const b=item[1].strict().parse(req.body),key=id.parse(req.params.id);if(!Object.keys(b).length)throw fail(400,'No changes supplied');const doc=await mongoose.connection.transaction(async session=>{const existing=await item[0].findById(key).session(session);if(!existing)throw fail(404,'Record unavailable');if(req.params.kind==='users'&&existing.role==='admin'&&b.active===false)throw fail(409,'Admin accounts cannot be disabled from this screen');const out=await item[0].findByIdAndUpdate(key,{$set:b},{new:true,runValidators:true,session});await AdminAudit.create([{actor:req.user.id,action:'update',target:req.params.kind,targetId:key}],{session});return out});res.json(doc)});
 app.get('/api/admin-audit',auth('admin'),async(_,res)=>res.json(await AdminAudit.find().populate('actor','name').sort({createdAt:-1}).limit(500)));
}
