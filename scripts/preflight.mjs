import {config} from 'dotenv';import mongoose from 'mongoose';import {access,stat} from 'node:fs/promises';import {constants} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
config({path:path.join(root,'backend','.env'),quiet:true});
const problems=[],e=process.env;
if(Number(process.versions.node.split('.')[0])<22)problems.push('Node.js 22 or newer required');
if(!e.JWT_SECRET||e.JWT_SECRET.length<32||new Set(e.JWT_SECRET).size<12)problems.push('Configure a strong random JWT_SECRET');
if(!e.MONGO_URI||!/^mongodb(\+srv)?:\/\//.test(e.MONGO_URI))problems.push('Configure MONGO_URI');
else if(!/^mongodb(\+srv)?:\/\/[^/]+@/.test(e.MONGO_URI))problems.push('Use authenticated MongoDB credentials for production');
if(!e.PORT||!Number.isInteger(Number(e.PORT))||Number(e.PORT)<1024||Number(e.PORT)>65535)problems.push('Configure an unprivileged PORT (1024–65535)');
if((e.HOST||'127.0.0.1')!=='127.0.0.1')problems.push('Bind to loopback behind the reverse proxy');
try{const url=new URL(e.PUBLIC_SITE_URL);if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error()}catch{problems.push('Set PUBLIC_SITE_URL to the canonical HTTPS origin')}
if(e.TRUST_PROXY_HOPS&&e.TRUST_PROXY_HOPS!=='1')problems.push('Review proxy topology; this template supports one trusted proxy');
if(!e.MEDIA_DIR||!path.isAbsolute(e.MEDIA_DIR))problems.push('Set MEDIA_DIR to an absolute persistent directory outside the repository');
else try{const dir=path.resolve(e.MEDIA_DIR);if(dir===root.slice(0,-1)||dir.startsWith(root))throw Error();if(!(await stat(dir)).isDirectory())throw Error();await access(dir,constants.R_OK|constants.W_OK)}catch{problems.push('MEDIA_DIR must exist and be writable outside the repository')}
try{await access(path.join(root,'frontend/dist/index.html'),constants.R_OK)}catch{problems.push('Run npm run build first')}
if(!problems.length){try{await mongoose.connect(e.MONGO_URI,{serverSelectionTimeoutMS:5000});const hello=await mongoose.connection.db.admin().command({hello:1});if(!hello.setName||!hello.isWritablePrimary)problems.push('MongoDB writable replica set primary required');const admins=await mongoose.connection.db.collection('users').countDocuments({role:'admin',active:true});if(!admins)problems.push('Seed the first admin account before launch')}catch{problems.push('Database connection or permission check failed')}finally{await mongoose.disconnect()}}
if(problems.length){console.error('Preflight failed:\n- '+problems.join('\n- '));process.exitCode=1}else console.log('Preflight passed: configuration, frontend build, persistent media and database checked. This is not a production security certification.');
