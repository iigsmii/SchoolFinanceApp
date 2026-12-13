/* Node-only, in-memory Apps Script mocks. Never connects to Google or live data.
 * Replays a large bank_batch (bank_match + bank_annotation items) against the in-memory sheets and asserts the result.
 * Self-contained: no environment variables are required. Optional knobs for benchmarking only:
 *   GS=<path to .gs>  N=<bank rows>  CHUNK=<items per request>  OUT=<file to dump the sheets as JSON>  LABEL=<tag> */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const path=require('path');
const source=fs.readFileSync(process.env.GS||path.join(__dirname,'..','SchoolFinanceApp_GoogleAppsScript_FINAL.gs'),'utf8');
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
      getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>sh.cells[r-1+i]?.[c-1+j]??'')),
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
const H=run('HEADERS');
for(const [name,h]of Object.entries(H))store[name]=new Sheet(name,h);
const calls={appendRow:0,setValue:0,setValues:0,getValues:0};
const SP=Sheet.prototype,origAppend=SP.appendRow,origRange=SP.getRange;
SP.appendRow=function(r){calls.appendRow++;return origAppend.call(this,r);};
SP.getRange=function(...a){const g=origRange.apply(this,a);return{...g,getValues:()=>{calls.getValues++;return g.getValues();},getDisplayValues:()=>{calls.getValues++;return g.getDisplayValues();},setValues:v=>{calls.setValues++;return g.setValues(v);},setValue:v=>{calls.setValue++;return g.setValue(v);}};};
const rowOf=(name,obj)=>H[name].map(h=>obj[h]===undefined?'':obj[h]);
store.Managers.appendRow([1,'Senior','admin',run("sha256_('test-password-long')"),'','senior',true,'']);
store.Managers.appendRow([2,'Manager','manager',run("sha256_('manager-password')"),'1','manager',true,'']);
store.Schools.appendRow([1,'School 1','S1',true,'']);store.Schools.appendRow([2,'School 2','S2',true,'']);
store.Students.appendRow([1,'Student 1','اول','09120000000','0012345678','1','67','3','0012345678',true,'']);
const senior=run("login_({username:'admin',password:'test-password-long'})").token;
context.senior=senior;
const N=Number(process.env.N||1431),CHUNK=Number(process.env.CHUNK||100);
const D='2026-10-15';
for(let i=1;i<=N+1;i++){
  const amount=1000000+(i%40)*1000, trk=String(700000000+i), cheque=i===N+1;
  store.Bank.appendRow(rowOf('Bank',{id:i,date:D,school_id:i%3===0?'':'1',amount,description:'',tracking_code:trk,bank_account:'',created_at:'',matched_transaction_id:'',matched:false,approved:false}));
  if(i%5===0)store.BankDetails.appendRow(rowOf('BankDetails',{bank_id:i,reference_number:'90000'+String(i).padStart(8,'0')}));
  store.Transactions.appendRow(rowOf('Transactions',{id:i,date:D,school_id:'1',kind:'payment',amount,tracking_code:trk,created_by:2,reconciled:false,approved:false,source_id:5000+i,payment_source:cheque?'چک':'کارت به کارت'}));
}
store.Cheques.appendRow(rowOf('Cheques',{id:1,date:D,student_id:1,school_id:'1',amount:1000000+((N+1)%40)*1000,sayad_id:'',tuition_id:5000+N+1,collection_status:'cleared'}));
for(let i=301;i<=310;i++)store.BankAnnotations.appendRow(rowOf('BankAnnotations',{id:'pre-'+i,school_id:'1',date:D,amount:1000,tracking_code:'A'+i,bank_account:'',student_id:1,student_name:'old',purpose:'old',manager_id:1,updated_at:'x',direction:'in',balance:'',card_number:''}));
const items=[];
for(let i=1;i<=N+1;i++){
  const amount=1000000+(i%40)*1000;
  items.push({action:'bank_match',tracking_code:i%5===0?'90000'+String(i).padStart(8,'0'):String(700000000+i),amount,date:D,school_id:'1',source_type:'payment',source_id:5000+i});
  if(i<=310)items.push({action:'bank_annotation',school_id:'1',date:D,amount:1000,tracking_code:'A'+i,student_id:1,student_name:'S'+i,purpose:'p'+i,direction:'in'});
  if(i<=20)items.push({action:'bank_annotation',school_id:'1',date:D,amount:1000,tracking_code:'A'+i,student_id:1,student_name:'again'+i,purpose:'q'+i,direction:'out'});
  if(i===7)items.push({action:'bank_match',tracking_code:String(700000007),amount:1000000+7000,date:D,school_id:'1',source_type:'payment',source_id:5007});
  if(i===8)items.push({action:'bank_match',tracking_code:String(700000008),amount:1,date:D,school_id:'1',source_type:'payment',source_id:5008});
  if(i===9)items.push({action:'bank_annotation',school_id:'1',date:D,amount:1000,tracking_code:'BAD',student_id:99});
  if(i===10)items.push({action:'bank_match',tracking_code:String(700000010),amount:1000000+10000,date:D,school_id:'1',source_type:'payment',source_id:5011});
}
const post=b=>JSON.parse(vm.runInContext('doPost(input)',Object.assign(context,{input:{postData:{contents:JSON.stringify(b)}}})));
for(const k in calls)calls[k]=0;
const results=[];const t0=Date.now();let requests=0;
for(let s=0;s<items.length;s+=CHUNK){const r=post({action:'bank_batch',token:senior,items:items.slice(s,s+CHUNK)});requests++;results.push(r.success===false?{requestError:r.message||r.error}:r.results);}
const ms=Date.now()-t0;
const mask=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(v)?'<ts>':(typeof v==='string'&&/^00000000-0000-4000-8000-/.test(v)?'<uuid>':v);
const dump={};for(const n of ['Bank','Transactions','BankAnnotations','Cheques'])dump[n]=store[n].cells.slice(0,store[n].getLastRow()).map(r=>r.map(mask));
const flat=results.flat();
const summary={requests,ok:flat.filter(x=>x.success).length,failed:flat.filter(x=>!x.success&&!x.retry).map(x=>x.error),retry:flat.filter(x=>x.retry).length};
if(process.env.OUT)fs.writeFileSync(process.env.OUT,JSON.stringify({summary,results,dump}));
console.log(JSON.stringify({label:process.env.LABEL||'bank_batch',N,CHUNK,ms,summary:{...summary,failed:[...new Set(summary.failed)]},calls}));

