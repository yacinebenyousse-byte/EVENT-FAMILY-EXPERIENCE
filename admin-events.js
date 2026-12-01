(() => {
  const $ = id => document.getElementById(id);
  const root = $('eventCards');
  if (!root) return;
  let events = [], selected = null, reservations = [], rooms = [], categories = [];
  const roles = ['finance','operations','accommodation','catering'];
  const auth = () => 'Basic ' + btoa(unescape(encodeURIComponent($('user').value + ':' + $('password').value)));
  const feedback = (message, error = false) => { $('eventsFeedback').textContent = message; $('eventsFeedback').classList.toggle('error', error); };
  const money = cents => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format((Number(cents)||0)/100);
  const request = async (url, options = {}) => {
    const response = await fetch(url,{...options,headers:{Authorization:auth(),...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})},cache:'no-store'});
    const data = await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error || `Erreur ${response.status}`);
    return data;
  };
  const el = (tag,cls,text) => { const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node; };
  const post=(url,body)=>request(url,{method:'POST',body:JSON.stringify(body)});
  const put=(url,body)=>request(url,{method:'PUT',body:JSON.stringify(body)});
  const eventUrl = event => `${location.origin}/evenements/${encodeURIComponent(event.slug)}`;

  function renderEvents(){
    root.replaceChildren();
    for(const item of events){
      const card=el('article','event-admin-card');
      const heading=el('div','event-admin-card-heading');heading.append(el('h4','',item.event.name),el('span',`event-status-chip status-${item.event.status}`,item.event.status));
      const dates=el('p','',`${item.event.start_date} — ${item.event.end_date}`);
      const cap=item.capacity?.capacity===null?'Capacité à configurer':`${item.capacity?.sold||0} vendue(s) · ${item.capacity?.available??0} restante(s)`;
      const info=el('p','',`${item.event.venue_region||'Lieu à confirmer'} · ${cap}`);
      const actions=el('div','event-admin-actions');const open=el('button','button-secondary','Ouvrir');open.type='button';open.addEventListener('click',()=>loadWorkspace(item.event.id));actions.append(open);
      if(item.event.status==='published'){const preview=el('a','event-preview-link','Prévisualiser');preview.href=`/evenements/${encodeURIComponent(item.event.slug)}`;preview.target='_blank';preview.rel='noopener';actions.append(preview);}
      card.append(heading,dates,info,actions);root.append(card);
    }
    if(!events.length)root.append(el('p','admin-hint','Aucun événement dans cette liste.'));
  }

  async function refreshEvents(){
    $('eventManagerEnvironment').textContent='Vérification…';
    try{const data=await request(`/api/admin/events${$('showArchivedEvents').checked?'?archived=1':''}`);events=data.events||[];$('eventManagerEnvironment').textContent='Module accessible';feedback(`${events.length} événement(s) configuré(s). Les statistiques sont isolées par événement.`);renderEvents();}
    catch(error){$('eventManagerEnvironment').textContent='Module indisponible';feedback(error.message.includes('403')||error.message.includes('401')?'Authentification administrateur requise.':error.message+' — la migration et EFE_MULTI_EVENT_ENABLED restent à configurer.',true);root.replaceChildren();}
  }

  function eventPayload(){
    let program=[];try{program=JSON.parse($('eventProgramInput').value||'[]');if(!Array.isArray(program))throw new Error();}catch{throw new Error('Le programme doit être une liste JSON valide.');}
    const capacity=$('eventCapacityInput').value;
    return {name:$('eventNameInput').value.trim(),slug:$('eventSlugInput').value.trim(),organizer:$('eventOrganizerInput').value.trim(),description:$('eventDescriptionInput').value.trim(),startDate:$('eventStartInput').value,endDate:$('eventEndInput').value,venueRegion:$('eventRegionInput').value.trim(),venueName:$('eventVenueNameInput').value.trim(),venueAddress:$('eventVenueAddressInput').value.trim(),venueConfirmed:$('eventVenueConfirmedInput').checked,capacity:capacity===''?null:Number(capacity),posterPath:$('eventPosterInput').value.trim()||null,logoPath:$('eventLogoInput').value.trim()||null,status:$('eventStatusInput').value,modules:{tickets:true,accommodation:$('eventAccommodationInput').checked,catering:$('eventCateringInput').checked,notifications:$('eventNotificationsInput').checked},program,theme:{background:$('eventThemeBg').value,surface:$('eventThemeSurface').value,accent:$('eventThemeAccent').value}};
  }

  function openEditor(event=null){
    $('eventEditor').hidden=false;$('eventWorkspace').hidden=true;
    $('eventEditorTitle').textContent=event?'Modifier l’événement':'Nouvel événement';$('editEventId').value=event?.id||'';
    $('eventNameInput').value=event?.name||'';$('eventSlugInput').value=event?.slug||'';$('eventOrganizerInput').value=event?.organizer||'EVENT FAMILY EXPERIENCE';
    $('eventStatusInput').value=event?.status==='published'?'published':'draft';$('eventStartInput').value=event?.start_date||'';$('eventEndInput').value=event?.end_date||'';
    $('eventRegionInput').value=event?.venue_region||'';$('eventCapacityInput').value=event?.capacity??'';$('eventVenueNameInput').value=event?.venue_name||'';$('eventVenueAddressInput').value=event?.venue_address||'';
    $('eventPosterInput').value=event?.poster_path||'';$('eventLogoInput').value=event?.logo_path||'';$('eventDescriptionInput').value=event?.description||'';
    $('eventVenueConfirmedInput').checked=Boolean(event?.venue_confirmed);$('eventAccommodationInput').checked=Boolean(event?.modules?.accommodation);$('eventCateringInput').checked=Boolean(event?.modules?.catering);$('eventNotificationsInput').checked=Boolean(event?.modules?.notifications);
    $('eventProgramInput').value=JSON.stringify(event?.program||[],null,2);$('eventThemeBg').value=event?.theme?.background||'#080a0e';$('eventThemeSurface').value=event?.theme?.surface||'#15181e';$('eventThemeAccent').value=event?.theme?.accent||'#c9ced6';
    $('eventEditor').scrollIntoView({behavior:'smooth',block:'start'});
  }

  function metric(label,value,detail='') { const card=el('article','metric-card');card.append(el('span','',label),el('strong','',value),el('small','',detail));return card; }
  async function loadDashboard(){
    const s=await request(`/api/admin/events/${encodeURIComponent(selected.id)}/dashboard`);const grid=$('eventMetrics');grid.replaceChildren();
    grid.append(metric('Réservations',s.reservations,'Tous statuts'),metric('Participants payés',s.participants,'Participants attendus'),metric('Billets générés',s.tickets,'Émis après paiement'),metric('Billets utilisés',s.used,'Passages enregistrés'),metric('Remplissage',s.fillRatePercent===null?'À configurer':`${s.fillRatePercent} %`,s.capacity===null?'Capacité inconnue':`${s.capacity} places`),metric('Places restantes',s.placesRemaining===null?'À configurer':s.placesRemaining,'Après ventes confirmées et réserves'),metric('Recettes confirmées',money(s.confirmedRevenueCents),'Paiements payés uniquement'),metric('En attente / échecs',`${s.pendingReservations} / ${s.failedPayments}`,'Réservations / paiements'),metric('Environnement',s.environment==='test'?'TEST':s.environment.toUpperCase(),'Indicateurs séparés'));
  }

  function renderCategories(){
    const box=$('eventCategories');box.replaceChildren();
    for(const c of categories){const row=el('div','event-category-row');row.append(el('span','',`${c.name} · ${money(c.price_cents)}${c.quantity_limit?` · limite ${c.quantity_limit}`:''}${c.active?'':' · inactive'}`));const edit=el('button','button-secondary','Modifier');edit.type='button';edit.addEventListener('click',async()=>{const name=prompt('Nom de la catégorie',c.name);if(name===null)return;const price=prompt('Tarif en euros',String((c.price_cents/100).toFixed(2)));if(price===null)return;const limit=prompt('Limite (laisser vide pour illimitée)',c.quantity_limit??'');if(limit===null)return;const active=confirm('Catégorie active ? Choisir Annuler pour la désactiver.');try{await put(`/api/admin/events/${selected.id}/categories/${c.id}`,{name,priceCents:Math.round(Number(price.replace(',','.'))*100),quantityLimit:limit===''?null:Number(limit),description:c.description,active});await loadWorkspace(selected.id);feedback('Catégorie mise à jour.');}catch(error){feedback(error.message,true);}});row.append(edit);box.append(row);}
    if(!categories.length)box.append(el('p','admin-hint','Aucune catégorie configurée.'));
  }

  function addOption(select,value,label){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option);}
  async function loadRooms(){
    const data=await request(`/api/admin/events/${selected.id}/rooms`);rooms=data.rooms||[];
    for(const formId of ['roomNightForm','assignmentForm']){const select=$(formId).querySelector('[name="room"]');select.replaceChildren();for(const room of rooms)addOption(select,room.id,`${room.name} (${room.capacity} places)`);}
    const lastNight=new Date(`${selected.end_date}T00:00:00Z`);lastNight.setUTCDate(lastNight.getUTCDate()-1);const endNight=lastNight.toISOString().slice(0,10);const night=$('roomNightForm').querySelector('[name="night"]');night.min=selected.start_date;night.max=endNight;const assignmentNight=$('assignmentForm').querySelector('[name="night"]');assignmentNight.min=selected.start_date;assignmentNight.max=endNight;
    const box=$('eventRooms');box.replaceChildren();for(const room of rooms){const line=el('p','',`${room.name} · ${room.room_type} · ${room.capacity} place(s)`);for(const n of room.nights)line.append(document.createTextNode(` · ${n.night}: ${n.capacity}`));box.append(line);}if(!rooms.length)box.append(el('p','admin-hint','Aucune chambre configurée.'));
    await loadAssignments();
  }

  async function loadAssignments(){
    const data=await request(`/api/admin/events/${selected.id}/assignments`);const box=$('roomAssignments');box.replaceChildren();for(const a of data.assignments||[]){const row=el('div','event-assignment-row'),label=el('span','',`${a.night} · ${a.room_name} · ${a.first_name} ${a.last_name} · ${a.status}`);row.append(label);if(a.status!=='cancelled'){const cancel=el('button','button-secondary','Annuler');cancel.type='button';cancel.addEventListener('click',async()=>{if(!confirm('Annuler cette attribution ?'))return;try{await post(`/api/admin/events/${selected.id}/assignments/${a.id}/cancel`,{});await loadAssignments();feedback('Attribution annulée; l’historique est conservé dans le journal.');}catch(error){feedback(error.message,true);}});row.append(cancel);}box.append(row);}if(!data.assignments?.length)box.append(el('p','admin-hint','Aucune attribution enregistrée.'));
  }

  async function loadRecipients(){
    const data=await request(`/api/admin/events/${selected.id}/notifications`);for(const role of roles){const field=$('recipientForm').elements[role];field.value=(data.recipients||[]).filter(x=>x.role===role&&x.active).map(x=>x.email).join(', ');}
  }

  async function loadWorkspace(id){
    try{
      const data=await request(`/api/admin/events/${encodeURIComponent(id)}`);selected=data.event;categories=data.categories||[];
      $('eventEditor').hidden=true;$('eventWorkspace').hidden=false;$('selectedEventTitle').textContent=selected.name;
      const link=$('selectedEventLink');link.replaceChildren();const a=document.createElement('a');a.href=eventUrl(selected);a.target='_blank';a.rel='noopener';a.textContent=`Prévisualiser /evenements/${selected.slug}`;link.append(a);
      $('archiveEventButton').disabled=selected.status==='archived';
      renderCategories();
      const roomForm=$('roomForm');roomForm.querySelector('[name="capacity"]').value='';
      await Promise.all([loadDashboard(),loadRooms(),loadRecipients()]);
      await loadReservations();
      $('eventWorkspace').scrollIntoView({behavior:'smooth',block:'start'});
    }catch(error){feedback(error.message,true);}
  }

  async function loadMealCounts(){const data=await request(`/api/admin/events/${selected.id}/meals`);const box=$('eventMeals');box.replaceChildren();for(const [key,count] of Object.entries(data.counts||{}))box.append(el('p','',`${key.replace(':',' · ')} : ${count}`));box.append(el('p','',`Participants ayant indiqué une restriction : ${data.participantsWithSpecialRestrictions||0}`));if(!Object.keys(data.counts||{}).length)box.append(el('p','admin-hint','Aucune préférence de repas enregistrée.'));}

  async function loadReservations(){
    const data=await request(`/api/admin/events/${selected.id}/reservations`);reservations=data.reservations||[];const tbody=$('eventReservations');tbody.replaceChildren();const paid=reservations.filter(r=>r.status==='paid');
    const reservationSelect=$('assignmentForm').elements.reservation;reservationSelect.replaceChildren();for(const row of paid)addOption(reservationSelect,row.id,`${row.reference} · ${row.qty} participant(s)`);
    for(const row of reservations){const tr=document.createElement('tr'),participantNames=(row.participants||[]).map(p=>`${p.firstName||''} ${p.lastName||''}`.trim()).join(', ');for(const value of [row.reference,participantNames, money(row.totalCents),row.status,row.ticketCount]){const td=document.createElement('td');td.textContent=value;tr.append(td);}const td=document.createElement('td'),button=el('button','button-secondary','Afficher les préférences');button.type='button';button.disabled=row.status!=='paid';button.addEventListener('click',()=>loadPreferences(row.id));td.append(button);tr.append(td);tbody.append(tr);}
    if(!reservations.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=6;td.textContent='Aucune réservation.';tr.append(td);tbody.append(tr);}
    reservationSelect.dispatchEvent(new Event('change'));
  }

  async function loadPreferences(orderId){
    try{const data=await request(`/api/admin/events/${selected.id}/reservations/${orderId}/preferences`);const box=$('eventReservationPreferences');box.hidden=false;box.replaceChildren(el('p','admin-hint','Données personnelles et alimentaires : visibles uniquement depuis l’authentification administrateur actuelle. Des rôles de compte distincts ne sont pas encore configurés.'));const pre=el('pre','',JSON.stringify(data.preferences,null,2));box.append(pre);}
    catch(error){feedback(error.message,true);}
  }

  $('refreshEvents').addEventListener('click',refreshEvents);$('showArchivedEvents').addEventListener('change',refreshEvents);
  $('newEventButton').addEventListener('click',()=>openEditor());$('closeEventEditor').addEventListener('click',()=>$('eventEditor').hidden=true);
  $('eventEditor').addEventListener('submit',async ev=>{ev.preventDefault();try{const body=eventPayload(),id=$('editEventId').value;const result=id?await put(`/api/admin/events/${id}`,body):await request('/api/admin/events',{method:'POST',body:JSON.stringify(body)});$('eventEditor').hidden=true;await refreshEvents();await loadWorkspace(result.event.id);feedback('Configuration enregistrée.');}catch(error){feedback(error.message,true);}});
  $('editEventButton').addEventListener('click',()=>openEditor(selected));
  $('duplicateEventButton').addEventListener('click',async()=>{const suggestion=`${selected.slug}-copie`;const slug=prompt('Nouveau slug pour le brouillon dupliqué',suggestion);if(!slug)return;try{const data=await post(`/api/admin/events/${selected.id}/duplicate`,{slug});await refreshEvents();await loadWorkspace(data.event.id);feedback('Événement dupliqué en brouillon. Les réservations et destinataires ne sont pas copiés.');}catch(error){feedback(error.message,true);}});
  $('archiveEventButton').addEventListener('click',async()=>{if(!confirm(`Archiver « ${selected.name} » ? Les réservations seront conservées.`))return;try{await post(`/api/admin/events/${selected.id}/archive`,{});await refreshEvents();$('eventWorkspace').hidden=true;feedback('Événement archivé; les réservations restent conservées.');}catch(error){feedback(error.message,true);}});
  $('categoryForm').addEventListener('submit',async ev=>{ev.preventDefault();const f=ev.currentTarget;try{const body={name:f.elements.name.value.trim(),priceCents:Math.round(Number(f.elements.price.value)*100),quantityLimit:f.elements.limit.value?Number(f.elements.limit.value):null,description:f.elements.description.value.trim()};await post(`/api/admin/events/${selected.id}/categories`,body);f.reset();await loadWorkspace(selected.id);feedback('Catégorie ajoutée.');}catch(error){feedback(error.message,true);}});
  $('roomForm').addEventListener('submit',async ev=>{ev.preventDefault();const f=ev.currentTarget;try{await post(`/api/admin/events/${selected.id}/rooms`,{name:f.elements.name.value.trim(),roomType:f.elements.type.value,capacity:Number(f.elements.capacity.value)});f.reset();await loadRooms();feedback('Chambre créée. Configurez ensuite sa disponibilité pour chaque nuit.');}catch(error){feedback(error.message,true);}});
  $('roomNightForm').addEventListener('submit',async ev=>{ev.preventDefault();const f=ev.currentTarget;try{await put(`/api/admin/events/${selected.id}/rooms/${f.elements.room.value}/nights`,{night:f.elements.night.value,capacity:Number(f.elements.capacity.value)});await loadRooms();feedback('Disponibilité enregistrée pour cette nuit.');}catch(error){feedback(error.message,true);}});
  $('loadMealCounts').addEventListener('click',()=>loadMealCounts().catch(e=>feedback(e.message,true)));
  $('loadEventReservations').addEventListener('click',()=>loadReservations().catch(e=>feedback(e.message,true)));
  $('exportEventParticipants').addEventListener('click',async()=>{try{const response=await fetch(`/api/admin/events/${selected.id}/reservations.csv`,{headers:{Authorization:auth()},cache:'no-store'});if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||`Erreur ${response.status}`);}const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`efe-${selected.slug}-participants.csv`;document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);feedback('Export CSV limité à cet événement.');}catch(error){feedback(error.message,true);}});
  $('assignmentForm').elements.reservation.addEventListener('change',()=>{const row=reservations.find(x=>x.id===$('assignmentForm').elements.reservation.value),select=$('assignmentForm').elements.participant;select.replaceChildren();for(let i=0;i<(row?.participants||[]).length;i++)addOption(select,String(i),`${i+1}. ${row.participants[i].firstName} ${row.participants[i].lastName}`);});
  $('assignmentForm').addEventListener('submit',async ev=>{ev.preventDefault();const f=ev.currentTarget;try{await post(`/api/admin/events/${selected.id}/rooms/assign`,{orderId:f.elements.reservation.value,participantIndex:Number(f.elements.participant.value),roomId:f.elements.room.value,night:f.elements.night.value,status:f.elements.status.value});await loadRooms();feedback('Attribution enregistrée.');}catch(error){feedback(error.message,true);}});
  $('recipientForm').addEventListener('submit',async ev=>{ev.preventDefault();const f=ev.currentTarget,body={};for(const role of roles)body[role]=f.elements[role].value.split(',').map(x=>x.trim()).filter(Boolean);try{await put(`/api/admin/events/${selected.id}/notifications`,body);await loadRecipients();feedback('Destinataires enregistrés. L’envoi reste soumis aux garde-fous globaux et SMTP.');}catch(error){feedback(error.message,true);}});
  $('previewEventNotification').addEventListener('click',async()=>{try{const data=await post(`/api/admin/events/${selected.id}/notifications/preview`,{role:$('notificationRole').value});const frame=$('eventEmailPreview');frame.srcdoc=data.html;frame.hidden=false;}catch(error){feedback(error.message,true);}});
  const query=new URLSearchParams(location.search),eventId=query.get('eventId'),reservation=query.get('reservation');
  if(eventId){refreshEvents().then(()=>loadWorkspace(eventId)).then(()=>{if(reservation)loadPreferences(reservation);});}
  setInterval(()=>{if(selected&&!$('eventWorkspace').hidden)loadDashboard().catch(()=>{});},30000);
})();
