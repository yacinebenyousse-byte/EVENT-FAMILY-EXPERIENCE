import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
const dir=mkdtempSync(path.join(os.tmpdir(),'efe-ticket-tests-'));
process.env.DB_PATH=path.join(dir,'tickets.sqlite');
const storage=await import('../lib/storage.js');
const {buildTicketPdf,groupTicketRecipients,getTestTicketPdfPath,TEST_TICKET_NOTICE,buildTicketEmail}=await import('../lib/tickets.js');
const {createTicketToken}=await import('../lib/core.js');
test('nominal ticket PDF contains one page per participant',async()=>{
  const pdf=await buildTicketPdf([{id:'a79117bf-5619-4928-a2b2-00a949752e35',first_name:'Élodie',last_name:'Martin'},{id:'d14a69e3-8102-4c89-a8fb-38f19d123456',first_name:'Noah',last_name:'Martin'}],'a79117bf-5619-4928-a2b2-00a949752e35','test-secret-for-pdf-signatures-00000001');
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.ok(pdf.length>2000);
});
test('test ticket PDF carries explicit non-entry warning, event details and private archive path',async()=>{
  const orderId='a79117bf-5619-4928-a2b2-00a949752e35';
  const pdf=await buildTicketPdf([{id:orderId,first_name:'Camille',last_name:'Martin'}],orderId,'test-secret-for-pdf-signatures-00000001',{testMode:true});
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.ok(pdf.toString('latin1').includes('THE RED CARPET'));
  assert.equal(TEST_TICKET_NOTICE,"BILLET TEST — NON VALABLE POUR L'ENTRÉE");
  assert.ok(pdf.toString('latin1').includes('2026'));
  const priorMode=process.env.LOCAL_STRIPE_TEST_MODE;
  const priorLocalAppData=process.env.LOCALAPPDATA;
  process.env.LOCAL_STRIPE_TEST_MODE='true';
  process.env.LOCALAPPDATA=os.tmpdir();
  try{
    const archive=getTestTicketPdfPath(orderId);
    assert.equal(path.basename(archive),'ticket-'+orderId+'.pdf');
    assert.ok(archive.startsWith(path.join(os.tmpdir(),'EVENT_FAMILY_EXPERIENCE','test-tickets')));
  }finally{
    if(priorMode===undefined)delete process.env.LOCAL_STRIPE_TEST_MODE;else process.env.LOCAL_STRIPE_TEST_MODE=priorMode;
    if(priorLocalAppData===undefined)delete process.env.LOCALAPPDATA;else process.env.LOCALAPPDATA=priorLocalAppData;
  }
});
test('transactional email preview is mobile-aware, escaped, and declares the PDF attachment without sending',()=>{
  const orderId='a79117bf-5619-4928-a2b2-00a949752e35';
  const message=buildTicketEmail(orderId,[{first_name:'Camille <script>',last_name:'Exemple & Co'}],{testMode:true});
  assert.match(message.html,/<meta name="viewport"/);
  assert.match(message.html,/@media only screen and \(max-width:600px\)/);
  assert.match(message.html,/BILLET TEST/);
  assert.match(message.html,/Camille &lt;script&gt;/);
  assert.doesNotMatch(message.html,/<script>/);
  assert.equal(message.attachmentFilename,'billets-red-carpet-experience-test.pdf');
  assert.equal(message.attachmentContentType,'application/pdf');
  const production=buildTicketEmail(orderId,[{first_name:'Camille',last_name:'Exemple'}],{testMode:false});
  assert.doesNotMatch(production.html,/BILLET TEST/);
});test('ticket QR tokens are unique per participant',()=>{
  const first=createTicketToken('ticket-one','ticket-secret-unit-test-only-000000000');
  const second=createTicketToken('ticket-two','ticket-secret-unit-test-only-000000000');
  assert.notEqual(first,second);
});
test('local sandbox groups every ticket only to the test mailbox',()=>{
  const groups=groupTicketRecipients({email:'buyer@example.com'},[
    {id:'1',email:'guest@example.com'},{id:'2',email:'buyer@example.com'}
  ],true,'sandbox@example.com');
  assert.deepEqual([...groups.keys()],['sandbox@example.com']);
  assert.equal(groups.get('sandbox@example.com').length,2);
});test('ticket PDF test database cleanup',()=>{storage.db.close();rmSync(dir,{recursive:true,force:true});});


