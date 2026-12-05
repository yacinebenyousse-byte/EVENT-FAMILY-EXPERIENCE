// Standalone EFE brand preview. No backend, SQLite, payments, admin, emails or real events.
// Intentionally separate from the Red Carpet demo-server.mjs.
import http from 'node:http';
import path from 'node:path';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {demoCatalog,demoEventDetail} from './lib/efe-demo-events.js';

const root=path.dirname(fileURLToPath(import.meta.url));
const port=Number(process.env.PORT||3001);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
const allowed=new Set(['/efe-home.html','/efe-events.html','/efe-site.css','/efe-site.js','/efe-sample-event.html','/efe-sample-event.js','/red-carpet.html','/styles.css','/home-v3.css','/app.js','/new-year-countdown.js','/assets/logo-efe.png','/assets/favicon.svg','/assets/red-carpet-scene.svg','/conditions.html','/mentions-legales.html','/confidentialite.html']);

http.createServer(async(req,res)=>{
  let url;
  try {url=new URL(req.url,'http://localhost');}catch {res.writeHead(400);res.end();return;}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(url.pathname==='/api/events'){
    // Five entirely fictitious concepts, kept outside the production database.
    res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','X-EFE-Demo':'true'});
    res.end(req.method==='HEAD'?'':JSON.stringify(demoCatalog()));return;
  }
  if(url.pathname.startsWith('/api/demo/events/')){
    // Read-only, fictitious event details. No availability, ticketing or private data.
    const event=demoEventDetail(url.pathname.slice('/api/demo/events/'.length));
    if(!event){res.writeHead(404,headers);res.end('Événement fictif introuvable');return;}
    res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','X-EFE-Demo':'true'});
    res.end(req.method==='HEAD'?'':JSON.stringify(event));return;
  }
  if(url.pathname==='/api/config'){
    res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','X-EFE-Demo':'true'});
    res.end(req.method==='HEAD'?'':'{"paymentsEnabled":false,"demo":true}');return;
  }
  if(url.pathname.startsWith('/api/')){res.writeHead(503,{...headers,'Content-Type':'application/json'});res.end(req.method==='HEAD'?'':'{"error":"Démonstration seulement"}');return;}
  let page=url.pathname==='/'||url.pathname==='/maison-efe'?'/efe-home.html':url.pathname==='/evenements'?'/efe-events.html':url.pathname==='/evenements/the-red-carpet-experience'||url.pathname==='/index.html'?'/red-carpet.html':url.pathname;
  if(url.pathname.startsWith('/evenements/')&&url.pathname!=='/evenements/the-red-carpet-experience'){
    const slug=url.pathname.slice('/evenements/'.length);
    if(!demoEventDetail(slug)){res.writeHead(404,headers);res.end('Événement inconnu');return;}
    page='/efe-sample-event.html';
  }
  if(!allowed.has(page)){res.writeHead(404,headers);res.end('Page introuvable');return;}
  const file=path.resolve(root,'.'+page);
  if(!file.startsWith(root+path.sep)){res.writeHead(403,headers);res.end();return;}
  try{
    if(!(await stat(file)).isFile())throw Error('not a file');
    const mime=types[path.extname(file)]||'application/octet-stream';
    res.writeHead(200,{...headers,'Content-Type':mime,'Content-Security-Policy':"default-src 'self'; img-src 'self' https://images.unsplash.com; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"});
    res.end(req.method==='HEAD'?'':await readFile(file));
  }catch{res.writeHead(404,headers);res.end('Page introuvable');}
}).listen(port,()=>console.log(`Prévisualisation EFE officielle (sans données ni paiement) : http://localhost:${port}`));
