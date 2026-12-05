// Read-only diagnostics for the isolated EFE demo on port 3001.
// Never connects to Stripe, SQLite, SMTP, or a production API.
import {readFile} from 'node:fs/promises';
const expected=['the-red-carpet-experience','midnight-masquerade','eclat-d-ete','les-jardins-secrets','silver-gala'];
const base=process.env.EFE_PREVIEW_URL||'http://127.0.0.1:3001';

async function main(){
  const pages=await Promise.all(['efe-home.html','efe-events.html'].map(path=>readFile(new URL('../'+path,import.meta.url),'utf8')));
  for(const [index,html] of pages.entries()){
    if(!html.includes('<script type="module" src="/efe-site.js"></script>')){
      throw new Error(`La page ${index?'événements':'accueil'} ne charge pas le module frontend EFE.`);
    }
  }
  let response;
  try {
    response=await fetch(new URL('/api/events',base),{cache:'no-store',signal:AbortSignal.timeout(6000)});
  }catch{
    throw new Error('Le serveur de démonstration EFE (port 3001) ne répond pas. Lance « npm run preview:efe » dans un autre terminal.');
  }
  const demo=response.headers.get('x-efe-demo');
  if(!response.ok||demo!=='true')throw new Error(`Le port 3001 ne sert pas la bonne démo EFE (HTTP ${response.status}, x-efe-demo=${demo}). Ne partage pas un backend réel.`);
  const events=await response.json();
  if(!Array.isArray(events))throw new Error('Le catalogue renvoie un format inattendu.');
  console.log(`Événements de DÉMONSTRATION reçus sur ${base} : ${events.length}/5\n`);
  for(const [index,slug] of expected.entries()){
    const item=events.find(e=>e.slug===slug);
    console.log(`${item?'✓':'✗'} ${index+1}. ${item?.name||slug}`);
  }
  const missing=expected.filter(slug=>!events.some(event=>event.slug===slug));
  if(missing.length)throw new Error(`Événements manquants : ${missing.join(', ')}. Le processus sur 3001 est probablement ancien ; arrête-le (Ctrl+C), récupère la branche et relance « npm run preview:efe ».`);
  const css=await fetch(new URL('/efe-site.css',base),{cache:'no-store'});
  if(!css.ok)throw new Error('La feuille de styles EFE ne répond pas.');
  const styles=await css.text();
  if(!styles.includes('images.unsplash.com/photo-'))throw new Error('Les nouvelles photographies ne sont pas dans le CSS servi : actualise et redémarre la démo.');
  if(!(css.headers.get('content-security-policy')||'').includes('images.unsplash.com'))throw new Error('La CSP bloque encore les photographies réelles.');
  const home=await fetch(new URL('/',base),{cache:'no-store'});
  if(!home.ok)throw new Error("L'accueil EFE ne répond pas.");
  const text=await home.text();
  if(!text.includes('<script type="module" src="/efe-site.js"></script>'))throw new Error("Le site servi utilise une ancienne page d'accueil ; redémarre la démo.");
  console.log('\nPASS — 5 événements fictifs, photos réelles autorisées et script navigateur correct.');
  console.log('Ouvre le port 3001 puis Ctrl+Maj+R. Aucun événement n’a été ajouté à la base réelle.');
}
main().catch(error=>{console.error('\nÉCHEC DIAGNOSTIC EFE : '+error.message);process.exitCode=1;});
