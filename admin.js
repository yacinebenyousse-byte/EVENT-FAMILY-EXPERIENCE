(()=>{
  const $=id=>document.getElementById(id);
  const requestedReservation=new URLSearchParams(location.search).get('reservation')||'';
  if(/^[0-9a-f-]{36}$/i.test(requestedReservation)&&$('orderSearch'))$('orderSearch').value=requestedReservation;
  const days=['2026-12-31','2027-01-01','2027-01-02'];
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(days.includes(today))$('eventDay').value=today;
  let stream=null,scanning=false,detector=null,pollTimer=null,campaignId=null;
  const auth=()=> 'Basic '+btoa(unescape(encodeURIComponent($('user').value+':'+$('password').value)));
  const formatMoney=cents=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format((Number(cents)||0)/100);
  function setResult(result){
    const el=$('adminResult');
    const classes={valid:'result-valid',already_used:'result-used',unknown_ticket:'result-unknown',invalid_signature:'result-invalid',invalid_reference:'result-invalid',payment_not_confirmed:'result-invalid',invalid_day:'result-invalid'};
    el.className='admin-result '+(classes[result.code]||'result-invalid');
    const lines=[result.message||'Résultat indisponible.'];
    if(result.participant)lines.push('Participant : '+result.participant);
    if(result.ticketRef)lines.push('Référence : '+result.ticketRef);
    if(result.firstScannedAt){
      const parsed=new Date(result.firstScannedAt.replace(' ','T')+'Z');
      lines.push('Premier passage : '+(Number.isNaN(parsed.getTime())?result.firstScannedAt:new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'medium'}).format(parsed)));
    }
    if(Number.isInteger(result.daysUsed))lines.push(result.daysUsed+' jour(s) d’entrée enregistrés');
    el.textContent=lines.join(' · ');
    return result;
  }
  async function adminFetch(url,options={}){
    const headers={'Authorization':auth(),...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})};
    const response=await fetch(url,{...options,headers,cache:'no-store'});
    const data=await response.json().catch(()=>({error:'Réponse serveur invalide.'}));
    if(!response.ok)throw Object.assign(new Error(data.error||data.message||'Accès refusé ou action impossible.'),{status:response.status});
    return data;
  }
  async function checkInToken(){
    const token=$('ticketCode').value.trim();
    if(!token){setResult({code:'invalid_signature',message:'Scannez un QR code ou collez le code signé.'});return null;}
    try{
      const response=await fetch('/api/admin/check-in',{method:'POST',headers:{'Content-Type':'application/json','Authorization':auth()},body:JSON.stringify({token,day:$('eventDay').value}),cache:'no-store'});
      const result=await response.json().catch(()=>({code:'invalid_signature',message:'Réponse serveur invalide.'}));
      if(!response.ok&&!result.code)result={code:'invalid_signature',message:result.error||'Contrôle refusé.'};
      return setResult(result);
    }catch{setResult({code:'invalid_signature',message:'Connexion impossible. Vérifiez le serveur et votre réseau.'});return null;}
    finally{$('ticketCode').value='';}
  }
  async function checkInReference(){
    const ticketRef=$('ticketReference').value.trim();
    if(!ticketRef){setResult({code:'invalid_reference',message:'Saisissez la référence imprimée sur le billet.'});return;}
    try{
      const response=await fetch('/api/admin/check-in/reference',{method:'POST',headers:{'Content-Type':'application/json','Authorization':auth()},body:JSON.stringify({ticketRef,day:$('eventDay').value}),cache:'no-store'});
      const result=await response.json().catch(()=>({code:'invalid_reference',message:'Réponse serveur invalide.'}));
      if(!response.ok&&!result.code)result={code:'invalid_reference',message:result.error||'Contrôle refusé.'};
      setResult(result);
    }catch{setResult({code:'invalid_reference',message:'Connexion impossible. Vérifiez le serveur et votre réseau.'});}
  }
  $('checkin').addEventListener('click',checkInToken);
  $('ticketCode').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();checkInToken();}});
  $('checkReference').addEventListener('click',checkInReference);
  $('ticketReference').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();checkInReference();}});
  function stopCamera(){
    scanning=false;
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
    $('camera').srcObject=null;
    $('camera').style.display='none';
    $('scanToggle').textContent='Ouvrir la caméra';
  }
  $('scanToggle').addEventListener('click',async()=>{
    if(stream){stopCamera();return;}
    if(!('BarcodeDetector'in window)){setResult({code:'invalid_signature',message:'Scan caméra indisponible dans ce navigateur. Utilisez la référence du billet ou un lecteur QR externe.'});return;}
    try{
      detector=new BarcodeDetector({formats:['qr_code']});
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      $('camera').srcObject=stream;
      $('camera').style.display='block';
      $('scanToggle').textContent='Arrêter la caméra';
      scanning=true;
      const scan=async()=>{
        if(!scanning)return;
        try{
          const codes=await detector.detect($('camera'));
          const value=codes.find(code=>code.rawValue)?.rawValue;
          if(value){
            $('ticketCode').value=value;
            await checkInToken();
            stopCamera();
            return;
          }
        }catch{}
        if(scanning)setTimeout(scan,300);
      };
      $('camera').onloadedmetadata=()=>{if(scanning)scan();};
      if($('camera').readyState>=2)scan();
    }catch{
      setResult({code:'invalid_signature',message:'Caméra indisponible. Vérifiez les autorisations du navigateur et réessayez.'});
      stopCamera();
    }
  });
  window.addEventListener('pagehide',stopCamera);

  const number=value=>new Intl.NumberFormat('fr-FR').format(Number(value)||0);
  function renderDashboard(data){
    $('environmentBadge').textContent=data.environment==='test'?'TEST — BASE ISOLÉE':data.environment==='production'?'PRODUCTION':'DÉVELOPPEMENT';
    $('environmentBadge').className='environment-badge environment-'+data.environment;
    $('metricReservations').textContent=number(data.totalReservations);
    $('metricParticipants').textContent=number(data.registeredParticipants);
    $('metricTickets').textContent=number(data.ticketsGenerated);
    $('metricUsed').textContent=number(data.ticketsUsed);
    $('metricExpected').textContent=number(data.participantsExpected);
    $('metricFill').textContent=data.fillRatePercent===null?'—':number(data.fillRatePercent)+' %';
    $('metricCapacity').textContent=data.capacity===null?'Capacité non définie':'sur '+number(data.capacity)+' places';
    $('metricRemaining').textContent=data.remainingPlaces===null?'—':number(data.remainingPlaces);
    $('metricRevenue').textContent=formatMoney(data.confirmedRevenueCents);
    $('metricPending').textContent=number(data.pendingReservations);
    $('metricFailures').textContent=number(data.failedPayments);
    $('dashboardFeedback').textContent='Statistiques du jeu de données '+(data.environment==='test'?'de test isolé':data.environment==='production'?'de production':'de développement')+'.';
    $('dashboardUpdated').textContent='Actualisé à '+new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date())+' (heure de Paris).';
  }
  async function refreshDashboard(silent=false){
    try{
      const data=await adminFetch('/api/admin/dashboard');
      renderDashboard(data);
      if(!pollTimer)pollTimer=setInterval(()=>refreshDashboard(true),30000);
      return true;
    }catch(error){
      if(!silent)$('dashboardFeedback').textContent=error.status===401?'Authentification requise : vérifiez vos identifiants administrateur.':error.message;
      return false;
    }
  }
  $('refreshDashboard').addEventListener('click',()=>refreshDashboard().then(ok=>{if(ok)loadNotifications().catch(error=>$('notificationGuard').textContent=error.message);}));
  $('password').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();refreshDashboard().then(ok=>{if(ok)loadNotifications().catch(error=>$('notificationGuard').textContent=error.message);});}});

  $('searchParticipants').addEventListener('click',async()=>{
    const query=$('participantQuery').value.trim(),list=$('participantResults');
    list.replaceChildren();
    if(query.length<2){const li=document.createElement('li');li.textContent='Saisissez au moins deux caractères.';list.append(li);return;}
    try{
      const day=encodeURIComponent($('eventDay').value);
      const data=await adminFetch('/api/admin/tickets/search?q='+encodeURIComponent(query)+'&day='+day);
      if(!data.tickets.length){const li=document.createElement('li');li.textContent='Aucun billet correspondant.';list.append(li);return;}
      for(const item of data.tickets){
        const li=document.createElement('li');
        const description=document.createElement('div');
        const name=document.createElement('strong');name.textContent=item.firstName+' '+item.lastName;
        const detail=document.createElement('small');detail.textContent='Réf. '+item.ticketRef+' · commande '+item.orderRef+' · '+(item.orderStatus==='paid'?'payée':'statut '+item.orderStatus)+(item.firstScannedAt?' · premier passage '+item.firstScannedAt:' · aucun passage ce jour');
        description.append(name,detail);
        const action=document.createElement('button');action.type='button';action.textContent='Contrôler cette référence';action.addEventListener('click',()=>{$('ticketReference').value=item.ticketRef;$('ticketReference').focus();});
        li.append(description,action);list.append(li);
      }
    }catch(error){const li=document.createElement('li');li.textContent=error.message;list.append(li);}
  });
  $('participantQuery').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();$('searchParticipants').click();}});

  $('loadOrders').addEventListener('click',async()=>{
    const body=$('ordersTable').querySelector('tbody');body.replaceChildren();
    try{
      const query=encodeURIComponent($('orderSearch').value.trim());
      const result=await adminFetch('/api/admin/orders'+(query?'?q='+query:''));
      for(const item of result.orders){
        const tr=document.createElement('tr');
        const status={paid:'Payé',pending:'En attente',expired:'Expirée',failed:'Échec',paid_review:'Paiement à examiner',refund_pending:'Remboursement en cours',refunded:'Remboursé',cancelled:'Annulée'}[item.status]||item.status;
        const fields=[item.id.slice(0,8).toUpperCase(),((item.buyer_first_name||'')+' '+(item.buyer_last_name||'')).trim(),item.email,(item.participants||[]).map(person=>person.firstName+' '+person.lastName+(person.email?' · '+person.email:'')+' · '+person.ticketStatus+(person.checkinDays?' · scans '+person.checkinDays:'')).join(' ; ')||String(item.qty),formatMoney(item.total_cents),status,item.email_status];
        for(const value of fields){const td=document.createElement('td');td.textContent=String(value);tr.append(td);}
        const action=document.createElement('td');
        if(['paid','paid_review','refund_pending'].includes(item.status)){
          const refund=document.createElement('button');refund.type='button';refund.textContent=item.status==='refund_pending'?'Vérifier remboursement':'Rembourser';
          refund.addEventListener('click',async()=>{
            const promptText=item.status==='refund_pending'?'Relancer sans doublon la demande de remboursement test Stripe et vérifier son statut ?':'Demander le remboursement de cette commande Stripe test et invalider ses billets ?';
            if(!window.confirm(promptText))return;
            refund.disabled=true;
            try{await adminFetch('/api/admin/orders/'+encodeURIComponent(item.id)+'/refund',{method:'POST'});$('loadOrders').click();}
            catch(error){$('ordersFeedback').textContent=error.message;refund.disabled=false;}
          });action.append(refund);
        }
        tr.append(action);body.append(tr);
      }
      const stats=result.stats;
      $('salesSummary').textContent='Payées/en suivi : '+stats.paidOrders+' · Capacité : '+(stats.capacity??'non définie')+' · Billets payés : '+stats.paidTickets+' · Réservés : '+stats.reservedTickets+' · Disponibles : '+(stats.availableTickets??'à configurer')+' · Entrées : '+stats.ticketsUsed+' · Paiements à examiner : '+stats.reviewTickets+' · Recettes confirmées : '+formatMoney(stats.amountPaidCents);
      if(stats.capacity!==null)$('eventCapacity').value=stats.capacity;
      $('capacityFeedback').textContent=stats.capacity===null?'Aucune capacité définie : les paiements restent désactivés.':'Capacité '+stats.capacity+' · '+stats.soldTickets+' vendu(s) · '+stats.reservedTickets+' temporairement réservé(s) · '+stats.reviewTickets+' à traiter · '+stats.availableTickets+' disponible(s).';
      $('ordersFeedback').textContent=result.orders.length+' réservation(s) affichée(s).';
    }catch(error){$('ordersFeedback').textContent=error.message;}
  });
  let searchTimer=null;
  $('orderSearch').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>$('loadOrders').click(),350);});
  $('capacityForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=$('capacityForm').querySelector('button');button.disabled=true;
    try{
      const result=await adminFetch('/api/admin/capacity',{method:'POST',body:JSON.stringify({capacity:Number($('eventCapacity').value)})});
      $('capacityFeedback').textContent='Capacité '+result.capacity+' enregistrée · '+result.soldTickets+' vendu(s) · '+result.reservedTickets+' réservé(s) · '+result.availableTickets+' disponible(s).';
      await refreshDashboard(true);
    }catch(error){$('capacityFeedback').textContent=error.message;}
    finally{button.disabled=false;}
  });
  $('exportOrders').addEventListener('click',async()=>{
    try{
      const response=await fetch('/api/admin/orders.csv',{headers:{'Authorization':auth()},cache:'no-store'});
      if(!response.ok){const data=await response.json();throw new Error(data.error||'Export impossible.');}
      const url=URL.createObjectURL(await response.blob()),link=document.createElement('a');
      link.href=url;link.download='participants-event-family-experience.csv';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){$('ordersFeedback').textContent=error.message;}
  });

  $('previewEmail').addEventListener('click',async()=>{
    const frame=$('emailPreviewFrame'),attachment=$('emailPreviewAttachment');
    try{
      const data=await adminFetch('/api/admin/email-preview');
const parsed=new DOMParser().parseFromString(data.html,'text/html');
      parsed.querySelectorAll('script,style,iframe,object,embed,form').forEach(node=>node.remove());
      parsed.querySelectorAll('*').forEach(node=>Array.from(node.attributes).forEach(attribute=>{
        const name=attribute.name.toLowerCase();
        if(name==='style'||name.startsWith('on')||name==='src'||name==='href')node.removeAttribute(attribute.name);
      }));
      frame.srcdoc='<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/email-preview.css"></head><body>'+parsed.body.innerHTML+'</body></html>';
      frame.hidden=false;
      attachment.textContent='Pièce jointe prévue : '+data.attachmentFilename+' · '+data.attachmentContentType+' · aperçu sans envoi';
      attachment.hidden=false;
    }catch(error){attachment.textContent=error.message;attachment.hidden=false;}
  });

  $('refreshAudience').addEventListener('click',async()=>{
    try{
      const result=await adminFetch('/api/admin/audience');
      $('audienceSummary').textContent='Abonnés confirmés : '+result.subscribers.confirmed+' · En attente : '+result.subscribers.pending+' · Désabonnés : '+result.subscribers.unsubscribed+'. Annonces : '+(result.mailingReady?'ACTIVÉ':'DÉSACTIVÉ (configuration à finaliser)')+'.';
      const list=$('pastCampaigns');list.replaceChildren();
      for(const item of result.campaigns){
        const button=document.createElement('button');button.type='button';button.textContent='Reprendre : '+item.campaign.subject+' · '+item.counts.sent+' envoyés';button.className='button-secondary';button.style.margin='5px';
        button.addEventListener('click',()=>{campaignId=item.campaign.id;showStats(item);});list.append(button);
      }
    }catch(error){$('audienceSummary').textContent=error.message;}
  });
  const preview=$('campaignPreview');
  function renderCampaignPreview(){
    preview.replaceChildren();
    const title=document.createElement('strong');title.textContent=$('campaignSubject').value.trim()||'Objet de l’annonce';
    const body=document.createElement('p');body.textContent=$('campaignBody').value.trim()||'Le texte de la campagne apparaîtra ici.';
    preview.append(title,body);
    if($('campaignLink').value.trim()){const link=document.createElement('p');link.textContent='Lien : '+$('campaignLink').value.trim();preview.append(link);}
    preview.hidden=false;
  }
  $('previewCampaign').addEventListener('click',renderCampaignPreview);
  ['campaignSubject','campaignBody','campaignLink'].forEach(id=>$(id).addEventListener('input',()=>{if(!preview.hidden)renderCampaignPreview();}));
  function campaignFeedback(message,good){const el=$('campaignStatus');el.textContent=message;el.className='admin-result '+(good?'result-valid':'result-invalid');}
  function showStats(c){
    const counts=c.counts;
    campaignFeedback('Campagne « '+c.campaign.subject+' »\nEn attente : '+counts.pending+' · Envoyés : '+counts.sent+' · Échecs : '+counts.failed+' · Ignorés : '+counts.skipped+' · En cours : '+counts.sending,true);
    $('sendCampaign').disabled=!Boolean(counts.pending||counts.failed);
  }
  $('campaignForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=$('prepareCampaign');button.disabled=true;
    try{const campaign=await adminFetch('/api/admin/campaigns',{method:'POST',body:JSON.stringify({subject:$('campaignSubject').value,body:$('campaignBody').value,link:$('campaignLink').value.trim()})});campaignId=campaign.id;showStats(campaign);}
    catch(error){campaignFeedback(error.message,false);}
    finally{button.disabled=false;}
  });
  $('sendCampaign').addEventListener('click',async()=>{
    if(!campaignId||!window.confirm('Envoyer une vague d’au plus 15 e-mails aux abonnés confirmés ?'))return;
    const button=$('sendCampaign');button.disabled=true;campaignFeedback('Envoi de la vague en cours…',true);
    try{showStats(await adminFetch('/api/admin/campaigns/'+encodeURIComponent(campaignId)+'/send',{method:'POST'}));}
    catch(error){campaignFeedback(error.message,false);button.disabled=false;}
  });

  async function loadNotifications(){
    const result=await adminFetch('/api/admin/notifications');
    const settings=result.settings,events=result.events,roles=result.roles,container=$('notificationEvents');window.notificationEventDefinitions=events;window.notificationRoleLabels=roles;
    $('notificationEnabled').checked=settings.enabled;$('reportFrequency').value=settings.reportFrequency;$('reportTime').value=settings.reportTime;$('fillThreshold').value=settings.fillThreshold;
    $('notificationEnvironment').textContent=result.delivery.environment==='test'?'TEST — MAILTRAP SEUL':result.delivery.environment==='production'?'PRODUCTION':'DÉVELOPPEMENT';
    $('notificationEnvironment').className='environment-badge environment-'+(result.delivery.environment==='test'?'test':result.delivery.environment==='production'?'production':'development');
    $('notificationGuard').textContent=result.delivery.reason+' Les adresses ne sont jamais incluses dans l’historique. Un serveur SMTP qui accepte un message ne prouve pas sa réception.';
    container.replaceChildren();
    for(const [eventType,definition] of Object.entries(events)){
      const card=document.createElement('article');card.className='notification-event-card';
      const head=document.createElement('label');head.className='checkbox-label';
      const active=document.createElement('input');active.type='checkbox';active.dataset.eventEnabled=eventType;active.checked=Boolean(settings.events[eventType]?.enabled);
      const title=document.createElement('strong');title.textContent=definition.label;head.append(active,title);card.append(head);
      for(const role of definition.roles){
        const label=document.createElement('label');label.textContent='Destinataires — '+roles[role];
        const textarea=document.createElement('textarea');textarea.rows=2;textarea.maxLength=1200;textarea.dataset.notificationRecipient=eventType+'.'+role;textarea.placeholder='adresses séparées par des virgules';
        textarea.value=(settings.events[eventType]?.recipients?.[role]||[]).join(', ');label.append(textarea);card.append(label);
      }
      container.append(card);
    }
    const previewEvent=$('notificationPreviewEvent');previewEvent.replaceChildren();
    for(const [key,value] of Object.entries(events)){const option=document.createElement('option');option.value=key;option.textContent=value.label;previewEvent.append(option);}
    updatePreviewRoles();await refreshNotificationHistory();
  }
  function updatePreviewRoles(){
    const event=$('notificationPreviewEvent').value,roles=$('notificationPreviewRole');roles.replaceChildren();
    const selected=window.notificationEventDefinitions?.[event];
    const definition=selected||{};
    for(const role of definition.roles||[]){const option=document.createElement('option');option.value=role;option.textContent=window.notificationRoleLabels?.[role]||role;roles.append(option);}
  }
  // API metadata is copied into DOM-safe maps; text rendered from the database uses textContent.
  window.notificationEventDefinitions={};window.notificationRoleLabels={};
  async function refreshNotificationMetadata(){
    try{const meta=await adminFetch('/api/admin/notifications');window.notificationEventDefinitions=meta.events;window.notificationRoleLabels=meta.roles;updatePreviewRoles();}
    catch(error){$('notificationHistoryFeedback').textContent=error.message;}
  }
  function emailPreviewFrame(frame,html){
    const parsed=new DOMParser().parseFromString(html,'text/html');
    parsed.querySelectorAll('script,iframe,object,embed,form').forEach(node=>node.remove());
    parsed.querySelectorAll('*').forEach(node=>Array.from(node.attributes).forEach(attribute=>{
      const name=attribute.name.toLowerCase();
      if(name.startsWith('on')||name==='src'||name==='srcdoc')node.removeAttribute(attribute.name);
    }));
    frame.srcdoc='<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+parsed.body.innerHTML+'</body></html>';
    frame.hidden=false;
  }
  $('notificationPreviewEvent').addEventListener('change',updatePreviewRoles);
  $('refreshNotificationHistory').addEventListener('click',()=>loadNotifications().catch(error=>$('notificationHistoryFeedback').textContent=error.message));
  $('notificationSettingsForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=$('saveNotificationSettings');button.disabled=true;
    const config={enabled:$('notificationEnabled').checked,reportFrequency:$('reportFrequency').value,reportTime:$('reportTime').value,fillThreshold:Number($('fillThreshold').value),events:{}};
    document.querySelectorAll('[data-event-enabled]').forEach(input=>{config.events[input.dataset.eventEnabled]={enabled:input.checked,recipients:{}};});
    document.querySelectorAll('[data-notification-recipient]').forEach(input=>{const [type,role]=input.dataset.notificationRecipient.split('.');config.events[type].recipients[role]=input.value.split(',').map(email=>email.trim()).filter(Boolean);});
    try{const result=await adminFetch('/api/admin/notifications/settings',{method:'PUT',body:JSON.stringify(config)});$('notificationGuard').textContent=result.delivery.reason+' Paramètres enregistrés; aucun message n’a été envoyé par cette action.';await loadNotifications();}
    catch(error){$('notificationGuard').textContent=error.message;}
    finally{button.disabled=false;}
  });
  $('previewOrganizerNotification').addEventListener('click',async()=>{
    try{const data=await adminFetch('/api/admin/notifications/preview',{method:'POST',body:JSON.stringify({eventType:$('notificationPreviewEvent').value,role:$('notificationPreviewRole').value})});emailPreviewFrame($('notificationPreviewFrame'),data.html);}
    catch(error){$('notificationGuard').textContent=error.message;}
  });
  $('previewOrganizerReport').addEventListener('click',async()=>{
    const type=$('reportPreviewType').value;
    try{const report=await adminFetch('/api/admin/reports/preview?period='+encodeURIComponent(type));const view={period:report.period,startDate:report.startDate,endDateExclusive:report.endDateExclusive,environment:report.environment,timezone:report.timezone,reservationsPayees:report.reservationCount,participants:report.participantCount,billetsVendus:report.ticketsSold,recettesBrutesCentimes:report.grossRevenueCents,remboursementsCentimes:report.refundAmountCents,placesRestantes:report.remainingPlaces,remplissagePourcent:report.fillRatePercent,reservationsEnAttente:report.pendingReservations,modulesNonRaccordes:report.unavailableModules};const output=$('reportPreview');output.textContent=JSON.stringify(view,null,2);output.hidden=false;}
    catch(error){$('reportPreview').textContent=error.message;$('reportPreview').hidden=false;}
  });
  $('queueManualReport').addEventListener('click',async()=>{
    const button=$('queueManualReport');button.disabled=true;
    try{const result=await adminFetch('/api/admin/reports/run',{method:'POST',body:JSON.stringify({period:$('reportPreviewType').value})});$('reportPreview').textContent='Rapport généré en base. Notifications mises en file : '+result.queued+'. Aucun envoi immédiat déclenché.';$('reportPreview').hidden=false;await loadNotifications();}
    catch(error){$('reportPreview').textContent=error.message;$('reportPreview').hidden=false;}
    finally{button.disabled=false;}
  });
  async function refreshNotificationHistory(){
    const data=await adminFetch('/api/admin/notifications/history'),body=$('notificationHistory');body.replaceChildren();
    const labels={queued:'En file',sending:'En cours',retry:'Nouvelle tentative planifiée',accepted:'Accepté SMTP',failed:'Échec',uncertain:'À vérifier'};
    for(const item of data.history){
      const tr=document.createElement('tr'),values=[item.event_type,item.role,item.status==='accepted'?'Accepté SMTP':labels[item.status]||item.status,String(item.attempts),item.last_error_code||'—',item.created_at];
      for(const value of values){const td=document.createElement('td');td.textContent=value;tr.append(td);}
      const action=document.createElement('td');
      if(item.status==='failed'||item.status==='uncertain'){
        const retry=document.createElement('button');retry.type='button';retry.textContent='Relancer';retry.className='button-secondary';
        retry.addEventListener('click',async()=>{const confirmUncertain=item.status==='uncertain'&&window.confirm('L’état SMTP est incertain. Confirmez-vous avoir vérifié le serveur avant de demander un nouvel envoi ?');if(item.status==='uncertain'&&!confirmUncertain)return;retry.disabled=true;try{await adminFetch('/api/admin/notifications/'+encodeURIComponent(item.id)+'/retry',{method:'POST',body:JSON.stringify({confirmUncertain})});await refreshNotificationHistory();}catch(error){$('notificationHistoryFeedback').textContent=error.message;retry.disabled=false;}});
        action.append(retry);
      }
      tr.append(action);body.append(tr);
    }
    $('notificationHistoryFeedback').textContent=data.history.length+' notification(s) journalisée(s). Les adresses destinataires ne sont pas affichées.';
  }
  loadNotifications().catch(error=>$('notificationGuard').textContent=error.message);

})();

