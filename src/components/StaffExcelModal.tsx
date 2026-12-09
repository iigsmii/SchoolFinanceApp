import React, { useState, useRef } from 'react';
import SchoolSelect from './SchoolSelect';
import { useBackClose } from '../hooks/useBackClose';
import * as XLSX from 'xlsx';
import { StaffMember, School } from '../types';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  Download,
  X,
  Check,
} from 'lucide-react';
import { formatRial, latinDigits } from '../utils/jalali';
import { resolveSchoolIdFromSheetSchool } from '../utils/staffHelpers';

interface StaffExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools: School[];
  defaultSchoolId: number;
  onImport: (staffList: Omit<StaffMember, 'id'>[]) => void;
  accentColor: string;
}

interface ParsedStaffRow extends Omit<StaffMember, 'id'> {
  schoolDisplay: string;
  valid: boolean;
  notes: string[];
}

const clean = (s: unknown) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[\u200c\u200f\u202a-\u202e\s_.\-؟?()（）]/g, '');

const normalizePhoneCell = (raw: unknown): string => {
  const digits = latinDigits(String(raw || '')).replace(/\D/g, '');
  if (!digits || digits === '0') return '';
  if (digits.startsWith('0098') && digits.length >= 13) return '0' + digits.slice(4);
  if (digits.startsWith('98') && digits.length >= 11) return '0' + digits.slice(2);
  if (/^9\d{9}$/.test(digits)) return '0' + digits;
  if (/^31\d{8}$/.test(digits)) return '0' + digits;
  return digits;
};

const toInt = (raw: unknown): number => {
  const digits = latinDigits(String(raw || '')).replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
};