// ---- assertions (expectations below assume the default N/CHUNK shape of the fixture) ----
const col=(table,name)=>dump[table][0].indexOf(name);
// 1) Exactly the three deliberately bad items fail, each with its own business error; nothing is left to retry.
assert.equal(summary.retry,0);
assert.equal(summary.failed.length,3);
assert.ok(summary.failed.some(m=>m.includes('در شیت «Bank» یافت نشد')),'unknown bank line (amount 1) must be rejected');
assert.ok(summary.failed.some(m=>m.includes('دانش‌آموز انتخاب‌شده یافت نشد')),'annotation for an unknown student must be rejected');
assert.ok(summary.failed.some(m=>m.includes('برابر نیست')),'amount mismatch must be rejected');
assert.equal(flat.length,summary.ok+3);
// 2) Every bank line is linked to the ledger row with the same id (including the cheque line, whose cheque is cleared) and nothing else.
const bm=col('Bank','matched'),bl=col('Bank','matched_transaction_id');
assert.equal(dump.Bank.length,N+2);
for(let r=1;r<dump.Bank.length;r++){const row=dump.Bank[r];assert.equal(row[bm],true,'bank '+row[0]+' matched');assert.equal(String(row[bl]),String(row[0]),'bank '+row[0]+' linked to its own ledger row');}
const tr=col('Transactions','reconciled'),tb=col('Transactions','bank_transaction_id');
for(let r=1;r<dump.Transactions.length;r++){const row=dump.Transactions[r];assert.equal(row[tr],true,'tx '+row[0]+' reconciled');assert.equal(String(row[tb]),String(row[0]));}
assert.equal(dump.Cheques[1][col('Cheques','bank_reconciled')],true);
assert.equal(dump.Cheques[1][col('Cheques','bank_status')],'paid');
// 3) Annotations are upserted by tracking code: 10 pre-existing rows + 300 new ones, and the 20 repeats update in place.
assert.equal(dump.BankAnnotations.length,1+310);
const at=col('BankAnnotations','tracking_code'),an=col('BankAnnotations','student_name'),ad=col('BankAnnotations','direction');
const ann=code=>dump.BankAnnotations.slice(1).filter(r=>r[at]===code);
assert.equal(ann('A1').length,1);assert.equal(ann('A1')[0][an],'again1');assert.equal(ann('A1')[0][ad],'out');
assert.equal(ann('A305')[0][an],'S305');assert.equal(ann('A305')[0][ad],'in');
// 4) Batched: sheet writes must stay bulk (no per-item appendRow/setValue), reads bounded. Generous guard against N+1 regressions.
assert.ok(calls.appendRow<=100,'appendRow calls: '+calls.appendRow);
assert.equal(calls.setValue,0);
assert.ok(calls.setValues<=400,'setValues calls: '+calls.setValues);
assert.ok(calls.getValues<=2000,'getValues calls: '+calls.getValues);
console.log('bank_batch tests passed');
