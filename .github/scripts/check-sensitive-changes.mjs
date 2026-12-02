import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const credentialPatterns=[
  {name:'Stripe live secret key',pattern:/\b(?:sk|rk)_live_[A-Za-z0-9]{24,}\b/},
  {name:'Stripe webhook signing secret',pattern:/\bwhsec_[A-Za-z0-9]{32,}\b/},
  {name:'AWS access key',pattern:/\bAKIA[0-9A-Z]{16}\b/},
  {name:'GitHub access token',pattern:/\b(?:gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/},
  {name:'private key material',pattern:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/},
];
const sensitiveExtensions=/\.(?:sqlite(?:-(?:shm|wal))?|db|pdf|csv|log|pem|key|p12|pfx|bak|backup)$/i;
const privateDataFile=/(?:^|[-_.])(?:customers?|participants?|tickets?|reservations?)(?:[-_.].*)?\.(?:json|jsonl|ndjson|txt|xml)$/i;

export function findSensitivePaths(paths){
  return paths.filter(file=>{
    const normalized=file.replaceAll('\\','/');
    const segments=normalized.split('/');
    const basename=segments.at(-1).toLowerCase();
    const privateDirectory=segments.some(segment=>['data','backup','backups'].includes(segment.toLowerCase()));
    const environmentFile=basename==='.env'||(basename.startsWith('.env.')&&basename!=='.env.example');
    const privateExport=/(?:customer|participant|ticket|reservation).*(?:export|backup)|(?:export|backup).*(?:customer|participant|ticket|reservation)/i.test(basename);
    return privateDirectory||environmentFile||privateExport||privateDataFile.test(basename)||sensitiveExtensions.test(basename);
  });
}

export function findCredentialTypes(diffText){
  const addedLines=diffText.split(/\r?\n/).filter(line=>line.startsWith('+')&&!line.startsWith('+++')).map(line=>line.slice(1));
  return credentialPatterns.filter(({pattern})=>addedLines.some(line=>pattern.test(line))).map(({name})=>name);
}

function readPullRequestDiff(){
  const base=process.env.PR_BASE_SHA||'';
  const head=process.env.PR_HEAD_SHA||'';
  if(!/^[a-f0-9]{40}$/i.test(base)||!/^[a-f0-9]{40}$/i.test(head)){
    throw new Error('PR_BASE_SHA and PR_HEAD_SHA must be full commit SHAs.');
  }
  const range=`${base}...${head}`;
  const paths=execFileSync('git',['diff','--name-only','--diff-filter=ACMR','-z',range],{encoding:'utf8'}).split('\0').filter(Boolean);
  const diff=execFileSync('git',['diff','--no-ext-diff','--unified=0',range,'--'],{encoding:'utf8',maxBuffer:10*1024*1024});
  return {paths,diff};
}

function main(){
  const {paths,diff}=readPullRequestDiff();
  const sensitivePaths=findSensitivePaths(paths);
  const credentials=findCredentialTypes(diff);
  if(sensitivePaths.length||credentials.length){
    if(sensitivePaths.length)console.error(`Sensitive/private files in PR diff: ${sensitivePaths.join(', ')}`);
    for(const credential of credentials)console.error(`Potential credential detected: ${credential}`);
    process.exitCode=1;
    return;
  }
  console.log('No prohibited private artifacts or high-confidence credentials detected in PR diff.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