export const StaffExcelModal: React.FC<StaffExcelModalProps> = ({
  isOpen,
  onClose,
  schools,
  defaultSchoolId,
  onImport,
  accentColor,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ParsedStaffRow[]>([]);
  const [detectedColumns, setDetectedColumns] = useState<string[]>([]);
  const [fallbackSchoolId, setFallbackSchoolId] = useState<number>(defaultSchoolId || schools[0]?.id || 1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBackClose(isOpen, onClose);

  if (!isOpen) return null;

  const schoolMap = new Map<number, string>();
  schools.forEach((s) => schoolMap.set(Number(s.id), s.name));

  const handleProcessWorkbook = (wb: XLSX.WorkBook, name: string) => {
    setIsProcessing(true);
    setErrorMsg(null);
    try {
      const sheetName =
        wb.SheetNames.find((s) => {
          const c = clean(s);
          return c.includes('staff') || c.includes('معلم') || c.includes('پرسنل') || c.includes('کارکنان');
        }) || wb.SheetNames[0];

      const ws = wb.Sheets[sheetName];
      if (!ws) throw new Error('شیت مناسب در فایل اکسل یافت نشد.');

      const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
      if (rows.length < 2) throw new Error('فایل اکسل خالی است یا فقط یک سطر دارد.');

      const rawHeaders = (rows[0] || []).map((h) => String(h || '').trim());
      const headers = rawHeaders.map(clean);
      setDetectedColumns(rawHeaders.filter(Boolean));

      const findIdx = (keywords: string[]) =>
        headers.findIndex((h) => keywords.some((kw) => h.includes(clean(kw))));

      const nameIdx = findIdx(['نام و نام خانوادگی', 'نام کامل', 'نام خانوادگی', 'معلم', 'پرسنل', 'name', 'fullname']);
      const fatherIdx = findIdx(['نام پدر', 'پدر', 'father']);
      const nidIdx = findIdx(['کدملی', 'کد ملی', 'شماره ملی', 'شناسه ملی', 'national_id', 'nid', 'melli']);
      const birthIdx = findIdx(['تاریخ تولد', 'تولد', 'birth']);
      const idNumIdx = findIdx(['شماره شناسنامه', 'شناسنامه', 'id_number']);
      const persCodeIdx = findIdx(['کد پرسنلی', 'پرسنلی', 'personnel_code']);
      const maritalIdx = findIdx(['وضعیت تاهل', 'تاهل', 'marital']);
      const spouseAliveIdx = findIdx(['قید حیات', 'همسر', 'spouse_alive']);
      const childrenIdx = findIdx(['تعداد فرزند', 'فرزند', 'children_count']);
      const daughtersIdx = findIdx(['دختری که هنوز ازدواج', 'دختر مجرد', 'دختر']);
      const sonsIdx = findIdx(['فرندان پسری', 'فرزندان پسری', 'پسر زیر', 'زیر 18']);
      const degreeIdx = findIdx(['مدرک شما چیست', 'مدرک تحصیلی', 'مقطع تحصیلی', 'education_degree']);
      const fieldIdx = findIdx(['رشته تحصیلی', 'مدرک کسب کرده اید', 'education_field']);
      const expIdx = findIdx(['سابقه', 'شهریور 1405', 'experience']);
      const weeklyHoursIdx = findIdx(['چند ساعت تدریس', 'ساعت تدریس', 'ساعت هفتگی', 'weekly_hours']);
      const gradeIdx = findIdx(['پایه ای تدریس', 'پایه تدریس', 'teaching_grade']);
      const stuCountIdx = findIdx(['چند دانش آموز', 'تعداد دانش آموز', 'student_count']);
      const privateIdx = findIdx(['تدریس دارید', 'چند کلاس', 'private_teaching']);

      const phoneIdx = findIdx(['شماره تلفن همراه', 'شماره همراه', 'همراه', 'موبایل', 'تلفن', 'phone', 'mobile']);
      const homePhoneIdx = findIdx(['تلفن منزل', 'شماره منزل', 'ثابت', 'home_phone']);
      const eitaaIdx = findIdx(['ایتا', 'eitaa']);
      const shadIdx = findIdx(['شاد', 'shad']);
      const addrIdx = findIdx(['آدرس', 'نشانی', 'address']);

      const roleIdx = findIdx(['سمت', 'نقش', 'عنوان شغلی', 'پست', 'مسئولیت', 'role']);
      const schoolIdx = findIdx(['آموزشگاه', 'مدارس', 'مدرسه', 'نام مدرسه', 'واحد', 'school']);
      const contractIdx = findIdx(['نوع قرارداد', 'قرارداد', 'همکاری', 'contract']);
      const rateIdx = findIdx(['نرخ ساعتی', 'حق‌التدریس', 'دستمزد ساعتی', 'مبلغ ساعت', 'hourly_rate', 'rate']);
      const baseIdx = findIdx(['حقوق پایه', 'پایه حقوق', 'حقوق ثابت', 'حقوق ماهانه', 'salary', 'base']);
      const insEmpIdx = findIdx(['بیمه کارفرما', 'حق بیمه کارفرما', 'سهم کارفرما']);
      const insEmplyIdx = findIdx(['بیمه پرسنل', 'بیمه کارمند', 'سهم کارمند']);

      const bankCardIdx = findIdx(['شماره کارت', 'کارت بانک ملی', 'کارت', 'bank_card']);
      const bankAccIdx = findIdx(['شماره حساب', 'حساب بانک ملی', 'حساب', 'bank_account']);
      const shebaIdx = findIdx(['شبا', 'sheba', 'iban']);
      const totInsIdx = findIdx(['چند سال سابیقه بیمه', 'چند سال سابقه بیمه', 'کل سابقه بیمه', 'total_insurance']);
      const quranInsIdx = findIdx(['بیمه در مدرسه القرآن', 'سابقه بیمه در مدرسه']);
      const insCodeIdx = findIdx(['کد بیمه', 'insurance_code']);

      const kolIdx = findIdx(['کد کل', 'kol', 'kol_code']);
      const moeenIdx = findIdx(['کد معین', 'moeen', 'moeen_code']);
      const tafsiliIdx = findIdx(['کد تفصیلی', 'تفصیلی', 'tafsili', 'tafsili_code']);

      if (nameIdx === -1 && nidIdx === -1) {
        throw new Error('ستون‌های کلیدی (نام یا کد ملی) در فایل اکسل شناسایی نشدند.');
      }

      const results: ParsedStaffRow[] = [];

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0) continue;

        const name = String(row[nameIdx >= 0 ? nameIdx : 0] || '').trim();
        if (!name || name === 'نام و نام خانوادگی') continue;

        let nid = latinDigits(String(row[nidIdx >= 0 ? nidIdx : 1] || '')).replace(/\D/g, '');
        if (nid.length > 0 && nid.length < 10) nid = nid.padStart(10, '0');

        const phone = normalizePhoneCell(row[phoneIdx >= 0 ? phoneIdx : 2]);
        const role = String(row[roleIdx >= 0 ? roleIdx : 3] || 'آموزگار ابتدایی').trim() || 'آموزگار ابتدایی';

        let schoolIds: number[] = [fallbackSchoolId];
        let isAllSchools = false;
        if (schoolIdx >= 0 && row[schoolIdx]) {
          const rawSc = String(row[schoolIdx]).trim();
          const parts = rawSc.split(/[،,;+\/]+/).map((p) => p.trim()).filter(Boolean);
          const collected: number[] = [];
          for (const part of parts) {
            if (/^\d+$/.test(latinDigits(part))) {
              const idNum = Number(latinDigits(part));
              if (schoolMap.has(idNum)) collected.push(idNum);
              continue;
            }
            const res = resolveSchoolIdFromSheetSchool(part, role, name, schools);
            if (res.isAllSchools) {
              isAllSchools = true;
              break;
            }
            collected.push(...res.schoolIds);
          }
          if (isAllSchools) {
            schoolIds = schools.filter((s) => s.active !== false).map((s) => Number(s.id));
          } else if (collected.length > 0) {
            schoolIds = Array.from(new Set(collected));
          }
        }

        const schoolNames = isAllSchools
          ? ['در کل مجموعه']
          : schoolIds.map((sid) => schoolMap.get(sid) || `مدرسه ${sid}`);

        const hourly_rate = rateIdx >= 0 ? toInt(row[rateIdx]) : 0;
        const base_salary = baseIdx >= 0 ? toInt(row[baseIdx]) : 0;
        const insurance_employer_share = insEmpIdx >= 0 ? toInt(row[insEmpIdx]) : 0;
        const insurance_employee_share = insEmplyIdx >= 0 ? toInt(row[insEmplyIdx]) : 0;

        let contract_type: 'hourly' | 'monthly' | 'session' = 'hourly';
        if (contractIdx >= 0 && row[contractIdx]) {
          const cStr = String(row[contractIdx]);
          if (cStr.includes('ماه') || cStr.includes('ثابت')) contract_type = 'monthly';
          else if (cStr.includes('جلسه')) contract_type = 'session';
        } else if (base_salary > 0 && hourly_rate === 0) {
          contract_type = 'monthly';
        }

        const getStr = (idx: number) => (idx >= 0 ? String(row[idx] ?? '').trim() : '') || undefined;

        const notes: string[] = [];
        if (!nid || nid.length !== 10) notes.push('کد ملی نامعتبر یا ناقص');
        if (!phone || phone.length < 10) notes.push('تلفن ناقص');

        results.push({
          name,
          father_name: getStr(fatherIdx),
          national_id: nid,
          birth_date: birthIdx >= 0 ? latinDigits(String(row[birthIdx] ?? '')).trim() || undefined : undefined,
          id_number: idNumIdx >= 0 ? latinDigits(String(row[idNumIdx] ?? '')).trim() || undefined : undefined,
          personnel_code: persCodeIdx >= 0 ? latinDigits(String(row[persCodeIdx] ?? '')).trim() || undefined : undefined,
          marital_status: getStr(maritalIdx),
          spouse_alive: getStr(spouseAliveIdx),
          children_count: childrenIdx >= 0 ? toInt(row[childrenIdx]) : undefined,
          unmarried_daughters: daughtersIdx >= 0 ? toInt(row[daughtersIdx]) : undefined,
          under18_sons: sonsIdx >= 0 ? toInt(row[sonsIdx]) : undefined,
          education_degree: getStr(degreeIdx),
          education_field: getStr(fieldIdx),
          experience_years: getStr(expIdx),
          weekly_hours: getStr(weeklyHoursIdx),
          teaching_grade: getStr(gradeIdx),
          student_count: getStr(stuCountIdx),
          private_teaching: getStr(privateIdx),
          phone,
          home_phone: normalizePhoneCell(homePhoneIdx >= 0 ? row[homePhoneIdx] : '') || getStr(homePhoneIdx),
          eitaa_phone: normalizePhoneCell(eitaaIdx >= 0 ? row[eitaaIdx] : '') || getStr(eitaaIdx),
          shad_phone: normalizePhoneCell(shadIdx >= 0 ? row[shadIdx] : '') || getStr(shadIdx),
          address: getStr(addrIdx),
          role_title: role,
          school_id: schoolIds[0] || fallbackSchoolId,
          school_ids: schoolIds,
          school_name: schoolNames.join('، '),
          school_names: schoolNames,
          is_all_schools: isAllSchools,
          contract_type,
          hourly_rate,
          base_salary,
          insurance_employer_share,
          insurance_employee_share,
          bank_card_or_sheba: getStr(bankCardIdx) || getStr(shebaIdx) || getStr(bankAccIdx),
          bank_account_number: getStr(bankAccIdx),
          sheba_number: getStr(shebaIdx),
          total_insurance_years: getStr(totInsIdx),
          quran_school_insurance_years: getStr(quranInsIdx),
          insurance_code: getStr(insCodeIdx),
          kol_code: getStr(kolIdx),
          moeen_code: getStr(moeenIdx),
          tafsili_code: getStr(tafsiliIdx),
          active: true,
          schoolDisplay: schoolNames.join('، '),
          valid: !!name,
          notes,
        });
      }

      setFileName(name);
      setParsedRows(results);
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در خواندن فایل اکسل');
      setParsedRows([]);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target?.result;
        const wb = XLSX.read(data, { type: 'array' });
        handleProcessWorkbook(wb, file.name);
      } catch (err: any) {
        setErrorMsg('خطا در بارگذاری فایل: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target?.result;
        const wb = XLSX.read(data, { type: 'array' });
        handleProcessWorkbook(wb, file.name);
      } catch (err: any) {
        setErrorMsg('خطا در بارگذاری فایل: ' + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const downloadSampleTemplate = () => {
    const sampleData = [
      {
        'نام و نام خانوادگی': 'الهه نباتی',
        'نام پدر': 'نعمت الله',
        'کد ملی': '1190023717',
        'شماره همراه': '09132754510',
        'سمت': 'آموزگار',
        'مدارس': `${schools[2]?.name || 'دبستان تبیان ۱'}، ${schools[3]?.name || 'دبستان تبیان ۲'}`,
        'نوع قرارداد': 'ساعتی',
        'نرخ ساعتی (ریال)': 1400000,
        'حقوق پایه ماهانه (ریال)': 0,
        'مدرک تحصیلی': 'فوق لیسانس',
        'رشته تحصیلی': 'تربیت بدنی',
        'شماره کارت بانک ملی': '6037998131093865',
        'شماره حساب بانک ملی': '0355042184003',
        'شماره شبا': 'IR380170000000355042184003',
        'کد بیمه': '0077568076',
        'کد کل': '801',
        'کد معین': '12',
        'کد تفصیلی': '104',
      },
      {
        'نام و نام خانوادگی': 'سیده مرضیه قریشی',
        'نام پدر': 'سید عبدالرسول',
        'کد ملی': '1209856379',
        'شماره همراه': '09381339958',
        'سمت': 'مربی مهد',
        'مدارس': schools[9]?.name || 'مهدالرضا تبیان ۲',
        'نوع قرارداد': 'ماهانه',
        'نرخ ساعتی (ریال)': 0,
        'حقوق پایه ماهانه (ریال)': 165000000,
        'مدرک تحصیلی': 'دیپلم',
        'رشته تحصیلی': 'علوم انسانی',
        'شماره کارت بانک ملی': '6037991742283694',
        'شماره حساب بانک ملی': '0219998331004',
        'شماره شبا': 'IR870170000000219998331004',
        'کد بیمه': '',
        'کد کل': '801',
        'کد معین': '12',
        'کد تفصیلی': '108',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Staff_Template');
    XLSX.writeFile(wb, 'قالب_اکسل_پرسنل_مدرسه_القرآن.xlsx');
  };

  const handleConfirmImport = () => {
    if (parsedRows.length === 0) return;
    const staffToImport: Omit<StaffMember, 'id'>[] = parsedRows.map(({ schoolDisplay: _sd, valid: _v, notes: _n, ...rest }) => rest);
    onImport(staffToImport);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] shadow-2xl border border-[#e5dde8] flex flex-col overflow-hidden">
        <div className="p-5 border-b border-[#e5dde8] flex items-center justify-between bg-[#fcfaff]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#341648] text-amber-300 flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-[#341648]">
                ورود هوشمند مشخصات کارکنان و معلمان از فایل اکسل
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                شناسایی خودکار نام، کدملی، مدارس متعدد، اطلاعات هویتی، تماس، بانکی و بیمه
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 bg-[#fcfaff] rounded-2xl border border-[#ede5ef]">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#341648]">مدرسه پیش‌فرض برای موارد نامشخص:</span>
              <SchoolSelect
                schools={schools}
                value={fallbackSchoolId}
                onChange={(value) => setFallbackSchoolId(Number(value))}
                className="px-3 py-1.5 bg-white rounded-xl border border-gray-200 text-xs font-bold text-[#341648]"
              />
            </div>

            <button
              type="button"
              onClick={downloadSampleTemplate}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 text-emerald-800 border border-emerald-300 text-xs font-bold shadow-2xs transition-all active:scale-95"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              <span>دانلود قالب اکسل نمونه کارکنان (.xlsx)</span>
            </button>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`p-6 sm:p-8 rounded-3xl border-2 border-dashed text-center cursor-pointer transition-all ${
              dragOver
                ? 'border-[#62205f] bg-purple-50/70 scale-[0.99]'
                : 'border-gray-300 hover:border-[#62205f] bg-[#fdfcfd] hover:bg-purple-50/20'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-100 text-[#62205f] flex items-center justify-center mb-3">
              <Upload className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-[#341648] mb-1">
              فایل اکسل کارکنان را اینجا بکشید یا برای انتخاب کلیک کنید
            </div>
            <p className="text-xs text-gray-500">
              پشتیبانی از فرمت‌های XLSX، XLS و CSV (جداسازی چند مدرسه با ویرگول «،»)
            </p>
            {fileName && (
              <div className="mt-3 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold border border-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>فایل انتخاب‌شده: {fileName}</span>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {parsedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-[#341648]">پیش‌نمایش داده‌های شناسایی‌شده:</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs border border-emerald-300">
                    {parsedRows.length} نفر کادر و معلم
                  </span>
                </div>
                <div className="text-xs text-gray-500 truncate max-w-md">
                  ستون‌ها: {detectedColumns.slice(0, 8).join(' • ')}{detectedColumns.length > 8 ? '...' : ''}
                </div>
              </div>

              <div className="border border-[#e5dde8] rounded-2xl overflow-hidden bg-white shadow-2xs">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-[#fcfaff] text-gray-600 font-bold border-b border-[#e5dde8] sticky top-0">
                      <tr>
                        <th className="p-3">ردیف</th>
                        <th className="p-3">نام و نام خانوادگی</th>
                        <th className="p-3">کد ملی</th>
                        <th className="p-3">تلفن همراه</th>
                        <th className="p-3">سمت</th>
                        <th className="p-3">مدارس فعال</th>
                        <th className="p-3">قرارداد / نرخ</th>
                        <th className="p-3">وضعیت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {parsedRows.map((r, idx) => (
                        <tr key={idx} className="hover:bg-purple-50/30 transition-colors">
                          <td className="p-3 font-mono text-gray-400">{idx + 1}</td>
                          <td className="p-3 font-bold text-[#341648]">
                            {r.name}
                            {r.father_name && <span className="block text-[10px] font-normal text-gray-500">فرزند {r.father_name}</span>}
                          </td>
                          <td className="p-3 font-mono tabular-nums">{r.national_id || '—'}</td>
                          <td className="p-3 font-mono tabular-nums">{r.phone || '—'}</td>
                          <td className="p-3">{r.role_title}</td>
                          <td className="p-3 text-gray-700">{r.schoolDisplay}</td>
                          <td className="p-3 font-mono text-[#341648]">
                            {r.hourly_rate > 0
                              ? `${formatRial(r.hourly_rate)} / ساعت`
                              : r.base_salary > 0
                              ? `${formatRial(r.base_salary)} ماهانه`
                              : (r.contract_type === 'monthly' ? 'ماهانه' : r.contract_type === 'session' ? 'جلسه‌ای' : 'ساعتی')}
                          </td>
                          <td className="p-3">
                            {r.notes.length === 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <Check className="w-3.5 h-3.5" />
                                <span>تأیید</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-700 text-[11px]" title={r.notes.join(' - ')}>
                                <AlertCircle className="w-3.5 h-3.5" />
                                <span>{r.notes[0]}</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[#e5dde8] bg-[#fdfcfd] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs active:scale-95 transition-all"
          >
            انصراف
          </button>

          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={parsedRows.length === 0 || isProcessing}
            className="px-6 py-2.5 rounded-xl text-white font-bold text-xs shadow-md active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ backgroundColor: accentColor }}
          >
            <Check className="w-4 h-4" />
            <span>تأیید و افزودن {parsedRows.length} نفر به سامانه</span>
          </button>
        </div>
      </div>
    </div>
  );
};
