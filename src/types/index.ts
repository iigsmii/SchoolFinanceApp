export interface User {
  id: number;
  username: string;
  name: string;
  gender?: 'male' | 'female';
  role: 'senior' | 'admin' | 'manager';
  school_id?: number;
  school_ids?: number[];
  school_name?: string;
  active: boolean;
  password?: string;
  petty_cash_card?: string; // شماره ۱۶ رقمی کارت تن‌خواه مدیر
  petty_cash_bank?: string; // نام بانک کارت تن‌خواه
  petty_cash_shaba?: string; // شماره شبای کارت تن‌خواه
  petty_cash_limit?: number; // سقف مجاز تن‌خواه به ریال
  petty_cash_balance?: number; // مانده تخمینی تن‌خواه به ریال
}

export interface School {
  id: number;
  name: string;
  code: string;
  type?: string;
  active: boolean;
  moeen_code?: number; // کد معین در حساب کل ۶۷ (گردش حساب شهریه دانش‌آموزان)
  expense_kol_code?: number; // کد کل اختصاصی هزینه‌های مدرسه (۶۸، ۶۹، ۷۰، ۷۱ و...)
  income_moeen_code?: number; // کد معین در حساب کل ۴۰ (درآمدهای مردمی و شهریه)
  tafsili_code?: string; // کد تفصیلی در حسابداری پارسیان
  petty_cash_card?: string;
  pos_terminal_number?: string;
}

export interface Student {
  id: number;
  name: string;
  grade: string;
  class_name?: string;
  father_name?: string;
  phone: string;
  father_phone?: string;
  mother_phone?: string;
  home_phone?: string;
  national_id: string;
  shenasname_serial?: string;
  birth_date?: string;
  birth_place?: string;
  gender?: string;
  address?: string;
  postal_code?: string;
  notes?: string;
  school_id: number;
  school_name?: string;
  active: boolean;
  needs_fix?: boolean;
  parsian_code?: string;
  created_at?: string;
}

export interface Transaction {
  id: number;
  date: string; // ISO yyyy-MM-dd
  jalali_date?: string;
  school_id: number;
  school_name?: string;
  tafsili_code?: string; // کد تفصیلی مدرسه در سند هزینه/تراکنش
  student_id?: number;
  student_name?: string;
  student_grade?: string;
  kind: 'شهریه' | 'شهریه_بدهی' | 'هزینه' | 'دریافت متفرقه' | 'تخفیف_شهریه' | 'تسویه_مدیر' | 'کمک به مجموعه';
  amount: number;
  debit: number;
  credit: number;
  payment_method?: string; // 'پول نقد' | 'کارت به کارت' | 'کارت خوان' | 'چک' | 'کارت تن‌خواه' | 'تخفیف / بورسیه'
  payment_source?: 'bank' | 'own' | 'petty_cash' | string; // 'petty_cash' = کارت تن‌خواه مدیر
  petty_cash_card?: string;
  is_bank_fee?: boolean; // کارمزد بانکی
  tracking_code?: string;
  pos_terminal_number?: string;
  debt_item_type?: 'tuition' | 'service' | 'food' | 'uniform' | 'activity' | 'books' | 'other';
  installment_index?: number;
  total_installments?: number;
  discount_reason?: string;
  comment?: string;
  description?: string;
  expense_category_id?: string | number;
  expense_category_name?: string;
  reconciled?: boolean;
  review_status?: 'pending' | 'approved' | 'rejected' | 'delete_pending';
  rejection_reason?: string;
  registered_by?: number | string;
  attachment_url?: string;
  source_id?: number;
  bank_transaction_id?: number;
  linked_account_name?: string;
}

