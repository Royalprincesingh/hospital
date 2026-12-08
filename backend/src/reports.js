import mongoose from 'mongoose';
import {formatRecordId} from './recordSequence.js';
import {formatBillReference} from './billReferences.js';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import {Appointment,Patient,Prescription,Bill,Purchase,Medicine,StockMovement,Expense,Enrollment,HospitalSettings,BillingConfig} from './models.js';
const asDate=x=>String(x||'').slice(0,10);
const iso=x=>x?new Date(x).toISOString():'';
const rupees=x=>(x||0)/100;
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const maxRows=10000;
export function mountReports(app,{auth,fail,date,id}){
 const read=async(type,from,to)=>{
 const start=new Date(from+'T00:00:00+05:30'),end=new Date(to+'T00:00:00+05:30');end.setUTCDate(end.getUTCDate()+1);
 const range={$gte:start,$lt:end},days={$gte:from,$lte:to};
 const bounded=async query=>{const a=await query.limit(maxRows+1).lean();if(a.length>maxRows)throw fail(413,'Too many rows; use a shorter date range');return a};
 const result=(headers,rows)=>{if(rows.length>maxRows)throw fail(413,'Too many rows; use a shorter date range');return {headers,rows}};
 const paySummary=payments=>(payments||[]).length?[...new Set(payments.map(p=>String(p.mode||'').toUpperCase()).filter(Boolean))].join(' + '):'Unpaid';
 const ptLabel=p=>p?.name?`${p.name} (${formatRecordId(p,'UHID-')})`:'—';
 if(type==='appointments'){const a=await bounded(Appointment.find({date:days}).populate('patient','name recordNumber').populate('doctor','name').sort({date:1}));const bills=a.length?await Bill.find({appointment:{$in:a.map(x=>x._id)}}).select('appointment payments').lean():[];const payMap=new Map();for(const b of bills){const k=String(b.appointment);if(!payMap.has(k))payMap.set(k,[]);payMap.get(k).push(...(b.payments||[]))}return result(['Date','Patient Name','Doctor','Status','Payment Mode','Consultation fee INR'],a.map(x=>[x.date,ptLabel(x.patient),x.doctor?.name||'',x.status,payMap.has(String(x._id))?paySummary(payMap.get(String(x._id))):'Unbilled',rupees(x.feePaise)]))}
 if(type==='collections'){const a=await bounded(Bill.find({$or:[{'payments.receivedAt':range},{'payments.receivedAt':{$exists:false},createdAt:range}]}).populate('patient','name recordNumber').populate({path:'appointment',populate:{path:'doctor',select:'name'}}));return result(['Receipt time UTC','Bill reference','Patient Name','Doctor','Type','Mode','Received INR'],a.flatMap(b=>b.payments.filter(p=>{const t=new Date(p.receivedAt||b.createdAt);return t>=start&&t<end}).map(p=>[iso(p.receivedAt||b.createdAt),formatBillReference(b),ptLabel(b.patient),b.appointment?.doctor?.name||'',b.kind,String(p.mode||'').toUpperCase(),rupees(p.amountPaise)])))}
 if(type==='bills'){const a=await bounded(Bill.find({createdAt:range}).populate('patient','name recordNumber').populate({path:'appointment',populate:{path:'doctor',select:'name'}}));return result(['Bill date UTC','Bill reference','Patient Name','Doctor','Type','Description','Payment Mode','Billed INR','Paid to date INR','Current balance INR'],a.map(b=>{const paid=b.payments.reduce((s,p)=>s+p.amountPaise,0);return [iso(b.createdAt),formatBillReference(b),ptLabel(b.patient),b.appointment?.doctor?.name||'',b.kind,b.description,paySummary(b.payments),rupees(b.amountPaise),rupees(paid),rupees(b.amountPaise-paid)]}))}
 if(type==='purchases'){const a=await bounded(Purchase.find({createdAt:range}).populate('supplier','name').populate('medicine','name batch'));return result(['Date UTC','Supplier','Invoice','Medicine','Batch','Units','Unit cost INR','Total INR'],a.map(x=>[iso(x.createdAt),x.supplier?.name||'',x.invoice,x.medicine?.name||'',x.medicine?.batch||'',x.quantity,rupees(x.unitCostPaise),rupees(x.quantity*x.unitCostPaise)]))}
 if(type==='stock'){const a=await bounded(Medicine.find({active:true}).sort({name:1}));return result(['Medicine','Batch','Expiry','Current units'],a.map(x=>[x.name,x.batch,iso(x.expiry).slice(0,10),x.stock]))}
 if(type==='consumption'){const a=await bounded(StockMovement.find({kind:'dispense',createdAt:range}).populate('medicine','name batch'));return result(['Date UTC','Medicine','Batch','Units dispensed'],a.map(x=>[iso(x.createdAt),x.medicine?.name||'',x.medicine?.batch||'',-x.quantity]))}
 if(type==='expenses'){const a=await bounded(Expense.find({date:days}).sort({date:1}));return result(['Date','Category','Description','Mode','Amount INR'],a.map(x=>[x.date,x.category,x.description,String(x.mode||'').toUpperCase(),rupees(x.amountPaise)]))}
 if(type==='packages'){const a=await bounded(Enrollment.find({startDate:days}).populate('patient','name recordNumber').populate('bill','amountPaise payments'));return result(['Package','Patient Name','Start','End','Visit allowance','Visits used','Payment Mode','Amount INR','Current status'],a.map(x=>[x.packageName,ptLabel(x.patient),x.startDate,x.endDate,x.visitLimit,x.visits.length,paySummary(x.bill?.payments),rupees(x.amountPaidPaise||x.bill?.amountPaise||0),x.endDate<today()?'Expired':x.visits.length>=x.visitLimit?'Exhausted':'Active']))}
 if(type==='patients'){const a=await bounded(Patient.find({createdAt:range}).select('name mobile createdAt recordNumber'));return result(['Registration date UTC','UHID','Patient Name','Mobile'],a.map(x=>[iso(x.createdAt),formatRecordId(x,'UHID-'),x.name||'—',x.mobile||'—']))}
 throw fail(404,'Unknown report');
 };
 app.get('/api/reports',auth('admin','accountant'),async(req,res)=>{const type=String(req.query.type||'collections');if(req.user.role==='accountant'&&!['collections','bills','expenses','packages'].includes(type))throw fail(403,'Report unavailable for role');const from=date.parse(req.query.from),to=date.parse(req.query.to);if(from>to||(Date.parse(to)-Date.parse(from))/86400000>366)throw fail(400,'Select a valid date range up to one year');const {headers,rows}=await read(type,from,to);res.set('Cache-Control','no-store');const format=req.query.format||'json';
 const doctorFilter=String(req.query.doctor||'').trim();
 const modeFilter=String(req.query.mode||'').trim().toUpperCase();
 const docCol=headers.indexOf('Doctor');
 const modeCol=headers.findIndex(h=>h==='Mode'||h==='Payment Mode');
 const filteredRows=rows.filter(r=>{
  if(doctorFilter&&doctorFilter!=='all'&&docCol!==-1&&String(r[docCol]||'').toLowerCase()!==doctorFilter.toLowerCase())return false;
  if(modeFilter&&modeFilter!=='ALL'&&modeCol!==-1){
   const cell=String(r[modeCol]||'').toUpperCase();
   if(modeFilter==='UNPAID'){if(cell!=='UNPAID'&&cell!=='UNBILLED')return false}
   else if(!cell.split(/\s*\+\s*/).includes(modeFilter))return false;
  }
  return true;
 });
 if(format==='json')return res.json({headers,rows:filteredRows});const filename='hospital-'+type+'-'+from+'-'+to;
 const totalRow=filteredRows.length&&headers.some(h=>/(INR|Units)/i.test(h))?headers.map((h,j)=>j===0?'Total ('+filteredRows.length+')':/(INR|Units)/i.test(h)?(/INR/i.test(h)?filteredRows.reduce((s,r)=>s+(Number(r[j])||0),0).toFixed(2):filteredRows.reduce((s,r)=>s+(Number(r[j])||0),0)):''):null;
 const exportRows=totalRow?[...filteredRows,totalRow]:filteredRows;
 if(format==='xlsx'){const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Report');sheet.addRow(headers).font={bold:true};sheet.addRows(exportRows);if(totalRow)sheet.getRow(exportRows.length+1).font={bold:true};sheet.columns.forEach(c=>c.width=24);sheet.views=[{state:'frozen',ySplit:1}];res.attachment(filename+'.xlsx');res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');return res.send(Buffer.from(await workbook.xlsx.writeBuffer()))}
 if(format==='pdf'){const [site,billCfg]=await Promise.all([HospitalSettings.findOne({key:'primary'}).lean(),BillingConfig.findOne({key:'primary'}).lean()]);const clinicName=site?.hospitalName||billCfg?.supplierName||'Hospital OS';const clinicSub=[site?.address||billCfg?.address,site?.phone||billCfg?.phone].filter(Boolean).join('  |  ');const filterNote=[doctorFilter&&doctorFilter!=='all'?'Doctor: '+doctorFilter:'',modeFilter&&modeFilter!=='ALL'?'Payment: '+modeFilter:''].filter(Boolean).join('  |  ');const doc=new PDFDocument({size:'A4',layout:'landscape',margin:32});res.attachment(filename+'.pdf');res.type('application/pdf');doc.pipe(res);doc.font('Helvetica-Bold').fontSize(16).fillColor('#0B1F3A').text(clinicName);if(clinicSub)doc.font('Helvetica').fontSize(8.5).fillColor('#526577').text(clinicSub);doc.moveDown(0.25);doc.font('Helvetica-Bold').fontSize(11).fillColor('#0891B2').text(type.toUpperCase()+' REPORT');doc.font('Helvetica').fontSize(9).fillColor('#526577').text(from+' to '+to+' (IST)  |  '+filteredRows.length+' records'+(filterNote?'  |  '+filterNote:''));if(type==='stock')doc.text('Current stock snapshot; dates do not filter this report.');doc.moveDown(0.5);const width=(doc.page.width-64)/headers.length;const isNumCol=i=>/(INR|Units)/i.test(headers[i]||'');const fmtCell=(v,i)=>{if(v===''||v===null||v===undefined)return '';if(/INR/i.test(headers[i]||'')&&!Number.isNaN(Number(v)))return Number(v).toFixed(2);return String(v)};const renderRow=(cells,bold=false,fill=null)=>{doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(8.5);const values=cells.map((v,i)=>bold&&fill==='#E8F3FF'?String(v??''):fmtCell(v,i));const height=Math.max(20,...values.map(v=>doc.heightOfString(v,{width:width-10})+10));if(doc.y+height>doc.page.height-32){doc.addPage();if(fill!=='#E8F3FF')renderRow(headers,true,'#E8F3FF')}const y=doc.y;if(fill){doc.rect(32,y,doc.page.width-64,height).fill(fill)}doc.fillColor(bold?'#0B1F3A':'#102E48');values.forEach((v,i)=>doc.text(v,32+i*width+5,y+5,{width:width-10,align:isNumCol(i)?'right':'left'}));doc.moveTo(32,y+height).lineTo(doc.page.width-32,y+height).strokeColor('#DCE5ED').stroke();doc.y=y+height;doc.x=32};renderRow(headers,true,'#E8F3FF');exportRows.forEach((row,idx)=>renderRow(row,Boolean(totalRow&&idx===exportRows.length-1),Boolean(totalRow&&idx===exportRows.length-1)?'#F0F7FF':null));doc.end();return}
 throw fail(400,'Unsupported export format');
 });
 app.get('/api/dashboard-trends',auth(),async(req,res)=>{
 const role=req.user.role,day=today(),first=new Date(day+'T12:00:00Z');first.setUTCDate(first.getUTCDate()-6);
 const days=Array.from({length:7},(_,i)=>{const d=new Date(first);d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)});
 const start=new Date(days[0]+'T00:00:00+05:30'),end=new Date(new Date(day+'T00:00:00+05:30').getTime()+86400000),result={day,days};
 if(['admin','receptionist','doctor'].includes(role)){
 const scope={date:{$gte:days[0],$lte:day},...(role==='doctor'?{doctor:req.user.id}:{})};
 const counts=await Appointment.aggregate([{$match:{...scope,...(role==='doctor'?{doctor:new mongoose.Types.ObjectId(req.user.id)}:{})}},{$group:{_id:{date:'$date',status:'$status'},count:{$sum:1}}}]);
 result.visits=days.map(date=>{const list=counts.filter(x=>x._id.date===date);return {date,total:list.reduce((n,x)=>n+x.count,0),completed:list.find(x=>x._id.status==='completed')?.count||0}});
 result.statuses=['requested','confirmed','consulting','completed','cancelled'].map(status=>({status,count:counts.find(x=>x._id.date===day&&x._id.status===status)?.count||0}));
 }
 if(['admin','accountant','doctor'].includes(role)){
 const [payments,expenses]=await Promise.all([Bill.aggregate([{$match:{'payments.receivedAt':{$gte:start,$lt:end}}},{$unwind:'$payments'},{$match:{'payments.receivedAt':{$gte:start,$lt:end}}},{$group:{_id:{$dateToString:{format:'%Y-%m-%d',date:'$payments.receivedAt',timezone:'Asia/Kolkata'}},total:{$sum:'$payments.amountPaise'}}}]),Expense.aggregate([{$match:{date:{$gte:days[0],$lte:day}}},{$group:{_id:'$date',total:{$sum:'$amountPaise'}}}])]);
 result.finance=days.map(date=>({date,received:rupees(payments.find(x=>x._id===date)?.total),expenses:rupees(expenses.find(x=>x._id===date)?.total)}));
 }
 res.json(result)
 });
 app.get('/api/dashboard',auth(),async(req,res)=>{const role=req.user.role,day=today(),start=new Date(day+'T00:00:00+05:30'),end=new Date(start.getTime()+86400000);const stats={};if(['admin','receptionist','doctor'].includes(role)){const scope={date:day,...(role==='doctor'?{doctor:req.user.id}:{})};stats['Appointments today']=await Appointment.countDocuments(scope);stats['Completed today']=await Appointment.countDocuments({...scope,status:'completed'});stats['Confirmed today']=await Appointment.countDocuments({...scope,status:'confirmed'})}if(['admin','accountant'].includes(role)){const rows=await Bill.aggregate([{$unwind:'$payments'},{$match:{'payments.receivedAt':{$gte:start,$lt:end}}},{$group:{_id:null,total:{$sum:'$payments.amountPaise'}}}]);stats['Collections today (INR)']=rupees(rows[0]?.total);const expenses=await Expense.aggregate([{$match:{date:day}},{$group:{_id:null,total:{$sum:'$amountPaise'}}}]);stats['Expenses today (INR)']=rupees(expenses[0]?.total)}if(['admin','pharmacist'].includes(role)){stats['Low stock batches']=await Medicine.countDocuments({active:true,$expr:{$lte:['$stock',{$ifNull:['$lowStockThreshold',10]}]}});stats['Expired batches']=await Medicine.countDocuments({active:true,expiry:{$lte:new Date()}})}res.json(stats)});
 app.get('/api/dashboard/overview',auth(),async(req,res)=>{
  const role=req.user.role,isAdmin=role==='admin'||role==='doctor',day=today(),start=new Date(day+'T00:00:00+05:30'),end=new Date(start.getTime()+86400000),yestStart=new Date(start.getTime()-86400000);
  const days=[];for(let i=6;i>=0;i--){const d=new Date(start.getTime()-i*86400000);const isoDay=d.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});const lbl=d.toLocaleDateString('en-US',{weekday:'short',timeZone:'Asia/Kolkata'});days.push({date:isoDay,label:lbl})}
  const apptScope={};
  const canAppt=['admin','receptionist','doctor'].includes(role),canMoney=isAdmin||role==='accountant',canStock=isAdmin||role==='pharmacist';
  const [todayAppts,trendAppts,totalPatients,activeTreatments,medAgg,lowStock,expiredBatches,todayCol,yestCol,todayExp,recentAppts,recentBills,recentRx]=await Promise.all([
   canAppt?Appointment.find({date:day,...apptScope}).populate('patient','name recordNumber').populate('doctor','name').sort({token:1,createdAt:1}).lean():[],
   canAppt?Appointment.aggregate([{$match:{date:{$gte:days[0].date,$lte:day},status:{$ne:'cancelled'},...apptScope}},{$group:{_id:'$date',count:{$sum:1}}}]):[],
   isAdmin||role==='receptionist'?Patient.countDocuments():0,
   isAdmin||role==='receptionist'||role==='accountant'?Enrollment.countDocuments({endDate:{$gte:day}}):0,
   canStock?Medicine.aggregate([{$match:{active:true}},{$group:{_id:null,units:{$sum:'$stock'},batches:{$sum:1}}}]):[],
   canStock?Medicine.countDocuments({active:true,$expr:{$lte:['$stock',{$ifNull:['$lowStockThreshold',10]}]}}):0,
   canStock?Medicine.countDocuments({active:true,expiry:{$lte:new Date()}}):0,
   canMoney?Bill.aggregate([{$unwind:'$payments'},{$match:{'payments.receivedAt':{$gte:start,$lt:end}}},{$group:{_id:null,total:{$sum:'$payments.amountPaise'}}}]):[],
   canMoney?Bill.aggregate([{$unwind:'$payments'},{$match:{'payments.receivedAt':{$gte:yestStart,$lt:start}}},{$group:{_id:null,total:{$sum:'$payments.amountPaise'}}}]):[],
   canMoney?Expense.aggregate([{$match:{date:day}},{$group:{_id:null,total:{$sum:'$amountPaise'}}}]):[],
   canAppt?Appointment.find(apptScope).populate('patient','name recordNumber').populate('doctor','name').sort({createdAt:-1}).limit(5).lean():[],
   role==='accountant'?Bill.find().populate('patient','name recordNumber').populate({path:'appointment',populate:{path:'doctor',select:'name'}}).sort({createdAt:-1}).limit(5).lean():[],
   role==='pharmacist'?Prescription.find().populate({path:'appointment',populate:[{path:'patient',select:'name recordNumber'},{path:'doctor',select:'name'}]}).sort({createdAt:-1}).limit(5).lean():[]
  ]);
  const trendMap=new Map(trendAppts.map(x=>[x._id,x.count]));
  const trend=days.map(d=>({date:d.date,label:d.label,count:trendMap.get(d.date)||0}));
  const countStatus=s=>todayAppts.filter(a=>a.status===s).length;
  const breakdown=[
   {label:'Completed',count:countStatus('completed'),color:'#10b981'},
   {label:'Confirmed',count:countStatus('confirmed'),color:'#2563eb'},
   {label:'Consulting',count:countStatus('consulting'),color:'#f59e0b'},
   {label:'Requested',count:countStatus('requested'),color:'#8b5cf6'}
  ];
  const recentIds=recentAppts.map(a=>a._id);
  const billsForRecent=recentIds.length?await Bill.find({appointment:{$in:recentIds}}).lean():[];
  const billsByAppt=new Map();for(const b of billsForRecent){const k=String(b.appointment);if(!billsByAppt.has(k))billsByAppt.set(k,[]);billsByAppt.get(k).push(b)}
  const recent=role==='accountant'?recentBills.map(b=>{const paid=(b.payments||[]).reduce((n,p)=>n+p.amountPaise,0);return {id:b._id,patient:b.patient?.name||'—',uhid:formatRecordId(b.patient,'UHID-'),doctor:b.appointment?.doctor?.name||'—',type:b.kind==='package'?'Package':'Consultation',amountPaise:b.amountPaise,status:paid>=b.amountPaise?'Paid':paid>0?'Partial':'Unpaid'}}):role==='pharmacist'?recentRx.map(p=>({id:p._id,patient:p.appointment?.patient?.name||'—',uhid:formatRecordId(p.appointment?.patient,'UHID-'),doctor:p.appointment?.doctor?.name||'—',type:(p.medicines?.length||0)+' medicine(s)',amountPaise:null,status:'Prescribed'})):recentAppts.map(a=>{const bs=billsByAppt.get(String(a._id))||[];const total=bs.length?bs.reduce((n,b)=>n+b.amountPaise,0):a.feePaise;const paid=bs.reduce((n,b)=>n+(b.payments||[]).reduce((s,p)=>s+p.amountPaise,0),0);const payStatus=!bs.length?'Unbilled':paid>=total?'Paid':paid>0?'Partial':'Unpaid';return {id:a._id,patient:a.patient?.name||'—',uhid:formatRecordId(a.patient,'UHID-'),doctor:a.doctor?.name||'—',type:a.slot?'Scheduled':'Walk-in',amountPaise:total,status:payStatus}});
  res.json({
   summary:{
    appointmentsToday:todayAppts.filter(a=>a.status!=='cancelled').length,
    confirmedToday:countStatus('confirmed'),
    consultingToday:countStatus('consulting'),
    completedToday:countStatus('completed'),
    pendingToday:countStatus('requested'),
    collectionsToday:rupees(todayCol[0]?.total),
    collectionsYesterday:rupees(yestCol[0]?.total),
    expensesToday:rupees(todayExp[0]?.total),
    totalPatients,
    activeTreatments,
    medicineUnits:medAgg[0]?.units||0,
    medicineBatches:medAgg[0]?.batches||0,
    lowStockBatches:lowStock,
    expiredBatches
   },
   trend,
   breakdown,
   queuePreview:todayAppts.filter(a=>['confirmed','consulting','requested'].includes(a.status)).slice(0,4).map(a=>({id:a._id,token:a.token,patient:a.patient?.name||'—',doctor:a.doctor?.name||'—',slot:a.slot||'Walk-in',status:a.status,checkedIn:!!a.checkedInAt})),
   recent
  });
 });
 app.get('/api/patients/:id/report',auth('admin','receptionist','doctor'),async(req,res)=>{
  const pid=id.parse(req.params.id),isAdmin=req.user.role==='admin'||req.user.role==='doctor';
  const appointments=await Appointment.find({patient:pid}).populate('doctor','name').sort({date:-1,createdAt:-1}).limit(500).lean();
  const patient=await Patient.findById(pid).lean();if(!patient)throw fail(404,'Patient unavailable');
  const keys=appointments.map(a=>a._id);
  const [prescriptions,bills,enrollments,site]=await Promise.all([
   req.user.role==='receptionist'?[]:Prescription.find({appointment:{$in:keys}}).populate('diagnoses','name').populate('medicines.medicine','name batch').populate('package','name').sort({createdAt:-1}).lean(),
   Bill.find({appointment:{$in:keys}}).sort({createdAt:-1}).lean(),
   Enrollment.find({patient:pid}).sort({createdAt:-1}).lean(),
   HospitalSettings.findOne({key:'primary'}).lean()
  ]);
  const uhid=formatRecordId(patient,'UHID-'),regDate=patient.createdAt?new Date(patient.createdAt).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):'—';
  const format=String(req.query.format||'pdf').toLowerCase(),filename='patient-'+uhid;
  const totalBilled=bills.reduce((s,b)=>s+(b.amountPaise||0),0),totalPaid=bills.reduce((s,b)=>s+(b.payments||[]).reduce((n,p)=>n+p.amountPaise,0),0);
  res.set('Cache-Control','no-store');
  if(format==='xlsx'){
   const wb=new ExcelJS.Workbook();
   const s1=wb.addWorksheet('Patient Summary');
   s1.addRow(['Field','Value']).font={bold:true};
   s1.addRows([['Hospital',site?.hospitalName||'Hospital OS'],['UHID',uhid],['Name',patient.name],['Age',patient.age+' yrs'],['Mobile',patient.mobile],['Address',patient.address||'—'],['Registered On',regDate],['Total Appointments',appointments.length],...(req.user.role==='doctor'?[]:[['Total Billed (INR)',rupees(totalBilled)],['Total Paid (INR)',rupees(totalPaid)],['Balance Due (INR)',rupees(totalBilled-totalPaid)]]),...(req.user.role==='receptionist'?[]:[['Total Prescriptions',prescriptions.length]])]);
   s1.columns.forEach(c=>c.width=28);
   const s2=wb.addWorksheet('Appointments');
   s2.addRow(['Ref','Date','Time','Token','Doctor','Fee (INR)','Status']).font={bold:true};
   s2.addRows(appointments.map(a=>[formatRecordId(a,'APT-'),a.date,a.slot?a.slot+(a.slotEnd?' - '+a.slotEnd:''):'Walk-in',a.token?String(a.token).padStart(3,'0'):'—',a.doctor?.name||'',rupees(a.feePaise),a.status]));
   s2.columns.forEach(c=>c.width=20);
   if(req.user.role!=='doctor'){
    const s3=wb.addWorksheet('Billing History');
    s3.addRow(['Bill Ref','Document No','Description','Total (INR)','Paid (INR)','Due (INR)','Payments','Status']).font={bold:true};
    s3.addRows(bills.map(b=>{const paid=(b.payments||[]).reduce((n,p)=>n+p.amountPaise,0),due=b.amountPaise-paid;return ['Bill '+formatBillReference(b),b.documentNumber||'—',b.description,rupees(b.amountPaise),rupees(paid),rupees(due),(b.payments||[]).map(p=>p.mode.toUpperCase()+' '+rupees(p.amountPaise)).join(', ')||'—',due===0?'Paid':paid?'Partial':'Unpaid']}));
    s3.columns.forEach(c=>c.width=22);
    const s4=wb.addWorksheet('Packages');
    s4.addRow(['Ref','Package','Start Date','End Date','Visits Used','Status']).font={bold:true};
    s4.addRows(enrollments.map(e=>[formatRecordId(e,'ENR-'),e.packageName,e.startDate,e.endDate,e.visits.length+'/'+e.visitLimit,e.endDate<today()?'Expired':e.visits.length>=e.visitLimit?'Exhausted':'Active']));
    s4.columns.forEach(c=>c.width=22);
   }
   if(req.user.role!=='receptionist'){
    const s5=wb.addWorksheet('Prescriptions');
    s5.addRow(['Ref','Diagnoses','Medicines','Packages','Notes']).font={bold:true};
    s5.addRows(prescriptions.map(p=>{const pkgs=(p.packageSelections?.length?p.packageSelections.map(x=>x.name):p.package?[p.package.name]:[]).filter(Boolean);return [formatRecordId(p,'RX-'),p.diagnoses.map(d=>d.name).join(', '),p.medicines.map(m=>(m.medicine?.name||'Medicine')+' x '+m.quantity+' ('+m.instructions+')').join('; ')||'—',pkgs.join(', ')||'—',p.notes||'—']}));
    s5.columns.forEach(c=>c.width=28);
   }
   res.attachment(filename+'.xlsx');res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }
  if(format==='pdf'){
   const doc=new PDFDocument({size:'A4',margin:34});
   res.attachment(filename+'.pdf');res.type('application/pdf');doc.pipe(res);
   const W=doc.page.width-68,ensure=h=>{if(doc.y+h>doc.page.height-40)doc.addPage()};
   const drawTable=(headers,tRows,widths)=>{
    const render=(cells,bold=false,fill=null)=>{
     doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(8.5);
     const vals=cells.map(v=>String(v??'—')),h=Math.max(18,...vals.map((v,i)=>doc.heightOfString(v,{width:widths[i]-8})+8));
     ensure(h);const y=doc.y;
     if(fill){doc.rect(34,y,W,h).fill(fill);doc.fillColor('#111827')}
     let x=34;vals.forEach((v,i)=>{doc.text(v,x+4,y+4,{width:widths[i]-8});x+=widths[i]});
     doc.moveTo(34,y+h).lineTo(34+W,y+h).strokeColor('#d7e0ea').stroke();
     doc.y=y+h;doc.x=34;
    };
    render(headers,true,'#eef4fb');
    tRows.forEach(r=>render(r,false,null));
   };
   doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f2438').text(site?.hospitalName||'Hospital OS');
   if(site?.address||site?.phone)doc.font('Helvetica').fontSize(9).fillColor('#526577').text([site.address,site.phone].filter(Boolean).join(' · '));
   doc.moveDown(0.3).font('Helvetica-Bold').fontSize(12).fillColor('#1d4ed8').text('PATIENT FULL REPORT — '+uhid);
   doc.font('Helvetica').fontSize(8.5).fillColor('#526577').text('Generated: '+new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' (IST)');
   doc.moveDown(0.5);
   const boxY=doc.y;
   doc.rect(34,boxY,W,58).fillAndStroke('#f6f9fd','#d5e3f0');
   doc.fillColor('#0f2438').font('Helvetica-Bold').fontSize(10).text(patient.name+' ('+uhid+')',44,boxY+8);
   doc.font('Helvetica').fontSize(9).fillColor('#29465d').text('Age: '+patient.age+' yrs   |   Mobile: '+patient.mobile+'   |   Registered: '+regDate,44,boxY+24);
   doc.text('Address: '+(patient.address||'—'),44,boxY+39,{width:W-20});
   doc.y=boxY+66;doc.x=34;
   const summary=['Appointments: '+appointments.length,...(req.user.role==='doctor'?[]:['Billed: INR '+rupees(totalBilled).toFixed(2),'Paid: INR '+rupees(totalPaid).toFixed(2),'Due: INR '+rupees(totalBilled-totalPaid).toFixed(2)]),...(req.user.role==='receptionist'?[]:['Prescriptions: '+prescriptions.length])];
   doc.font('Helvetica-Bold').fontSize(9).fillColor('#1e3a5f').text(summary.join('   ·   '));
   doc.moveDown(0.7);
   doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f2438').text('Appointments ('+appointments.length+')');doc.moveDown(0.25);
   if(appointments.length)drawTable(['Ref','Date','Time','Token','Doctor','Fee (INR)','Status'],appointments.map(a=>[formatRecordId(a,'APT-'),a.date,a.slot?a.slot+(a.slotEnd?'-'+a.slotEnd:''):'Walk-in',a.token?String(a.token).padStart(3,'0'):'—',a.doctor?.name||'—',rupees(a.feePaise).toFixed(2),a.status]),[62,68,78,44,120,70,W-442]);
   else doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('No appointments recorded.');
   if(req.user.role!=='doctor'){
    doc.moveDown(0.8);ensure(40);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f2438').text('Billing History ('+bills.length+')');doc.moveDown(0.25);
    if(bills.length)drawTable(['Bill','Doc No','Description','Total','Paid','Due','Status'],bills.map(b=>{const paid=(b.payments||[]).reduce((n,p)=>n+p.amountPaise,0),due=b.amountPaise-paid;return ['Bill '+formatBillReference(b),b.documentNumber||'—',b.description,rupees(b.amountPaise).toFixed(2),rupees(paid).toFixed(2),rupees(due).toFixed(2),due===0?'Paid':paid?'Partial':'Unpaid']}),[58,86,142,58,58,58,W-460]);
    else doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('No billing records.');
    if(enrollments.length){
     doc.moveDown(0.8);ensure(40);
     doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f2438').text('Treatment Packages ('+enrollments.length+')');doc.moveDown(0.25);
     drawTable(['Ref','Package','Validity','Visits','Status'],enrollments.map(e=>[formatRecordId(e,'ENR-'),e.packageName,e.startDate+' to '+e.endDate,e.visits.length+'/'+e.visitLimit,e.endDate<today()?'Expired':e.visits.length>=e.visitLimit?'Exhausted':'Active']),[64,160,135,60,W-419]);
    }
   }
   if(req.user.role!=='receptionist'){
    doc.moveDown(0.8);ensure(40);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f2438').text('Clinical Prescriptions ('+prescriptions.length+')');doc.moveDown(0.25);
    if(prescriptions.length)drawTable(['Ref','Diagnoses','Medicines','Packages','Notes'],prescriptions.map(p=>{const pkgs=(p.packageSelections?.length?p.packageSelections.map(x=>x.name):p.package?[p.package.name]:[]).filter(Boolean);return [formatRecordId(p,'RX-'),p.diagnoses.map(d=>d.name).join(', '),p.medicines.map(m=>(m.medicine?.name||'Medicine')+' x '+m.quantity+' ('+m.instructions+')').join('; ')||'—',pkgs.join(', ')||'—',p.notes||'—']}),[56,115,175,90,W-436]);
    else doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('No prescriptions recorded.');
   }
   doc.end();return;
  }
  throw fail(400,'Unsupported export format');
 });
}
