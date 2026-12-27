import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { useOnChange, useScreenMemory } from '../../utils/screenMemory';
import { Header } from '../Header';
import { Student } from '../../types';
import { matchesStudentSearch } from '../../utils/studentSearch';
import { PersianSearchInput } from '../PersianSearchInput';
import { latinDigits } from '../../utils/jalali';
import {
  UserPlus,
  AlertTriangle,
  Edit2,
  X,
  CheckCircle2,
  Upload,
  PhoneCall,
  RefreshCw,
  Cake,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { playClickSound, playSuccessSound } from '../../utils/soundEffects';
import { detectSidaFormat, parseCsvMatrix, parseSidaStudents, type ImportedStudentDraft } from '../../utils/sidaImport';
import { getThemePalette } from '../../utils/themeColors';
import { StudentBirthdaySmsModal } from '../StudentBirthdaySmsModal';
import { formatBirthdayCountdownLabel, getUpcomingStudentBirthdays } from '../../utils/studentBirthdays';

const GRADES = ['پیش یک', 'پیش دو', 'اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم'];

export const StudentsScreen: React.FC = () => {
  const {
    students,
    schools,
    currentUser,
    accentColor,
    addStudent,
    updateStudent,
    deleteStudent,
    withdrawStudent,
    transactions,
    importStudents,
    syncNoor2Students,
  } = useApp();
  const theme = getThemePalette(accentColor);

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';

  const { saved, remember } = useScreenMemory<{
    searchQuery: string; filterNeedsFix: boolean; filterBirthdays: boolean; studentPage: number; selectedSchoolFilter: number;
  }>('students');
  const [searchQuery, setSearchQuery] = useState(saved.searchQuery ?? '');
  const deferredQuery = useDeferredValue(searchQuery);
  const [filterNeedsFix, setFilterNeedsFix] = useState(saved.filterNeedsFix ?? false);
  const [filterBirthdays, setFilterBirthdays] = useState(saved.filterBirthdays ?? false);
  const [studentBirthdayModal, setStudentBirthdayModal] = useState<{ open: boolean; studentIds?: number[] }>({ open: false });
  const [studentPage, setStudentPage] = useState(saved.studentPage ?? 0);
  const STUDENT_PAGE_SIZE = 50;
  const [selectedSchoolFilter, setSelectedSchoolFilter] = useState<number>(
    saved.selectedSchoolFilter ?? (isSenior ? 0 : currentUser?.school_id || 1)
  );
  remember({ searchQuery, filterNeedsFix, filterBirthdays, studentPage, selectedSchoolFilter });

  // Edit / Add modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  useBackClose(isModalOpen, () => setIsModalOpen(false));
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [formName, setFormName] = useState('');
  const [formGrade, setFormGrade] = useState('اول');
  const [formClassName, setFormClassName] = useState('');
  const [formFatherName, setFormFatherName] = useState('');
  const [formFatherPhone, setFormFatherPhone] = useState('');
  const [formMotherPhone, setFormMotherPhone] = useState('');
  const [formHomePhone, setFormHomePhone] = useState('');
  const [formNationalId, setFormNationalId] = useState('');
  const [formShenasnameSerial, setFormShenasnameSerial] = useState('');
  const [formBirthDate, setFormBirthDate] = useState('');
  const [formBirthPlace, setFormBirthPlace] = useState('');
  const [formGender, setFormGender] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formPostalCode, setFormPostalCode] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formSchoolId, setFormSchoolId] = useState<number>(
    isSenior ? schools[0]?.id || 1 : currentUser?.school_id || 1
  );
  const [formError, setFormError] = useState('');

  // Excel import & Noor 2 sync status state
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [syncingNoor2, setSyncingNoor2] = useState(false);

  const canSyncNoor2 =
    isSenior ||
    Number(currentUser?.school_id) === 2 ||
    (Array.isArray(currentUser?.school_ids) && currentUser.school_ids.includes(2));

  const handleSyncNoor2Click = async () => {
    if (syncingNoor2) return;
    playClickSound();
    setSyncingNoor2(true);
    setImportSummary('در حال بروزرسانی کامل اطلاعات ۱۱۷ دانش‌آموز دبستان نور ۲...');
    try {
      const res = await syncNoor2Students(true);
      playSuccessSound();
      setImportSummary(
        `بروزرسانی نور ۲ انجام شد: ${res.total} دانش‌آموز بررسی شد (${res.added} جدید، ${res.updated} بروزرسانی، ${res.skipped} بدون تغییر).`
      );
    } catch (err: any) {
      setImportSummary('بروزرسانی نور ۲ کامل نشد: ' + (err?.message || String(err)));
    } finally {
      setSyncingNoor2(false);
    }
  };

  const openAddModal = () => {
    setEditingStudent(null);
    setFormName('');
    const targetScId = isSenior ? (selectedSchoolFilter || schools[0]?.id || 1) : currentUser?.school_id || 1;
    const targetSc = schools.find((s) => s.id === targetScId);
    const isMahd = targetSc?.name?.includes('مهد') || targetSc?.name?.includes('مهدالرضا');
    setFormGrade(isMahd ? 'پیش یک' : 'اول');
    setFormClassName('');
    setFormFatherName('');
    setFormFatherPhone('');
    setFormMotherPhone('');
    setFormHomePhone('');
    setFormNationalId('');
    setFormShenasnameSerial('');
    setFormBirthDate('');
    setFormBirthPlace('');
    setFormGender('پسر');
    setFormAddress('');
    setFormPostalCode('');
    setFormNotes('');
    setFormSchoolId(targetScId);
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (student: Student) => {
    setEditingStudent(student);
    setFormName(student.name);
    setFormGrade(student.grade);
    setFormClassName(student.class_name || '');
    setFormFatherName(student.father_name || '');
    setFormFatherPhone(student.father_phone || student.phone || '');
    setFormMotherPhone(student.mother_phone || '');
    setFormHomePhone(student.home_phone || '');
    setFormNationalId(student.national_id);
    setFormShenasnameSerial(student.shenasname_serial || '');
    setFormBirthDate(student.birth_date || '');
    setFormBirthPlace(student.birth_place || '');
    setFormGender(student.gender || '');
    setFormAddress(student.address || '');
    setFormPostalCode(student.postal_code || '');
    setFormNotes(student.notes || '');
    setFormSchoolId(student.school_id);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = formName.normalize('NFC').trim();
    const cleanFatherPhone = formFatherPhone.trim();
    const cleanMotherPhone = formMotherPhone.trim();
    const cleanNid = formNationalId.trim()
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

    if (!cleanName) {
      setFormError('نام و نام خانوادگی دانش‌آموز را وارد کنید.');
      return;
    }
    if (!cleanFatherPhone && !cleanMotherPhone) {
      setFormError('حداقل یکی از شماره‌های پدر یا مادر را وارد نمایید.');
      return;
    }
    if (cleanFatherPhone && !/^0\d{10}$/.test(cleanFatherPhone)) {
      setFormError('شماره موبایل پدر باید ۱۱ رقم و با ۰ شروع شود (مثال: 09131234567).');
      return;
    }
    if (cleanMotherPhone && !/^0\d{10}$/.test(cleanMotherPhone)) {
      setFormError('شماره موبایل مادر باید ۱۱ رقم و با ۰ شروع شود (مثال: 09131234567).');
      return;
    }
    if (!/^\d{10}$/.test(cleanNid)) {
      setFormError('کد ملی باید دقیقاً ۱۰ رقم باشد.');
      return;
    }

    const duplicateNationalId = students.some((student) =>
      String(student.national_id ?? '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .trim() === cleanNid &&
      (!editingStudent || String(student.id) !== String(editingStudent.id))
    );
    if (duplicateNationalId) {
      setFormError('این کد ملی قبلاً برای دانش‌آموز دیگری ثبت شده است.');
      return;
    }

    const primaryPhone = cleanFatherPhone || cleanMotherPhone;

    const extendedFields = {
      class_name: formClassName.trim(),
      father_name: formFatherName.trim(),
      home_phone: latinDigits(formHomePhone).trim(),
      shenasname_serial: formShenasnameSerial.trim(),
      birth_date: latinDigits(formBirthDate).trim(),
      birth_place: formBirthPlace.trim(),
      gender: formGender.trim(),
      address: formAddress.trim(),
      postal_code: latinDigits(formPostalCode).replace(/\D/g, ''),
      notes: formNotes.trim(),
    };

    if (editingStudent) {
      updateStudent(editingStudent.id, {
        name: cleanName,
        grade: formGrade,
        phone: primaryPhone,
        father_phone: cleanFatherPhone,
        mother_phone: cleanMotherPhone,
        national_id: cleanNid,
        school_id: formSchoolId,
        needs_fix: false,
        ...extendedFields,
      });
    } else {
      addStudent({
        name: cleanName,
        grade: formGrade,
        phone: primaryPhone,
        father_phone: cleanFatherPhone,
        mother_phone: cleanMotherPhone,
        national_id: cleanNid,
        school_id: formSchoolId,
        active: true,
        needs_fix: false,
        ...extendedFields,
      });
    }
    playSuccessSound();
    setIsModalOpen(false);
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    try {
      let matrix: unknown[][];
      if (file.name.toLowerCase().endsWith('.csv')) {
        const csvText = await file.text();
        matrix = parseCsvMatrix(csvText);
      } else {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        matrix = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '', raw: false });
      }

      if (detectSidaFormat(matrix)) {
        const defaultSchoolId = isSenior ? (selectedSchoolFilter || currentUser?.school_id || 2) : (currentUser?.school_id || 1);
        const parsed = parseSidaStudents(matrix, { defaultSchoolId, schools });
        if (!parsed.students.length) {
          setImportSummary('فایل سیدا شناسایی شد اما هیچ دانش‌آموزی با کد ملی معتبر در آن یافت نشد.');
          return;
        }
        setImportSummary(`در حال بروزرسانی و ورود کامل ${parsed.students.length} دانش‌آموز سیدا؛ لطفاً صبر کنید...`);
        const res = await importStudents(parsed.students, { mode: 'upsert' });
        playSuccessSound();
        setImportSummary(
          `بروزرسانی فایل سیدا کامل شد: ${res.added} جدید، ${res.updated} بروزرسانی، ${res.skipped} بدون تغییر (${res.invalid} نیازمند اصلاح)`
        );
        return;
      }

      const normalizeHeader = (v: unknown) => String(v ?? '')
        .replace(/[\u200c\u200f\u202a-\u202e\ufeff]/g, '')
        .trim().toLowerCase().replace(/[\s_\-\u0640]/g, '')
        .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک');
      const headerAliases = (values: unknown[], aliases: string[]) => {
        const normalized = values.map(normalizeHeader);
        return aliases.some(alias => normalized.includes(normalizeHeader(alias)));
      };
      // Many school workbooks have a merged title in row 1 and real headers in row 2.
      const headerIndex = matrix.findIndex((row, index) => index < 30 &&
        headerAliases(row, ['کد ملی','کدملی','national id','national_id']) &&
        ((headerAliases(row, ['نام']) && headerAliases(row, ['نام خانوادگی','نام‌خانوادگی','نام خانوادگي','surname','last name'])) ||
          headerAliases(row, ['نام کامل','نام و نام خانوادگی','نام دانش آموز','نام دانش‌آموز','full name','student name'])));
      if (headerIndex < 0) {
        setImportSummary('عنوان ستون‌ها پیدا نشد. فایل باید ستون‌های نام، نام خانوادگی و کد ملی را داشته باشد یا خروجی سیدا باشد.');
        return;
      }
      const headers = (matrix[headerIndex] || []).map((h, i) => String(h ?? '').trim() || ('ستون ' + (i + 1)));
      const data = matrix.slice(headerIndex + 1).map(cells => {
        const row: Record<string, unknown> = {};
        headers.forEach((header, i) => { row[header] = cells?.[i] ?? ''; });
        return row;
      }).filter(row => Object.values(row).some(value => String(value ?? '').trim() !== ''));
      const getCell = (row: any, aliases: string[]) => {
        const keys = Object.keys(row || {});
        const targets = aliases.map(normalizeHeader).filter(Boolean);
        const exact = keys.find((k) => targets.includes(normalizeHeader(k)));
        if (exact !== undefined) return row[exact];
        const key = keys.find((k) => {
          const header = normalizeHeader(k);
          return targets.some((a) => a.length >= 5 && (header.startsWith(a) || header.endsWith(a)));
        });
        return key !== undefined ? row[key] : '';
      };
      const cleanText = (v: unknown) => String(v ?? '').replace(/[\u200c\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
      const normalizeDigits = (v: unknown) => String(v ?? '').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
      const newStudents: ImportedStudentDraft[] = [];
      const headerKeys = Object.keys(data[0] || {}).map(normalizeHeader);
      const hasSchoolColumn = headerKeys.some((h) => ['مدرسه','ناممدرسه','school','schoolname','کدمدرسه','schoolcode'].some((a) => h.includes(normalizeHeader(a))));
      let chosenSchoolId = currentUser?.school_id || 1;
      if (isSenior && !hasSchoolColumn) {
        const choices = schools.map((sc) => `${sc.id}: ${sc.name}`).join('\n');
        const answer = window.prompt(`این فایل ستون مدرسه ندارد. شناسه مدرسه مقصد را وارد کنید:\n${choices}`, String(selectedSchoolFilter || schools[0]?.id || 1));
        if (answer === null) { setImportSummary('ورود اکسل لغو شد.'); return; }
        const requestedId = Number(normalizeDigits(answer).trim());
        if (!schools.some((sc) => sc.id === requestedId)) { setImportSummary('شناسه مدرسه معتبر نیست؛ ورود انجام نشد.'); return; }
        chosenSchoolId = requestedId;
      }

      let rejectedRows = 0;
      data.forEach((row: any) => {
        const firstName = cleanText(getCell(row, ['نام کوچک','نام','اسم','first name','firstname','given name']));
        const lastName = cleanText(getCell(row, ['نام خانوادگی','نام‌خانوادگی','نام خانوادگي','فامیلی','فامیل','نام فامیل','نام خانوادگی دانش آموز','نام خانوادگی دانش‌آموز','last name','lastname','surname','family name']));
        const fullName = cleanText(getCell(row, ['نام و نام خانوادگی','نام‌ونام‌خانوادگی','نام کامل','نام کامل دانش آموز','نام کامل دانش‌آموز','نام دانش آموز','نام دانش‌آموز','student name','full name','fullname']));
        const name = [firstName, lastName].filter(Boolean).join(' ') || fullName;
        let grade = String(getCell(row, ['پایه','کلاس','grade','class']) || 'اول').trim();
        if (grade === 'مهد') grade = 'پیش یک';

        const fatherP = normalizeDigits(getCell(row, ['شماره پدر','تلفن پدر','موبایل پدر','شماره همراه پدر','شماره موبایل','شماره تلفن همراه','موبایل','تلفن','phone','mobile','father phone'])).replace(/\D/g, '');
        const motherP = normalizeDigits(getCell(row, ['شماره مادر','تلفن مادر','موبایل مادر','شماره همراه مادر','mother phone'])).replace(/\D/g, '');
        const normalizedFatherP = /^9\d{9}$/.test(fatherP) ? '0' + fatherP : fatherP;
        const normalizedMotherP = /^9\d{9}$/.test(motherP) ? '0' + motherP : motherP;
        const nid = normalizeDigits(getCell(row, ['کد ملی','کدملی','شماره ملی','شماره کد ملی','کد شناسایی ملی','national_id','national id','national code','nid'])).replace(/\D/g, '');

        let schoolId = chosenSchoolId;
        const schoolName = String(getCell(row, ['مدرسه','نام مدرسه','school','school name']) || '');
        const schoolCode = String(getCell(row, ['کد مدرسه','school code']) || '');
        if (schoolCode || schoolName) {
          const sc = schools.find((s) => (schoolName && normalizeHeader(s.name).includes(normalizeHeader(schoolName))) || (schoolCode && s.code === schoolCode));
          if (sc) schoolId = sc.id;
        }

        if (!name || !nid || nid.length > 10) {
          rejectedRows++;
          return;
        }
        newStudents.push({
          name: String(name).trim(),
          grade,
          class_name: cleanText(getCell(row, ['کلاس', 'نام کلاس', 'class_name'])),
          father_name: cleanText(getCell(row, ['نام پدر', 'father_name'])),
          phone: normalizedFatherP || normalizedMotherP || '',
          father_phone: normalizedFatherP || '',
          mother_phone: normalizedMotherP || '',
          home_phone: cleanText(getCell(row, ['تلفن ثابت', 'ثابت', 'home_phone'])),
          national_id: nid.padStart(10, '0'),
          shenasname_serial: cleanText(getCell(row, ['سریال شناسنامه', 'shenasname_serial'])),
          birth_date: cleanText(getCell(row, ['تاریخ تولد', 'birth_date'])),
          birth_place: cleanText(getCell(row, ['محل صدور', 'birth_place'])),
          gender: cleanText(getCell(row, ['جنسیت', 'gender'])),
          address: cleanText(getCell(row, ['آدرس', 'نشانی', 'address'])),
          postal_code: normalizeDigits(getCell(row, ['کدپستی', 'کد پستی', 'postal_code'])).replace(/\D/g, ''),
          notes: cleanText(getCell(row, ['توضیحات', 'notes'])),
          school_id: schoolId,
          active: true,
          needs_fix: nid.length !== 10,
        });
      });

      if (newStudents.length > 0) {
        setImportSummary(`در حال ارسال یک‌جای ${newStudents.length} دانش‌آموز به سرور؛ لطفاً صفحه را باز نگه دارید تا نتیجه تأیید شود...`);
        const res = await importStudents(newStudents, { mode: 'upsert' });
        playSuccessSound();
        setImportSummary(
          `ورود موفق: ${res.added} افزوده و ${res.updated} بروزرسانی شد. (${res.skipped} بدون تغییر، ${res.invalid} ناقص، ${rejectedRows} ردیف رد شد)`
        );
      } else {
        setImportSummary(`هیچ دانش‌آموز قابل ورود پیدا نشد. ${rejectedRows} ردیف به‌دلیل نام یا کد ملی نامعتبر رد شد.`);
      }
    } catch (err: any) {
      setImportSummary('ورود اکسل کامل نشد: ' + (err?.message || String(err)));
    }
  };

  const upcomingBirthdays = useMemo(
    () => getUpcomingStudentBirthdays(students, currentUser, schools, 7),
    [students, currentUser, schools]
  );
  const upcomingBirthdayMap = useMemo(() => {
    const map = new Map<number, (typeof upcomingBirthdays)[number]>();
    upcomingBirthdays.forEach((b) => map.set(b.student.id, b));
    return map;
  }, [upcomingBirthdays]);

  // Filter list with deferred query to keep Persian virtual keyboard responsive
  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (s.active === false) return false;
      if (selectedSchoolFilter !== 0 && Number(s.school_id) !== Number(selectedSchoolFilter)) return false;
      if (filterNeedsFix && !s.needs_fix) return false;
      if (filterBirthdays && !upcomingBirthdayMap.has(s.id)) return false;
      if (!matchesStudentSearch(s, deferredQuery)) return false;
      return true;
    });
  }, [students, selectedSchoolFilter, filterNeedsFix, filterBirthdays, upcomingBirthdayMap, deferredQuery]);

  useOnChange([selectedSchoolFilter, filterNeedsFix, filterBirthdays, deferredQuery], () => setStudentPage(0));
  const studentPageCount = Math.max(1, Math.ceil(filteredStudents.length / STUDENT_PAGE_SIZE));
  const visibleStudents = useMemo(() => filteredStudents.slice(studentPage * STUDENT_PAGE_SIZE, (studentPage + 1) * STUDENT_PAGE_SIZE), [filteredStudents, studentPage]);
  const needsFixCount = students.filter((s) => s.needs_fix).length;

  return (
    <div className="min-h-screen pb-16 transition-colors" style={{ backgroundColor: theme.pageBg }}>
      <Header title="مدیریت دانش‌آموزان" />

      <main className="max-w-4xl mx-auto px-4 py-5 space-y-4">
        {/* Top Actions: Add, Import & Noor 2 Sync */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-3xl border shadow-xs" style={{ borderColor: theme.borderSubtle }}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                playClickSound();
                openAddModal();
              }}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl text-white font-bold text-xs sm:text-sm shadow-md active:scale-95 transition-all"
              style={{ backgroundColor: accentColor }}
            >
              <UserPlus className="w-4 h-4" />
              <span>افزودن دانش‌آموز جدید</span>
            </button>

            <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 font-bold text-xs sm:text-sm cursor-pointer active:scale-95 transition-all">
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>ورود / آپدیت با اکسل و سیدا</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelImport}
                className="hidden"
              />
            </label>

            {canSyncNoor2 && (selectedSchoolFilter === 0 || selectedSchoolFilter === 2) && (
              <button
                type="button"
                disabled={syncingNoor2}
                onClick={handleSyncNoor2Click}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border font-bold text-xs sm:text-sm active:scale-95 transition-all disabled:opacity-60"
                style={{
                  backgroundColor: theme.softBg,
                  color: theme.heading,
                  borderColor: theme.softBorder,
                }}
              >
                <RefreshCw className={`w-4 h-4 ${syncingNoor2 ? 'animate-spin' : ''}`} />
                <span>{syncingNoor2 ? 'در حال بروزرسانی نور ۲...' : 'بروزرسانی نور ۲ (۱۱۷ نفر)'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setStudentBirthdayModal({ open: true });
              }}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs sm:text-sm active:scale-95 transition-all"
            >
              <Cake className="w-4 h-4 text-amber-700" />
              <span>تولدها و پیامک تبریک</span>
              {upcomingBirthdays.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-600 text-white text-[10px] font-black tabular-nums">
                  {upcomingBirthdays.length.toLocaleString('fa-IR')}
                </span>
              )}
            </button>
          </div>

          {/* School filter for Senior */}
          {isSenior && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-500 shrink-0">مرکز:</span>
              <SchoolSelect schools={schools} value={selectedSchoolFilter} onChange={(value) => setSelectedSchoolFilter(Number(value))} className="px-3 py-2 bg-[#fcfaff] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#341648] focus:outline-hidden" includeAll allValue={0} allLabel={`همه مراکز آموزشی`} />
            </div>
          )}
        </div>

        {importSummary && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 text-xs font-semibold flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{importSummary}</span>
            </div>
            <button onClick={() => setImportSummary(null)} className="text-emerald-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Search & Needs Fix Filter */}
        <div className="bg-white p-4 rounded-3xl border border-[#e5dde8] shadow-xs space-y-3">
          <PersianSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="جستجوی نام، کد ملی، شماره تماس پدر یا مادر..."
            accentColor={accentColor}
            buttonLabel="جستجو"
          />

          <div className="flex items-center justify-between text-xs pt-1">
            <div className="text-gray-500 font-semibold">
              تعداد دانش‌آموزان: <span className="font-bold text-[#341648] font-mono">{filteredStudents.length}</span> نفر
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {upcomingBirthdays.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterBirthdays(!filterBirthdays)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-bold transition-all ${
                    filterBirthdays
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <Cake className="w-3.5 h-3.5" />
                  <span>تولد نزدیک ({upcomingBirthdays.length.toLocaleString('fa-IR')})</span>
                </button>
              )}

              {needsFixCount > 0 && (
                <button
                  onClick={() => setFilterNeedsFix(!filterNeedsFix)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-bold transition-all ${
                    filterNeedsFix
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>نیازمند اصلاح ({needsFixCount})</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Student Cards List */}
        <div className="space-y-2.5">
          {filteredStudents.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-3xl border border-[#e5dde8] text-xs text-gray-400">
              دانش‌آموزی با این مشخصات یافت نشد.
            </div>
          ) : (
            visibleStudents.map((s) => (
              <div
                key={s.id}
                onClick={() => openEditModal(s)}
                className="bg-white p-3.5 sm:p-4 rounded-3xl border border-[#e5dde8] hover:border-[#62205f]/50 shadow-2xs hover:shadow-xs transition-all cursor-pointer flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-bold" style={{ color: theme.heading }}>{s.name}</h3>
                    <span
                      className="text-xs font-semibold px-2 py-0.5 rounded-md"
                      style={{ backgroundColor: theme.softBg, color: theme.heading }}
                    >
                      پایه {s.grade}
                    </span>
                    {s.class_name && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                        کلاس {s.class_name}
                      </span>
                    )}
                    {s.notes && (
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold">
                        {s.notes}
                      </span>
                    )}
                    {s.needs_fix && (
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-bold">
                        نیازمند اصلاح
                      </span>
                    )}
                    {upcomingBirthdayMap.has(s.id) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStudentBirthdayModal({ open: true, studentIds: [s.id] });
                        }}
                        className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold border border-amber-300"
                        title="ارسال پیامک تبریک تولد"
                      >
                        <Cake className="w-3 h-3 text-amber-700" />
                        <span>تولد {formatBirthdayCountdownLabel(upcomingBirthdayMap.get(s.id)!.daysUntil)}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 font-medium">
                    <span>واحد: <strong className="text-gray-700">{s.school_name || 'مرکز'}</strong></span>
                    {s.father_name && (
                      <span>نام پدر: <strong className="text-gray-700">{s.father_name}</strong></span>
                    )}
                    <span>کد ملی: <span className="font-mono">{s.national_id}</span></span>
                    {s.birth_date && (
                      <span>تولد: <span className="font-mono">{s.birth_date}</span></span>
                    )}
                    {s.parsian_code && (
                      <span className="text-gray-400 font-mono text-[11px]">پارسیان: {s.parsian_code}</span>
                    )}
                  </div>

                  {/* Separate Father, Mother & Home Phones */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs font-mono">
                    {s.father_phone && (
                      <div className="inline-flex items-center gap-1 text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
                        <span className="font-sans text-[10px] text-blue-900 font-bold">پدر:</span>
                        <a
                          href={`tel:${s.father_phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline flex items-center gap-1"
                        >
                          <PhoneCall className="w-3 h-3 inline" />
                          <span>{s.father_phone}</span>
                        </a>
                      </div>
                    )}

                    {s.mother_phone && (
                      <div className="inline-flex items-center gap-1 text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md">
                        <span className="font-sans text-[10px] text-purple-900 font-bold">مادر:</span>
                        <a
                          href={`tel:${s.mother_phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline flex items-center gap-1"
                        >
                          <PhoneCall className="w-3 h-3 inline" />
                          <span>{s.mother_phone}</span>
                        </a>
                      </div>
                    )}

                    {s.home_phone && (
                      <div className="inline-flex items-center gap-1 text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md">
                        <span className="font-sans text-[10px] text-teal-900 font-bold">ثابت:</span>
                        <a
                          href={`tel:${s.home_phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:underline flex items-center gap-1"
                        >
                          <PhoneCall className="w-3 h-3 inline" />
                          <span>{s.home_phone}</span>
                        </a>
                      </div>
                    )}
                  </div>

                  {(s.address || s.postal_code) && (
                    <div className="text-[11px] text-gray-500 line-clamp-1 pt-0.5">
                      {s.address ? <span>نشانی: {s.address}</span> : null}
                      {s.postal_code ? <span className="mr-2 font-mono text-gray-400">({s.postal_code})</span> : null}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <span className="text-xs font-bold hover:underline flex items-center gap-1" style={{ color: theme.heading }}>
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>ویرایش</span>
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
        {filteredStudents.length > STUDENT_PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 bg-white border border-[#e5dde8] rounded-2xl p-3 text-xs">
            <span className="text-gray-500">نمایش {studentPage * STUDENT_PAGE_SIZE + 1} تا {Math.min((studentPage + 1) * STUDENT_PAGE_SIZE, filteredStudents.length)} از {filteredStudents.length} دانش‌آموز</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={studentPage === 0} onClick={() => setStudentPage(p => Math.max(0, p - 1))} className="px-3 py-2 rounded-lg border border-gray-200 disabled:opacity-40">قبلی</button>
              <span className="font-bold text-[#341648]">{studentPage + 1} / {studentPageCount}</span>
              <button type="button" disabled={studentPage >= studentPageCount - 1} onClick={() => setStudentPage(p => Math.min(studentPageCount - 1, p + 1))} className="px-3 py-2 rounded-lg border border-gray-200 disabled:opacity-40">بعدی</button>
            </div>
          </div>
        )}
      </main>

      {/* Add / Edit Student Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-[#e5dde8] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#e5dde8] mb-4">
              <h2 className="text-base sm:text-lg font-black text-[#341648]">
                {editingStudent ? 'ویرایش مشخصات دانش‌آموز' : 'افزودن دانش‌آموز جدید'}
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                ⚠️ {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1">
                  نام و نام خانوادگی دانش‌آموز <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formName}
                  maxLength={200}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onChange={(e) => setFormName(e.currentTarget.value)}
                  placeholder="مثال: علی‌رضا کمالی"
                  className="w-full px-3.5 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs sm:text-sm text-[#302735] focus:outline-hidden focus:border-[#62205f]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">
                    پایه تحصیلی <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formGrade}
                    onChange={(e) => setFormGrade(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#302735] focus:outline-hidden focus:border-[#62205f]"
                  >
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">
                    کد ملی (۱۰ رقم) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    value={formNationalId}
                    onChange={(e) => setFormNationalId(latinDigits(e.target.value).replace(/\D/g, ''))}
                    placeholder="1190248561"
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs sm:text-sm text-[#302735] focus:outline-hidden focus:border-[#62205f] font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* Father Phone and Mother Phone Separated */}
              <div className="grid grid-cols-2 gap-3 p-3 bg-purple-50/40 rounded-2xl border border-purple-100">
                <div>
                  <label className="block text-xs font-bold text-blue-900 mb-1">
                    شماره همراه پدر:
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    value={formFatherPhone}
                    onChange={(e) => setFormFatherPhone(latinDigits(e.target.value).replace(/\D/g, ''))}
                    placeholder="09131234567"
                    className="w-full px-3 py-2 bg-white rounded-xl border border-blue-200 text-xs sm:text-sm text-[#302735] font-mono text-left outline-hidden focus:border-blue-500"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-purple-900 mb-1">
                    شماره همراه مادر:
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    value={formMotherPhone}
                    onChange={(e) => setFormMotherPhone(latinDigits(e.target.value).replace(/\D/g, ''))}
                    placeholder="09139876543"
                    className="w-full px-3 py-2 bg-white rounded-xl border border-purple-200 text-xs sm:text-sm text-[#302735] font-mono text-left outline-hidden focus:border-purple-500"
                    dir="ltr"
                  />
                </div>
              </div>

              {isSenior && (
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">
                    مرکز آموزشی / مدرسه <span className="text-rose-500">*</span>
                  </label>
                  <SchoolSelect schools={schools} value={formSchoolId} onChange={(value) => setFormSchoolId(Number(value))} className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#302735] focus:outline-hidden focus:border-[#62205f]" />
                </div>
              )}

              {/* Extended SIDA Profile Details */}
              <div className="p-3 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-3">
                <div className="text-xs font-bold text-slate-700">مشخصات تکمیلی پرونده (سیدا)</div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">نام پدر</label>
                    <input
                      type="text"
                      value={formFatherName}
                      onChange={(e) => setFormFatherName(e.currentTarget.value)}
                      placeholder="نام پدر"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">کلاس</label>
                    <input
                      type="text"
                      value={formClassName}
                      onChange={(e) => setFormClassName(e.currentTarget.value)}
                      placeholder="مثلاً چهارم نیایش"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">تاریخ تولد</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={formBirthDate}
                      onChange={(e) => setFormBirthDate(e.currentTarget.value)}
                      placeholder="1395/09/25"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-left text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">محل صدور</label>
                    <input
                      type="text"
                      value={formBirthPlace}
                      onChange={(e) => setFormBirthPlace(e.currentTarget.value)}
                      placeholder="شهرضا"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">سریال شناسنامه</label>
                    <input
                      type="text"
                      value={formShenasnameSerial}
                      onChange={(e) => setFormShenasnameSerial(e.currentTarget.value)}
                      placeholder="612474 / 43 ب"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">جنسیت</label>
                    <input
                      type="text"
                      value={formGender}
                      onChange={(e) => setFormGender(e.currentTarget.value)}
                      placeholder="پسر / دختر"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">تلفن ثابت / دوم</label>
                    <input
                      type="tel"
                      dir="ltr"
                      value={formHomePhone}
                      onChange={(e) => setFormHomePhone(latinDigits(e.currentTarget.value))}
                      placeholder="03153501234"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-left text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">کد پستی</label>
                    <input
                      type="tel"
                      dir="ltr"
                      maxLength={10}
                      value={formPostalCode}
                      onChange={(e) => setFormPostalCode(latinDigits(e.currentTarget.value).replace(/\D/g, ''))}
                      placeholder="8613744941"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-left text-slate-800 outline-hidden focus:border-slate-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">نشانی منزل</label>
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.currentTarget.value)}
                    placeholder="آدرس کامل سکونت"
                    className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-hidden focus:border-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">توضیحات / وضعیت خاص</label>
                  <input
                    type="text"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.currentTarget.value)}
                    placeholder="مثال: تلفیقی یا توضیحات پرونده"
                    className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-hidden focus:border-slate-400"
                  />
                </div>
              </div>

              {editingStudent && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  <button type="button" onClick={() => {
                    const hasHistory = transactions.some((t) => Number(t.student_id) === Number(editingStudent.id));
                    if (hasHistory) { alert('برای این دانش‌آموز گردش مالی ثبت شده است؛ حذف مجاز نیست. از گزینه انصراف از مدرسه استفاده کنید.'); return; }
                    if (window.confirm('دانش‌آموز بدون گردش مالی به‌طور کامل حذف شود؟')) { deleteStudent(editingStudent.id); setIsModalOpen(false); }
                  }} className="py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs">حذف دانش‌آموز</button>
                  <button type="button" onClick={() => {
                    if (window.confirm('انصراف از مدرسه ثبت شود؟ دانش‌آموز غیرفعال خواهد شد و سوابق مالی حفظ می‌شود.')) { withdrawStudent(editingStudent.id); setIsModalOpen(false); }
                  }} className="py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 font-bold text-xs">انصراف از مدرسه</button>
                </div>
              )}
              <div className="flex items-center gap-3 pt-3 border-t border-[#e5dde8]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs active:scale-95 transition-all"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl text-white font-bold text-xs shadow-md active:scale-95 transition-all"
                  style={{ backgroundColor: accentColor }}
                >
                  {editingStudent ? 'ذخیره تغییرات' : 'ثبت دانش‌آموز'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <StudentBirthdaySmsModal
        isOpen={studentBirthdayModal.open}
        onClose={() => setStudentBirthdayModal({ open: false })}
        initialSelectedStudentIds={studentBirthdayModal.studentIds}
        initialSchoolId={selectedSchoolFilter}
      />
    </div>
  );
};
