export const billReference=b=>Number.isSafeInteger(b?.billReference)&&b.billReference>=0?String(b.billReference).padStart(3,'0'):b?.documentNumber||'Not assigned';
