import {Bill} from './models.js';
// New prescriptions snapshot each recommendation; old prescriptions keep working.
export function recommendedPackages(p){if(p?.packageSelections?.length)return p.packageSelections;const old=p?.package;return old? [{packageId:old._id,name:old.name,pricePaise:old.pricePaise,durationDays:old.durationDays,includedMedicines:old.includedMedicines||[]}]:[]}
export async function migratePackageBillIndex(){const indexes=await Bill.collection.indexes();if(!indexes.some(i=>i.name==='appointment_kind_package_unique'&&i.unique))throw Error('New package billing index missing');const old=indexes.find(i=>i.unique&&Object.keys(i.key).length===2&&i.key.appointment===1&&i.key.kind===1);if(old)try{await Bill.collection.dropIndex(old.name)}catch(e){if(e.code!==27)throw e}}
