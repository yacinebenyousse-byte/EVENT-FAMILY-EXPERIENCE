(async()=>{
  const params=new URLSearchParams(location.search),id=params.get('session_id');
  const title=document.getElementById('successTitle'),txt=document.getElementById('successText'),ref=document.getElementById('successRef');
  if(!id){title.textContent='Aucune référence de paiement';txt.textContent='Vous pouvez revenir à l’accueil et consulter la billetterie.';return;}
  let shown=false;
  async function showTickets(){
    if(shown)return;
    shown=true;
    const target=document.getElementById('ticketDisplay');
    target.textContent='Chargement de vos billets nominatifs…';
    try{
      const response=await fetch('/api/checkout-tickets?session_id='+encodeURIComponent(id),{cache:'no-store'});
      if(!response.ok)throw Error('Vos QR codes ne peuvent être affichés dans ce navigateur. Ils vous seront envoyés par e-mail.');
      const data=await response.json();
      target.replaceChildren();
      const heading=document.createElement('h2');heading.textContent='Vos billets · QR codes';target.append(heading);
      const grid=document.createElement('div');grid.className='ticket-display-grid';
      for(const [index,t] of data.tickets.entries()){
        const card=document.createElement('article');card.className='ticket-display-card';
        const label=document.createElement('small');label.textContent='BILLET NOMINATIF '+(index+1);
        const name=document.createElement('h3');name.textContent=t.firstName+' '+t.lastName;
        const img=document.createElement('img');img.src=t.qr;img.alt='QR code nominatif de '+t.firstName+' '+t.lastName;img.width=210;img.height=210;
        const when=document.createElement('p');when.textContent='Valable les 3 jours · '+data.validity;
        card.append(label,name,img,when);grid.append(card);
      }
      target.append(grid);
      const note=document.createElement('p');note.textContent='Ces QR codes sont vos billets : conservez-les et ne les partagez pas. Vous recevrez également les billets PDF par e-mail.';target.append(note);
    }catch(e){target.textContent=e.message;}
  }
  async function update(){
    try{
      const r=await fetch('/api/checkout-status?session_id='+encodeURIComponent(id),{cache:'no-store'});
      if(!r.ok)throw Error('Confirmation temporairement indisponible.');
      const o=await r.json();ref.textContent='Référence de réservation : '+o.reference;
      if(o.paid){try{localStorage.removeItem('efe_checkout_request_id');}catch{}showTickets();title.textContent='Paiement confirmé ✦';txt.textContent=o.emailSent?
        `Votre réservation de ${o.qty} billet(s) est confirmée. Les billets nominatifs avec QR codes ont été envoyés à l’adresse e-mail du réservataire.`:
        `Votre réservation de ${o.qty} billet(s) est confirmée. Vos billets nominatifs seront envoyés par e-mail lorsque l’envoi sera finalisé. Pensez à vérifier vos courriers indésirables.`;
        return true;
      }
      title.textContent='Paiement en cours de confirmation';txt.textContent='La confirmation peut prendre quelques instants. Si le statut ne change pas, veuillez contacter l’organisateur avec votre référence.';
    }catch(e){title.textContent='Vérification indisponible';txt.textContent='Si votre paiement a été validé par Stripe, conservez la référence Stripe et contactez l’organisateur. Ne procédez pas à un second paiement sans vérifier.';}
    return false;
  }
  if(await update())return;
  let tries=0;const timer=setInterval(async()=>{tries++;if(await update()||tries>=6)clearInterval(timer)},4000);
})();
