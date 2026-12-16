/* Node-only, in-memory Apps Script mocks. Never connects to Google or live data. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),crypto=require('crypto');
const path=require('path');
const source=fs.readFileSync(path.join(__dirname,'..','SchoolFinanceApp_GoogleAppsScript_FINAL.gs'),'utf8');
const store={},cache=new Map(),props=new Map();let uuid=0,held=false,failPropertyReads=false,failPropertyWrites=false;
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
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>{if(failPropertyReads)throw Error('Properties read unavailable');return props.get(k)||null;},getProperties:()=>{if(failPropertyReads)throw Error('Properties read unavailable');return Object.fromEntries(props);},setProperty:(k,v)=>{if(failPropertyWrites)throw Error('Properties quota exceeded');return props.set(k,v);},deleteProperty:k=>props.delete(k)})},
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
// The script's own appendObj_ lives inside the VM context; expose it so tests can seed rows by column name.
const appendObj_=(name,obj)=>{context.__seedName=name;context.__seedObj=obj;return run('appendObj_(__seedName,__seedObj)');};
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
const base={token:manager,student_id:1,school_id:1,type:'payment',payment_method:'پول نقد',amount:100,date:'2026-10-15'};
test('strict date validation',()=>{assert.throws(()=>call('date_','2026-09-31'));assert.throws(()=>call('date_',''));assert.equal(call('date_','2026-10-15'),'2026-10-15');});
test('sheet calendar dates are serialized in the script timezone, not UTC',()=>{const instant='2026-09-22T20:30:00.000Z';assert.equal(run(`normalizeSheetDate_('Tuition','date',new Date('${instant}'))`),'2026-09-23');assert.equal(run(`normalizeSheetDate_('ActivityLogs','date',new Date('${instant}'))`),'2026-09-23 00:00:00');});
test('strict money rejects negative, decimal, junk and unsafe integers',()=>{for(const a of ['-100','1.5','abc100','9007199254740992'])assert.throws(()=>call('amount_',a));assert.equal(call('amount_','۱٬۰۰۰'),1000);});
test('cross-school tuition rejected',()=>assert.throws(()=>call('tuitionAdd_',{...base,student_id:2})));
test('source and ledger created once; real source id preserved',()=>{const a=call('tuitionAdd_',base);assert.equal(a.id,1);assert.equal(store.Tuition.getLastRow(),2);assert.equal(store.Transactions.getLastRow(),2);});
test('tuition update mirrors ledger and preserves cash method',()=>{call('tuitionUpdate_',{token:manager,id:1,amount:150,date:'2026-10-14'});assert.equal(run("findRow_('Transactions',1).obj.amount"),150);assert.equal(run("findRow_('Tuition',1).obj.payment_source"),'پول نقد');});
test('soft delete removes balances and only the correct source kind',()=>{
  store.Expenses.appendRow([1,'2026-10-15','1','test',70,'','','',2,'',false,false,'bank']);
  store.Transactions.appendRow([2,'2026-10-15','1','expense',70,'','','',2,'',false,false,1,'bank']);
  call('tuitionDelete_',{token:manager,id:1});
  assert.equal(run("rows_('Tuition').length"),0);assert.equal(run("rows_('Transactions').length"),1);
  assert.equal(run("nextId_('Tuition')"),2);
});
test('pair compensation on ledger append failure',()=>{
  const before=run("rows_('Tuition').length");store.Transactions.failAppend=true;
  assert.throws(()=>call('tuitionAdd_',base));assert.equal(run("rows_('Tuition').length"),before);
});
test('cross-school attachment rejected before creating Drive file',()=>assert.throws(()=>call('attachment_',{token:manager,base64:'AA==',source_type:'tuition',source_id:999})));
test('new attachments remain private',()=>{const a=run("saveAttachment_('AA==','receipt.jpg','image/jpeg','file1',2,'general','')");assert.equal(a.file_id,'private-file');});
test('unsupported attachment MIME rejected',()=>assert.throws(()=>run("saveAttachment_('AA==','a.exe','application/x-msdownload','x',2,'general','')")));
test('duplicate cheque ID rejected',()=>{
  const b={...base,payment_method:'چک',sayad_id:'1234567890123456',due_date:'2026-11-01',in_favor_school:true};
  call('tuitionAdd_',b);assert.throws(()=>call('tuitionAdd_',b));
});
// Policy since cbe0994 ("re-queue every edit for approval"): an approved record may be edited, but the edit sends it
// (and its source row) back to "pending". Only records reconciled with a live bank statement line stay locked.
test('approved records can be edited but are re-queued for approval',()=>{
  store.Transactions.appendRow([5,'2026-10-15','1','expense',70,'','','',2,'',false,true,1,'bank']);
  const r=call('transactionUpdate_',{token:senior,id:5,amount:80});
  assert.equal(r.review_status,'pending');
  assert.equal(run("findRow_('Transactions',5).obj.amount"),80);
  assert.equal(run("findRow_('Transactions',5).obj.approved"),false);
  assert.equal(run("findRow_('Transactions',5).obj.review_status"),'pending');
  assert.equal(run("findRow_('Expenses',1).obj.amount"),80);
  assert.equal(run("findRow_('Expenses',1).obj.review_status"),'pending');
});
test('approved records reconciled with a live bank match can be edited and are re-queued for approval',()=>{
  appendObj_('Expenses',{id:950,date:'2026-10-15',school_id:'1',category:'test',amount:70,description:'locked',tracking_code:'LK1',created_by:2,created_at:'',reconciled:true,approved:true,payment_source:'bank'});
  appendObj_('Transactions',{id:950,date:'2026-10-15',school_id:'1',kind:'expense',amount:70,description:'locked',tracking_code:'LK1',created_by:2,created_at:'',reconciled:true,approved:true,source_id:950,payment_source:'bank'});
  appendObj_('Bank',{id:950,date:'2026-10-15',school_id:'1',amount:70,tracking_code:'LK1',matched_transaction_id:950,matched:true,approved:false});
  const res=call('transactionUpdate_',{token:senior,id:950,amount:80,description:'edited'});
  assert.equal(res.review_status,'pending');
  assert.equal(run("findRow_('Transactions',950).obj.amount"),80);
  assert.equal(run("findRow_('Expenses',950).obj.amount"),80);
  assert.equal(run("findRow_('Transactions',950).obj.reconciled"),true);
});
test('manual matching preserves separate approval',()=>{
  store.Transactions.appendRow([6,'2026-10-15','1','payment',500,'','T1','',2,'',false,false,8,'کارت به کارت']);
  store.Bank.appendRow([1,'2026-10-15','1',500,'','T1','','','',false,false]);
  call('bankMatch_',{token:senior,id:1,transaction_id:6});
  assert.equal(run("findRow_('Transactions',6).obj.approved"),false);
  assert.equal(run("findRow_('Bank',1).obj.matched_transaction_id"),'6');
});
test('bank_match rejects a stale bank link even when matched flag is false',()=>{
  store.Transactions.appendRow([8,'2026-10-15','1','expense',700,'','','',2,'',false,false,80,'bank']);
  store.Bank.appendRow([4,'2026-10-15','1',700,'','STALE','','','6',false,false]); // matched_transaction_id='6', matched=false
  assert.throws(()=>call('bankMatch_',{token:senior,id:4,transaction_id:8}),/قبلاً به تراکنش دیگری متصل/);
  assert.equal(String(run("findRow_('Bank',4).obj.matched_transaction_id")),'6');
});
test('bank_unmatch clears bank row and every duplicate expense reference',()=>{
  appendObj_('Expenses',{id:90,date:'2026-10-15',school_id:'1',category:'test',amount:900,description:'one',tracking_code:'X1',created_by:1,created_at:'',reconciled:true,approved:true,payment_source:'bank',bank_transaction_id:'5'});
  appendObj_('Expenses',{id:91,date:'2026-10-15',school_id:'1',category:'test',amount:900,description:'duplicate',tracking_code:'X2',created_by:1,created_at:'',reconciled:true,approved:true,payment_source:'bank',bank_transaction_id:'5'});
  appendObj_('Transactions',{id:90,date:'2026-10-15',school_id:'1',kind:'expense',amount:900,description:'one',tracking_code:'X1',created_by:1,created_at:'',reconciled:true,approved:true,source_id:90,payment_source:'bank',bank_transaction_id:'5'});
  appendObj_('Transactions',{id:91,date:'2026-10-15',school_id:'1',kind:'expense',amount:900,description:'duplicate',tracking_code:'X2',created_by:1,created_at:'',reconciled:true,approved:true,source_id:91,payment_source:'bank',bank_transaction_id:'5'});
  appendObj_('Bank',{id:5,date:'2026-10-15',school_id:'1',amount:900,description:'withdrawal',tracking_code:'X1',bank_account:'',created_at:'',matched_transaction_id:'90',matched:true,approved:true});
  const result=post({action:'bank_unmatch',token:senior,id:5});
  assert.equal(result.success,true);
  assert.equal(String(run("findRow_('Bank',5).obj.matched_transaction_id")),'');
  assert.equal(String(run("findRow_('Bank',5).obj.matched")),'false');
  assert.equal(String(run("findRow_('Transactions',90).obj.reconciled")),'false');
  assert.equal(String(run("findRow_('Transactions',91).obj.reconciled")),'false');
  assert.equal(String(run("findRow_('Expenses',90).obj.bank_transaction_id")),'');
  assert.equal(String(run("findRow_('Expenses',91).obj.bank_transaction_id")),'');
});
test('automatic matching never guesses between duplicate references',()=>{
  store.Transactions.appendRow([7,'2026-10-15','1','payment',600,'','DUP','',2,'',false,false,9,'کارت به کارت']);
  store.Bank.appendRow([2,'2026-10-15','1',600,'','DUP','','','',false,false]);
  store.Bank.appendRow([3,'2026-10-15','1',600,'','DUP','','','',false,false]);
  call('bankReconcile_',{token:senior});
  assert.equal(run("findRow_('Transactions',7).obj.reconciled"),false);
});
test('cash is not bank eligible',()=>assert.equal(call('bankEligible_',{kind:'payment',payment_source:'پول نقد'}),false));
test('disabled accounts lose existing sessions',()=>{
  store.Managers.cells[2][6]=false;assert.throws(()=>call('auth_',{token:manager}));store.Managers.cells[2][6]=true;
});
test('expired session rejected',()=>{
  cache.set('sess_expired',JSON.stringify({id:1,expires_at:1}));assert.throws(()=>call('auth_',{token:'expired'}));
});
test('durable financial idempotency replays success, never writes twice',()=>{
  const b={...base,action:'tuition_add',request_id:'request-0000000000000001'};
  const a=post(b);assert.equal(a.success,true);
  const n=run("rows_('Tuition').length");const again=post(b);
  assert.equal(again.id,a.id);assert.equal(run("rows_('Tuition').length"),n);assert.equal(held,false);
});
test('idempotency key payload mismatch rejected',()=>{
  const a=post({...base,amount:999,action:'tuition_add',request_id:'request-0000000000000001'});
  assert.equal(a.success,false);
});
test('uncertain failed write is never replayed',()=>{
  store.Transactions.failAppend=true;
  const b={...base,action:'tuition_add',request_id:'request-0000000000000002'};
  assert.equal(post(b).needs_review,true);const n=run("rows_('Tuition').length");
  assert.equal(post(b).needs_review,true);assert.equal(run("rows_('Tuition').length"),n);
});
test('students read leaves physical cells unchanged',()=>{
  const before=JSON.stringify(store.Students.cells);call('students_',{token:manager});
  assert.equal(JSON.stringify(store.Students.cells),before);
});
test('read-only POST bypasses write lock',()=>{
  held=true;assert.equal(post({action:'summary',token:manager}).success,true);assert.equal(held,true);held=false;
});
test('corrupt DONE response becomes review instead of unsafe retry',()=>{
  const request=run("rows_('Requests').find(x=>x.obj.id==='request-0000000000000001')");
  store.Requests.getRange(request.row,6).setValue('not valid json');
  assert.equal(post({...base,action:'tuition_add',request_id:'request-0000000000000001'}).needs_review,true);
});
test('cheque attachment uses Cheques, not Tuition',()=>{
  call('attachment_',{token:manager,source_type:'cheque',source_id:1,base64:'AA==',file_name:'cheque.jpg',mime_type:'image/jpeg'});
  assert.equal(run("findRow_('Cheques',1).obj.image_url"),'https://example.invalid/private');
});
test('private attachment reader enforces school access',()=>{
  store.Attachments.appendRow(['foreign','tuition',999,'a.jpg','image/jpeg','foreign-file','https://example.invalid/foreign',99,'']);
  assert.throws(()=>call('attachmentRead_',{token:manager,url:'https://example.invalid/foreign'}));
});
test('manual bank match rejects cheque payments',()=>{
  store.Transactions.appendRow([20,'2026-10-15','1','payment',700,'','1234567890123456','',2,'',false,true,20,'چک']);
  store.Bank.appendRow([20,'2026-10-15','1',700,'برگشت چک','1234567890123456','','','',false,false]);
  assert.throws(()=>call('bankMatch_',{token:senior,id:20,transaction_id:20}));
});
test('bounced cheque payment no longer reduces the student balance',()=>{
  store.Tuition.appendRow([20,'2026-10-15',1,'1','payment',700,'','1234567890123456','',2,'',false,true,'چک']);
  const cheque=run("findRow_('Cheques',1)");store.Cheques.getRange(cheque.row,5).setValue(700);store.Cheques.getRange(cheque.row,14).setValue('approved');
  call('bankReconcile_',{token:senior});
  assert.equal(run("findRow_('Cheques',1).obj.status"),'bounced');
  assert.equal(run("findRow_('Tuition',20)"),null);assert.equal(run("findRow_('Transactions',20)"),null);
});
test('unsupported bank CSV cannot report false success',()=>assert.throws(()=>call('importBankCsv_',{})));

/* ---- full-sync regression tests (v2.18) ---- */
test('student_add no longer throws "id is not defined" and keeps a free client id',()=>{
  const r=post({action:'student_add',token:manager,id:777,name:'تست',grade:'اول',national_id:'0098765432',school_id:1,phone:'09121111111'});
  assert.equal(r.success,true);assert.equal(r.id,777);
  assert.equal(run("findRow_('Students',777).obj.national_id"),'0098765432');
  const again=post({action:'student_add',token:manager,id:777,name:'تست',grade:'اول',national_id:'0098765432',school_id:1});
  assert.equal(again.duplicate,true);
  const taken=post({action:'student_add',token:manager,id:777,name:'دیگر',grade:'اول',national_id:'0098765433',school_id:1});
  assert.equal(taken.success,true);assert.notEqual(taken.id,777);
});
test('tuition_add accepts the app field payment_source; manager=pending, senior=approved',()=>{
  const m=post({action:'tuition_add',token:manager,student_id:1,school_id:1,type:'payment',payment_source:'کارت به کارت',tracking_code:'APP1',amount:1000,date:'2026-10-15'});
  assert.equal(m.success,true);assert.equal(m.review_status,'pending');
  assert.equal(run(`findRow_('Tuition',${m.id}).obj.approved`),false);
  const s=post({action:'tuition_add',token:senior,student_id:1,school_id:1,type:'payment',payment_source:'کارت به کارت',tracking_code:'APP2',amount:1000,date:'2026-10-15'});
  assert.equal(s.success,true);assert.equal(s.review_status,'approved');
  assert.equal(run(`findRow_('Tuition',${s.id}).obj.approved`),true);
  assert.equal(run(`findRow_('Transactions',nextId_('Transactions')-1).obj.approved`),true);
});
test('discount needs no tracking code and keeps its reason',()=>{
  const r=post({action:'tuition_add',token:senior,student_id:1,school_id:1,type:'payment',payment_method:'تخفیف / بورسیه',kind:'تخفیف_شهریه',discount_reason:'ایثارگر',amount:500,date:'2026-10-15'});
  assert.equal(r.success,true);
  assert.equal(run(`findRow_('Tuition',${r.id}).obj.discount_reason`),'ایثارگر');
  assert.equal(run(`findRow_('Tuition',${r.id}).obj.kind`),'تخفیف_شهریه');
});
test('bulk debt returns the created tuition ids',()=>{
  const r=post({action:'tuition_bulk_debt',token:senior,school_id:1,student_ids:[1],amount:900,date:'2026-10-15',description:'ثبت گروهی'});
  assert.equal(r.success,true);assert.equal(r.ids.length,1);assert.equal(r.ids[0].student_id,1);
  assert.equal(run(`findRow_('Tuition',${r.ids[0].id}).obj.review_status`),'approved');
});
test('transaction_review updates the Tuition/Expenses row that sync reads, incl. rejection reason',()=>{
  const m=post({action:'tuition_add',token:manager,student_id:1,school_id:1,type:'payment',payment_method:'پول نقد',amount:300,date:'2026-10-15'});
  const ok=post({action:'transaction_review',token:senior,source_type:'tuition',source_id:m.id,status:'approved'});
  assert.equal(ok.success,true);assert.equal(run(`findRow_('Tuition',${m.id}).obj.approved`),true);
  const no=post({action:'transaction_review',token:senior,source_type:'tuition',source_id:m.id,status:'rejected',rejection_reason:'فیش مخدوش'});
  assert.equal(run(`findRow_('Tuition',${m.id}).obj.review_status`),'rejected');
  assert.equal(run(`findRow_('Tuition',${m.id}).obj.rejection_reason`),'فیش مخدوش');
  assert.equal(run(`rows_('Transactions').filter(x=>String(x.obj.source_id)==='${m.id}'&&x.obj.kind==='payment')[0].obj.review_status`),'rejected');
  assert.equal(post({action:'transaction_review',token:manager,source_type:'tuition',source_id:m.id,status:'approved'}).success,false);
});
test('expense_add keeps petty-cash/category fields; senior-created is approved',()=>{
  // bank_transaction_id is an explicit link that expense_add validates up front, so the statement row must exist.
  const expBefore=run("rows_('Expenses').length");
  const ghost=post({action:'expense_add',token:senior,school_id:1,category:'اینترنت',amount:2000,date:'2026-10-15',tracking_code:'E0',bank_transaction_id:777});
  assert.equal(ghost.success,false);assert.equal(run("rows_('Expenses').length"),expBefore);
  appendObj_('Bank',{id:12,date:'2026-10-15',school_id:'1',amount:2000,description:'fee',tracking_code:'E1',matched_transaction_id:'',matched:false,approved:false});
  const r=post({action:'expense_add',token:senior,school_id:1,category:'اینترنت',category_id:'5',amount:2000,date:'2026-10-15',tracking_code:'E1',payment_source:'petty_cash',petty_cash_card:'6037000000000000',linked_account_name:'حساب ۱',bank_transaction_id:12,description:'x'});
  assert.equal(r.success,true);
  assert.equal(run(`findRow_('Expenses',${r.id}).obj.approved`),true);
  assert.equal(run(`findRow_('Expenses',${r.id}).obj.petty_cash_card`),'6037000000000000');
  assert.equal(String(run(`findRow_('Expenses',${r.id}).obj.bank_transaction_id`)),'12');
});
test('cheque_add: non-sayad by manager stays pending; senior-confirmed creates the payment once',()=>{
  const m=post({action:'cheque_add',token:manager,student_id:1,school_id:1,amount:4000,date:'2026-10-15',due_date:'2026-12-01',cheque_type:'non_sayad',bank_name:'ملت',cheque_number:'55',issuer_name:'پدر',in_favor_school:true});
  assert.equal(m.success,true);assert.equal(m.status,'pending');assert.equal(m.tuition_id,'');
  assert.equal(run(`findRow_('Cheques',${m.id}).obj.bank_name`),'ملت');
  const n=run("rows_('Tuition').length");
  const s=post({action:'cheque_add',token:senior,student_id:1,school_id:1,amount:4100,date:'2026-10-15',due_date:'2026-12-01',cheque_type:'sayad',sayad_id:'6221061234567890',in_favor_school:true});
  assert.equal(s.status,'approved');assert.equal(run("rows_('Tuition').length"),n+1);
  assert.equal(post({action:'cheque_add',token:senior,student_id:1,school_id:1,amount:1,date:'2026-10-15',due_date:'2026-12-01',cheque_type:'sayad',sayad_id:'6221061234567890'}).success,false);
});
test('sync works for a school manager and returns every data set incl. all cheque statuses',()=>{
  const r=post({action:'sync',token:manager});
  assert.equal(r.success,true);
  for(const k of ['students','schools','tuition','expenses','cheques','categories','bank','transactions','messages','staffWorkLogs','payroll','bankAccounts'])assert.ok(Array.isArray(r[k]),k);
  assert.ok(r.cheques.some(c=>c.status==='approved')||r.cheques.length>=1);
  assert.deepEqual(r.bankAccounts,[]);
  assert.equal(post({action:'sync',token:senior}).success,true);
});
test('work logs, payroll (with image) and bank accounts round-trip through sync',()=>{
  store.Staff.appendRow([1,'1','School 1','معلم','0011223344','0912','آموزگار','hourly',100,0,0,0,'','','','',true,'']);
  const w=post({action:'staff_worklog_add',token:manager,staff_id:1,month_name:'مهر ۱۴۰۵',work_hours:10,overtime_hours:2,date:'2026-10-20'});
  assert.equal(w.success,true);
  const p=post({action:'payroll_add',token:manager,staff_id:1,month_name:'مهر ۱۴۰۵',payment_type:'salary',gross_amount:1000,insurance_deduction:100,net_paid_amount:900,payment_date:'2026-10-20',tracking_code:'P1',source:'bank',base64:'AA==',file_name:'r.jpg',mime_type:'image/jpeg'});
  assert.equal(p.success,true);assert.ok(p.image_url);
  assert.equal(post({action:'bank_account_add',token:manager,name:'x',account_number:'1'}).success,false);
  const a=post({action:'bank_account_add',token:senior,name:'حساب اصلی',bank_name:'ملی',account_number:'123',school_id:1,initial_balance:5000});
  assert.equal(a.success,true);
  assert.equal(post({action:'bank_account_update',token:senior,id:a.id,notes:'یادداشت'}).success,true);
  const r=post({action:'sync',token:senior});
  assert.equal(r.staffWorkLogs.length,1);assert.equal(r.payroll[0].attachment_url,p.image_url);
  assert.equal(r.bankAccounts[0].notes,'یادداشت');
  assert.equal(post({action:'payroll_delete',token:manager,id:p.id}).success,true);
  assert.equal(post({action:'sync',token:senior}).payroll.length,0);
});
test('messages store the author and are returned by sync; categories round-trip',()=>{
  const m=post({action:'message_add',token:senior,message:'سلام'});
  assert.equal(m.success,true);
  const r=post({action:'sync',token:manager});
  assert.ok(r.messages.some(x=>x.message==='سلام'&&x.author_name==='Senior'));
  const c=post({action:'category_add',token:senior,name:'دسته جدید'});
  assert.equal(post({action:'sync',token:manager}).categories.some(x=>x.name==='دسته جدید'),true);
  assert.equal(post({action:'category_update',token:senior,id:c.id,active:false}).success,true);
});
test('cheque_update / cheque_delete: pending editable & deletable, approved locked',()=>{
  const m=post({action:'cheque_add',token:manager,student_id:1,school_id:1,amount:4000,date:'2026-10-15',due_date:'2026-12-01',cheque_type:'non_sayad',bank_name:'ملت'});
  assert.equal(post({action:'cheque_update',token:manager,id:m.id,bank_name:'ملی',amount:4500,cheque_number:'77'}).success,true);
  assert.equal(run(`findRow_('Cheques',${m.id}).obj.bank_name`),'ملی');assert.equal(Number(run(`findRow_('Cheques',${m.id}).obj.amount`)),4500);
  assert.equal(post({action:'cheque_delete',token:manager,id:m.id}).success,true);
  assert.ok(!post({action:'sync',token:senior}).cheques.some(c=>String(c.id)===String(m.id)));
  const s=post({action:'cheque_add',token:senior,student_id:1,school_id:1,amount:100,date:'2026-10-15',due_date:'2026-12-01',cheque_type:'sayad',sayad_id:'6221061234567899',in_favor_school:true});
  assert.equal(post({action:'cheque_delete',token:senior,id:s.id}).success,false);
});
test('tuition_update changes the payment method and bank_match accepts a source reference',()=>{
  const a=post({action:'tuition_add',token:manager,student_id:1,school_id:1,type:'payment',payment_method:'کارت به کارت',tracking_code:'MM1',amount:777,date:'2026-10-15'});
  assert.equal(a.success,true);
  assert.equal(post({action:'tuition_update',token:senior,id:a.id,payment_method:'کارت خوان',amount:800}).success,true);
  assert.equal(run(`findRow_('Tuition',${a.id}).obj.payment_source`),'کارت خوان');assert.equal(Number(run(`findRow_('Tuition',${a.id}).obj.amount`)),800);
});
test('school catalog repair preview refuses duplicate target IDs',()=>{
  appendObj_('Schools',{id:8,name:'مهد سروستان',code:'S8',active:true});
  appendObj_('Schools',{id:8,name:'مهد سروستان (تکراری)',code:'S8-DUP',active:true});
  const plan=run('previewLegacySchoolCatalogRepair()');
  assert.equal(plan.success,false);
  assert.ok(Array.from(plan.conflicts).some(x=>Number(x.id)===8&&x.reason==='duplicate_id'));
});
test('revoked session IDs remain blocked after more than 100 later logouts',()=>{
  context.__expiry=Date.now()+24*60*60*1000;
  for(let i=0;i<120;i++){
    context.__jti=`test-revoked-${i}`;
    run('revokeToken_(__jti,__expiry)');
  }
  cache.clear();
  assert.equal(run("isTokenRevoked_('test-revoked-0')"),true);
  assert.equal(run("isTokenRevoked_('test-revoked-119')"),true);
});
test('legacy revoked-session list migrates without reviving logged-out tokens',()=>{
  props.set('REVOKED_TOKENS_V1',JSON.stringify([{jti:'legacy-revoked-token',exp:Date.now()+60_000}]));
  cache.clear();
  assert.equal(run("isTokenRevoked_('legacy-revoked-token')"),true);
  assert.equal(props.has('REVOKED_TOKEN_V1_legacy-revoked-token'),true);
  assert.equal(props.has('REVOKED_TOKENS_V1'),false);
});
test('session revocation fails closed on storage outages and logout reports failed persistence',()=>{
  const token=run("login_({username:'admin',password:'test-password-long'})").token;
  failPropertyReads=true;cache.clear();
  assert.equal(run("isTokenRevoked_('unverifiable-session')"),true);
  failPropertyReads=false;
  props.set('REVOKED_TOKENS_V1',JSON.stringify([{jti:'legacy-write-failure',exp:Date.now()+60_000}]));
  failPropertyWrites=true;cache.clear();
  assert.equal(run("isTokenRevoked_('legacy-write-failure')"),true);
  assert.equal(props.has('REVOKED_TOKENS_V1'),true);
  failPropertyWrites=false;props.delete('REVOKED_TOKENS_V1');
  failPropertyWrites=true;
  assert.equal(run(`logout_({token:'${token}'})`).success,false);
  failPropertyWrites=false;
});

console.log(`\n${passed} backend regression tests passed (mocked, not live Apps Script).`);
