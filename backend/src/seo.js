import {readFile} from 'node:fs/promises';import path from 'node:path';
export function mountSEO(app,dir){
 app.get('/robots.txt',(_,res)=>res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
 app.get('/sitemap.xml',(_,res)=>res.status(404).end());
 app.get('/',async(_,res)=>{const raw=await readFile(path.join(dir,'index.html'),'utf8');res.set('X-Robots-Tag','noindex, nofollow');res.send(raw)});
}