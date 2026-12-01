const columns=[
  ['reservation_id','Réservation'],['stripe_session_id','Référence Checkout Stripe'],['payment_intent_id','Référence PaymentIntent Stripe'],['buyer_first_name','Prénom réservataire'],['buyer_last_name','Nom réservataire'],['order_status','Statut paiement'],['email_status','Statut e-mail'],
  ['buyer_email','E-mail réservataire'],['ticket_id','Billet'],['first_name','Prénom participant'],['last_name','Nom participant'],
  ['participant_email','E-mail participant'],['ticket_status','Statut billet'],['ticket_checkin_days','Jours contrôlés'],['quantity','Billets commande'],['amount_eur','Montant EUR'],['marketing_opt_in','Consentement annonces'],
  ['marketing_opt_in_at','Date consentement annonces'],['created_at','Créée le'],['paid_at','Payée le']
];
function cell(value){let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
export function reservationsCsv(rows){
  const lines=[columns.map(column=>cell(column[1])).join(',')];
  for(const row of rows){
    const values={reservation_id:row.id,stripe_session_id:row.stripe_session_id,payment_intent_id:row.payment_intent_id,buyer_first_name:row.buyer_first_name,buyer_last_name:row.buyer_last_name,order_status:row.status,email_status:row.email_status,
      buyer_email:row.email,ticket_id:row.participant_ticket_id,first_name:row.first_name,last_name:row.last_name,
      participant_email:row.participant_email,ticket_status:row.ticket_status,ticket_checkin_days:row.ticket_checkin_days,quantity:row.qty,amount_eur:(Number(row.total_cents||0)/100).toFixed(2),
      marketing_opt_in:row.marketing_opt_in?'oui':'non',marketing_opt_in_at:row.marketing_opt_in_at,created_at:row.created_at,paid_at:row.paid_at};
    lines.push(columns.map(column=>cell(values[column[0]])).join(','));
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
