import path from 'node:path';
import {isValidEmail} from './core.js';

const hasValue=(value,placeholders=[])=>typeof value==='string'&&value.trim().length>0&&!placeholders.some(x=>value.toLowerCase().includes(x.toLowerCase()));
const TEST_SMTP_HOSTS=new Set(['sandbox.smtp.mailtrap.io','smtp.ethereal.email']);
export function isTicketSecretReady(value){
  return typeof value==='string'&&value.length>=32&&value===value.trim()&&!['remplacer','change_me','changeme','placeholder'].some(marker=>value.toLowerCase().includes(marker));
}
export function isLocalStripeSandboxAllowed(env=process.env,capacity=null,cwd=process.cwd()){
  if(env.LOCAL_STRIPE_TEST_MODE!=='true'||env.NODE_ENV!=='development'||env.TRUST_PROXY==='true')return false;
  if(env.LOCAL_TEST_CAPACITY!=='10'||capacity!==10)return false;
  let publicUrl;
  try{publicUrl=new URL(env.PUBLIC_URL||'');}catch{return false;}
  if(publicUrl.protocol!=='http:'||!['localhost','127.0.0.1'].includes(publicUrl.hostname)||publicUrl.port&&publicUrl.port!==(env.PORT||'3000'))return false;
  const dedicatedDb=path.resolve(cwd,'data','billetterie-test.sqlite');
  if(env.DB_PATH&&path.resolve(cwd,env.DB_PATH)!==dedicatedDb)return false;
  if(!/^sk_test_[A-Za-z0-9_]+$/.test(env.STRIPE_SECRET_KEY||''))return false;
  if(!/^whsec_[A-Za-z0-9_]+$/.test(env.STRIPE_WEBHOOK_SECRET||''))return false;
  if(!isTicketSecretReady(env.TICKET_SECRET))return false;
  if(!hasValue(env.ADMIN_PASSWORD,['REMPLACER','change_me','changeme','placeholder'])||env.ADMIN_PASSWORD.length<16)return false;
  if(env.SMTP_TEST_MODE!=='true'||!isValidEmail(env.SMTP_TEST_RECIPIENT))return false;
  if(!TEST_SMTP_HOSTS.has((env.SMTP_HOST||'').trim().toLowerCase()))return false;
  if(!hasValue(env.SMTP_USER,['REMPLACER','change_me','changeme','placeholder'])||!hasValue(env.SMTP_PASSWORD,['REMPLACER','change_me','changeme','placeholder']))return false;
  if(!hasValue(env.SMTP_FROM,['votre-domaine','REMPLACER','change_me','changeme','placeholder']))return false;
  return true;
}
export function isAllowedTestSmtpHost(host){
  return TEST_SMTP_HOSTS.has(typeof host==='string'?host.trim().toLowerCase():'');
}