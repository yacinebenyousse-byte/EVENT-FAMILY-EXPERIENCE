(() => {
  'use strict';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if ('IntersectionObserver' in window && !reduceMotion) {
    document.documentElement.classList.add('reveal-ready');
    const revealObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    }, { threshold: 0.12 });
    document.querySelectorAll('main > section:not(.hero)').forEach(section => {
      section.classList.add('reveal-item');
      revealObserver.observe(section);
    });
  }
  const $ = selector => document.querySelector(selector);
  const form = $('#bookingForm');
  const participantsFields = $('#participantsFields');
  const qtyInput = $('#quantity');
  let quantity = 1;
  let paymentsReady = false;
  let unitAmount = 10985;
  let eventName = 'THE RED CARPET EXPERIENCE';
  const formatMoney = cents => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cents/100);
  const requestKeyName = 'efe_checkout_request_id';
  function newRequestKey() { return window.crypto.randomUUID(); }
  function readRequestKey() {
    try { return localStorage.getItem(requestKeyName) || newRequestKey(); }
    catch { return newRequestKey(); }
  }
  let checkoutRequestId = readRequestKey();
  try { localStorage.setItem(requestKeyName, checkoutRequestId); } catch {}
  function rotateRequestKey() {
    checkoutRequestId = newRequestKey();
    try { localStorage.setItem(requestKeyName, checkoutRequestId); } catch {}
  }

  $('#copyrightYear').textContent = new Date().getFullYear();
  $('#menuToggle').addEventListener('click', () => {
    const open = $('#mainNav').classList.toggle('open');
    $('#menuToggle').setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('#mainNav a').forEach(a => a.addEventListener('click', () => {
    $('#mainNav').classList.remove('open');
    $('#menuToggle').setAttribute('aria-expanded', 'false');
  }));

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function updateParticipants() {
    const preserved = Array.from(participantsFields.querySelectorAll('.participant')).map(node => ({
      first: node.querySelector('.first').value,
      last: node.querySelector('.last').value,
      email: node.querySelector('.participant-email').value,
    }));
    participantsFields.innerHTML = Array.from({length: quantity}, (_, i) => `
      <div class="participant">
        <div class="participant-head"><span>PARTICIPANT ${String(i+1).padStart(2, '0')}</span><small>BILLET NOMINATIF</small></div>
        <div class="field-columns">
          <div><label for="first-${i}">Prénom <span class="required">*</span></label><input class="first" id="first-${i}" name="first-${i}" type="text" autocomplete="off" placeholder="Prénom" maxlength="80" value="${escapeHtml(preserved[i]?.first || '')}" required /></div>
          <div><label for="last-${i}">Nom <span class="required">*</span></label><input class="last" id="last-${i}" name="last-${i}" type="text" autocomplete="off" placeholder="Nom" maxlength="80" value="${escapeHtml(preserved[i]?.last || '')}" required /></div>
        </div>
        <div class="participant-contact"><label for="email-${i}">Adresse e-mail du participant <small>(facultatif)</small></label><input class="participant-email" id="email-${i}" type="email" autocomplete="off" maxlength="254" placeholder="Si différente de celle du réservataire" value="${escapeHtml(preserved[i]?.email || '')}" /><small>Pour recevoir directement son propre billet. À défaut, l’adresse du réservataire est enregistrée.</small></div>
      </div>`).join('');
    qtyInput.value = quantity;
    $('#quantityDisplay').textContent = quantity;
    $('#peopleLabel').textContent = `${quantity} personne${quantity>1?'s':''}`;
    $('#totalPrice').textContent = formatMoney(quantity * unitAmount);
    $('#decrease').disabled = quantity === 1;
    $('#increase').disabled = quantity === 4;
  }
  $('#increase').addEventListener('click', () => { if(quantity < 4) { quantity++; updateParticipants(); }});
  $('#decrease').addEventListener('click', () => { if(quantity > 1) { quantity--; updateParticipants(); }});
  updateParticipants();

  async function loadConfig() {
    try {
      const response = await fetch('/api/config', {cache:'no-store'});
      if (!response.ok) throw new Error('Configuration indisponible');
      const config = await response.json();
      if (Number.isSafeInteger(config.unitAmount) && config.unitAmount > 0) unitAmount = config.unitAmount;
      if (typeof config.event === 'string') eventName = config.event;
      paymentsReady = Boolean(config.paymentsEnabled) && config.available !== 0;
      document.querySelectorAll('[data-unit-price]').forEach(node => { node.textContent = formatMoney(unitAmount); });
      const notice = $('#capacityNotice');
      if (config.capacity === null) notice.textContent = 'Capacité non définie : la billetterie reste fermée jusqu’à confirmation de la jauge par l’organisateur.';
      else if (config.available === 0) notice.textContent = 'Tous les billets disponibles ont été réservés.';
      else notice.textContent = `Capacité définie par l’organisateur · ${config.available} billet${config.available > 1 ? 's' : ''} disponible${config.available > 1 ? 's' : ''}.`;
      updateParticipants();
    } catch (e) {
      paymentsReady = false;
    }
    const button = $('#payButton');
    button.innerHTML = paymentsReady ? 'VÉRIFIER MES INFORMATIONS <span>↗</span>' : 'PRÉVISUALISER MA RÉSERVATION <span>↗</span>';
  }
  loadConfig();

  function collectBooking(){
    return {
      firstName:$('#buyerFirstName').value.trim(),
      lastName:$('#buyerLastName').value.trim(),
      email:$('#buyerEmail').value.trim(),
      participants:Array.from(participantsFields.querySelectorAll('.participant')).map(node=>({
        firstName:node.querySelector('.first').value.trim(),
        lastName:node.querySelector('.last').value.trim(),
        email:node.querySelector('.participant-email').value.trim(),
      })),
      acceptTerms:$('#acceptTerms').checked,
      marketingOptIn:$('#marketingOptIn').checked,
    };
  }
  function renderReview(booking){
    $('#reviewEvent').textContent = 'Événement : ' + eventName + ' · 31/12/2026 au 02/01/2027 · ' + formatMoney(unitAmount) + ' par billet';
    $('#reviewBuyer').textContent = 'Réservataire : ' + booking.firstName + ' ' + booking.lastName + ' · ' + booking.email;
    const list=$('#reviewParticipants');list.replaceChildren();
    for(const [index,participant] of booking.participants.entries()){
      const item=document.createElement('li');
      const email=participant.email||booking.email;
      item.textContent='Billet '+(index+1)+' — '+participant.firstName+' '+participant.lastName+' · '+email;
      list.append(item);
    }
    $('#reviewTotal').textContent='Total à payer : '+formatMoney(booking.participants.length*unitAmount)+' · Conditions de vente acceptées';
    $('#reviewMarketing').textContent=booking.marketingOptIn?'Annonces futures : demande d’abonnement choisie (confirmation par e-mail requise).':'Annonces futures : aucune inscription demandée.';
    $('#bookingReview').hidden=false;
    $('#bookingReview').focus();
  }
  form.addEventListener('input',()=>{
    if(!$('#bookingReview').hidden)$('#bookingReview').hidden=true;
  });
  $('#editBooking').addEventListener('click',()=>{
    $('#bookingReview').hidden=true;
    $('#buyerFirstName').focus();
  });
  form.addEventListener('submit',(e)=>{
    e.preventDefault();
    const feedback=$('#paymentFeedback');
    feedback.textContent='';
    if(!form.checkValidity()){
      form.reportValidity();
      feedback.textContent='Merci de compléter tous les champs obligatoires.';
      return;
    }
    const booking=collectBooking();
    if(booking.participants.some(p=>!p.firstName||!p.lastName)){feedback.textContent='Chaque participant doit avoir un prénom et un nom.';return;}
    if(!paymentsReady){
      feedback.textContent='Réservation préparée : '+quantity+' billet'+(quantity>1?'s':'')+' pour '+(quantity*unitAmount)+' €. Mode démonstration : aucun paiement n’est encaissé, aucun billet n’est émis, aucun e-mail n’est enregistré. L’organisateur doit activer la billetterie pour continuer.';
      return;
    }
    renderReview(booking);
  });
  $('#confirmBooking').addEventListener('click',async()=>{
    const feedback=$('#paymentFeedback'),button=$('#confirmBooking');
    const booking=collectBooking();
    if(!form.checkValidity()){
      form.reportValidity();
      $('#bookingReview').hidden=true;
      feedback.textContent='Merci de compléter tous les champs obligatoires.';
      return;
    }
    if(booking.participants.some(p=>!p.firstName||!p.lastName)){feedback.textContent='Chaque participant doit avoir un prénom et un nom.';return;}
    button.disabled=true;
    button.textContent='OUVERTURE DU PAIEMENT…';
    try{
      const response=await fetch('/api/checkout',{
        method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':checkoutRequestId},
        body:JSON.stringify(booking),
      });
      const payload=await response.json();
      if(payload.resetRequest)rotateRequestKey();
      if(!response.ok||!payload.url)throw new Error(payload.error||'Paiement indisponible pour le moment.');
      window.location.assign(payload.url);
    }catch(error){
      feedback.textContent=error.message||'Une erreur est survenue.';
      button.disabled=false;
      button.innerHTML='CONFIRMER ET PASSER AU PAIEMENT ↗';
    }
  });
})();
