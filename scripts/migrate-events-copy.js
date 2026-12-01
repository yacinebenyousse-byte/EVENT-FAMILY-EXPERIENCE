import 'dotenv/config';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,realpathSync,statSync} from 'node:fs';
import {isAbsolute,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {migrateEventSchema} from '../lib/event-engine.js';

const projectRoot=resolve(fileURLToPath(new URL('..',import.meta.url)));
const refuse=message=>{console.error(`Migration refused: ${message}`);process.exitCode=1;};
if(process.env.EFE_MULTI_EVENT_MIGRATION_APPROVED!=='true')refuse('set EFE_MULTI_EVENT_MIGRATION_APPROVED=true only after reviewing the isolated copy.');
else if(process.env.NODE_ENV==='production'||process.env.ENABLE_PAYMENTS==='true'||process.env.VENUE_CONFIRMED==='true')refuse('this command is for an isolated local test copy only.');
else if(process.env.LOCAL_STRIPE_TEST_MODE!=='true'||Number(process.env.LOCAL_TEST_CAPACITY)!==10)refuse('local test mode and LOCAL_TEST_CAPACITY=10 are required.');
else{
 const supplied=process.env.EFE_MULTI_EVENT_DB_PATH||'';
 if(!supplied||!isAbsolute(supplied))refuse('EFE_MULTI_EVENT_DB_PATH must be an absolute path to an existing isolated copy.');
 else{
  let databasePath;
  try{databasePath=realpathSync(supplied);}catch{databasePath='';}
  if(!databasePath||!existsSync(databasePath)||!lstatSync(supplied).isFile()||lstatSync(supplied).isSymbolicLink()||statSync(databasePath).size===0)refuse('the isolated database file is missing, empty, or not a regular file.');
  else{
   const rel=relative(projectRoot,databasePath),testDb=resolve(projectRoot,'data','billetterie-test.sqlite'),productionDb=resolve(projectRoot,'data','billetterie.sqlite');
   let aliasesProjectDb=false;
   try{for(const candidate of [testDb,productionDb])if(existsSync(candidate)){const a=statSync(candidate),b=statSync(databasePath);if(a.ino&&b.ino&&a.ino===b.ino&&a.dev===b.dev)aliasesProjectDb=true;}}catch{aliasesProjectDb=true;}
   if(rel!==''&&!rel.startsWith('..')||databasePath===testDb||databasePath===productionDb||aliasesProjectDb)refuse('database path must resolve outside the project and must not alias either project database.');
   else{
    const db=new DatabaseSync(databasePath);
    try{
     const integrity=db.prepare('PRAGMA integrity_check').get()?.integrity_check;
     if(integrity!=='ok')throw new Error('copy failed PRAGMA integrity_check.');
     const before={orders:db.prepare('SELECT COUNT(*) n FROM orders').get().n,tickets:db.prepare('SELECT COUNT(*) n FROM tickets').get().n,paid:db.prepare("SELECT COUNT(*) n FROM orders WHERE status='paid'").get().n};
     const result=migrateEventSchema(db,{seedReference:true,capacity:10});
     const after={integrity:db.prepare('PRAGMA integrity_check').get()?.integrity_check,events:db.prepare('SELECT COUNT(*) n FROM events').get().n,mappedReservations:db.prepare('SELECT COUNT(*) n FROM event_reservations').get().n,orders:db.prepare('SELECT COUNT(*) n FROM orders').get().n,tickets:db.prepare('SELECT COUNT(*) n FROM tickets').get().n,paid:db.prepare("SELECT COUNT(*) n FROM orders WHERE status='paid'").get().n,capacity:db.prepare("SELECT capacity FROM events WHERE id='efe-red-carpet-2026'").get()?.capacity};
     if(after.integrity!=='ok'||after.orders!==before.orders||after.tickets!==before.tickets||after.paid!==before.paid||after.capacity!==10)throw new Error('post-migration integrity or preservation check failed.');
     console.log(JSON.stringify({result, before, after, database:'isolated external copy'},null,2));
    }catch(error){refuse(error.message);}finally{db.close();}
   }
  }
 }
}
