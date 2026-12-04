import {Appointment,TokenCounter} from './models.js';
// Caller must hold the doctor booking lock in the same MongoDB transaction.
// Seed from legacy appointments and persist the high-water mark even if a visit moves or is cancelled.
export async function nextDoctorToken(doctor,date,session){
 const key=String(doctor)+':'+date;
 const last=await Appointment.findOne({doctor,date,token:{$type:'number'}}).sort({token:-1}).select('token').session(session).lean();
 await TokenCounter.updateOne({key},{$max:{value:last?.token||0}},{upsert:true,session,setDefaultsOnInsert:false});
 const counter=await TokenCounter.findOneAndUpdate({key},{$inc:{value:1}},{new:true,session});
 return counter.value;
}
