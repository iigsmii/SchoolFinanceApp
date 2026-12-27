/**
 * SchoolFinanceApp - Google Apps Script Backend
 * Architecture:
 * Android -> Apps Script Web App -> Google Sheets + Google Drive
 *
 * IMPORTANT:
 * 1) Put this entire file into Extensions > Apps Script.
 * 2) Run setup() once manually and authorize.
 * 3) Deploy as Web app:
 *    Execute as: Me
 *    Who has access: Anyone
 * 4) Copy the /exec URL into the app Settings.
 */

const CFG = {
  SPREADSHEET_ID: '1bFTL1edC-btgjp2KvvkwIM5WaJnycVFylTmFQQFRixk',
  DRIVE_FOLDER_NAME: 'SchoolFinanceApp_Attachments',
  SESSION_HOURS: 6,
  SHEETS: [
    'Managers','Schools','Students','Tuition','Expenses','Transactions',
    'Bank','BankDetails','ExpenseCategories','Messages','Attachments','Settings','ActivityLogs','Cheques','Requests','Staff',
    'StaffWorkLogs','PayrollPayments','BankAccounts','ClaimSettlements','SmsLogs'
  ]
};

const HEADERS = {
  ClaimSettlements: ['id','date','school_id','manager_id','manager_name','amount','tracking_code','expense_ids','note','created_by','created_at','image_url'],
  Requests: ['id','user_id','action','payload_hash','status','result','created_at'],
  Managers: ['id','name','username','password','school_id','role','active','created_at','petty_cash_card','petty_cash_bank','petty_cash_shaba','petty_cash_limit','petty_cash_balance','gender'],
  Schools: ['id','name','code','active','created_at','petty_cash_card','type','moeen_code','expense_kol_code','income_moeen_code','tafsili_code'],
  Staff: ['id','school_id','school_name','name','national_id','phone','role_title','contract_type','hourly_rate','base_salary','insurance_employer_share','insurance_employee_share','bank_card_or_sheba','kol_code','moeen_code','tafsili_code','active','created_at','photo_url','school_ids','is_all_schools','father_name','birth_date','id_number','personnel_code','marital_status','spouse_alive','children_count','unmarried_daughters','under18_sons','education_degree','education_field','experience_years','weekly_hours','teaching_grade','student_count','private_teaching','address','home_phone','eitaa_phone','shad_phone','bank_account_number','sheba_number','total_insurance_years','quran_school_insurance_years','insurance_code','updated_at','hire_year','seniority_monthly_amount'],
  Students: ['id','name','grade','phone','national_id','school_id','kol_code','moeen_code','tafsili_code','active','created_at','father_phone','mother_phone','class_name','father_name','birth_date','birth_place','shenasname_serial','gender','address','postal_code','home_phone','notes'],
  // New columns are ALWAYS appended at the end so positional writers of older code keep working.
  Tuition: ['id','date','student_id','school_id','type','amount','description','tracking_code','image_url','created_by','created_at','reconciled','approved','payment_source','review_status','rejection_reason','kind','discount_reason','debt_item_type','installment_index','total_installments','pos_terminal_number'],
  Expenses: ['id','date','school_id','category','amount','description','tracking_code','image_url','created_by','created_at','reconciled','approved','payment_source','category_id','review_status','rejection_reason','petty_cash_card','linked_account_name','bank_transaction_id'],
  Transactions: ['id','date','school_id','kind','amount','description','tracking_code','image_url','created_by','created_at','reconciled','approved','source_id','payment_source','review_status','rejection_reason','petty_cash_card','linked_account_name','bank_transaction_id'],
  StaffWorkLogs: ['id','staff_id','staff_name','school_id','school_name','month_name','work_hours','overtime_hours','sessions_count','absent_hours','recorded_by','date','notes','created_at','active','leave_paid_hours','leave_unpaid_hours','seniority_monthly_amount'],
  PayrollPayments: ['id','staff_id','staff_name','school_id','school_name','month_name','payment_type','gross_amount','insurance_deduction','net_paid_amount','payment_date','tracking_code','source','image_url','notes','created_at','active','created_by'],
  BankAccounts: ['id','name','bank_name','branch_name','account_number','card_number','sheba_number','school_id','school_name','pos_terminal_number','kol_code','moeen_code','tafsili_code','initial_balance','is_active','notes','created_at','created_by','school_ids'],
  Bank: ['id','date','school_id','amount','description','tracking_code','bank_account','created_at','matched_transaction_id','matched','approved'],
  BankDetails: ['bank_id','source_card_number','destination_card_number','terminal_number','direction','balance','reference_number','pos_reference_code','fee_amount','account_suffix','transaction_time','settlement_date'],
  BankAnnotations: ['id','school_id','date','amount','tracking_code','bank_account','student_id','student_name','purpose','manager_id','updated_at','direction','balance','card_number'],
  ExpenseCategories: ['id','name','active','created_at'],
  Messages: ['id','message','created_by','created_at','active','target_school_id','target_role','author_name','target_user_id'],
  Attachments: ['id','source_type','source_id','file_name','mime_type','drive_file_id','url','created_by','created_at'],
  Settings: ['key','value','updated_at'],
  ActivityLogs: ['id','date','user_id','username','user_name','role','school_id','action','entity_type','entity_id','description','details'],
  SmsLogs: ['id','kind','student_id','student_name','school_id','school_name','grade','recipient','phone','amount','overdue_days','message','status','error','sent_at','sent_by','sent_by_id','created_at'],
  Cheques: ['id','date','student_id','school_id','amount','sayad_id','due_date','description','created_by','created_at','payment_method','received_confirmed','in_favor_confirmed','status','approved_at','approved_by','bank_reconciled','bank_status','bank_date','image_url','bank_name','cheque_type','cheque_number','issuer_name','cheque_purpose','collection_status','on_account_date','on_account_by','deposit_bank_account_id','cleared_date','cleared_by','tuition_id','transaction_id','return_date','returned_by','return_reason','return_reversed']
};

const DEFAULT_CATEGORIES = [
  'قبض آب','قبض برق','قبض گاز','قبض تلفن','اینترنت',
  'هزینه ی پذیرایی مدرسه','هزینه ی عمرانی مدرسه','هزینه ی تخفیف','هزینه های متفرقه'
];

const SCHOOLS = [
  [1,'دبستان غیر دولتی نور ۱','NOOR1',true],
  [2,'دبستان غیر دولتی نور ۲','NOOR2',true],
  [3,'دبستان غیر دولتی تبیان ۱','TEBYAN1',true],
  [4,'دبستان غیر دولتی تبیان ۲','TEBYAN2',true],
  [5,'مهدالرضا(علیه‌السلام) شعبه‌ی مرکزی صبح','MAHD_S',true],
  [6,'مهدالرضا(علیه‌السلام) شعبه‌ی مرکزی عصر','MAHD_E',true],
  [7,'مهدالرضا(علیه‌السلام) شعبه‌ی ابراهیم خلیل','MAHD_IK',true],
  [8,'مهدالرضا(علیه‌السلام) شعبه‌ی منظریه','MAHD_MN',true],
  [9,'مهدالرضا(علیه‌السلام) شعبه‌ی سروستان','MAHD_SR',true],
  [10,'مهدالرضا(علیه‌السلام) شعبه‌ی تبیان ۲','MAHD_T2',true],
  [11,'مهدالرضا(علیه‌السلام) شعبه‌ی برهان','MAHD_BORHAN',true]
];

function setup() {
  const ss = SpreadsheetApp.openById(CFG.SPREADSHEET_ID);

  // Non-destructive/idempotent setup: NEVER clear existing financial data.
  CFG.SHEETS.forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const h = HEADERS[name];
    if (sh.getLastRow() === 0) sh.getRange(1,1,1,h.length).setValues([h]);
    else {
      const current=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getValues()[0].map(String);
      h.forEach((nameHeader,idx)=>{ if(current.indexOf(nameHeader)<0) sh.getRange(1,sh.getLastColumn()+1).setValue(nameHeader); });
    }
    sh.setFrozenRows(1);
  });

  // Add missing canonical schools without changing any existing school identity.
  const schools = sheet_('Schools');
  const existingSchools = {};
  rows_('Schools').forEach(x => { existingSchools[String(x.obj.id)] = x.obj; });
  SCHOOLS.forEach(x => {
    if (!existingSchools[String(x[0])]) {
      schools.appendRow([x[0],x[1],x[2],x[3],now_()]);
    }
  });

  const cats = sheet_('ExpenseCategories');
  const existingCats = {};
  rows_('ExpenseCategories').forEach(x => { existingCats[String(x.obj.name)] = true; });
  DEFAULT_CATEGORIES.forEach(name => {
    if (!existingCats[String(name)]) cats.appendRow([nextId_('ExpenseCategories'),name,true,now_()]);
  });

  // Default senior manager only if it does not already exist.
  const managers = sheet_('Managers');
  const managerRows = rows_('Managers');
  const usernames = {};
  managerRows.forEach(x => { usernames[String(x.obj.username||'').trim()] = x; });
  if (!usernames['admin']) {
    const initial=PropertiesService.getScriptProperties().getProperty('INITIAL_ADMIN_PASSWORD');
    if(!initial || initial.length<12) throw new Error('برای نصب تازه INITIAL_ADMIN_PASSWORD را در Script Properties با حداقل ۱۲ نویسه تنظیم کنید.');
    managers.appendRow([nextId_('Managers'),'مدیر ارشد','admin',sha256_(initial),'','senior',true,now_()]);
    PropertiesService.getScriptProperties().deleteProperty('INITIAL_ADMIN_PASSWORD');
  }

  const settings = sheet_('Settings');
  const settingKeys={};
  rows_('Settings').forEach(x=>settingKeys[String(x.obj.key||'').trim()]=true);
  [['schoolfinance_version','2.20.0'],['android_version','2.15.0'],['android_apk_url',''],['bank_account_code','0-1-11'],['currency','IRR']].forEach(x=>{
    if(!settingKeys[x[0]]) { settings.appendRow([x[0],x[1],now_()]); }
    else if(x[0]==='schoolfinance_version' || x[0]==='android_version') {
      const rr=rows_('Settings').find(y=>String(y.obj.key||'')===x[0]);
      if(rr) settings.getRange(rr.row,2).setValue(x[1]);
    }
  });

  SpreadsheetApp.flush();
  return {success:true,message:'Setup completed safely'};
}

const SCHOOL_CATALOG_BACKUP_CONFIRMATION = 'SCHOOL_CATALOG_BACKUP_CREATED_2026';
function previewLegacySchoolCatalogRepair() {
  const expected = {
    '8': { old: 'مهد سروستان', canonical: 'مهدالرضا(علیه‌السلام) شعبه‌ی منظریه' },
    '9': { old: 'مهد منظریه', canonical: 'مهدالرضا(علیه‌السلام) شعبه‌ی سروستان' },
    '10': { old: 'مهد برهان', canonical: 'مهدالرضا(علیه‌السلام) شعبه‌ی تبیان ۲' },
    '11': { old: '', canonical: 'مهدالرضا(علیه‌السلام) شعبه‌ی برهان' }
  };
  const changes = [];
  const conflicts = [];
  const schoolRows = rows_('Schools');
  Object.keys(expected).forEach(function(id) {
    const matches = schoolRows.filter(function(row) { return String(row.obj.id) === String(id); });
    const item = expected[id];
    if (matches.length > 1) {
      conflicts.push({ id: Number(id), current: matches.map(function(row) { return String(row.obj.name || '').trim(); }), reason: 'duplicate_id' });
      return;
    }
    const hit = matches[0] || null;
    if (!hit) {
      if (id === '11') changes.push({ id: Number(id), from: null, to: item.canonical, operation: 'add' });
      else conflicts.push({ id: Number(id), current: null, expected: item.old });
      return;
    }
    const current = String(hit.obj.name || '').trim();
    if (current === item.canonical) return;
    if (current !== item.old) {
      conflicts.push({ id: Number(id), current: current, expected: [item.old, item.canonical] });
      return;
    }
    changes.push({ id: Number(id), from: current, to: item.canonical, operation: 'rename' });
  });
  return { success: conflicts.length === 0, changes: changes, conflicts: conflicts };
}

function repairLegacySchoolCatalogAfterBackup() {
  const confirmation = String(PropertiesService.getScriptProperties().getProperty('SCHOOL_CATALOG_BACKUP_CONFIRMATION') || '');
  if (confirmation !== SCHOOL_CATALOG_BACKUP_CONFIRMATION) {
    throw new Error('ابتدا از Google Sheet پشتیبان بگیرید و سپس Script Property به نام SCHOOL_CATALOG_BACKUP_CONFIRMATION را فقط برای این مهاجرت تنظیم کنید.');
  }
  const plan = previewLegacySchoolCatalogRepair();
  if (!plan.success) throw new Error('کاتالوگ مدارس با الگوی قدیمی شناخته‌شده مطابقت ندارد؛ هیچ تغییری انجام نشد.');
  plan.changes.forEach(function(change) {
    if (change.operation === 'add') {
      appendObj_('Schools', { id: change.id, name: change.to, code: 'MAHD_BORHAN', active: true, created_at: now_() });
    } else {
      const hit = findRow_('Schools', change.id);
      patchRow_('Schools', hit.row, { name: change.to });
    }
  });
  PropertiesService.getScriptProperties().deleteProperty('SCHOOL_CATALOG_BACKUP_CONFIRMATION');
  schoolAccMemo_ = null;
  SpreadsheetApp.flush();
  return { success: true, changed: plan.changes.length, message: 'کاتالوگ اصلاح شد؛ شناسه‌های مدرسه و ارجاع‌های مالی تغییر نکردند.' };
}

function findManagerByUsername_(username) {
  const rows=rows_('Managers');
  for(let i=0;i<rows.length;i++) if(String(rows[i].obj.username||'').trim()===String(username).trim()) return rows[i];
  return null;
}

function doGet(e) {
  try {
    const params=(e&&e.parameter)||{};
    const action=String(params.action||'').replace(/^\/+|\/+$/g,'').toLowerCase();
    // Preserve query parameters (especially token/authToken) so GET fallback uses
    // the same authenticated request context as POST. Handlers still enforce auth_.
    const b=Object.assign({},params);
    if(action==='sync' || action==='all') return json_(syncPayload_(b));
    if(action==='categories' || action==='expense_categories' || action==='expense-categories') return json_(categories_(b));
    if(action==='transactions') return json_(transactions_(b));
    if(action==='students'){ return json_(students_(b)); }
    if(action==='schools') return json_(schools_(b));
    if(action==='staff') return json_(staff_(b));
    if(action==='managers') return json_(managers_(b));
    if(action==='expenses') return json_(expenses_(b));
    if(action==='bank') return json_(bank_(b));
    if(action==='tuition') return json_(tuition_(b));
    if(action==='messages') return json_(messages_(b));
    if(action==='cheques') return json_(cheques_(b));
    if(action==='cheque_list') return json_(chequeList_(b));
    if(action==='cheque_alerts') return json_(chequeAlerts_(b));
    if(action==='bank_review') return json_(bankReview_(b));
    if(action==='summary') return json_(summary_(b));
    if(action==='my_claim') return json_(myClaim_(b));
    if(action==='app_version') return json_(appVersion_(b));
    if(action==='activity_logs')return json_(activityLogs_(b));
    if(action==='sms_logs') return json_(smsLogs_(b));
    return json_({success:true,service:'SchoolFinanceApp Google Backend',version:'2.25.13',time:now_()});
  } catch(err) { return json_({success:false,error:String(err.message||err)}); }
}

function ensureStructure_() {
  const cache=CacheService.getScriptCache();
  const ss = SpreadsheetApp.openById(CFG.SPREADSHEET_ID);
  if(cache.get('structure_ready_v228')==='1' && ss.getSheetByName('Requests') && ss.getSheetByName('SmsLogs')) return;
  CFG.SHEETS.forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const h = HEADERS[name];
    if (sh.getLastRow() === 0) sh.getRange(1,1,1,h.length).setValues([h]);
    else {
      const current=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getValues()[0].map(String);
      h.forEach((nameHeader)=>{ if(current.indexOf(nameHeader)<0) sh.getRange(1,sh.getLastColumn()+1).setValue(nameHeader); });
    }
    sh.setFrozenRows(1);
  });
  cache.put('structure_ready_v228','1',300);
}

let writeLockHeld_=false;
var outboxBatchAuth_=null;
var outboxPendingAudit_=null;
function writeLock_(){
  if(writeLockHeld_)return {waitLock:function(){},releaseLock:function(){}};
  return LockService.getScriptLock();
}
function doPost(e) {
  const lock=LockService.getScriptLock();
  let locked=false,requestRow=0;
  try {
    const body = parseBody_(e);
    let action = String(body.action || body.endpoint || '').replace(/^\/+/, '').toLowerCase();
    const actionAliases = {'students/import':'students_import','api/students/import':'students_import','student_import':'students_import','api/student/import':'students_import','expense_categories':'categories','expense-categories':'categories','api/expense-categories':'categories','api/expense_categories':'categories','api/finance-transaction':'finance_transaction'};
    action = actionAliases[action] || action;

    if (action === 'login') return json_(login_(body));
    if (action === 'logout') return json_(logout_(body));
    if (action === 'session_validate') {
      const sessionUser = auth_(body);
      return json_({ success: true, user: { id: sessionUser.id, role: sessionUser.role } });
    }
    if (action === 'sync' || action === 'all') return json_(syncPayload_(body));

    // POST carries tokens in its body, but read-only actions do not need a write lock.
    const reads={alerts_register:alertsRegister_,alerts_unregister:alertsUnregister_,alerts_summary:alertsSummary_,sync_stamp:syncStamp_,claim_settlements:claimSettlements_,cheques_all:chequesAll_,staff_worklogs:staffWorkLogs_,payroll:payroll_,bank_accounts:bankAccounts_,schools:schools_,staff:staff_,students:students_,tuition:tuition_,expenses:expenses_,transactions:transactions_,bank:bank_,bank_review:bankReview_,bank_rules_get:bankRulesGet_,treasury_movements_get:treasuryMovementsGet_,insurance_batches_get:insuranceBatchesGet_,bank_todo:bankTodo_,my_petty_cash_cards:myPettyCashCards_,categories:categories_,messages:messages_,managers:managers_,cheques:cheques_,cheque_list:chequeList_,cheque_alerts:chequeAlerts_,summary:summary_,my_claim:myClaim_,app_version:appVersion_,activity_logs:activityLogs_,sms_logs:smsLogs_,attachment_read:attachmentRead_};
    if(reads[action])return json_(reads[action](body));
    lock.waitLock(30000);locked=true;writeLockHeld_=true;
    ensureStructure_();
    ensureCoreData_();
    if (!body.request_id) body.request_id = Utilities.getUuid() + '-' + Utilities.getUuid();
    // Durable deduplication survives app restarts and lost network responses.
    const guarded=['tuition_add','tuition_bulk_debt','expense_add','finance_transaction','cheque_review','cheque_collection','cheque_return','cheque_add','staff_worklog_add','payroll_add','bank_account_add','message_add','category_add','manager_add','school_add','staff_add','bank_upload'];
    if(guarded.indexOf(action)>=0){
      const user=auth_(body);
      const fingerprint=Object.keys(body).filter(k=>k!=='token'&&k!=='request_id').sort().map(k=>[k,body[k]]);
      const hash=sha256_(JSON.stringify(fingerprint));
      const old=rows_('Requests').find(x=>String(x.obj.id)===String(body.request_id)&&String(x.obj.user_id)===String(user.id));
      if(old){
        if(old.obj.action!==action||old.obj.payload_hash!==hash)throw new Error('شناسه عملیات با اطلاعات دیگری استفاده شده است.');
        if(old.obj.status==='DONE'){
          try{return json_(JSON.parse(old.obj.result));}
          catch(_){requestRow=old.row;throw new Error('پاسخ ذخیره‌شده عملیات قابل خواندن نیست؛ بررسی مدیر ارشد لازم است.');}
        }
        return json_({success:false,needs_review:true,error:'نتیجه ثبت قبلی نیاز به بررسی مدیر ارشد دارد. شناسه عملیات: '+body.request_id});
      }
      sheet_('Requests').appendRow([body.request_id,user.id,action,hash,'PENDING','',now_()]);
      requestRow=sheet_('Requests').getLastRow();
      SpreadsheetApp.flush();
    }
    let result;
    switch(action) {
      case 'schools': result=schools_(body); break;
      case 'school_add': result=schoolAdd_(body); break;
      case 'school_update': result=schoolUpdate_(body); break;
      case 'school_delete': result=schoolDelete_(body); break;
      case 'staff': result=staff_(body); break;
      case 'staff_add': result=staffAdd_(body); break;
      case 'staff_update': result=staffUpdate_(body); break;
      case 'staff_delete': result=staffDelete_(body); break;
      case 'students': result=students_(body); break;
      case 'student_add': result=studentAdd_(body); break;
      case 'students_import': result=studentsImport_(body); break;
      case 'student_update': result=studentUpdate_(body); break;
      case 'student_delete': result=studentDelete_(body); break;
      case 'tuition': result=tuition_(body); break;
      case 'tuition_add': result=tuitionAdd_(body); break;
      case 'tuition_bulk_debt': result=tuitionBulkDebt_(body); break;
      case 'tuition_update': result=tuitionUpdate_(body); break;
      case 'tuition_delete': result=tuitionDelete_(body); break;
      case 'expenses': result=expenses_(body); break;
      case 'expense_add': result=expenseAdd_(body); break;
      case 'expense_update': result=expenseUpdate_(body); break;
      case 'claim_settle': result=claimSettle_(body); break;
      case 'expense_delete': result=expenseDelete_(body); break;
      case 'transactions': result=transactions_(body); break;
      case 'finance_transaction': result=financeTransactionAdd_(body); break;
      case 'transaction_delete': result=transactionDelete_(body); break;
      case 'transaction_delete_request': result=transactionDeleteRequest_(body); break;
      case 'transaction_delete_review': result=transactionDeleteReview_(body); break;
      case 'transaction_update': result=transactionUpdate_(body); break;
      case 'bank': result=bank_(body); break;
      case 'bank_review': result=bankReview_(body); break;
      case 'bank_match': result=bankMatch_(body); break;
      case 'bank_unmatch': result=bankUnmatch_(body); break;
      case 'bank_batch': result=bankBatch_(body); break;
      case 'outbox_batch': result=outboxBatch_(body); break;
      case 'bank_reconcile': result=bankReconcile_(body); break;
      case 'bank_upload': result=bankUpload_(body); break;
      case 'bank_untag': result=bankUntag_(body); break;
      case 'bank_purge': result=bankPurge_(body); break;
      case 'bank_notify': result=bankNotify_(body); break;
      case 'bank_rules_save': result=bankRulesSave_(body); break;
      case 'treasury_movements_save': result=treasuryMovementsSave_(body); break;
      case 'insurance_batches_save': result=insuranceBatchesSave_(body); break;
      case 'bank_annotation': result=bankAnnotationSave_(body); break;
      case 'transaction_review': result=transactionReview_(body); break;
      case 'categories': result=categories_(body); break;
      case 'category_add': result=categoryAdd_(body); break;
      case 'category_update': result=categoryUpdate_(body); break;
      case 'category_delete': result=categoryDelete_(body); break;
      case 'messages': result=messages_(body); break;
      case 'cheques': result=cheques_(body); break;
      case 'cheque_list': result=chequeList_(body); break;
      case 'cheque_review': result=chequeReview_(body); break;
      case 'cheque_collection': result=chequeCollection_(body); break;
      case 'cheque_return': result=chequeReturn_(body); break;
      case 'cheque_add': result=chequeAdd_(body); break;
      case 'cheque_update': result=chequeUpdate_(body); break;
      case 'cheque_delete': result=chequeDelete_(body); break;
      case 'cheques_all': result=chequesAll_(body); break;
      case 'staff_worklog_add': result=staffWorkLogAdd_(body); break;
      case 'staff_worklog_delete': result=staffWorkLogDelete_(body); break;
      case 'payroll_add': result=payrollAdd_(body); break;
      case 'payroll_delete': result=payrollDelete_(body); break;
      case 'bank_account_add': result=bankAccountAdd_(body); break;
      case 'bank_account_update': result=bankAccountUpdate_(body); break;
      case 'bank_account_delete': result=bankAccountDelete_(body); break;
      case 'message_add': result=messageAdd_(body); break;
      case 'message_delete': result=messageDelete_(body); break;
      case 'managers': result=managers_(body); break;
      case 'manager_add': result=managerAdd_(body); break;
      case 'manager_update': result=managerUpdate_(body); break;
      case 'manager_delete': result=managerDelete_(body); break;
      case 'attachment': result=attachment_(body); break;
      case 'activity_logs': result=activityLogs_(body); break;
      case 'sms_logs': result=smsLogs_(body); break;
      case 'sms_log_add': result=smsLogAdd_(body); break;
      case 'sms_logs_clear': result=smsLogsClear_(body); break;
      case 'summary': result=summary_(body); break;
      case 'my_claim': result=myClaim_(body); break;
      case 'app_version': result=appVersion_(body); break;
      case 'update_settings': result=updateSettings_(body); break;
      case 'health': result={success:true}; break;
      default: result={success:false,error:'Unknown action',action:action,backend_version:'2.25.13'};
    }
    // Audit successful write/actions without storing passwords, base64 files, or raw request bodies.
    if(result && result.success && action!=='activity_logs' && action!=='summary' && action!=='students' && action!=='tuition' && action!=='expenses' && action!=='transactions' && action!=='bank_review' && action!=='schools' && action!=='managers' && action!=='categories' && action!=='messages' && action!=='outbox_batch') {
      try { auditAfterAction_(action, body, result); } catch(_) {}
    }
    if(requestRow){sheet_('Requests').getRange(requestRow,5,1,2).setValues([['DONE',JSON.stringify(result)]]);SpreadsheetApp.flush();}
    return json_(result);
  } catch(err) {
    if(requestRow)try{sheet_('Requests').getRange(requestRow,5).setValue('REVIEW');SpreadsheetApp.flush();}catch(_){}
    return json_({success:false,needs_review:!!requestRow,error:'Server error',message:String(err.message || err)+(requestRow?' | ثبت مجدد انجام نشود؛ ردیف Requests باید بررسی شود.':'')});
  } finally {
    writeLockHeld_=false;if(locked)lock.releaseLock();
  }
}

/* ---------- AUTH ---------- */

function appendAuthActivity_(user, actionName, description) {
  try {
    const sh = sheetRaw_('ActivityLogs');
    if (!sh) return;
    const lastRow = sh.getLastRow();
    let nextId = 1;
    if (lastRow >= 2) {
      const lastVal = Number(sh.getRange(lastRow, 1).getValues()[0][0]);
      nextId = (isFinite(lastVal) && lastVal > 0) ? lastVal + 1 : lastRow;
    }
    sh.appendRow([
      nextId,
      now_(),
      user.id,
      user.username || '',
      user.name || '',
      user.role || '',
      user.school_id || '',
      actionName,
      'system',
      '',
      description,
      ''
    ]);
  } catch (_) {}
}

const SESSION_TTL_MS_ = 30 * 24 * 3600 * 1000;

function sessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SESSION_HMAC_SECRET_V1');
  if (!s) {
    s = sha256_(Utilities.getUuid() + ':' + Utilities.getUuid() + ':' + Date.now());
    props.setProperty('SESSION_HMAC_SECRET_V1', s);
  }
  return s;
}

function signToken_(payload) {
  const ascii = encodeURIComponent(JSON.stringify(payload));
  const body = Utilities.base64Encode(ascii).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const secret = sessionSecret_();
  const sig = sha256_(secret + '\n' + sha256_(secret + ':' + body));
  return 'v2.' + body + '.' + sig;
}

function verifyTokenSig_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v2' || !parts[1] || !parts[2]) return null;
  const secret = sessionSecret_();
  const expected = sha256_(secret + '\n' + sha256_(secret + ':' + parts[1]));
  if (parts[2].length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ parts[2].charCodeAt(i);
  if (diff !== 0) return null;
  let std = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  while (std.length % 4) std += '=';
  const bytes = Utilities.base64Decode(std);
  const ascii = bytes.map(function(b) { return String.fromCharCode(b & 0xff); }).join('');
  return JSON.parse(decodeURIComponent(ascii));
}

const REVOKED_TOKEN_PROPERTY_PREFIX_ = 'REVOKED_TOKEN_V1_';

function migrateLegacyRevokedTokens_(props) {
  const raw = props.getProperty('REVOKED_TOKENS_V1');
  if (!raw) return;
  const legacy = JSON.parse(raw);
  if (!Array.isArray(legacy)) throw new Error('Legacy revocation data is invalid');
  const now = Date.now();
  legacy.forEach(function(item) {
    if (item && item.jti && Number(item.exp) > now) {
      props.setProperty(REVOKED_TOKEN_PROPERTY_PREFIX_ + String(item.jti), String(Number(item.exp)));
    }
  });
  // Delete only after every non-expired revocation was durably migrated.
  props.deleteProperty('REVOKED_TOKENS_V1');
}

function isTokenRevoked_(jti) {
  if (!jti) return false;
  if (CacheService.getScriptCache().get('rev_' + jti)) return true;
  try {
    const props = PropertiesService.getScriptProperties();
    migrateLegacyRevokedTokens_(props);
    const key = REVOKED_TOKEN_PROPERTY_PREFIX_ + String(jti);
    const exp = Number(props.getProperty(key) || 0);
    if (exp > Date.now()) return true;
    if (exp) props.deleteProperty(key);
    return false;
  } catch (_) {
    // Fail closed: if durable revocation storage cannot be checked, do not trust the session.
    return true;
  }
}

function revokeToken_(jti, exp) {
  if (!jti) return;
  CacheService.getScriptCache().put('rev_' + jti, '1', 21600);
  const props = PropertiesService.getScriptProperties();
  migrateLegacyRevokedTokens_(props);
  const now = Date.now();
  const all = props.getProperties();
  Object.keys(all).forEach(function(key) {
    if (key.indexOf(REVOKED_TOKEN_PROPERTY_PREFIX_) === 0 && Number(all[key] || 0) <= now) props.deleteProperty(key);
  });
  // Propagate storage failures so logout cannot falsely report durable revocation.
  props.setProperty(REVOKED_TOKEN_PROPERTY_PREFIX_ + String(jti), String(Number(exp || now + SESSION_TTL_MS_)));
}

function login_(b) {
  const username = String(b.username || '').trim();
  const password = String(b.password || '');
  if (!username || !password) return {success:false,error:'نام کاربری و رمز عبور الزامی است.'};
  const loginCache=CacheService.getScriptCache(),attemptKey='login_fail_'+sha256_(username);
  const attempts=Number(loginCache.get(attemptKey)||0);
  if(attempts>=8)return {success:false,error:'تلاش‌های ورود بیش از حد مجاز است؛ ۱۵ دقیقه بعد دوباره تلاش کنید.'};

  const mgrSh = sheetRaw_('Managers');
  if (!mgrSh || mgrSh.getLastRow() < 2) {
    const bootLock = LockService.getScriptLock();
    bootLock.waitLock(15000);
    try {
      ensureStructure_();
      ensureCoreData_();
    } finally {
      bootLock.releaseLock();
    }
  }

  const rows = rows_('Managers');
  for (let i=0;i<rows.length;i++) {
    const r=rows[i].obj;
    if (String(r.username || '').trim()===username && String(r.active).toLowerCase()!=='false') {
      const storedPassword=String(r.password||'');
      const passwordMatches = storedPassword === sha256_(password) || storedPassword === password;
      if (!passwordMatches) {
        loginCache.put(attemptKey,String(attempts+1),900);
        return {success:false,error:'نام کاربری یا رمز عبور اشتباه است.'};
      }
      loginCache.remove(attemptKey);
      const pwFingerprint = sha256_(String(r.password || ''));
      const exp = Date.now() + SESSION_TTL_MS_;
      const jti = Utilities.getUuid();
      const token = signToken_({
        id: r.id,
        jti: jti,
        exp: exp,
        pwf: pwFingerprint
      });
      // v2 tokens are verified statelessly via HMAC + REVOKED_TOKENS_V1 + Managers pwf.
      // Never pass raw >250-char keys into CacheService (throws Invalid argument: key in Apps Script).
      try {
        const cacheKey = 'sess_' + (token.length > 180 ? sha256_(token) : token);
        CacheService.getScriptCache().put(cacheKey, JSON.stringify({
          id:r.id,name:r.name,username:r.username,school_id:r.school_id,role:(String(r.role)==='senior'?'admin':r.role),
          expires_at:exp,password_fingerprint:pwFingerprint
        }), CFG.SESSION_HOURS*3600);
      } catch (_) {}
      const user={id:r.id,name:r.name,username:r.username,school_id:r.school_id,role:(String(r.role)==='senior'?'admin':r.role)};
      appendAuthActivity_(user, 'login', 'ورود به سامانه');
      return {success:true,token:token,user:user};
    }
  }
  loginCache.put(attemptKey,String(attempts+1),900);
  return {success:false,error:'نام کاربری یا رمز عبور اشتباه است.'};
}

function logout_(b) {
  let u=null; try {u=auth_(b);} catch(_) {}
  let revocationFailed = false;
  if (b.token) {
    const tok = String(b.token);
    try {
      const cacheKey = 'sess_' + (tok.length > 180 ? sha256_(tok) : tok);
      CacheService.getScriptCache().remove(cacheKey);
    } catch (_) {}
    try {
      const parsed = verifyTokenSig_(tok);
      if (parsed && parsed.jti) revokeToken_(parsed.jti, parsed.exp);
    } catch (_) { if (tok.indexOf('v2.') === 0) revocationFailed = true; }
  }
  if (revocationFailed) return {success:false,error:'ثبت امن خروج انجام نشد؛ اتصال را بررسی کنید و دوباره تلاش کنید.'};
  if(u) appendAuthActivity_(u, 'logout', 'خروج از سامانه');
  return {success:true};
}

function auth_(b, roles) {
  const token = String(b.token || b.authToken || '');
  // Fail closed: syncing or writing data requires a real login session.
  if (!token || token === 'sync_direct' || token === 'guest') {
    throw new Error('برای ادامه ابتدا با نام کاربری و رمز عبور وارد سامانه شوید.');
  }
  if(outboxBatchAuth_ && outboxBatchAuth_.token===token) {
    const cachedUser=outboxBatchAuth_.user;
    if(roles && roles.length && roles.indexOf(cachedUser.role)<0) throw new Error('شما مجوز انجام این عملیات را ندارید.');
    return cachedUser;
  }
  let u = null;
  if (token.indexOf('v2.') === 0) {
    try {
      const signed = verifyTokenSig_(token);
      if (!signed || !signed.id) throw new Error('نشست ورود معتبر نیست.');
      if (signed.exp && Number(signed.exp) <= Date.now()) throw new Error('نشست ورود منقضی شده است.');
      if (isTokenRevoked_(signed.jti)) throw new Error('نشست ورود لغو شده است.');
      u = {
        id: signed.id,
        expires_at: signed.exp,
        password_fingerprint: signed.pwf
      };
    } catch (_) {
      throw new Error('نشست ورود معتبر نیست یا منقضی شده است؛ دوباره وارد سامانه شوید.');
    }
  } else {
    const raw = CacheService.getScriptCache().get('sess_' + token);
    if (!raw) {
      throw new Error('نشست ورود معتبر نیست یا منقضی شده است؛ دوباره وارد سامانه شوید.');
    }
    try {
      u = JSON.parse(raw);
    } catch (_) {
      throw new Error('نشست ورود قابل بررسی نیست؛ دوباره وارد سامانه شوید.');
    }
  }
  try {
    if (u.expires_at && Number(u.expires_at) <= Date.now()) throw new Error('نشست ورود منقضی شده است.');
    const current = findRow_('Managers', u.id);
    if (!current || String(current.obj.active).toLowerCase() === 'false') {
      throw new Error('حساب کاربری غیرفعال است؛ دوباره وارد سامانه شوید.');
    }
    if (u.password_fingerprint && u.password_fingerprint !== sha256_(String(current.obj.password || ''))) throw new Error('اطلاعات ورود تغییر کرده است؛ دوباره وارد شوید.');
    u.role = String(current.obj.role);
    u.school_id = current.obj.school_id;
    u.name = current.obj.name;
    u.username = current.obj.username;
    if (u.role === 'admin') u.role = 'senior';
    if (roles && roles.length && roles.indexOf(u.role) < 0) {
      throw new Error('شما مجوز انجام این عملیات را ندارید.');
    }
    return u;
  } catch (_) {
    throw new Error('نشست ورود قابل بررسی نیست؛ دوباره وارد سامانه شوید.');
  }
}

/* ---------- CORE SEED SAFETY ---------- */
function ensureCoreData_() {
  const cache=CacheService.getScriptCache();
  if(cache.get('core_ready_v24')==='1') return;
  // Keep the backend self-healing: every API call makes sure the canonical
  // schools, managers and expense categories exist, without deleting data.
  const schools = sheet_('Schools');
  const existingSchools = {};
  rows_('Schools').forEach(x => existingSchools[String(x.obj.id)] = x.obj);
  SCHOOLS.forEach(x => {
    if (!existingSchools[String(x[0])]) schools.appendRow([x[0],x[1],x[2],x[3],now_()]);
  });
  const cats = sheet_('ExpenseCategories');
  const existingCats = {};
  rows_('ExpenseCategories').forEach(x => existingCats[String(x.obj.name||'').trim()] = true);
  DEFAULT_CATEGORIES.forEach(name => {
    if(!existingCats[String(name).trim()]) cats.appendRow([nextId_('ExpenseCategories'),name,true,now_()]);
  });

  // Data migrations are explicit maintenance tasks, never side effects of login/read.
  cache.put('core_ready_v24','1',300);
}

/* ---------- SCHOOLS ---------- */

function schools_(b) {
  ensureStructure_();
  const u=auth_(b);
  const posMap={};
  rows_('Settings').forEach(x=>{const key=String(x.obj.key||'');if(key.indexOf('pos_terminal_')===0)posMap[key.slice('pos_terminal_'.length)]=String(x.obj.value||'');});
  const data=rows_('Schools').map(x=>Object.assign({},x.obj,{pos_terminal_number:posMap[String(x.obj.id)]||''})).filter(x=>String(x.active)!=='false');
  if(u.role!=='senior' && u.role!=='admin') return {success:true,data:data.filter(x=>userCanAccessSchool_(u,x.id))};
  return {success:true,data:data};
}

const SCHOOL_EDITABLE_=['name','code','active','petty_cash_card','type','moeen_code','expense_kol_code','income_moeen_code','tafsili_code'];
function schoolAdd_(b){
  auth_(b,['senior','admin']); ensureStructure_();
  const id=nextId_('Schools');
  const obj={id:id,created_at:now_(),active:b.active!==false};
  SCHOOL_EDITABLE_.forEach(k=>{ if(k!=='active') obj[k]=b[k]===undefined||b[k]===null?'':String(b[k]); });
  // Written by header name: the live sheet's column order differs from HEADERS.
  appendObj_('Schools',obj); schoolAccMemo_=null;
  if(b.pos_terminal_number!==undefined) saveSetting_('pos_terminal_'+String(id),String(b.pos_terminal_number||'').trim());
  return {success:true,id:id};
}
function schoolUpdate_(b){
  auth_(b,['senior','admin']); ensureStructure_();
  const hit=findRow_('Schools',b.id); if(!hit) throw new Error('مدرسه یافت نشد.');
  const patch={};
  SCHOOL_EDITABLE_.forEach(k=>{ if(b[k]!==undefined&&b[k]!==null) patch[k]=(k==='active')?b[k]:String(b[k]); });
  patchRow_('Schools',hit.row,patch); schoolAccMemo_=null;
  if(b.pos_terminal_number!==undefined) saveSetting_('pos_terminal_'+String(hit.obj.id),String(b.pos_terminal_number||'').trim());
  return {success:true};
}
function schoolDelete_(b){ auth_(b,['senior','admin']); const hit=findRow_('Schools',b.id); if(!hit) throw new Error('مدرسه یافت نشد.'); sheet_('Schools').getRange(hit.row,4).setValue(false); return {success:true}; }

/** Staff change counter. Spreadsheet.getLastUpdated() is Drive's modified time and can lag by minutes, so
 *  phones comparing only that stamp kept skipping the download of edited staff. Every staff write bumps this
 *  counter and sync_stamp includes it, so all other devices see the change on their next check. */
function bumpStaffRev_(){
  try{ PropertiesService.getScriptProperties().setProperty('staff_rev',String(Date.now())+'.'+Math.floor(Math.random()*1000)); }catch(_){}
}
function staffRev_(){
  try{ return String(PropertiesService.getScriptProperties().getProperty('staff_rev')||''); }catch(_){ return ''; }
}
function staffSchoolIds_(o){
  if(!o) return [];
  const raw=(o.school_ids!==undefined && String(o.school_ids).trim()!=='')?String(o.school_ids):String(o.school_id||'');
  const seen={}; const out=[];
  raw.split(/[;,，；\s]+/).forEach(x=>{
    const s=String(x||'').trim();
    if(s && s.toLowerCase()!=='all' && !seen[s]){ seen[s]=true; out.push(s); }
  });
  if(!out.length && o.school_id!==undefined && String(o.school_id).trim() && String(o.school_id).trim().toLowerCase()!=='all'){
    out.push(String(o.school_id).trim());
  }
  return out;
}
function userCanAccessStaff_(u,o){
  if(isSenior_(u)) return true;
  if(!o) return false;
  if(truthy_(o.is_all_schools) || String(o.school_id||'').trim().toLowerCase()==='all') return true;
  const staffSchools=staffSchoolIds_(o);
  const mySchools=userSchoolIds_(u);
  return staffSchools.some(s=>mySchools.indexOf(s)>=0);
}
function userCanManageStaff_(u,o){
  if(isSenior_(u)) return true;
  if(!o) return false;
  if(truthy_(o.is_all_schools) || String(o.school_id||'').trim().toLowerCase()==='all') return false;
  const staffSchools=staffSchoolIds_(o);
  const mySchools=userSchoolIds_(u);
  return staffSchools.some(s=>mySchools.indexOf(s)>=0);
}
function normalizeStaffNid_(val){
  const d=digits_(val||'');
  return d.length>=7 && d.length<10 ? ('0000000000'+d).slice(-10) : d;
}
function findStaffByNationalId_(nid){
  const target=normalizeStaffNid_(nid);
  if(!target) return null;
  const all=rows_('Staff');
  for(let i=0;i<all.length;i++){
    if(String(all[i].obj.active)==='false') continue;
    if(normalizeStaffNid_(all[i].obj.national_id)===target) return all[i];
  }
  return null;
}
function staffSchoolsResolution_(b,u,existingObj){
  const senior=isSenior_(u);
  const mySchools=userSchoolIds_(u);
  let wantAll=b.is_all_schools!==undefined?truthy_(b.is_all_schools):(existingObj?truthy_(existingObj.is_all_schools):false);
  if(!senior && wantAll) throw new Error('تعیین وضعیت کل مجموعه فقط توسط مدیر ارشد مجاز است.');
  const rawList=b.school_ids!==undefined?staffSchoolIds_({school_ids:b.school_ids}):(b.school_id!==undefined?staffSchoolIds_({school_id:b.school_id}):(existingObj?staffSchoolIds_(existingObj):[]));
  if(wantAll){
    const allIds=rows_('Schools').filter(x=>String(x.obj.active)!=='false').map(x=>String(x.obj.id));
    const primary=rawList[0]||(existingObj&&String(existingObj.school_id))||allIds[0]||'1';
    return {isAll:true,schoolId:primary,schoolIds:allIds,schoolName:'در کل مجموعه'};
  }
  let finalIds;
  if(senior){
    finalIds=rawList.length?rawList:(existingObj?staffSchoolIds_(existingObj):[]);
  }else if(!existingObj){
    if(rawList.some(id=>mySchools.indexOf(id)<0)) throw new Error('شما فقط مجاز به ثبت پرسنل برای مدارس تحت مدیریت خود هستید.');
    finalIds=rawList.length?rawList:(mySchools.length?[mySchools[0]]:[]);
  }else{
    const curIds=staffSchoolIds_(existingObj);
    const foreignIds=curIds.filter(id=>mySchools.indexOf(id)<0);
    const requestedMine=(b.school_ids!==undefined||b.school_id!==undefined)?rawList.filter(id=>mySchools.indexOf(id)>=0):curIds.filter(id=>mySchools.indexOf(id)>=0);
    finalIds=[];
    requestedMine.concat(foreignIds).forEach(id=>{if(finalIds.indexOf(id)<0)finalIds.push(id);});
  }
  if(!finalIds.length) throw new Error('انتخاب حداقل یک مدرسه برای پرسنل الزامی است.');
  const names=finalIds.map(id=>schoolName_(id));
  return {isAll:false,schoolId:finalIds[0],schoolIds:finalIds,schoolName:names.join('، ')};
}
function staff_(b){
  ensureStructure_();
  const u=auth_(b);
  const schoolById={};rows_('Schools').forEach(s=>{schoolById[String(s.obj.id)]=String(s.obj.name||s.obj.id);});
  const data=rows_('Staff').map(x=>x.obj).filter(x=>String(x.active)!=='false').map(x=>{
    x.id=Number(x.id);
    x.is_all_schools=truthy_(x.is_all_schools)||String(x.school_id||'').trim().toLowerCase()==='all';
    const sids=staffSchoolIds_(x).map(n=>Number(n)).filter(n=>isFinite(n)&&n>0);
    x.school_id=sids[0]||Number(x.school_id)||1;
    x.school_ids=sids.length?sids.join(','):String(x.school_id);
    ['hourly_rate','base_salary','insurance_employer_share','insurance_employee_share','children_count','unmarried_daughters','under18_sons','hire_year','seniority_monthly_amount'].forEach(k=>{if(x[k]!==undefined&&x[k]!=='')x[k]=Number(x[k]||0);});
    x.active=x.active!==false && String(x.active)!=='false';
    if(!userCanAccessStaff_(u,x)) return null;
    if(x.is_all_schools) x.school_name='در کل مجموعه';
    else x.school_name=sids.map(id=>schoolById[String(id)]||String(id)).join('، ')||x.school_name||schoolById[String(x.school_id)]||String(x.school_id);
    return x;
  }).filter(Boolean);
  return {success:true,data:data};
}
function buildStaffRowObject_(b,resSchools,id,createdAt,photoUrl){
  const txt=k=>b[k]!==undefined&&b[k]!==null?String(b[k]).trim():'';
  const num=k=>Number(b[k]||0);
  return {
    id:id,
    school_id:resSchools.schoolId,
    school_ids:resSchools.schoolIds.join(','),
    is_all_schools:resSchools.isAll,
    school_name:resSchools.schoolName,
    photo_url:photoUrl||'',
    name:txt('name'),
    father_name:txt('father_name'),
    national_id:txt('national_id'),
    birth_date:txt('birth_date'),
    id_number:txt('id_number'),
    personnel_code:txt('personnel_code'),
    marital_status:txt('marital_status'),
    spouse_alive:txt('spouse_alive'),
    children_count:b.children_count!==undefined&&b.children_count!==''?num('children_count'):'',
    unmarried_daughters:b.unmarried_daughters!==undefined&&b.unmarried_daughters!==''?num('unmarried_daughters'):'',
    under18_sons:b.under18_sons!==undefined&&b.under18_sons!==''?num('under18_sons'):'',
    education_degree:txt('education_degree'),
    education_field:txt('education_field'),
    experience_years:txt('experience_years'),
    hire_year:num('hire_year'),
    seniority_monthly_amount:num('seniority_monthly_amount'),
    weekly_hours:txt('weekly_hours'),
    teaching_grade:txt('teaching_grade'),
    student_count:txt('student_count'),
    private_teaching:txt('private_teaching'),
    phone:txt('phone'),
    home_phone:txt('home_phone'),
    eitaa_phone:txt('eitaa_phone'),
    shad_phone:txt('shad_phone'),
    address:txt('address'),
    role_title:txt('role_title')||'آموزگار',
    contract_type:txt('contract_type')||'hourly',
    hourly_rate:num('hourly_rate'),
    base_salary:num('base_salary'),
    insurance_employer_share:num('insurance_employer_share'),
    insurance_employee_share:num('insurance_employee_share'),
    bank_card_or_sheba:txt('bank_card_or_sheba'),
    bank_account_number:txt('bank_account_number'),
    sheba_number:txt('sheba_number'),
    total_insurance_years:txt('total_insurance_years'),
    quran_school_insurance_years:txt('quran_school_insurance_years'),
    insurance_code:txt('insurance_code'),
    kol_code:txt('kol_code'),
    moeen_code:txt('moeen_code'),
    tafsili_code:txt('tafsili_code'),
    active:b.active!==false&&String(b.active)!=='false',
    created_at:createdAt,
    updated_at:now_()
  };
}
function staffAdd_(b){
  const u=auth_(b);
  if(!String(b.name||'').trim()) throw new Error('نام پرسنل/معلم الزامی است.');
  const resSchools=staffSchoolsResolution_(b,u,null);
  const id=nextId_('Staff');
  const img=saveAttachmentIfAny_(b,'staff',id,u.id);
  const photoUrl=(img&&img.url)||String(b.photo_url||'');
  const row=buildStaffRowObject_(b,resSchools,id,now_(),photoUrl);
  if(!isSenior_(u)){
    row.hourly_rate=0;
    row.base_salary=0;
    row.insurance_employer_share=0;
    row.insurance_employee_share=0;
    row.seniority_monthly_amount=0;
  }
  appendObj_('Staff',row);
  bumpStaffRev_();
  return {success:true,id:id,image_url:(img&&img.url)||photoUrl||''};
}
function staffUpdate_(b){
  const u=auth_(b);
  let hit=findRow_('Staff',b.id);
  if(!hit && b.national_id) hit=findStaffByNationalId_(b.national_id);
  if(!hit){
    if(truthy_(b.upsert) && String(b.name||'').trim()){
      return staffAdd_(b);
    }
    throw new Error('معلم/پرسنل یافت نشد.');
  }
  const r=hit.obj;
  if(!userCanManageStaff_(u,r)) throw new Error('دسترسی برای ویرایش این پرسنل مجاز نیست.');
  const resSchools=staffSchoolsResolution_(b,u,r);
  const patch={
    school_id:resSchools.schoolId,
    school_ids:resSchools.schoolIds.join(','),
    is_all_schools:resSchools.isAll,
    school_name:resSchools.schoolName,
    updated_at:now_()
  };
  let newPhotoUrl='';
  if(b.base64){
    const img=saveAttachmentIfAny_(b,'staff',r.id,u.id);
    if(img&&img.url){ patch.photo_url=img.url; newPhotoUrl=img.url; }
  }else if(b.photo_url!==undefined){
    patch.photo_url=String(b.photo_url===null?'':b.photo_url);
  }
  ['name','father_name','national_id','birth_date','id_number','personnel_code','marital_status','spouse_alive','education_degree','education_field','experience_years','weekly_hours','teaching_grade','student_count','private_teaching','phone','home_phone','eitaa_phone','shad_phone','address','role_title','contract_type','bank_card_or_sheba','bank_account_number','sheba_number','total_insurance_years','quran_school_insurance_years','insurance_code','kol_code','moeen_code','tafsili_code'].forEach(k=>{
    if(b[k]!==undefined) patch[k]=String(b[k]===null?'':b[k]).trim();
  });
  ['children_count','unmarried_daughters','under18_sons'].forEach(k=>{
    if(b[k]===undefined) return;
    patch[k]=(b[k]===''||b[k]===null)?'':Number(b[k]||0); // '' = the user emptied the field
  });
  if(b.hire_year!==undefined&&b.hire_year!=='') patch.hire_year=Number(b.hire_year);
  if(isSenior_(u)){
    ['hourly_rate','base_salary','insurance_employer_share','insurance_employee_share','seniority_monthly_amount'].forEach(k=>{
      if(b[k]!==undefined&&b[k]!=='') patch[k]=Number(b[k]||0);
    });
  }
  if(b.active!==undefined) patch.active=b.active!==false&&String(b.active)!=='false';
  patchRow_('Staff',hit.row,patch);
  bumpStaffRev_();
  return {success:true,id:Number(r.id),image_url:newPhotoUrl,photo_url:newPhotoUrl};
}
function staffDelete_(b){
  const u=auth_(b);
  let hit=findRow_('Staff',b.id);
  if(!hit && b.national_id) hit=findStaffByNationalId_(b.national_id);
  if(!hit) return {success:true,already_missing:true,detached:false};
  const r=hit.obj;
  if(!userCanManageStaff_(u,r)) throw new Error('دسترسی برای حذف این پرسنل مجاز نیست.');
  if(!isSenior_(u)){
    const mySchools=userSchoolIds_(u);
    const remaining=staffSchoolIds_(r).filter(id=>mySchools.indexOf(id)<0);
    if(remaining.length>0){
      const names=remaining.map(id=>schoolName_(id));
      patchRow_('Staff',hit.row,{
        school_id:remaining[0],
        school_ids:remaining.join(','),
        school_name:names.join('، '),
        updated_at:now_()
      });
      bumpStaffRev_();
      return {success:true,detached:true};
    }
  }
  patchRow_('Staff',hit.row,{active:false,updated_at:now_()});
  bumpStaffRev_();
  return {success:true,detached:false};
}

/* ---------- STUDENTS ---------- */

function students_(b) {
  const u=auth_(b);
  const studentRows=rows_('Students');
  let data=[];
  studentRows.forEach(hit=>{
    const x=hit.obj;
    if(String(x.active)==='false') return;
    // Excel/Sheets can drop leading zeroes from numeric identifiers. Recover the
    // canonical 10-digit national ID and 11-digit mobile where the pattern is known.
    const nid=normalizeNationalId_(x.national_id||'');
    const phone=normalizeImportedPhone_(x.phone||x.father_phone||x.mother_phone||'');
    const fatherPhone=normalizeImportedPhone_(x.father_phone||phone||'');
    const motherPhone=normalizeImportedPhone_(x.mother_phone||'');
    // Return normalized values only. Reads must never mutate spreadsheet data.
    x.phone=phone;x.father_phone=fatherPhone;x.mother_phone=motherPhone;x.national_id=nid;
    x.home_phone=String(x.home_phone||'').trim();
    x.class_name=String(x.class_name||'').trim();
    x.father_name=String(x.father_name||'').trim();
    x.birth_date=String(x.birth_date||'').trim();
    x.birth_place=String(x.birth_place||'').trim();
    x.shenasname_serial=String(x.shenasname_serial||'').trim();
    x.gender=String(x.gender||'').trim();
    x.address=String(x.address||'').trim();
    x.postal_code=String(x.postal_code||'').trim();
    x.notes=String(x.notes||'').trim();
    if(u.role!=='senior' && !userCanAccessSchool_(u,x.school_id)) return;
    if(b.school_id && String(x.school_id)!==String(b.school_id)) return;
    if(b.id && String(x.id)!==String(b.id)) return;
    if(b.q) {
      const normalizeStudentSearch_ = value => String(value===undefined||value===null?'':value)
        .normalize('NFKC').toLocaleLowerCase('fa')
        .replace(/[يىئ]/g,'ی').replace(/ك/g,'ک')
        .replace(/[أإآٱ]/g,'ا').replace(/[ۀة]/g,'ه').replace(/ؤ/g,'و')
        .replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[\u064B-\u065F\u0670\u0640\u200b-\u200f\u202a-\u202e\ufeff]/g,'')
        .replace(/[^\p{L}\p{N}]/gu,'');
      const q=normalizeStudentSearch_(b.q);
      const searchText=normalizeStudentSearch_([x.name,x.father_name,x.national_id,x.grade,x.class_name,x.phone,x.father_phone,x.mother_phone,x.home_phone,x.postal_code,x.address,x.notes].join(' '));
      if(q && searchText.indexOf(q)<0) return;
    }
    data.push(x);
  });
  const schoolNames={}; rows_('Schools').forEach(x=>schoolNames[String(x.obj.id)]=x.obj.name);
  data=data.map(x=>{ x.school_name=schoolNames[String(x.school_id)]||''; const nid=normalizeNationalId_(x.national_id||''); const phone=normalizeImportedPhone_(x.phone||''); const badNid=!/^\d{10}$/.test(nid); const badGrade=!normalizeGrade_(x.grade||''); const badPhone=String(phone||'').trim()!=='' && !/^0\d{10}$/.test(phone); x.national_id=nid; x.phone=phone; x.needs_fix=badNid||badGrade||badPhone; return x; });
  if(String(b.needs_fix||'').toLowerCase()==='1' || String(b.needs_fix||'').toLowerCase()==='true') data=data.filter(x=>x.needs_fix);
  return {success:true,data:data};
}

function normalizeStudentName_(value){ return String(value===undefined||value===null?'':value).normalize('NFC').trim(); }
function normalizeStudentText_(value){ return String(value===undefined||value===null?'':value).normalize('NFC').replace(/\s+/g,' ').trim(); }

function ensureStudentPhoneColumns_(){
  const sh=sheet_('Students');
  let headers=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getDisplayValues()[0].map(h=>String(h||'').trim());
  ['father_phone','mother_phone','class_name','father_name','birth_date','birth_place','shenasname_serial','gender','address','postal_code','home_phone','notes'].forEach(name=>{
    if(headers.indexOf(name)<0){ const col=sh.getLastColumn()+1; sh.getRange(1,col).setValue(name); headers.push(name); }
  });
  return headers;
}

function studentAdd_(b) {
  const lock=writeLock_();
  lock.waitLock(30000);
  try {
    const u=auth_(b);
    ensureCoreData_();
    ensureStudentPhoneColumns_();
    const schoolId=Number(b.school_id) || Number(userSchoolIds_(u)[0]) || 1;
    if(!userCanAccessSchool_(u,schoolId)) throw new Error('دسترسی به این مدرسه مجاز نیست.');
    const fullName=normalizeStudentName_(b.name);
    if(!fullName) throw new Error('نام و نام خانوادگی دانش‌آموز الزامی است.');

    let nid=digits_(b.national_id || '');
    if(nid && nid.length < 10) nid = nid.padStart(10, '0');
    const fatherPhone=normalizeImportedPhone_(b.father_phone!==undefined ? b.father_phone : b.phone || '');
    const motherPhone=normalizeImportedPhone_(b.mother_phone || '');
    const phone=normalizeImportedPhone_(b.phone || fatherPhone || motherPhone || '');
    [fatherPhone,motherPhone].forEach(p=>{ if(p && !/^0\d{10}$/.test(p)) throw new Error('شماره تلفن پدر یا مادر باید ۱۱ رقم و با ۰ شروع شود.'); });

    const existingRows=rows_('Students');
    const existing=nid ? existingRows.find(x=>normalizeNationalId_(x.obj.national_id || '')===nid) : null;
    const requestedId=Number(b.id)||0;
    if(existing) {
      // Idempotent retry: if this exact student ID already exists, return success.
      // A different student ID using the same national ID must be rejected, never overwritten.
      if (requestedId > 0 && String(existing.obj.id) === String(requestedId)) {
        return {success:true,id:existing.obj.id,duplicate:true,message:'این دانش‌آموز قبلاً ثبت شده است.'};
      }
      throw new Error('این کد ملی قبلاً برای دانش‌آموز دیگری ثبت شده است.');
    }

    // BUG FIX: `id` was never defined here, so every student_add failed with
    // "id is not defined". Honour the client's id only when it is still free.
    const requestedFree = requestedId > 0 && !rows_('Students',true).some(x=>String(x.obj.id)===String(requestedId));
    const id = requestedFree ? requestedId : nextId_('Students');
    const grade=normalizeGrade_(b.grade || 'اول');
    const codes=studentAccountCodes_(id, grade, schoolId, nid);
    const className=normalizeStudentText_(b.class_name||'');
    const fatherName=normalizeStudentText_(b.father_name||'');
    const birthDate=normalizeStudentText_(b.birth_date||'');
    const birthPlace=normalizeStudentText_(b.birth_place||'');
    const shenasnameSerial=normalizeStudentText_(b.shenasname_serial||'');
    const gender=normalizeStudentText_(b.gender||'');
    const address=normalizeStudentText_(b.address||'');
    const postalCode=digits_(b.postal_code||'');
    const homePhone=normalizeStudentText_(b.home_phone||'');
    const notes=normalizeStudentText_(b.notes||'');
    const sh=sheet_('Students');
    try { sh.getRange(2, 2, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat('@'); sh.getRange(2, 4, Math.max(1, sh.getMaxRows() - 1), 2).setNumberFormat('@'); } catch(_) {}
    const createdAt=now_();
    sh.appendRow([id]);
    const appendedRow=sh.getLastRow();
    updateRow_('Students',appendedRow,[
      id,fullName,grade,phone,nid,String(schoolId),codes.kol,codes.moeen,codes.tafsili,true,createdAt,fatherPhone,motherPhone,
      className,fatherName,birthDate,birthPlace,shenasnameSerial,gender,address,postalCode,homePhone,notes
    ]);
    try { const nameCol=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].indexOf('name')+1; if(nameCol>0) sh.getRange(appendedRow,nameCol).setNumberFormat('@').setValue(fullName); } catch(_) {}
    SpreadsheetApp.flush();
    return {
      success:true,
      id:id,
      student:{
        id:id,
        name:fullName,
        grade:grade,
        class_name:className,
        father_name:fatherName,
        phone:phone,
        father_phone:fatherPhone,
        mother_phone:motherPhone,
        home_phone:homePhone,
        national_id:nid,
        shenasname_serial:shenasnameSerial,
        birth_date:birthDate,
        birth_place:birthPlace,
        gender:gender,
        address:address,
        postal_code:postalCode,
        notes:notes,
        school_id:schoolId,
        kol_code:codes.kol,
        moeen_code:codes.moeen,
        tafsili_code:codes.tafsili,
        active:true
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function studentsImport_(b) {
  const lock=writeLock_();
  lock.waitLock(30000);
  try {
    const u=auth_(b);
    ensureCoreData_();
    const sheetHeaders=ensureStudentPhoneColumns_();
    const schoolId=(u.role==='senior' || u.role==='admin') ? String(b.school_id||'') : (userCanAccessSchool_(u,b.school_id)?String(b.school_id||''):(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:''));
    if(!schoolId) throw new Error('مدرسه برای ورود دانش‌آموزان مشخص نشده است.');
    if(!b.base64 && !Array.isArray(b.students)) throw new Error('اطلاعات دانش‌آموزان ارسال نشده است.');

    const isUpsert=String(b.mode||'').toLowerCase()==='upsert' || b.update_existing===true || String(b.update_existing||'').toLowerCase()==='true';
    const imported=Array.isArray(b.students) ? b.students.map((s,i)=>({
      row_number:i+1,
      name:s.name,
      first_name:'',
      last_name:'',
      national_id:s.national_id,
      grade:s.grade,
      class_name:s.class_name,
      father_name:s.father_name,
      phone:s.phone,
      father_phone:s.father_phone,
      mother_phone:s.mother_phone,
      home_phone:s.home_phone,
      shenasname_serial:s.shenasname_serial,
      birth_date:s.birth_date,
      birth_place:s.birth_place,
      gender:s.gender,
      address:s.address,
      postal_code:s.postal_code,
      notes:s.notes,
      school_id:s.school_id
    })) : readStudentXlsx_(b.base64);
    if(!imported.length) throw new Error('هیچ دانش‌آموز قابل خواندن از فایل Excel پیدا نشد.');

    let added=0, updated=0, skipped=0, invalid=0, updatedPhones=0;
    let validNid=0, invalidNid=0, validGrade=0, invalidGrade=0, missingName=0;
    const gradeCounts={};
    const gradeSamples=[];
    const reasons=[];
    const invalidStudents=[];
    const existing=rows_('Students').map(x=>x.obj);
    const studentsSheet=sheet_('Students');
    try { studentsSheet.getRange(2,4,Math.max(1,studentsSheet.getMaxRows()-1),2).setNumberFormat('@'); } catch(ignoreFormat) {}
    const seen=Object.create(null);
    const existingByNid=Object.create(null), existingByInvalidKey=Object.create(null);
    const invalidKeyOf=(name,nid,phone,grade,school)=>(String(name||'').trim()+'|'+digits_(nid||'')+'|'+digits_(phone||'')+'|'+normalizeGrade_(grade||'')+'|'+String(school||'')).toLowerCase();
    existing.forEach(x=>{
      const n=normalizeNationalId_(x.national_id||'');
      if(/^\d{10}$/.test(n) && !existingByNid[n]) existingByNid[n]=x;
      const k=invalidKeyOf(x.name,x.national_id,x.phone,x.grade,x.school_id);
      if(!existingByInvalidKey[k]) existingByInvalidKey[k]=x;
    });
    const canonicalStudentHeaders=HEADERS.Students;
    const toHeaderAlignedRow=function(canonicalValues){
      const rowArr=new Array(sheetHeaders.length).fill('');
      canonicalStudentHeaders.forEach(function(hName,cIdx){
        const targetIdx=sheetHeaders.indexOf(hName);
        if(targetIdx>=0 && canonicalValues[cIdx]!==undefined) rowArr[targetIdx]=canonicalValues[cIdx];
      });
      return rowArr;
    };
    const rowsToAppend=[];
    let nextStudentId=nextId_('Students');

    imported.forEach((r,idx)=>{
      const rowNo=Number(r.row_number||idx+1);
      const first=String(r.first_name||'').trim();
      const last=String(r.last_name||'').trim();
      const name=normalizeStudentName_(r.name||[first,last].filter(Boolean).join(' ')).replace(/\s+/g,' ').trim();
      const nid=normalizeNationalId_(r.national_id||'');
      const grade=normalizeGrade_(r.grade||'');
      const rowErrors=[];
      if(name){} else { missingName++; }
      const rawGrade=String(r.grade||'').trim();
      if(rawGrade && gradeSamples.length<12) gradeSamples.push({row:rowNo,raw:rawGrade,normalized:grade});
      if(grade) { validGrade++; gradeCounts[grade]=(gradeCounts[grade]||0)+1; } else { invalidGrade++; }

      if(!name) { rowErrors.push('نام خالی'); }
      if(!grade) { rowErrors.push('پایه/کلاس نامعتبر یا خالی'); }

      const rowSchoolId=String(r.school_id||schoolId||userSchoolIds_(u)[0]||'');
      if(!userCanAccessSchool_(u,rowSchoolId)){rowErrors.push('مدرسه انتخاب‌شده خارج از دسترسی مدیر است'); invalid++; return;}
      const inFatherPhone=normalizeImportedPhone_(r.father_phone||r.phone||'');
      const inMotherPhone=normalizeImportedPhone_(r.mother_phone||'');
      const inPhone=normalizeImportedPhone_(r.phone||inFatherPhone||inMotherPhone||'');
      const inClassName=normalizeStudentText_(r.class_name||'');
      const inFatherName=normalizeStudentText_(r.father_name||'');
      const inBirthDate=normalizeStudentText_(r.birth_date||'');
      const inBirthPlace=normalizeStudentText_(r.birth_place||'');
      const inSerial=normalizeStudentText_(r.shenasname_serial||'');
      const inGender=normalizeStudentText_(r.gender||'');
      const inAddress=normalizeStudentText_(r.address||'');
      const inPostal=digits_(r.postal_code||'');
      const inHomePhone=normalizeStudentText_(r.home_phone||'');
      const inNotes=normalizeStudentText_(r.notes||'');

      const invalidKey=(name+'|'+nid+'|'+digits_(r.phone||'')+'|'+grade+'|'+rowSchoolId).toLowerCase();
      if(!/^\d{10}$/.test(nid)) {
        invalidNid++;
        rowErrors.push('کد ملی نامعتبر ('+(nid ? nid.length+' رقمی' : 'خالی')+')');
        if(seen['bad:'+invalidKey] || existingByInvalidKey[invalidKey]){
          skipped++; reasons.push('ردیف '+rowNo+' — '+name+' — رکورد نامعتبر تکراری'); return;
        }
        seen['bad:'+invalidKey]=true;
      } else if(seen[nid]) {
        skipped++; reasons.push('ردیف '+rowNo+' — '+name+' — کد ملی تکراری در فایل'); return;
      } else if(existingByNid[nid]) {
        seen[nid]=true;
        const match=existingByNid[nid];
        if(isUpsert && (u.role==='senior' || u.role==='admin' || userCanAccessSchool_(u,match.school_id))) {
          const hit=findRow_('Students',match.id);
          if(hit) {
            const m=hit.obj;
            const nextName=name || m.name;
            const nextGrade=grade || normalizeGrade_(m.grade||'') || String(m.grade||'اول');
            const nextFather=(inFatherPhone && /^0\d{10}$/.test(inFatherPhone)) ? inFatherPhone : normalizeImportedPhone_(m.father_phone||m.phone||'');
            const nextMother=(inMotherPhone && /^0\d{10}$/.test(inMotherPhone)) ? inMotherPhone : normalizeImportedPhone_(m.mother_phone||'');
            const nextPhone=(inPhone && /^0\d{10}$/.test(inPhone)) ? inPhone : (nextFather || nextMother || normalizeImportedPhone_(m.phone||''));
            const codes=studentAccountCodes_(m.id,nextGrade,rowSchoolId,nid);
            const nextRow=[
              m.id,
              nextName,
              nextGrade,
              nextPhone,
              nid,
              rowSchoolId,
              codes.kol,
              codes.moeen,
              codes.tafsili,
              true,
              m.created_at||now_(),
              nextFather,
              nextMother,
              inClassName || normalizeStudentText_(m.class_name||''),
              inFatherName || normalizeStudentText_(m.father_name||''),
              inBirthDate || normalizeStudentText_(m.birth_date||''),
              inBirthPlace || normalizeStudentText_(m.birth_place||''),
              inSerial || normalizeStudentText_(m.shenasname_serial||''),
              inGender || normalizeStudentText_(m.gender||''),
              inAddress || normalizeStudentText_(m.address||''),
              inPostal || normalizeStudentText_(m.postal_code||''),
              inHomePhone || normalizeStudentText_(m.home_phone||''),
              inNotes || normalizeStudentText_(m.notes||'')
            ];
            try { studentsSheet.getRange(hit.row,2,1,1).setNumberFormat('@'); studentsSheet.getRange(hit.row,4,1,2).setNumberFormat('@'); } catch(_) {}
            updateRow_('Students',hit.row,nextRow);
            updated++;
            reasons.push('ردیف '+rowNo+' — '+nextName+' — بروزرسانی کامل اطلاعات انجام شد');
            return;
          }
        }
        // Fallback when not in upsert mode: repair missing mobile numbers only.
        if(inPhone && /^0\d{10}$/.test(inPhone)){
          const phoneMatch=!digits_(match.phone||'') ? match : null;
          if(phoneMatch){
            const hit=findRow_('Students',phoneMatch.id);
            if(hit){
              const m=hit.obj;
              updateRow_('Students',hit.row,[m.id,m.name,m.grade,inPhone,m.national_id,m.school_id,m.kol_code,m.moeen_code,m.tafsili_code,m.active,m.created_at,inFatherPhone||inPhone,m.mother_phone||'']);
              phoneMatch.phone=inPhone;
              updatedPhones++;
            }
          }
        }
        skipped++; reasons.push('ردیف '+rowNo+' — '+name+' — کد ملی تکراری'+(inPhone?' (شماره موبایل بررسی/اصلاح شد)':'')); return;
      } else { validNid++; }

      if(!name) {
        invalid++;
        reasons.push('ردیف '+rowNo+' — نام خالی — دانش‌آموز ساخته نشد');
        return;
      }

      const storedGrade=grade || String(r.grade||'').trim() || 'نیازمند اصلاح';
      const id=nextStudentId++;
      const codes=studentAccountCodes_(id,storedGrade,rowSchoolId,nid);
      rowsToAppend.push(toHeaderAlignedRow([
        id,name,storedGrade,inPhone,nid,rowSchoolId,
        codes.kol,codes.moeen,codes.tafsili,true,now_(),inFatherPhone,inMotherPhone,
        inClassName,inFatherName,inBirthDate,inBirthPlace,inSerial,inGender,inAddress,inPostal,inHomePhone,inNotes
      ]));
      const newRecord={id:id,name:name,grade:storedGrade,phone:inPhone,national_id:nid,school_id:rowSchoolId};
      if(/^\d{10}$/.test(nid)) existingByNid[nid]=newRecord;
      else existingByInvalidKey[invalidKey]=newRecord;
      if(/^\d{10}$/.test(nid)) seen[nid]=true;
      added++;

      if(rowErrors.length) {
        invalid++;
        const reasonText=rowErrors.join('، ');
        reasons.push('ردیف '+rowNo+' — '+name+' — '+reasonText+' — دانش‌آموز ساخته شد و باید اصلاح شود');
        invalidStudents.push({
          student_id:id,
          row:rowNo,
          name:name,
          grade:storedGrade,
          national_id:nid,
          reason:reasonText
        });
      }
    });

    const writeStartedAt=Date.now();
    if(rowsToAppend.length){
      const firstRow=studentsSheet.getLastRow()+1;
      studentsSheet.getRange(firstRow,1,rowsToAppend.length,sheetHeaders.length).setValues(rowsToAppend);
    }
    const writeMs=Date.now()-writeStartedAt;
    return {
      success:true,
      upsert_supported:true,
      added:added,
      updated:updated,
      skipped:skipped,
      updated_phones:updatedPhones,
      invalid:invalid,
      total:imported.length,
      message: isUpsert
        ? 'بروزرسانی و ورود گروهی دانش‌آموزان با موفقیت انجام شد.'
        : 'ورود Excel انجام شد. موارد نامعتبر نیز ساخته شدند تا بعداً قابل اصلاح باشند.',
      details:reasons.slice(0,20),
      invalid_students:invalidStudents,
      diagnostics:{parsed:imported.length,valid_nid:validNid,invalid_nid:invalidNid,valid_grade:validGrade,invalid_grade:invalidGrade,missing_name:missingName,grade_counts:gradeCounts,grade_samples:gradeSamples,backend_version:'2026.12.17-student-upsert-full',write_mode:'setValues-batch',write_ms:writeMs}
    };
  } finally {
    lock.releaseLock();
  }
}

// Accounting codes follow the school CODE read from the Schools sheet (never the numeric id), so a
// school edited/re-ordered in the sheet or the phone keeps the same accounts.
const SCHOOL_ACC_BY_CODE_={
  NOOR1:{tuition:'3',expense:'68',income:'1',legacy:1}, NOOR2:{tuition:'4',expense:'69',income:'2',legacy:2},
  TEBYAN1:{tuition:'1',expense:'70',income:'3',legacy:3}, TEBYAN2:{tuition:'2',expense:'71',income:'4',legacy:4},
  MAHD1:{tuition:'10',expense:'73',income:'10',legacy:5}, MAHD2:{tuition:'11',expense:'75',income:'8',legacy:6},
  MAHD3:{tuition:'12',expense:'76',income:'5',legacy:7}, MAHD4:{tuition:'14',expense:'78',income:'7',legacy:8},
  MAHD5:{tuition:'9',expense:'74',income:'9',legacy:9}, MAHD6:{tuition:'13',expense:'77',income:'6',legacy:0}
};
let schoolAccMemo_=null;
function schoolAcc_(schoolId){
  // Memoised per execution: callers loop over thousands of students.
  if(!schoolAccMemo_){schoolAccMemo_={};rows_('Schools').forEach(x=>{
    const code=String(x.obj.code||'').trim().toUpperCase();
    schoolAccMemo_[String(x.obj.id)]={row:x.obj,acc:SCHOOL_ACC_BY_CODE_[code]||null};
  });}
  return schoolAccMemo_[String(schoolId)]||{row:null,acc:null};
}
function schoolMoeen_(schoolId){
  const x=schoolAcc_(schoolId);
  if(x.acc) return x.acc.tuition;
  return x.row?String(x.row.moeen_code||''):'';
}
function studentAccountCodes_(studentId,grade,schoolId,nationalId){
  return {kol:'67',moeen:schoolMoeen_(schoolId),tafsili:String(nationalId||'').trim()};
}
function normalizeGrade_(v){
  let x=String(v===undefined||v===null?'':v);
  x=x.replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
       .replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
       .replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[ۀة]/g,'ه')
       .replace(/[ـ]/g,'')
       .replace(/[\u200c\u200d\u200f\u202a-\u202e]/g,'')
       .replace(/[()\[\]{}،,.:؛;\-_\/\\]/g,' ')
       .replace(/\s+/g,' ').trim();
  const compact=x.replace(/\s/g,'');
  // Keep the two preschool levels distinct. Older versions collapsed both into "مهد",
  // which caused the selected grade to be lost in Google Sheets.
  const preschoolOne=['پیشیک','پیش۱','پیش1','پیشدبستانی۱','پیشدبستانی1','پیشدبستانیک'];
  const preschoolTwo=['پیشدو','پیش۲','پیش2','پیشدبستانی۲','پیشدبستانی2','پیشدبستانیدو'];
  if(preschoolOne.indexOf(compact)>=0) return 'پیش یک';
  if(preschoolTwo.indexOf(compact)>=0) return 'پیش دو';
  const map={
    'مهد':'مهد','مهدکودک':'مهد','مهدکودکی':'مهد',
    'پیشدبستانی':'مهد','پیشدبستان':'مهد',
    'اول':'اول','دوم':'دوم','سوم':'سوم','چهارم':'چهارم','پنجم':'پنجم','ششم':'ششم',
    'پایه1':'اول','پایه2':'دوم','پایه3':'سوم','پایه4':'چهارم','پایه5':'پنجم','پایه6':'ششم',
    'کلاس1':'اول','کلاس2':'دوم','کلاس3':'سوم','کلاس4':'چهارم','کلاس5':'پنجم','کلاس6':'ششم',
    '1':'اول','2':'دوم','3':'سوم','4':'چهارم','5':'پنجم','6':'ششم',
    'اولابتدایی':'اول','دومابتدایی':'دوم','سومابتدایی':'سوم','چهارمابتدایی':'چهارم','پنجمابتدایی':'پنجم','ششمابتدایی':'ششم'
  };
  if(map[compact]) return map[compact];
  if(/^(مهد|پیشدبستان)/.test(compact)) return 'مهد';
  const words={'اول':'اول','دوم':'دوم','سوم':'سوم','چهارم':'چهارم','پنجم':'پنجم','ششم':'ششم'};
  for(const k in words) if(compact.indexOf(k)>=0) return words[k];
  const m=compact.match(/(?:پایه|کلاس)?([1-6])(?:ابتدایی)?$/);
  if(m) return map[m[1]]||'';
  return '';
}

function readStudentXlsx_(base64) {
  let clean=String(base64||'').trim();
  if(clean.indexOf(',')>=0) clean=clean.substring(clean.indexOf(',')+1);
  clean=clean.replace(/\s/g,'');
  let bytes;
  try { bytes=Utilities.base64Decode(clean); } catch(e) { throw new Error('محتوای فایل Excel معتبر نیست.'); }
  if(!bytes || bytes.length<4 || bytes[0]!==80 || bytes[1]!==75) throw new Error('فایل انتخاب‌شده XLSX معتبر نیست یا فایل کامل ارسال نشده است.');
  // XLSX یک ZIP واقعی است؛ نوع Blob را صریحاً ZIP می‌کنیم تا Utilities.unzip
  // به MIME انتخاب‌شده توسط Android وابسته نباشد.
  const blob=Utilities.newBlob(bytes,'application/zip','students.xlsx');
  blob.setContentType('application/zip');
  let files;
  try { files=Utilities.unzip(blob); } catch(e) { throw new Error('خواندن فایل Excel انجام نشد. فایل باید XLSX معتبر باشد.'); }
  const by={}; files.forEach(f=>by[f.getName()]=f);
  const shared=[];
  if(by['xl/sharedStrings.xml']) {
    const root=XmlService.parse(by['xl/sharedStrings.xml'].getDataAsString()).getRootElement();
    root.getChildren().forEach(si=>{ let txt=''; si.getDescendants().forEach(n=>{ if(n.getType()===XmlService.ContentTypes.TEXT) txt+=n.asText(); }); shared.push(txt); });
  }
  const sheet=by['xl/worksheets/sheet1.xml']; if(!sheet) throw new Error('برگه اول Excel پیدا نشد.');
  const root=XmlService.parse(sheet.getDataAsString()).getRootElement();
  const sheetData=root.getChildren().filter(x=>x.getName()==='sheetData')[0]; if(!sheetData) return [];
  const rows=[];
  sheetData.getChildren().filter(x=>x.getName()==='row').forEach(row=>{
    const cells={};
    row.getChildren().filter(x=>x.getName()==='c').forEach(c=>{
      const ref=String(c.getAttribute('r').getValue()); const col=ref.replace(/\d/g,'');
      const vEl=c.getChildren().filter(x=>x.getName()==='v')[0]; let v=vEl?vEl.getText():'';
      const typ=c.getAttribute('t');
      if(typ && typ.getValue()==='s' && v!=='') v=shared[Number(v)]||'';
      if(typ && typ.getValue()==='inlineStr'){ const is=c.getChildren().filter(x=>x.getName()==='is')[0]; v=is?is.getDescendants().filter(n=>n.getType()===XmlService.ContentTypes.TEXT).map(n=>n.asText()).join(''):''; }
      cells[col]=v;
    });
    rows.push(cells);
  });
  if(rows.length<2) return [];

  const norm=x=>String(x||'').replace(/[\u200c\u200f\u202a-\u202e]/g,'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,'').trim();
  let headerIndex=-1;
  for(let i=0;i<Math.min(rows.length,20);i++){
    const vals=Object.keys(rows[i]).map(k=>norm(rows[i][k]));
    if(vals.indexOf('نام')>=0 && vals.indexOf('نامخانوادگی')>=0){ headerIndex=i; break; }
  }
  if(headerIndex<0) throw new Error('ردیف عنوان‌های «نام» و «نام خانوادگی» در فایل Excel پیدا نشد.');

  const header=rows[headerIndex]; const map={};
  Object.keys(header).forEach(k=>{ const h=norm(header[k]); if(h) map[h]=k; });
  const nameCol=map['نام'];
  const lastCol=map['نامخانوادگی'];
  const nidCol=map['کدملی'];
  const phoneCol=map['شمارهدی']||map['شمارهتلفن']||map['موبایل']||map['شمارهتماس']||
     map['شمارهموبایل']||map['تلفنهمراه']||map['موبایلولی']||map['شمارههمراه']||map['تلفن']||map['شمارهتماسهمراه']||map['شمارههمراهولی']||
     Object.keys(map).filter(h=>h.indexOf('موبایل')>=0||h.indexOf('تلفنهمراه')>=0||h.indexOf('شمارههمراه')>=0).map(h=>map[h])[0];
  const gradeCol=map['کلاس']||map['پایه']||map['پایهدبستان']||map['پایهتحصیلی'];
  const birthCol=map['تاریختولد'];
  if(!nameCol || !lastCol) throw new Error('ستون‌های «نام» و «نام خانوادگی» پیدا نشدند.');
  if(!nidCol) throw new Error('ستون «کد ملی» در فایل Excel پیدا نشد.');

  const out=[];
  for(let i=headerIndex+1;i<rows.length;i++){
    const r=rows[i];
    const first=String(r[nameCol]||'').trim();
    const last=String(r[lastCol]||'').trim();
    if(!first && !last) continue;
    const name=[first,last].filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
    const rawNid=String(r[nidCol]||'').trim();
    const nationalId=digits_(rawNid);
    // A non-empty national-ID cell containing no digits usually means the source row
    // is malformed or its columns shifted. Do not create a misleading student record.
    if(rawNid && !nationalId) continue;
    if(nationalId.length>10) continue;
    out.push({
      first_name:first,
      last_name:last,
      name:name,
      national_id:nationalId,
      phone:phoneCol?normalizeImportedPhone_(r[phoneCol]):'',
      grade:gradeCol?String(r[gradeCol]||'').trim():'',
      birth_date:birthCol?String(r[birthCol]||'').trim():'',
      row_number:i+1
    });
  }
  return out;
}

function normalizeNationalId_(value){
  let n=digits_(value==null?'':value);
  // Numeric Excel cells may lose leading zeroes; national IDs are exactly 10 digits.
  if(n && n.length<10 && n.length<=10) n=n.padStart(10,'0');
  return n;
}
function normalizeImportedPhone_(value){
  let p=digits_(value||'');
  // Excel/Sheets may store a leading-zero mobile as a 10-digit numeric value.
  if(/^9\d{9}$/.test(p)) p='0'+p;
  return p;
}
function importBankXlsx_(base64,schoolId){
  let clean=String(base64); if(clean.indexOf(',')>=0) clean=clean.substring(clean.indexOf(',')+1);
  const blob=Utilities.newBlob(Utilities.base64Decode(clean),'application/zip','bank.xlsx');
  const files=Utilities.unzip(blob); const by={}; files.forEach(f=>by[f.getName()]=f);
  const shared=[]; if(by['xl/sharedStrings.xml']){const sr=XmlService.parse(by['xl/sharedStrings.xml'].getDataAsString()).getRootElement();sr.getChildren().forEach(si=>{let txt='';si.getDescendants().forEach(n=>{if(n.getType()===XmlService.ContentTypes.TEXT)txt+=n.asText();});shared.push(txt);});}
  const sheet=by['xl/worksheets/sheet1.xml']; if(!sheet) throw new Error('برگه اول Excel پیدا نشد.');
  const root=XmlService.parse(sheet.getDataAsString()).getRootElement(); const sd=root.getChildren().filter(x=>x.getName()==='sheetData')[0]; if(!sd) return {added:0,skipped:0};
  const out=[]; sd.getChildren().filter(x=>x.getName()==='row').forEach(row=>{const c={};row.getChildren().filter(x=>x.getName()==='c').forEach(cell=>{const ref=String(cell.getAttribute('r').getValue()).replace(/\d/g,'');const v=cell.getChildren().filter(x=>x.getName()==='v')[0];let val=v?v.getText():'';const typ=cell.getAttribute('t');if(typ&&typ.getValue()==='s'&&val!=='')val=shared[Number(val)]||'';c[ref]=val;});out.push(c);});
  if(out.length<2)return {added:0,skipped:0};
  const h=out[0]; const map={};Object.keys(h).forEach(k=>map[String(h[k]).trim().toLowerCase()]=k);
  const amountCol=map['مبلغ']||map['amount']||map['مبلغ تراکنش']; const dateCol=map['تاریخ']||map['date']; const descCol=map['شرح']||map['description']; const trackCol=map['شماره پیگیری']||map['tracking_code']||map['پیگیری']; const accountCol=map['شماره کارت']||map['شماره حساب']||map['حساب']||map['bank account']||map['account'];
  if(!amountCol) throw new Error('ستون مبلغ در فایل بانک پیدا نشد.');
  let added=0,skipped=0; const sh=sheet_('Bank');
  for(let i=1;i<out.length;i++){const r=out[i];const amount=Number(String(r[amountCol]||'').replace(/,/g,''));if(!amount){skipped++;continue;}const track=String(r[trackCol]||'');const dup=rows_('Bank').some(x=>Number(x.obj.amount)===amount&&String(x.obj.tracking_code||'')===track&&String(x.obj.school_id||'')===String(schoolId||''));if(dup){skipped++;continue;}sh.appendRow([nextId_('Bank'),String(r[dateCol]||''),String(schoolId||''),amount,String(r[descCol]||''),track,String(r[accountCol]||''),now_(),'','false','false']);added++;}
  return {added:added,skipped:skipped};
}
function importBankCsv_(base64,schoolId){throw new Error('ورود بانک در این نسخه فقط با فایل XLSX و ستون‌های مبلغ، تاریخ و شماره پیگیری پشتیبانی می‌شود؛ فایل CSV را به XLSX تبدیل کنید.');}

function studentUpdate_(b) {
  const lock=writeLock_();
  lock.waitLock(30000);
  try {
    const u=auth_(b);
    ensureStudentPhoneColumns_();
    const hit=findRow_('Students',b.id);
    if(!hit) throw new Error('دانش‌آموز یافت نشد.');
    const old=hit.obj;
    if(u.role!=='senior' && !userCanAccessSchool_(u,old.school_id)) throw new Error('دسترسی مجاز نیست.');
    const targetSchool=(u.role==='senior' || u.role==='admin') ? String(b.school_id!==undefined?b.school_id:old.school_id) : String((b.school_id && userCanAccessSchool_(u,b.school_id))?b.school_id:old.school_id);
    activeSchool_(targetSchool);
    const fullName=normalizeStudentName_(b.name!==undefined?b.name:old.name); if(!fullName)throw new Error('نام دانش‌آموز الزامی است.');
    const targetNid=b.national_id!==undefined?digits_(b.national_id):normalizeNationalId_(old.national_id);
    if(!/^\d{10}$/.test(targetNid)) throw new Error('کد ملی باید دقیقاً ۱۰ رقم انگلیسی باشد.');
    const duplicate=rows_('Students').some(x=>String(x.obj.id)!==String(old.id) && normalizeNationalId_(x.obj.national_id||'')===targetNid);
    if(duplicate) throw new Error('این کد ملی قبلاً در سیستم برای یک دانش‌آموز ثبت شده است و در هیچ مدرسه دیگری نیز قابل ثبت نیست.');
    const fatherPhone=normalizeImportedPhone_(b.father_phone!==undefined?b.father_phone:old.father_phone||old.phone||'');
    const motherPhone=normalizeImportedPhone_(b.mother_phone!==undefined?b.mother_phone:old.mother_phone||'');
    const phone=normalizeImportedPhone_(b.phone!==undefined?b.phone:fatherPhone||motherPhone||old.phone||'');
    [phone,fatherPhone,motherPhone].forEach(p=>{ if(p && !/^0\d{10}$/.test(p)) throw new Error('شماره تلفن پدر یا مادر باید ۱۱ رقم و با ۰ شروع شود.'); });
    const grade=normalizeGrade_(b.grade!==undefined?b.grade:old.grade);
    const codes=studentAccountCodes_(old.id,grade,targetSchool,targetNid);
    const className=normalizeStudentText_(b.class_name!==undefined?b.class_name:old.class_name||'');
    const fatherName=normalizeStudentText_(b.father_name!==undefined?b.father_name:old.father_name||'');
    const birthDate=normalizeStudentText_(b.birth_date!==undefined?b.birth_date:old.birth_date||'');
    const birthPlace=normalizeStudentText_(b.birth_place!==undefined?b.birth_place:old.birth_place||'');
    const shenasnameSerial=normalizeStudentText_(b.shenasname_serial!==undefined?b.shenasname_serial:old.shenasname_serial||'');
    const gender=normalizeStudentText_(b.gender!==undefined?b.gender:old.gender||'');
    const address=normalizeStudentText_(b.address!==undefined?b.address:old.address||'');
    const postalCode=digits_(b.postal_code!==undefined?b.postal_code:old.postal_code||'');
    const homePhone=normalizeStudentText_(b.home_phone!==undefined?b.home_phone:old.home_phone||'');
    const notes=normalizeStudentText_(b.notes!==undefined?b.notes:old.notes||'');
    try { sheet_('Students').getRange(hit.row,2,1,1).setNumberFormat('@'); sheet_('Students').getRange(hit.row,4,1,2).setNumberFormat('@'); } catch(ignoreTextFormat) {}
    updateRow_('Students',hit.row,[
      old.id,fullName,grade,
      phone,targetNid,targetSchool,codes.kol,codes.moeen,codes.tafsili,
      b.active!==undefined?b.active:old.active,old.created_at,fatherPhone,motherPhone,
      className,fatherName,birthDate,birthPlace,shenasnameSerial,gender,address,postalCode,homePhone,notes
    ]);
    return {success:true};
  } finally {
    lock.releaseLock();
  }
}

function studentDelete_(b) {
  const u=auth_(b);
  const hit=findRow_('Students',b.id);
  if(!hit) throw new Error('دانش‌آموز یافت نشد.');
  if(u.role!=='senior' && !userCanAccessSchool_(u,hit.obj.school_id)) throw new Error('دسترسی مجاز نیست.');
  sheet_('Students').getRange(hit.row,10).setValue(false);
  return {success:true};
}

/* ---------- TUITION ---------- */

function tuition_(b) {
  const u=auth_(b);
  let data=rows_('Tuition').map(x=>x.obj);
  if(u.role!=='senior') data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  if(b.student_id) data=data.filter(x=>String(x.student_id)===String(b.student_id));
  if(b.school_id) data=data.filter(x=>String(x.school_id)===String(b.school_id));
  return {success:true,data:data};
}

function tuitionAdd_(b) {
  const u=auth_(b);
  const schoolId=(u.role==='senior'||u.role==='admin')?b.school_id:(userCanAccessSchool_(u,b.school_id)?b.school_id:(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:''));
  if(!schoolId || !b.student_id) throw new Error('مدرسه و دانش‌آموز الزامی است.');
  activeSchool_(schoolId);activeStudentForSchool_(b.student_id,schoolId);
  const type=String(b.type||'payment');
  if(type!=='payment'&&type!=='debt')throw new Error('نوع ثبت شهریه معتبر نیست.');
  const recordDate=date_(b.date);
  const amount=amount_(b.amount);
  if(amount<=0) throw new Error('مبلغ نامعتبر است.');
  // The client historically sent the method as `payment_source`; accept both names.
  const paymentMethod=String(b.payment_method||b.payment_source||'').trim();
  if(type==='payment' && !paymentMethod) throw new Error('نوع پرداخت را انتخاب کنید.');
  const isDiscount=type==='payment' && (String(b.kind||'')==='تخفیف_شهریه' || paymentMethod==='تخفیف / بورسیه');
  const senior=isSenior_(u);

  // Cheques are kept in a separate workflow and do NOT reduce student debt until senior approval.
  if(type==='payment' && paymentMethod==='چک') {
    const sayad=digits_(b.sayad_id);
    if(!/^\d{16}$/.test(sayad)) throw new Error('شناسه صیاد چک باید دقیقاً ۱۶ رقمی باشد.');
    const due=String(b.due_date||'').trim();
    date_(due);
    if(rows_('Cheques').some(x=>String(x.obj.sayad_id)===sayad))throw new Error('این شناسه صیادی قبلاً ثبت شده است.');
    if(String(b.in_favor_school)!=='true') throw new Error('برای ثبت چک باید گزینه «ثبت چک در وجه مدرسه القرآن» انتخاب شود.');
    const id=nextId_('Cheques');
    if(deferredWrites_&&deferredWrites_['Cheques'])flushDeferredWritesFor_('Cheques');
    sheet_('Cheques').appendRow([id,date_(b.date),String(b.student_id),String(schoolId),amount,sayad,due,String(b.description||''),u.id,now_(),'چک',false,false,'pending','', '',false,'','']);
    return {success:true,cheque:true,id:id,pending:true,message:'چک برای تأیید کاربر ارشد ثبت شد.'};
  }

  if(type==='payment' && !isDiscount && !String(b.tracking_code||'').trim() && paymentMethod!=='پول نقد') throw new Error('شماره پیگیری برای این روش پرداخت الزامی است.');
  const bankId=String(type==='payment'&&!isDiscount&&b.bank_transaction_id!==undefined?b.bank_transaction_id:'').trim();
  let bankHit=null;
  if(bankId){
    bankHit=findRow_('Bank',bankId);
    if(!bankHit) throw new Error('ردیف بانکی انتخاب‌شده یافت نشد؛ ابتدا اطلاعات را همگام‌سازی کنید.');
    const bankObj=bankHit.obj;
    if(bankAmount_(bankObj.amount)!==bankAmount_(amount)) throw new Error('مبلغ شهریه با مبلغ ردیف صورتحساب بانک برابر نیست.');
    const bankDetail=bankDetailRow_(bankId);
    const direction=String(bankDetail&&bankDetail.obj.direction||'unknown');
    if(direction==='withdrawal') throw new Error('ردیف برداشت بانکی را نمی‌توان به‌عنوان پرداخت شهریه ثبت کرد.');
    const priorLedger=rows_('Transactions').find(x=>(String(x.obj.kind)==='payment'||String(x.obj.kind)==='debt')&&String(x.obj.bank_transaction_id||'')===bankId);
    if(priorLedger){
      const priorSource=String(priorLedger.obj.source_id||'');
      const priorTuition=findRow_('Tuition',priorSource);
      if(bankAmount_(priorLedger.obj.amount)!==bankAmount_(amount)||String(priorLedger.obj.school_id)!==String(schoolId))
        throw new Error('برای این ردیف بانکی قبلاً شهریه‌ای با مبلغ یا مدرسه متفاوت ثبت شده است.');
      if(String(bankObj.matched_transaction_id||'')!==''&&String(bankObj.matched_transaction_id)!==String(priorLedger.obj.id))
        throw new Error('این ردیف بانکی قبلاً به سند دیگری متصل شده است.');
      if(String(bankObj.matched_transaction_id||'')!==String(priorLedger.obj.id)||!truthy_(bankObj.matched)){
        const keepBankSchool=(!String(bankObj.school_id||'').trim()||String(bankObj.school_id||'').trim()==='0')?schoolId:bankObj.school_id;
        updateRow_('Bank',bankHit.row,[bankObj.id,bankObj.date,keepBankSchool,bankObj.amount,bankObj.description,bankObj.tracking_code,bankObj.bank_account,bankObj.created_at,priorLedger.obj.id,true,bankObj.approved]);
      }
      if(!truthy_(priorLedger.obj.reconciled)) patchRow_('Transactions',priorLedger.row,{reconciled:true,bank_transaction_id:bankId});
      if(priorTuition&&!truthy_(priorTuition.obj.reconciled)) patchRow_('Tuition',priorTuition.row,{reconciled:true});
      return {success:true,id:priorSource||Number(priorTuition&&priorTuition.obj.id)||0,transaction_id:priorLedger.obj.id,image_url:priorTuition&&priorTuition.obj.image_url||'',payment_method:paymentMethod,review_status:priorLedger.obj.review_status||'approved',duplicate:true,matched:true,bank_transaction_id:bankId};
    }
    if(String(bankObj.matched_transaction_id||'')!==''||truthy_(bankObj.matched))
      throw new Error('این ردیف بانکی قبلاً تطبیق یافته است و به پرداخت جدید متصل نمی‌شود.');
  }
  const id=nextId_('Tuition');
  const ledgerId=nextId_('Transactions');
  const image=saveAttachmentIfAny_(b,'tuition',id,u.id);
  // Receipts registered by a senior user are approved immediately (the app shows them as approved).
  const approvedNow=type==='payment' && senior;
  const reviewStatus=(type==='debt'||approvedNow)?'approved':'pending';
  const linked=!!bankHit;
  const tail=[reviewStatus,'',isDiscount?'تخفیف_شهریه':'',String(b.discount_reason||''),String(b.debt_item_type||''),b.installment_index===undefined?'':b.installment_index,b.total_installments===undefined?'':b.total_installments,String(b.pos_terminal_number||'')];
  appendFinancialPair_('Tuition',[id,recordDate,String(b.student_id),String(schoolId),type,amount,String(b.description||''),String(b.tracking_code||''),image.url||'',u.id,now_(),linked,approvedNow,paymentMethod].concat(tail),
    [ledgerId,recordDate,String(schoolId),type,amount,String(b.description||''),String(b.tracking_code||''),image.url||'',u.id,now_(),linked,approvedNow,id,paymentMethod,reviewStatus,'','','',bankId]);
  if(bankHit){
    const z=bankHit.obj;
    const keepBankSchool=(!String(z.school_id||'').trim()||String(z.school_id||'').trim()==='0')?schoolId:z.school_id;
    updateRow_('Bank',bankHit.row,[z.id,z.date,keepBankSchool,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,ledgerId,true,z.approved]);
  }
  return {success:true,id:id,transaction_id:ledgerId,image_url:image.url||'',payment_method:paymentMethod,review_status:reviewStatus,matched:linked,bank_transaction_id:bankId||undefined};
}

function tuitionBulkDebt_(b) {
  const lock=writeLock_();
  lock.waitLock(30000);
  try {
    const u=auth_(b);
    const schoolId=(u.role==='senior' || u.role==='admin') ? String(b.school_id||'') : String(b.school_id||(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:''));
    if(!schoolId) throw new Error('مدرسه مشخص نشده است.');
    activeSchool_(schoolId);
    const amount=amount_(b.amount);
    if(amount<=0) throw new Error('مبلغ بدهی باید بیشتر از صفر باشد.');
    const date=date_(b.date);
    const description=String(b.description||'').trim();
    if(!description) throw new Error('عنوان/توضیح بدهی را وارد کنید.');
    let ids=b.student_ids;
    if(typeof ids==='string') { try { ids=JSON.parse(ids); } catch(_) { ids=String(ids).split(',').map(x=>x.trim()).filter(Boolean); } }
    if(!Array.isArray(ids) || !ids.length) throw new Error('حداقل یک دانش‌آموز باید انتخاب شود.');
    const wanted={}; ids.forEach(id=>{wanted[String(id)]=true;});
    const students=rows_('Students').map(x=>x.obj).filter(x=>String(x.active)!=='false');
    const selected=students.filter(s=>wanted[String(s.id)] && String(s.school_id)===String(schoolId));
    if(selected.length!==Object.keys(wanted).length) throw new Error('یک یا چند دانش‌آموز فعال در مدرسه انتخابی پیدا نشد.');
    if(!selected.length) throw new Error('دانش‌آموز انتخاب‌شده‌ای در این مدرسه پیدا نشد.');
    let added=0;
    const createdIds=[];
    const tuition=sheet_('Tuition');
    const tx=sheet_('Transactions');
    let nextTuition=nextId_('Tuition');
    let nextTx=nextId_('Transactions');
    selected.forEach(s=>{
      const tid=nextTuition++;
      appendFinancialPair_('Tuition',[tid,date,String(s.id),String(schoolId),'debt',amount,description,'','',u.id,now_(),false,false,'','approved','','','',String(b.debt_item_type||''),'','',''],
        [nextTx++,date,String(schoolId),'debt',amount,description,'','',u.id,now_(),false,false,tid,'','approved','','','','']);
      createdIds.push({student_id:s.id,id:tid});
      added++;
    });
    return {success:true,added:added,amount:amount,description:description,school_id:schoolId,student_ids:selected.map(s=>s.id),ids:createdIds};
  } finally { lock.releaseLock(); }
}

function tuitionUpdate_(b) {
  const u=auth_(b);
  const hit=findRow_('Tuition',b.id);
  if(!hit) throw new Error('رکورد شهریه یافت نشد.');
  if(u.role!=='senior' && String(hit.obj.created_by)!==String(u.id)) throw new Error('فقط ثبت‌کننده یا مدیر ارشد می‌تواند ویرایش کند.');
  const r=hit.obj;
  assertNoPendingDelete_(r);
  const isDiscount=String(r.kind)==='تخفیف_شهریه'||String(r.payment_source)==='تخفیف / بورسیه';
  if(String(r.type)==='payment'&&!isDiscount) assertNotChequePayment_(r.id);
  const amount=b.amount!==undefined?amount_(b.amount):Number(r.amount);
  if(!Number.isSafeInteger(amount)||amount<=0)throw new Error('مبلغ نامعتبر است.');
  const newMethod=(b.payment_method!==undefined&&String(b.payment_method).trim()!=='')?String(b.payment_method).trim():(r.payment_source||'');
  const newDate=b.date!==undefined?date_(b.date):r.date;
  const newDesc=b.description!==undefined?b.description:r.description;
  const newTracking=b.tracking_code!==undefined?b.tracking_code:r.tracking_code;
  if(String(r.type)==='payment' && !isDiscount && newMethod!=='پول نقد' && newMethod!=='تخفیف / بورسیه' && String(newTracking).trim()==='') throw new Error('شماره پیگیری الزامی است.');
  let newImage=r.image_url;
  if(b.base64){
    const img=saveAttachmentIfAny_(b,'tuition',r.id,u.id);
    if(img&&img.url) newImage=img.url;
  } else if(b.attachment_url!==undefined&&String(b.attachment_url).trim()!==''&&!/^data:/i.test(String(b.attachment_url))){
    newImage=String(b.attachment_url).trim();
  }
  updateRow_('Tuition',hit.row,[
    r.id,newDate,r.student_id,r.school_id,r.type,
    amount,newDesc,newTracking,newImage,
    r.created_by,r.created_at,r.reconciled,r.approved,newMethod
  ]);
  if(b.discount_reason!==undefined){
    patchRow_('Tuition',hit.row,{discount_reason:String(b.discount_reason||'')});
  }
  rows_('Transactions').forEach(x=>{const t=x.obj;if(String(t.source_id)===String(r.id)&&(t.kind==='payment'||t.kind==='debt'))updateRow_('Transactions',x.row,[t.id,newDate,t.school_id,t.kind,amount,newDesc,newTracking,newImage,t.created_by,t.created_at,t.reconciled,t.approved,t.source_id,newMethod]);});
  if(String(r.type)==='payment') requeueSource_('Tuition',hit.row,r.id,['payment']);
  return {success:true,image_url:newImage||'',review_status:String(r.type)==='payment'?'pending':String(r.review_status||'approved')};
}

function tuitionDelete_(b) {
  const u=auth_(b);
  const hit=findRow_('Tuition',b.id);
  if(!hit) throw new Error('رکورد شهریه یافت نشد.');
  if(u.role!=='senior' && String(hit.obj.created_by)!==String(u.id)) throw new Error('فقط ثبت‌کننده یا مدیر ارشد می‌تواند حذف کند.');
  const sr=isSenior_(u);
  if(String(hit.obj.review_status||'')==='delete_pending'&&!sr) throw new Error('درخواست حذف این سند در انتظار بررسی مدیر ارشد است.');
  if(String(hit.obj.type)==='payment') assertNotChequePayment_(hit.obj.id);
  softDeleteBySource_('Tuition',b.id,sr);
  softDeleteTransaction_(b.id,'tuition',sr);
  return {success:true};
}

/* ---------- EXPENSES ---------- */

function expenses_(b) {
  const u=auth_(b);
  let data=rows_('Expenses').map(x=>x.obj);
  if(u.role!=='senior') data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  return {success:true,data:data};
}

function expenseAdd_(b) {
  const u=auth_(b);
  ensureCoreData_();
  const schoolId=(u.role==='senior' || u.role==='admin') ? String(b.school_id||'') : String(userCanAccessSchool_(u,b.school_id)?b.school_id:(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:''));
  let category=String(b.category||'').trim();
  if(!category && b.category_id){
    const cat=findRow_('ExpenseCategories',b.category_id);
    if(cat) category=String(cat.obj.name||'').trim();
  }
  const amount=amount_(b.amount);
  if(!schoolId || !category || amount<=0) throw new Error('مدرسه، دسته هزینه و مبلغ الزامی است.');
  activeSchool_(schoolId);const recordDate=date_(b.date);
  if(!String(b.tracking_code||'').trim()) throw new Error('شماره پیگیری الزامی است.');

  // A bank_transaction_id is an explicit link, not just descriptive metadata.
  // Validate it before creating any financial rows so a failed link cannot leave a duplicate expense.
  const bankId=String(b.bank_transaction_id===undefined?'':b.bank_transaction_id).trim();
  let bankHit=null;
  if(bankId){
    bankHit=findRow_('Bank',bankId);
    if(!bankHit) throw new Error('ردیف بانکی مربوط به این هزینه پیدا نشد؛ ابتدا صورتحساب را همگام‌سازی کنید.');
    const bankObj=bankHit.obj;
    if(bankAmount_(bankObj.amount)!==bankAmount_(amount)) throw new Error('مبلغ هزینه با ردیف صورتحساب بانک برابر نیست.');
    const bankDetail=bankDetailRow_(bankId);
    const direction=String(bankDetail&&bankDetail.obj.direction||'unknown');
    if(direction==='deposit'||direction==='pos_sale') throw new Error('ردیف واریزی یا فروش پایانه را نمی‌توان به هزینه متصل کرد.');

    // If this bank row already has an expense, repair its link and return it instead of creating another one.
    const priorLedger=rows_('Transactions').find(x=>String(x.obj.kind)==='expense'&&String(x.obj.bank_transaction_id||'')===bankId);
    if(priorLedger){
      const priorSource=String(priorLedger.obj.source_id||'');
      const priorExpense=findRow_('Expenses',priorSource);
      if(bankAmount_(priorLedger.obj.amount)!==bankAmount_(amount)||String(priorLedger.obj.school_id)!==String(schoolId))
        throw new Error('برای این ردیف بانکی قبلاً هزینه‌ای با مبلغ یا مدرسه متفاوت ثبت شده است؛ بررسی دستی لازم است.');
      if(String(bankObj.matched_transaction_id||'')!==''&&String(bankObj.matched_transaction_id)!==String(priorLedger.obj.id))
        throw new Error('این ردیف بانکی قبلاً به سند دیگری متصل شده است.');
      if(String(bankObj.matched_transaction_id||'')!==String(priorLedger.obj.id)||!truthy_(bankObj.matched)){
        const keepBankSchool=(!String(bankObj.school_id||'').trim()||String(bankObj.school_id||'').trim()==='0')?schoolId:bankObj.school_id;
        updateRow_('Bank',bankHit.row,[bankObj.id,bankObj.date,keepBankSchool,bankObj.amount,bankObj.description,bankObj.tracking_code,bankObj.bank_account,bankObj.created_at,priorLedger.obj.id,true,bankObj.approved]);
      }
      if(!truthy_(priorLedger.obj.reconciled)) patchRow_('Transactions',priorLedger.row,{reconciled:true,bank_transaction_id:bankId});
      if(priorExpense&&!truthy_(priorExpense.obj.reconciled)) patchRow_('Expenses',priorExpense.row,{reconciled:true,bank_transaction_id:bankId});
      return {success:true,id:priorSource||Number(priorExpense&&priorExpense.obj.id)||0,transaction_id:priorLedger.obj.id,image_url:priorExpense&&priorExpense.obj.image_url||'',review_status:priorLedger.obj.review_status||'approved',duplicate:true,matched:true};
    }
    if(String(bankObj.matched_transaction_id||'')!==''||truthy_(bankObj.matched))
      throw new Error('این ردیف بانکی قبلاً تطبیق یافته است و به هزینه جدید متصل نمی‌شود.');
    // The same real statement line imported twice has two Bank ids; one fee expense is enough.
    if(bankIsFeeRow_(bankObj,bankDetail?bankDetail.obj:{})){
      const twin=bankLinkedTwin_(bankObj,bankDetail?bankDetail.obj:{});
      if(twin) throw new Error('این کارمزد بانکی تکراری است: برای همان تراکنش واقعی (ردیف بانکی '+twin.bank.id+') قبلاً هزینه ثبت شده است.');
    }
  }

  const id=nextId_('Expenses');
  const ledgerId=nextId_('Transactions');
  const image=saveAttachmentIfAny_(b,'expense',id,u.id);
  const approvedNow=isSenior_(u);
  const reviewStatus=approvedNow?'approved':'pending';
  const linked=!!bankHit;
  appendFinancialPair_('Expenses',[
    id,recordDate,String(schoolId),category,amount,String(b.description||''),
    String(b.tracking_code||''),image.url||'',u.id,now_(),linked,approvedNow,String(b.payment_source||'bank'),
    String(b.category_id||''),reviewStatus,'',String(b.petty_cash_card||''),String(b.linked_account_name||''),bankId
  ],[
    ledgerId,recordDate,String(schoolId),'expense',amount,String(b.description||''),
    String(b.tracking_code||''),image.url||'',u.id,now_(),linked,approvedNow,id,String(b.payment_source||'bank'),
    reviewStatus,'',String(b.petty_cash_card||''),String(b.linked_account_name||''),bankId
  ]);
  // Persist both sides of the relationship in the same locked server request.
  if(bankHit){
    const z=bankHit.obj;
    const keepBankSchool=(!String(z.school_id||'').trim()||String(z.school_id||'').trim()==='0')?schoolId:z.school_id;
    updateRow_('Bank',bankHit.row,[z.id,z.date,keepBankSchool,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,ledgerId,true,z.approved]);
  }
  return {success:true,id:id,transaction_id:ledgerId,image_url:image.url||'',review_status:reviewStatus,matched:linked};
}

function expenseUpdate_(b) {
  const u=auth_(b);
  const hit=findRow_('Expenses',b.id);
  if(!hit) throw new Error('هزینه یافت نشد.');
  if(!isSenior_(u) && String(hit.obj.created_by)!==String(u.id)) throw new Error('فقط ثبت‌کننده یا مدیر ارشد می‌تواند ویرایش کند.');
  const r=hit.obj;
  assertNoPendingDelete_(r);
  const tracking=b.tracking_code!==undefined?String(b.tracking_code):String(r.tracking_code||'');
  if(b.tracking_code!==undefined && !tracking.trim()) throw new Error('شماره پیگیری الزامی است.');
  let newCategory=b.category!==undefined?String(b.category):String(r.category||'');
  if(!newCategory && b.category_id){ const cat=findRow_('ExpenseCategories',b.category_id); if(cat) newCategory=String(cat.obj.name||''); }
  const newDate=b.date!==undefined?date_(b.date):r.date;
  const newAmount=b.amount!==undefined?amount_(b.amount):Number(r.amount);
  if(!newCategory.trim()||!Number.isSafeInteger(newAmount)||newAmount<=0)throw new Error('دسته و مبلغ هزینه معتبر نیست.');
  let newSchoolId=r.school_id;
  if(isSenior_(u) && b.school_id!==undefined && String(b.school_id).trim()!=='' && String(b.school_id)!=='0'){
    activeSchool_(b.school_id);
    newSchoolId=String(b.school_id);
  }
  const newDescription=b.description!==undefined?b.description:r.description;
  const newSource=b.payment_source!==undefined?String(b.payment_source):String(r.payment_source||'bank');
  updateRow_('Expenses',hit.row,[r.id,newDate,newSchoolId,newCategory,newAmount,newDescription,tracking,r.image_url,r.created_by,r.created_at,r.reconciled,r.approved,newSource]);
  rows_('Transactions').forEach(x=>{ if(String(x.obj.source_id)===String(r.id) && String(x.obj.kind)==='expense'){ const t=x.obj; updateRow_('Transactions',x.row,[t.id,newDate,newSchoolId,t.kind,newAmount,newDescription,tracking,r.image_url,t.created_by,t.created_at,t.reconciled,t.approved,t.source_id,newSource]); }});
  if(b.petty_cash_card!==undefined||newSource!=='petty_cash'){
    const card=newSource==='petty_cash'?String(b.petty_cash_card||''):'';
    patchRow_('Expenses',hit.row,{petty_cash_card:card});
    rows_('Transactions').forEach(x=>{ if(String(x.obj.source_id)===String(r.id)&&String(x.obj.kind)==='expense') patchRow_('Transactions',x.row,{petty_cash_card:card}); });
  }
  requeueSource_('Expenses',hit.row,r.id,['expense']);
  return {success:true,review_status:'pending'};
}

function expenseDelete_(b) {
  const u=auth_(b);
  const hit=findRow_('Expenses',b.id);
  if(!hit) throw new Error('هزینه یافت نشد.');
  if(u.role!=='senior' && String(hit.obj.created_by)!==String(u.id)) throw new Error('فقط ثبت‌کننده یا مدیر ارشد می‌تواند حذف کند.');
  const sr=isSenior_(u);
  if(String(hit.obj.review_status||'')==='delete_pending'&&!sr) throw new Error('درخواست حذف این سند در انتظار بررسی مدیر ارشد است.');
  softDeleteBySource_('Expenses',b.id,sr);
  softDeleteTransaction_(b.id,'expense',sr);
  return {success:true};
}

/* ---------- TRANSACTIONS ---------- */


function financeTransactionAdd_(b) {
  const u=auth_(b);
  const kind=String(b.kind||'');
  const allowed=['cash_receipt','cash_payment','cheque_receipt','cheque_payment','complex_contribution'];
  if(allowed.indexOf(kind)<0) throw new Error('نوع سند مالی معتبر نیست.');
  const amount=amount_(b.amount);
  if(amount<=0) throw new Error('مبلغ باید بیشتر از صفر باشد.');
  const isContribution=kind==='complex_contribution';
  const person=String(b.person||(isContribution?'کمک به مجموعه':'')).trim();
  const description=String(b.description||'').trim();
  if(!person) throw new Error('طرف حساب الزامی است.');
  if(!description && !isContribution) throw new Error('شرح عملیات الزامی است.');
  const cheque=kind.indexOf('cheque_')===0;
  const sayad=String(b.tracking_code||'').replace(/\D/g,'');
  if(cheque && !/^\d{16}$/.test(sayad)) throw new Error('شناسه صیادی باید ۱۶ رقم باشد.');
  const date=date_(b.date);
  const dueDate=cheque?date_(b.due_date):'';
  const senior=isSenior_(u);
  const rawSchool=b.school_id===undefined||String(b.school_id).trim()===''?(isContribution?0:(senior?0:(Number(userSchoolIds_(u)[0])||0))):Number(b.school_id);
  const schoolId=(isContribution&&rawSchool===0)?0:(senior?(rawSchool||Number(u.school_id)||0):(userCanAccessSchool_(u,rawSchool)?rawSchool:(Number(userSchoolIds_(u)[0])||0)));
  if(schoolId!==0) activeSchool_(schoolId);
  else if(!isContribution) throw new Error('مدرسه فعال یافت نشد.');

  const bankId=String(b.bank_transaction_id===undefined?'':b.bank_transaction_id).trim();
  let bankHit=null;
  if(bankId){
    bankHit=findRow_('Bank',bankId);
    if(!bankHit) throw new Error('ردیف بانکی انتخاب‌شده یافت نشد؛ ابتدا اطلاعات را همگام‌سازی کنید.');
    const bankObj=bankHit.obj;
    if(bankAmount_(bankObj.amount)!==bankAmount_(amount)) throw new Error('مبلغ کمک با مبلغ ردیف صورتحساب بانک برابر نیست.');
    const bankDetail=bankDetailRow_(bankId);
    const direction=String(bankDetail&&bankDetail.obj.direction||'unknown');
    if((isContribution||kind==='cash_receipt'||kind==='cheque_receipt')&&direction==='withdrawal')
      throw new Error('ردیف برداشت بانکی را نمی‌توان به عنوان کمک یا واریزی ثبت کرد.');
    const priorLedger=rows_('Transactions').find(x=>String(x.obj.kind)===kind&&String(x.obj.bank_transaction_id||'')===bankId);
    if(priorLedger){
      if(bankAmount_(priorLedger.obj.amount)!==bankAmount_(amount))
        throw new Error('برای این ردیف بانکی قبلاً سندی با مبلغ متفاوت ثبت شده است.');
      if(String(bankObj.matched_transaction_id||'')!==''&&String(bankObj.matched_transaction_id)!==String(priorLedger.obj.id))
        throw new Error('این ردیف بانکی قبلاً به سند دیگری متصل شده است.');
      if(String(bankObj.matched_transaction_id||'')!==String(priorLedger.obj.id)||!truthy_(bankObj.matched)){
        const keepBankSchool=(!String(bankObj.school_id||'').trim()||String(bankObj.school_id||'').trim()==='0')&&schoolId>0?String(schoolId):bankObj.school_id;
        updateRow_('Bank',bankHit.row,[bankObj.id,bankObj.date,keepBankSchool,bankObj.amount,bankObj.description,bankObj.tracking_code,bankObj.bank_account,bankObj.created_at,priorLedger.obj.id,true,bankObj.approved]);
      }
      if(!truthy_(priorLedger.obj.reconciled)) patchRow_('Transactions',priorLedger.row,{reconciled:true,bank_transaction_id:bankId});
      return {success:true,id:priorLedger.obj.id,transaction_id:priorLedger.obj.id,kind:kind,image_url:priorLedger.obj.image_url||'',review_status:priorLedger.obj.review_status||'approved',duplicate:true,matched:true,bank_transaction_id:bankId};
    }
    if(String(bankObj.matched_transaction_id||'')!==''||truthy_(bankObj.matched))
      throw new Error('این ردیف بانکی قبلاً تطبیق یافته است و به سند جدید متصل نمی‌شود.');
  }

  const finalDesc=description||'کمک به مجموعه';
  const detail=isContribution
    ? ((person && person!=='کمک به مجموعه' ? ('اهداکننده: '+person+' | ') : '')+finalDesc)
    : ((kind==='cash_receipt'?'دریافت از: ':kind==='cash_payment'?'پرداخت به: ':kind==='cheque_receipt'?'دریافت چک از: ':'پرداخت چک به: ')+person+' | '+finalDesc+(cheque?' | بانک: '+String(b.bank_name||'')+' | سررسید: '+dueDate:''));
  const id=nextId_('Transactions');
  const image=saveAttachmentIfAny_(b,'tx',id,u.id);
  const approvedNow=senior;
  const reviewStatus=approvedNow?'approved':'pending';
  const linked=!!bankHit;
  const paySource=String(b.payment_source||b.payment_method||(cheque?'چک':'نقدی'));
  appendObj_('Transactions',{id:id,date:date,school_id:String(schoolId),kind:kind,amount:amount,description:detail,tracking_code:String(b.tracking_code||''),image_url:image.url||'',created_by:u.id,created_at:now_(),reconciled:linked,approved:approvedNow,source_id:'',payment_source:paySource,review_status:reviewStatus,rejection_reason:'',petty_cash_card:String(b.petty_cash_card||''),linked_account_name:String(b.linked_account_name||''),bank_transaction_id:bankId});
  if(bankHit){
    const z=bankHit.obj;
    const keepBankSchool=(!String(z.school_id||'').trim()||String(z.school_id||'').trim()==='0')&&schoolId>0?String(schoolId):z.school_id;
    updateRow_('Bank',bankHit.row,[z.id,z.date,keepBankSchool,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,id,true,z.approved]);
  }
  return {success:true,id:id,transaction_id:id,kind:kind,image_url:image.url||'',review_status:reviewStatus,matched:linked,bank_transaction_id:bankId||undefined};
}

function transactions_(b) {
  const u=auth_(b);
  let data=rows_('Transactions').map(x=>x.obj);
  if(u.role!=='senior' && u.role!=='admin') data=data.filter(x=>userCanAccessSchool_(u,x.school_id)||(String(x.kind)==='complex_contribution'&&String(x.created_by||'')===String(u.id)));
  const students=rows_('Students').map(x=>x.obj);
  const tuition=rows_('Tuition').map(x=>x.obj);
  const expenses=rows_('Expenses').map(x=>x.obj);
  const schools=rows_('Schools').map(x=>x.obj);
  // Build lookup maps once. Calling schoolName_/findRow_ inside the row loop caused
  // repeated Google Sheets reads and made the transaction endpoint exceed 45 seconds.
  const studentById=new Map(students.map(x=>[String(x.id),x]));
  const tuitionById=new Map(tuition.map(x=>[String(x.id),x]));
  const expenseById=new Map(expenses.map(x=>[String(x.id),x]));
  const schoolNameById=new Map(schools.map(x=>[String(x.id),String(x.name||x.id)]));
  if(b.student_id) data=data.filter(x=>{
    if(x.kind!=='payment'&&x.kind!=='debt') return false;
    const q=tuitionById.get(String(x.source_id));
    return String(q&&q.student_id)===String(b.student_id);
  });
  if(b.kind_query) data=data.filter(x=>b.kind_query==='هزینه' ? String(x.kind)==='expense' : (b.kind_query==='شهریه' ? String(x.kind)==='payment' : String(x.kind)===b.kind_query));
  data=data.map(t=>{
    const out=Object.assign({},t);
    out.school_name=(String(t.kind)==='complex_contribution'&&(String(t.school_id)==='0'||String(t.school_id)===''))?'کل مجموعه':(schoolNameById.get(String(t.school_id))||String(t.school_id||''));
    out.attachment_url=t.image_url||'';
    if(String(t.kind)==='payment'||String(t.kind)==='debt') {
      const q=tuitionById.get(String(t.source_id));
      if(q){
        out.student_id=q.student_id;
        out.payment_method=q.payment_source||t.payment_source||'';
        const st=studentById.get(String(q.student_id));
        if(st){out.student_name=st.name;out.student_grade=st.grade;}
      }
    }
    if(String(t.kind)==='expense') {
      const e=expenseById.get(String(t.source_id));
      if(e){out.expense_category_name=e.category;out.payment_source=e.payment_source||t.payment_source||'bank';}
    } else out.payment_source=t.payment_source||'';
    return out;
  });
  return {success:true,data:data};
}

function transactionUpdate_(b) {
  const u=auth_(b);
  const hit=findRow_('Transactions',b.id);
  if(!hit) throw new Error('تراکنش یافت نشد.');
  assertNoPendingDelete_(hit.obj);
  if(u.role!=='senior' && String(hit.obj.created_by)!==String(u.id)) throw new Error('دسترسی مجاز نیست.');
  const kind=String(hit.obj.kind||'');
  const sourceId=hit.obj.source_id;
  if(kind==='payment') assertNotChequePayment_(sourceId);
  const amount=b.amount!==undefined?amount_(b.amount):Number(hit.obj.amount);
  if(amount<=0) throw new Error('مبلغ نامعتبر است.');
  const description=String(b.description!==undefined?b.description:(b.comment!==undefined?b.comment:hit.obj.description));
  const date=b.date!==undefined?date_(b.date):hit.obj.date;
  if(kind==='payment'||kind==='debt') {
    const src=findRow_('Tuition',sourceId);
    if(!src) throw new Error('رکورد اصلی شهریه یافت نشد.');
    if(u.role!=='senior' && String(src.obj.created_by)!==String(u.id)) throw new Error('دسترسی مجاز نیست.');
    updateRow_('Tuition',src.row,[src.obj.id,date,src.obj.student_id,src.obj.school_id,src.obj.type,amount,description,b.tracking_code!==undefined?String(b.tracking_code):src.obj.tracking_code,src.obj.image_url,src.obj.created_by,src.obj.created_at,src.obj.reconciled,src.obj.approved,src.obj.payment_source||'']);
  } else if(kind==='expense') {
    const src=findRow_('Expenses',sourceId);
    if(!src) throw new Error('رکورد اصلی هزینه یافت نشد.');
    updateRow_('Expenses',src.row,[src.obj.id,date,src.obj.school_id,src.obj.category,amount,description,b.tracking_code!==undefined?String(b.tracking_code):src.obj.tracking_code,src.obj.image_url,src.obj.created_by,src.obj.created_at,src.obj.reconciled,src.obj.approved,src.obj.payment_source||'bank']);
  } else if(['cash_receipt','cash_payment','cheque_receipt','cheque_payment','complex_contribution','claim_settlement'].indexOf(kind)>=0) {
    if(kind==='claim_settlement' && !isSenior_(u)) throw new Error('فقط مدیر ارشد مجاز به ویرایش سند تسویه طلب مدیر است.');
    const tracking=b.tracking_code!==undefined?String(b.tracking_code):hit.obj.tracking_code;
    let nextImage=String(hit.obj.image_url||'');
    if(b.base64){
      const img=saveAttachmentIfAny_(b,kind,sourceId||hit.obj.id,u.id);
      if(img&&img.url) nextImage=img.url;
    } else if(b.clear_attachment===true || b.clear_attachment==='true' || b.attachment_url===''){
      nextImage='';
    }
    const isClaimSettle=kind==='claim_settlement';
    const nextStatus=isClaimSettle?'approved':'pending';
    const nextApproved=isClaimSettle?true:false;
    patchRow_('Transactions',hit.row,{date:date,amount:amount,description:description,tracking_code:tracking,image_url:nextImage,approved:nextApproved,review_status:nextStatus,rejection_reason:''});
    if(isClaimSettle && sourceId!==undefined && String(sourceId)!==''){
      const cs=findRow_('ClaimSettlements',sourceId);
      if(cs){
        const csPatch={date:date,amount:amount,tracking_code:tracking,image_url:nextImage};
        if(b.note!==undefined) csPatch.note=String(b.note||'');
        else if(b.description!==undefined || b.comment!==undefined) csPatch.note=description;
        patchRow_('ClaimSettlements',cs.row,csPatch);
      }
    }
    return {success:true,review_status:nextStatus,image_url:nextImage};
  } else throw new Error('ویرایش این نوع تراکنش پشتیبانی نمی‌شود.');
  updateRow_('Transactions',hit.row,[hit.obj.id,date,hit.obj.school_id,kind,amount,description,b.tracking_code!==undefined?String(b.tracking_code):hit.obj.tracking_code,hit.obj.image_url,hit.obj.created_by,hit.obj.created_at,hit.obj.reconciled,hit.obj.approved,sourceId,hit.obj.payment_source||'bank']);
  if(kind==='payment') requeueSource_('Tuition',findRow_('Tuition',sourceId).row,sourceId,['payment']);
  else if(kind==='expense') requeueSource_('Expenses',findRow_('Expenses',sourceId).row,sourceId,['expense']);
  return {success:true,review_status:'pending'};
}

/** ردیف دفتر (Transactions) یک سند: با source_type+source_id (شناسه‌ی ردیف شهریه/هزینه) یا با شناسه‌ی خود ردیف دفتر. */
function txLedgerHit_(b,includeVoided){
  const all=rows_('Transactions',!!includeVoided);
  const st=String(b.source_type||'').toLowerCase();
  if(st && b.source_id!==undefined && String(b.source_id)!==''){
    const kinds=(st==='expense'||st==='expenses')?['expense']:['payment','debt'];
    const m=all.filter(x=>kinds.indexOf(String(x.obj.kind))>=0&&String(x.obj.source_id)===String(b.source_id));
    return m.find(x=>String(x.obj.voided)!=='true')||m[0]||null;
  }
  return all.find(x=>String(x.obj.id)===String(b.id))||null;
}

function transactionDeleteRequest_(b){
  const u=auth_(b);
  const hit=txLedgerHit_(b,false); if(!hit) throw new Error('تراکنش یافت نشد.');
  const t=hit.obj;
  if(isSenior_(u)) throw new Error('مدیر ارشد می‌تواند حذف را مستقیماً انجام دهد.');
  if(String(t.created_by)!==String(u.id)||!userCanAccessSchool_(u,t.school_id)) throw new Error('فقط ثبت‌کننده مجاز به درخواست حذف است.');
  if(String(t.review_status||'approved')!=='approved') throw new Error('فقط تراکنش تأییدشده قابل درخواست حذف است.');
  assertEditableForEdit_('Transactions',t);
  if(String(t.kind)==='payment'&&String(t.source_id||'')!=='') assertNotChequePayment_(t.source_id);
  patchRow_('Transactions',hit.row,{review_status:'delete_pending',delete_requested:true,delete_requested_by:String(u.id),delete_requested_at:now_()});
  const kind=String(t.kind||''),sourceId=String(t.source_id||'');
  const table=kind==='expense'?'Expenses':(['payment','debt'].indexOf(kind)>=0?'Tuition':'');
  if(table&&sourceId){const src=findRow_(table,sourceId);if(src)patchRow_(table,src.row,{review_status:'delete_pending',delete_requested:true,delete_requested_by:String(u.id),delete_requested_at:now_()});}
  return {success:true,review_status:'delete_pending'};
}
function transactionDeleteReview_(b){
  const u=auth_(b,['senior','admin']);
  const status=String(b.status||'');
  if(status!=='approved'&&status!=='rejected') throw new Error('وضعیت بررسی حذف نامعتبر است.');
  // Include voided rows so a retry after a successful server write is idempotent.
  // Otherwise a lost response can make the client retry and keep showing a stale request.
  const hit=txLedgerHit_(b,true);
  if(!hit) throw new Error('تراکنش یافت نشد.');
  const t=hit.obj;
  if(String(t.voided)==='true') return {success:true,deleted:true,already_deleted:true};
  if(String(t.review_status)!=='delete_pending') throw new Error('این تراکنش درخواست حذف در انتظار بررسی ندارد.');
  const kind=String(t.kind||''),sourceId=String(t.source_id||'');
  const table=kind==='expense'?'Expenses':(['payment','debt'].indexOf(kind)>=0?'Tuition':'');
  if(status==='rejected'){
    patchRow_('Transactions',hit.row,{review_status:'approved',delete_requested:false,delete_rejection_reason:String(b.rejection_reason||'').slice(0,500)});
    if(table&&sourceId){const src=findRow_(table,sourceId);if(src)patchRow_(table,src.row,{review_status:'approved',delete_requested:false,delete_rejection_reason:String(b.rejection_reason||'').slice(0,500)});}
    return {success:true,review_status:'approved',delete_rejected:true};
  }
  assertEditableForEdit_('Transactions',t);
  if(String(t.kind)==='payment'&&sourceId) assertNotChequePayment_(sourceId);
  if(table&&sourceId) softDeleteBySource_(table,sourceId,true);
  const sameKinds=kind==='expense'?['expense']:['payment','debt'];
  rows_('Transactions').forEach(x=>{if(String(x.obj.id)===String(t.id)||(sourceId&&String(x.obj.source_id)===sourceId&&sameKinds.indexOf(String(x.obj.kind))>=0))voidRecord_('Transactions',x.row);});
  return {success:true,deleted:true};
}

function transactionDelete_(b) {
  const u=auth_(b);
  const hit=findRow_('Transactions',b.id);
  if(!hit) throw new Error('تراکنش یافت نشد.');
  const sr=isSenior_(u);
  if(sr) assertEditableForEdit_('Transactions',hit.obj); else assertEditable_('Transactions',hit.obj);
  if(!sr && String(hit.obj.created_by)!==String(u.id)) throw new Error('دسترسی مجاز نیست.');
  if(!sr && String(hit.obj.review_status||'')==='delete_pending') throw new Error('درخواست حذف این سند در انتظار بررسی مدیر ارشد است.');
  const kind=String(hit.obj.kind||'');
  const sourceId=hit.obj.source_id;
  if(kind==='payment'&&String(sourceId||'')!=='') assertNotChequePayment_(sourceId);
  if(kind==='expense') softDeleteBySource_('Expenses',sourceId,sr);
  if(kind==='payment'||kind==='debt') softDeleteBySource_('Tuition',sourceId,sr);
  if(kind==='claim_settlement') voidClaimSettlementBySource_(sourceId);
  voidRecord_('Transactions',hit.row);
  return {success:true};
}

function voidClaimSettlementBySource_(sourceId){
  if(sourceId===undefined || sourceId===null || String(sourceId).trim()==='') return;
  const sid=String(sourceId).trim();
  const cs=findRow_('ClaimSettlements',sid);
  if(!cs) return;
  const expIds=String(cs.obj.expense_ids||'').split(',').map(x=>String(x).trim()).filter(Boolean);
  voidRecord_('ClaimSettlements',cs.row);
  if(!expIds.length) return;
  // Only revert expenses back to unsettled (own) if no other active settlement still covers them.
  const stillCovered={};
  rows_('ClaimSettlements').forEach(x=>{
    if(String(x.obj.id)===sid) return;
    String(x.obj.expense_ids||'').split(',').forEach(eid=>{
      const clean=String(eid).trim();
      if(clean) stillCovered[clean]=true;
    });
  });
  const toRevert={};
  expIds.forEach(eid=>{ if(!stillCovered[eid]) toRevert[eid]=true; });
  if(!Object.keys(toRevert).length) return;
  rows_('Expenses').forEach(x=>{
    if(toRevert[String(x.obj.id)] && String(x.obj.payment_source||'')==='own_settled'){
      patchRow_('Expenses',x.row,{payment_source:'own'});
    }
  });
  rows_('Transactions').forEach(x=>{
    if(String(x.obj.kind)==='expense' && toRevert[String(x.obj.source_id)] && String(x.obj.payment_source||'')==='own_settled'){
      patchRow_('Transactions',x.row,{payment_source:'own'});
    }
  });
}

/* ---------- BANK ---------- */

function bankStrongTracking_(v){
  const t=String(v||'').trim();
  if(!t||t==='بانکی'||t==='نامشخص'||t==='ندارد'||/^[-—.\s]+$/.test(t)||/^0+$/.test(t)) return '';
  return t;
}
function bankAnnotationKey_(x){
  const tracking=bankStrongTracking_(x.tracking_code);
  const base=[String(x.school_id||''),String(Number(x.amount)||0)];
  // Prefer the bank's reference number because some Excel exports encode dates as serials.
  if(tracking) return base.concat([tracking]).join('|');
  return base.concat([String(x.date||'').trim().slice(0,10),String(x.bank_account||'').replace(/\D/g,'')]).join('|');
}
function bankAnnotationAltKey_(x){
  const tracking=bankStrongTracking_(x.tracking_code);
  const base=['',String(Number(x.amount)||0)];
  if(tracking) return base.concat([tracking]).join('|');
  return base.concat([String(x.date||'').trim().slice(0,10),String(x.bank_account||'').replace(/\D/g,'')]).join('|');
}
function bankLookupAnnotation_(o,byKey,byAltKey){
  const exact=byKey[bankAnnotationKey_(o)];
  if(exact) return exact;
  const alt=byAltKey[bankAnnotationAltKey_(o)];
  if(!alt) return null;
  const os=String(o.school_id||'').trim(), as=String(alt.school_id||'').trim();
  if(os && os!=='0' && as && as!=='0' && os!==as) return null;
  if(!bankStrongTracking_(o.tracking_code) && String(o.date||'').slice(0,10)!==String(alt.date||'').slice(0,10)) return null;
  return alt;
}
function bank_(b) {
  const u=auth_(b);
  const outerCache=syncRowsCacheEnabled_,outerCacheObj=syncRowsCache_;
  if(!outerCache){syncRowsCache_=Object.create(null);syncRowsCacheEnabled_=true;}
  try {
    const ledgerToApp={};
    const txByLedgerId={};
    rows_('Transactions').forEach(x=>{
      const o=x.obj,k=String(o.kind||'');
      if(k==='expense') ledgerToApp[String(o.id)]=100000+Number(o.source_id);
      else if(k==='payment'||k==='debt') ledgerToApp[String(o.id)]=Number(o.source_id);
      else ledgerToApp[String(o.id)]=200000000+Number(o.id);
      txByLedgerId[String(o.id)]=o;
    });
    const detailById={}; rows_('BankDetails').forEach(x=>{detailById[String(x.obj.bank_id)]=x.obj;});
    const byKey={},byAltKey={};
    rows_('BankAnnotations').forEach(x=>{
      const a=x.obj;
      byKey[bankAnnotationKey_(a)]=a;
      byAltKey[bankAnnotationAltKey_(a)]=a;
    });
    const bankRows=rows_('Bank');
    let needMatchEnrich=false;
    for(let i=0;i<bankRows.length;i++){
      const o=bankRows[i].obj;
      if(o.matched_transaction_id){
        const ann=bankLookupAnnotation_(o,byKey,byAltKey);
        if(!(ann && ann.purpose)){needMatchEnrich=true;break;}
      }
    }
    const tuitionById={},expenseById={},studentById={};
    if(needMatchEnrich){
      rows_('Tuition').forEach(x=>{tuitionById[String(x.obj.id)]=x.obj;});
      rows_('Expenses').forEach(x=>{expenseById[String(x.obj.id)]=x.obj;});
      rows_('Students').forEach(x=>{studentById[String(x.obj.id)]=x.obj;});
    }
    const isSenior=u.role==='senior'||u.role==='admin';
    const data=[];
    for(let i=0;i<bankRows.length;i++){
      const o=bankRows[i].obj;
      const mid=o.matched_transaction_id?Number(o.matched_transaction_id):undefined;
      const tx=mid?txByLedgerId[String(mid)]:null;
      const effectiveSchoolId=(o.school_id && String(o.school_id)!=='0')?o.school_id:(tx&&tx.school_id?tx.school_id:o.school_id);
      if(!isSenior && !userCanAccessSchool_(u,effectiveSchoolId)) continue;
      const d=detailById[String(o.id)];
      const a=bankLookupAnnotation_(o,byKey,byAltKey);
      const row=Object.assign({},o,{
        school_id:effectiveSchoolId,
        reconciled:truthy_(o.matched),
        matched_transaction_id:mid,
        matched_app_transaction_id:mid?ledgerToApp[String(mid)]:undefined
      });
      if(d){
        row.source_card_number=d.source_card_number||'';
        row.destination_card_number=d.destination_card_number||'';
        row.terminal_number=d.terminal_number||'';
        row.direction=d.direction||'unknown';
        row.balance=d.balance!==''&&d.balance!==undefined?Number(d.balance):undefined;
        row.reference_number=d.reference_number||'';
        row.pos_reference_code=d.pos_reference_code||'';
        row.fee_amount=d.fee_amount!==''&&d.fee_amount!==undefined?Number(d.fee_amount):undefined;
        row.account_suffix=d.account_suffix||'';
        row.transaction_time=d.transaction_time||'';
        row.settlement_date=d.settlement_date||'';
      }
      if(a){
        const ap=String(a.purpose||'').trim();
        const staleUnmatched=!row.reconciled&&!mid&&(ap==='تطبیق خودکار'||ap.indexOf('شهریه دانش‌آموز:')===0);
        if(!staleUnmatched){
          if(a.student_id) row.assigned_student_id=Number(a.student_id);
          if(a.student_name) row.assigned_student_name=a.student_name;
          if(ap && ap!=='تطبیق خودکار') row.assigned_purpose=a.purpose;
        }
        row.annotation_updated_at=a.updated_at;
        if(a.direction && String(a.direction)!=='unknown') row.direction=a.direction;
        if(a.balance!==''&&a.balance!==undefined) row.balance=Number(a.balance);
        if(a.card_number||a.bank_account) row.card_number=a.card_number||a.bank_account||'';
      }
      if(mid && !row.assigned_purpose){
        if(tx){
          const k=String(tx.kind||'');
          if(k==='payment'||k==='debt'){
            const q=tuitionById[String(tx.source_id)];
            const st=q?studentById[String(q.student_id)]:null;
            if(q&&q.student_id&&!row.assigned_student_id) row.assigned_student_id=Number(q.student_id);
            if(st&&st.name&&!row.assigned_student_name) row.assigned_student_name=String(st.name);
            row.assigned_purpose=st&&st.name?('شهریه دانش‌آموز: '+st.name):(tx.description||'پرداخت شهریه');
          } else if(k==='expense'){
            const e=expenseById[String(tx.source_id)];
            const cat=e&&e.category?String(e.category):'';
            const desc=String(tx.description||'');
            row.assigned_purpose=cat?(desc&&desc!==cat?(cat+' — '+desc):cat):(desc||'هزینه');
          } else if(k==='claim_settlement'){
            row.assigned_purpose=String(tx.description||'تسویه حساب با مدیر');
          } else if(tx.description){
            row.assigned_purpose=String(tx.description);
          }
        }
      }
      data.push(row);
    }
    const total=data.length;
    const limit=Number((b&&b.limit)||0);
    const offset=Math.max(0,Number((b&&b.offset)||0));
    if(limit>0){
      return {success:true,data:data.slice(offset,offset+limit),total:total,offset:offset,has_more:offset+limit<total};
    }
    return {success:true,data:data};
  } finally {
    if(!outerCache){syncRowsCacheEnabled_=false;syncRowsCache_=Object.create(null);}
    else{syncRowsCacheEnabled_=outerCache;syncRowsCache_=outerCacheObj;}
  }
}
function bankAnnotationSave_(b){
  const u=auth_(b);
  const schoolId=String(b.school_id||(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:''));
  const date=String(b.date||'').trim(), amount=Number(b.amount||0), tracking=String(b.tracking_code||'').trim(), account=String(b.bank_account||'').trim();
  if(u.role!=='senior' && u.role!=='admin' && !userCanAccessSchool_(u,schoolId)){
    const card=digits_(b.card_number||'');
    const ownsPetty=card&&bankActionableRows_().some(r=>r.kind==='petty'&&r.manager_ids.indexOf(String(u.id))>=0&&String(r.school_id||'')===schoolId&&bankAmount_(r.amount)===amount&&bankToIsoDate_(r.date)===bankToIsoDate_(date)&&digits_(r.card||'')===card&&(!account||!r.bank_account||String(r.bank_account)===account));
    if(!ownsPetty)throw new Error('دسترسی به این مدرسه مجاز نیست.');
  }
  if(!date || !amount) throw new Error('تاریخ و مبلغ تراکنش برای ثبت تخصیص الزامی است.');
  const key=bankAnnotationKey_({school_id:schoolId,date:date,amount:amount,tracking_code:tracking,bank_account:account});
  // Inside bank_batch (bankBatchCtx_ set) the annotations are looked up in a per-batch Map and NEW rows are queued
  // and appended with ONE setValues at the end; outside a batch the original per-call behaviour is unchanged.
  const batch=bankBatchCtx_;
  let hit;
  if(batch){
    if(!batch.annByKey){batch.annByKey=new Map();rows_('BankAnnotations').forEach(x=>{const k=bankAnnotationKey_(x.obj);if(!batch.annByKey.has(k))batch.annByKey.set(k,x);});}
    hit=batch.annByKey.get(key)||null;
  } else hit=rows_('BankAnnotations').find(x=>bankAnnotationKey_(x.obj)===key);
  const studentId=String(b.student_id||'');
  if(studentId){
    let student;
    if(batch){
      if(!batch.studentById){batch.studentById=new Map();rows_('Students').forEach(x=>{const k=String(x.obj.id);if(!batch.studentById.has(k))batch.studentById.set(k,x);});}
      student=batch.studentById.get(studentId)||null;
    } else student=findRow_('Students',studentId);
    if(!student)throw new Error('دانش‌آموز انتخاب‌شده یافت نشد.');if(u.role!=='senior'&&!userCanAccessSchool_(u,student.obj.school_id))throw new Error('دانش‌آموز متعلق به مدرسه دیگری است.');
  }
  const values=[hit?hit.obj.id:Utilities.getUuid(),schoolId,date,amount,tracking,account,studentId,String(b.student_name||''),String(b.purpose||''),u.id,now_(),String(b.direction||'unknown'),b.balance===undefined?'':Number(b.balance||0),String(b.card_number||account)];
  if(batch){
    if(hit&&hit.pending!==undefined) batch.pendingAnn[hit.pending]=values; // queued earlier in this batch, not in the sheet yet
    else if(hit) updateRow_('BankAnnotations',hit.row,values);
    else {batch.annByKey.set(key,{row:0,pending:batch.pendingAnn.length,obj:{id:values[0]}});batch.pendingAnn.push(values);}
  } else if(hit) updateRow_('BankAnnotations',hit.row,values); else {sheet_('BankAnnotations').appendRow(values);rowsCacheDrop_('BankAnnotations');}
  return {success:true,message:'تخصیص تراکنش بانکی ذخیره شد.'};
}

function bankReview_(b) {
  const u=auth_(b,['senior','admin']);
  const banks=rows_('Bank').map(x=>x.obj);
  const detailById={};rows_('BankDetails').forEach(x=>{detailById[String(x.obj.bank_id)]=x.obj;});
  const tx=rows_('Transactions').map(x=>x.obj);
  const schools={}; rows_('Schools').forEach(x=>schools[String(x.obj.id)]=x.obj.name);
  const data=tx.filter(bankEligible_).map(t=>{
    const linked=banks.find(x=>String(x.matched_transaction_id||'')===String(t.id));
    const txCodes=bankExtractCodes_(t.tracking_code);
    const candidates=txCodes.length?banks.filter(x=>{
      if(String(x.matched_transaction_id||'')||truthy_(x.matched))return false;
      if(bankAmount_(x.amount)!==bankAmount_(t.amount))return false;
      const sid=String(x.school_id||'').trim();
      if(sid!==''&&sid!=='0'&&sid!==String(t.school_id))return false;
      const d=detailById[String(x.id)]||{};
      const rowCodes=bankRowCodes_(x,d);
      return rowCodes.some(function(c){return txCodes.some(function(tc){return bankSameCode_(c,tc);});});
    }):[];
    const hit=linked||(candidates.length===1?candidates[0]:null);
    const o=Object.assign({},t);
    o.school_name=schools[String(t.school_id)]||'';
    o.bank_found=!!hit;
    o.bank_id=hit?hit.id:'';
    o.bank_amount=hit?hit.amount:'';
    o.bank_tracking_code=hit?hit.tracking_code:'';
    o.reconciled=truthy_(t.reconciled) && truthy_(t.approved);
    return o;
  });
  return {success:true,data:data,bank_count:banks.length,transaction_count:tx.length};
}

/** Runs many queued bank_match / bank_annotation requests in ONE call (one lock, one auth, shared sheet reads).
 *  The phone queued hundreds of them; one HTTP round trip + lock + full-sheet reads each made sync take an hour. */
/**
 * Batch a small ordered set of idempotent financial writes under one Apps Script
 * invocation/ScriptLock. Each item retains its own request_id and durable Requests
 * ledger entry so a timed-out client can safely replay the batch.
 */
function outboxBatch_(b) {
  const batchUser=auth_(b);
  const token=String(b.token||b.authToken||'');
  outboxBatchAuth_={token:token,user:batchUser};
  const items=Array.isArray(b.items)?b.items:[];
  if(!items.length || items.length>100) throw new Error('تعداد موارد دسته باید بین ۱ تا ۱۰۰ باشد.');
  const handlers={
    // Tuition & financial transactions
    tuition_add:tuitionAdd_,
    tuition_update:tuitionUpdate_,
    tuition_delete:tuitionDelete_,
    tuition_bulk_debt:tuitionBulkDebt_,
    expense_add:expenseAdd_,
    expense_update:expenseUpdate_,
    expense_delete:expenseDelete_,
    claim_settle:claimSettle_,
    finance_transaction:financeTransactionAdd_,
    transaction_delete:transactionDelete_,
    transaction_delete_request:transactionDeleteRequest_,
    transaction_delete_review:transactionDeleteReview_,
    transaction_update:transactionUpdate_,
    transaction_review:transactionReview_,
    // Bank reconciliation & accounts
    bank_match:bankMatch_,
    bank_annotation:bankAnnotationSave_,
    bank_unmatch:bankUnmatch_,
    bank_untag:bankUntag_,
    bank_rules_save:bankRulesSave_,
    bank_notify:bankNotify_,
    bank_account_add:bankAccountAdd_,
    bank_account_update:bankAccountUpdate_,
    bank_account_delete:bankAccountDelete_,
    // Students
    student_add:studentAdd_,
    student_update:studentUpdate_,
    student_delete:studentDelete_,
    // Cheques
    cheque_add:chequeAdd_,
    cheque_update:chequeUpdate_,
    cheque_delete:chequeDelete_,
    cheque_review:chequeReview_,
    cheque_collection:chequeCollection_,
    cheque_return:chequeReturn_,
    // Staff & payroll
    staff_add:staffAdd_,
    staff_update:staffUpdate_,
    staff_delete:staffDelete_,
    staff_worklog_add:staffWorkLogAdd_,
    staff_worklog_delete:staffWorkLogDelete_,
    payroll_add:payrollAdd_,
    payroll_delete:payrollDelete_,
    // Admin, categories, messages, SMS logs
    school_add:schoolAdd_,
    school_update:schoolUpdate_,
    school_delete:schoolDelete_,
    manager_add:managerAdd_,
    manager_update:managerUpdate_,
    manager_delete:managerDelete_,
    category_add:categoryAdd_,
    category_update:categoryUpdate_,
    category_delete:categoryDelete_,
    message_add:messageAdd_,
    message_delete:messageDelete_,
    sms_log_add:smsLogAdd_,
    sms_logs_clear:smsLogsClear_,
  };
  const bankIndexedActions={bank_match:1,bank_annotation:1};
  const guardedActions=['tuition_add','tuition_bulk_debt','expense_add','finance_transaction','cheque_review','cheque_collection','cheque_return','cheque_add','staff_worklog_add','payroll_add','bank_account_add','message_add','category_add','manager_add','school_add','staff_add','bank_upload'];
  const results=[];
  const startedAt=Date.now();
  let loopStart=startedAt;
  // Read the Requests ledger once per batch instead of rereading the whole sheet for every item.
  const requestRows=rows_('Requests',true);
  const requestByKey=new Map(requestRows.map(x=>[String(x.obj.user_id)+':'+String(x.obj.id),x]));
  const pendingRequests=[];
  const cachePrev={enabled:syncRowsCacheEnabled_,cache:syncRowsCache_,dw:deferredWrites_,dh:deferredHeaders_,audit:outboxPendingAudit_,bankCtx:bankBatchCtx_};
  if(OUTBOX_BATCH_CACHE_){
    syncRowsCache_=Object.create(null);
    outboxIdMemo_=Object.create(null);
    syncRowsCacheEnabled_=true;
    outboxCacheGuard_=true;
    deferredWrites_={};
    deferredHeaders_={};
    outboxPendingAudit_=[];
  }
  bankBatchCtx_={pendingAnn:[],annByKey:null,studentById:null,mi:null};
  // A run of consecutive adds is collected and written once. Nothing in it is reported as saved until that write worked.
  const bulkActions={expense_add:1,tuition_add:1};
  let run=null;
  const commitRun=()=>{
    if(!run)return;
    const done=run;run=null;
    try{
      flushBulkAppend_();
    }catch(err){
      for(let i=done.start;i<results.length;i++){
        if(results[i]&&results[i].success)results[i]={success:false,retry:true,error:'نوشتن دسته در شیت ناموفق بود؛ دوباره ارسال می‌شود. '+String(err.message||err)};
      }
      // Forget everything that belonged to the unwritten rows: idempotency records, bank links, audit lines, ids.
      pendingRequests.splice(done.requests).forEach(r=>requestByKey.delete(String(r[1])+':'+String(r[0])));
      if(outboxPendingAudit_)outboxPendingAudit_.length=done.audits;
      if(deferredWrites_)delete deferredWrites_['Bank'];
      rowsCacheDrop_('Bank');
      outboxIdMemo_=Object.create(null);
    }finally{
      bulkAppend_=null;
    }
  };
  try {
    for(let index=0;index<items.length;index++) {
      // The write lock is held for the whole batch, so end it and let other phones in between batches. Unprocessed
      // items are explicitly retryable.
      // The first item also pays for reading the big sheets (can be most of a minute), so the 25s budget starts after
      // it. The 65s ceiling keeps the answer inside the app's 90s request timeout.
      if(index===1) loopStart=Date.now();
      if(index>0 && (Date.now()-loopStart>25000 || Date.now()-startedAt>65000)) {
        for(let rest=index;rest<items.length;rest++) results.push({success:false,retry:true,error:'برای ادامه، دسته بعدی ارسال می‌شود.'});
        break;
      }
      const item=Object.assign({},items[index]||{});
      const action=String(item.action||'').toLowerCase();
      const handler=Object.prototype.hasOwnProperty.call(handlers,action)?handlers[action]:null;
      if(!handler) {
        results.push({success:false,error:'این نوع عملیات در ارسال دسته‌ای پشتیبانی نمی‌شود.',action:action});
        continue;
      }
      if(!bulkActions[action]) commitRun();
      else if(!run && deferredWrites_) {
        // Earlier bank updates are written now, so a failed run can safely discard only its own.
        flushDeferredWrites_();deferredWrites_={};
        bulkAppend_={};
        run={start:results.length,requests:pendingRequests.length,audits:outboxPendingAudit_?outboxPendingAudit_.length:0};
      }
      item.token=b.token;
      item.owner=b.owner;
      if(!item.request_id) item.request_id=Utilities.getUuid();
      const isGuarded=guardedActions.indexOf(action)>=0;
      const isBankIndexed=Boolean(bankIndexedActions[action]);
      let requestRecord=null;
      let reqArr=null;
      try {
        // Authentication is validated once for the batch; action handlers reuse that validated user.
        const user=batchUser;
        if(isGuarded) {
          const requestKey=String(user.id)+':'+String(item.request_id);
          const old=requestByKey.get(requestKey);
          const fingerprint=Object.keys(item).filter(k=>k!=='token'&&k!=='request_id').sort().map(k=>[k,item[k]]);
          const hash=sha256_(JSON.stringify(fingerprint));
          if(old) {
            if(old.obj.action!==action||old.obj.payload_hash!==hash) throw new Error('شناسه عملیات با اطلاعات دیگری استفاده شده است.');
            if(old.obj.status==='DONE') {
              try { results.push(JSON.parse(old.obj.result)); }
              catch(_) { results.push({success:false,needs_review:true,error:'پاسخ ذخیره‌شده عملیات قابل خواندن نیست؛ بررسی مدیر ارشد لازم است.'}); }
              continue;
            }
            results.push({success:false,needs_review:true,error:'نتیجه ثبت قبلی نیاز به بررسی مدیر ارشد دارد؛ عملیات دوباره اجرا نشد.'});
            continue;
          }
          const reqCreated=now_();
          reqArr=[item.request_id,user.id,action,hash,'PENDING','',reqCreated];
          requestRecord={row:0,obj:{id:item.request_id,user_id:user.id,action:action,payload_hash:hash,status:'PENDING',result:'',created_at:reqCreated}};
          requestRows.push(requestRecord);
          requestByKey.set(requestKey,requestRecord);
          pendingRequests.push(reqArr);
        }

        // If a non-bank action runs in a mixed batch, drop the lazy bank/student lookup maps
        // so subsequent bank_match/bank_annotation items always see fresh rows.
        if(!isBankIndexed && bankBatchCtx_) {
          bankBatchCtx_.mi=null;
          bankBatchCtx_.studentById=null;
        }
        const prevGuard=outboxCacheGuard_;
        if(isBankIndexed) outboxCacheGuard_=false;
        let result;
        try {
          result=handler(item);
        } finally {
          outboxCacheGuard_=prevGuard;
        }
        if(result && result.success) {
          try { auditAfterAction_(action,item,result); } catch(_) {}
        }
        const savedResult=result||{success:false,error:'پاسخ خالی سرور'};
        if(isGuarded && requestRecord && reqArr) {
          const savedStr=JSON.stringify(savedResult);
          requestRecord.obj.status='DONE';
          requestRecord.obj.result=savedStr;
          reqArr[4]='DONE';
          reqArr[5]=savedStr;
        }
        results.push(savedResult);
      } catch(err) {
        if(isGuarded && reqArr) {
          reqArr[4]='REVIEW';
          if(requestRecord) requestRecord.obj.status='REVIEW';
          results.push({success:false,needs_review:true,error:String(err.message||err)+' | ثبت مجدد انجام نشود؛ ردیف Requests باید بررسی شود.'});
        } else {
          results.push({success:false,error:String(err.message||err)});
        }
      }
    }
    commitRun();
    return {success:true,results:results,count:results.length};
  } finally {
    try { commitRun(); } catch(_) {}
    bulkAppend_=null;
    const pendingBankAnn=(bankBatchCtx_ && bankBatchCtx_.pendingAnn)?bankBatchCtx_.pendingAnn:[];
    try { flushDeferredWrites_(); } catch(_) {}
    try { if(pendingBankAnn.length) appendRowsByHeaders_('BankAnnotations',pendingBankAnn); } catch(_) {}
    try { if(outboxPendingAudit_ && outboxPendingAudit_.length) appendRowsByHeaders_('ActivityLogs',outboxPendingAudit_); } catch(_) {}
    try { if(pendingRequests.length) appendRowsByHeaders_('Requests',pendingRequests); } catch(_) {}
    try { SpreadsheetApp.flush(); } catch(_) {}
    outboxBatchAuth_=null;
    bankBatchCtx_=cachePrev.bankCtx||null;
    outboxCacheGuard_=false;outboxIdMemo_=Object.create(null);
    outboxPendingAudit_=cachePrev.audit||null;
    deferredWrites_=cachePrev.dw||null;
    deferredHeaders_=cachePrev.dh||{};
    syncRowsCacheEnabled_=cachePrev.enabled;syncRowsCache_=cachePrev.cache;
  }
}

/** Per-batch state while bank_batch runs (null otherwise): lazily built lookup Maps and queued new annotation rows. */
var bankBatchCtx_=null;
function bankBatchIndex_(){
  const c=bankBatchCtx_;if(c.mi)return c.mi;
  const bankAll=rows_('Bank'),detailByBank={};
  rows_('BankDetails').forEach(x=>{detailByBank[String(x.obj.bank_id)]=x.obj;});
  const mi={bankById:new Map(),byAmount:new Map(),codes:new Map(),banksByTx:new Map(),txById:new Map(),txBySource:new Map()};
  bankAll.forEach(x=>{
    const id=String(x.obj.id);if(!mi.bankById.has(id))mi.bankById.set(id,x);
    const amt=bankAmount_(x.obj.amount);let l=mi.byAmount.get(amt);if(!l){l=[];mi.byAmount.set(amt,l);}l.push(x);
    const d=detailByBank[id]||{};
    mi.codes.set(x,bankRowCodes_(x.obj,d)); // normalised once per row, not once per queued item
    bankBatchLink_(mi,String(x.obj.matched_transaction_id||''),x);
  });
  rows_('Transactions').forEach(x=>{
    const id=String(x.obj.id);if(!mi.txById.has(id))mi.txById.set(id,x);
    const s=String(x.obj.source_id);let l=mi.txBySource.get(s);if(!l){l=[];mi.txBySource.set(s,l);}l.push(x);
  });
  c.mi=mi;return mi;
}
function bankBatchLink_(mi,txId,entry){let s=mi.banksByTx.get(txId);if(!s){s=new Set();mi.banksByTx.set(txId,s);}s.add(entry);}

function bankBatch_(b){
  const batchUser=auth_(b);
  const items=Array.isArray(b.items)?b.items:[];
  if(items.length>500)throw new Error('حداکثر ۵۰۰ مورد در هر دسته.');
  const handlers={bank_match:bankMatch_,bank_annotation:bankAnnotationSave_};
  const token=String(b.token||b.authToken||'');
  // Authenticate ONCE: auth_() otherwise does a cache read + JSON parse + Managers scan + sha256 for every single item.
  outboxBatchAuth_={token:token,user:batchUser};
  bankBatchCtx_={pendingAnn:[],annByKey:null,studentById:null,mi:null};
  syncRowsCache_=Object.create(null);syncRowsCacheEnabled_=true;deferredWrites_={};deferredHeaders_={};
  const results=[];const t0=Date.now();
  try{
    items.forEach(it=>{
      // Stay well inside the client's timeout: leave the rest for the next call (retry:true = not processed, not failed).
      if(Date.now()-t0>45000){results.push({success:false,retry:true,error:'زمان دسته تمام شد'});return;}
      const fn=handlers[String(it&&it.action||'')];
      if(!fn){results.push({success:false,error:'عمل پشتیبانی‌نشده در دسته'});return;}
      try{
        const r=fn(Object.assign({},it,{token:token}));
        results.push(r&&r.success?{success:true}:{success:false,error:String(r&&(r.error||r.message)||'ناموفق')});
      }catch(err){results.push({success:false,error:String(err&&err.message||err)});}
    });
    flushDeferredWrites_(); // all collected cell updates, a few column-wide writes
    if(bankBatchCtx_.pendingAnn.length)appendRowsByHeaders_('BankAnnotations',bankBatchCtx_.pendingAnn); // all NEW annotations in one write
  } finally {outboxBatchAuth_=null;bankBatchCtx_=null;deferredWrites_=null;deferredHeaders_={};syncRowsCacheEnabled_=false;syncRowsCache_=Object.create(null);}
  return {success:true,results:results};
}
function bankMatch_(b) {
  const actor=auth_(b);
  const senior=isSenior_(actor);
  let managerOwnedRow=null;
  const bankAll=rows_('Bank'); // read once: each full-sheet read is slow and the script lock is held meanwhile
  const bx=bankBatchCtx_?bankBatchIndex_():null; // inside bank_batch: Map lookups instead of a full scan per item
  let hit=(bx?bx.bankById.get(String(b.id)):bankAll.find(x=>String(x.obj.id)===String(b.id)))||null;
  const reqCodes=[b.tracking_code,b.reference_number,b.pos_reference_code].reduce(function(acc,val){
    bankExtractCodes_(val).forEach(function(c){if(acc.indexOf(c)<0)acc.push(c);});
    return acc;
  },[]);
  if(!hit&&reqCodes.length&&b.amount!==undefined){
    // Rows imported from the app are identified by their content until the app learns the sheet ids.
    const amt=bankAmount_(b.amount);
    // The code a manager typed may be the bank's short tracking code OR the reference/POS number (BankDetails).
    let codeOk,pool=bankAll;
    if(bx){
      pool=bx.byAmount.get(amt)||[];
      codeOk=x=>bx.codes.get(x).some(c=>reqCodes.some(rc=>bankSameCode_(c,rc)));
    } else {
      const detailByBank={};rows_('BankDetails').forEach(x=>{detailByBank[String(x.obj.bank_id)]=x.obj;});
      codeOk=x=>bankRowCodes_(x.obj,detailByBank[String(x.obj.id)]||{}).some(c=>reqCodes.some(rc=>bankSameCode_(c,rc)));
    }
    // A statement row has NO school until its terminal/card is registered, while the app already knows the school of
    // the payment it matched: accept an empty school, prefer the same school, then still-unmatched rows, then the lowest id.
    const schoolOk=x=>!b.school_id||String(x.obj.school_id||'').trim()===''||String(x.obj.school_id||'').trim()==='0'||String(x.obj.school_id)===String(b.school_id);
    const base=pool.filter(x=>bankAmount_(x.obj.amount)===amt&&codeOk(x)&&schoolOk(x));
    // Prefer the exact date; otherwise accept a close date (<= 5 days) and finally any matching row by exact amount+code.
    let cands=b.date?base.filter(x=>bankToIsoDate_(x.obj.date)===bankToIsoDate_(b.date)):base;
    if(!cands.length&&b.date) cands=base.filter(x=>bankDayDiff_(x.obj.date,b.date)<=5);
    if(!cands.length&&b.date) cands=base;
    const rank=x=>(String(x.obj.matched_transaction_id||'')!==''?4:0)+(b.school_id&&String(x.obj.school_id)===String(b.school_id)?0:1);
    cands.sort((p,q)=>rank(p)-rank(q)||Number(p.obj.id)-Number(q.obj.id));
    hit=cands[0]||null;
  }
  if(!hit) throw new Error('تراکنش بانکی با این مبلغ و کد پیگیری/مرجع در شیت «Bank» یافت نشد؛ صورتحساب بانک را دوباره وارد کنید یا کد را اصلاح کنید.');
  if(!senior){
    managerOwnedRow=bankActionableRows_().find(r=>String(r.id)===String(hit.obj.id)&&r.manager_ids.indexOf(String(actor.id))>=0)||null;
    if(!managerOwnedRow)throw new Error('این ردیف بانکی در فهرست اقدام مجاز شما نیست؛ فقط تراکنش‌های مدرسه یا کارت تن‌خواه خودتان قابل ثبت است.');
  }
  let transactionId=String(b.transaction_id||'');
  if(b.source_type && String(b.source_type)!=='ledger' && b.source_id!==undefined && String(b.source_id)!==''){
    const kinds=String(b.source_type)==='expense'?['expense']:String(b.source_type)==='claim_settlement'?['claim_settlement']:['payment','debt'];
    const led=bx
      ?(bx.txBySource.get(String(b.source_id))||[]).find(x=>kinds.indexOf(String(x.obj.kind))>=0)
      :rows_('Transactions').find(x=>String(x.obj.source_id)===String(b.source_id)&&kinds.indexOf(String(x.obj.kind))>=0);
    if(led) transactionId=String(led.obj.id);
  }
  const txById_=id=>bx?(bx.txById.get(String(id))||null):findRow_('Transactions',id);
  let tx=txById_(transactionId);
  if(!tx){
    // The id the phone sent did not resolve (stale/mapped id). Resolve the ledger row from the bank row itself, by
    // tracking/reference code + amount. The school is NOT required: card-to-card statement rows often have no school.
    const hc=bx?bx.codes.get(hit):(()=>{const d=bankDetailRow_(hit.obj.id);return bankRowCodes_(hit.obj,d?d.obj:{});})();
    const codeHit=t=>{const tc=bankExtractCodes_(t.tracking_code);return tc.length&&hc.some(c=>c!==''&&tc.some(tcc=>bankSameCode_(c,tcc)));};
    const bAmt=bankAmount_(hit.obj.amount);
    const linkedId=String(hit.obj.matched_transaction_id||'');
    const linked=linkedId!==''?txById_(linkedId):null;
    if(linked&&bankAmount_(linked.obj.amount)===bAmt&&codeHit(linked.obj)){
      tx=linked;transactionId=linkedId; // the server already holds this exact link: treat the queued item as done (idempotent)
    } else {
      const cands=rows_('Transactions').filter(x=>{
        const t=x.obj;
        return String(t.kind)!=='debt'&&bankEligible_(t)&&String(t.payment_source)!=='چک'&&bankAmount_(t.amount)===bAmt&&codeHit(t)
          &&!(bx?Array.from(bx.banksByTx.get(String(t.id))||[]):rows_('Bank').filter(z=>String(z.obj.matched_transaction_id||'')===String(t.id))).some(z=>String(z.obj.id)!==String(hit.obj.id));
      });
      const near=cands.filter(x=>bankDayDiff_(x.obj.date,hit.obj.date)<=5);
      const pick=near.length===1?near[0]:(near.length===0&&cands.length===1?cands[0]:null);
      if(pick){tx=pick;transactionId=String(pick.obj.id);}
    }
  }
  if(!tx) throw new Error('تراکنش اپ یافت نشد.');
  let chequeRow=null;
  if(String(tx.obj.payment_source)==='چک'){
    chequeRow=rows_('Cheques').find(x=>(String(x.obj.tuition_id||'')!==''&&String(x.obj.tuition_id)===String(tx.obj.source_id))||(String(x.obj.sayad_id||'')!==''&&String(x.obj.sayad_id)===String(tx.obj.tracking_code)&&String(x.obj.school_id)===String(tx.obj.school_id)&&Number(x.obj.amount)===Number(tx.obj.amount)))||null;
    if(!chequeRow||String(chequeRow.obj.collection_status)!=='cleared') throw new Error('این چک هنوز توسط مدیر ارشد «وصول‌شده» تأیید نشده است؛ ابتدا چک را سرحساب و در سررسید وصول کنید.');
  }
  if(!bankEligible_(tx.obj))throw new Error('این تراکنش نقدی، بدهی یا هزینه شخصی قابل تطبیق بانکی نیست.');
  if(!senior){
    const allowedSchools=new Set(userSchoolIds_(actor).map(String));
    if(managerOwnedRow.kind==='petty'&&managerOwnedRow.school_id)allowedSchools.add(String(managerOwnedRow.school_id));
    const txSchools=bankTxSchoolIds_(tx.obj).map(String);
    if(!allowedSchools.size||!txSchools.length||!txSchools.every(id=>allowedSchools.has(id)))throw new Error('شما فقط مجاز به تطبیق اسناد مدرسه یا کارت تن‌خواه متعلق به خودتان هستید.');
    if(b.school_id&&String(b.school_id)!=='0'&&!allowedSchools.has(String(b.school_id)))throw new Error('مدرسه انتخاب‌شده خارج از محدوده دسترسی شماست.');
  }
  const linkedElsewhere=bx
    ?Array.from(bx.banksByTx.get(transactionId)||[]).some(x=>String(x.obj.id)!==String(hit.obj.id))
    :bankAll.some(x=>String(x.obj.matched_transaction_id||'')===transactionId&&String(x.obj.id)!==String(hit.obj.id));
  if(linkedElsewhere)
    throw new Error('این تراکنش به ردیف بانکی دیگری متصل است.');
  if(String(tx.obj.kind)==='debt') throw new Error('بدهی دانش‌آموز قابل تطبیق با بانک نیست.');
  // School is NOT a condition for linking: a card reader or account can belong to another complex, so the payment's own
  // school is authoritative and is written onto the bank row below. Access limits for managers were checked above.
  const bankAmount=Number(hit.obj.amount);
  const txAmount=Number(tx.obj.amount);
  if(!Number.isFinite(bankAmount)||!Number.isFinite(txAmount)||bankAmount<=0||txAmount<=0) throw new Error('مبلغ تراکنش معتبر نیست.');
  if(bankAmount!==txAmount) throw new Error('مبلغ تراکنش بانکی با مبلغ تراکنش نرم‌افزار برابر نیست.');
  const existingBankLink=String(hit.obj.matched_transaction_id||'').trim();
  if(existingBankLink && existingBankLink!==transactionId) throw new Error('این ردیف بانکی قبلاً به تراکنش دیگری متصل شده است؛ ابتدا تطبیق قبلی را لغو کنید.');
  if(String(hit.obj.matched_transaction_id||'')!==transactionId && truthy_(hit.obj.matched) && existingBankLink!==transactionId) throw new Error('وضعیت این ردیف بانکی قبلاً تطبیق‌شده است اما شناسه سند آن مشخص نیست؛ بررسی دستی لازم است.');
  if(truthy_(tx.obj.reconciled) && truthy_(tx.obj.approved) && String(hit.obj.matched_transaction_id)!==transactionId) throw new Error('این تراکنش قبلاً تطبیق و تأیید شده است.');
  const prevLinkedTx=String(hit.obj.matched_transaction_id||'');
  const keepSchool=(!senior&&managerOwnedRow&&managerOwnedRow.kind==='petty'&&managerOwnedRow.school_id)?managerOwnedRow.school_id:(String(tx.obj.school_id||'').trim()!==''&&String(tx.obj.school_id)!=='0'?tx.obj.school_id:hit.obj.school_id);
  updateRow_('Bank',hit.row,[
    hit.obj.id,hit.obj.date,keepSchool,hit.obj.amount,hit.obj.description,
    hit.obj.tracking_code,hit.obj.bank_account,hit.obj.created_at,transactionId,
    true,hit.obj.approved
  ]);
  if(bx){ // keep the per-batch "bank row -> linked transaction" index in step with the cached row that was just patched
    const prev=bx.banksByTx.get(prevLinkedTx);if(prev)prev.delete(hit);
    bankBatchLink_(bx,transactionId,hit);
  }
  updateRow_('Transactions',tx.row,[
    tx.obj.id,tx.obj.date,tx.obj.school_id,tx.obj.kind,tx.obj.amount,tx.obj.description,
    tx.obj.tracking_code,tx.obj.image_url,tx.obj.created_by,tx.obj.created_at,
    true,tx.obj.approved,tx.obj.source_id,tx.obj.payment_source||''
  ]);
  const bankIdStr=String(hit.obj.id);
  if(String(tx.obj.bank_transaction_id||'')!==bankIdStr) patchRow_('Transactions',tx.row,{bank_transaction_id:bankIdStr});
  if(String(tx.obj.kind)==='expense'&&tx.obj.source_id){
    const expRow=findRow_('Expenses',tx.obj.source_id);
    if(expRow) patchRow_('Expenses',expRow.row,{reconciled:true,bank_transaction_id:bankIdStr});
  } else if((String(tx.obj.kind)==='payment'||String(tx.obj.kind)==='debt')&&tx.obj.source_id){
    const tuiRow=findRow_('Tuition',tx.obj.source_id);
    if(tuiRow) patchRow_('Tuition',tuiRow.row,{reconciled:true});
  }
  if(chequeRow) patchRow_('Cheques',chequeRow.row,{bank_reconciled:true,bank_status:'paid',bank_date:String(hit.obj.date||'')});
  return {success:true,matched:true};
}

function bankUnmatch_(b) {
  auth_(b,['senior','admin']);
  const bankId=String(b.id||b.bank_id||'').trim();
  if(!bankId) throw new Error('شناسه ردیف بانکی ارسال نشده است.');
  const bankHit=findRow_('Bank',bankId);
  const linkedId=bankHit?String(bankHit.obj.matched_transaction_id||'').trim():'';
  const linkedRows=rows_('Transactions').filter(x =>
    (linkedId!=='' && String(x.obj.id)===linkedId) || String(x.obj.bank_transaction_id||'')===bankId
  );
  let cleared=0;
  const touchedExp={};
  linkedRows.forEach(x=>{
    const tx=x.obj;
    patchRow_('Transactions',x.row,{reconciled:false,bank_transaction_id:''});
    const sourceId=String(tx.source_id||'').trim();
    if(String(tx.kind)==='expense'&&sourceId){
      const source=findRow_('Expenses',sourceId);
      if(source){patchRow_('Expenses',source.row,{reconciled:false,bank_transaction_id:''});touchedExp[String(source.row)]=true;}
    } else if((String(tx.kind)==='payment'||String(tx.kind)==='debt')&&sourceId){
      const source=findRow_('Tuition',sourceId);
      if(source) patchRow_('Tuition',source.row,{reconciled:false});
    }
    cleared++;
  });
  rows_('Expenses').forEach(ex=>{
    if(!touchedExp[String(ex.row)] && String(ex.obj.bank_transaction_id||'')===bankId){
      patchRow_('Expenses',ex.row,{reconciled:false,bank_transaction_id:''});
    }
  });
  if(bankHit){
    patchRow_('Bank',bankHit.row,{matched_transaction_id:'',matched:false});
    const z=bankHit.obj,k1=bankAnnotationKey_(z),k2=bankAnnotationAltKey_(z);
    rows_('BankAnnotations').forEach(ax=>{
      const ao=ax.obj;
      if(bankAnnotationKey_(ao)===k1||bankAnnotationAltKey_(ao)===k2){
        patchRow_('BankAnnotations',ax.row,{student_id:'',student_name:'',purpose:''});
      }
    });
  }
  return {success:true,unmatched:true,cleared_transactions:cleared,bank_id:bankId,bank_row_missing:!bankHit};
}

function transactionReview_(b){
  const u=auth_(b,['senior','admin']);
  const status=String(b.status||b.review_status||'');
  if(['approved','rejected','pending'].indexOf(status)<0) throw new Error('وضعیت بررسی نامعتبر است.');
  const approved=status==='approved';
  const reason=status==='rejected'?String(b.rejection_reason||'').slice(0,500):'';
  let sourceTable='',sourceId='';
  const srcType=String(b.source_type||'').toLowerCase();
  if(srcType && b.source_id!==undefined && String(b.source_id)!==''){
    sourceTable=(srcType==='expense'||srcType==='expenses')?'Expenses':'Tuition';
    sourceId=String(b.source_id);
  } else {
    // Legacy: `id` is a row id of the Transactions ledger.
    const hit=findRow_('Transactions',b.id); if(!hit) throw new Error('تراکنش یافت نشد.');
    sourceId=String(hit.obj.source_id||'');
    sourceTable=String(hit.obj.kind)==='expense'?'Expenses':((String(hit.obj.kind)==='payment'||String(hit.obj.kind)==='debt')?'Tuition':'');
    if(!sourceTable) patchRow_('Transactions',hit.row,{approved:approved,review_status:status,rejection_reason:reason});
  }
  let touched=0;
  if(sourceTable){
    const src=findRow_(sourceTable,sourceId);
    if(!src) throw new Error('رکورد اصلی تراکنش یافت نشد.');
    if(!isSenior_(u)&&!userCanAccessSchool_(u,src.obj.school_id)) throw new Error('دسترسی مجاز نیست.');
    patchRow_(sourceTable,src.row,{approved:approved,review_status:status,rejection_reason:reason}); touched++;
    const ledgerKinds=sourceTable==='Expenses'?['expense']:['payment','debt'];
    rows_('Transactions').forEach(x=>{
      if(String(x.obj.source_id)===sourceId && ledgerKinds.indexOf(String(x.obj.kind))>=0){ patchRow_('Transactions',x.row,{approved:approved,review_status:status,rejection_reason:reason}); touched++; }
    });
  }
  return {success:true,approved:approved,review_status:status,updated_rows:touched};
}
function bankExpandSci_(s){
  var m=String(s||'').trim().match(/^([0-9]+)(?:\.([0-9]+))?[eE]\+?([0-9]+)$/);
  if(!m)return s;
  var intP=m[1]||'',fracP=m[2]||'',exp=Number(m[3]);
  if(!Number.isFinite(exp)||exp>40)return s;
  var dg=intP+fracP,shift=exp-fracP.length;
  return shift>=0?(dg+'0'.repeat(shift)):(dg.slice(0,dg.length+shift)+'.'+dg.slice(dg.length+shift));
}
function bankCodeNorm_(v){
  var s=String(v==null?'':v)
    .replace(/[۰-۹]/g,function(c){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c));})
    .replace(/[٠-٩]/g,function(c){return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));})
    .trim();
  s=bankExpandSci_(s).replace(/\.0+$/,'');
  return s.replace(/[^0-9A-Za-z]/g,'').toUpperCase().replace(/^0+(?=.)/,'');
}
function bankExtractCodes_(v){
  var raw=String(v==null?'':v)
    .replace(/[۰-۹]/g,function(c){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c));})
    .replace(/[٠-٩]/g,function(c){return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));})
    .trim();
  if(!raw) return [];
  var seen={},out=[];
  var add=function(p){
    var c=bankCodeNorm_(p);
    if(c && c!=='بانکی' && !seen[c]){seen[c]=true;out.push(c);}
  };
  add(raw);
  raw.split(/[:：/\\|،,;؛\s\-–—]+/).forEach(function(part){
    if(part && part.trim().length>=2) add(part);
  });
  var numRuns=raw.match(/\d{4,24}/g)||[];
  numRuns.forEach(function(nr){ add(nr); });
  return out;
}
function bankExtractDescCodes_(desc,cardSet){
  var raw=String(desc==null?'':desc)
    .replace(/[۰-۹]/g,function(c){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c));})
    .replace(/[٠-٩]/g,function(c){return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));});
  var matches=raw.match(/\d{6,24}/g)||[];
  var seen={},out=[];
  matches.forEach(function(m){
    if(cardSet&&cardSet[m])return;
    var c=bankCodeNorm_(m);
    if(c&&c.length>=5&&!seen[c]){seen[c]=true;out.push(c);}
  });
  var labeledRe=/(?:(?:کد|شماره)\s*)?(?:پیگیری|رهگیری|مرجع|ارجاع|شبا|فیش|حواله|سند|سریال|شناسه|trace|rrn|ref|serial)[:：\s#-]*(\d{5,24})/gi;
  var lm;
  while((lm=labeledRe.exec(raw))!==null){
    var m5=lm[1];
    if(cardSet&&cardSet[m5])continue;
    var c5=bankCodeNorm_(m5);
    if(c5&&c5.length>=5&&!seen[c5]){seen[c5]=true;out.push(c5);}
  }
  return out;
}
function bankRowCodes_(z,d){
  var cardSet={};
  [d&&d.source_card_number,d&&d.destination_card_number,z&&z.card_number].forEach(function(cv){
    var dg=digits_(cv||'');
    if(dg.length>=12)cardSet[dg]=true;
  });
  var seen={},out=[];
  var push=function(c){if(c&&!seen[c]){seen[c]=true;out.push(c);}};
  [z&&z.tracking_code,d&&d.reference_number,d&&d.pos_reference_code].forEach(function(val){
    bankExtractCodes_(val).forEach(push);
  });
  bankExtractDescCodes_(z&&z.description,cardSet).forEach(push);
  return out;
}
function bankSameCode_(a,b){
  if(!a||!b)return false;
  if(a===b)return true;
  var minLen=Math.min(a.length,b.length),maxLen=Math.max(a.length,b.length);
  if(minLen>=5&&maxLen>=6&&(a.endsWith(b)||b.endsWith(a)))return true;
  return (minLen>=6&&maxLen>=10)&&(a.indexOf(b)>=0||b.indexOf(a)>=0);
}
function bankJalaliToGregorianIso_(jy,jm,jd){
  var gdm=[0,31,28,31,30,31,30,31,31,30,31,30,31];
  var jdm=[0,31,31,31,31,31,31,30,30,30,30,30,29];
  var days=365*(jy-979)+Math.floor((jy-979)/33)*8+Math.floor((((jy-979)%33)+3)/4);
  for(var i=1;i<jm;i++) days+=jdm[i];
  days+=jd-1;
  var gday=days+79;
  var gy=1600+400*Math.floor(gday/146097);
  gday%=146097;
  var leap=true;
  if(gday>=36525){gday--;gy+=100*Math.floor(gday/36524);gday%=36524;if(gday>=365)gday++;}
  gy+=4*Math.floor(gday/1461);
  gday%=1461;
  if(gday>=366){leap=false;gday--;gy+=Math.floor(gday/365);gday%=365;}
  var gm=1;
  while(gday>=gdm[gm]+(gm===2&&leap?1:0)){gday-=gdm[gm]+(gm===2&&leap?1:0);gm++;}
  return String(gy)+'-'+String(gm).padStart(2,'0')+'-'+String(gday+1).padStart(2,'0');
}
function bankToIsoDate_(v){
  if(v instanceof Date && Number.isFinite(v.getTime())) return Utilities.formatDate(v,sheetTimeZone_(),'yyyy-MM-dd');
  var s=String(v||'').trim()
    .replace(/[۰-۹]/g,function(c){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c));})
    .replace(/[٠-٩]/g,function(c){return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));})
    .slice(0,10);
  var jm=s.match(/^(1[34]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if(jm) return bankJalaliToGregorianIso_(Number(jm[1]),Number(jm[2]),Number(jm[3]));
  var gm=s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if(gm) return gm[1]+'-'+String(Number(gm[2])).padStart(2,'0')+'-'+String(Number(gm[3])).padStart(2,'0');
  return s;
}
function bankDayDiff_(a,b){const x=new Date(bankToIsoDate_(a)),y=new Date(bankToIsoDate_(b));if(isNaN(x.getTime())||isNaN(y.getTime()))return 0;return Math.abs((x.getTime()-y.getTime())/86400000);}
const MAX_BANK_FEE_AMOUNT_ = 500000;
function bankNormalizeFeeText_(v){
  return String(v==null?'':v)
    .replace(/[۰-۹]/g,function(d){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d));})
    .replace(/[٠-٩]/g,function(d){return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d));})
    .replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u064B-\u065F\u0670\u0640]/g,'')
    .replace(/[\u200c\u200f]+/g,' ')
    .replace(/\s+/g,' ').trim().toLowerCase();
}
var BANK_FEE_PREFIX_RE_ = /^(?:برداشت\s*(?:بابت\s*)?)?(?:کارمزد|ابونمان|آبونمان|ابونمه|آبونمه|هزینه\s*(?:پیامک|خدمات\s*بانکی)|commission\b|bank\s*fee\b|service\s*charge\b)/;
function bankIsTransferOrAchText_(norm){
  if(!norm)return false;
  var mentionsAch=/(?:^|[^a-z])(?:ach|ahc|swift)(?:[a-z0-9]*)(?:$|[^a-z])/i.test(norm);
  var hasCompoundFee=/و\s*کارمزد/.test(norm);
  var startsWithFee=BANK_FEE_PREFIX_RE_.test(norm);
  if(hasCompoundFee)return true;
  if(mentionsAch&&!startsWithFee)return true;
  if(startsWithFee)return false;
  return /^(?:حواله|انتقال|واریز|برداشت|پایا|ساتنا|پل|شبا|خرید|پرداخت\s*قبض|چک|اقساط|تسهیلات)/i.test(norm) ||
    /(?:انتقال\s*وجه|کارت\s*به\s*کارت|واریز\s*از|برداشت\s*از|\bwire\s*transfer\b|\btransfer\b)/i.test(norm);
}
function bankIsFeeRow_(o,d){
  var amount=bankAmount_(o&&o.amount);
  if(!amount||amount<=0||amount>MAX_BANK_FEE_AMOUNT_)return false;
  var dir=String(d&&d.direction||'unknown');
  if(dir==='deposit'||dir==='pos_sale')return false;
  var norm=bankNormalizeFeeText_(o&&o.description);
  if(bankIsTransferOrAchText_(norm))return false;
  var explicitFeeText=BANK_FEE_PREFIX_RE_.test(norm) || /(?:کارمزد|ابونمان|آبونمان|ابونمه|آبونمه|پیامک|sms\s*fee|service\s*charge|commission|\bfee\b)/i.test(norm);
  if(bankTermNorm_(d&&d.terminal_number)&&(dir!=='withdrawal'||!explicitFeeText))return false;
  if(explicitFeeText)return true;
  var feeAmt=bankAmount_(d&&d.fee_amount);
  return feeAmt>0&&feeAmt<=MAX_BANK_FEE_AMOUNT_;
}
function bankIsFeeExpenseTx_(t, expObj){
  if(String(t&&t.kind)!=='expense')return false;
  var catId=String((t&&t.category_id)||(expObj&&expObj.category_id)||'').trim();
  if(catId==='10')return true;
  var blob=bankNormalizeFeeText_([expObj&&expObj.category,t.category,t.description,t.tracking_code].filter(Boolean).join(' '));
  return /(?:کارمزد|ابونمان|آبونمان|پیامک|bank\s*fee|^fee-)/i.test(blob);
}
function bankIsOutgoingKind_(kind){
  var k=String(kind||'');
  return k==='expense'||k==='claim_settlement';
}
function bankTxSchoolIds_(t){
  var seen={},out=[];
  var add=function(v){var s=String(v==null?'':v).trim();if(s&&s!=='0'&&!seen[s]){seen[s]=true;out.push(s);}};
  add(t&&t.school_id);
  if(String(t&&t.kind)==='claim_settlement'&&/^\s*\d+(\s*,\s*\d+)*\s*$/.test(String(t&&t.linked_account_name||''))){
    String(t.linked_account_name||'').split(',').forEach(add);
  }
  return out;
}
function ensureClaimSettlementLedgerRows_(){
  var settles=rows_('ClaimSettlements');
  if(!settles.length)return 0;
  var existing={};
  rows_('Transactions').forEach(function(x){
    if(String(x.obj.kind)==='claim_settlement'&&String(x.obj.source_id||'')!==''){
      existing[String(x.obj.source_id)]=true;
    }
  });
  var missing=settles.filter(function(x){return !existing[String(x.obj.id)];});
  if(!missing.length)return 0;
  var expById={},mgrById={};
  rows_('Expenses').forEach(function(x){expById[String(x.obj.id)]=x.obj;});
  rows_('Managers').forEach(function(x){mgrById[String(x.obj.id)]=x.obj;});
  var nextLid=nextId_('Transactions');
  var newRows=[];
  missing.forEach(function(s){
    var cs=s.obj,sidMap={};
    if(cs.school_id&&String(cs.school_id).trim()!==''&&String(cs.school_id).trim()!=='0')sidMap[String(cs.school_id).trim()]=true;
    String(cs.expense_ids||'').split(',').forEach(function(eid){
      var ex=expById[String(eid).trim()];
      if(ex&&ex.school_id)sidMap[String(ex.school_id).trim()]=true;
    });
    var schoolList=Object.keys(sidMap).filter(Boolean);
    var mgrName=String(cs.manager_name||(mgrById[String(cs.manager_id)]&&mgrById[String(cs.manager_id)].name)||('مدیر '+cs.manager_id));
    var desc='تسویه حساب با مدیر: '+mgrName+(schoolList.length>1?' (چند مدرسه)':'');
    newRows.push([nextLid++,date_(cs.date),schoolList[0]||'1','claim_settlement',Number(cs.amount)||0,desc,String(cs.tracking_code||''),String(cs.image_url||''),cs.created_by||1,cs.created_at||now_(),false,true,cs.id,'bank','approved','','',schoolList.join(','),'']);
  });
  if(newRows.length){
    appendRowsByHeaders_('Transactions',newRows);
    rowsCacheDrop_('Transactions');
    if(outboxCacheGuard_) outboxIdMemo_['Transactions']=nextLid-1;
  }
  return newRows.length;
}

function bankReconcile_(b){
  const u=auth_(b,['senior','admin']);
  const outerCache=syncRowsCacheEnabled_,outerCacheObj=syncRowsCache_,outerDeferred=deferredWrites_,outerDeferredHeaders=deferredHeaders_;
  if(!outerCache){syncRowsCache_=Object.create(null);syncRowsCacheEnabled_=true;}
  if(!outerDeferred){deferredWrites_={};deferredHeaders_={};}
  try {
    ensureClaimSettlementLedgerRows_();
    const bankRows=rows_('Bank');
    const bankDetailById={};rows_('BankDetails').forEach(x=>{bankDetailById[String(x.obj.bank_id)]=x.obj;});
    const bankRules=bankRulesLoad_();
    const reconcileTermMap=bankTerminalMap_(bankRules);
    const activeSchoolsList=rows_('Schools').filter(x=>String(x.obj.active).toLowerCase()!=='false');
    const activeSchoolMap={};activeSchoolsList.forEach(x=>{activeSchoolMap[String(x.obj.id)]=x.obj;});
    const bankAccList=rows_('BankAccounts').map(x=>x.obj);
    const posSchoolByAcc={},posAccIdsBySchool={};
    (Array.isArray(bankRules.posAccounts)?bankRules.posAccounts:[]).forEach(pa=>{
      const sid=String(pa&&pa.schoolId||'').trim(),aid=String(pa&&pa.bankAccountId||'').trim();
      if(sid&&aid&&activeSchoolMap[sid]){
        if(!posSchoolByAcc[aid])posSchoolByAcc[aid]=[];
        if(posSchoolByAcc[aid].indexOf(sid)<0)posSchoolByAcc[aid].push(sid);
        if(!posAccIdsBySchool[sid])posAccIdsBySchool[sid]=[];
        if(posAccIdsBySchool[sid].indexOf(aid)<0)posAccIdsBySchool[sid].push(aid);
      }
    });
    const findAccountForBankRow=function(z,d){
      const ba=String(z.bank_account||'').trim(),baDigits=digits_(ba),suf=digits_(d&&d.account_suffix||'');
      for(var i=0;i<bankAccList.length;i++){
        var a=bankAccList[i],an=String(a.account_number||'').trim(),anDigits=digits_(an),nm=String(a.name||'').trim();
        if(ba&&(ba===an||ba===nm||ba===String(a.id)||(baDigits.length>=4&&anDigits.length>=4&&baDigits===anDigits)))return a;
        var aSuf=anDigits.slice(-3);
        if(suf&&aSuf&&suf===aSuf)return a;
      }
      return null;
    };
    const pettyCardByNo={};
    (Array.isArray(bankRules.pettyCashCards)?bankRules.pettyCashCards:[]).forEach(pc=>{
      if(!pc||pc.active===false||String(pc.active).toLowerCase()==='false')return;
      const cn=digits_(pc.card||pc.card_number||'');
      if(cn.length>=12&&!pettyCardByNo[cn]) pettyCardByNo[cn]=pc;
    });
    const txRows=rows_('Transactions'); let matched=0,unmatched=0,feesRegistered=0;
    const txByIdMap={};txRows.forEach(x=>{txByIdMap[String(x.obj.id)]=x;});
    const expenseById={};rows_('Expenses').forEach(ex=>{expenseById[String(ex.obj.id)]=ex;});
    const tuitionById={};rows_('Tuition').forEach(tu=>{tuitionById[String(tu.obj.id)]=tu;});
    const usedBankIds={},usedTxIds={},bankByMatchedTx={},bankByAmount={},bankCodesById={},bankById={};
    const deferredUnmatchedFeeTxs=[];
    const normSchool=function(v){var s=String(v==null?'':v).trim();return s==='0'?'':s;};
    const bankOwnerCache={};
    const bankOwnerOf=function(z,d){
      const zid=String(z.id);
      if(bankOwnerCache[zid])return bankOwnerCache[zid];
      const rowAcc=findAccountForBankRow(z,d);
      const term=bankTermNorm_(d&&d.terminal_number);
      let res=null;
      if(term){
        const reg=reconcileTermMap[term]||[];
        const allowed=reg.filter(sid=>{
          const accIds=posAccIdsBySchool[sid];
          return !rowAcc||!accIds||!accIds.length||accIds.indexOf(String(rowAcc.id))>=0;
        });
        if(allowed.length===1) res={schoolId:allowed[0],schoolIds:allowed,strict:true,kind:'pos'};
        else if(allowed.length>1) res={schoolId:'',schoolIds:allowed,strict:true,kind:'shared_pos'};
        else if(reg.length) res={schoolId:'',schoolIds:[],strict:true,kind:'foreign_pos'};
      }
      if(!res){
        const dir=String(d&&d.direction||'unknown');
        const cardNo=digits_(d&&d.source_card_number||z.card_number||'');
        const pc=dir!=='deposit'&&dir!=='pos_sale'&&cardNo?pettyCardByNo[cardNo]:null;
        if(pc){
          const linkedOk=!Number(pc.bankAccountId)||!rowAcc||String(rowAcc.id)===String(pc.bankAccountId);
          const pcSid=normSchool(pc.schoolId);
          if(linkedOk&&pcSid) res={schoolId:pcSid,schoolIds:[pcSid],strict:true,kind:'petty',card:pc};
        }
      }
      if(!res&&rowAcc){
        const rawExplicitSchoolIds=String(rowAcc.school_ids||'').trim();
        const rawSchoolIds=rawExplicitSchoolIds||String(rowAcc.school_id||'');
        const seenAccountSchools={};
        const accountSchoolIds=rawSchoolIds.split(/[,،;؛\s]+/).map(normSchool).filter(sid=>sid&&activeSchoolMap[sid]&&!seenAccountSchools[sid]&&(seenAccountSchools[sid]=true));
        const legacySchool=normSchool(rowAcc.school_id);
        if(!accountSchoolIds.length&&legacySchool&&activeSchoolMap[legacySchool])accountSchoolIds.push(legacySchool);
        const multiPos=posSchoolByAcc[String(rowAcc.id)]&&posSchoolByAcc[String(rowAcc.id)].length>1;
        if(accountSchoolIds.length>1) res={schoolId:'',schoolIds:accountSchoolIds,strict:true,kind:'shared_account',hasExplicitSchoolIds:true};
        else if(accountSchoolIds.length===1&&!multiPos) res={schoolId:accountSchoolIds[0],schoolIds:accountSchoolIds,strict:true,kind:'account',hasExplicitSchoolIds:!!rawExplicitSchoolIds};
      }
      if(!res){
        const rowSid=normSchool(z.school_id);
        if(rowSid) res={schoolId:rowSid,schoolIds:[rowSid],strict:false,kind:'legacy'};
        else res={schoolId:'',schoolIds:[],strict:false,kind:'none'};
      }
      bankOwnerCache[zid]=res;
      return res;
    };
    const markSourceReconciled=function(t,zid){
      if(String(t.kind)==='expense'&&t.source_id){
        var ex=expenseById[String(t.source_id)];
        if(ex&&(!truthy_(ex.obj.reconciled)||(zid&&String(ex.obj.bank_transaction_id||'')!==String(zid)))){
          patchRow_('Expenses',ex.row,zid?{reconciled:true,bank_transaction_id:String(zid)}:{reconciled:true});
        }
      } else if((String(t.kind)==='payment'||String(t.kind)==='debt')&&t.source_id){
        var tu=tuitionById[String(t.source_id)];
        if(tu&&!truthy_(tu.obj.reconciled)) patchRow_('Tuition',tu.row,{reconciled:true});
      }
    };
    const linkBankAndTx=function(bankRec,txRec){
      const z=bankRec.obj,zid=String(z.id),t=txRec.obj,tIdStr=String(t.id);
      usedBankIds[zid]=true;usedTxIds[tIdStr]=true;
      bankByMatchedTx[tIdStr]=bankRec;
      const rowOwner=bankOwnerOf(z,bankDetailById[zid]||{});
      const keepSid=rowOwner.schoolIds.length>1?String(t.school_id||''):(normSchool(z.school_id)||String(t.school_id||''));
      if(!truthy_(z.matched)||String(z.matched_transaction_id||'')!==tIdStr||normSchool(z.school_id)===''||String(z.school_id)!==String(keepSid)){
        updateRow_('Bank',bankRec.row,[z.id,z.date,keepSid,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,tIdStr,true,z.approved]);
      }
      if(!truthy_(t.reconciled)){
        updateRow_('Transactions',txRec.row,[t.id,t.date,t.school_id,t.kind,t.amount,t.description,t.tracking_code,t.image_url,t.created_by,t.created_at,true,t.approved,t.source_id,t.payment_source||'bank']);
      }
      if(String(t.bank_transaction_id||'')!==zid){
        patchRow_('Transactions',txRec.row,{bank_transaction_id:zid});
      }
      markSourceReconciled(t,zid);
    };
    // Index bank rows once to avoid O(T*B) scans while preserving valid linked rows.
    bankRows.forEach(x=>{
      const z=x.obj,idStr=String(z.id);
      bankById[idStr]=x;
      const mtx=String(z.matched_transaction_id||'').trim();
      const hasLiveLink=mtx!==''&&!!txByIdMap[mtx];
      if((truthy_(z.matched)&&mtx==='')||hasLiveLink) usedBankIds[idStr]=true;
      if(hasLiveLink&&!bankByMatchedTx[mtx]) bankByMatchedTx[mtx]=x;
      const amtKey=String(bankAmount_(z.amount));
      if(!bankByAmount[amtKey]) bankByAmount[amtKey]=[];
      bankByAmount[amtKey].push(x);
      const d=bankDetailById[idStr]||{};
      bankCodesById[idStr]=bankRowCodes_(z,d);
    });
    const dirCompatible=function(d,t){
      const dir=String(d&&d.direction||'unknown');
      if(!dir||dir==='unknown') return true;
      return dir==='withdrawal'?bankIsOutgoingKind_(t.kind):!bankIsOutgoingKind_(t.kind);
    };
    const schoolOk=function(z,t){
      const d=bankDetailById[String(z.id)]||{};
      const own=bankOwnerOf(z,d);
      if(String(t.kind)==='complex_contribution'&&(!t.school_id||String(t.school_id)==='0')){
        return own.kind!=='foreign_pos'&&own.kind!=='pos'&&own.kind!=='shared_pos'&&own.kind!=='petty';
      }
      if(own.schoolIds.length) return bankTxSchoolIds_(t).some(function(sid){return own.schoolIds.indexOf(sid)>=0;});
      if(own.strict) return false;
      return true;
    };
    const unresolvedTxs=[];
    // Strict rule (app-side matching only): the tier passes below are skipped; cheque resolution still runs.
    const SKIP_TIER_PASSES=true;
    const dateWin=Math.max(1,Number((bankRules.matching&&bankRules.matching.dateWindowDays)||3)||3);
    // Pass A: Tier 0 (existing & explicit links) + Tier 1 (exact/reference/description code matches) across ALL transactions first.
    (SKIP_TIER_PASSES?[]:txRows).forEach(x=>{
      const t=x.obj,tIdStr=String(t.id);
      // Student debts & non-bank transactions (personal-pocket, cash, discount) must never be reconciled with Bank.
      if(String(t.kind)==='debt'||!bankEligible_(t)){
        const linked=bankByMatchedTx[tIdStr]||null;
        if(linked){
          const z=linked.obj;
          updateRow_('Bank',linked.row,[z.id,z.date,z.school_id,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,'',false,z.approved]);
          delete usedBankIds[String(z.id)];
          delete bankByMatchedTx[tIdStr];
        }
        if(truthy_(t.reconciled)||String(t.bank_transaction_id||'')!==''){
          patchRow_('Transactions',x.row,{reconciled:false,bank_transaction_id:''});
        }
        if(String(t.kind)==='expense'&&t.source_id){
          const exNonBank=expenseById[String(t.source_id)];
          if(exNonBank&&(truthy_(exNonBank.obj.reconciled)||String(exNonBank.obj.bank_transaction_id||'')!=='')){
            patchRow_('Expenses',exNonBank.row,{reconciled:false,bank_transaction_id:''});
          }
        }
        return;
      }
      if(String(t.payment_source)==='چک')return;
      // Keep a previously saved link stable on subsequent reconciliation runs and repair any partial flags.
      const existing=bankByMatchedTx[tIdStr]||null;
      if(existing){
        linkBankAndTx(existing,x);
        matched++;
        return;
      }

      // Recover explicit links written by expense_add or client matching even when no usable tracking code exists
      // (automatic bank fees commonly have the generic label "کارمزد بانکی").
      const sourceExp=String(t.kind)==='expense'&&t.source_id?expenseById[String(t.source_id)]:null;
      const explicitBankId=String(t.bank_transaction_id||(sourceExp&&sourceExp.obj.bank_transaction_id)||'').trim();
      const explicitBankRow=explicitBankId?bankById[explicitBankId]:null;
      if(explicitBankRow){
        const z=explicitBankRow.obj,zid=String(z.id),detail=bankDetailById[zid]||{};
        const linkedId=String(z.matched_transaction_id||'').trim();
        const linkedLive=linkedId!==''&&!!txByIdMap[linkedId];
        if(!linkedLive||linkedId===tIdStr){
          const feeExplicit=bankIsFeeExpenseTx_(t,sourceExp&&sourceExp.obj)&&bankIsFeeRow_(z,detail);
          const canRecover=(!usedBankIds[zid]||!linkedLive||linkedId===tIdStr)
            &&bankAmount_(z.amount)===bankAmount_(t.amount)
            &&(schoolOk(z,t)||feeExplicit)&&dirCompatible(detail,t);
          if(canRecover){
            linkBankAndTx(explicitBankRow,x);
            matched++;
            return;
          }
        }
      }

      const amtPool=bankByAmount[String(bankAmount_(t.amount))]||[];
      const txCodes=bankExtractCodes_(t.tracking_code);
      let hitRow=null;
      if(txCodes.length && amtPool.length){
        const pickSingleOrIdentical=function(list){
          if(!list.length) return null;
          if(list.length===1) return list[0];
          const firstObj=list[0].obj;
          const firstIdent=bankLineIdentity_(firstObj,bankDetailById[String(firstObj.id)]||{});
          const refCodes=bankCodesById[String(firstObj.id)]||[];
          const hasUniqueLongRef=digits_(firstObj.bank_account).length>=4 && refCodes.some(function(c){return digits_(c).length>=8;});
          if(!hasUniqueLongRef||!firstIdent||!firstIdent.strong||!firstIdent.key) return null;
          const allSame=list.every(function(z){
            var idObj=bankLineIdentity_(z.obj,bankDetailById[String(z.obj.id)]||{});
            return idObj&&idObj.key===firstIdent.key;
          });
          if(!allSame) return null;
          const competingCount=txRows.filter(function(ox){
            const o=ox.obj;
            if(usedTxIds[String(o.id)]||!bankEligible_(o)||String(o.payment_source)==='چک') return false;
            if(bankAmount_(o.amount)!==bankAmount_(t.amount)) return false;
            return bankExtractCodes_(o.tracking_code).some(function(tc){return refCodes.some(function(bc){return bankSameCode_(bc,tc);});});
          }).length;
          return competingCount===1?list[0]:null;
        };
        const findCodeHit=function(allowRelaxedShared){
          const candidates=amtPool.filter(z=>{
            const zo=z.obj,zid=String(zo.id),d=bankDetailById[zid]||{};
            if(usedBankIds[zid]||!dirCompatible(d,t)) return false;
            if(!allowRelaxedShared){
              if(!schoolOk(zo,t)) return false;
            } else {
              const own=bankOwnerOf(zo,d);
              const legacyDefaultSingleAccount=own.kind==='account'&&!own.hasExplicitSchoolIds;
              if(own.strict&&!legacyDefaultSingleAccount) return false;
            }
            const bCodes=bankCodesById[zid]||[];
            return bCodes.some(c=>txCodes.some(tc=>bankSameCode_(c,tc)));
          });
          const near5=candidates.filter(z=>bankDayDiff_(z.obj.date,t.date)<=5);
          const nearHit=pickSingleOrIdentical(near5);
          if(nearHit) return nearHit;
          if(near5.length===0 && txCodes.some(tc=>tc.length>=4)){
            const wide45=candidates.filter(z=>bankDayDiff_(z.obj.date,t.date)<=45);
            const hit45=pickSingleOrIdentical(wide45);
            if(hit45) return hit45;
            if(wide45.length===0 && txCodes.some(tc=>tc.length>=5)){
              const wide180=candidates.filter(z=>bankDayDiff_(z.obj.date,t.date)<=180);
              const hit180=pickSingleOrIdentical(wide180);
              if(hit180) return hit180;
            }
          }
          return null;
        };
        hitRow=findCodeHit(false);
        if(!hitRow && (!bankIsOutgoingKind_(t.kind)||String(t.kind)==='claim_settlement'||String(t.payment_source||'')!=='petty_cash') && txCodes.some(tc=>tc.length>=5)){
          hitRow=findCodeHit(true);
        }
      }
      if(hitRow){
        linkBankAndTx(hitRow,x);
        matched++;
      } else {
        unresolvedTxs.push(x);
      }
    });

    // Pass B: Tier 2 (petty-cash card + amount + date) & Tier 3 (registered POS terminal + amount + date) on remaining unresolved txs.
    const stillUnresolved=[];
    unresolvedTxs.forEach(x=>{
      const t=x.obj,tIdStr=String(t.id);
      if(usedTxIds[tIdStr]) return;
      const amt=bankAmount_(t.amount),amtPool=bankByAmount[String(amt)]||[];
      let hitRow=null;
      if(amtPool.length){
        const petCard=digits_(t.petty_cash_card||'');
        if(String(t.kind)==='expense' && String(t.payment_source||'')==='petty_cash' && petCard.length>=12){
          const pWin=Math.max(dateWin,4);
          const bankCands=amtPool.filter(z=>{
            const zo=z.obj,zid=String(zo.id),d=bankDetailById[zid]||{};
            if(usedBankIds[zid]||!dirCompatible(d,t)||!schoolOk(zo,t)) return false;
            return digits_(d.source_card_number||zo.card_number||'')===petCard && bankDayDiff_(zo.date,t.date)<=pWin;
          });
          if(bankCands.length===1){
            const competing=unresolvedTxs.filter(ox=>{
              const o=ox.obj;
              return !usedTxIds[String(o.id)] && String(o.kind)==='expense' && bankAmount_(o.amount)===amt
                && digits_(o.petty_cash_card||'')===petCard && bankDayDiff_(o.date,bankCands[0].obj.date)<=pWin;
            });
            if(competing.length===1) hitRow=bankCands[0];
          }
        } else {
          const pm=String(t.payment_source||t.payment_method||'').trim();
          const txTerm=bankTermNorm_(t.pos_terminal_number||'');
          if(!bankIsOutgoingKind_(t.kind) && (pm==='کارت خوان'||pm.toLowerCase()==='pos'||txTerm)){
            const bankCands=amtPool.filter(z=>{
              const zo=z.obj,zid=String(zo.id),d=bankDetailById[zid]||{};
              const bTerm=bankTermNorm_(d.terminal_number||'');
              if(usedBankIds[zid]||!bTerm||!dirCompatible(d,t)) return false;
              if(txTerm?bTerm!==txTerm:!schoolOk(zo,t)) return false;
              return bankDayDiff_(zo.date,t.date)<=dateWin;
            });
            if(bankCands.length===1){
              const hitTerm=bankTermNorm_((bankDetailById[String(bankCands[0].obj.id)]||{}).terminal_number||'');
              const competing=unresolvedTxs.filter(ox=>{
                const o=ox.obj,opm=String(o.payment_source||o.payment_method||'').trim(),oTerm=bankTermNorm_(o.pos_terminal_number||'');
                if(usedTxIds[String(o.id)]||bankIsOutgoingKind_(o.kind)||bankAmount_(o.amount)!==amt) return false;
                if(!(opm==='کارت خوان'||opm.toLowerCase()==='pos'||oTerm)) return false;
                if(oTerm&&oTerm!==hitTerm) return false;
                if(!oTerm&&!schoolOk(bankCands[0].obj,o)) return false;
                return bankDayDiff_(o.date,bankCands[0].obj.date)<=dateWin;
              });
              if(competing.length===1) hitRow=bankCands[0];
            }
          }
        }
      }
      if(hitRow){
        linkBankAndTx(hitRow,x);
        matched++;
      } else {
        stillUnresolved.push(x);
      }
    });

    // Mark unmatched ledger rows & heal orphaned half-links (missing Bank row or Bank row already bound to another transaction).
    stillUnresolved.forEach(x=>{
      const t=x.obj,tIdStr=String(t.id);
      const rev=String(t.review_status||'');
      const sourceExp=String(t.kind)==='expense'&&t.source_id?expenseById[String(t.source_id)]:null;
      if(bankIsFeeExpenseTx_(t,sourceExp&&sourceExp.obj) && rev!=='rejected' && rev!=='delete_pending'){
        deferredUnmatchedFeeTxs.push(x);
      }
      unmatched++;
      const explicitBankId=String(t.bank_transaction_id||(sourceExp&&sourceExp.obj.bank_transaction_id)||'').trim();
      let orphanLink=false;
      if(explicitBankId){
        const br=bankById[explicitBankId];
        if(!br) orphanLink=true;
        else {
          const lm=String(br.obj.matched_transaction_id||'').trim();
          if(lm!==''&&!!txByIdMap[lm]&&lm!==tIdStr) orphanLink=true;
        }
      }
      if(truthy_(t.reconciled)){
        patchRow_('Transactions',x.row,orphanLink?{reconciled:false,bank_transaction_id:''}:{reconciled:false});
      } else if(orphanLink && String(t.bank_transaction_id||'')!==''){
        patchRow_('Transactions',x.row,{bank_transaction_id:''});
      }
      if(sourceExp && (truthy_(sourceExp.obj.reconciled) || (orphanLink && String(sourceExp.obj.bank_transaction_id||'')!==''))){
        patchRow_('Expenses',sourceExp.row,orphanLink?{reconciled:false,bank_transaction_id:''}:{reconciled:false});
      }
    });
    // Resolve cheques from bank rows: approved cheques the bank shows as paid/returned, and cheques the senior
    // already marked as collected (status paid) that still wait for their bank statement row.
    const chequeRows=rows_('Cheques');
    chequeRows.forEach(x=>{
      const c=x.obj;
      const clearedByUser=String(c.status)==='paid'&&String(c.collection_status)==='cleared';
      if((String(c.status)!=='approved'&&!clearedByUser) || truthy_(c.bank_reconciled)) return;
      const sayadNorm=bankCodeNorm_(c.sayad_id||'');
      if(!sayadNorm) return;
      const amtPool=bankByAmount[String(bankAmount_(c.amount))]||[];
      const hits=amtPool.filter(zr=>{
        const z=zr.obj,zid=String(z.id);
        if(usedBankIds[zid]) return false;
        const sid=normSchool(z.school_id);
        if(sid!==''&&sid!==String(c.school_id)) return false;
        return (bankCodesById[zid]||[]).some(bc=>bankSameCode_(bc,sayadNorm));
      });
      const hitRec=hits.length===1?hits[0]:null;
      if(!hitRec) return;
      const hit=hitRec.obj;
      usedBankIds[String(hit.id)]=true;
      const ledger=chequeLedger_(c).ledger||txRows.find(z=>String(z.obj.kind)==='payment'&&String(z.obj.payment_source)==='چک'&&bankSameCode_(bankCodeNorm_(z.obj.tracking_code),sayadNorm)&&String(z.obj.school_id)===String(c.school_id));
      if(ledger){
        const z=hit,t=ledger.obj;
        updateRow_('Bank',hitRec.row,[z.id,z.date,normSchool(z.school_id)||c.school_id,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,String(t.id),true,z.approved]);
        updateRow_('Transactions',ledger.row,[t.id,t.date,t.school_id,t.kind,t.amount,t.description,t.tracking_code,t.image_url,t.created_by,t.created_at,true,t.approved,t.source_id,t.payment_source]);
        markSourceReconciled(t,String(z.id));
      }
      const desc=String(hit.description||''); const bounced=/(برگشت|برگشتی|بلامحل|پاس نشده|پاس نشد|عدم پرداخت|عودت)/i.test(desc);
      if(bounced&&ledger){
        const tuition=findRow_('Tuition',ledger.obj.source_id);
        if(tuition)voidRecord_('Tuition',tuition.row);
        const t=ledger.obj;
        updateRow_('Transactions',ledger.row,[t.id,t.date,t.school_id,t.kind,t.amount,t.description,t.tracking_code,t.image_url,t.created_by,t.created_at,false,t.approved,t.source_id,t.payment_source]);
        voidRecord_('Transactions',ledger.row);
      }
      const patch={status:bounced?'bounced':'paid',bank_reconciled:true,bank_status:bounced?'bounced':'paid',bank_date:hit.date,collection_status:bounced?'not_cleared':'cleared'};
      if(!String(c.cleared_date||'')) patch.cleared_date=hit.date;
      patchRow_('Cheques',x.row,patch);
      if(bounced) addSystemMessage_('⚠️ چک صیادی '+c.sayad_id+' دانش‌آموز با سررسید '+c.due_date+' پاس نشده/برگشت خورده است. مدیر مدرسه و کاربر ارشد باید پیگیری کنند.',c.school_id);
    });

    const explicitFeeSchool=b&&b.fee_school_id&&activeSchoolMap[String(b.fee_school_id).trim()]?String(b.fee_school_id).trim():'';
    const resolveFeeSchool=function(z,d){
      const rowSid=normSchool(z.school_id);
      if(rowSid&&activeSchoolMap[rowSid])return rowSid;
      const acc=findAccountForBankRow(z,d);
      if(acc){
        const accSid=normSchool(acc.school_id);
        if(accSid&&activeSchoolMap[accSid])return accSid;
        const posList=posSchoolByAcc[String(acc.id)]||[];
        if(posList.length===1)return posList[0];
      }
      if(explicitFeeSchool&&(!b.bank_account_id||(acc&&String(acc.id)===String(b.bank_account_id))))return explicitFeeSchool;
      if(activeSchoolsList.length===1)return String(activeSchoolsList[0].obj.id);
      return '';
    };

    if(SKIP_TIER_PASSES){ if(!outerDeferred) flushDeferredWrites_(); return {success:true,matched:0,unmatched:0,fees_registered:0,fees_skipped_duplicate:0,strict:true}; }
    // Tier 4 — Standalone bank fee fallback (<= 500,000 Rials): pair existing fee expenses lacking tracking codes
    // within ±5d (first) and ±45d (unambiguous fallback), supporting shared multi-school bank accounts.
    const pickFeeTier4=function(z,d,maxDays,schoolFilter){
      const rowAmt=bankAmount_(z.amount);
      const cands=deferredUnmatchedFeeTxs.filter(txRec=>{
        const t=txRec.obj,tId=String(t.id);
        if(usedTxIds[tId])return false;
        if(bankAmount_(t.amount)!==rowAmt)return false;
        if(schoolFilter&&String(t.school_id)!==schoolFilter)return false;
        return bankDayDiff_(z.date,t.date)<=maxDays;
      }).sort(function(p,q){
        const df=bankDayDiff_(z.date,p.obj.date)-bankDayDiff_(z.date,q.obj.date);
        return df!==0?df:(Number(p.obj.id)-Number(q.obj.id));
      });
      if(!cands.length)return null;
      const minDiff=bankDayDiff_(z.date,cands[0].obj.date);
      const nearest=cands.filter(txRec=>bankDayDiff_(z.date,txRec.obj.date)===minDiff);
      const distinctSchools={};
      nearest.forEach(txRec=>{distinctSchools[String(txRec.obj.school_id)]=true;});
      if(nearest.length===1||Object.keys(distinctSchools).length===1){
        return nearest[0];
      }
      const rowDescNorm=bankNormalizeFeeText_(z.description);
      if(rowDescNorm.length>=5){
        const descHits=nearest.filter(txRec=>bankNormalizeFeeText_(txRec.obj.description).indexOf(rowDescNorm)>=0);
        const descSchools={};descHits.forEach(txRec=>{descSchools[String(txRec.obj.school_id)]=true;});
        if(descHits.length===1||(descHits.length>1&&Object.keys(descSchools).length===1)) return descHits[0];
      }
      return null;
    };

    bankRows.forEach(x=>{
      const z=x.obj,zid=String(z.id),d=bankDetailById[zid]||{};
      if(usedBankIds[zid]||!bankIsFeeRow_(z,d))return;
      const acc=findAccountForBankRow(z,d);
      const accSid=acc?normSchool(acc.school_id):'';
      const isSharedAcc=!!acc&&(!accSid||!(posSchoolByAcc[String(acc.id)]&&posSchoolByAcc[String(acc.id)].length===1));
      const rowSchool=resolveFeeSchool(z,d);
      var hitRec=pickFeeTier4(z,d,5,rowSchool);
      if(!hitRec&&isSharedAcc&&rowSchool) hitRec=pickFeeTier4(z,d,5,'');
      if(!hitRec) hitRec=pickFeeTier4(z,d,45,rowSchool);
      if(!hitRec&&isSharedAcc&&rowSchool) hitRec=pickFeeTier4(z,d,45,'');
      if(hitRec){
        linkBankAndTx(x,hitRec);
        matched++;unmatched=Math.max(0,unmatched-1);
      }
    });

    // Tier 3b — Strict 1-to-1 inter-bank card-to-card / bank-transfer fallback (amount + ±1d/±3d date)
    var hasValidBankDate=function(v){
      var iso=bankToIsoDate_(v);
      return /^\d{4}-\d{2}-\d{2}$/.test(iso)&&!isNaN(new Date(iso).getTime());
    };
    var isShaparakAggBank=function(z,d){
      var dir=String(d&&d.direction||'unknown');
      if(dir==='withdrawal'||dir==='pos_sale')return false;
      var txt=bankNormalizeFeeText_(z&&z.description);
      return txt.indexOf('تجمیعی')>=0&&(txt.indexOf('شاپرک')>=0||txt.indexOf('shaparak')>=0);
    };
    var isCardToCardBankCand=function(x){
      var z=x.obj,zid=String(z.id),d=bankDetailById[zid]||{};
      if(usedBankIds[zid]||truthy_(z.matched))return false;
      if(isShaparakAggBank(z,d)||bankIsFeeRow_(z,d))return false;
      if(bankTermNorm_(d.terminal_number)||String(d.direction||'')==='pos_sale')return false;
      var own=bankOwnerOf(z,d);
      if(own.kind==='foreign_pos'||own.kind==='pos'||own.kind==='shared_pos'||own.kind==='petty')return false;
      return bankAmount_(z.amount)>0&&hasValidBankDate(z.date);
    };
    var isCardToCardTxCand=function(txRec){
      var t=txRec.obj,tIdStr=String(t.id),rev=String(t.review_status||'');
      if(usedTxIds[tIdStr]||rev==='rejected'||rev==='delete_pending')return false;
      if(!bankEligible_(t))return false;
      var k=String(t.kind||'');
      if(k==='debt'||k==='claim_settlement'||k==='discount')return false;
      if(String(t.payment_source||'')==='چک')return false;
      if(bankIsOutgoingKind_(k)&&String(t.payment_source||'')==='petty_cash')return false;
      var pm=String(t.payment_source||'').trim().toLowerCase();
      if(pm==='کارت خوان'||pm==='پوز'||pm==='pos')return false;
      var sourceExp=k==='expense'&&t.source_id?expenseById[String(t.source_id)]:null;
      if(bankIsFeeExpenseTx_(t,sourceExp&&sourceExp.obj))return false;
      return bankAmount_(t.amount)>0&&hasValidBankDate(t.date);
    };
    var hasConflictingAlpha=function(zid,t){
      var bAlpha=(bankCodesById[zid]||[]).filter(function(c){return /[A-Za-z]{2,}/.test(c);});
      var tAlpha=bankExtractCodes_(t.tracking_code).filter(function(c){return /[A-Za-z]{2,}/.test(c);});
      if(!bAlpha.length||!tAlpha.length)return false;
      return !bAlpha.some(function(bc){return tAlpha.some(function(tc){return bankSameCode_(bc,tc);});});
    };
    [[1,3],[3,5]].forEach(function(winPair){
      var maxDays=winPair[0],guardDays=winPair[1];
      bankRows.forEach(function(x){
        if(!isCardToCardBankCand(x))return;
        var z=x.obj,zid=String(z.id),d=bankDetailById[zid]||{},own=bankOwnerOf(z,d);
        var amt=bankAmount_(z.amount),amtPool=bankByAmount[String(amt)]||[];
        var restrictAllowed=own.schoolIds.length>1||(own.strict&&own.hasExplicitSchoolIds);
        var txCands=stillUnresolved.filter(function(txRec){
          if(!isCardToCardTxCand(txRec))return false;
          var t=txRec.obj;
          if(bankAmount_(t.amount)!==amt||!dirCompatible(d,t))return false;
          if(restrictAllowed&&!schoolOk(z,t))return false;
          return bankDayDiff_(z.date,t.date)<=guardDays;
        });
        if(txCands.length!==1)return;
        var hitTxRec=txCands[0],hitT=hitTxRec.obj;
        if(bankDayDiff_(z.date,hitT.date)>maxDays)return;
        if(hasConflictingAlpha(zid,hitT))return;

        var bankCands=amtPool.filter(function(ox){
          if(!isCardToCardBankCand(ox))return false;
          var oz=ox.obj,ozid=String(oz.id),od=bankDetailById[ozid]||{},oOwn=bankOwnerOf(oz,od);
          if(!dirCompatible(od,hitT))return false;
          var oRestrict=oOwn.schoolIds.length>1||(oOwn.strict&&oOwn.hasExplicitSchoolIds);
          if(oRestrict&&!schoolOk(oz,hitT))return false;
          return bankDayDiff_(oz.date,hitT.date)<=guardDays;
        });
        if(bankCands.length!==1||String(bankCands[0].obj.id)!==zid)return;

        linkBankAndTx(x,hitTxRec);
        matched++;unmatched=Math.max(0,unmatched-1);
      });
    });

    // Pass 2 — Auto-register remaining unmatched standalone bank fees (<= 500,000 Rials) into Expenses + Transactions.
    const existingExpByBankId={};
    txRows.forEach(txRec=>{
      const bid=String(txRec.obj.bank_transaction_id||'').trim();
      if(bid&&String(txRec.obj.kind)==='expense') existingExpByBankId[bid]=txRec;
    });
    // rows_() already leaves voided rows out, so a voided expense never blocks a registration but a live one always does.
    Object.keys(expenseById).forEach(eid=>{
      const bid=String(expenseById[eid].obj.bank_transaction_id||'').trim();
      if(bid&&!existingExpByBankId[bid]) existingExpByBankId[bid]=expenseById[eid];
    });
    // Idempotency by REAL bank line: the same statement line imported more than once has several Bank ids (and maybe
    // different school_ids) but one identity (account|date|amount|pos/ref/tracking code). Once one of them has a live
    // fee expense, the others must not get another. Lines with no code at all have no reliable identity and are
    // only guarded by bank id.
    const identOfBankRow=function(z){return bankLineIdentity_(z,bankDetailById[String(z.id)]||{});};
    const registeredIdentity={};
    Object.keys(existingExpByBankId).forEach(bid=>{
      const br=bankById[bid];
      if(!br)return;
      const id=identOfBankRow(br.obj);
      if(id.strong&&registeredIdentity[id.key]===undefined) registeredIdentity[id.key]=bid;
    });
    // A fee line that was already matched to an existing document (earlier or in pass 1 above) counts as registered too.
    Object.keys(usedBankIds).forEach(bid=>{
      const br=bankById[bid];
      if(!br||!bankIsFeeRow_(br.obj,bankDetailById[bid]||{}))return;
      const id=identOfBankRow(br.obj);
      if(id.strong&&registeredIdentity[id.key]===undefined) registeredIdentity[id.key]=bid;
    });
    let feesSkippedDuplicate=0;
    const catList=rows_('ExpenseCategories').map(x=>x.obj).filter(c=>String(c.active)!=='false');
    const feeCatObj=catList.find(c=>String(c.id)==='10'||String(c.name||'').indexOf('کارمزد')>=0);
    const feeCatId=feeCatObj?String(feeCatObj.id):'10';
    const feeCatName=feeCatObj?String(feeCatObj.name||'کارمزد بانک'):'کارمزد بانک';
    var nextExpId=nextId_('Expenses'),nextLedgerId=nextId_('Transactions');
    const newExpRows=[],newLedgerRows=[];
    const nowStr=now_(),actorId=u&&u.id?u.id:1;
    bankRows.forEach(x=>{
      const z=x.obj,zid=String(z.id),d=bankDetailById[zid]||{};
      if(usedBankIds[zid]||!bankIsFeeRow_(z,d))return;
      if(existingExpByBankId[zid])return;
      const sid=resolveFeeSchool(z,d);
      if(!sid)return;
      const amt=bankAmount_(z.amount);
      if(!amt||amt<=0)return;
      const feeIdent=identOfBankRow(z);
      if(feeIdent.strong&&registeredIdentity[feeIdent.key]!==undefined&&registeredIdentity[feeIdent.key]!==zid){feesSkippedDuplicate++;return;}
      const expId=nextExpId++,ledgerId=nextLedgerId++;
      const feeDate=String(z.date||'').slice(0,10);
      const track=String(z.tracking_code||d.reference_number||'کارمزد بانکی').trim()||'کارمزد بانکی';
      const desc='کارمزد و خدمات بانکی خودکار - '+String(z.description||'بانک');
      newExpRows.push([expId,feeDate,sid,feeCatName,amt,desc,track,'',actorId,nowStr,true,true,'bank',feeCatId,'approved','','','',zid]);
      newLedgerRows.push([ledgerId,feeDate,sid,'expense',amt,desc,track,'',actorId,nowStr,true,true,expId,'bank','approved','','','',zid]);
      updateRow_('Bank',x.row,[z.id,z.date,normSchool(z.school_id)||sid,z.amount,z.description,z.tracking_code,z.bank_account,z.created_at,String(ledgerId),true,z.approved]);
      usedBankIds[zid]=true;
      if(feeIdent.strong)registeredIdentity[feeIdent.key]=zid;
      matched++;feesRegistered++;
    });
    if(newExpRows.length){
      appendRowsByHeaders_('Expenses',newExpRows);
      appendRowsByHeaders_('Transactions',newLedgerRows);
      rowsCacheDrop_('Expenses');rowsCacheDrop_('Transactions');
      if(outboxCacheGuard_){outboxIdMemo_['Expenses']=nextExpId-1;outboxIdMemo_['Transactions']=nextLedgerId-1;}
    }

    if(!outerDeferred) flushDeferredWrites_();
    return {success:true,matched:matched,unmatched:unmatched,fees_registered:feesRegistered,fees_skipped_duplicate:feesSkippedDuplicate};
  } finally {
    if(!outerDeferred){deferredWrites_=null;deferredHeaders_={};}
    if(!outerCache){syncRowsCacheEnabled_=false;syncRowsCache_=Object.create(null);}
    else{syncRowsCacheEnabled_=outerCache;syncRowsCache_=outerCacheObj;}
  }
}
function defaultBankRules_(){
  return {
    version:1,
    excludedAccountSuffixes:['009'],
    schoolAccounts:[
      {suffix:'001',purpose:'petty_cash'},
      {suffix:'002',purpose:'pos_aggregate_and_petty_cash'}
    ],
    pettyCashCards:[
      {card:'6037691263357071',managerName:'علی هاشمیان',accountSuffix:'002',active:true},
      {card:'6037691263260770',managerName:'محمدرضا آقاسی',accountSuffix:'002',active:true},
      {card:'6037691263260788',managerName:'محمد عربی',accountSuffix:'002',active:true},
      {card:'6037691263260796',managerName:'آرزو میرزایی',accountSuffix:'002',active:true},
      {card:'6037691263260804',managerName:'فریبا سبزواری',accountSuffix:'002',active:true},
      {card:'6037691990633877',managerName:'نامشخص - کارت متصل به حساب ۰۰۲',accountSuffix:'002',active:true},
      {card:'6037691261822589',managerName:'مجید آقابزرگی',accountSuffix:'001',active:true},
      {card:'6037691263357089',managerName:'سید محمدرضا گلزاری',accountSuffix:'001',active:true},
      {card:'6037691263357097',managerName:'مجید آقابزرگی',accountSuffix:'001',active:true},
      {card:'6037697090013308',managerName:'نامشخص - کارت متصل به حساب ۰۰۱',accountSuffix:'001',active:true}
    ],
    posTerminals:[],
    posAccounts:[],
    matching:{dateWindowDays:3,requireExactAmount:true,requireSourceCardWhenKnown:true}
  };
}
function bankRulesGet_(b){
  auth_(b,['senior','admin']);
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')==='bank_reconciliation_rules');
  if(!hit)return {success:true,rules:defaultBankRules_(),configured:false};
  try{
    const defaults=defaultBankRules_();
    const saved=JSON.parse(String(hit.obj.value||'{}'));
    const rules=Object.assign({},defaults,saved,{
      pettyCashCards:Array.isArray(saved.pettyCashCards)?saved.pettyCashCards:defaults.pettyCashCards,
      excludedAccountSuffixes:defaults.excludedAccountSuffixes,
      schoolAccounts:defaults.schoolAccounts,
      matching:Object.assign({},defaults.matching,saved.matching||{})
    });
    return {success:true,rules:rules,configured:true};
  }
  catch(e){return {success:false,error:'قواعد تطبیق ذخیره‌شده قابل خواندن نیست؛ مدیر ارشد باید آن را اصلاح کند.'};}
}
function myPettyCashCards_(b){
  const user=auth_(b);
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')==='bank_reconciliation_rules');
  let rules=defaultBankRules_();
  if(hit){
    try{
      const saved=JSON.parse(String(hit.obj.value||'{}'));
      rules=Object.assign({},rules,saved,{pettyCashCards:Array.isArray(saved.pettyCashCards)?saved.pettyCashCards:rules.pettyCashCards});
    }catch(e){throw new Error('فهرست کارت‌های تن‌خواه قابل خواندن نیست؛ مدیر ارشد باید تنظیمات را بررسی کند.');}
  }
  const normalize=name=>String(name||'').replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u064B-\u065F\u0670]/g,'').replace(/[()（）ـ]/g,'')
    .replace(/[\s\u200c\u200f\-_.،,:;]+/g,'').trim().toLowerCase();
  const managerName=normalize(user.name), managerUsername=normalize(user.username);
  const managerSchoolIds=String(user.school_id||'').split(/[;,،；]/).map(v=>Number(v.trim())).filter(v=>Number.isFinite(v)&&v>0);
  const managerRows=rows_('Managers').filter(row=>{
    const m=row.obj;
    return String(m.role||'')==='manager' && String(m.active).toLowerCase()!=='false';
  });
  const managersForSchool=schoolId=>managerRows.filter(row=>
    String(row.obj.school_id||'').split(/[;,،；]/).map(v=>Number(v.trim())).includes(Number(schoolId))
  );
  let cards=(Array.isArray(rules.pettyCashCards)?rules.pettyCashCards:[]).filter(card=>{
    if(!card || card.active===false || String(card.active).toLowerCase()==='false') return false;
    // Senior users intentionally receive all active cards; the expense form scopes them by school.
    if(isSenior_(user)) return true;
    const owner=normalize(card.managerName||card.manager_name);
    const cardManagerId=card.managerId!==undefined?card.managerId:(card.manager_id!==undefined?card.manager_id:'');
    const idMatch=String(cardManagerId)!=='' && String(cardManagerId)===String(user.id);
    // Owner-name matching must be exact. Partial-name matching can expose other managers' cards
    // when names share a prefix or a short common token.
    const nameMatch=!!owner && !!managerName && owner===managerName;
    const usernameMatch=!!owner && !!managerUsername && owner===managerUsername;
    const cardSchoolId=Number(card.schoolId||card.school_id||0);
    const uniqueSchoolFallback=!idMatch&&!nameMatch&&!usernameMatch&&cardSchoolId>0&&
      managerSchoolIds.includes(cardSchoolId)&&managersForSchool(cardSchoolId).length===1&&
      String(managersForSchool(cardSchoolId)[0].obj.id)===String(user.id);
    return idMatch || nameMatch || usernameMatch || uniqueSchoolFallback;
  }).map(card=>Object.assign({},card,{card:digits_(card.card||card.card_number||'')}));
  // Remove duplicate rows for the same card number before returning to the app.
  const seenCards={};
  cards=cards.filter(card=>{
    const number=digits_(card.card||card.card_number||'');
    if(number.length!==16 || seenCards[number]) return false;
    seenCards[number]=true;
    return true;
  });
  const managerRow=findRow_('Managers',user.id);
  const legacyCard=digits_(managerRow&&managerRow.obj.petty_cash_card||'');
  if(legacyCard.length===16 && !cards.some(card=>digits_(card.card||'')===legacyCard)){
    cards.push({card:legacyCard,managerId:String(user.id),managerName:String(user.name||''),schoolId:managerSchoolIds[0]||0,active:true,legacy:true});
  }
  // Cacheable offline rules for POS rows: expose only terminals connected to this manager's schools.
  // Keep every school mapping for a shared terminal, otherwise it would be misclassified as school-only.
  const allTerminals=Array.isArray(rules.posTerminals)?rules.posTerminals:[];
  const relevantTerminalKeys={};
  allTerminals.forEach(t=>{
    const sid=Number(t.schoolId||t.school_id||0);
    const terminal=digits_(t.terminal||t.terminal_number||'');
    if(terminal && managerSchoolIds.includes(sid)) relevantTerminalKeys[terminal]=true;
  });
  const posTerminals=allTerminals.filter(t=>relevantTerminalKeys[digits_(t.terminal||t.terminal_number||'')]);
  const posAccounts=(Array.isArray(rules.posAccounts)?rules.posAccounts:[])
    .filter(x=>managerSchoolIds.includes(Number(x.schoolId||x.school_id||0)))
    .map(x=>({schoolId:Number(x.schoolId||x.school_id||0),bankAccountId:Number(x.bankAccountId||x.bank_account_id||0)}))
    .filter(x=>x.schoolId>0&&x.bankAccountId>0);
  const excludedAccountSuffixes=Array.isArray(rules.excludedAccountSuffixes)
    ? rules.excludedAccountSuffixes.map(String) : ['009'];
  return {success:true,cards:cards,posTerminals:posTerminals,posAccounts:posAccounts,excludedAccountSuffixes:excludedAccountSuffixes};
}
function bankRulesSave_(b){
  auth_(b,['senior','admin']);
  const rules=b.rules;
  if(!rules || typeof rules!=='object' || Array.isArray(rules))throw new Error('ساختار قواعد تطبیق نامعتبر است.');
  const cards=Array.isArray(rules.pettyCashCards)?rules.pettyCashCards:[];
  const terminals=Array.isArray(rules.posTerminals)?rules.posTerminals:[];
  if(cards.length>500 || terminals.length>500)throw new Error('حداکثر ۵۰۰ کارت و ۵۰۰ پایانه قابل تعریف است.');
  // هر کارت تن‌خواه‌ی فعال باید به یکی از حساب‌های بانکیِ تعریف‌شده وصل باشد. کارت‌های بدون اتصالِ
  // قدیمی تا زمان اصلاح باقی می‌مانند، اما کارت بدون اتصالِ جدید پذیرفته نمی‌شود.
  const prevHit=rows_('Settings').find(x=>String(x.obj.key||'')==='bank_reconciliation_rules');
  let prevCards=[];
  try{prevCards=JSON.parse(String(prevHit&&prevHit.obj.value||'{}')).pettyCashCards||[];}catch(e){prevCards=[];}
  const prevUnlinked={};
  prevCards.forEach(c=>{if(c&&!Number(c.bankAccountId||0))prevUnlinked[digits_(c.card||'')]=true;});
  cards.forEach(c=>{
    if(!c||c.active===false)return;
    const num=digits_(c.card||'');
    const accId=Number(c.bankAccountId||0);
    if(accId){if(!findRow_('BankAccounts',accId))throw new Error('حساب بانکی انتخاب‌شده برای کارت '+num+' تعریف نشده است.');return;}
    if(!prevUnlinked[num])throw new Error('کارت '+num+' باید به یکی از حساب‌های بانکی تعریف‌شده وصل شود.');
  });
  // The app sends only terminal/card lists. Use the default matching window when omitted.
  const defaultMatching=defaultBankRules_().matching;
  const days=Number(rules.matching && rules.matching.dateWindowDays !== undefined ? rules.matching.dateWindowDays : defaultMatching.dateWindowDays);
  if(!Number.isFinite(days)||days<0||days>30)throw new Error('بازه تطبیق تاریخ باید بین صفر تا ۳۰ روز باشد.');
  // school -> bank account that receives that school's POS money. Keep the stored value when an older client omits it.
  let posAccounts=Array.isArray(rules.posAccounts)?rules.posAccounts:null;
  if(posAccounts===null){try{posAccounts=JSON.parse(String(prevHit&&prevHit.obj.value||'{}')).posAccounts||[];}catch(e){posAccounts=[];}}
  if(posAccounts.length>300)throw new Error('تعداد اتصال پوز به حساب بیش از حد مجاز است.');
  posAccounts=posAccounts.map(x=>({schoolId:Number(x&&x.schoolId||0),bankAccountId:Number(x&&x.bankAccountId||0)})).filter(x=>x.schoolId>0&&x.bankAccountId>0);
  posAccounts.forEach(x=>{if(!findRow_('BankAccounts',x.bankAccountId))throw new Error('حساب بانکی انتخاب‌شده برای پوز مدرسه '+x.schoolId+' تعریف نشده است.');});
  const normalized=Object.assign(defaultBankRules_(),rules,{version:1,pettyCashCards:cards,posTerminals:terminals,posAccounts:posAccounts,matching:Object.assign(defaultBankRules_().matching,rules.matching||{})});
  const serialized=JSON.stringify(normalized);
  if(serialized.length>45000)throw new Error('حجم قواعد بیش از حد مجاز است.');
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')==='bank_reconciliation_rules');
  if(hit){sheet_('Settings').getRange(hit.row,2).setValue(serialized);sheet_('Settings').getRange(hit.row,3).setValue(now_());}
  else sheet_('Settings').appendRow(['bank_reconciliation_rules',serialized,now_()]);
  SpreadsheetApp.flush();
  return {success:true,message:'قواعد تطبیق در Google Sheets ذخیره شد.',rules:normalized};
}

function settingsJsonGet_(key,b){
  auth_(b,['senior','admin']);
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')===key);
  if(!hit)return {success:true,items:[],configured:false};
  try{
    const parsed=JSON.parse(String(hit.obj.value||'[]'));
    return {success:true,items:Array.isArray(parsed)?parsed:[],configured:true};
  }catch(_){
    return {success:true,items:[],configured:false};
  }
}
function settingsJsonSave_(key,b,maxItems){
  auth_(b,['senior','admin']);
  const items=Array.isArray(b.items)?b.items.slice(0,maxItems):null;
  if(!items)throw new Error('ساختار داده‌های ارسالی نامعتبر است.');
  const serialized=JSON.stringify(items);
  if(serialized.length>45000)throw new Error('حجم داده‌ها از سقف ذخیره‌سازی شیت بیشتر است.');
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')===key);
  if(hit){sheet_('Settings').getRange(hit.row,2).setValue(serialized);sheet_('Settings').getRange(hit.row,3).setValue(now_());}
  else sheet_('Settings').appendRow([key,serialized,now_()]);
  SpreadsheetApp.flush();
  return {success:true,count:items.length};
}
function treasuryMovementsGet_(b){return settingsJsonGet_('treasury_movements',b);}
function treasuryMovementsSave_(b){return settingsJsonSave_('treasury_movements',b,400);}
function insuranceBatchesGet_(b){return settingsJsonGet_('insurance_batches',b);}
function insuranceBatchesSave_(b){return settingsJsonSave_('insurance_batches',b,60);}

/* ---------- BANK: registered POS terminals, un-tagging, manager notifications ----------
 * A bank row is attached to a school ONLY through something the user registered: a POS terminal number
 * (school record or the reconciliation rules) or a petty-cash card with a school.
 * Nothing is guessed and there is no default school. A terminal may be SHARED by several schools (morning and
 * evening shifts use one POS): such a row stays unassigned but is announced to the managers of all those schools
 * until it is matched / registered for one of them. */
function bankTermNorm_(v){return digits_(v==null?'':v).replace(/^0+/,'');}
function bankRulesLoad_(){
  let rules=defaultBankRules_();
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')==='bank_reconciliation_rules');
  if(hit){try{rules=Object.assign(rules,JSON.parse(String(hit.obj.value||'{}')));}catch(e){}}
  return rules;
}
function bankTerminalMap_(rules){
  const map={};
  const add=(t,s)=>{t=bankTermNorm_(t);s=String(s==null?'':s).trim();if(!t||!s||s==='0')return;if(!map[t])map[t]=[];if(map[t].indexOf(s)<0)map[t].push(s);};
  rows_('Settings').forEach(x=>{const k=String(x.obj.key||'');if(k.indexOf('pos_terminal_')===0)String(x.obj.value||'').split(/[,،;؛\s]+/).forEach(t=>add(t,k.slice(13)));});
  (Array.isArray(rules.posTerminals)?rules.posTerminals:[]).forEach(p=>add(p.terminal,p.schoolId));
  return map;
}
function bankSchoolForTerminal_(map,terminal){const s=map[bankTermNorm_(terminal)];return s&&s.length===1?s[0]:'';}
function bankAmount_(v){const n=Number(String(v==null?'':v).replace(/[,٬،\s]/g,''));return Number.isFinite(n)?n:0;}

/* ---------- BANK LINE IDENTITY ----------
 * One REAL bank statement line is identified by  account | date | amount | code  where
 *   code = pos_reference_code, else reference_number, else tracking_code   (all normalised by bankCodeNorm_).
 * school_id is deliberately NOT part of it (it changes when a terminal/card gets registered, and the same fee
 * can sit under two schools), and neither is the Bank row id (every re-import creates new ids).
 * Lines that carry no usable code at all are "weak": they are identified by description + time and are matched
 * by occurrence count (two genuinely identical code-less lines on one day stay two lines, a re-import of the same
 * file does not add a third). transaction_time is not part of a coded identity: a time-of-day cell that went
 * through Sheets comes back as a 1899-based Date and cannot be compared reliably. */
function bankLatinDigits_(v){
  return String(v==null?'':v)
    .replace(/[۰-۹]/g,function(c){return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c));})
    .replace(/[٠-٩]/g,function(c){return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));});
}
/** Amount as a number: accepts numbers, "2,800", "2٬800", "۲,۸۰۰", "2 800", "2800.00". 0 when unusable. */
function bankAmountNorm_(v){
  if(typeof v==='number')return Number.isFinite(v)?v:0;
  var s=bankLatinDigits_(v).replace(/[,٬،\s ]/g,'').replace(/٫/g,'.');
  if(!/^-?\d+(\.\d+)?$/.test(s))return 0;
  var n=Number(s);
  return Number.isFinite(n)?n:0;
}
function bankIdentityAccount_(v){
  var s=bankLatinDigits_(v).trim();
  if(/^[\d\s\-]+$/.test(s))return s.replace(/\D/g,'').replace(/^0+(?=.)/,'');
  return s.replace(/\s+/g,' ').toLowerCase();
}
function bankIdentityTime_(v){
  var m=bankLatinDigits_(v).match(/(\d{1,2}):(\d{2})/);
  return m?(('0'+m[1]).slice(-2)+':'+m[2]):'';
}
/** A code that can tell two lines apart: not empty and not just zeros (card-to-card deposits carry "0" / "000000000000000" in
 *  the POS-code column; treating that as a code collapsed every same-amount deposit of a day into one). */
function bankUsableCode_(v){var c=bankCodeNorm_(v);return(c&&!/^0+$/.test(c))?c:'';}
/** o = Bank row (bank_account, date, amount, tracking_code, description); d = BankDetails row (pos_reference_code, reference_number, transaction_time).
 *  Returns {key, strong}. */
function bankLineIdentity_(o,d){
  o=o||{};d=d||{};
  var acct=bankIdentityAccount_(o.bank_account!==undefined&&o.bank_account!==''?o.bank_account:o.card_number),
    date=bankToIsoDate_(o.date),
    amount=bankAmountNorm_(o.amount),
    code=bankUsableCode_(d.pos_reference_code)||bankUsableCode_(d.reference_number)||bankUsableCode_(o.tracking_code);
  if(code)return {key:['S',acct,date,amount,code].join('|'),strong:true};
  return {key:['W',acct,date,amount,bankNormalizeFeeText_(o.description),bankIdentityTime_(d.transaction_time)].join('|'),strong:false};
}
/** Index of the identities already stored: strong key -> lowest Bank id, weak key -> [ids]. */
function bankIdentityIndex_(bankRows,detailById){
  var strong=Object.create(null),weak=Object.create(null);
  bankRows.slice().sort(function(p,q){return Number(p.obj.id)-Number(q.obj.id);}).forEach(function(x){
    var o=x.obj,id=bankLineIdentity_(o,detailById[String(o.id)]||{});
    if(id.strong){if(strong[id.key]===undefined)strong[id.key]=Number(o.id);}
    else (weak[id.key]=weak[id.key]||[]).push(Number(o.id));
  });
  return {strong:strong,weak:weak};
}
/** Another Bank row with the same strong identity that already has a live (non-voided) expense linked to it. */
function bankLinkedTwin_(bankObj,detailObj){
  var ident=bankLineIdentity_(bankObj,detailObj);
  if(!ident.strong)return null;
  var linked={};
  rows_('Transactions').forEach(function(x){
    if(String(x.obj.kind)!=='expense')return;
    var bid=String(x.obj.bank_transaction_id||'').trim();
    if(bid&&!linked[bid])linked[bid]=x.obj;
  });
  var detailById={};rows_('BankDetails').forEach(function(x){detailById[String(x.obj.bank_id)]=x.obj;});
  var hit=rows_('Bank').find(function(x){
    var zid=String(x.obj.id);
    return zid!==String(bankObj.id)&&linked[zid]&&bankLineIdentity_(x.obj,detailById[zid]||{}).key===ident.key;
  });
  return hit?{bank:hit.obj,tx:linked[String(hit.obj.id)]}:null;
}

/* Second and third identity of a bank line. bankLineIdentity_ contains the date and the code text, so a re-import that read
 * either of them differently (a wrong date, "0123" vs "123", an aggregate date) used to create a SECOND copy of the same
 * line and every copy was later counted again. These two do not depend on them:
 *   POS line:       terminal + reference number (one per card-reader transaction)
 *   statement line: account + direction + amount + running balance + time (the balance moves with every line) */
function bankPosKey_(terminal,refCode){
  var t=bankTermNorm_(terminal),c=bankCodeNorm_(refCode);
  return (t&&c)?('P|'+t+'|'+c):'';
}
function bankBalanceKey_(o,d){
  o=o||{};d=d||{};
  if(String(d.direction||'')==='pos_sale')return '';
  var bal=d.balance;
  if(bal===''||bal===null||bal===undefined)return '';
  var n=bankAmountNorm_(bal);
  if(!n)return '';
  var time=bankIdentityTime_(d.transaction_time);
  if(!time)return '';
  return ['B',bankIdentityAccount_(o.bank_account!==undefined&&o.bank_account!==''?o.bank_account:o.card_number),String(d.direction||''),bankAmountNorm_(o.amount),n,time].join('|');
}
/** A date that can be trusted: yyyy-mm-dd, a real calendar day, 2015..today+1. Never replaced by "today". */
function bankPlausibleIsoDate_(iso){
  var m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m)return false;
  var y=Number(m[1]),mo=Number(m[2]),da=Number(m[3]);
  if(y<2015||mo<1||mo>12||da<1||da>31)return false;
  var dt=new Date(Date.UTC(y,mo-1,da));
  if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==da)return false;
  return dt.getTime()<=Date.now()+2*86400000;
}
function bankAltIndex_(bankRows,detailById,detailRowById){
  var pos=Object.create(null),bal=Object.create(null);
  bankRows.slice().sort(function(p,q){return Number(p.obj.id)-Number(q.obj.id);}).forEach(function(x){
    var o=x.obj,id=String(o.id),d=detailById[id]||{};
    var linked=truthy_(o.matched)||String(o.matched_transaction_id||'')!=='';
    var pk=String(d.direction||'')==='pos_sale'?bankPosKey_(d.terminal_number,d.reference_number):'';
    if(pk&&(pos[pk]===undefined||(linked&&!pos[pk].linked)))pos[pk]={id:Number(o.id),row:x.row,detailRow:detailRowById[id],bank:o,detail:d,linked:linked};
    var bk=bankBalanceKey_(o,d);
    if(bk&&bal[bk]===undefined)bal[bk]=Number(o.id);
  });
  return {pos:pos,bal:bal};
}

/** Removes school tags that nothing registered justifies (old default "school 1" etc.). Rows already linked to an
 *  app transaction or manually assigned to a student are never touched. b.dry_run only counts. */
function bankUntag_(b){
  auth_(b,['senior','admin']);
  const rules=bankRulesLoad_();
  const termMap=bankTerminalMap_(rules);
  const detail={};rows_('BankDetails').forEach(x=>detail[String(x.obj.bank_id)]=x.obj);
  const annotated={};rows_('BankAnnotations').forEach(x=>{annotated[bankAnnotationKey_(x.obj)]=true;});
  const cards=(Array.isArray(rules.pettyCashCards)?rules.pettyCashCards:[]);
  let cleared=0;const byTerminal={};const ids=[];
  rows_('Bank').forEach(x=>{
    const o=x.obj,sid=String(o.school_id==null?'':o.school_id).trim();
    if(!sid||sid==='0')return;
    if(truthy_(o.matched)||String(o.matched_transaction_id||'')!=='')return;
    if(annotated[bankAnnotationKey_(o)])return;
    const d=detail[String(o.id)]||{};
    const term=bankTermNorm_(d.terminal_number);
    if(term&&termMap[term]&&termMap[term].length===1&&termMap[term][0]===sid)return; // the terminal belongs to this school alone
    const card=digits_(d.source_card_number||'');
    if(!term&&card&&cards.some(c=>c&&c.active!==false&&digits_(c.card||'')===card&&String(c.schoolId||'')===sid))return;
    cleared++;ids.push(o.id);byTerminal[term||'—']=(byTerminal[term||'—']||0)+1;
    if(!b.dry_run)patchRow_('Bank',x.row,{school_id:''});
  });
  if(!b.dry_run&&cleared)SpreadsheetApp.flush();
  return {success:true,cleared:cleared,by_terminal:byTerminal,ids:ids.slice(0,500),dry_run:!!b.dry_run};
}

/** Unmatched, non-fee bank rows that somebody has to register, with the manager(s) responsible. */
function bankActionableRows_(onlyIds){
  const rules=bankRulesLoad_();
  const excluded=(Array.isArray(rules.excludedAccountSuffixes)?rules.excludedAccountSuffixes:[]).map(String);
  const allActiveUsers=rows_('Managers').filter(x=>String(x.obj.active).toLowerCase()!=='false');
  const managers=allActiveUsers.filter(x=>String(x.obj.role)==='manager');
  const cardUsers=allActiveUsers.filter(x=>['manager','senior','admin'].indexOf(String(x.obj.role||'').toLowerCase())>=0);
  const nm=v=>String(v||'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[ً-ٰٟ]/g,'').replace(/[\s‌‏\-_.،,:;()]+/g,'').toLowerCase();
  const cardOwners=card=>{
    // A saved manager ID can become stale after manager records are migrated/recreated.
    // Do not stop at an unmatched ID: resolve the owner by the saved manager name as fallback.
    const managerId=card.managerId!==undefined?card.managerId:(card.manager_id!==undefined?card.manager_id:'');
    if(String(managerId||'')!==''){
      const m=cardUsers.find(x=>String(x.obj.id)===String(managerId));
      if(m)return [String(m.obj.id)];
    }
    const own=nm(card.managerName||card.manager_name);if(!own)return [];
    const exact=cardUsers.filter(x=>nm(x.obj.name)===own);
    if(exact.length===1)return [String(exact[0].obj.id)];
    if(exact.length>1)return [];
    // Permit a unique shortened/expanded name match (e.g. "هاشمیان" vs "علی هاشمیان"),
    // but never assign a card ambiguously to multiple managers.
    const partial=cardUsers.filter(x=>{const n=nm(x.obj.name);return n&&n.length>=4&&own.length>=4&&(own.indexOf(n)>=0||n.indexOf(own)>=0);});
    return partial.length===1?[String(partial[0].obj.id)]:[];
  };
  const cards=(Array.isArray(rules.pettyCashCards)?rules.pettyCashCards:[]).filter(c=>c&&c.active!==false&&String(c.active).toLowerCase()!=='false');
  const accounts={};rows_('BankAccounts').forEach(x=>{accounts[String(x.obj.id)]=x.obj;});
  const termMap=bankTerminalMap_(rules);
  const posAcc={};(Array.isArray(rules.posAccounts)?rules.posAccounts:[]).forEach(x=>{if(x&&Number(x.schoolId)>0&&Number(x.bankAccountId)>0)posAcc[String(x.schoolId)]=String(x.bankAccountId);});
  const detail={};rows_('BankDetails').forEach(x=>detail[String(x.obj.bank_id)]=x.obj);
  const byKey={},byAltKey={};
  rows_('BankAnnotations').forEach(x=>{
    const a=x.obj;
    byKey[bankAnnotationKey_(a)]=a;
    byAltKey[bankAnnotationAltKey_(a)]=a;
  });
  const linkedBankIds={};
  rows_('Transactions').forEach(x=>{
    const t=x.obj;
    if(String(t.review_status||'')==='rejected')return;
    const bid=String(t.bank_transaction_id||'').trim();
    if(bid) linkedBankIds[bid]=true;
  });
  rows_('Expenses').forEach(x=>{
    const e=x.obj;
    if(String(e.review_status||'')==='rejected')return;
    const bid=String(e.bank_transaction_id||'').trim();
    if(bid) linkedBankIds[bid]=true;
  });
  const allBankRows=rows_('Bank');
  const matchedStrongIdentities={};
  allBankRows.forEach(x=>{
    const o=x.obj,bid=String(o.id);
    if(truthy_(o.matched)||String(o.matched_transaction_id||'')!==''||linkedBankIds[bid]){
      const ident=bankLineIdentity_(o,detail[bid]||{});
      if(ident.strong) matchedStrongIdentities[ident.key]=bid;
    }
  });
  const studentNames={};rows_('Students').forEach(x=>{studentNames[String(x.obj.id)]=String(x.obj.name||'');});
  const out=[];
  allBankRows.forEach(x=>{
    const o=x.obj,bid=String(o.id);
    if(onlyIds&&!onlyIds[bid])return;
    if(truthy_(o.matched)||String(o.matched_transaction_id||'')!==''||linkedBankIds[bid])return;
    const d=detail[bid]||{};
    const ident=bankLineIdentity_(o,d);
    if(ident.strong&&matchedStrongIdentities[ident.key]&&matchedStrongIdentities[ident.key]!==bid)return;
    const suffix=digits_(d.account_suffix||'');
    if(suffix&&excluded.indexOf(suffix)>=0)return;
    const direction=String(d.direction||'unknown');
    if(bankIsFeeRow_(o,d))return;
    const rawAnnotation=bankLookupAnnotation_(o,byKey,byAltKey)||{};
    const rawPurpose=String(rawAnnotation.purpose||'').trim();
    const isOrphanAutoAnnotation=rawPurpose==='تطبیق خودکار'||rawPurpose.indexOf('شهریه دانش‌آموز:')===0;
    const assignedStudentId=isOrphanAutoAnnotation?0:Number(rawAnnotation.student_id||0);
    const assignedStudentName=isOrphanAutoAnnotation?'':String(rawAnnotation.student_name||studentNames[String(assignedStudentId)]||'');
    const assignedPurpose=isOrphanAutoAnnotation?'':rawPurpose;
    const rec={id:o.id,date:String(o.date||''),amount:bankAmount_(o.amount),description:String(o.description||''),direction:direction,
      bank_account:String(o.bank_account||''),tracking_code:String(o.tracking_code||''),terminal:String(d.terminal_number||''),source_card:digits_(d.source_card_number||''),
      reference_number:String(d.reference_number||''),pos_reference_code:String(d.pos_reference_code||''),transaction_time:String(d.transaction_time||''),
      balance:d.balance!==''&&d.balance!==undefined?Number(d.balance):undefined,settlement_date:String(d.settlement_date||''),account_suffix:String(d.account_suffix||''),
      destination_card:String(d.destination_card_number||''),assigned_student_id:assignedStudentId||undefined,
      assigned_student_name:assignedStudentName,
      assigned_purpose:assignedPurpose,kind:'unassigned',manager_ids:[],card:'',card_owner_name:''};
    rec.school_id=String(o.school_id==null?'':o.school_id).trim();
    if(rec.school_id==='0')rec.school_id='';
    // A row with a POS terminal belongs only to the school that registered that terminal (stale tags are ignored).
    rec.school_ids=[];
    if(bankTermNorm_(rec.terminal)){
      const registered=termMap[bankTermNorm_(rec.terminal)]||[];
      // Schools whose POS money goes into ANOTHER bank account cannot own a row of this account.
      const rowAcc=Object.keys(accounts).find(k=>rec.bank_account&&(rec.bank_account===String(accounts[k].account_number||'')||rec.bank_account===String(accounts[k].name||'')))||'';
      const list=registered.filter(id=>{const a=posAcc[String(id)];return !a||!rowAcc||String(a)===String(rowAcc);});
      if(registered.length&&!list.length)return; // imported into the wrong account: not an unregistered transaction
      rec.school_id=list.length===1?list[0]:'';
      if(list.length>1)rec.school_ids=list;
    }
    if(direction==='withdrawal'&&rec.source_card){
      const card=cards.find(c=>digits_(c.card||'')===rec.source_card);
      let linkedOk=true;
      if(card&&Number(card.bankAccountId)>0){const acc=accounts[String(card.bankAccountId)];if(acc)linkedOk=rec.bank_account===String(acc.account_number||'')||rec.bank_account===String(acc.name||'');}
      if(card&&linkedOk){
        rec.kind='petty';rec.card=rec.source_card;rec.manager_ids=cardOwners(card);
        rec.card_owner_name=String(card.managerName||card.manager_name||'');
        if(!rec.school_id&&Number(card.schoolId)>0)rec.school_id=String(card.schoolId);
        out.push(rec);return;
      }
    }
    if(rec.school_id){rec.kind='school';rec.manager_ids=managers.filter(m=>userSchoolIds_(m.obj).indexOf(rec.school_id)>=0).map(m=>String(m.obj.id));}
    else if(rec.school_ids.length>1){rec.kind='shared';rec.manager_ids=managers.filter(m=>userSchoolIds_(m.obj).some(id=>rec.school_ids.indexOf(id)>=0)).map(m=>String(m.obj.id));}
    out.push(rec);
  });
  return out;
}
function bankTodo_(b){
  const u=auth_(b);
  const outerCache=syncRowsCacheEnabled_,outerCacheObj=syncRowsCache_;
  if(!outerCache){syncRowsCache_=Object.create(null);syncRowsCacheEnabled_=true;}
  try {
    let rows=bankActionableRows_();
    if(!isSenior_(u))rows=rows.filter(r=>r.manager_ids.indexOf(String(u.id))>=0);
    const total=rows.length;
    const offset=Math.max(0,Number(b&&b.offset)||0);
    const requested=Number(b&&b.limit)||2000;
    const limit=Math.max(1,Math.min(2500,requested));
    return {success:true,data:rows.slice(offset,offset+limit),total:total,offset:offset,has_more:offset+limit<total};
  } finally {
    if(!outerCache){syncRowsCacheEnabled_=false;syncRowsCache_=Object.create(null);}
    else{syncRowsCacheEnabled_=outerCache;syncRowsCache_=outerCacheObj;}
  }
}
/** Sends ONE digest message per responsible manager (petty-card owner) or per school, only for rows that have not been
 *  announced before (the row ids are stored in the message marker). onlyIds limits it to freshly imported rows. */
function bankNotifyManagers_(onlyIds){
  const rows=bankActionableRows_(onlyIds).filter(r=>r.kind!=='unassigned'&&r.manager_ids.length);
  const announced={};
  rows_('Messages').forEach(x=>{
    if(String(x.obj.active)==='false')return;
    const m=String(x.obj.message||'').match(/^\[BANK-(?:PETTY|UNREG):([\d,]+)\]/);
    if(m)m[1].split(',').forEach(id=>{announced[id]=true;});
  });
  const groups={};
  rows.forEach(r=>{
    if(announced[String(r.id)])return;
    const key=r.kind==='petty'?('P|'+r.manager_ids[0]+'|'+r.card):r.kind==='shared'?('H|'+r.school_ids.slice().sort().join(',')):('S|'+r.school_id);
    (groups[key]=groups[key]||{kind:r.kind,rows:[],manager:r.manager_ids[0],managers:r.manager_ids,school:r.school_id,schools:r.school_ids,card:r.card}).rows.push(r);
  });
  let messages=0,rowsNotified=0;
  Object.keys(groups).forEach(k=>{
    const g=groups[k];
    const total=g.rows.reduce((s,r)=>s+r.amount,0);
    const ids=g.rows.map(r=>r.id).join(',');
    const sample=g.rows.slice(0,6).map(r=>r.date+' — '+r.amount+' ریال'+(r.description?' ('+r.description+')':'')).join('\n');
    const more=g.rows.length>6?'\nو '+(g.rows.length-6)+' مورد دیگر…':'';
    let text;
    if(g.kind==='petty'){
      text='[BANK-PETTY:'+ids+'] '+g.rows.length+' برداشت ثبت‌نشده از کارت تن‌خواه شما ('+g.card+') در بانک دیده شد؛ مجموع '+total+' ریال.\n'+sample+more+'\nلطفاً هزینهٔ هرکدام را در بخش هزینه‌ها با منبع «کارت تن‌خواه» ثبت کنید.';
    } else if(g.kind==='shared'){
      text='[BANK-UNREG:'+ids+'] '+g.rows.length+' تراکنش بانکی از پایانهٔ مشترک مدارس ('+g.schools.map(schoolName_).join('، ')+') در نرم‌افزار ثبت نشده است؛ مجموع '+total+' ریال.\n'+sample+more+'\nاگر مربوط به مدرسهٔ شماست، شهریه یا هزینهٔ آن را ثبت کنید.';
    } else {
      text='[BANK-UNREG:'+ids+'] '+g.rows.length+' تراکنش بانکی مدرسهٔ '+schoolName_(g.school)+' در نرم‌افزار ثبت نشده است؛ مجموع '+total+' ریال.\n'+sample+more+'\nلطفاً شهریه یا هزینهٔ مربوط را ثبت کنید.';
    }
    const base={message:text,created_by:'system',created_at:now_(),active:true,target_role:'manager',author_name:'سامانه تطبیق بانک'};
    if(g.kind==='shared'){
      // One message per responsible manager (a school-wide message would not reach the other schools' managers).
      g.managers.forEach(mid=>appendObj_('Messages',Object.assign({id:'SYS-'+Utilities.getUuid(),target_school_id:'',target_user_id:String(mid)},base)));
    } else {
      appendObj_('Messages',Object.assign({id:'SYS-'+Utilities.getUuid(),target_school_id:g.kind==='petty'?'':String(g.school),target_user_id:g.kind==='petty'?String(g.manager):''},base));
    }
    messages++;rowsNotified+=g.rows.length;
  });
  if(messages)SpreadsheetApp.flush();
  return {messages:messages,rows:rowsNotified};
}
/** Removes duplicate statement rows of one account (same date, amount, tracking, reference, time, direction, card),
 *  keeping the row that is matched/annotated, else the one with a school, else the lowest id. Matched or annotated
 *  copies are never deleted. dry_run only counts. */
function bankDedupe_(b){
  const acc=findRow_('BankAccounts',b.bank_account_id);
  if(!acc)throw new Error('حساب بانکی پیدا نشد.');
  const accNo=String(acc.obj.account_number||''),accName=String(acc.obj.name||'');
  const annotated={};rows_('BankAnnotations').forEach(x=>{annotated[bankAnnotationKey_(x.obj)]=true;});
  const detailOf={};rows_('BankDetails').forEach(x=>{detailOf[String(x.obj.bank_id)]=x.obj;});
  const groups={};
  rows_('Bank').forEach(x=>{
    const o=x.obj,ba=String(o.bank_account||'');
    if(ba!==accNo&&ba!==accName)return;
    const d=detailOf[String(o.id)]||{};
    const key=[Number(o.amount),String(o.tracking_code||'').trim(),String(o.date||'').slice(0,10),String(d.reference_number||''),String(d.transaction_time||''),String(d.direction||''),String(d.source_card_number||'').replace(/\D/g,'')].join('|');
    (groups[key]=groups[key]||[]).push({row:x.row,o:o});
  });
  const locked=r=>truthy_(r.o.matched)||String(r.o.matched_transaction_id||'')!==''||!!annotated[bankAnnotationKey_(r.o)];
  const doomed=[];
  Object.keys(groups).forEach(k=>{
    const g=groups[k];if(g.length<2)return;
    g.sort((p,q)=>(locked(q)?1:0)-(locked(p)?1:0)||(String(q.o.school_id||'')!==''?1:0)-(String(p.o.school_id||'')!==''?1:0)||Number(p.o.id)-Number(q.o.id));
    g.slice(1).forEach(r=>{if(!locked(r))doomed.push({row:r.row,id:String(r.o.id)});});
  });
  if(b.dry_run)return {success:true,deleted:doomed.length,dry_run:true};
  const ids={};doomed.forEach(d=>{ids[d.id]=true;});
  const shB=sheet_('Bank');doomed.map(d=>d.row).sort((a,c)=>c-a).forEach(r=>shB.deleteRow(r));
  const shD=sheet_('BankDetails');
  rows_('BankDetails').filter(x=>ids[String(x.obj.bank_id)]).map(x=>x.row).sort((a,c)=>c-a).forEach(r=>shD.deleteRow(r));
  SpreadsheetApp.flush();
  return {success:true,deleted:doomed.length};
}
/**
 * Deduplicates bank-fee rows by their actual bank reference identifier.
 * A linked/annotated row is protected; only unlinked duplicate statement rows are removed.
 */
function bankDedupeFeeIdentifiers_(b){
  const acc=findRow_('BankAccounts',b.bank_account_id);
  if(!acc)throw new Error('حساب بانکی پیدا نشد.');
  const accNo=String(acc.obj.account_number||''),accName=String(acc.obj.name||'');
  const annotated={};rows_('BankAnnotations').forEach(x=>{annotated[bankAnnotationKey_(x.obj)]=true;});
  const detailOf={};rows_('BankDetails').forEach(x=>{detailOf[String(x.obj.bank_id)]=x.obj;});
  const groups={};
  rows_('Bank').forEach(x=>{
    const o=x.obj,ba=String(o.bank_account||'');
    if(ba!==accNo&&ba!==accName)return;
    const d=detailOf[String(o.id)]||{};
    if(!bankIsFeeRow_(o,d))return;
    const raw=[o.tracking_code,d.reference_number,d.pos_reference_code].map(v=>String(v||'').trim()).find(Boolean)||'';
    const codes=bankExtractCodes_(raw);
    if(!codes.length)return;
    const key=codes[0];
    (groups[key]=groups[key]||[]).push({row:x.row,o:o});
  });
  const locked=r=>truthy_(r.o.matched)||String(r.o.matched_transaction_id||'')!==''||!!annotated[bankAnnotationKey_(r.o)];
  const doomed=[];let duplicateGroups=0,protectedRows=0;
  Object.keys(groups).forEach(k=>{
    const g=groups[k];if(g.length<2)return;
    duplicateGroups++;
    g.sort((p,q)=>(locked(q)?1:0)-(locked(p)?1:0)||(String(q.o.school_id||'')!==''?1:0)-(String(p.o.school_id||'')!==''?1:0)||Number(p.o.id)-Number(q.o.id));
    const keeper=g[0];
    g.slice(1).forEach(r=>{
      if(locked(r)){protectedRows++;return;}
      doomed.push({row:r.row,id:String(r.o.id)});
    });
  });
  if(b.dry_run)return {success:true,deleted:doomed.length,duplicate_groups:duplicateGroups,protected:protectedRows,dry_run:true};
  const ids={};doomed.forEach(d=>{ids[d.id]=true;});
  const shB=sheet_('Bank');doomed.map(d=>d.row).sort((a,c)=>c-a).forEach(r=>shB.deleteRow(r));
  const shD=sheet_('BankDetails');
  rows_('BankDetails').filter(x=>ids[String(x.obj.bank_id)]).map(x=>x.row).sort((a,c)=>c-a).forEach(r=>shD.deleteRow(r));
  SpreadsheetApp.flush();
  return {success:true,deleted:doomed.length,duplicate_groups:duplicateGroups,protected:protectedRows};
}
/** Deletes the NOT-yet-reconciled rows of one bank account (e.g. a wrong import) so the file can be imported again.
 *  Rows linked to an app transaction or manually assigned to a student are kept. b.dry_run only counts. */
function bankPurge_(b){
  auth_(b,['senior','admin']);
  if(b.mode==='duplicates')return bankDedupe_(b);
  if(b.mode==='fee_identifier_duplicates')return bankDedupeFeeIdentifiers_(b);
  const acc=findRow_('BankAccounts',b.bank_account_id);
  if(!acc)throw new Error('حساب بانکی پیدا نشد.');
  const accNo=String(acc.obj.account_number||''),accName=String(acc.obj.name||'');
  const annotated={};rows_('BankAnnotations').forEach(x=>{annotated[bankAnnotationKey_(x.obj)]=true;});
  const doomed=[];
  rows_('Bank').forEach(x=>{
    const o=x.obj,ba=String(o.bank_account||'');
    if(ba!==accNo&&ba!==accName)return;
    if(truthy_(o.matched)||String(o.matched_transaction_id||'')!=='')return;
    if(annotated[bankAnnotationKey_(o)])return;
    doomed.push({row:x.row,id:String(o.id)});
  });
  if(b.dry_run)return {success:true,deleted:doomed.length,dry_run:true};
  const ids={};doomed.forEach(d=>{ids[d.id]=true;});
  const shB=sheet_('Bank');doomed.map(d=>d.row).sort((a,c)=>c-a).forEach(r=>shB.deleteRow(r));
  const shD=sheet_('BankDetails');
  rows_('BankDetails').filter(x=>ids[String(x.obj.bank_id)]).map(x=>x.row).sort((a,c)=>c-a).forEach(r=>shD.deleteRow(r));
  SpreadsheetApp.flush();
  return {success:true,deleted:doomed.length};
}
function bankNotify_(b){
  auth_(b,['senior','admin']);
  const r=bankNotifyManagers_(null);
  const all=bankActionableRows_();
  return {success:true,messages:r.messages,rows:r.rows,unassigned:all.filter(x=>x.kind==='unassigned').length,
    no_manager:all.filter(x=>x.kind!=='unassigned'&&!x.manager_ids.length).length};
}

function bankUpload_(b){
  auth_(b,['senior','admin']);
  if(Array.isArray(b.rows)){
    if(b.rows.length>10000)throw new Error('حداکثر ۱۰٬۰۰۰ ردیف در هر بار ورود مجاز است.');
    const bankRules=bankRulesLoad_();
    const termMap=bankTerminalMap_(bankRules);
    let added=0,skipped=0,skippedInvalid=0,dupExisting=0,dupBatch=0,updated=0,invalidDate=0;const addedBankIds=[],rowIds=[];
    // Identity of a real bank line = account | date | amount | pos_reference_code, else reference_number, else
    // tracking_code (see bankLineIdentity_). The school is NOT part of it: it changes when a terminal gets registered,
    // the same fee can sit under two schools, and every re-import creates NEW Bank ids. Duplicates are skipped both
    // against the rows already stored and inside this very batch.
    // On top of that identity two more keys catch the same line read differently: terminal+reference for POS lines and
    // account+amount+balance+time for statement lines (bankAltIndex_). A POS line that is already stored is UPDATED in
    // place (date, time, settlement) instead of being skipped or added again, so a wrong date can be corrected by re-importing.
    const detailOf={},detailRowOf={};rows_('BankDetails').forEach(x=>{detailOf[String(x.obj.bank_id)]=x.obj;detailRowOf[String(x.obj.bank_id)]=x.row;});
    const bankRowsNow=rows_('Bank');
    const idx=bankIdentityIndex_(bankRowsNow,detailOf);
    const alt=bankAltIndex_(bankRowsNow,detailOf,detailRowOf);
    const batchStrong=Object.create(null),batchWeakSeen=Object.create(null),batchPos=Object.create(null),batchBal=Object.create(null);
    // Ids already referenced by an expense (Transactions.bank_transaction_id, voided ones too) are never reused: an
    // expense pointing at an id that a new bank row takes would look "linked" to a line it has nothing to do with.
    const referencedBankIds=Object.create(null);
    rows_('Transactions',true).forEach(x=>{const v=String(x.obj.bank_transaction_id==null?'':x.obj.bank_transaction_id).trim();if(v)referencedBankIds[v]=true;});
    // An id that still has details of a removed line is taken: reusing it would give the new line two detail rows.
    rows_('BankDetails').forEach(x=>{const v=String(x.obj.bank_id==null?'':x.obj.bank_id).trim();if(v)referencedBankIds[v]=true;});
    let nextBankId=nextId_('Bank');
    const takeBankId=function(){while(referencedBankIds[String(nextBankId)])nextBankId++;return nextBankId++;};
    const bankList=[],detailList=[];
    b.rows.forEach(r=>{
      const amount=bankAmountNorm_(r.amount),track=String(r.tracking_code||'').trim(),refCode=String(r.reference_number||'').trim(),posCode=String(r.pos_reference_code||'').trim();
      const anyCode=track||refCode||posCode;
      if(!amount||(!anyCode&&!String(r.description||'').trim())){skipped++;skippedInvalid++;rowIds.push(null);return;}
      // A line without a believable date is rejected; it is never stamped with the import day.
      const isoDate=bankToIsoDate_(r.date);
      if(!bankPlausibleIsoDate_(isoDate)){skipped++;skippedInvalid++;invalidDate++;rowIds.push(null);return;}
      const terminal=bankTermNorm_(r.terminal_number);
      // School comes ONLY from a registered POS terminal or a registered petty card. No default school.
      let schoolId='';
      if(terminal){
        schoolId=bankSchoolForTerminal_(termMap,terminal);
      } else {
        const cardNo=digits_(r.source_card_number||'');
        const pc=cardNo?(Array.isArray(bankRules.pettyCashCards)?bankRules.pettyCashCards:[]).find(x=>x&&x.active!==false&&digits_(x.card||'')===cardNo&&Number(x.schoolId)>0):null;
        schoolId=pc?String(pc.schoolId):'';
      }
      const bankAccount=String(r.bank_account||r.card_number||'');
      const ident=bankLineIdentity_({bank_account:bankAccount,date:isoDate,amount:amount,tracking_code:track,description:r.description},{pos_reference_code:posCode,reference_number:refCode,transaction_time:r.transaction_time});
      const posKey=String(r.direction||'')==='pos_sale'?bankPosKey_(r.terminal_number,refCode):'';
      const balKey=bankBalanceKey_({bank_account:bankAccount,amount:amount},{direction:r.direction,balance:r.balance,transaction_time:r.transaction_time});
      if(posKey){
        if(batchPos[posKey]!==undefined){skipped++;dupBatch++;rowIds.push(batchPos[posKey]);return;}
        const ex=alt.pos[posKey];
        if(ex){
          // Same card-reader transaction already stored: fix what the earlier import got wrong, never add a copy.
          const bankPatch={},detPatch={};
          if(bankToIsoDate_(ex.bank.date)!==isoDate)bankPatch.date=isoDate;
          if(track&&String(ex.bank.tracking_code||'').trim()!==track)bankPatch.tracking_code=track;
          if(r.transaction_time&&bankIdentityTime_(ex.detail.transaction_time)!==bankIdentityTime_(r.transaction_time))detPatch.transaction_time=String(r.transaction_time);
          if(r.settlement_date&&bankToIsoDate_(ex.detail.settlement_date)!==bankToIsoDate_(r.settlement_date))detPatch.settlement_date=bankToIsoDate_(r.settlement_date);
          if(Object.keys(bankPatch).length){patchRow_('Bank',ex.row,bankPatch);}
          if(Object.keys(detPatch).length&&ex.detailRow){patchRow_('BankDetails',ex.detailRow,detPatch);}
          if(Object.keys(bankPatch).length||Object.keys(detPatch).length)updated++;
          skipped++;dupExisting++;rowIds.push(ex.id);return;
        }
      }
      if(balKey){
        if(batchBal[balKey]!==undefined){skipped++;dupBatch++;rowIds.push(batchBal[balKey]);return;}
        if(alt.bal[balKey]!==undefined){skipped++;dupExisting++;rowIds.push(alt.bal[balKey]);return;}
      }
      if(ident.strong){
        if(batchStrong[ident.key]!==undefined){skipped++;dupBatch++;rowIds.push(batchStrong[ident.key]);return;}
        if(idx.strong[ident.key]!==undefined){skipped++;dupExisting++;rowIds.push(idx.strong[ident.key]);return;}
      } else {
        // No code: the n-th identical line of this file is a duplicate only when n lines are already stored.
        const n=(batchWeakSeen[ident.key]=(batchWeakSeen[ident.key]||0)+1);
        const stored=idx.weak[ident.key]||[];
        if(n<=stored.length){skipped++;dupExisting++;rowIds.push(stored[n-1]);return;}
      }
      const bankId=takeBankId();
      if(ident.strong)batchStrong[ident.key]=bankId;
      if(posKey)batchPos[posKey]=bankId;
      if(balKey)batchBal[balKey]=bankId;
      bankList.push([bankId,isoDate,schoolId,amount,String(r.description||''),track,bankAccount,now_(),'','false','false']);
      detailList.push([
        bankId,String(r.source_card_number||''),String(r.destination_card_number||''),String(r.terminal_number||''),
        String(r.direction||'unknown'),(r.balance===''||r.balance===undefined||r.balance===null)?'':Number(r.balance||0),refCode,
        posCode,(r.fee_amount===''||r.fee_amount===undefined||r.fee_amount===null)?'':Number(r.fee_amount||0),String(r.account_suffix||''),
        String(r.transaction_time||''),String(r.settlement_date||'')
      ]);
      addedBankIds.push(bankId);rowIds.push(bankId);added++;
    });
    appendRowsByHeaders_('Bank',bankList);
    appendRowsByHeaders_('BankDetails',detailList);
    SpreadsheetApp.flush();
    let reconciliation={matched:0,unmatched:added,fees_registered:0,fees_skipped_duplicate:0};
    let reconcileWarning='';
    try { reconciliation=bankReconcile_(b)||reconciliation; }
    catch(reconcileError) { reconcileWarning=' اطلاعات ذخیره شد، اما تطبیق خودکار نیازمند بررسی است: '+String(reconcileError&&reconcileError.message||reconcileError); }
    // Tell the responsible managers (one digest each) about imported rows nobody has registered yet.
    const addedSet={};addedBankIds.forEach(id=>addedSet[String(id)]=true);
    let notified={messages:0,rows:0};
    try{notified=bankNotifyManagers_(addedSet);}catch(notifyError){reconcileWarning+=' اطلاع‌رسانی به مدیران ناموفق بود: '+String(notifyError&&notifyError.message||notifyError);}
    SpreadsheetApp.flush();
    return {success:true,message:'فایل بانک پردازش شد.',count:added,skipped:skipped,matched:reconciliation.matched||0,unmatched:reconciliation.unmatched??added,fees_registered:reconciliation.fees_registered||0,fees_skipped_duplicate:reconciliation.fees_skipped_duplicate||0,skipped_duplicates:dupExisting+dupBatch,skipped_duplicates_existing:dupExisting,skipped_duplicates_in_batch:dupBatch,skipped_invalid:skippedInvalid,skipped_invalid_date:invalidDate,updated:updated,integrity:{parsed:b.rows.length,added:added,updated:updated,duplicates:dupExisting+dupBatch,invalid:skippedInvalid,invalid_date:invalidDate},row_ids:rowIds,petty_cash_alerts:notified.messages,notified_rows:notified.rows,warning:reconcileWarning};
  }
  if(!b.base64) throw new Error('فایل بانک ارسال نشده است.');
  if(b.school_id) activeSchool_(b.school_id);
  if(String(b.base64).length>Math.ceil(5*1024*1024*4/3)+4)throw new Error('حداکثر حجم فایل بانک ۵ مگابایت است.');
  const name=String(b.file_name||'bank_upload.xlsx').toLowerCase();
  let result={added:0,skipped:0};
  if(name.endsWith('.xlsx')) result=importBankXlsx_(b.base64,b.school_id||'');
  else result=importBankCsv_(b.base64,b.school_id||'');
  return {success:true,message:'فایل بانک وارد شد.',count:result.added,skipped:result.skipped};
}

/* ---------- CATEGORIES ---------- */

function categories_(b) {
  auth_(b);
  ensureCoreData_();
  return {success:true,data:rows_('ExpenseCategories').map(x=>x.obj).filter(x=>String(x.active)!=='false')};
}

function categoryAdd_(b) {
  auth_(b,['senior','admin']);
  const name=String(b.name||'').trim();
  if(!name) throw new Error('نام دسته هزینه الزامی است.');
  const id=Utilities.getUuid();
  sheet_('ExpenseCategories').appendRow([id,name,true,now_()]);
  return {success:true,id:id};
}

function categoryUpdate_(b) {
  auth_(b,['senior','admin']);
  const hit=findRow_('ExpenseCategories',b.id);
  if(!hit) throw new Error('دسته هزینه یافت نشد.');
  updateRow_('ExpenseCategories',hit.row,[hit.obj.id,b.name!==undefined?b.name:hit.obj.name,b.active!==undefined?b.active:hit.obj.active,hit.obj.created_at]);
  return {success:true};
}

function categoryDelete_(b) {
  auth_(b,['senior','admin']);
  const hit=findRow_('ExpenseCategories',b.id);
  if(!hit) throw new Error('دسته هزینه یافت نشد.');
  sheet_('ExpenseCategories').getRange(hit.row,3).setValue(false);
  return {success:true};
}

/* ---------- MESSAGES ---------- */

function messages_(b) {
  const u=auth_(b);
  ensureCoreData_();
  const data=rows_('Messages').map(x=>x.obj).filter(x=>String(x.active)!=='false').filter(x=>{ const school=String(x.target_school_id||'').trim(); const role=String(x.target_role||'').trim(); const targetUser=String(x.target_user_id||'').trim(); const roleOk=!role || role.split(',').indexOf(String(u.role))>=0; const schoolOk=!school || userCanAccessSchool_(u,school) || u.role==='senior' || u.role==='admin'; const userOk=!targetUser || String(u.id)===targetUser || u.role==='senior' || u.role==='admin'; return roleOk&&schoolOk&&userOk; }).reverse();
  return {success:true,data:data};
}

function messageAdd_(b) {
  const u=auth_(b,['senior','admin']);
  const msg=String(b.message||'').trim();
  if(!msg) throw new Error('پیام خالی است.');
  const id=Utilities.getUuid();
  appendObj_('Messages',{id:id,message:msg,created_by:u.id,created_at:now_(),active:true,target_school_id:'',target_role:'',author_name:u.name||''});
  return {success:true,id:id};
}

function messageDelete_(b) {
  auth_(b,['senior','admin']);
  const hit=findRow_('Messages',b.id);
  if(!hit) throw new Error('پیام یافت نشد.');
  sheet_('Messages').getRange(hit.row,5).setValue(false);
  return {success:true};
}


/* ---------- CHEQUES ---------- */
function cheques_(b){
  const u=auth_(b,['senior','admin']);
  const schools={}; rows_('Schools').forEach(x=>schools[String(x.obj.id)]=x.obj.name);
  const students={}; rows_('Students').forEach(x=>students[String(x.obj.id)]=x.obj);
  let data=rows_('Cheques').map(x=>Object.assign({},x.obj));
  if(u.role!=='senior' && u.role!=='admin') data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  data=data.filter(x=>String(x.status||'pending')==='pending').map(x=>{x.school_name=schools[String(x.school_id)]||'';x.student_name=students[String(x.student_id)]?.name||x.issuer_name||'صادرکننده نامشخص';x.student_grade=students[String(x.student_id)]?.grade||'';x.attachment_url=x.image_url||'';return x;});
  return {success:true,data:data};
}
function chequeList_(b){
  const u=auth_(b);
  const schools={}; rows_('Schools').forEach(x=>schools[String(x.obj.id)]=x.obj.name);
  const students={}; rows_('Students').forEach(x=>students[String(x.obj.id)]=x.obj);
  let data=rows_('Cheques').map(x=>Object.assign({},x.obj))
    .filter(x=>['approved','bounced','rejected','paid'].indexOf(String(x.status))>=0);
  if(u.role!=='senior' && u.role!=='admin') data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  data=data.map(x=>{const s=students[String(x.student_id)]||{};x.school_name=schools[String(x.school_id)]||'';x.student_name=s.name||x.issuer_name||'صادرکننده نامشخص';x.student_grade=s.grade||'';x.attachment_url=x.image_url||'';return x;})
    .sort((a,b)=>String(a.due_date||'').localeCompare(String(b.due_date||'')));
  return {success:true,data:data};
}
function chequeAlerts_(b){
  const u=auth_(b);
  const today=todayIso_();
  const students={}; rows_('Students').forEach(x=>students[String(x.obj.id)]=x.obj);
  let data=rows_('Cheques').map(x=>x.obj).filter(x=>['approved','bounced'].indexOf(String(x.status))>=0);
  if(u.role!=='senior' && u.role!=='admin') data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  const alerts=[];
  data.forEach(c=>{
    const name=students[String(c.student_id)]?.name||'دانش‌آموز';
    if(String(c.status)==='bounced') alerts.push({level:'danger',message:'⚠️ چک '+c.sayad_id+' دانش‌آموز '+name+' پاس نشده/برگشت خورده است.'});
    else if(String(c.collection_status)==='on_account' && String(c.due_date)<=today) alerts.push({level:'warning',message:'⏰ سررسید چک '+(c.sayad_id||c.cheque_number||c.id)+' دانش‌آموز '+name+' فرا رسیده است؛ وصول یا عدم وصول را تأیید کنید.'});
    else if(String(c.bank_reconciled)!=='true' && String(c.due_date) && String(c.due_date)<=today) alerts.push({level:'warning',message:'⏰ سررسید چک '+c.sayad_id+' دانش‌آموز '+name+' فرا رسیده است و هنوز با بانک تطبیق نشده.'});
    else if(String(c.bank_reconciled)!=='true' && daysBetween_(today,String(c.due_date))<=3 && daysBetween_(today,String(c.due_date))>=0) alerts.push({level:'info',message:'⏰ سررسید چک '+c.sayad_id+' دانش‌آموز '+name+' نزدیک است.'});
  });
  return {success:true,data:alerts};
}
function chequeReview_(b){
  const lock=writeLock_();
  lock.waitLock(30000);
  try {
    const u=auth_(b,['senior','admin']);
    const hit=findRow_('Cheques',b.id);
    if(!hit) throw new Error('چک یافت نشد.');
    const c=hit.obj;
    // `action` is the API route after Android routing; `review_action` is the user's decision.
    const action=String(b.review_action||b.decision||'');
    const currentStatus=String(c.status||'pending');
    if(['receive','favor','reject'].indexOf(action)<0) throw new Error('نوع عملیات چک نامعتبر است. لطفاً برنامه را به‌روزرسانی کنید.');

    // Idempotency: never create a second tuition payment for an already decided cheque.
    if(currentStatus==='approved' || currentStatus==='rejected' || currentStatus==='bounced' || currentStatus==='paid') {
      return {success:true,status:currentStatus,already_processed:true,
        received_confirmed:String(c.received_confirmed)==='true',
        in_favor_confirmed:String(c.in_favor_confirmed)==='true'};
    }

    let received=String(c.received_confirmed)==='true';
    let favor=String(c.in_favor_confirmed)==='true';
    if(action==='receive') received=true;
    else if(action==='favor') favor=true;
    else if(action==='reject') {
      updateRow_('Cheques',hit.row,[c.id,c.date,c.student_id,c.school_id,c.amount,c.sayad_id,c.due_date,c.description,c.created_by,c.created_at,c.payment_method,received,favor,'rejected',c.approved_at,u.id,c.bank_reconciled,c.bank_status,c.bank_date]);
      SpreadsheetApp.flush();
      addSystemMessage_('❌ چک صیادی '+c.sayad_id+' رد شد و به‌عنوان پرداخت شهریه ثبت نشد.',c.school_id);
      SpreadsheetApp.flush();
      return {success:true,status:'rejected',received_confirmed:received,in_favor_confirmed:favor};
    }

    const status=(received&&favor)?'approved':'pending';
    if(status==='approved'){activeSchool_(c.school_id);activeStudentForSchool_(c.student_id,c.school_id);}
    updateRow_('Cheques',hit.row,[c.id,c.date,c.student_id,c.school_id,c.amount,c.sayad_id,c.due_date,c.description,c.created_by,c.created_at,c.payment_method,received,favor,status,status==='approved'?now_():c.approved_at,status==='approved'?u.id:c.approved_by,c.bank_reconciled,c.bank_status,c.bank_date]);

    if(status==='approved') {
      // Final approval creates one student payment and one matching ledger transaction.
      // The script lock plus status guard above prevents duplicate records on repeated taps.
      const tid=nextId_('Tuition');
      const description='پرداخت با چک صیادی - '+c.sayad_id;
      const txid=nextId_('Transactions');
      try{
        appendFinancialPair_('Tuition',[tid,c.date,c.student_id,c.school_id,'payment',c.amount,description,c.sayad_id,c.image_url||'',c.created_by,c.created_at,false,true,'چک'],
          [txid,c.date,c.school_id,'payment',c.amount,description,c.sayad_id,c.image_url||'',c.created_by,c.created_at,false,true,tid,'چک']);
      }catch(error){
        updateRow_('Cheques',hit.row,[c.id,c.date,c.student_id,c.school_id,c.amount,c.sayad_id,c.due_date,c.description,c.created_by,c.created_at,c.payment_method,c.received_confirmed,c.in_favor_confirmed,'pending',c.approved_at,c.approved_by,c.bank_reconciled,c.bank_status,c.bank_date]);
        throw error;
      }
      patchRow_('Cheques',hit.row,{tuition_id:String(tid),transaction_id:String(txid)});
      SpreadsheetApp.flush();
      addSystemMessage_('✅ چک صیادی '+c.sayad_id+' تأیید شد و پرداخت آن در ریز گردش دانش‌آموز ثبت گردید.',c.school_id);
      return {success:true,status:'approved',received_confirmed:true,in_favor_confirmed:true,tuition_id:tid,transaction_id:txid};
    }
    SpreadsheetApp.flush();
    return {success:true,status:'pending',received_confirmed:received,in_favor_confirmed:favor,message:'تأیید اول ثبت شد؛ برای نهایی‌شدن، تأیید دیگر نیز لازم است.'};
  } finally {
    lock.releaseLock();
  }
}

/* ---------- CHEQUE COLLECTION: on-account -> cleared/not cleared -> bank deposit -> reconcile ---------- */
function chequeLedger_(c){
  let ledger=null;
  if(String(c.tuition_id||'')!=='') ledger=rows_('Transactions').find(z=>String(z.obj.source_id)===String(c.tuition_id)&&['payment','debt'].indexOf(String(z.obj.kind))>=0&&String(z.obj.kind)==='payment')||null;
  if(!ledger&&String(c.sayad_id||'')!=='') ledger=rows_('Transactions').find(z=>String(z.obj.kind)==='payment'&&String(z.obj.payment_source)==='چک'&&String(z.obj.tracking_code)===String(c.sayad_id)&&String(z.obj.school_id)===String(c.school_id)&&Number(z.obj.amount)===Number(c.amount))||null;
  const tuition=ledger?findRow_('Tuition',ledger.obj.source_id):null;
  return {ledger:ledger,tuition:tuition};
}
function chequeCollection_(b){
  const lock=writeLock_();
  lock.waitLock(30000);
  try{
    const u=auth_(b,['senior','admin']);
    const hit=findRow_('Cheques',b.id); if(!hit) throw new Error('چک یافت نشد.');
    const c=hit.obj;
    const step=String(b.step||'');
    const status=String(c.status||'pending');
    const cs=String(c.collection_status||'');
    if(['on_account','undo_on_account','cleared','not_cleared'].indexOf(step)<0) throw new Error('عملیات نامعتبر است. لطفاً برنامه را به‌روزرسانی کنید.');
    if(String(c.cheque_type)==='guarantee'||['guarantee','staff_guarantee'].indexOf(String(c.cheque_purpose))>=0) throw new Error('چک ضمانتی سرحساب و وصول نمی‌شود.');
    const today=todayIso_();
    if(step==='on_account'){
      if(status!=='approved'||cs!=='') return {success:true,already_processed:true,status:status,collection_status:cs};
      const acc=findRow_('BankAccounts',b.bank_account_id);
      if(!acc||String(acc.obj.is_active)==='false') throw new Error('حساب بانکی انتخاب‌شده تعریف نشده یا غیرفعال است.');
      const d=String(b.date||'').trim()?date_(b.date):today;
      patchRow_('Cheques',hit.row,{collection_status:'on_account',on_account_date:d,on_account_by:u.id,deposit_bank_account_id:String(acc.obj.id)});
      return {success:true,status:'approved',collection_status:'on_account',on_account_date:d,deposit_bank_account_id:String(acc.obj.id)};
    }
    if(step==='undo_on_account'){
      if(status!=='approved'||cs!=='on_account') throw new Error('فقط چکِ «سرحساب‌شده» که هنوز وصول/عدم وصول نشده قابل بازگشت است.');
      patchRow_('Cheques',hit.row,{collection_status:'',on_account_date:'',on_account_by:'',deposit_bank_account_id:''});
      return {success:true,status:'approved',collection_status:''};
    }
    // cleared / not_cleared
    if(cs==='cleared'||cs==='not_cleared') return {success:true,already_processed:true,status:status,collection_status:cs};
    if(status!=='approved'||cs!=='on_account') throw new Error('ابتدا چک باید تأیید و «سرحساب» شود.');
    if(String(c.due_date||'')>today) throw new Error('سررسید این چک ('+c.due_date+') هنوز نرسیده است؛ وصول یا عدم وصول بعد از سررسید قابل تأیید است.');
    const d=String(b.date||'').trim()?date_(b.date):today;
    if(step==='cleared'){
      patchRow_('Cheques',hit.row,{status:'paid',collection_status:'cleared',cleared_date:d,cleared_by:u.id});
      addSystemMessage_('✅ چک '+(c.sayad_id||c.cheque_number||c.id)+' به مبلغ '+c.amount+' وصول شد و به حساب بانک واریز گردید؛ منتظر تطبیق با صورتحساب بانک است.',c.school_id);
      return {success:true,status:'paid',collection_status:'cleared',cleared_date:d};
    }
    const l=chequeLedger_(c);
    if(l.tuition) voidRecord_('Tuition',l.tuition.row);
    if(l.ledger){
      const t=l.ledger.obj;
      updateRow_('Transactions',l.ledger.row,[t.id,t.date,t.school_id,t.kind,t.amount,t.description,t.tracking_code,t.image_url,t.created_by,t.created_at,false,t.approved,t.source_id,t.payment_source]);
      voidRecord_('Transactions',l.ledger.row);
    }
    patchRow_('Cheques',hit.row,{status:'bounced',collection_status:'not_cleared',cleared_date:d,cleared_by:u.id,bank_status:'bounced'});
    addSystemMessage_('⚠️ چک '+(c.sayad_id||c.cheque_number||c.id)+' وصول نشد؛ پرداخت شهریه آن از دفتر دانش‌آموز برگشت خورد. مدیر مدرسه و کاربر ارشد باید پیگیری کنند.',c.school_id);
    return {success:true,status:'bounced',collection_status:'not_cleared',ledger_reversed:!!(l.ledger||l.tuition)};
  } finally {
    lock.releaseLock();
  }
}
function addSystemMessage_(msg,schoolId){ const id='SYS-'+Utilities.getUuid(); sheet_('Messages').appendRow([id,msg,'system',now_(),true,String(schoolId||''),'manager,senior,admin']); }
function todayIso_(){ return Utilities.formatDate(new Date(),Session.getScriptTimeZone()||'Asia/Tehran','yyyy-MM-dd'); }
function daysBetween_(a,b){ try{return Math.round((new Date(b+'T00:00:00').getTime()-new Date(a+'T00:00:00').getTime())/86400000);}catch(e){return 99999;} }


/* ---------- SYNC PAYLOAD (shared by GET and POST) ---------- */
function syncPayload_(b){
  const u=auth_(b);
  // Run self-healing structure setup before enabling the read cache; setup may write rows.
  ensureCoreData_();
  syncRowsCache_ = Object.create(null);
  syncRowsCacheEnabled_ = true;
  try {
    const managerData=isSenior_(u)?((managers_(b)||{}).data||[]):[];
    const bankData=(bank_(b)||{}).data||[];
    const payload={
      success:true,
      backend_version:'2.25.13',
      students:(students_(b)||{}).data||[],
      schools:(schools_(b)||{}).data||[],
      staff:(staff_(b)||{}).data||[],
      tuition:(tuition_(b)||{}).data||[],
      expenses:(expenses_(b)||{}).data||[],
      // ALL cheques (every status), scoped by role. The old `cheques_` was senior-only and
      // pending-only, which made the whole sync fail for school managers.
      cheques:(chequesAll_(b)||{}).data||[],
      categories:(categories_(b)||{}).data||[],
      managers:managerData,
      bank:bankData,
      transactions:(transactions_(b)||{}).data||[],
      messages:(messages_(b)||{}).data||[],
      staffWorkLogs:(staffWorkLogs_(b)||{}).data||[],
      payroll:(payroll_(b)||{}).data||[],
      bankAccounts:isSenior_(u)?((bankAccounts_(b)||{}).data||[]):[],
      activityLogs:isSenior_(u)?((activityLogs_(Object.assign({},b,{all:true}))||{}).data||[]):[],
      smsLogs:(smsLogs_(b)||{}).data||[],
      claimSettlements:(claimSettlements_(b)||{}).data||[]
    };
    if(!(b&&b.omit_dup_bank)) payload.bankTransactions=bankData;
    return payload;
  } finally {
    syncRowsCacheEnabled_ = false;
    syncRowsCache_ = Object.create(null);
  }
}

/* ---------- CHEQUES (all types, all statuses) ---------- */
function chequesAll_(b){
  const u=auth_(b);
  const schools={}; rows_('Schools').forEach(x=>schools[String(x.obj.id)]=x.obj.name);
  const students={}; rows_('Students').forEach(x=>students[String(x.obj.id)]=x.obj);
  let data=rows_('Cheques').map(x=>Object.assign({},x.obj));
  if(!isSenior_(u)) data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  data=data.map(x=>{const s=students[String(x.student_id)]||{};x.school_name=schools[String(x.school_id)]||'';x.student_name=s.name||x.issuer_name||'صادرکننده نامشخص';x.student_grade=s.grade||'';x.attachment_url=x.image_url||'';return x;});
  return {success:true,data:data};
}

function chequeAdd_(b){
  const u=auth_(b);
  const senior=isSenior_(u);
  const schoolId=senior?String(b.school_id||u.school_id||''):String(b.school_id||(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:''));
  const studentId=String(b.student_id||'').trim() && Number(b.student_id)>0 ? String(b.student_id).trim() : '';
  if(!schoolId) throw new Error('مدرسه مربوط به چک الزامی است.');
  activeSchool_(schoolId);
  if(studentId) activeStudentForSchool_(studentId,schoolId);
  else if(!String(b.issuer_name||'').trim()) throw new Error('نام صادرکننده چک الزامی است.');
  const amount=amount_(b.amount);
  const type=String(b.cheque_type||'sayad');
  if(['sayad','non_sayad','gharzolhasane','guarantee'].indexOf(type)<0) throw new Error('نوع چک نامعتبر است.');
  const sayad=digits_(b.sayad_id||'');
  if(type==='sayad' && !/^\d{16}$/.test(sayad)) throw new Error('شناسه صیاد چک باید دقیقاً ۱۶ رقمی باشد.');
  if(sayad && !/^\d{16}$/.test(sayad)) throw new Error('شناسه صیاد چک باید دقیقاً ۱۶ رقمی باشد.');
  if(sayad && rows_('Cheques').some(x=>String(x.obj.sayad_id)===sayad)) throw new Error('این شناسه صیادی قبلاً ثبت شده است.');
  const issue=date_(b.date||b.issue_date), due=date_(b.due_date);
  const inFavor=truthy_(b.in_favor_school)||truthy_(b.in_favor_confirmed);
  // Policy kept from the original design: a cheque only reduces student debt after BOTH
  // confirmations. Only a senior user can register it already confirmed.
  const received=senior;
  const favor=senior&&inFavor;
  const approvedNow=received&&favor;
  const id=nextId_('Cheques');
  const image=saveAttachmentIfAny_(b,'cheque',id,u.id);
  const row={id:id,date:issue,student_id:studentId,school_id:schoolId,amount:amount,sayad_id:sayad,due_date:due,description:String(b.description||b.note||''),created_by:u.id,created_at:now_(),payment_method:'چک',received_confirmed:received,in_favor_confirmed:favor,status:approvedNow?'approved':'pending',approved_at:approvedNow?now_():'',approved_by:approvedNow?u.id:'',bank_reconciled:false,bank_status:'',bank_date:'',image_url:image.url||'',bank_name:String(b.bank_name||''),cheque_type:type,cheque_number:String(b.cheque_number||''),issuer_name:String(b.issuer_name||''),cheque_purpose:String(b.cheque_purpose||'')};
  appendObj_('Cheques',row);
  let tuitionId='',txId='';
  if(approvedNow && studentId){
    tuitionId=nextId_('Tuition');txId=nextId_('Transactions');
    const description='پرداخت با چک - '+(sayad||String(b.cheque_number||id));
    appendFinancialPair_('Tuition',[tuitionId,issue,String(b.student_id),schoolId,'payment',amount,description,sayad,image.url||'',u.id,now_(),false,true,'چک','approved','','','','','','',''],
      [txId,issue,schoolId,'payment',amount,description,sayad,image.url||'',u.id,now_(),false,true,tuitionId,'چک','approved','','','','']);
  }
  if(tuitionId){ const ch=findRow_('Cheques',id); if(ch) patchRow_('Cheques',ch.row,{tuition_id:String(tuitionId),transaction_id:String(txId)}); }
  SpreadsheetApp.flush();
  return {success:true,id:id,status:row.status,image_url:image.url||'',tuition_id:tuitionId,transaction_id:txId};
}

function chequeUpdate_(b){
  const lock=writeLock_();
  lock.waitLock(30000);
  try{
    const u=auth_(b);
    const hit=findRow_('Cheques',b.id); if(!hit) throw new Error('چک یافت نشد.');
    const c=hit.obj;
    if(!isSenior_(u)&&!userCanAccessSchool_(u,c.school_id)) throw new Error('دسترسی مجاز نیست.');
    if(!isSenior_(u)&&String(c.created_by)!==String(u.id)) throw new Error('فقط ثبت‌کننده یا مدیر ارشد می‌تواند چک را ویرایش کند.');
    const status=String(c.status||'pending'), cs=String(c.collection_status||'');
    if(['paid','bounced','returned'].indexOf(status)>=0||['cleared','not_cleared','returned'].indexOf(cs)>=0)
      throw new Error('چکِ وصول‌شده، برگشتی یا عودت‌داده‌شده قابل ویرایش نیست.');
    if(String(c.bank_reconciled)==='true') throw new Error('این چک با صورتحساب بانک تطبیق شده و قابل ویرایش نیست.');
    const patch={};
    ['bank_name','cheque_number','issuer_name','cheque_purpose'].forEach(k=>{ if(b[k]!==undefined) patch[k]=String(b[k]===null?'':b[k]); });
    if(b.note!==undefined||b.description!==undefined) patch.description=String(b.description!==undefined?b.description:b.note);
    if(b.due_date!==undefined&&String(b.due_date)!=='') patch.due_date=date_(b.due_date);
    let newImage='';
    if(b.base64){ const img=saveAttachmentIfAny_(b,'cheque',c.id,u.id); if(img&&img.url){ patch.image_url=img.url; newImage=img.url; } }
    if(b.issue_date!==undefined&&String(b.issue_date)!=='') patch.date=date_(b.issue_date);
    if(b.cheque_type!==undefined&&['sayad','non_sayad','gharzolhasane','guarantee'].indexOf(String(b.cheque_type))>=0) patch.cheque_type=String(b.cheque_type);
    if(b.amount!==undefined){ const a=amount_(b.amount); if(!(a>0)) throw new Error('مبلغ نامعتبر است.'); patch.amount=a; }
    if(b.sayad_id!==undefined){
      const sy=digits_(b.sayad_id);
      if(sy&&!/^\d{16}$/.test(sy)) throw new Error('شناسه صیاد چک باید دقیقاً ۱۶ رقمی باشد.');
      if(sy&&rows_('Cheques').some(x=>String(x.obj.sayad_id)===sy&&String(x.obj.id)!==String(c.id))) throw new Error('این شناسه صیادی قبلاً ثبت شده است.');
      patch.sayad_id=sy;
    }
    // A cheque that was already approved had produced a student payment: take it back, it is created again on re-approval.
    let reversed=false;
    if(status==='approved'){
      const l=chequeLedger_(c);
      if(l.ledger&&String(l.ledger.obj.reconciled)==='true') throw new Error('پرداخت مربوط به این چک با بانک تطبیق شده و قابل ویرایش نیست.');
      if(l.tuition) voidRecord_('Tuition',l.tuition.row);
      if(l.ledger) voidRecord_('Transactions',l.ledger.row);
      reversed=!!(l.tuition||l.ledger);
      patch.tuition_id=''; patch.transaction_id='';
    }
    Object.assign(patch,{status:'pending',received_confirmed:false,in_favor_confirmed:false,approved_at:'',approved_by:'',collection_status:'',on_account_date:'',on_account_by:'',deposit_bank_account_id:''});
    patchRow_('Cheques',hit.row,patch);
    SpreadsheetApp.flush();
    return {success:true,status:'pending',requeued:true,ledger_reversed:reversed,image_url:newImage};
  } finally { lock.releaseLock(); }
}
/** عودت چک به صاحبش (فقط مدیر ارشد): چک از چرخه‌ی وصول خارج می‌شود؛ اگر پرداخت شهریه‌ی آن در دفتر بود برگشت می‌خورد. */
function chequeReturn_(b){
  const lock=writeLock_();
  lock.waitLock(30000);
  try{
    const u=auth_(b,['senior','admin']);
    const hit=findRow_('Cheques',b.id); if(!hit) throw new Error('چک یافت نشد.');
    const c=hit.obj;
    const status=String(c.status||'pending'), cs=String(c.collection_status||'');
    if(status==='returned'||cs==='returned') return {success:true,already_processed:true,status:'returned',collection_status:'returned'};
    if(status==='paid'||cs==='cleared') throw new Error('چک وصول‌شده و واریز‌شده به بانک قابل عودت نیست.');
    if(String(c.bank_reconciled)==='true') throw new Error('این چک با صورتحساب بانک تطبیق شده و قابل عودت نیست.');
    const d=String(b.date||'').trim()?date_(b.date):todayIso_();
    const reason=String(b.reason||b.note||'').trim().slice(0,300);
    let reversed=false;
    if(status==='approved'){
      const l=chequeLedger_(c);
      if(l.ledger&&String(l.ledger.obj.reconciled)==='true') throw new Error('پرداخت مربوط به این چک با بانک تطبیق شده است.');
      if(l.tuition) voidRecord_('Tuition',l.tuition.row);
      if(l.ledger) voidRecord_('Transactions',l.ledger.row);
      reversed=!!(l.tuition||l.ledger);
    }
    patchRow_('Cheques',hit.row,{status:'returned',collection_status:'returned',return_date:d,returned_by:u.id,return_reason:reason,return_reversed:reversed});
    SpreadsheetApp.flush();
    addSystemMessage_('↩️ چک '+(c.sayad_id||c.cheque_number||c.id)+' به مبلغ '+c.amount+' به صاحبش عودت داده شد'+(reason?' ('+reason+')':'')+(reversed?'؛ پرداخت شهریه‌ی آن از دفتر دانش‌آموز برگشت خورد.':'.'),c.school_id);
    return {success:true,status:'returned',collection_status:'returned',return_date:d,return_reversed:reversed};
  } finally { lock.releaseLock(); }
}
function chequeDelete_(b){
  const u=auth_(b);
  const hit=findRow_('Cheques',b.id); if(!hit) throw new Error('چک یافت نشد.');
  const c=hit.obj;
  if(!isSenior_(u)&&(!userCanAccessSchool_(u,c.school_id)||String(c.created_by)!==String(u.id))) throw new Error('دسترسی مجاز نیست.');
  if(String(c.status)==='approved'||String(c.status)==='paid') throw new Error('چک تأییدشده که پرداخت آن ثبت شده قابل حذف نیست.');
  voidRecord_('Cheques',hit.row);
  return {success:true};
}

/* ---------- STAFF WORK LOGS ---------- */
function staffWorkLogs_(b){
  const u=auth_(b);
  let data=rows_('StaffWorkLogs').map(x=>x.obj).filter(x=>String(x.active)!=='false');
  if(!isSenior_(u)) data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  data=data.map(x=>{
    ['id','staff_id','school_id'].forEach(k=>x[k]=Number(x[k]));
    ['work_hours','overtime_hours','sessions_count','absent_hours','leave_paid_hours','leave_unpaid_hours','seniority_monthly_amount'].forEach(k=>x[k]=Number(x[k]||0));
    return x;
  });
  return {success:true,data:data};
}
function staffWorkLogAdd_(b){
  const u=auth_(b);
  const staff=findRow_('Staff',b.staff_id); if(!staff) throw new Error('پرسنل یافت نشد.');
  const staffSchools=staffSchoolIds_(staff.obj);
  const reqSchoolId=String(b.school_id||'').trim();
  const schoolId=reqSchoolId||(staffSchools[0]||String(staff.obj.school_id||''));
  if(!isSenior_(u) && !truthy_(staff.obj.is_all_schools) && staffSchools.indexOf(schoolId)<0) throw new Error('این پرسنل به مدرسه انتخابی متصل نیست.');
  if(!isSenior_(u)&&!userCanAccessSchool_(u,schoolId)) throw new Error('دسترسی به این مدرسه مجاز نیست.');
  const month=String(b.month_name||'').trim(); if(!month) throw new Error('ماه کارکرد الزامی است.');
  const num=(k)=>{const n=Number(b[k]||0); if(!isFinite(n)||n<0) throw new Error('مقدار '+k+' نامعتبر است.'); return n;};
  const values={
    staff_id:String(staff.obj.id),staff_name:String(staff.obj.name||''),school_id:schoolId,
    school_name:schoolName_(schoolId),month_name:month,work_hours:num('work_hours'),
    overtime_hours:num('overtime_hours'),sessions_count:num('sessions_count'),absent_hours:num('absent_hours'),
    leave_paid_hours:num('leave_paid_hours'),leave_unpaid_hours:num('leave_unpaid_hours'),
    seniority_monthly_amount:num('seniority_monthly_amount'),
    recorded_by:String(b.recorded_by||u.name||''),date:String(b.date||''),notes:String(b.notes||''),active:true
  };
  // Keep one monthly record per employee, school and month; subsequent confirmations update it.
  const existing=rows_('StaffWorkLogs').find(x =>
    String(x.obj.active)!=='false' &&
    String(x.obj.staff_id)===String(staff.obj.id) &&
    String(x.obj.school_id)===String(schoolId) &&
    String(x.obj.month_name)===month
  );
  if(existing){
    patchRow_('StaffWorkLogs',existing.row,values);
    return {success:true,id:Number(existing.obj.id),updated:true};
  }
  const id=nextId_('StaffWorkLogs');
  appendObj_('StaffWorkLogs',{id:id,...values,created_at:now_()});
  return {success:true,id:id,updated:false};
}
function staffWorkLogDelete_(b){
  const u=auth_(b);
  const hit=findRow_('StaffWorkLogs',b.id); if(!hit) throw new Error('کارکرد یافت نشد.');
  if(!isSenior_(u)&&!userCanAccessSchool_(u,hit.obj.school_id)) throw new Error('دسترسی مجاز نیست.');
  patchRow_('StaffWorkLogs',hit.row,{active:false});
  return {success:true};
}

/* ---------- PAYROLL PAYMENTS ---------- */
function payroll_(b){
  const u=auth_(b);
  let data=rows_('PayrollPayments').map(x=>x.obj).filter(x=>String(x.active)!=='false');
  if(!isSenior_(u)) data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  data=data.map(x=>{
    ['id','staff_id','school_id'].forEach(k=>x[k]=Number(x[k]));
    ['gross_amount','insurance_deduction','net_paid_amount'].forEach(k=>x[k]=Number(x[k]||0));
    x.attachment_url=x.image_url||'';
    return x;
  });
  return {success:true,data:data};
}
function payrollAdd_(b){
  const u=auth_(b);
  const staff=findRow_('Staff',b.staff_id); if(!staff) throw new Error('پرسنل یافت نشد.');
  const staffSchools=staffSchoolIds_(staff.obj);
  const reqSchoolId=String(b.school_id||'').trim();
  const schoolId=reqSchoolId||(staffSchools[0]||String(staff.obj.school_id||''));
  if(!isSenior_(u) && !truthy_(staff.obj.is_all_schools) && staffSchools.indexOf(schoolId)<0) throw new Error('این پرسنل به مدرسه انتخابی متصل نیست.');
  if(!isSenior_(u)&&!userCanAccessSchool_(u,schoolId)) throw new Error('دسترسی به این مدرسه مجاز نیست.');
  const type=String(b.payment_type||'salary');
  if(['salary','insurance','bonus','advance'].indexOf(type)<0) throw new Error('نوع پرداخت نامعتبر است.');
  const net=Number(b.net_paid_amount||0), gross=Number(b.gross_amount||0), ins=Number(b.insurance_deduction||0);
  if(!isFinite(net)||net<=0||!isFinite(gross)||gross<0||!isFinite(ins)||ins<0) throw new Error('مبالغ پرداخت نامعتبر است.');
  const id=nextId_('PayrollPayments');
  const image=saveAttachmentIfAny_(b,'payroll',id,u.id);
  appendObj_('PayrollPayments',{id:id,staff_id:String(staff.obj.id),staff_name:String(staff.obj.name||''),school_id:schoolId,school_name:schoolName_(schoolId),month_name:String(b.month_name||''),payment_type:type,gross_amount:gross,insurance_deduction:ins,net_paid_amount:net,payment_date:String(b.payment_date||''),tracking_code:String(b.tracking_code||''),source:String(b.source||'bank'),image_url:image.url||'',notes:String(b.notes||''),created_at:now_(),active:true,created_by:u.id});
  return {success:true,id:id,image_url:image.url||''};
}
function payrollDelete_(b){
  const u=auth_(b);
  const hit=findRow_('PayrollPayments',b.id); if(!hit) throw new Error('پرداخت یافت نشد.');
  if(!isSenior_(u)&&!userCanAccessSchool_(u,hit.obj.school_id)) throw new Error('دسترسی مجاز نیست.');
  // Insurance: the school-level expense (one row per list and school, tracking "<list>-S<school>") is shared by
  // every staff row of that list. It is voided only when the last active row of that list in that school goes.
  const insExp=String(hit.obj.payment_type)==='insurance'?insuranceExpenseRowsFor_(hit.obj,b.id):[];
  if(insExp.some(x=>truthy_(x.obj.reconciled))) throw new Error('هزینهٔ بیمهٔ این لیست با صورتحساب بانک تطبیق شده است؛ ابتدا تطبیق بانکی را لغو کنید.');
  patchRow_('PayrollPayments',hit.row,{active:false});
  if(insExp.length && !insuranceListStillUsed_(hit.obj,b.id)){
    insExp.forEach(x=>{ voidRecord_('Expenses',x.row); softDeleteTransaction_(x.obj.id,'expense',true); });
  }
  return {success:true};
}
function insuranceExpenseRowsFor_(p,excludeId){
  const track=String(p.tracking_code||'').trim(), sid=String(p.school_id||'').trim();
  if(!track||!sid) return [];
  const expTrack=track+'-S'+sid;
  return rows_('Expenses').filter(x=>String(x.obj.tracking_code||'').trim()===expTrack&&String(x.obj.category||'')==='بیمه کارکنان'&&!truthy_(x.obj.voided));
}
function insuranceListStillUsed_(p,excludeId){
  const track=String(p.tracking_code||'').trim(), sid=String(p.school_id||'').trim();
  return rows_('PayrollPayments').some(x=>String(x.obj.id)!==String(excludeId)&&String(x.obj.payment_type)==='insurance'&&String(x.obj.tracking_code||'').trim()===track&&String(x.obj.school_id||'').trim()===sid&&truthy_(x.obj.active));
}

/* ---------- BANK ACCOUNTS (definitions) ---------- */
// Cheap change detector for the app: the spreadsheet's last-modified time. When it did not move the
// phone skips the full download (the 60-second auto sync used to hit every table every minute).
function syncStamp_(b){
  auth_(b);
  const ss=getActiveSs_();
  return {success:true,stamp:ss?String(ss.getLastUpdated().getTime())+'|'+staffRev_():''};
}
/* ---------- BACKGROUND ALERTS (Android notifications while the app is closed) ----------
 * A phone registers once (with its normal login session) and gets a long-lived, read-only "alert token".
 * A background job on the phone then asks `alerts_summary` every ~15 minutes and shows a notification
 * for items it has not shown yet. The alert token can only read this short summary, never other data. */
const ALERT_TOKEN_DAYS_=45;
function alertsRegister_(b){
  const u=auth_(b);
  const l=LockService.getScriptLock(); l.waitLock(10000);
  try{
    const props=PropertiesService.getScriptProperties();
    const token='alt-'+Utilities.getUuid()+Utilities.getUuid().replace(/-/g,'');
    props.setProperty('alt_'+token,JSON.stringify({uid:String(u.id),exp:Date.now()+ALERT_TOKEN_DAYS_*86400000}));
    const listKey='altu_'+u.id; let list=[];
    try{list=JSON.parse(props.getProperty(listKey)||'[]');}catch(_){list=[];}
    list.push(token);
    while(list.length>3) props.deleteProperty('alt_'+list.shift());
    props.setProperty(listKey,JSON.stringify(list));
    return {success:true,alert_token:token,expires_days:ALERT_TOKEN_DAYS_};
  } finally { l.releaseLock(); }
}
function alertsUnregister_(b){
  const t=String(b.alert_token||'');
  if(t) PropertiesService.getScriptProperties().deleteProperty('alt_'+t);
  return {success:true};
}

function alertAuth_(b){
  const t=String(b.alert_token||'');
  if(!t || t.indexOf('alt-')!==0) throw new Error('توکن اعلان معتبر نیست.');
  const raw=PropertiesService.getScriptProperties().getProperty('alt_'+t);
  if(!raw) throw new Error('توکن اعلان منقضی شده است؛ دوباره وارد برنامه شوید.');
  let rec; try{rec=JSON.parse(raw);}catch(_){throw new Error('توکن اعلان منقضی شده است؛ دوباره وارد برنامه شوید.');}
  if(Number(rec.exp)<=Date.now()) throw new Error('توکن اعلان منقضی شده است؛ دوباره وارد برنامه شوید.');
  const hit=findRow_('Managers',rec.uid);
  if(!hit || String(hit.obj.active).toLowerCase()==='false') throw new Error('حساب کاربری غیرفعال است.');
  const u=hit.obj;
  u.role=String(u.role)==='admin'?'senior':String(u.role);
  return u;
}
function alertsSummary_(b){
  const u=alertAuth_(b);
  const today=todayIso_();
  const senior=(u.role==='senior');
  const items=[];
  const add=(key,label,text)=>items.push({key:key,label:label,text:text||''});
  [['Tuition','T'],['Expenses','E'],['Transactions','L']].forEach(p=>{
    rows_(p[0]).forEach(x=>{
      const o=x.obj;
      if(p[0]==='Transactions' && String(o.source_id||'')!=='') return; // mirror of a tuition/expense row
      if(String(o.kind||'')==='شهریه_بدهی') return;
      const st=String(o.review_status||'');
      if(senior){
        if(st==='pending') add('tx:'+p[1]+o.id,'تراکنش در انتظار تأیید');
        else if(st==='delete_pending') add('del:'+p[1]+o.id,'درخواست حذف تراکنش');
      } else if(st==='rejected'){
        const by=String(o.created_by||'');
        const mine=by!==''?(by===String(u.id)):userCanAccessSchool_(u,o.school_id);
        if(mine) add('rej:'+p[1]+o.id,'تراکنش ردشده',String(o.rejection_reason||''));
      }
    });
  });
  if(!senior){
    try{
      bankActionableRows_().filter(r=>r.manager_ids.indexOf(String(u.id))>=0).slice(0,60).forEach(r=>{
        add('bank:'+r.id,r.kind==='petty'?'برداشت ثبت‌نشده کارت تن‌خواه':'تراکنش بانکی ثبت‌نشده',r.date+' — '+r.amount+' ریال');
      });
    }catch(_){}
  }
  if(senior){
    rows_('Cheques').forEach(x=>{
      const c=x.obj, st=String(c.status);
      if(st==='pending'){ add('chq:'+c.id+':p','چک در انتظار تأیید'); return; }
      if(st!=='approved') return;
      if(String(c.cheque_type)==='guarantee'||String(c.cheque_purpose)==='guarantee'||String(c.cheque_purpose)==='staff_guarantee') return;
      const due=String(c.due_date||'');
      if(!due || due>today) return;
      const cs=String(c.collection_status||'');
      if(cs==='on_account') add('chq:'+c.id+':d','چک سررسیدشده در انتظار تأیید وصول');
      else if(cs==='') add('chq:'+c.id+':n','چک سررسیدشده و سرحساب‌نشده');
    });
  }
  try{
    const gToJ=function(gy,gm,gd){
      const gdm=[0,31,59,90,120,151,181,212,243,273,304,334];
      const gy2=gm>2?(gy+1):gy;
      let days=355666+(365*gy)+Math.floor((gy2+3)/4)-Math.floor((gy2+99)/100)+Math.floor((gy2+399)/400)+gd+gdm[gm-1];
      let jy=-1595+(33*Math.floor(days/12053)); days%=12053;
      jy+=4*Math.floor(days/1461); days%=1461;
      if(days>365){ jy+=Math.floor((days-1)/365); days=(days-1)%365; }
      const jm=(days<186)?(1+Math.floor(days/31)):(7+Math.floor((days-186)/30));
      const jd=1+((days<186)?(days%31):((days-186)%30));
      return [jy,jm,jd];
    };
    const parts=today.split('-').map(Number);
    if(parts.length===3 && parts[0]>1900){
      const base=new Date(Date.UTC(parts[0],parts[1]-1,parts[2],12,0,0));
      const todayJ=gToJ(parts[0],parts[1],parts[2]);
      const mmddOffsets={};
      for(let off=0;off<=7;off++){
        const d=new Date(base.getTime()+off*86400000);
        const jp=gToJ(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate());
        const key=('0'+jp[1]).slice(-2)+('0'+jp[2]).slice(-2);
        mmddOffsets[key]={off:off,jy:jp[0]};
      }
      rows_('Staff').forEach(x=>{
        const s=x.obj;
        if(String(s.active).toLowerCase()==='false') return;
        if(!userCanAccessStaff_(u,s)) return;
        const rawB=String(s.birth_date||'').trim();
        if(!rawB) return;
        const bDigits=digits_(rawB);
        let mmdd='';
        if(/^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}$/.test(rawB.replace(/[۰-۹٠-٩]/g,c=>{const fa='۰۱۲۳۴۵۶۷۸۹'.indexOf(c);return fa>=0?String(fa):String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));}))){
          const segs=rawB.replace(/[۰-۹٠-٩]/g,c=>{const fa='۰۱۲۳۴۵۶۷۸۹'.indexOf(c);return fa>=0?String(fa):String('٠١٢٣٤٥٦٧٨٩'.indexOf(c));}).split(/[-\/]/).map(Number);
          if(segs[0]>=1900 && segs[0]<=2100){
            const jp=gToJ(segs[0],segs[1],segs[2]);
            mmdd=('0'+jp[1]).slice(-2)+('0'+jp[2]).slice(-2);
          } else if(segs[1]>=1 && segs[1]<=12 && segs[2]>=1 && segs[2]<=31){
            mmdd=('0'+segs[1]).slice(-2)+('0'+segs[2]).slice(-2);
          }
        } else if(bDigits.length===8){
          const yr=Number(bDigits.slice(0,4));
          if(yr>=1900 && yr<=2100){
            const jp=gToJ(yr,Number(bDigits.slice(4,6)),Number(bDigits.slice(6,8)));
            mmdd=('0'+jp[1]).slice(-2)+('0'+jp[2]).slice(-2);
          } else {
            mmdd=bDigits.slice(4,8);
          }
        }
        const hit=mmdd?mmddOffsets[mmdd]:null;
        if(!hit) return;
        const roleInfo=s.role_title?(' · '+String(s.role_title)):'';
        if(hit.off===0) add('bday0:'+s.id+':'+todayJ[0],'تولد امروز همکار',String(s.name||'')+roleInfo);
        else add('bday7:'+s.id+':'+hit.jy,'تولد نزدیک همکار',String(s.name||'')+' ('+hit.off+' روز دیگر)'+roleInfo);
      });
    }
  }catch(_){}
  return {success:true,senior:senior,items:items.slice(0,300)};
}

function bankAccounts_(b){
  auth_(b,['senior','admin']);
  const data=rows_('BankAccounts').map(x=>x.obj).filter(x=>String(x.is_active)!=='false').map(x=>{
    x.id=Number(x.id);
    const raw=String(x.school_ids||'').trim()||String(x.school_id||'');
    const seen={};
    x.school_ids=raw.split(/[,،;؛\s]+/).map(v=>Number(String(v||'').trim())).filter(v=>Number.isFinite(v)&&v>0).filter(v=>{if(seen[v])return false;seen[v]=true;return true;});
    if(!x.school_ids.length&&Number(x.school_id)>0)x.school_ids=[Number(x.school_id)];
    x.school_id=Number(x.school_ids[0]||x.school_id||0);
    x.school_name=x.school_ids.map(schoolName_).filter(Boolean).join('، ')||String(x.school_name||'');
    x.initial_balance=Number(x.initial_balance||0); x.is_active=true; return x;
  });
  return {success:true,data:data};
}
function bankAccountFields_(b){
  const f={};
  ['name','bank_name','branch_name','account_number','card_number','sheba_number','pos_terminal_number','kol_code','moeen_code','tafsili_code','notes'].forEach(k=>{ if(b[k]!==undefined) f[k]=String(b[k]===null?'':b[k]); });
  if(b.school_ids!==undefined||b.school_id!==undefined){
    const raw=b.school_ids!==undefined?b.school_ids:[b.school_id];
    const values=Array.isArray(raw)?raw:String(raw||'').split(/[,،;؛\s]+/);
    const seen={};
    const ids=values.map(v=>Number(String(v==null?'':v).trim())).filter(v=>Number.isFinite(v)&&v>0).filter(v=>{if(seen[v])return false;seen[v]=true;return true;});
    f.school_ids=ids.join(',');
    f.school_id=ids.length?String(ids[0]):'';
    f.school_name=ids.map(schoolName_).filter(Boolean).join('، ');
  }
  if(b.initial_balance!==undefined) f.initial_balance=Number(b.initial_balance||0);
  if(b.is_active!==undefined) f.is_active=b.is_active!==false&&String(b.is_active)!=='false';
  return f;
}
function bankAccountAdd_(b){
  const u=auth_(b,['senior','admin']);
  if(!String(b.name||'').trim()||!String(b.account_number||'').trim()) throw new Error('عنوان و شماره حساب الزامی است.');
  const id=nextId_('BankAccounts');
  appendObj_('BankAccounts',Object.assign({is_active:true},bankAccountFields_(b),{id:id,created_at:now_(),created_by:u.id}));
  return {success:true,id:id};
}
function bankAccountUpdate_(b){
  auth_(b,['senior','admin']);
  const hit=findRow_('BankAccounts',b.id); if(!hit) throw new Error('حساب بانکی یافت نشد.');
  patchRow_('BankAccounts',hit.row,bankAccountFields_(b));
  return {success:true};
}
function bankAccountDelete_(b){
  auth_(b,['senior','admin']);
  const hit=findRow_('BankAccounts',b.id); if(!hit) throw new Error('حساب بانکی یافت نشد.');
  patchRow_('BankAccounts',hit.row,{is_active:false});
  return {success:true};
}

/* ---------- MANAGERS ---------- */

function managers_(b) {
  auth_(b,['senior','admin']);
  ensureCoreData_();
  return {success:true,data:rows_('Managers').map(x=>{
    const r=Object.assign({},x.obj);
    delete r.password;
    r.school_name = r.school_id ? schoolName_(r.school_id) : '';
    return r;
  })};
}

function managerAdd_(b) {
  auth_(b,['senior','admin']);
  if(!b.username || !b.password) throw new Error('نام کاربری و رمز عبور الزامی است.');
  const id=nextId_('Managers');
  sheet_('Managers').appendRow([
    id,String(b.name||''),String(b.username),sha256_(String(b.password)),
    String(b.school_id||''),String(b.role||'manager'),true,now_(),String(b.petty_cash_card||''),String(b.petty_cash_bank||''),String(b.petty_cash_shaba||''),Number(b.petty_cash_limit||0),Number(b.petty_cash_balance||0),String(b.gender||'')
  ]);
  return {success:true,id:id};
}

function managerUpdate_(b) {
  auth_(b,['senior','admin']);
  const hit=findRow_('Managers',b.id);
  if(!hit) throw new Error('مدیر یافت نشد.');
  const r=hit.obj;
  const pass=b.password ? sha256_(String(b.password)) : r.password;
  updateRow_('Managers',hit.row,[
    r.id,b.name!==undefined?b.name:r.name,b.username!==undefined?b.username:r.username,
    pass,b.school_id!==undefined?b.school_id:r.school_id,
    b.role!==undefined?b.role:r.role,b.active!==undefined?b.active:r.active,r.created_at,
    b.petty_cash_card!==undefined?b.petty_cash_card:(r.petty_cash_card||''),
    b.petty_cash_bank!==undefined?b.petty_cash_bank:(r.petty_cash_bank||''),
    b.petty_cash_shaba!==undefined?b.petty_cash_shaba:(r.petty_cash_shaba||''),
    b.petty_cash_limit!==undefined?Number(b.petty_cash_limit||0):Number(r.petty_cash_limit||0),
    b.petty_cash_balance!==undefined?Number(b.petty_cash_balance||0):Number(r.petty_cash_balance||0),
    b.gender!==undefined?String(b.gender||''):String(r.gender||'')
  ]);
  return {success:true};
}

function managerDelete_(b) {
  auth_(b,['senior','admin']);
  const hit=findRow_('Managers',b.id);
  if(!hit) throw new Error('مدیر یافت نشد.');
  sheet_('Managers').getRange(hit.row,7).setValue(false);
  return {success:true};
}

/* ---------- ATTACHMENTS / DRIVE ---------- */

function attachment_(b) {
  const u=auth_(b);
  if(!b.base64) throw new Error('فایل ارسال نشده است.');
  const id=Utilities.getUuid();
  const sourceType=String(b.source_type||b.entity_type||'general').toLowerCase();
  const sourceId=String(b.source_id||b.entity_id||'');
  const table=['expense','expenses'].indexOf(sourceType)>=0?'Expenses':(['tuition','payment','debt'].indexOf(sourceType)>=0?'Tuition':(sourceType==='cheque'?'Cheques':(sourceType==='payroll'?'PayrollPayments':(sourceType==='staff'?'Staff':''))));
  if(table){
    const target=findRow_(table,sourceId);
    if(!target)throw new Error('رکورد مقصد پیوست یافت نشد.');
    if(table==='Staff'){
      if(!userCanAccessStaff_(u,target.obj))throw new Error('پیوست متعلق به مدرسه دیگری است.');
    }else if(u.role!=='senior'&&!userCanAccessSchool_(u,target.obj.school_id))throw new Error('پیوست متعلق به مدرسه دیگری است.');
  }else if(sourceType!=='general')throw new Error('نوع پیوست پشتیبانی نمی‌شود.');
  const saved=saveAttachment_(b.base64,b.file_name||('file_'+id+'.jpg'),b.mime_type||'image/jpeg',id,u.id,sourceType,sourceId);
  // Persist the Drive URL on the business record and its ledger transaction;
  // merely creating a Drive file is not enough for managers to see the image later.
  if(sourceType==='cheque'){
    const target=findRow_('Cheques',sourceId);
    const values=HEADERS.Cheques.map(k=>k==='image_url'?saved.url:target.obj[k]);
    updateRow_('Cheques',target.row,values);
  }else if(sourceType==='payroll'){
    const target=findRow_('PayrollPayments',sourceId);
    if(target) patchRow_('PayrollPayments',target.row,{image_url:saved.url});
  }else if(sourceType==='staff'){
    const target=findRow_('Staff',sourceId);
    if(target) patchRow_('Staff',target.row,{photo_url:saved.url,updated_at:now_()});
  }else if(sourceId && (sourceType==='expense' || sourceType==='expenses')) {
    const hit=findRow_('Expenses',sourceId);
    if(hit) updateRow_('Expenses',hit.row,[hit.obj.id,hit.obj.date,hit.obj.school_id,hit.obj.category,hit.obj.amount,hit.obj.description,hit.obj.tracking_code,saved.url,hit.obj.created_by,hit.obj.created_at,hit.obj.reconciled,hit.obj.approved,hit.obj.payment_source||'bank']);
    rows_('Transactions').forEach(x=>{const t=x.obj;if(String(t.source_id)===sourceId&&String(t.kind)==='expense')updateRow_('Transactions',x.row,[t.id,t.date,t.school_id,t.kind,t.amount,t.description,t.tracking_code,saved.url,t.created_by,t.created_at,t.reconciled,t.approved,t.source_id,t.payment_source||'bank']);});
  } else if(sourceId && (sourceType==='tuition' || sourceType==='payment' || sourceType==='debt')) {
    const hit=findRow_('Tuition',sourceId);
    if(hit) updateRow_('Tuition',hit.row,[hit.obj.id,hit.obj.date,hit.obj.student_id,hit.obj.school_id,hit.obj.type,hit.obj.amount,hit.obj.description,hit.obj.tracking_code,saved.url,hit.obj.created_by,hit.obj.created_at,hit.obj.reconciled,hit.obj.approved,hit.obj.payment_source||'']);
    rows_('Transactions').forEach(x=>{const t=x.obj;if(String(t.source_id)===sourceId&&(String(t.kind)==='payment'||String(t.kind)==='debt'))updateRow_('Transactions',x.row,[t.id,t.date,t.school_id,t.kind,t.amount,t.description,t.tracking_code,saved.url,t.created_by,t.created_at,t.reconciled,t.approved,t.source_id,t.payment_source||'']);});
  }
  return {success:true,url:saved.url,file_id:saved.file_id};
}

function attachmentRead_(b){
  const u=auth_(b);
  const hit=rows_('Attachments').find(x=>String(x.obj.url)===String(b.url||''));
  if(!hit)throw new Error('پیوست ثبت‌شده یافت نشد.');
  const a=hit.obj;
  const table=['expense','expenses'].indexOf(a.source_type)>=0?'Expenses':(['tuition','payment','debt'].indexOf(a.source_type)>=0?'Tuition':(a.source_type==='cheque'?'Cheques':(a.source_type==='payroll'?'PayrollPayments':(a.source_type==='staff'?'Staff':''))));
  let allowed=u.role==='senior';
  if(table){
    const record=findRow_(table,a.source_id);
    if(table==='Staff') allowed=allowed||!!(record&&userCanAccessStaff_(u,record.obj));
    else allowed=allowed||!!(record&&userCanAccessSchool_(u,record.obj.school_id));
    // An approved cheque image is also visible through its generated tuition record.
  }else allowed=allowed||String(a.created_by)===String(u.id);
  if(!allowed)throw new Error('دسترسی به این پیوست مجاز نیست.');
  if(!String(a.mime_type).startsWith('image/'))throw new Error('پیش‌نمایش فقط برای تصویر پشتیبانی می‌شود.');
  const file=DriveApp.getFileById(String(a.drive_file_id));
  if(file.getSize()>5*1024*1024)throw new Error('پیوست برای پیش‌نمایش بیش از حد بزرگ است.');
  return {success:true,mime_type:a.mime_type,base64:Utilities.base64Encode(file.getBlob().getBytes())};
}

function saveAttachmentIfAny_(b,type,sourceId,userId) {
  if(!b.base64) return {url:'',file_id:''};
  return saveAttachment_(b.base64,b.file_name||('image_'+sourceId+'.jpg'),b.mime_type||'image/jpeg',sourceId,userId,type,sourceId);
}

function saveAttachment_(base64,fileName,mimeType,id,userId,sourceType,sourceId) {
  let clean=String(base64);
  if(clean.indexOf(',')>=0) clean=clean.substring(clean.indexOf(',')+1);
  if(clean.length>Math.ceil(5*1024*1024*4/3)+4)throw new Error('حداکثر حجم پیوست ۵ مگابایت است.');
  if(['image/jpeg','image/png','image/webp','application/pdf'].indexOf(String(mimeType))<0)throw new Error('نوع فایل مجاز نیست.');
  fileName=String(fileName).replace(/[\\/\u0000-\u001f]/g,'_').slice(0,120);
  const bytes=Utilities.base64Decode(clean);
  if(bytes.length>5*1024*1024)throw new Error('حداکثر حجم پیوست ۵ مگابایت است.');
  const blob=Utilities.newBlob(bytes,mimeType,fileName);
  const folder=getDriveFolder_();
  const file=folder.createFile(blob);
  // New financial attachments stay private. Share the folder explicitly with authorized staff.
  const url=file.getUrl();
  sheet_('Attachments').appendRow([id,sourceType,sourceId,fileName,mimeType,file.getId(),url,userId,now_()]);
  return {url:url,file_id:file.getId()};
}

function getDriveFolder_() {
  const it=DriveApp.getFoldersByName(CFG.DRIVE_FOLDER_NAME);
  if(it.hasNext()) return it.next();
  return DriveApp.createFolder(CFG.DRIVE_FOLDER_NAME);
}

/* ---------- ACTIVITY LOG ---------- */
function auditAfterAction_(action,b,result) {
  let u=null;
  try { u=auth_(b); } catch(_) {}
  if(!u) return;
  let entityType='system', entityId='';
  if(action.indexOf('student')>=0) entityType='student';
  else if(action.indexOf('tuition')>=0) entityType='tuition';
  else if(action.indexOf('expense')>=0) entityType='expense';
  else if(action.indexOf('manager')>=0) entityType='manager';
  else if(action.indexOf('staff')>=0) entityType='staff';
  else if(action.indexOf('school')>=0) entityType='school';
  else if(action.indexOf('bank')>=0) entityType='bank';
  else if(action.indexOf('message')>=0) entityType='message';
  else if(action.indexOf('category')>=0) entityType='category';
  else if(action.indexOf('transaction')>=0) entityType='transaction';
  if(result && result.id!==undefined) entityId=String(result.id);
  if(action==='tuition_bulk_debt') entityId=String(result.added||0)+' students';
  let description=auditDescription_(action,b,result);
  const row=[nextId_('ActivityLogs'),now_(),u.id,u.username||'',u.name||'',u.role||'',u.school_id||'',action,entityType,entityId,description,JSON.stringify(auditDetails_(action,b,result))];
  if(outboxPendingAudit_) { outboxPendingAudit_.push(row); return; }
  const sh=sheet_('ActivityLogs');
  sh.appendRow(row);
}
function auditDescription_(action,b,r){
  const map={student_add:'افزودن دانش‌آموز',student_update:'ویرایش دانش‌آموز',student_delete:'حذف/غیرفعال‌کردن دانش‌آموز',students_import:'ورود دانش‌آموزان از Excel',tuition_add:'ثبت بدهی/پرداخت شهریه',tuition_bulk_debt:'ثبت گروهی بدهی شهریه',tuition_update:'ویرایش رکورد شهریه',tuition_delete:'حذف رکورد شهریه',expense_add:'ثبت هزینه',expense_update:'ویرایش هزینه',expense_delete:'حذف هزینه',transaction_delete:'حذف تراکنش',transaction_review:'بررسی تراکنش',bank_reconcile:'تطبیق تراکنش‌های بانک',bank_upload:'ورود فایل بانک',cheque_add:'ثبت چک',cheque_update:'ویرایش چک',cheque_return:'عودت چک',cheque_delete:'حذف چک',staff_add:'افزودن پرسنل',staff_update:'ویرایش پرسنل',staff_delete:'حذف پرسنل',staff_worklog_add:'ثبت کارکرد پرسنل',staff_worklog_delete:'حذف کارکرد پرسنل',payroll_add:'ثبت پرداخت حقوق/بیمه',payroll_delete:'حذف پرداخت حقوق/بیمه',bank_account_add:'تعریف حساب بانکی',bank_account_update:'ویرایش حساب بانکی',bank_account_delete:'حذف حساب بانکی',manager_add:'افزودن مدیر',manager_update:'ویرایش مدیر',manager_delete:'حذف/غیرفعال‌کردن مدیر',school_add:'افزودن مدرسه',school_update:'ویرایش مدرسه',school_delete:'غیرفعال‌کردن مدرسه',message_add:'ارسال پیام به مدیران',message_delete:'حذف پیام',category_add:'افزودن دسته هزینه',category_update:'ویرایش دسته هزینه',category_delete:'غیرفعال‌کردن دسته هزینه',claim_settle:'تسویه طلب مدیر'};
  let d=map[action]||action;
  if(action==='tuition_bulk_debt') d+=' | '+String(r.added||0)+' نفر | '+String(r.amount||0)+' ریال | '+String(r.description||'');
  else if(action==='students_import') d+=' | '+String(r.added||0)+' اضافه'+(r.updated?(' | '+String(r.updated)+' بروزرسانی'):'')+' | '+String(r.skipped||0)+' تکراری | '+String(r.invalid||0)+' نیازمند اصلاح';
  return d;
}
function auditDetails_(action,b,r){
  const safe={};
  ['request_id','id','school_id','amount','type','status','category_id','added','skipped','invalid','matched','unmatched'].forEach(k=>{if(b[k]!==undefined)safe[k]=b[k];});
  if(r && r.added!==undefined)safe.result_added=r.added;
  if(r && r.student_ids)safe.student_count=r.student_ids.length;
  return safe;
}
function activityLogs_(b){
  const u=auth_(b);
  let data=rows_('ActivityLogs').map(x=>x.obj).reverse();
  if(u.role!=='senior' && u.role!=='admin') data=data.filter(x=>String(x.user_id)===String(u.id));
  else if(!String(b.all||'').toLowerCase().match(/^(1|true|yes)$/)) data=data.filter(x=>String(x.user_id)===String(u.id));
  if(b.user_id) data=data.filter(x=>String(x.user_id)===String(b.user_id));
  return {success:true,data:data.slice(0,500)};
}

function smsLogs_(b){
  const u=auth_(b);
  let data=rows_('SmsLogs').map(x=>x.obj).reverse();
  if(!isSenior_(u)) data=data.filter(x=>userCanAccessSchool_(u,x.school_id)||String(x.sent_by_id||'')===String(u.id));
  return {success:true,data:data.slice(0,2000)};
}

function smsLogAdd_(b){
  const u=auth_(b);
  const id=String(b.id||'').trim()||('sms_'+Utilities.getUuid());
  const existing=rows_('SmsLogs').find(x=>String(x.obj.id)===id);
  if(existing) return {success:true,id:id,duplicate:true};
  const rawKind=String(b.kind||'tuition').trim();
  const kind=(rawKind==='announcement'||rawKind==='staff')?rawKind:'tuition';
  const studentId=String(b.student_id||'').trim();
  const schoolId=String(b.school_id||(userSchoolIds_(u).length===1?userSchoolIds_(u)[0]:(u.school_id||''))).trim();
  if(!isSenior_(u) && schoolId && !userCanAccessSchool_(u,schoolId)) throw new Error('دسترسی به مدرسه مجاز نیست.');
  let schoolName=String(b.school_name||'').trim();
  if(!schoolName && schoolId){
    const sc=findRow_('Schools',schoolId);
    if(sc) schoolName=String(sc.obj.name||'');
  }
  const phone=String(b.phone||'').trim();
  const msg=String(b.message||'').slice(0,1000);
  const status=String(b.status||'sent').trim();
  const err=String(b.error||'').slice(0,300);
  const sentAt=String(b.sent_at||now_()).trim();
  const sentBy=String(b.sent_by||u.name||u.username||'').trim();
  appendByHeaders_('SmsLogs',[
    id,kind,studentId,String(b.student_name||''),schoolId,schoolName,String(b.grade||''),
    String(b.recipient||''),phone,Number(b.amount||0),Number(b.overdue_days||0),
    msg,status,err,sentAt,sentBy,String(u.id),now_()
  ]);
  return {success:true,id:id};
}

function smsLogsClear_(b){
  auth_(b,['senior','admin']);
  const sh=sheet_('SmsLogs');
  const kind=String(b.kind||'').trim();
  const cols=HEADERS.SmsLogs.length;
  if(!kind){
    const last=sh.getLastRow();
    if(last>1) sh.getRange(2,1,last-1,cols).clearContent();
    return {success:true};
  }
  rows_('SmsLogs').forEach(x=>{
    if(String(x.obj.kind||'tuition')===kind) sh.getRange(x.row,1,1,cols).clearContent();
  });
  return {success:true};
}

function saveSetting_(key,value){
  const sh=sheet_('Settings');
  const hit=rows_('Settings').find(x=>String(x.obj.key||'')===String(key));
  if(hit) updateRow_('Settings',hit.row,[hit.obj.key,String(value),hit.obj.updated_at||now_()]);
  else appendByHeaders_('Settings',[String(key),String(value),now_()]);
}

function cleanShortUpdateNotes_(raw){
  const lines=String(raw||'').replace(/\r\n?/g,'\n').split('\n').map(function(l){
    return l.replace(/^#+\s*/,'').replace(/^[-*•]\s*/,'• ').replace(/https?:\/\/\S+/gi,'').replace(/\s+/g,' ').trim();
  }).filter(function(l){ return l.length>0 && l!=='•'; });
  const picked=[];
  let total=0;
  for(let i=0;i<lines.length && picked.length<4;i++){
    const line=lines[i];
    const nextLen=total+(picked.length?1:0)+line.length;
    if(nextLen>280){
      const rem=280-total-(picked.length?1:0);
      if(rem>=12) picked.push(line.slice(0,rem-1).trim()+'…');
      break;
    }
    picked.push(line);
    total=nextLen;
  }
  return picked.join('\n');
}

function appVersion_(b){
  auth_(b);
  const settings={};
  rows_('Settings').forEach(x=>settings[String(x.obj.key||'')]=String(x.obj.value||''));
  const deltaRaw=settings['android_delta_enabled'];
  const deltaEnabled=deltaRaw===undefined||deltaRaw===''?true:String(deltaRaw).toLowerCase()!=='false';
  return {
    success:true,
    version:settings['android_version']||'2.16.0',
    apk_url:settings['android_apk_url']||'',
    notes:cleanShortUpdateNotes_(settings['android_update_notes']||''),
    force_update:String(settings['android_force_update']||'false').toLowerCase()==='true',
    release_enabled:String(settings['android_release_enabled']||'false').toLowerCase()==='true',
    delta_enabled:deltaEnabled,
    delta_manifest_url:settings['android_delta_manifest_url']||'',
    delta_base_url:settings['android_delta_base_url']||'',
    native_min_version:settings['android_native_min_version']||'',
    backend_version:'2.25.14'
  };
}

function updateSettings_(b){
  const u=auth_(b,['senior']);
  const notesOnly=b.notes_only===true||String(b.notes_only||'false').toLowerCase()==='true';
  if(notesOnly){
    const shortNotes=cleanShortUpdateNotes_(b.notes||'');
    saveSetting_('android_update_notes',shortNotes);
    return {success:true,message:'خلاصه تغییرات نسخه ذخیره شد.',notes:shortNotes,updated_by:u.username};
  }
  const releaseEnabled=String(b.release_enabled||'false').toLowerCase()==='true';
  const deltaEnabled=b.delta_enabled===undefined?true:(b.delta_enabled===true||String(b.delta_enabled).toLowerCase()==='true');
  const version=String(b.version||'').trim();
  const apkUrl=String(b.apk_url||'').trim();
  const deltaManifestUrl=String(b.delta_manifest_url||'').trim();
  const deltaBaseUrl=String(b.delta_base_url||'').trim().replace(/\/+$/,'');
  const nativeMinVersion=String(b.native_min_version||'').trim();
  const notes=cleanShortUpdateNotes_(b.notes||'');
  const force=String(b.force_update||'false').toLowerCase()==='true';
  if(releaseEnabled){
    if(!version.split('.')[0] || version.split('.').length < 3 || !/^[0-9A-Za-z.+-]+$/.test(version))
      throw new Error('شماره نسخه باید مانند 2.17.0 باشد.');
    if(!deltaEnabled && (apkUrl.indexOf('https://')!==0 || apkUrl.toLowerCase().indexOf('.apk')<0))
      throw new Error('لینک باید نشانی مستقیم و امن فایل APK باشد.');
  }
  if(apkUrl && (apkUrl.indexOf('https://')!==0 || apkUrl.toLowerCase().indexOf('.apk')<0))
    throw new Error('لینک باید نشانی مستقیم و امن فایل APK باشد.');
  if(deltaManifestUrl && deltaManifestUrl.indexOf('https://')!==0)
    throw new Error('نشانی فایل manifest باید امن (HTTPS) باشد.');
  if(deltaBaseUrl && deltaBaseUrl.indexOf('https://')!==0)
    throw new Error('نشانی پایه فایل‌های آپدیت باید امن (HTTPS) باشد.');
  if(version) saveSetting_('android_version',version);
  if(apkUrl) saveSetting_('android_apk_url',apkUrl);
  if(b.notes!==undefined) saveSetting_('android_update_notes',notes);
  if(b.force_update!==undefined) saveSetting_('android_force_update',force?'true':'false');
  if(b.delta_enabled!==undefined) saveSetting_('android_delta_enabled',deltaEnabled?'true':'false');
  if(b.delta_manifest_url!==undefined) saveSetting_('android_delta_manifest_url',deltaManifestUrl);
  if(b.delta_base_url!==undefined) saveSetting_('android_delta_base_url',deltaBaseUrl);
  if(b.native_min_version!==undefined) saveSetting_('android_native_min_version',nativeMinVersion);
  saveSetting_('android_release_enabled',releaseEnabled?'true':'false');
  return {success:true,message:releaseEnabled?'انتشار بروزرسانی برای کاربران فعال شد.':'انتشار بروزرسانی غیرفعال شد.',version:version||'',release_enabled:releaseEnabled,delta_enabled:deltaEnabled,notes:notes,updated_by:u.username};
}

function myClaim_(b){
  const u=auth_(b);
  let data=rows_('Expenses').map(x=>x.obj).filter(x=>String(x.payment_source||'')==='own');
  if(u.role!=='senior' && u.role!=='admin') data=data.filter(x=>userCanAccessSchool_(u,x.school_id));
  const total=data.reduce((n,x)=>n+(Number(x.amount)||0),0);
  return {success:true,total:total,data:data.map(x=>({id:x.id,date:x.date,school_id:x.school_id,school_name:schoolName_(x.school_id),category:x.category,amount:x.amount,description:x.description,tracking_code:x.tracking_code,image_url:x.image_url}))};
}

/* ---------- MANAGER CLAIMS (expenses a manager paid from their own pocket) ---------- */
// An approved expense cannot be edited, so settling a claim is its own senior-only action:
// it flips payment_source own -> own_settled on the expense and its ledger row, and keeps an audit
// record (who was paid, when, which payment reference, which expenses) in ClaimSettlements.
function claimSettle_(b){
  const u=auth_(b,['senior','admin']);
  const ids=(Array.isArray(b.expense_ids)?b.expense_ids:String(b.expense_ids||'').split(',')).map(x=>String(x).trim()).filter(Boolean);
  if(!ids.length) throw new Error('هیچ هزینه‌ای برای تسویه انتخاب نشده است.');
  const managerId=String(b.manager_id||'').trim();
  if(!managerId) throw new Error('مدیر مشخص نیست.');
  const tracking=String(b.tracking_code||'').trim();
  if(!tracking) throw new Error('شماره پیگیری پرداخت الزامی است.');
  const payDate=date_(b.date);
  const seen={},picked=[];let total=0;
  ids.forEach(id=>{
    if(seen[id]) throw new Error('هزینه '+id+' تکراری انتخاب شده است.');
    seen[id]=true;
    const hit=findRow_('Expenses',id);
    if(!hit) throw new Error('هزینه '+id+' یافت نشد.');
    const r=hit.obj;
    if(String(r.payment_source||'')!=='own') throw new Error('هزینه '+id+' طلب پرداخت‌نشده نیست (قبلاً تسویه شده یا از حساب شخصی ثبت نشده).');
    if(String(r.created_by)!==managerId) throw new Error('هزینه '+id+' متعلق به این مدیر نیست.');
    if(String(r.review_status||'')!=='approved' && !truthy_(r.approved)) throw new Error('هزینه '+id+' هنوز تأیید نشده است.');
    total+=Number(r.amount)||0;
    picked.push(hit);
  });
  if(!(total>0)) throw new Error('مبلغ تسویه معتبر نیست.');
  picked.forEach(hit=>{
    patchRow_('Expenses',hit.row,{payment_source:'own_settled'});
    rows_('Transactions').forEach(x=>{
      if(String(x.obj.source_id)===String(hit.obj.id)&&String(x.obj.kind)==='expense') patchRow_('Transactions',x.row,{payment_source:'own_settled'});
    });
  });
  const schoolIds={};picked.forEach(h=>schoolIds[String(h.obj.school_id)]=true);
  const schoolList=Object.keys(schoolIds);
  const mgr=findRow_('Managers',managerId);
  const mgrName=mgr?String(mgr.obj.name||''):('مدیر '+managerId);
  const id=nextId_('ClaimSettlements');
  const createdStr=now_();
  let imageUrl='';
  if(b.base64){
    const img=saveAttachmentIfAny_(b,'claim_settlement',id,u.id);
    if(img&&img.url) imageUrl=img.url;
  }
  appendObj_('ClaimSettlements',{id:id,date:payDate,school_id:schoolList.length===1?schoolList[0]:'',manager_id:managerId,manager_name:mgrName,amount:total,tracking_code:tracking,expense_ids:ids.join(','),note:String(b.note||''),created_by:u.id,created_at:createdStr,image_url:imageUrl});
  const ledgerId=nextId_('Transactions');
  const settleDesc='تسویه حساب با مدیر: '+mgrName+(schoolList.length>1?' (چند مدرسه)':'');
  appendObj_('Transactions',{id:ledgerId,date:payDate,school_id:schoolList[0]||String(u.school_id||'1'),kind:'claim_settlement',amount:total,description:settleDesc,tracking_code:tracking,image_url:imageUrl,created_by:u.id,created_at:createdStr,reconciled:false,approved:true,source_id:id,payment_source:'bank',review_status:'approved',rejection_reason:'',petty_cash_card:'',linked_account_name:schoolList.join(','),bank_transaction_id:''});
  SpreadsheetApp.flush();
  return {success:true,id:id,transaction_id:ledgerId,total:total,count:picked.length,image_url:imageUrl};
}

function claimSettlements_(b){
  const u=auth_(b);
  let data=rows_('ClaimSettlements').map(x=>x.obj);
  if(!isSenior_(u)) data=data.filter(x=>String(x.manager_id)===String(u.id));
  const ledgerBySource={};
  rows_('Transactions').forEach(x=>{
    const o=x.obj;
    if(String(o.kind)==='claim_settlement' && String(o.source_id||'')!==''){
      ledgerBySource[String(o.source_id)]=o;
    }
  });
  data.sort((a,c)=>String(c.date).localeCompare(String(a.date))||(Number(c.id)-Number(a.id)));
  return {success:true,data:data.map(x=>{
    const l=ledgerBySource[String(x.id)]||null;
    return {
      id:x.id,
      date:x.date,
      school_id:x.school_id,
      manager_id:x.manager_id,
      manager_name:x.manager_name,
      amount:Number(x.amount)||0,
      tracking_code:x.tracking_code,
      expense_ids:String(x.expense_ids||'').split(',').filter(Boolean),
      note:x.note||'',
      transaction_id:l?Number(l.id)||undefined:undefined,
      bank_transaction_id:l&&l.bank_transaction_id!==''&&l.bank_transaction_id!==undefined?Number(l.bank_transaction_id):undefined,
      reconciled:l?truthy_(l.reconciled):undefined,
      attachment_url:String(x.image_url||(l&&l.image_url)||'')||undefined
    };
  })};
}

/* ---------- SUMMARY ---------- */

function summary_(b) {
  const u=auth_(b);
  let students=rows_('Students').map(x=>x.obj).filter(x=>String(x.active)!=='false');
  let tuition=rows_('Tuition').map(x=>x.obj);
  let expenses=rows_('Expenses').map(x=>x.obj);
  if(u.role!=='senior') {
    students=students.filter(x=>userCanAccessSchool_(u,x.school_id));
    tuition=tuition.filter(x=>userCanAccessSchool_(u,x.school_id));
    expenses=expenses.filter(x=>userCanAccessSchool_(u,x.school_id));
  }

  const debt={};
  students.forEach(s=>debt[s.id]=0);
  tuition.forEach(t=>{
    if(!(t.student_id in debt)) debt[t.student_id]=0;
    if(String(t.type)==='debt') debt[t.student_id]+=Number(t.amount)||0;
    if(String(t.type)==='payment') debt[t.student_id]-=Number(t.amount)||0;
  });
  let totalDebt=0;
  Object.keys(debt).forEach(k=>{ if(debt[k]>0) totalDebt+=debt[k]; });

  const byCat={};
  expenses.forEach(e=>byCat[e.category]=(byCat[e.category]||0)+(Number(e.amount)||0));
  return {success:true,total_students:students.length,total_debt:totalDebt,expenses_by_category:byCat};
}

/* ---------- HELPERS ---------- */

// Inside outboxBatch_ the script lock is held for the whole batch, so no one else appends meanwhile: read the max id
// once per sheet and count up in memory instead of re-reading the whole (large) sheet for every queued item.
var outboxIdMemo_ = Object.create(null);
/** The details of a bank line. Older rows left behind by a removed line can share its id, so the newest row wins. */
function bankDetailRow_(bankId){
  const list=rows_('BankDetails');
  for(let i=list.length-1;i>=0;i--){if(String(list[i].obj.bank_id)===String(bankId)) return list[i];}
  return undefined;
}

function nextId_(name){
  if(outboxCacheGuard_ && Object.prototype.hasOwnProperty.call(outboxIdMemo_,name)) return ++outboxIdMemo_[name];
  const all=rows_(name,true); let max=0; all.forEach(x=>{const n=Number(x.obj.id);if(isFinite(n)&&n>max)max=n;});
  if(outboxCacheGuard_) outboxIdMemo_[name]=max+1;
  return max+1;
}

function activeSchool_(id){
  const hit=findRow_('Schools',id);if(!hit||String(hit.obj.active)==='false')throw new Error('مدرسه فعال یافت نشد.');return hit.obj;
}
function activeStudentForSchool_(id,school){
  const hit=findRow_('Students',id);if(!hit||String(hit.obj.active)==='false'||String(hit.obj.school_id)!==String(school))throw new Error('دانش‌آموز فعال در مدرسه انتخابی یافت نشد.');return hit.obj;
}
function bankIsNonBankSource_(v){
  var n=bankNormalizeFeeText_(v);
  if(!n)return false;
  if(['پول نقد','نقدی','نقد','تخفیف / بورسیه','تخفیف','بورسیه','cash','personal','own','own_settled','discount'].indexOf(n)>=0)return true;
  return n.indexOf('از حساب خودم')>=0||n.indexOf('حساب شخصی')>=0||n.indexOf('از حساب مدیر')>=0||n.indexOf('حساب مدیر')>=0;
}
function bankEligible_(t){
  var k=String(t&&t.kind||'');
  if(k==='debt'||k==='cash_receipt'||k==='cash_payment')return false;
  if(bankIsNonBankSource_(t&&t.payment_source))return false;
  var rev=String(t&&t.review_status||'');
  if(rev==='rejected'||rev==='delete_pending')return false;
  return true;
}

/** Run manually only after setting ROTATED_ADMIN_PASSWORD in Script Properties. */
function rotateAdminPassword(){
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const properties=PropertiesService.getScriptProperties(),password=properties.getProperty('ROTATED_ADMIN_PASSWORD');
    if(!password||password.length<12)throw new Error('ROTATED_ADMIN_PASSWORD باید حداقل ۱۲ نویسه باشد.');
    const hit=findManagerByUsername_('admin');if(!hit)throw new Error('حساب admin یافت نشد؛ ابتدا setup اجرا شود.');
    const r=hit.obj;updateRow_('Managers',hit.row,[r.id,r.name,r.username,sha256_(password),r.school_id,r.role,r.active,r.created_at]);
    properties.deleteProperty('ROTATED_ADMIN_PASSWORD');
    return {success:true,message:'رمز تغییر کرد؛ نشست‌های قبلی معتبر نیستند.'};
  }finally{lock.releaseLock();}
}
/** Editing is allowed for pending, rejected AND approved records; every edit sends the record back to the approval queue.
 *  Only records already matched with a bank statement row stay locked. */
/** ویرایش سندی که درخواست حذفش در انتظار مدیر ارشد است ممکن نیست. */
function assertNoPendingDelete_(r){
  if(String(r.review_status||'')==='delete_pending')throw new Error('برای این سند درخواست حذف در انتظار بررسی است؛ تا تعیین تکلیف قابل ویرایش نیست.');
}
function hasLiveBankMatch_(name,r){
  const ledgerRows=(name==='Transactions')
    ? [{obj:r}]
    : rows_('Transactions').filter(x=>String(x.obj.source_id)===String(r.id)&&(name==='Expenses'?String(x.obj.kind)==='expense':['payment','debt'].indexOf(String(x.obj.kind))>=0));
  const ledgerIds={};
  ledgerRows.forEach(x=>{if(x.obj&&x.obj.id!==undefined&&String(x.obj.id)!=='')ledgerIds[String(x.obj.id)]=true;});
  const txBankIds={};
  const expBankId=String(r.bank_transaction_id||'').trim();
  if(expBankId)txBankIds[expBankId]=true;
  ledgerRows.forEach(x=>{const bid=String(x.obj&&x.obj.bank_transaction_id||'').trim();if(bid)txBankIds[bid]=true;});
  return rows_('Bank').some(b=>{
    if(!truthy_(b.obj.matched)) return false;
    const mtx=String(b.obj.matched_transaction_id||'').trim();
    if(mtx) return !!ledgerIds[mtx];
    return !!txBankIds[String(b.obj.id)];
  });
}
function assertEditableForEdit_(name,r){
  const ledgerReconciled=(name!=='Transactions'&&rows_('Transactions').some(x=>String(x.obj.source_id)===String(r.id)&&(name==='Expenses'?String(x.obj.kind)==='expense':['payment','debt'].indexOf(String(x.obj.kind))>=0)&&truthy_(x.obj.reconciled)));
  if(!truthy_(r.reconciled)&&!ledgerReconciled) return;
  if(hasLiveBankMatch_(name,r)){
    if(truthy_(r.reconciled)) throw new Error('این سند با صورتحساب بانک تطبیق شده و قابل ویرایش نیست؛ ابتدا تطبیق بانکی آن را لغو کنید.');
    throw new Error('تراکنش مرتبط با صورتحساب بانک تطبیق شده است؛ ابتدا تطبیق بانکی آن را لغو کنید.');
  }
}
/** After an edit: back to «در انتظار تأیید» on the source row and its ledger mirror rows. */
function requeueSource_(table,srcRow,sourceId,ledgerKinds){
  const patch={approved:false,review_status:'pending',rejection_reason:''};
  patchRow_(table,srcRow,patch);
  rows_('Transactions').forEach(x=>{ if(String(x.obj.source_id)===String(sourceId)&&ledgerKinds.indexOf(String(x.obj.kind))>=0) patchRow_('Transactions',x.row,patch); });
}
/** A payment made by cheque is changed through the cheque itself. */
function assertNotChequePayment_(tuitionId){
  if(rows_('Cheques').some(x=>String(x.obj.tuition_id)===String(tuitionId)&&['returned','bounced'].indexOf(String(x.obj.status))<0))
    throw new Error('این پرداخت از روی یک چک ساخته شده است؛ مشخصات را از صفحه‌ی چک‌ها ویرایش کنید.');
}
function assertEditable_(name,r){
  const recLocked=(truthy_(r.reconciled)||(name!=='Transactions'&&rows_('Transactions').some(x=>String(x.obj.source_id)===String(r.id)&&(name==='Expenses'?String(x.obj.kind)==='expense':['payment','debt'].indexOf(String(x.obj.kind))>=0)&&truthy_(x.obj.reconciled))))&&hasLiveBankMatch_(name,r);
  if(truthy_(r.approved)||recLocked)throw new Error('سند تأیید یا تطبیق‌شده قابل ویرایش/حذف نیست؛ ابتدا فرایند اصلاح حسابداری انجام شود.');
  if(name!=='Transactions'&&rows_('Transactions').some(x=>String(x.obj.source_id)===String(r.id)&&(name==='Expenses'?String(x.obj.kind)==='expense':['payment','debt'].indexOf(String(x.obj.kind))>=0)&&truthy_(x.obj.approved)))
    throw new Error('تراکنش مرتبط تأیید یا تطبیق شده است.');
}
function appendByHeaders_(name,values){
  flushDeferredWritesFor_(name);
  // Inside a batch, sheet_() forgets the cached rows, so every add made the next item re-read the whole sheet and only a
  // few items fitted in one request. Append through the raw sheet and add the new row to the cache instead.
  const sh=outboxCacheGuard_?sheetRaw_(name):sheet_(name),headers=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(String);
  const canonical=HEADERS[name],row=headers.map(h=>{const i=canonical.indexOf(h);return i>=0&&i<values.length?values[i]:'';});
  sh.appendRow(row);
  if(outboxCacheGuard_) rowsCacheAppend_(name,sh.getLastRow(),headers,row);
}

function rowsCacheAppend_(name,rowNumber,headers,row){
  ['0','1'].forEach(k=>{
    const list=syncRowsCache_[String(name)+':'+k];if(!list)return;
    const obj={};headers.forEach((h,i)=>{h=String(h||'').trim();if(h)obj[h]=row[i];});
    list.push({row:rowNumber,obj:obj});
  });
}
/** Appends many rows in ONE write (matched to the real sheet headers). appendRow per row costs ~0.3-1 s each and
 *  keeps the global script lock busy, which made every other device fail with "lock held for a long time". */
function appendRowsByHeaders_(name,list){
  if(!list.length)return;
  flushDeferredWritesFor_(name);
  const sh=sheet_(name),lastCol=Math.max(1,sh.getLastColumn());
  const headers=sh.getRange(1,1,1,lastCol).getDisplayValues()[0].map(String);
  const canonical=HEADERS[name];
  const data=list.map(values=>headers.map(h=>{const i=canonical.indexOf(h);return i>=0&&i<values.length?values[i]:'';}));
  const start=Math.max(sh.getLastRow(),1)+1;
  const need=start+data.length-1-sh.getMaxRows();
  if(need>0)sh.insertRowsAfter(sh.getMaxRows(),need);
  sh.getRange(start,1,data.length,headers.length).setValues(data);
}
/** Append one row built from an object, matched to the REAL sheet headers (adds missing canonical columns). */
function appendObj_(name,obj){
  flushDeferredWritesFor_(name);
  const sh=sheet_(name);
  const headers=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getDisplayValues()[0].map(h=>String(h||'').trim());
  (HEADERS[name]||[]).forEach(h=>{ if(headers.indexOf(h)<0){ sh.getRange(1,headers.length+1).setValue(h); headers.push(h); } });
  sh.appendRow(headers.map(h=>obj[h]===undefined||obj[h]===null?'':obj[h]));
  rowsCacheDrop_(name);
  return sh.getLastRow();
}
/** Update only the given keys of an existing row, by header name (adds missing canonical columns). */
function patchRow_(name,row,obj){
  if(deferredWrites_){
    // Inside bank_batch/outbox_batch: collect the cell changes like updateRow_ does (written column-wide at the end) instead of
    // 1 header read + 1 setValue per key for every item. Falls through to the slow path for anything unusual.
    const list=syncRowsCache_[name+':0']||syncRowsCache_[name+':1']||[];
    const cached=list.find(x=>x.row===row);
    let hd=deferredHeaders_[name];
    if(cached&&!hd){const s0=sheetRaw_(name);hd=s0.getRange(1,1,1,Math.max(1,s0.getLastColumn())).getDisplayValues()[0].map(h=>String(h||'').trim());deferredHeaders_[name]=hd;}
    if(cached&&hd&&Object.keys(obj).every(k=>hd.indexOf(k)>=0)&&obj.voided===undefined){
      const dw=deferredWrites_[name]=deferredWrites_[name]||{};
      Object.keys(obj).forEach(k=>{(dw[hd.indexOf(k)]=dw[hd.indexOf(k)]||{})[row]=obj[k];});
      rowsCachePatch_(name,row,obj);
      return;
    }
  }
  const sh=sheet_(name);
  const headers=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getDisplayValues()[0].map(h=>String(h||'').trim());
  Object.keys(obj).forEach(k=>{
    let col=headers.indexOf(k);
    if(col<0){
      if((HEADERS[name]||[]).indexOf(k)<0) return;
      col=headers.length; sh.getRange(1,col+1).setValue(k); headers.push(k);
    }
    sh.getRange(row,col+1).setValue(obj[k]);
  });
  rowsCachePatch_(name,row,obj);
}
function isSenior_(u){ return !!u && (u.role==='senior'||u.role==='admin'); }
function truthy_(v){ return v===true||String(v).toLowerCase()==='true'; }
/* While outbox_batch adds expenses/receipts, new rows are collected here and each sheet gets them in ONE write,
 * instead of two appends and a flush per item. null = write immediately. */
var bulkAppend_=null;
function bufferRow_(name,values){
  rows_(name,true); // load the cache first, so later items in the batch see this row
  let buf=bulkAppend_[name];
  if(!buf){
    const sh=sheetRaw_(name);
    buf=bulkAppend_[name]={rows:[],base:Math.max(sh.getLastRow(),1),
      headers:sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getDisplayValues()[0].map(String)};
  }
  const canonical=HEADERS[name],row=buf.headers.map(h=>{const i=canonical.indexOf(h);return i>=0&&i<values.length?values[i]:'';});
  buf.rows.push(row);
  rowsCacheAppend_(name,buf.base+buf.rows.length,buf.headers,row);
}
/** Writes the collected rows. All or nothing (best effort): on failure the rows already written are cleared. */
function flushBulkAppend_(){
  const bulk=bulkAppend_;if(!bulk)return;
  const names=Object.keys(bulk);if(!names.length)return;
  const written=[];
  try{
    names.forEach(name=>{
      const buf=bulk[name],sh=sheetRaw_(name),start=buf.base+1,width=buf.headers.length;
      const need=start+buf.rows.length-1-sh.getMaxRows();
      if(need>0)sh.insertRowsAfter(sh.getMaxRows(),need);
      const range=sh.getRange(start,1,buf.rows.length,width);
      written.push(range);
      range.setValues(buf.rows);
    });
    SpreadsheetApp.flush();
  }catch(error){
    written.forEach(r=>{try{r.clearContent();}catch(_){}});
    names.forEach(rowsCacheDrop_);
    throw error;
  }finally{
    names.forEach(name=>{delete bulk[name];});
  }
}

function appendFinancialPair_(name,source,ledger){
  if(bulkAppend_){bufferRow_(name,source);bufferRow_('Transactions',ledger);return;}
  flushDeferredWritesFor_(name);
  flushDeferredWritesFor_('Transactions');
  const open_=outboxCacheGuard_?sheetRaw_:sheet_;
  const a=open_(name),t=open_('Transactions'),ar=a.getLastRow(),tr=t.getLastRow();
  try{appendByHeaders_(name,source);appendByHeaders_('Transactions',ledger);SpreadsheetApp.flush();}
  catch(error){
    // Best-effort compensation, not a database transaction. Requests blocks unsafe replay.
    rowsCacheDrop_(name);rowsCacheDrop_('Transactions');
    try{if(a.getLastRow()>ar)a.getRange(ar+1,1,a.getLastRow()-ar,a.getLastColumn()).clearContent();}catch(_){}
    try{if(t.getLastRow()>tr)t.getRange(tr+1,1,t.getLastRow()-tr,t.getLastColumn()).clearContent();}catch(_){}
    throw error;
  }
}
function voidRecord_(name,row){
  if(deferredWrites_){
    let sh=null,hd=deferredHeaders_[name];
    if(!hd){sh=sheetRaw_(name);hd=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getDisplayValues()[0].map(h=>String(h||'').trim());deferredHeaders_[name]=hd;}
    let colV=hd.indexOf('voided'),colAt=hd.indexOf('voided_at');
    if(colV<0||colAt<0){
      sh=sh||sheetRaw_(name);
      if(colV<0){colV=hd.length;sh.getRange(1,colV+1).setValue('voided');hd.push('voided');}
      if(colAt<0){colAt=hd.length;sh.getRange(1,colAt+1).setValue('voided_at');hd.push('voided_at');}
    }
    const ts=now_();
    const dw=deferredWrites_[name]=deferredWrites_[name]||{};
    (dw[colV]=dw[colV]||{})[row]=true;
    (dw[colAt]=dw[colAt]||{})[row]=ts;
    rowsCachePatch_(name,row,{voided:true,voided_at:ts});
    return;
  }
  const sh=sheet_(name);
  ['voided','voided_at'].forEach((key,i)=>{let headers=sh.getRange(1,1,1,sh.getLastColumn()).getDisplayValues()[0].map(String);let col=headers.indexOf(key)+1;if(!col){col=sh.getLastColumn()+1;sh.getRange(1,col).setValue(key);}sh.getRange(row,col).setValue(i===0?true:now_());});
}

function getActiveSs_() {
  try {
    const act = SpreadsheetApp.getActiveSpreadsheet();
    if (act) return act;
  } catch(e) {}
  try {
    return SpreadsheetApp.openById(CFG.SPREADSHEET_ID);
  } catch(e) {
    return null;
  }
}

// While outboxBatch_ runs, read-only sheets (Students, Schools, Cheques, Settings...) are read once and reused.
// Any code that obtains a sheet object may write to it, so sheet_() forgets that sheet's cached rows first:
// a sheet that is written is always re-read fresh (ids, duplicate checks), only never-written sheets stay cached.
var OUTBOX_BATCH_CACHE_ = true;
var outboxCacheGuard_ = false;
function sheetRaw_(name) {
  const ss = getActiveSs_();
  if (!ss) return null;
  let sh = ss.getSheetByName(name);
  if (!sh && HEADERS[name]) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function sheet_(name) {
  if (deferredWrites_) flushDeferredWritesFor_(name);
  if (outboxCacheGuard_) rowsCacheDrop_(name);
  return sheetRaw_(name);
}

// A single sync response calls several readers that need the same sheets.
// Reuse each sheet snapshot within that read-only sync to avoid repeated Spreadsheet
// service round-trips. This cache is enabled only while building syncPayload_.
/**
 * Google Sheets returns date cells as JavaScript Date objects at midnight in the
 * spreadsheet/script timezone. JSON.stringify converts those instants to UTC,
 * which can shift a calendar date to the previous day (Iran: UTC+03:30).
 * Keep date-only columns as local calendar strings before any JSON serialization.
 */
const TEXT_ID_KEYS_ = new Set([
  'tracking_code','reference_number','pos_reference_code','source_card_number',
  'destination_card_number','card_number','terminal_number','sayad_id'
]);
const DATE_ONLY_KEYS_ = new Set([
  'date','due_date','issue_date','payment_date','birth_date',
  'settlement_date','cleared_date','return_date','on_account_date','bank_date'
]);
function sheetTimeZone_() {
  try {
    const ss = getActiveSs_();
    if (ss && typeof ss.getSpreadsheetTimeZone === 'function') return ss.getSpreadsheetTimeZone();
  } catch(_) {}
  return Session.getScriptTimeZone() || 'Asia/Tehran';
}
function normalizeSheetDate_(table, header, value, cachedTz) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return value;
  const key = String(header || '').trim().toLowerCase();
  const tz = cachedTz || sheetTimeZone_();
  const timestamp = (key === 'date' && table === 'ActivityLogs') ||
    /(?:_at|_time|timestamp)$/.test(key);
  if (timestamp) return Utilities.formatDate(value, tz, 'yyyy-MM-dd HH:mm:ss');
  if (DATE_ONLY_KEYS_.has(key)) return Utilities.formatDate(value, tz, 'yyyy-MM-dd');
  return value;
}

var syncRowsCacheEnabled_ = false;
var syncRowsCache_ = Object.create(null);
function rows_(name,includeVoided) {
  const cacheKey=String(name)+':'+(includeVoided?'1':'0');
  if(syncRowsCacheEnabled_ && Object.prototype.hasOwnProperty.call(syncRowsCache_,cacheKey)) return syncRowsCache_[cacheKey];
  const sh=sheetRaw_(name);
  if(!sh || sh.getLastRow()<2) {
    if(syncRowsCacheEnabled_) syncRowsCache_[cacheKey]=[];
    return [];
  }
  const lastRow=sh.getLastRow(), lastCol=sh.getLastColumn();
  const headers=sh.getRange(1,1,1,lastCol).getDisplayValues()[0].map(h=>String(h||'').trim());
  const dataRng=sh.getRange(2,1,lastRow-1,lastCol);
  const values=dataRng.getValues();
  // Precompute header metadata and resolve spreadsheet timezone once per sheet read (not per cell).
  const activeCols=[];
  let hasTextIdCol=false;
  for(let j=0;j<headers.length;j++){
    const h=headers[j];
    if(!h) continue;
    const key=h.toLowerCase();
    const dateMode=(key==='date'&&name==='ActivityLogs')||/(?:_at|_time|timestamp)$/.test(key)?2:(DATE_ONLY_KEYS_.has(key)?1:0);
    const isTextId=TEXT_ID_KEYS_.has(key);
    if(isTextId) hasTextIdCol=true;
    activeCols.push({j:j,h:h,dateMode:dateMode,isTextId:isTextId});
  }
  const displays=hasTextIdCol && typeof dataRng.getDisplayValues==='function' ? dataRng.getDisplayValues() : null;
  let tz='';
  // Utilities.formatDate is a slow service call and the same dates repeat on thousands of rows.
  const formatted=Object.create(null);
  const result=[],everything=[];
  for(let i=0;i<values.length;i++){
    const v=values[i];
    const obj={};
    let hasValue=false;
    for(let c=0;c<activeCols.length;c++){
      const col=activeCols[c];
      let val=v[col.j];
      if(col.dateMode!==0 && (val instanceof Date) && Number.isFinite(val.getTime())){
        if(!tz) tz=sheetTimeZone_();
        const memo=col.dateMode+':'+val.getTime();
        val=formatted[memo]||(formatted[memo]=Utilities.formatDate(val,tz,col.dateMode===2?'yyyy-MM-dd HH:mm:ss':'yyyy-MM-dd'));
      } else if(col.isTextId && typeof val==='number' && displays){
        const dVal=String(displays[i][col.j]||'').trim();
        if(dVal && !/[eE][+\-]/.test(dVal)) val=dVal;
      }
      obj[col.h]=val;
      if(!hasValue && val!=='' && val!==undefined) hasValue=true;
    }
    if(!hasValue) continue;
    const entry={row:i+2,obj:obj};
    everything.push(entry);
    if(includeVoided || !truthy_(obj.voided)) result.push(entry);
  }
  if(syncRowsCacheEnabled_){
    // Both variants come from this one read (shared row objects), so the other one costs nothing later.
    syncRowsCache_[String(name)+':1']=includeVoided?result:everything;
    syncRowsCache_[String(name)+':0']=includeVoided?everything.filter(x=>!truthy_(x.obj.voided)):result;
  }
  return result;
}

function findRow_(name,id) {
  const all=rows_(name);
  for(let i=0;i<all.length;i++) if(String(all[i].obj.id)===String(id)) return all[i];
  return null;
}

// Write by header name, not physical column order. Older deployments may have
// appended newer columns at the end of a sheet, so positional writes can update
// the wrong fields while still returning success.
/** Forget the per-request row cache of a sheet after writing to it (the cache is only on during sync / batches). */
function rowsCacheDrop_(name){delete syncRowsCache_[String(name)+':0'];delete syncRowsCache_[String(name)+':1'];}
/** After updating one row, patch the cached copy instead of dropping the whole sheet: re-reading a big sheet after every
 *  write made a batch of 50 matches take minutes. Falls back to dropping when the change may add/remove the row. */
function rowsCachePatch_(name,row,obj){
  if(obj.voided!==undefined){
    if(truthy_(obj.voided)){
      const list0=syncRowsCache_[String(name)+':0'];
      if(list0){const idx=list0.findIndex(x=>x.row===row);if(idx>=0)list0.splice(idx,1);}
      const list1=syncRowsCache_[String(name)+':1'];
      if(list1){const hit=list1.find(x=>x.row===row);if(hit)Object.keys(obj).forEach(h=>{hit.obj[h]=obj[h];});}
      return;
    }
    rowsCacheDrop_(name);return;
  }
  ['0','1'].forEach(k=>{
    const list=syncRowsCache_[String(name)+':'+k];if(!list)return;
    const hit=list.find(x=>x.row===row);
    if(hit)Object.keys(obj).forEach(h=>{hit.obj[h]=obj[h];});
  });
}
/** While a bank_batch/outbox_batch runs, row updates are collected here and written column by column at the end:
 *  {sheetName:{colIndex:{rowNumber:value}}}. Each Sheets call costs ~0.2-0.4 s, so 50 matches done cell by cell
 *  took ~3 minutes; collected, the whole batch needs about a dozen calls. null = write immediately. */
var deferredWrites_=null,deferredHeaders_={};
function flushDeferredWritesFor_(name){
  if(bulkAppend_&&bulkAppend_[name])flushBulkAppend_();
  if(!deferredWrites_||!deferredWrites_[name])return;
  const sh=sheetRaw_(name),lastRow=sh.getLastRow();
  if(lastRow>=2){
    const cols=deferredWrites_[name];
    Object.keys(cols).forEach(c=>{
      const cells=cols[c],rng=sh.getRange(2,Number(c)+1,lastRow-1,1),vals=rng.getValues();
      Object.keys(cells).forEach(r=>{const idx=Number(r)-2;if(idx>=0&&idx<vals.length)vals[idx][0]=cells[r];});
      rng.setValues(vals);
    });
  }
  delete deferredWrites_[name];
}
function flushDeferredWrites_(){
  const dw=deferredWrites_;deferredWrites_=null;deferredHeaders_={};
  if(!dw)return;
  Object.keys(dw).forEach(name=>{
    const sh=sheetRaw_(name),lastRow=sh.getLastRow();if(lastRow<2)return;
    Object.keys(dw[name]).forEach(c=>{
      const cells=dw[name][c],rng=sh.getRange(2,Number(c)+1,lastRow-1,1),vals=rng.getValues();
      Object.keys(cells).forEach(r=>{const idx=Number(r)-2;if(idx>=0&&idx<vals.length)vals[idx][0]=cells[r];});
      rng.setValues(vals);
    });
  });
}
/** Writes the given values (canonical column order) into one row. Cells whose value is already identical are
 *  skipped: every setValue is a separate slow Sheets call and the script lock is held meanwhile. */
function updateRow_(name,row,values) {
  const canonical=HEADERS[name]||[];
  const deferred=!!deferredWrites_;
  let sh=null;
  let headers=deferred?deferredHeaders_[name]:null;
  if(!headers){
    sh=deferred?sheetRaw_(name):sheet_(name);
    headers=sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getDisplayValues()[0].map(h=>String(h||'').trim());
    if(deferred)deferredHeaders_[name]=headers;
  }
  const plan=[];
  values.forEach((value,index)=>{
    const header=canonical[index];
    if(!header) return;
    let col=headers.indexOf(header);
    if(col<0){
      sh=sh||sheet_(name);
      col=sh.getLastColumn();
      sh.getRange(1,col+1).setValue(header);
      headers.push(header);
    }
    plan.push([col,value,header]);
  });
  if(!plan.length) return;
  const same=(cur,value)=>cur!==undefined&&!(cur instanceof Date)&&value!==null&&typeof value!=='object'&&value!==undefined&&String(cur)===String(value);
  if(deferred){
    const list=syncRowsCache_[name+':0']||syncRowsCache_[name+':1']||[];
    const cached=list.find(x=>x.row===row);
    if(cached){
      const dw=deferredWrites_[name]=deferredWrites_[name]||{};
      plan.forEach(x=>{
        if(same(cached.obj[x[2]],x[1])) return;
        (dw[x[0]]=dw[x[0]]||{})[row]=x[1];
      });
      const patchD={};plan.forEach(x=>{patchD[x[2]]=x[1];});
      rowsCachePatch_(name,row,patchD);
      return;
    }
  }
  sh=sh||sheet_(name);
  const width=Math.max.apply(null,plan.map(x=>x[0]))+1;
  const old=sh.getRange(row,1,1,width).getValues()[0];
  plan.forEach(x=>{
    if(same(old[x[0]],x[1])) return;
    sh.getRange(row,x[0]+1).setValue(x[1]);
  });
  const patch={};plan.forEach(x=>{patch[x[2]]=x[1];});
  rowsCachePatch_(name,row,patch);
}

/** allowApproved: مدیر ارشد می‌تواند سند تأییدشده را حذف کند (به‌جز سند تطبیق‌شده با بانک). */
function softDeleteBySource_(name,id,allowApproved) {
  const hit=findRow_(name,id);
  if(hit) {
    const r=hit.obj;
    if(allowApproved) assertEditableForEdit_(name,r); else assertEditable_(name,r);
    voidRecord_(name,hit.row);
  }
}

function softDeleteTransaction_(sourceId,sourceType,allowApproved) {
  rows_('Transactions').forEach(x=>{
    if(String(x.obj.source_id)===String(sourceId)&&(sourceType==='expense'?x.obj.kind==='expense':['payment','debt'].indexOf(x.obj.kind)>=0)) {
      const r=x.obj;
      if(allowApproved) assertEditableForEdit_('Transactions',r); else assertEditable_('Transactions',r);
      voidRecord_('Transactions',x.row);
    }
  });
}

function parseBody_(e) {
  if(!e || !e.postData || !e.postData.contents) return {};
  try { return JSON.parse(e.postData.contents); }
  catch(_) { return e.parameter || {}; }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sha256_(s) {
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8);
  return bytes.map(b=>('0'+(b&0xff).toString(16)).slice(-2)).join('');
}

function now_() {
  return Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd HH:mm:ss');
}

function date_(v) {
  if(v instanceof Date)return Utilities.formatDate(v,Session.getScriptTimeZone(),'yyyy-MM-dd');
  const s=String(v||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw new Error('تاریخ معتبر به صورت YYYY-MM-DD الزامی است.');
  const d=new Date(s+'T12:00:00Z');
  if(isNaN(d.getTime())||d.toISOString().slice(0,10)!==s)throw new Error('روز/ماه تاریخ معتبر نیست.');
  return s;
}

function amount_(v) {
  const s=String(v==null?'':v).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[,٬\s]/g,'');
  if(!/^\d+$/.test(s))throw new Error('مبلغ باید عدد صحیح و مثبت باشد.');
  const n=Number(s);
  if(!Number.isSafeInteger(n)||n<=0)throw new Error('مبلغ نامعتبر است.');
  return n;
}

function digits_(s) {
  return String(s)
    .replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[^\d]/g,'');
}

function schoolName_(id) {
  const hit=findRow_('Schools',id);
  return hit ? String(hit.obj.name) : String(id);
}

// Supports one school ID or a comma/semicolon-separated list (e.g. "5,6").
function userSchoolIds_(u){
  return String(u && u.school_id !== undefined ? u.school_id : '').split(/[;,，；]/).map(x=>String(x).trim()).filter(Boolean);
}
function userCanAccessSchool_(u,schoolId){
  if(!u || u.role==='senior' || u.role==='admin') return true;
  return userSchoolIds_(u).indexOf(String(schoolId))>=0;
}
