import 'dotenv/config';import mongoose from 'mongoose';import bcrypt from 'bcryptjs';import {User} from './models.js';
const {MONGO_URI,ADMIN_EMAIL,ADMIN_PASSWORD}=process.env;
if(!MONGO_URI||!ADMIN_EMAIL||!ADMIN_PASSWORD||ADMIN_PASSWORD.length<12||Buffer.byteLength(ADMIN_PASSWORD,'utf8')>72)throw Error('Configure database, admin email and password (12+ characters)');
await mongoose.connect(MONGO_URI);
await User.updateOne({email:ADMIN_EMAIL.toLowerCase()},{$setOnInsert:{name:'Administrator',email:ADMIN_EMAIL.toLowerCase(),role:'admin',passwordHash:await bcrypt.hash(ADMIN_PASSWORD,12)}},{upsert:true});
await mongoose.disconnect();
