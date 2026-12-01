(()=>{
  const button=document.getElementById('actionSubscription'),output=document.getElementById('subscriptionMessage');
  const params=new URLSearchParams(location.search),token=params.get('token');
  if(!token){button.disabled=true;output.textContent='Lien manquant ou incorrect.';return;}
  button.addEventListener('click',async()=>{
    button.disabled=true;output.textContent='Traitement en cours…';
    const endpoint=button.dataset.mode==='confirm'?'/api/newsletter/confirm':'/api/newsletter/unsubscribe';
    try{
      const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
      const result=await r.json();output.textContent=result.message||(r.ok?'Terminé.':'Lien non valide.');
      if(!r.ok)button.disabled=false;
    }catch{output.textContent='Le service est temporairement indisponible.';button.disabled=false;}
  });
})();
