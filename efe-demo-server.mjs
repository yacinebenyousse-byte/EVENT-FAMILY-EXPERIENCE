// Standalone EFE brand preview. No backend, SQLite, payments, admin, emails or real events.
// Intentionally separate from the Red Carpet demo-server.mjs.
import http from 'node:http';
import path from 'node:path';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
const port=Number(process.env.PORT||3001);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
const allowed=new Set(['/efe-home.html','/efe-events.html','/efe-site.css','/efe-site.js','/red-carpet.html','/styles.css','/home-v3.css','/app.js','/new-year-countdown.js','/assets/logo-efe.png','/assets/favicon.svg','/assets/red-carpet-scene.svg','/conditions.html','/mentions-legales.html','/confidentialite.html']);

http.createServer(async(req,res)=>{
  let url;
  try {url=new URL(req.url,'http://localhost');}catch {res.writeHead(400);res.end();return;}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(url.pathname==='/api/events'){
    // Explicitly mocked, editorial-only preview card. Never sourced from private SQLite.
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const stage=today<'2026-12-31'?'upcoming':today>'2027-01-02'?'past':'ongoing';
    const sample=[{slug:'the-red-carpet-experience',href:'/evenements/the-red-carpet-experience',name:'THE RED CARPET EXPERIENCE',summary:'Aperçu de la vitrine — événement en préparation, réservation non ouverte dans cette démonstration.',startDate:'2026-12-31',endDate:'2027-01-02',stage,venueLabel:'Lieu à confirmer',posterPath:'/assets/red-carpet-scene.svg'}];
    res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','X-EFE-Demo':'true'});
    res.end(req.method==='HEAD'?'':JSON.stringify(sample));return;
  }
  if(url.pathname==='/api/config'){
    res.writeHead(200,{...headers,'Content-Type':'application/json; charset=utf-8','X-EFE-Demo':'true'});
    res.end(req.method==='HEAD'?'':'{"paymentsEnabled":false,"demo":true}');return;
  }
  if(url.pathname.startsWith('/api/')){res.writeHead(503,{...headers,'Content-Type':'application/json'});res.end(req.method==='HEAD'?'':'{"error":"Démonstration seulement"}');return;}
  const page=url.pathname==='/'||url.pathname==='/maison-efe'?'/efe-home.html':url.pathname==='/evenements'?'/efe-events.html':url.pathname==='/evenements/the-red-carpet-experience'||url.pathname==='/index.html'?'/red-carpet.html':url.pathname;
  if(!allowed.has(page)){res.writeHead(404,headers);res.end('Page introuvable');return;}
  const file=path.resolve(root,'.'+page);
  if(!file.startsWith(root+path.sep)){res.writeHead(403,headers);res.end();return;}
  try{
    if(!(await stat(file)).isFile())throw Error('not a file');
    const mime=types[path.extname(file)]||'application/octet-stream';
    res.writeHead(200,{...headers,'Content-Type':mime,'Content-Security-Policy':"default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"});
    res.end(req.method==='HEAD'?'':await readFile(file));
  }catch{res.writeHead(404,headers);res.end('Page introuvable');}
}).listen(port,()=>console.log(`Prévisualisation EFE officielle (sans données ni paiement) : http://localhost:${port}`));