export interface Cheque {
  id: number;
  sayad_id?: string; // 16 digits (اختیاری در چک غیر صیادی و قرض‌الحسنه)
  cheque_number?: string; // شماره سریال برگه چک
  bank_name?: string; // بانک صادرکننده چک (ملی، ملت، صادرات، رسالت و...)
  cheque_type?: 'sayad' | 'non_sayad' | 'gharzolhasane' | 'guarantee'; // نوع چک: صیادی، غیر صیادی، قرض‌الحسنه، ضمانتی
  cheque_purpose?: 'tuition' | 'guarantee' | 'staff_guarantee' | 'general'; // بابت: شهریه، ضمانت و...
  issuer_name?: string; // نام صادرکننده یا صاحب حساب
  student_id?: number;
  student_name?: string;
  school_id: number;
  school_name: string;
  amount: number;
  due_date: string; // ISO yyyy-MM-dd
  issue_date: string;
  received_confirmed: boolean;
  in_favor_confirmed: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'paid' | 'bounced' | 'returned';
  note?: string;
  attachment_url?: string;
  // چرخه‌ی وصول: تأییدشده ← سرحساب (on_account) ← وصول شد (cleared) / وصول نشد (not_cleared) ← واریز به بانک ← تطبیق بانک
  collection_status?: '' | 'on_account' | 'cleared' | 'not_cleared' | 'returned';
  on_account_date?: string; // ISO
  deposit_bank_account_id?: number; // حساب بانکی که چک به آن سرحساب شده
  cleared_date?: string; // ISO
  bank_reconciled?: boolean; // با ردیف صورتحساب بانک تطبیق خورده است
  return_date?: string; // ISO؛ تاریخ عودت چک به صاحبش
  return_reason?: string;
  created_by?: string; // شناسه‌ی ثبت‌کننده (برای مجوز ویرایش)
  return_reversed?: boolean; // پرداخت شهریه‌ی چک هنگام عودت از دفتر برگشت خورده است (برای اسناد)
  tuition_id?: number; // شناسه‌ی پرداخت شهریه‌ی ساخته‌شده از این چک (= شناسه‌ی تراکنش دفتر)
}

export interface ExpenseCategory {
  id: string;
  name: string;
  active: boolean;
}

export interface BankTransaction {
  id: number;
  date: string;
  school_id: number;
  school_name?: string;
  amount: number;
  tracking_code: string;
  bank_account: string;
  description?: string;
  reconciled: boolean;
  matched_transaction_id?: number;
  direction?: 'deposit' | 'withdrawal' | 'pos_sale' | 'unknown';
  balance?: number;
  card_number?: string; // سازگاری با نسخه‌های قبلی
  source_card_number?: string; // شماره کارت مبدأ
  destination_card_number?: string; // شماره کارت مقصد
  terminal_number?: string;
  reference_number?: string;
  pos_reference_code?: string;
  fee_amount?: number;
  account_suffix?: string;
  transaction_time?: string;
  settlement_date?: string;
  assigned_student_id?: number;
  assigned_student_name?: string;
  assigned_purpose?: string;
  matched_manager_id?: number;
}

export interface SeniorMessage {
  id: string;
  message: string;
  created_at: string;
  author_name: string;
}

export type FeedbackType = 'bug' | 'suggestion' | 'criticism' | 'question';
export type FeedbackPriority = 'normal' | 'important' | 'urgent';
export type FeedbackStatus = 'pending' | 'in_progress' | 'resolved' | 'acknowledged';

export interface ManagerFeedback {
  id: string; // e.g. "FB-1742081234"
  tracking_code: string; // e.g. "PR-4892"
  type: FeedbackType;
  title: string;
  description: string;
  priority: FeedbackPriority;
  status: FeedbackStatus;
  user_id: number;
  user_name: string;
  school_id: number;
  school_name: string;
  created_at: string; // ISO date
  created_at_jalali: string; // e.g. "1403/08/04"
  attachment_url?: string; // Optional screenshot or photo
  device_info?: string; // e.g. "اندروید APK (v2.16.0)"
  senior_reply?: string; // پاسخ مدیر ارشد
  senior_reply_at?: string; // تاریخ پاسخ
}

export interface ActivityLog {
  id: string;
  user_id: number;
  user_name: string;
  school_id?: number;
  school_name?: string;
  action: string;
  description: string;
  entity_type?: string;
  entity_id?: string | number;
  date: string;
}

export interface SmsLog {
  id: string;
  kind?: 'tuition' | 'announcement' | 'staff';
  student_id: number;
  student_name: string;
  school_id?: number;
  school_name?: string;
  grade?: string;
  recipient?: 'mother' | 'father';
  phone: string;
  amount: number;
  overdue_days: number;
  message: string;
  sent_at: string;
  sent_by?: string;
  sent_by_id?: number;
  status: 'sent' | 'delivered' | 'failed';
  error?: string;
}

