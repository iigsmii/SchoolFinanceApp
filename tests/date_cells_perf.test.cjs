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
/* Reading sheets that contain Date cells must not call the Spreadsheet service once per cell. */
const run=code=>vm.runInContext(code,context);
const H=run('HEADERS');
for(const [name,h]of Object.entries(H))store[name]=new Sheet(name,h);
const calls={openById:0,tz:0};
const origOpen=context.SpreadsheetApp.openById;
context.SpreadsheetApp.openById=id=>{calls.openById++;const ss=origOpen(id);ss.getSpreadsheetTimeZone=()=>{calls.tz++;return 'Asia/Tehran';};return ss;};
store.Managers.appendRow([1,'Senior','admin',run("sha256_('test-password-long')"),'','senior',true,'']);
store.Schools.appendRow([1,'School 1','S1',true,'']);
const senior=run("login_({username:'admin',password:'test-password-long'})").token;
const rowOf=(name,obj)=>H[name].map(h=>obj[h]===undefined?'':obj[h]);
const N=Number(process.env.N||3425);
for(let i=1;i<=N;i++){
  const d=new Date(Date.UTC(2026,10,3)+i*3600e3);
  store.Bank.appendRow(rowOf('Bank',{id:i,date:d,school_id:'1',amount:1000000+i,tracking_code:String(500000+i),created_at:d,matched:false,approved:false}));
  store.BankDetails.appendRow(rowOf('BankDetails',{bank_id:i,direction:'deposit',transaction_time:d,settlement_date:d}));
}
const post=b=>JSON.parse(vm.runInContext('doPost(input)',Object.assign(context,{input:{postData:{contents:JSON.stringify(b)}}})));
for(const k in calls)calls[k]=0;
const t0=Date.now();const r=post({action:'bank',token:senior});const ms=Date.now()-t0;
const sample=r.data&&r.data[5];
console.log(JSON.stringify({ok:r.success,rows:(r.data||[]).length,ms,openById:calls.openById,getSpreadsheetTimeZone:calls.tz,sample:sample&&{date:sample.date,created_at:sample.created_at,transaction_time:sample.transaction_time,settlement_date:sample.settlement_date}}));
if(process.env.EXPECT==='fixed')assert.ok(calls.openById<=30&&calls.tz<=30,'too many Spreadsheet service calls: '+calls.openById+'/'+calls.tz);
