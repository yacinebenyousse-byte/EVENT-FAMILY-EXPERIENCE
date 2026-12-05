// Preview only: this HTTP server deliberately does not accept payments.
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
const port=Number(process.env.PORT || 3000);
http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/api/config'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({paymentsEnabled:false}));return;}
  if(url.pathname.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Démonstration uniquement.'}));return;}
  const name=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);
  // Démo accessible uniquement aux ressources publiques : jamais .env, base SQLite ou code serveur.
  const allowed=new Set(['/index.html','/merci.html','/admin.html','/mentions-legales.html','/conditions.html','/confidentialite.html','/confirmer-abonnement.html','/desabonnement.html','/app.js','/new-year-countdown.js','/merci.js','/abonnement.js','/admin.js','/styles.css','/home-v3.css','/assets/favicon.svg','/assets/logo-efe.png','/assets/red-carpet-scene.svg']);
  if(!allowed.has(name)){res.writeHead(404);res.end('Page introuvable');return;}
  const resolved=path.resolve(root, '.'+name);
  if(!resolved.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  try {const s=await stat(resolved);if(!s.isFile())throw Error('not file');res.writeHead(200,{'Content-Type':types[path.extname(resolved)]||'application/octet-stream'});res.end(await readFile(resolved));}
  catch {res.writeHead(404);res.end('Page introuvable');}
}).listen(port,()=>console.log(`Prévisualisation EVENT FAMILY EXPERIENCE : http://localhost:${port}`));
