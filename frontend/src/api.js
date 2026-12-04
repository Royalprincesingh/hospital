export async function api(path,token,body,method='POST'){
 const url='/api/'+path;
 let r;
 try{r=await fetch(url,{method:body!==undefined?method:'GET',headers:{Accept:'application/json',...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})})}
 catch{throw Error('Cannot connect to the hospital server. Check that the backend is running and try again.')}
 if([502,503,504].includes(r.status))throw Error('Hospital server is temporarily unavailable. Check the backend and database connection.');
 const type=r.headers.get('content-type')||'';
 if(!type.includes('application/json')&&!type.includes('+json'))throw Error('Hospital API returned an unexpected response (HTTP '+r.status+'). Check the API proxy and backend port.');
 let data;
 try{data=await r.json()}catch{throw Error('Hospital API returned an invalid response (HTTP '+r.status+'). Please retry or contact the administrator.')}
 if(!r.ok)throw Error(typeof data?.error==='string'?data.error:'Request failed (HTTP '+r.status+').');
 return data;
}
