global.__reads={};
/* Node-only, in-memory Apps Script mocks. Never connects to Google or live data. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const path=require('path');
const source=fs.readFileSync(path.join(__dirname,'..','SchoolFinanceApp_GoogleAppsScript_FINAL.gs'),'utf8');
const store={},cache=new Map(),props=new Map();let uuid=0,held=false;
class Sheet{
  constructor(name,headers){this.name=name;this.cells=[headers.slice()];}
  getLastRow(){let n=this.cells.length;while(n>0&&this.cells[n-1].every(v=>v===''||v===undefined))n--;return n;}
  getLastColumn(){return Math.max(1,...this.cells.map(r=>r.length));}
  getMaxRows(){return 10000;}
  appendRow(row){if(this.failAppend){this.failAppend=false;throw Error('Injected append failure');}this.cells[this.getLastRow()]=row.slice();return this;}
  setFrozenRows(){}
  getRange(r,c,n=1,m=1){
    const sh=this;return{
      getValues:()=>{if(r===2&&n>1)(global.__reads[sh.name]=(global.__reads[sh.name]||0)+1);return Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>sh.cells[r-1+i]?.[c-1+j]??''));},
      getDisplayValues(){return this.getValues().map(row=>row.map(String));},
      setValues(values){for(let i=0;i<n;i++)for(let j=0;j<m;j++){sh.cells[r-1+i]??=[];sh.cells[r-1+i][c-1+j]=values[i][j];}return this;},
      setValue(v){sh.cells[r-1]??=[];sh.cells[r-1][c-1]=v;return this;},
      setNumberFormat(){return this;},
      clearContent(){return this.setValues(Array.from({length:n},()=>Array(m).fill('')));}
    };
  }
}
const context=vm.createContext({
  console,Date,JSON,Math,
  SpreadsheetApp:{openById:()=>({getSheetByName:n=>store[n],insertSheet:n=>(store[n]=new Sheet(n,[]))}),flush(){}},
  LockService:{getScriptLock:()=>({waitLock(){if(held)throw Error('Nested write lock');held=true;},releaseLock(){held=false;}})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
  Utilities:{
    getUuid:()=>`00000000-0000-4000-8000-${String(++uuid).padStart(12,'0')}`,
    DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
    computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(String(s)).digest()),
    formatDate:(d,tz,format)=>{const local=new Date(d.getTime()+210*60000);return format==='yyyy-MM-dd'?local.toISOString().slice(0,10):local.toISOString().replace('T',' ').slice(0,19);},
    base64Decode:s=>Array.from(Buffer.from(s,'base64')),base64Encode:s=>Buffer.from(s).toString('base64'),newBlob:()=>({})
  },
  Session:{getScriptTimeZone:()=> 'Asia/Tehran'},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>s})},
  DriveApp:{getFileById:()=>({getSize:()=>1,getBlob:()=>({getBytes:()=>[0]})}),getFoldersByName:()=>({hasNext:()=>true,next:()=>({createFile:()=>({getUrl:()=> 'https://example.invalid/private',getId:()=> 'private-file'})})})}
});
vm.runInContext(source,context);
const run=code=>vm.runInContext(code,context);
const headers=run('HEADERS');
for(const [name,h]of Object.entries(headers))store[name]=new Sheet(name,h);
store.Managers.appendRow([1,'Senior','admin',run("sha256_('test-password-long')"),'','senior',true,'']);
store.Managers.appendRow([2,'Manager','manager',run("sha256_('manager-password')"),'1','manager',true,'']);
store.Schools.appendRow([1,'School 1','S1',true,'']);store.Schools.appendRow([2,'School 2','S2',true,'']);
store.Students.appendRow([1,'Student 1','اول','09120000000','0012345678','1','67','3','0012345678',true,'']);
store.Students.appendRow([2,'Student 2','اول','09120000001','0012345679','2','67','4','0012345679',true,'']);
const senior=run("login_({username:'admin',password:'test-password-long'})").token;
const manager=run("login_({username:'manager',password:'manager-password'})").token;
context.senior=senior;context.manager=manager;
let passed=0;
function test(name,f){f();passed++;console.log('PASS '+name);}
const call=(fn,b)=>{context.input=b;return run(`${fn}(input)`);};
const post=b=>JSON.parse(call('doPost',{postData:{contents:JSON.stringify(b)}}));

if(process.env.NO_BATCH_CACHE==='1')run('OUTBOX_BATCH_CACHE_=false');
const post2=b=>JSON.parse(call('doPost',{postData:{contents:JSON.stringify(b)}}));
const items=[];let rid=0;const id=()=>'req-'+(++rid);
for(let i=0;i<12;i++)items.push({action:'expense_add',request_id:id(),school_id:1,category:'قبض آب',amount:1000+i,date:'2026-10-15',tracking_code:'T'+i,payment_source:'bank'});
for(let i=0;i<4;i++)items.push({action:'tuition_add',request_id:id(),school_id:1,student_id:1,type:'payment',payment_method:'پول نقد',amount:500+i,date:'2026-10-15'});
const cheque=(sayad)=>({action:'tuition_add',request_id:id(),school_id:1,student_id:1,type:'payment',payment_method:'چک',amount:700,date:'2026-10-15',sayad_id:sayad,due_date:'2026-12-01',in_favor_school:'true'});
items.push(cheque('1111222233334444'),cheque('5555666677778888'),cheque('1111222233334444'));
global.__reads={};
const res=post2({action:'outbox_batch',token:senior,items});
assert.equal(res.success,true);assert.equal(res.results.length,items.length);
const ok=res.results.filter(r=>r.success).length;
const ids=n=>store[n].cells.slice(1).filter(r=>r[0]!==''&&r[0]!==undefined).map(r=>Number(r[0]));
const uniq=a=>new Set(a).size===a.length;
const summary={ok,failed:res.results.length-ok,failedMsgs:res.results.filter(r=>!r.success).map(r=>r.error),
  Expenses:ids('Expenses'),Tuition:ids('Tuition'),Transactions:ids('Transactions'),Cheques:ids('Cheques'),ActivityLogs:ids('ActivityLogs').length};
for(const n of ['Expenses','Tuition','Transactions','Cheques'])assert.ok(uniq(summary[n]),n+' ids must be unique: '+summary[n]);
assert.equal(new Set(ids('ActivityLogs')).size,ids('ActivityLogs').length,'ActivityLogs ids unique');
const reads=Object.entries(global.__reads).filter(([,v])=>v>0).sort();
summary.reads=Object.fromEntries(reads);summary.totalReads=reads.reduce((a,[,v])=>a+v,0);

// Second batch: edits, deletes and approvals must behave identically with and without the cache.
const items2=[
 {action:'expense_update',request_id:id(),id:3,amount:3333,tracking_code:'T2x'},
 {action:'expense_update',request_id:id(),id:3,amount:4444,tracking_code:'T2y'},
 {action:'tuition_update',request_id:id(),id:1,amount:555,tracking_code:'',payment_method:'پول نقد'},
 {action:'expense_delete',request_id:id(),id:4},
 {action:'expense_delete',request_id:id(),id:4},
 {action:'transaction_review',request_id:id(),source_type:'expense',source_id:5,status:'rejected',rejection_reason:'x'},
 {action:'transaction_review',request_id:id(),source_type:'tuition',source_id:2,status:'approved'},
 {action:'expense_add',request_id:id(),school_id:1,category:'قبض آب',amount:9999,date:'2026-10-16',tracking_code:'TZ',payment_source:'bank'}
];
const res2=post2({action:'outbox_batch',token:senior,items:items2});
assert.equal(res2.success,true);assert.equal(res2.results.length,items2.length);
const snap=(n,cols)=>{const h=store[n].cells[0];return store[n].cells.slice(1).filter(r=>r[0]!==''&&r[0]!==undefined).map(r=>cols.map(c=>String(r[h.indexOf(c)]??'')).join('|'));};
summary.batch2=res2.results.map(r=>r.success?'ok':String(r.error).slice(0,40));
summary.snapExpenses=snap('Expenses',['id','amount','tracking_code','review_status','approved','voided']);
summary.snapTuition=snap('Tuition',['id','amount','review_status','approved','voided']);
summary.snapTx=snap('Transactions',['id','kind','amount','review_status','approved','voided']);
summary.reads2=global.__reads;

// Third batch: editing a manager expense's school + amount and approving in the same batch succeeds,
// and an invalid expense_update must NEVER be trapped in Requests with needs_review=true.
const editApproveReqId1=id(),editApproveReqId2=id(),badEditReqId=id();
const res3=post2({action:'outbox_batch',token:senior,items:[
  {action:'expense_update',request_id:editApproveReqId1,id:6,school_id:2,amount:6666},
  {action:'transaction_review',request_id:editApproveReqId2,source_type:'expense',source_id:6,status:'approved'},
  {action:'expense_update',request_id:badEditReqId,id:6,amount:0}
]});
assert.equal(res3.success,true);
assert.equal(res3.results[0].success,true,'expense_update school+amount succeeds without resending tracking_code');
assert.equal(res3.results[1].success,true,'immediate transaction_review approved succeeds after expense_update');
assert.equal(res3.results[2].success,false,'amount=0 fails validation');
assert.notEqual(res3.results[2].needs_review,true,'idempotent expense_update failure must never set needs_review');
const expHeaders=store.Expenses.cells[0];
const exp6=store.Expenses.cells.slice(1).find(r=>Number(r[0])===6);
assert.equal(Number(exp6[expHeaders.indexOf('school_id')]),2,'school_id updated on Expenses row');
assert.equal(Number(exp6[expHeaders.indexOf('amount')]),6666,'amount updated on Expenses row');
assert.equal(String(exp6[expHeaders.indexOf('review_status')]),'approved','review_status approved on Expenses row');
const resRetryBad=post2({action:'outbox_batch',token:senior,items:[{action:'expense_update',request_id:badEditReqId,id:6,amount:7777}]});
assert.equal(resRetryBad.results[0].success,true,'retried expense_update with same request_id is not blocked by REVIEW trap');

// Fourth batch: unified outbox_batch handles students, categories, messages, bank_annotation, sms_log_add together.
const resMixed=post2({action:'outbox_batch',token:senior,items:[
  {action:'student_add',request_id:id(),school_id:1,name:'دانش‌آموز تستی یکپارچه',grade:'اول',national_id:'1111111111',phone:'09121111111'},
  {action:'category_add',request_id:id(),name:'دسته تستی یکپارچه'},
  {action:'message_add',request_id:id(),message:'پیام تستی یکپارچه'},
  {action:'bank_annotation',request_id:id(),school_id:1,date:'2026-10-15',amount:50000,tracking_code:'ANN1',bank_account:'1234',purpose:'تخصیص تستی'},
  {action:'sms_log_add',request_id:id(),id:'sms-unified-1',school_id:1,phone:'09121111111',message:'تست',status:'sent'},
]});
assert.equal(resMixed.success,true);
assert.equal(resMixed.results.length,5);
assert.ok(resMixed.results.every(r=>r.success),'all mixed unified batch actions succeed: '+JSON.stringify(resMixed.results));
assert.ok(store.BankAnnotations.cells.length>=2,'bank_annotation flushed inside unified outbox_batch');

console.log(JSON.stringify(summary));

// A batch of adds must read the big sheets once, not once per item.
{
  const items=[];
  for(let k=0;k<12;k++){
    const id=900+k;
    store.Bank.appendRow([id,'2026-04-01',1,1000+k,'کارمزد','',  'ACC','', '','false','false']);
    store.BankDetails.appendRow([id,'','','','withdrawal',500000+k,'','',1000+k,'','10:00:'+(10+k),'']);
    items.push({action:'expense_add',request_id:'speed-'+k,school_id:1,category:'کارمزد بانک',amount:1000+k,date:'2026-04-01',tracking_code:'کارمزد بانکی',bank_transaction_id:id});
  }
  global.__reads={};
  const before=store.Expenses.getLastRow();
  const res=post2({action:'outbox_batch',token:senior,items});
  console.log('sheet reads for 12 adds',JSON.stringify(global.__reads));
  assert.equal(res.results.filter(r=>r.success).length,12,JSON.stringify(res.results[0]));
  assert.equal(store.Expenses.getLastRow()-before,12);
  assert.equal(new Set(res.results.map(r=>r.id)).size,12);
  assert.ok((global.__reads.Transactions||0)<=2,'Transactions re-read per item');
  assert.ok((global.__reads.Expenses||0)<=2,'Expenses re-read per item');
  console.log('PASS batch adds read big sheets once');
}

// Reading the big sheets can take most of a minute on the real spreadsheet. That one-off cost falls on the first item;
// it must not use up the time budget and leave one item per request.
{
  const items=[];
  for(let k=0;k<5;k++)items.push({action:'expense_add',request_id:'slow-'+k,school_id:1,category:'سایر',amount:800+k,date:'2026-04-03',tracking_code:'S'+k,payment_source:'پول نقد'});
  const realNow=Date.now,bank=store.Expenses,original=bank.getRange;let offset=0,slowed=false;
  Date.now=()=>realNow()+offset;
  bank.getRange=function(...args){if(!slowed){slowed=true;offset+=50000;}return original.apply(this,args);};
  try{
    const res=post2({action:'outbox_batch',token:senior,items});
    assert.equal(res.results.filter(r=>r.success).length,5,'a slow first item must not end the batch');
  }finally{Date.now=realNow;bank.getRange=original;}
  console.log('PASS slow first read does not limit a batch to one item');
}

// Adds are written to each sheet in one go; if that write fails nothing is reported or remembered as saved.
{
  const mk=(tag,n,first)=>{const items=[];for(let k=0;k<n;k++){const id=first+k;
    store.Bank.appendRow([id,'2026-04-05',1,2000+k,'کارمزد','','ACC','','','false','false']);
    store.BankDetails.appendRow([id,'','','','withdrawal',700000+k,'','',2000+k,'','11:00:'+(10+k),'']);
    items.push({action:'expense_add',request_id:tag+k,school_id:1,category:'کارمزد بانک',amount:2000+k,date:'2026-04-05',tracking_code:'کارمزد بانکی',bank_transaction_id:id});}
    return items;};
  const col=(s,name)=>store[s].cells[0].indexOf(name);
  const linked=ids=>store.Bank.cells.filter(r=>ids.includes(r[0])&&String(r[col('Bank','matched')])==='true').length;
  const count=s=>store[s].cells.filter((r,i)=>i>0&&r&&r[0]!==''&&r[0]!==undefined).length;

  let appends=0;const sheets=[store.Expenses,store.Transactions];
  sheets.forEach(sh=>{sh.appendRow=function(row){appends++;return Object.getPrototypeOf(this).appendRow.call(this,row);};});
  const before=[count('Expenses'),count('Transactions'),count('Requests')];
  const items=mk('bulk-',100,2000);
  const res=post2({action:'outbox_batch',token:senior,items});
  assert.equal(res.results.filter(r=>r.success).length,100,JSON.stringify(res.results.find(r=>!r.success)));
  assert.equal(appends,0,'no row-by-row appends');
  assert.equal(count('Expenses')-before[0],100);assert.equal(count('Transactions')-before[1],100);assert.equal(count('Requests')-before[2],100);
  assert.equal(new Set(store.Transactions.cells.slice(1).map(r=>r[0])).size,count('Transactions'),'unique ledger ids');
  assert.equal(linked(items.map(i=>i.bank_transaction_id)),100);
  console.log('PASS 100 adds written in one go');

  const failItems=mk('fail-',5,3000),ids=failItems.map(i=>i.bank_transaction_id);
  const snap=[count('Expenses'),count('Transactions'),count('Requests')];
  const t=store.Transactions,original=t.getRange;
  t.getRange=function(r,c,n=1,m=1){const range=original.call(this,r,c,n,m);if(n===5&&c===1)range.setValues=v=>{if(v.some(x=>x.some(y=>y!=='')))throw Error('Injected bulk failure');for(let i=0;i<n;i++)this.cells[r-1+i]=Array(m).fill('');return range;};return range;};
  const bad=post2({action:'outbox_batch',token:senior,items:failItems});
  t.getRange=original;
  assert.ok(bad.results.every(r=>!r.success&&r.retry),JSON.stringify(bad.results));
  assert.equal(count('Expenses'),snap[0]);assert.equal(count('Transactions'),snap[1]);assert.equal(count('Requests'),snap[2]);
  assert.equal(linked(ids),0,'bank rows stay unlinked');
  const again=post2({action:'outbox_batch',token:senior,items:failItems});
  assert.equal(again.results.filter(r=>r.success).length,5,JSON.stringify(again.results[0]));
  assert.equal(count('Expenses')-snap[0],5);assert.equal(linked(ids),5);
  console.log('PASS failed bulk write saves nothing and can be resent');
}
