/* Node-only, in-memory Apps Script mocks. Never connects to Google or live data. */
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
/* bank_match must find the app transaction by tracking/reference code + amount when the queued id does not resolve,
 * and must not require a school (card-to-card statement rows have none). */
const run=code=>vm.runInContext(code,context);
const H=run('HEADERS');
for(const [name,h]of Object.entries(H))store[name]=new Sheet(name,h);
const rowOf=(name,obj)=>H[name].map(h=>obj[h]===undefined?'':obj[h]);
store.Managers.appendRow([1,'Senior','admin',run("sha256_('test-password-long')"),'','senior',true,'']);
store.Schools.appendRow([6,'School 6','S6',true,'']);store.Schools.appendRow([1,'School 1','S1',true,'']);
const senior=run("login_({username:'admin',password:'test-password-long'})").token;
const D='2026-11-03';
const bank=o=>store.Bank.appendRow(rowOf('Bank',{date:D,matched:false,approved:false,...o}));
const tx=o=>store.Transactions.appendRow(rowOf('Transactions',{date:D,kind:'payment',payment_source:'کارت به کارت',reconciled:false,approved:true,...o}));
// 1) real case from the sheet: already linked on the server, Persian-digit code, wrong source_id from the phone
bank({id:330,school_id:'6',amount:20000000,tracking_code:'616667',matched_transaction_id:628,matched:true});
tx({id:628,school_id:'6',amount:20000000,tracking_code:'۶۱۶۶۶۷',source_id:618,payment_source:'کارت خوان',reconciled:true});
// 2) bank row WITHOUT school, not linked yet, phone sent an id that does not exist
bank({id:331,school_id:'',amount:5000000,tracking_code:'777888'});
tx({id:629,school_id:'1',amount:5000000,tracking_code:'777888',source_id:700});
// 3) ambiguous: two equal transactions
bank({id:332,school_id:'',amount:3000000,tracking_code:'555111'});
tx({id:630,school_id:'1',amount:3000000,tracking_code:'555111',source_id:710});
tx({id:631,school_id:'1',amount:3000000,tracking_code:'555111',source_id:711});
// 4) same code, different amount
bank({id:333,school_id:'',amount:4000000,tracking_code:'999222'});
tx({id:632,school_id:'1',amount:4100000,tracking_code:'999222',source_id:720});
const post=b=>JSON.parse(vm.runInContext('doPost(input)',Object.assign(context,{input:{postData:{contents:JSON.stringify(b)}}})));
const m=(o)=>post({action:'bank_match',token:senior,source_type:'tuition',date:D,...o});
const bankRow=id=>run(`findRow_('Bank',${id}).obj`);
const txRow=id=>run(`findRow_('Transactions',${id}).obj`);
const out={};
out.linkedWrongId=m({tracking_code:'616667',amount:20000000,source_id:99999,school_id:''});
out.noSchoolWrongId=m({tracking_code:'777888',amount:5000000,source_id:99998,school_id:''});
out.ambiguous=m({tracking_code:'555111',amount:3000000,source_id:99997,school_id:''});
out.amountMismatch=m({tracking_code:'999222',amount:4000000,source_id:99996,school_id:''});
const b2=bankRow(331),t2=txRow(629);
const batch=post({action:'bank_batch',token:senior,items:[{action:'bank_match',tracking_code:'616667',amount:20000000,date:D,source_type:'tuition',source_id:99999,school_id:''}]});
const summary={
  linkedWrongId:out.linkedWrongId.success===true, noSchoolWrongId:out.noSchoolWrongId.success===true,
  bank331Matched:String(b2.matched_transaction_id)==='629'&&String(b2.matched)==='true', bank331SchoolFilled:String(b2.school_id)==='1', tx629Reconciled:String(t2.reconciled)==='true',
  bank330Unchanged:String(bankRow(330).matched_transaction_id)==='628',
  ambiguousRejected:out.ambiguous.success===false, amountMismatchRejected:out.amountMismatch.success===false,
  insideBatch:batch.success===true&&batch.results[0].success===true
};
console.log(JSON.stringify(summary));
if(process.env.EXPECT==='fixed'){for(const [k,v] of Object.entries(summary))assert.equal(v,true,k);console.log('OK: all bank_match fallback checks pass');}