export interface SmsConfig {
  sendMethod?: 'sim' | 'panel';
  defaultRecipient?: 'all' | 'mothers' | 'fathers' | 'both';
  provider: 'kavenegar' | 'faraz' | 'mellipayamak' | 'magfa' | 'custom';
  apiKey: string;
  senderNumber: string;
  apiUrl: string;
  patternCode: string;
  enabled: boolean;
  autoSendOnDebt: boolean;
  smsTemplate: string;
}

export interface StaffMember {
  id: number;
  school_id: number; // مدرسه اصلی / پیش‌فرض
  school_ids?: number[]; // شناسه‌های تمام مدارس فعال برای پرسنل چندمدرسه‌ای
  school_name?: string;
  school_names?: string[];
  is_all_schools?: boolean; // فعال در کل مجموعه
  photo_url?: string; // تصویر پرسنلی (DataURL یا لینک گوگل درایو)
  name: string;
  father_name?: string;
  national_id: string;
  birth_date?: string; // تاریخ تولد
  id_number?: string; // شماره شناسنامه
  personnel_code?: string; // کد پرسنلی آموزش و پرورش
  marital_status?: string; // وضعیت تاهل
  spouse_alive?: string; // همسر در قید حیات
  children_count?: number; // تعداد فرزند
  unmarried_daughters?: number; // تعداد فرزندان دختر مجرد
  under18_sons?: number; // تعداد فرزندان پسر مجرد زیر ۱۸ سال
  education_degree?: string; // مدرک تحصیلی
  education_field?: string; // رشته تحصیلی
  experience_years?: string; // سابقه کار تا پایان شهریور ۱۴۰۵
  hire_year?: number; // سال شروع همکاری با مدرسه (شمسی)
  seniority_monthly_amount?: number; // مبلغ ماهانه پایه سنوات مصوب سال جاری (ریال)
  weekly_hours?: string; // ساعت تدریس هفتگی
  teaching_grade?: string; // پایه تدریس
  student_count?: string; // تعداد دانش‌آموزان
  private_teaching?: string; // تدریس خصوصی / چند کلاس
  phone: string;
  home_phone?: string;
  eitaa_phone?: string;
  shad_phone?: string;
  address?: string;
  role_title: string; // e.g. 'معلم قرآن', 'آموزگار پایه سوم', 'معاون آموزشی', 'مربی ورزش', 'کادر اداری'
  contract_type: 'hourly' | 'monthly' | 'session'; // ساعتی، ماهانه، جلسه‌ای
  hourly_rate: number; // نرخ هر ساعت کارکرد به ریال
  base_salary: number; // حقوق پایه ماهانه به ریال
  insurance_employer_share: number; // سهم بیمه کارفرما
  insurance_employee_share: number; // سهم بیمه کارمند (کسر از حقوق)
  bank_card_or_sheba?: string; // شماره کارت بانکی
  bank_account_number?: string; // شماره حساب بانک ملی
  sheba_number?: string; // شماره شبا
  total_insurance_years?: string; // کل سابقه بیمه
  quran_school_insurance_years?: string; // سابقه بیمه در مدرسة القرآن
  insurance_code?: string; // کد بیمه
  kol_code?: string; // کد کل حسابداری پارسیان
  moeen_code?: string; // کد معین حسابداری پارسیان
  tafsili_code?: string; // کد تفصیلی حسابداری پارسیان
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface StaffWorkLog {
  id: number;
  staff_id: number;
  staff_name: string;
  school_id: number;
  school_name?: string;
  month_name: string; // e.g. 'مهر ۱۴۰۳'
  work_hours: number; // ساعت کارکرد عادی
  overtime_hours: number; // ساعات اضافه کار
  sessions_count?: number; // تعداد جلسات تدریس
  absent_hours?: number; // ساعات غیبت یا کسر کار
  leave_paid_hours?: number; // مرخصی با حقوق (ساعت)
  leave_unpaid_hours?: number; // مرخصی بدون حقوق (ساعت)
  seniority_monthly_amount?: number; // snapshot پایه سنوات همان سال در زمان تأیید کارکرد
  recorded_by: string;
  date: string;
  notes?: string;
}

export interface PayrollPayment {
  id: number;
  staff_id: number;
  staff_name: string;
  school_id: number;
  school_name?: string;
  month_name: string;
  payment_type: 'salary' | 'insurance' | 'bonus' | 'advance'; // پرداخت حقوق، پرداخت بیمه، پاداش، مساعده
  gross_amount: number; // ناخالص حقوق
  insurance_deduction: number; // کسر بیمه
  net_paid_amount: number; // خالص پرداختی
  payment_date: string; // تاریخ پرداخت
  tracking_code: string; // شماره پیگیری واریز
  source: 'bank' | 'own'; // پرداخت از حساب مدرسه یا مدیر
  attachment_url?: string; // تصویر رسید پرداخت
  notes?: string;
  created_at: string;
}

export interface AnnouncementSmsLog {
  id: string;
  campaign: string;
  phone: string;
  student_name: string;
  school_id?: number;
  school_name: string;
  grade: string;
  recipient: 'mother' | 'father';
  status: 'accepted' | 'failed';
  error?: string;
  sent_at: string;
  sent_by: string;
  sent_by_id?: number;
}

export type ScreenType =
  | 'dashboard'
  | 'finance_overview'
  | 'students'
  | 'tuition'
  | 'debtors'
  | 'cheque_list'
  | 'cheques'
  | 'expenses'
  | 'transactions'
  | 'statement'
  | 'claim'
  | 'report'
  | 'activity'
  | 'settings'
  | 'outbox'
  | 'google_settings'
  | 'bank'
  | 'bank_todo'
  | 'bank_accounts'
  | 'managers'
  | 'schools'
  | 'export'
  | 'messages'
  | 'sms_reminders'
  | 'announcements'
  | 'staff'
  | 'transfers_loans'
  | 'feedback'
  | 'tutorial';

export interface BankAccount {
  id: number;
  name: string; // عنوان نمایشی حساب e.g. 'حساب اصلی شهریه - بانک ملی'
  bank_name: string; // نام بانک
  branch_name?: string; // نام یا کد شعبه
  account_number: string; // شماره حساب
  card_number?: string; // شماره ۱۶ رقمی کارت بانکی
  sheba_number?: string; // شماره شبا IR
  school_id: number; // مدرسه اصلی/قدیمی؛ برای سازگاری نسخه‌های قبلی حفظ می‌شود
  school_ids?: number[]; // همه مراکز مجاز برای استفاده از این حساب مشترک
  school_name?: string;
  pos_terminal_number?: string; // شماره پایانه پوز
  kol_code: string; // کد کل حسابداری پارسیان (پیش‌فرض 10)
  moeen_code: string; // کد معین حسابداری پارسیان
  tafsili_code?: string; // کد تفصیلی
  initial_balance?: number; // مانده آغازین به ریال
  is_active: boolean;
  notes?: string;
  created_at?: string;
}

export interface JournalEntryRow {
  row_number: number;
  doc_number: number;
  date_jalali: string; // YYYY/MM/DD
  kol_code: string;
  kol_name: string;
  moeen_code: string;
  moeen_name: string;
  tafsili_code: string;
  tafsili_name: string;
  description: string;
  debit: number;
  credit: number;
  tracking_code?: string;
  school_id: number;
  school_name: string;
  source_type: 'tuition_debt' | 'tuition_payment' | 'expense' | 'cheque' | 'discount' | 'bank_sync' | 'claim_settlement' | 'complex_contribution';
  source_id: number;
}

export interface ParsianJournalEntry {
  doc_number: number;
  date_jalali: string;
  date_iso: string;
  school_id: number;
  school_name: string;
  source_type: 'tuition_debt' | 'tuition_payment' | 'expense' | 'cheque' | 'discount' | 'bank_sync' | 'claim_settlement' | 'complex_contribution';
  source_id: number;
  description: string;
  rows: JournalEntryRow[];
  total_debit: number;
  total_credit: number;
  is_balanced: boolean;
}

export interface ParsianCodingConfig {
  kol_receivable: string; // حساب‌های دریافتنی (دانش‌آموزان) - پیش‌فرض 11
  kol_bank: string;       // موجودی نقد و بانک - پیش‌فرض 10
  kol_cheques: string;    // اسناد دریافتنی (چک‌ها) - پیش‌فرض 12
  kol_income: string;     // درآمد شهریه - پیش‌فرض 70
  kol_discount: string;   // تخفیفات شهریه - پیش‌فرض 71
  kol_expense: string;    // هزینه‌های عمومی و اداری - پیش‌فرض 60
  kol_petty_cash: string; // حساب تنخواه گردان مدیران - پیش‌فرض 20
  kol_payable: string;    // حساب‌های پرداختنی - پیش‌فرض 21
}


// تسویه طلب مدیر (پرداخت مدرسه به مدیری که هزینه را از جیب خودش داده)
export interface ClaimSettlement {
  id: number | string;
  date: string; // ISO
  school_id?: number | string;
  manager_id: number | string;
  manager_name?: string;
  amount: number;
  tracking_code?: string;
  expense_ids: string[]; // شناسه‌ی هزینه‌ها در سرور
  note?: string;
  transaction_id?: number;
  bank_transaction_id?: number;
  reconciled?: boolean;
  attachment_url?: string;
}

// ===== انتقال بین بانکی و قرض‌دهی / بازپرداخت (فقط مدیر ارشد) =====
export type TreasuryMovementType =
  | 'transfer'           // جابه‌جایی بین دو حساب بانکی مجموعه
  | 'loan_given'         // قرض پرداخت‌شده به شخص/مجموعه (طلب ما)
  | 'loan_repaid'        // بازپرداخت قرض دریافت‌شده (کاهش طلب ما)
  | 'loan_received'      // قرض دریافت‌شده از شخص/مجموعه (بدهی ما)
  | 'loan_debt_repaid';  // بازپرداخت قرض دریافتی (کاهش بدهی ما)

export interface TreasuryMovement {
  id: string;
  type: TreasuryMovementType;
  date: string; // ISO yyyy-MM-dd
  amount: number; // ریال (همیشه مثبت)
  tracking_code?: string;
  note?: string;
  // برای انتقال بین بانکی
  from_bank_account_id?: number;
  from_bank_account_name?: string;
  to_bank_account_id?: number;
  to_bank_account_name?: string;
  // برای قرض‌دهی / بازپرداخت
  counterparty_name?: string;
  counterparty_phone?: string;
  bank_account_id?: number;
  bank_account_name?: string;
  parent_loan_id?: string; // لینک بازپرداخت به قرض اصلی
  due_date?: string; // سررسید بازپرداخت (اختیاری)
  // پیوند به ردیف‌های صورتحساب بانک (بدون ایجاد درآمد/هزینه واقعی)
  from_bank_tx_id?: number;
  to_bank_tx_id?: number;
  bank_tx_id?: number;
  created_by_name?: string;
  created_at: string;
  updated_at?: string;
}

// ===== آپلود PDF بیمه تأمین اجتماعی و سرشکن به تفکیک هر مدرسه و کارمند =====
export interface InsuranceSchoolSplit {
  school_id: number;
  school_name?: string;
  amount: number; // سهم این مدرسه به ریال
  percent?: number;
}

export interface InsurancePdfRow {
  row_id: string;
  row_number?: number;
  full_name: string;
  national_id?: string;
  insurance_code?: string;
  days_worked?: number;
  wage_rial?: number;
  employee_share_rial: number; // سهم بیمه شده (۷٪)
  employer_share_rial: number; // سهم کارفرما (۲۰٪)
  unemployment_rial: number;   // بیمه بیکاری (۳٪)
  total_rial: number;          // جمع بیمه این کارمند (ریال)
  // اتصال به پرسنل و مدارس
  staff_id?: number;
  staff_name?: string;
  match_confidence?: 'national_id' | 'insurance_code' | 'name' | 'manual' | 'none';
  school_id?: number;
  splits?: InsuranceSchoolSplit[]; // برای پرسنل چندمدرسه‌ای
  included: boolean;
}

export interface InsurancePdfBatch {
  id: string;
  month_name: string;
  payment_date: string; // ISO
  tracking_code: string;
  source: 'bank' | 'own';
  file_name?: string;
  pdf_total_rial: number;       // جمع کل استخراج‌شده از PDF
  actual_paid_rial: number;     // مبلغ واقعی پرداخت‌شده یکجا (فیش)
  expense_mode: 'per_school' | 'per_staff'; // یک سند هزینه تجمیعی به ازای هر مدرسه یا سند جداگانه هر کارمند
  rows: InsurancePdfRow[];
  school_totals: Array<{ school_id: number; school_name: string; amount: number; count: number }>;
  created_by_name?: string;
  created_at: string;
}

