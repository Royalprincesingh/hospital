import React from "react";
import {ModuleIcon} from "./Visuals.jsx";
import {recordId} from "./recordId.js";
const money=n=>"₹"+((n||0)/100).toLocaleString("en-IN",{maximumFractionDigits:2});
export default function RecentConsultations({rows,onViewAll}){
 const recent=rows.slice(0,10);
 return <section className="panel dashboard-recent-consultations"><div className="section-heading"><h2><ModuleIcon name="appointments"/>Recent Consultations</h2><button className="secondary" type="button" onClick={onViewAll}>View All →</button></div><div className="dashboard-recent-table-wrap"><table className="dashboard-recent-table"><thead><tr>{["#","Patient name","UHID","Doctor","Type","Amount","Payment status"].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead><tbody>{recent.map((a,i)=>{const bill=a.consultationBill,total=bill?.amountPaise??a.feePaise,paid=(bill?.payments||[]).reduce((n,p)=>n+p.amountPaise,0),status=!bill?"Not billed":paid>=total?"Paid":paid>0?"Partial":"Unpaid";return <tr key={a._id}><td>{i+1}</td><td><strong>{a.patient?.name||"—"}</strong></td><td>{recordId(a.patient,"UHID-")}</td><td>{a.doctor?.name||"—"}</td><td>{a.slot?"Scheduled":"Walk-in"}</td><td>{money(total)}</td><td><span className={"status-chip "+(status==="Paid"?"status-confirmed":"status-requested")}>{status}</span></td></tr>})}</tbody></table>{!recent.length&&<p className="dashboard-recent-empty">No consultations recorded yet.</p>}</div></section>
}
