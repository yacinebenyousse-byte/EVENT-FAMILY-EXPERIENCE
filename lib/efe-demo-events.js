// Exemplars for the EFE *preview server only*.
// No entries in SQLite, no backend publication, no sale, no venue booking.
// Do not import this module from server.js (the real booking backend).
export const DEMO_EVENTS = Object.freeze([
  {
    slug:'the-red-carpet-experience',
    name:'THE RED CARPET EXPERIENCE',
    startDate:'2026-12-31', endDate:'2027-01-02',
    summary:'Trois jours dans l’univers du tapis rouge. Une première expérience EFE à découvrir.',
    tagline:'Trois jours. Une expérience.',
    format:'Expérience signature · trois journées',
    concept:'Une célébration imaginée autour de l’élégance et de l’univers Hollywood Luxury. Programme, accueil et conditions exactes à confirmer.',
    theme:'red-carpet', posterPath:'/assets/red-carpet-scene.svg',
    highlights:['Tapis rouge et univers noir & argent','Expérience sur trois journées','Programme et lieu à préciser'],
  },
  {
    slug:'midnight-masquerade',
    name:'MIDNIGHT MASQUERADE',
    startDate:'2027-03-20', endDate:'2027-03-20',
    summary:'Un bal masqué contemporain entre mystère, silhouettes élégantes et jeux de lumière.',
    tagline:'L’élégance aime garder ses secrets.',
    format:'Concept de bal masqué · soirée',
    concept:'Imaginez une soirée où les masques, la musique et les rencontres composent un décor mystérieux. Cette expérience est une proposition éditoriale fictive.',
    theme:'masquerade', posterPath:null,
    highlights:['Dress code noir, argent et masques','Ambiance nocturne et scénographie','Programme entièrement fictif'],
  },
  {
    slug:'eclat-d-ete',
    name:'ÉCLAT D’ÉTÉ',
    startDate:'2027-06-26', endDate:'2027-06-26',
    summary:'Une parenthèse estivale habillée de blanc et d’argent, au rythme des longues soirées.',
    tagline:'Quand l’été devient une signature.',
    format:'Concept de soirée estivale',
    concept:'Une interprétation lumineuse de l’été : musique, conversations et élégance, dans une atmosphère blanche et argentée. Aucun lieu n’est réservé.',
    theme:'summer', posterPath:null,
    highlights:['Dress code blanc et argent','Univers lumineux et estival','Lieu et programme non définis'],
  },
  {
    slug:'les-jardins-secrets',
    name:'LES JARDINS SECRETS',
    startDate:'2027-09-18', endDate:'2027-09-18',
    summary:'Une expérience immersive et intimiste inspirée des jardins à la tombée du jour.',
    tagline:'Au-delà des portes, une autre histoire.',
    format:'Concept de soirée immersive',
    concept:'Un voyage esthétique imaginé autour de l’ombre, de la nature et des rencontres. Le jardin est un thème créatif, pas un lieu confirmé.',
    theme:'gardens', posterPath:null,
    highlights:['Univers végétal et lumières tamisées','Expérience intimiste et sensorielle','Aucun jardin ni prestataire réservé'],
  },
  {
    slug:'silver-gala',
    name:'SILVER GALA',
    startDate:'2027-11-27', endDate:'2027-11-27',
    summary:'Une soirée de gala aux reflets chromés pour célébrer les rencontres de l’année.',
    tagline:'Briller, partager, se souvenir.',
    format:'Concept de gala · soirée',
    concept:'Une soirée imaginée comme un rendez-vous sophistiqué, entre reflets d’argent et atmosphère festive. Aucun programme ni service n’est confirmé.',
    theme:'silver', posterPath:null,
    highlights:['Identité argent et chrome','Esprit de gala et convivialité','Programme et prestations à définir'],
  },
]);

const parisDayFormatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
export function demoCatalog(now=new Date()){
  const when=now instanceof Date?now:new Date(now);
  if(!Number.isFinite(when.getTime()))throw new TypeError('Invalid demo date');
  const today=parisDayFormatter.format(when);
  return DEMO_EVENTS.map(({slug,name,startDate,endDate,summary,posterPath})=>({
    slug,href:`/evenements/${slug}`,name,summary,startDate,endDate,
    stage:today<startDate?'upcoming':today>endDate?'past':'ongoing',
    venueLabel:'Lieu à confirmer',posterPath,
  }));
}
export function demoEventDetail(slug){
  const event=DEMO_EVENTS.find(e=>e.slug===slug);
  return event?{
    slug:event.slug,name:event.name,startDate:event.startDate,endDate:event.endDate,
    summary:event.summary,tagline:event.tagline,format:event.format,
    concept:event.concept,theme:event.theme,highlights:[...event.highlights],
    venueLabel:'Lieu à confirmer',paymentsEnabled:false,demo:true,
  }:null;
}
