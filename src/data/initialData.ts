import {
  School,
  User,
  Student,
  Transaction,
  Cheque,
  ExpenseCategory,
  BankTransaction,
  SeniorMessage,
  ActivityLog,
  SmsLog,
  StaffWorkLog,
  PayrollPayment,
  BankAccount,
  ManagerFeedback,
} from '../types';

export const INITIAL_SCHOOLS: School[] = [
  { id: 1, name: 'دبستان غیر دولتی نور ۱', code: 'NOOR1', type: 'دبستان غیر دولتی پسرانه', active: true, moeen_code: 3, expense_kol_code: 68, income_moeen_code: 1, tafsili_code: '101' },
  { id: 2, name: 'دبستان غیر دولتی نور ۲', code: 'NOOR2', type: 'دبستان غیر دولتی پسرانه', active: true, moeen_code: 4, expense_kol_code: 69, income_moeen_code: 2, tafsili_code: '102' },
  { id: 3, name: 'دبستان غیر دولتی تبیان ۱', code: 'TEBYAN1', type: 'دبستان غیر دولتی دخترانه', active: true, moeen_code: 1, expense_kol_code: 70, income_moeen_code: 3, tafsili_code: '103' },
  { id: 4, name: 'دبستان غیر دولتی تبیان ۲', code: 'TEBYAN2', type: 'دبستان غیر دولتی دخترانه', active: true, moeen_code: 2, expense_kol_code: 71, income_moeen_code: 4, tafsili_code: '104' },
  { id: 5, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی مرکزی صبح', code: 'MAHD_S', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 10, expense_kol_code: 73, income_moeen_code: 10, tafsili_code: '105' },
  { id: 6, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی مرکزی عصر', code: 'MAHD_E', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 11, expense_kol_code: 75, income_moeen_code: 8, tafsili_code: '106' },
  { id: 7, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی ابراهیم خلیل', code: 'MAHD_IK', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 12, expense_kol_code: 76, income_moeen_code: 5, tafsili_code: '107' },
  { id: 8, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی منظریه', code: 'MAHD_MN', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 9, expense_kol_code: 74, income_moeen_code: 9, tafsili_code: '108' },
  { id: 9, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی سروستان', code: 'MAHD_SR', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 14, expense_kol_code: 78, income_moeen_code: 7, tafsili_code: '109' },
  { id: 10, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی تبیان ۲', code: 'MAHD_T2', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 2, expense_kol_code: 81, income_moeen_code: 4, tafsili_code: '110' },
  { id: 11, name: 'مهدالرضا(علیه‌السلام) شعبه‌ی برهان', code: 'MAHD_BORHAN', type: 'مهدالرضا(ع) و پیش‌دبستانی', active: true, moeen_code: 13, expense_kol_code: 77, income_moeen_code: 6, tafsili_code: '111' },
];

export const INITIAL_USERS: User[] = [];

export const INITIAL_CATEGORIES: ExpenseCategory[] = [
  { id: '1', name: 'قبض آب', active: true },
  { id: '2', name: 'قبض برق', active: true },
  { id: '3', name: 'قبض گاز', active: true },
  { id: '4', name: 'قبض تلفن', active: true },
  { id: '5', name: 'اینترنت', active: true },
  { id: '6', name: 'هزینه ی پذیرایی مدرسه', active: true },
  { id: '7', name: 'هزینه ی عمرانی مدرسه', active: true },
  { id: '8', name: 'هزینه ی تخفیف', active: true },
  { id: '9', name: 'هزینه های متفرقه', active: true },
  { id: '10', name: 'کارمزد بانک', active: true },
];

export const INITIAL_STUDENTS: Student[] = [];

export const INITIAL_TRANSACTIONS: Transaction[] = [];

export const INITIAL_CHEQUES: Cheque[] = [];

export const INITIAL_BANK_TRANSACTIONS: BankTransaction[] = [];

export const INITIAL_MESSAGES: SeniorMessage[] = [];

export const INITIAL_ACTIVITY_LOGS: ActivityLog[] = [];

export const INITIAL_SMS_LOGS: SmsLog[] = [];

export { INITIAL_STAFF } from './initialStaff';

export const INITIAL_WORK_LOGS: StaffWorkLog[] = [];

export const INITIAL_PAYROLL: PayrollPayment[] = [];

export const INITIAL_BANK_ACCOUNTS: BankAccount[] = [];

export const INITIAL_FEEDBACKS: ManagerFeedback[] = [];

