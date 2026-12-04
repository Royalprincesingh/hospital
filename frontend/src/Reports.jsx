import React,{useEffect,useState} from 'react';
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const download=async(path,token)=>{const r=await fetch('/api/'+path,{headers:{Authorization:'Bearer '+token}});if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||'Download failed')}const blob=await r.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(r.headers.get('content-disposition')||'').match(/filename="?([^";]+)"?/)?.[1]||'report';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)};
const metricMeta={
 'Appointments today':{hint:'OPD scheduled',tone:'teal',group:'opd'},
 'Completed today':{hint:'Consultations finished',tone:'emerald',group:'opd'},
 'Confirmed today':{hint:'Ready for check-in',tone:'teal',group:'opd'},
 'Collections today (INR)':{hint:'Payments received',tone:'emerald',money:true,group:'ops'},
 'Expenses today (INR)':{hint:'Recorded outflow',tone:'amber',money:true,group:'ops'},
 'Low stock batches':{hint:'10 units or fewer',tone:'warn',group:'ops'},
 'Expired batches':{hint:'Past expiry date',tone:'danger',group:'ops'}
};
const quickLinks={
 admin:[['queue','Open OPD queue'],['appointments','Appointments & walk-ins'],['bills','Billing & invoices'],['patients','Patient directory'],['users','Staff accounts'],['reports','Reports & exports']],
 receptionist:[['queue','Open OPD queue'],['appointments','Confirm / walk-in'],['patients','Patient directory'],['bills','Collect payments']],
 doctor:[['queue','Waiting patients'],['appointments','Start consultation'],['prescriptions','Prescription PDFs']],
 pharmacist:[['prescriptions','Dispense medicines'],['medicines','Medicine stock'],['purchases','Receive stock']],
 accountant:[['bills','Billing & receipts'],['expenses','Record expense'],['reports','Financial reports']]
};
export function Dashboard({session,api,onNavigate}){
 const [stats,setStats]=useState(null),[alerts,setAlerts]=useState([]),[error,setError]=useState('');
 useEffect(()=>{let live=true;Promise.allSettled([api('dashboard',session.token),api('notifications',session.token)]).then(([d,n])=>{if(!live)return;if(d.status==='fulfilled')setStats(d.value);else setError(d.reason.message);if(n.status==='fulfilled')setAlerts(n.value)});return()=>{live=false}},[session.token]);
 const entries=Object.entries(stats||{});
 const opd=entries.filter(([k])=>metricMeta[k]?.group==='opd');
 const ops=entries.filter(([k])=>metricMeta[k]?.group!=='opd');
 const renderCard=([label,value])=>{const m=metricMeta[label]||{hint:'Current overview',tone:'teal'};const alertTone=(m.tone==='warn'||m.tone==='danger')&&value>0?m.tone:m.tone==='warn'||m.tone==='danger'?'neutral':m.tone;return <article key={label} className={'metric-card metric-'+alertTone}><small>{label.replace(' (INR)','')}</small><h2>{m.money?'₹'+value.toLocaleString('en-IN'):value.toLocaleString('en-IN')}</h2><span>{m.hint}</span></article>};
 return <>
  <section className="panel dashboard-overview">
   <div className="panel-head"><h2>Today's overview</h2><span className="overview-date">{new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'})}</span></div>
   {error&&<p role="alert" className="error">{error}</p>}
   {!stats&&!error&&<p>Loading...</p>}
   {opd.length>0&&<div className={'metric-grid cols-'+Math.min(opd.length,4)}>{opd.map(renderCard)}</div>}
   {ops.length>0&&<div className={'metric-grid cols-'+Math.min(ops.length,4)} style={{marginTop:opd.length?16:0}}>{ops.map(renderCard)}</div>}
  </section>
  <div className="dashboard-grid">
   <section className="panel">
    <h2>Quick actions</h2>
    <p className="dashboard-sub">Jump straight to common workflows for your role.</p>
    <div className="quick-actions">{(quickLinks[session.user.role]||[]).map(([target,title])=><button key={target} type="button" className="quick-btn" onClick={()=>onNavigate&&onNavigate(target)}><span>{title}</span><b aria-hidden="true">→</b></button>)}</div>
   </section>
   <section className="panel">
    <div className="panel-head"><h2>Operational alerts</h2>{onNavigate&&<button type="button" className="secondary" onClick={()=>onNavigate('notifications')}>View all</button>}</div>
    {alerts.length?alerts.map(a=><div className="record-actions" key={a.type}><span>{a.description}</span><strong>{a.count}</strong></div>):<p className="dashboard-clear">All clear — no pending operational alerts right now.</p>}
   </section>
  </div>
 </>;
}
export default function Reports({session,api}){const [type,setType]=useState('collections'),[from,setFrom]=useState(today),[to,setTo]=useState(today),[report,setReport]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
const types=session.user.role==='admin'?['collections','bills','appointments','patients','purchases','stock','consumption','expenses','packages']:['collections','bills','expenses','packages'];const path=format=>'reports?'+new URLSearchParams({type,from,to,format});const run=async fn=>{if(busy)return;setError('');setBusy(true);try{await fn()}catch(e){setError(e.message)}finally{setBusy(false)}};
return <section className="panel"><h2>Reports & Analytics</h2><form onSubmit={e=>{e.preventDefault();run(async()=>setReport(await api(path('json'),session.token)))}}><label>Report<select value={type} onChange={e=>{setType(e.target.value);setReport(null)}}>{types.map(t=><option key={t}>{t}</option>)}</select></label><label>From<input type="date" required value={from} onChange={e=>{setFrom(e.target.value);setReport(null)}}/></label><label>To<input type="date" required value={to} min={from} onChange={e=>{setTo(e.target.value);setReport(null)}}/></label><button disabled={busy}>Generate report</button></form>{type==='stock'&&<p>Stock report shows current inventory, not historical balances.</p>}<div className="record-actions"><button disabled={busy} onClick={()=>run(()=>download(path('xlsx'),session.token))}>Export Excel</button><button disabled={busy} onClick={()=>run(()=>download(path('pdf'),session.token))}>Export PDF</button></div>{error&&<p role="alert" className="error">{error}</p>}{report&&<><p>{report.rows.length} records</p><div style={{overflowX:'auto'}}><table><thead><tr>{report.headers.map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{report.rows.slice(0,200).map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>{report.rows.length>200&&<p>Showing first 200 rows; exports contain all report rows.</p>}</>}</section>}
export function PrescriptionExport({rows,token}){const [error,setError]=useState('');return <section className="panel"><h2>Prescription PDFs</h2>{error&&<p role="alert">{error}</p>}{rows.map(p=><div className="record-actions" key={p._id}><span>{p._id}</span><button onClick={()=>download('prescriptions/'+p._id+'/pdf',token).catch(e=>setError(e.message))}>Download prescription</button></div>)}</section>}
export function PackageExpense({view,session,api,rows,refresh}){const [bills,setBills]=useState([]),[appointments,setAppointments]=useState([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);const role=session.user.role,token=session.token;
useEffect(()=>{let live=true;if(view==='enrollments'){api('bills',token).then(x=>{if(live)setBills(x.filter(b=>b.kind==='package'&&b.payments.reduce((s,p)=>s+p.amountPaise,0)>=b.amountPaise))}).catch(e=>{if(live)setError(e.message)});if(role!=='accountant')api('appointments',token).then(x=>{if(live)setAppointments(x.filter(a=>a.status==='completed'))}).catch(e=>{if(live)setError(e.message)})}return()=>{live=false}},[view,token,role]);
const submit=(path,convert)=>async e=>{e.preventDefault();if(busy)return;const form=e.currentTarget,b=Object.fromEntries(new FormData(form));setBusy(true);setError('');setNotice('');try{await api(path,token,convert(b));form.reset();await refresh();setNotice('Saved successfully.')}catch(e){setError(e.message)}finally{setBusy(false)}};
if(!['enrollments','expenses'].includes(view))return null;
return <section className="panel staff-actions"><h2>{view==='expenses'?'Expense management':'Treatment package activation'}</h2>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{view==='expenses'?<><form onSubmit={submit('expenses',b=>({...b,amountPaise:Math.round(Number(b.amount)*100),amount:undefined}))}><label>Date<input type="date" name="date" defaultValue={today()} required/></label><label>Category<input name="category" required/></label><label>Description<input name="description" required/></label><label>Amount INR<input type="number" name="amount" step=".01" min=".01" required/></label><label>Payment mode<select name="mode">{['cash','upi','card','bank'].map(m=><option key={m}>{m}</option>)}</select></label><button disabled={busy}>Record expense</button></form>{rows.map(x=><p key={x._id}>{x.date} · {x.category} · {x.description} · ₹{x.amountPaise/100}</p>)}</>:<><form onSubmit={submit('enrollments',b=>({bill:b.bill,visitLimit:Number(b.visitLimit),consentConfirmed:b.consent==='on'}))}><label>Fully paid package bill<select name="bill" required><option value="">Select bill</option>{bills.filter(b=>!rows.some(e=>e.bill===b._id)).map(b=><option key={b._id} value={b._id}>{b.patient?.name} — {b.description}</option>)}</select></label><label>Included visits (confirm package terms)<input name="visitLimit" type="number" min="1" max="100000" required/></label><label><input type="checkbox" name="consent" required/> Patient consent confirmed</label><button disabled={busy}>Activate package</button></form>{rows.map(e=><article key={e._id}><h3>{e.patient?.name} — {e.packageName}</h3><p>{e.startDate} to {e.endDate} · {e.visits.length}/{e.visitLimit} visits · {e.endDate<today()?'Expired':e.visits.length>=e.visitLimit?'Exhausted':'Active'}</p>{(e.medicineAllowances||[]).map(m=><p key={m._id}>{m.medicine?.name||'Medicine'} / {m.medicine?.batch||''} · {m.used}/{m.quantity} units used · {m.quantity-m.used} remaining</p>)}{role!=='accountant'&&e.endDate>=today()&&e.visits.length<e.visitLimit&&<form onSubmit={submit('enrollments/'+e._id+'/visits',b=>b)}><label>Completed visit<select name="appointment" required><option value="">Select eligible visit</option>{appointments.filter(a=>a.patient?._id===e.patient?._id&&a.date>=e.startDate&&a.date<=e.endDate&&!e.visits.some(v=>v.appointment===a._id)).map(a=><option key={a._id} value={a._id}>{a.date} · {a.doctor?.name}</option>)}</select></label><button disabled={busy}>Record package visit</button></form>}</article>)}</>}</section>
}
