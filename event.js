(() => {
  const $ = id => document.getElementById(id);
  const status = $('eventStatus');
  const setStatus = (message, error = false) => { status.textContent = message; status.classList.toggle('is-error', error); };
  const slug = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
  let eventData;
  let categories = [];
  const esc = value => String(value ?? '');
  const formatMoney = cents => new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR'}).format(cents / 100);
  const formatDate = value => new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric'}).format(new Date(`${value}T12:00:00`));
  const eventDays = (start, end) => {
    const list = [];
    for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86400000) list.push(new Date(t).toISOString().slice(0,10));
    return list;
  };
  const el = (tag, attrs = {}, text = '') => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'className') node.className = value;
      else if (key === 'checked' || key === 'required' || key === 'disabled') node[key] = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else node.setAttribute(key, value);
    }
    if (text) node.textContent = text;
    return node;
  };
  const field = (labelText, control) => {
    const label = el('label', {className:'event-field'}, labelText);
    label.append(control);
    return label;
  };
  const check = (labelText, name, value = 'true') => {
    const label = el('label', {className:'event-check'});
    const input = el('input', {type:'checkbox',name,value});
    label.append(input, el('span', {}, labelText));
    return {label,input};
  };

  function makeStaySettings(container, index) {
    const yes = check('Je souhaite demander un hébergement sur place (préférence uniquement).', `stay-${index}`);
    container.append(yes.label);
    const details = el('div', {className:'preference-details'});
    details.hidden = true;
    const nights = el('div', {className:'choice-grid'});
    for (const day of eventDays(eventData.startDate, eventData.endDate).slice(0, -1)) {
      const item = check(`${formatDate(day)} → nuit`, `night-${index}`, day);
      item.input.dataset.night = day;
      nights.append(item.label);
    }
    details.append(field('Nuits souhaitées', nights));
    const room = el('select', {name:`room-${index}`});
    for (const [value,label] of [['no_preference','Sans préférence'],['single','Individuelle'],['double','Double'],['triple','Triple'],['quad','Quadruple'],['collective','Collective']]) room.append(el('option',{value},label));
    const preferredRoom=el('select',{name:`preferred-room-${index}`});preferredRoom.append(el('option',{value:''},'Aucune chambre nommée sélectionnée'));
    for(const item of eventData.rooms||[])preferredRoom.append(el('option',{value:item.id},`${item.name} · ${item.roomType} · capacité ${item.capacity} (préférence)`));
    const occupants=el('input',{type:'number',name:`occupants-${index}`,min:'1',max:'16',step:'1',value:'1'});
    const arrival=el('input',{type:'time',name:`arrival-${index}`});
    const sleep=check('Je préfère dormir seul(e).',`sleep-${index}`);
    const share=el('input',{type:'text',name:`share-${index}`,maxlength:'240',placeholder:'Prénoms des personnes souhaitées'});
    const extra=el('textarea',{name:`stay-note-${index}`,maxlength:'500',rows:'2',placeholder:'Demande complémentaire, facultative'});
    details.append(field('Type de chambre souhaité',room));if((eventData.rooms||[]).length)details.append(field('Chambre souhaitée (préférence, non confirmée)',preferredRoom));details.append(field('Nombre de personnes souhaité',occupants),field('Heure d’arrivée approximative',arrival),sleep.label,field('Personnes avec qui partager (facultatif)',share),field('Autre demande (facultatif)',extra));
    container.append(details);
    yes.input.addEventListener('change',()=>{details.hidden=!yes.input.checked;});
  }

  function makeCatering(container, index) {
    const notice=el('p',{className:'privacy-note'},'Ces choix sont des préférences, pas une promesse de prise en charge. Toute allergie doit être confirmée directement par l’équipe restauration.');
    container.append(notice);
    const meals=el('div',{className:'meal-grid'});
    for(const day of eventDays(eventData.startDate,eventData.endDate)){
      const group=el('fieldset',{className:'meal-day'});
      group.append(el('legend',{},formatDate(day)));
      for(const [service,label] of [['breakfast','Petit-déjeuner'],['lunch','Déjeuner'],['dinner','Dîner']]){
        const item=check(`Je souhaite cette option (préférence)`,`meal-${index}-${day}-${service}`,service);
        item.input.dataset.day=day;item.input.dataset.service=service;item.label.prepend(el('strong',{},label+' '));group.append(item.label);
      }
      meals.append(group);
    }
    container.append(field('Repas souhaités',meals));
    const restrictions=el('div',{className:'choice-grid'});
    const choices=[['halal','Halal'],['kosher','Casher'],['vegetarian','Végétarien'],['vegan','Végétalien'],['no_pork','Sans porc'],['gluten_free','Sans gluten'],['lactose_free','Sans lactose'],['allergy','Allergie alimentaire']];
    for(const [value,label] of choices){const item=check(label,`diet-${index}`,value);item.input.dataset.restriction=value;restrictions.append(item.label);}
    container.append(field('Préférences alimentaires (facultatif)',restrictions));
    const allergies=el('textarea',{name:`allergy-${index}`,maxlength:'1000',rows:'2',placeholder:'Décrivez une allergie alimentaire, si nécessaire'});
    const other=el('textarea',{name:`other-food-${index}`,maxlength:'500',rows:'2',placeholder:'Autre restriction ou préférence'});
    container.append(field('Détails d’allergie (facultatif)',allergies),field('Autre détail alimentaire (facultatif)',other));
    const consent=check('J’accepte que ces informations alimentaires soient conservées de manière protégée et consultées par l’équipe autorisée chargée de la restauration.',`food-consent-${index}`);
    container.append(consent.label);
    const updateConsent=()=>{
      const hasSensitive=Boolean(allergies.value.trim()||other.value.trim()||restrictions.querySelector('input:checked'));
      consent.input.required=hasSensitive;
      if(!hasSensitive)consent.input.checked=false;
    };
    allergies.addEventListener('input',updateConsent);other.addEventListener('input',updateConsent);restrictions.addEventListener('change',updateConsent);
  }

  function renderParticipants() {
    const wrap=$('participants');wrap.replaceChildren();
    const qty=Math.max(1,Math.min(4,Number($('ticketQty').value)||1));$('ticketQty').value=qty;
    for(let i=0;i<qty;i++){
      const card=el('fieldset',{className:'participant-card'});card.append(el('legend',{},`Participant ${i+1}`));
      const row=el('div',{className:'booking-row'});
      row.append(field('Prénom',el('input',{name:`participant-first-${i}`,maxlength:'100',autocomplete:'given-name',required:true})),field('Nom',el('input',{name:`participant-last-${i}`,maxlength:'100',autocomplete:'family-name',required:true})));card.append(row);
      if(eventData.modules?.accommodation){const section=el('section',{className:'preference-block'});section.append(el('h4',{},'Hébergement — préférences'));makeStaySettings(section,i);card.append(section);}
      if(eventData.modules?.catering){const section=el('section',{className:'preference-block'});section.append(el('h4',{},'Restauration — préférences'));makeCatering(section,i);card.append(section);}
      wrap.append(card);
    }
    updateTotal();
  }

  function updateTotal(){
    const category=categories.find(x=>x.id===$('ticketCategory').value),qty=Math.max(1,Math.min(4,Number($('ticketQty').value)||1));
    const total=category?category.priceCents*qty:null;$('totalPrice').textContent=total===null?'—':formatMoney(total);
    const available=eventData?.capacityStats?.available;
    $('bookingSummary').replaceChildren();
    for(const line of [`${qty} billet${qty>1?'s':''}`,category?category.name:'Catégorie à sélectionner',total===null?'Tarif non configuré':formatMoney(total),eventData?.venueLabel||'Lieu à confirmer',available===null||available===undefined?'Capacité à confirmer':`${available} place${available>1?'s':''} disponible${available>1?'s':''}`]) $('bookingSummary').append(el('p',{},line));
    $('checkoutButton').disabled=!eventData?.paymentsEnabled||!category||!Number.isSafeInteger(total)||eventData?.capacityStats?.available===0;
  }

  function participantPreferences(index) {
    const q=(selector)=>document.querySelector(selector);
    const stayChecked=q(`input[name="stay-${index}"]`)?.checked===true;
    const nights=[...document.querySelectorAll(`[name="night-${index}"]:checked`)].map(x=>x.dataset.night);
    const meals=[...document.querySelectorAll(`[name^="meal-${index}-"]:checked`)].map(x=>({date:x.dataset.day,service:x.dataset.service,attending:true}));
    const dietaryRestrictions=[...document.querySelectorAll(`[name="diet-${index}"]:checked`)].map(x=>x.dataset.restriction);
    const allergies=q(`[name="allergy-${index}"]`)?.value.trim()||'';
    const otherDietary=q(`[name="other-food-${index}"]`)?.value.trim()||'';
    return {stayOnSite:stayChecked,nights:stayChecked?nights:[],arrivalTime:q(`[name="arrival-${index}"]`)?.value||'',roomType:q(`[name="room-${index}"]`)?.value||'no_preference',preferredRoomId:stayChecked?(q(`[name="preferred-room-${index}"]`)?.value||''):'',requestedOccupants:Number(q(`[name="occupants-${index}"]`)?.value||1),sleepAlone:q(`[name="sleep-${index}"]`)?.checked===true,shareWith:(q(`[name="share-${index}"]`)?.value||'').split(',').map(x=>x.trim()).filter(Boolean),extraAccommodationRequest:q(`[name="stay-note-${index}"]`)?.value||'',meals,dietaryRestrictions,allergies,otherDietary,sensitiveDataConsent:q(`[name="food-consent-${index}"]`)?.checked===true};
  }

  async function loadEvent(){
    if(!slug||slug==='evenements'){setStatus('Adresse de l’événement invalide.',true);return;}
    try{
      const response=await fetch(`/api/events/${encodeURIComponent(slug)}`,{cache:'no-store'}),data=await response.json();
      if(!response.ok)throw new Error(data.error||'Événement indisponible.');
      eventData=data;categories=data.categories||[];
      $('eventOrganizer').textContent=data.organizer||'EVENT FAMILY EXPERIENCE';$('eventName').textContent=data.name;$('eventDescription').textContent=data.description||'';
      $('eventDates').textContent=`${formatDate(data.startDate)} — ${formatDate(data.endDate)}`;$('eventVenue').textContent=data.venueLabel||'Lieu à confirmer';
      const theme=data.theme||{};if(theme.background)document.documentElement.style.setProperty('--event-black',theme.background);if(theme.surface)document.documentElement.style.setProperty('--event-panel',theme.surface);if(theme.accent)document.documentElement.style.setProperty('--event-silver',theme.accent);if(theme.gradient)document.body.style.background=theme.gradient;
      if(data.posterPath){$('eventPoster').src=data.posterPath;$('eventPoster').hidden=false;$('posterFallback').hidden=true;}
      if(data.logoPath){$('eventLogo').src=data.logoPath;$('eventLogo').hidden=false;}
      if(Array.isArray(data.program)&&data.program.length){$('programSection').hidden=false;for(const item of data.program){const card=el('article',{className:'program-card'});card.append(el('span',{},item.date?formatDate(item.date):'Programme'),el('h3',{},item.title),el('p',{},item.description));$('eventProgram').append(card);}}
      const cat=$('ticketCategory');cat.replaceChildren();for(const item of categories){const label=`${item.name} · ${formatMoney(item.priceCents)}${item.description?' — '+item.description:''}`;cat.append(el('option',{value:item.id},label));}
      if(!categories.length){cat.append(el('option',{value:''},'Catégorie à configurer'));$('checkoutButton').disabled=true;}
      const paymentGuard=$('paymentGuard');paymentGuard.textContent=data.paymentsEnabled?'Le paiement sera ouvert après vérification finale de votre récapitulatif.':'Mode aperçu : les paiements sont désactivés pour cet événement.';
      $('checkoutButton').textContent=data.paymentsEnabled?'Continuer vers le paiement sécurisé':'Paiement actuellement désactivé';
      $('eventContent').hidden=false;status.hidden=true;renderParticipants();
      cat.addEventListener('change',updateTotal);$('ticketQty').addEventListener('input',renderParticipants);
    }catch(error){setStatus(error.message||'Événement indisponible.',true);}
  }

  $('bookingForm').addEventListener('submit',async ev=>{
    ev.preventDefault();
    if(!eventData?.paymentsEnabled){$('bookingFeedback').textContent='Aucune réservation ni paiement n’a été créé : l’ouverture des paiements est désactivée.';return;}
    if(!$('bookingForm').reportValidity())return;
    const qty=Number($('ticketQty').value),participants=Array.from({length:qty},(_,i)=>({firstName:document.querySelector(`[name="participant-first-${i}"]`).value.trim(),lastName:document.querySelector(`[name="participant-last-${i}"]`).value.trim()}));
    const body={categoryId:$('ticketCategory').value,email:$('buyerEmail').value.trim(),firstName:$('buyerFirstName').value.trim(),lastName:$('buyerLastName').value.trim(),acceptTerms:$('acceptTerms').checked,marketingOptIn:$('marketingOptIn').checked,participants,participantPreferences:participants.map((_,i)=>participantPreferences(i))};
    $('checkoutButton').disabled=true;$('bookingFeedback').textContent='Vérification de la réservation…';
    try{const response=await fetch(`/api/events/${encodeURIComponent(slug)}/checkout`,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(body)}),data=await response.json();if(!response.ok)throw new Error(data.error||'Impossible de continuer.');location.assign(data.url);}
    catch(error){$('bookingFeedback').textContent=error.message||'Une erreur est survenue.';updateTotal();}
  });
  loadEvent();
})();
