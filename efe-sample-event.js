// Demo-only visual template. The live backend has no /api/demo/events route.
const formats=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Paris'});
const allowedThemes=new Set(['masquerade','summer','gardens','silver']);
const $=selector=>document.querySelector(selector);
const dateLabel=date=>formats.format(new Date(`${date}T12:00:00Z`));
async function renderDemoEvent(){
  const slug=location.pathname.split('/').filter(Boolean).at(-1)||'';
  const notice=$('#demoEventStatus'),content=$('#demoEventContent');
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)){notice.textContent='Ce concept est introuvable.';return;}
  try{
    const response=await fetch('/api/demo/events/'+encodeURIComponent(slug),{cache:'no-store',credentials:'same-origin'});
    if(!response.ok||response.headers.get('x-efe-demo')!=='true')throw Error('Demo unavailable');
    const event=await response.json();
    if(event.demo!==true||event.slug!==slug||!allowedThemes.has(event.theme)||!Array.isArray(event.highlights))throw Error('Invalid demo data');
    document.title=`${event.name} (exemple fictif) — EVENT FAMILY EXPERIENCE`;
    $('#eventCrumb').textContent=event.name;
    $('#sampleTitle').textContent=event.name;
    $('#sampleArtTitle').textContent=event.name;
    $('#sampleTagline').textContent=event.tagline;
    $('#sampleFormat').textContent=event.format;
    $('#sampleDate').textContent=event.startDate===event.endDate?dateLabel(event.startDate):`${dateLabel(event.startDate)} — ${dateLabel(event.endDate)}`;
    $('#sampleVenue').textContent=event.venueLabel;
    $('#sampleConcept').textContent=event.concept;
    $('#demoDetailHero').classList.add('theme-'+event.theme);
    const list=$('#sampleHighlights');
    list.replaceChildren();
    for(const [index,detail] of event.highlights.slice(0,3).entries()){
      const card=document.createElement('article');
      card.className='value-card';
      const n=document.createElement('span');
      n.className='value-number';
      n.textContent=String(index+1).padStart(2,'0');
      const p=document.createElement('p');
      p.textContent=String(detail);
      card.append(n,p);
      list.append(card);
    }
    notice.hidden=true;
    content.hidden=false;
  }catch{
    notice.textContent='Cette maquette n’est pas disponible. Aucun événement réel n’est annoncé ici.';
  }
}
if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',renderDemoEvent);
  else renderDemoEvent();
}
