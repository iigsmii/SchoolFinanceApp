import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { Header } from '../Header';
import { StaffMember, StaffWorkLog, PayrollPayment } from '../../types';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { ReceiptImageUploader } from '../ReceiptImageUploader';
import { AttachmentImg } from '../AttachmentImg';
import { AttachmentViewer } from '../AttachmentViewer';
import { PersianSearchInput } from '../PersianSearchInput';
import { matchTokens } from '../../utils/studentSearch';
import { formatRial, jalaliFromGregorian, todayJalali, jalaliToIso, latinDigits, toPersianDigits } from '../../utils/jalali';
import {
  canUserAccessStaff,
  canUserManageStaff,
  getStaffSchoolIds,
  getStaffSchoolNames,
  roundHours,
  staffWorksAtSchool,
  userAssignedSchoolIds,
} from '../../utils/staffHelpers';
import {
  formatBirthdayCountdownLabel,
  getUpcomingStaffBirthdays,
  isValidStaffSmsPhone,
  wasStaffGreetedRecently,
} from '../../utils/staffBirthdays';
import {
  GraduationCap,
  Users,
  Clock,
  CreditCard,
  PlusCircle,
  Trash2,
  Edit2,
  X,
  Printer,
  ShieldCheck,
  Receipt,
  FileSpreadsheet,
  PenTool,
  Eye,
  UploadCloud,
  Phone,
  MapPin,
  Landmark,
  BookOpen,
  Building2,
  CheckCircle2,
  AlertCircle,
  User as UserIcon,
  MessageSquare,
  Cake,
  FileUp,
} from 'lucide-react';
import { StaffExcelModal } from '../StaffExcelModal';
import { SignatureUploader } from '../SignatureUploader';
import { StaffOccasionSmsModal, type AudienceFilter } from '../StaffOccasionSmsModal';
import { InsurancePdfModal } from '../InsurancePdfModal';
import { openAttachment } from '../../services/attachments';

const MONTH_NAMES = [
  'مهر ۱۴۰۵',
  'آبان ۱۴۰۵',
  'آذر ۱۴۰۵',
  'دی ۱۴۰۵',
  'بهمن ۱۴۰۵',
  'اسفند ۱۴۰۵',
  'فروردین ۱۴۰۶',
  'اردیبهشت ۱۴۰۶',
  'خرداد ۱۴۰۶',
];

const ROLE_OPTIONS = [
  'آموزگار',
  'آموزگار ابتدایی',
  'مربی مهد',
  'کمک مربی مهد',
  'مربی قرآن، حیات طیبه و خلاقیت',
  'مربی قرآن و حفظ',
  'مربی پرورشی دبستان',
  'معاون آموزشی دبستان',
  'معاون پرورشی دبستان',
  'مدیر دبستان',
  'مدیر مهد',
  'مشاور',
  'مراقب بهداشت',
  'متصدی خدمات',
  'کادر اداری و دفتری',
  'مدیر آموزشی مجموعه',
];

const EDUCATION_DEGREE_OPTIONS = [
  '',
  'سیکل',
  'دیپلم',
  'فوق دیپلم',
  'لیسانس',
  'فوق لیسانس',
  'دکتری',
  'حوزوی',
];

type FormTab = 'basic' | 'personal' | 'contact' | 'finance';
type BulkWorkLogDraft = { enabled: boolean; weekly: string; hours: string; overtime: string; sessions: string; absent: string; paidLeave: string; unpaidLeave: string; notes: string };

export const StaffScreen: React.FC = () => {
  const {
    currentUser,
    accentColor,
    schools,
    staffMembers,
    staffWorkLogs,
    payrollPayments,
    addStaffMember,
    updateStaffMember,
    deleteStaffMember,
    pushMissingStaffToSheet,
    refreshStaffData,
    addStaffWorkLog,
    deleteStaffWorkLog,
    addPayrollPayment,
    deletePayrollPayment,
    calculateStaffPayroll,
    managerSignature,
    setManagerSignature,
    smsLogs,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const activeSchools = useMemo(
    () => schools.filter((sc) => sc.active !== false),
    [schools]
  );
  const managerSchoolIds = useMemo(
    () => userAssignedSchoolIds(currentUser, schools),
    [currentUser, schools]
  );

  const [activeTab, setActiveTab] = useState<'staff' | 'work_logs' | 'payroll'>('staff');
  const [selectedSchoolId, setSelectedSchoolId] = useState<number>(() => {
    if (isSenior) return 0;
    return managerSchoolIds.length === 1 ? managerSchoolIds[0] : 0;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [selectedMonth, setSelectedMonth] = useState(MONTH_NAMES[0]);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isPushingSheet, setIsPushingSheet] = useState(false);

  // Opening the staff list always pulls the latest staff from the server, so edits made by other users appear.
  useEffect(() => {
    void refreshStaffData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Full photo viewer
  const [viewingPhoto, setViewingPhoto] = useState<{ url: string; title: string } | null>(null);
  useBackClose(!!viewingPhoto, () => setViewingPhoto(null));

  // Staff Profile Detail Modal
  const [viewingStaff, setViewingStaff] = useState<StaffMember | null>(null);
  useBackClose(!!viewingStaff, () => setViewingStaff(null));

  // Delete Confirm Modal
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<StaffMember | null>(null);
  useBackClose(!!confirmDeleteTarget, () => setConfirmDeleteTarget(null));

  // Staff Add / Edit Modal
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  useBackClose(isStaffModalOpen, () => setIsStaffModalOpen(false));
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [isInsurancePdfOpen, setIsInsurancePdfOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [formTab, setFormTab] = useState<FormTab>('basic');
  const [staffError, setStaffError] = useState('');
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  useBackClose(showSignatureModal, () => setShowSignatureModal(false));

  // Form states - Basic + Schools + Photo
  const [staffName, setStaffName] = useState('');
  const [staffFatherName, setStaffFatherName] = useState('');
  const [staffNationalId, setStaffNationalId] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState(ROLE_OPTIONS[0]);
  const [staffSchoolIds, setStaffSchoolIds] = useState<number[]>([]);
  const [staffIsAllSchools, setStaffIsAllSchools] = useState(false);
  const [staffPhotoUrl, setStaffPhotoUrl] = useState('');
  const [staffContractType, setStaffContractType] = useState<'hourly' | 'monthly' | 'session'>('hourly');

  // Form states - Personal, Family & Education
  const [staffBirthDate, setStaffBirthDate] = useState('');
  const [staffIdNumber, setStaffIdNumber] = useState('');
  const [staffPersonnelCode, setStaffPersonnelCode] = useState('');
  const [staffMaritalStatus, setStaffMaritalStatus] = useState('');
  const [staffSpouseAlive, setStaffSpouseAlive] = useState('');
  const [staffChildrenCount, setStaffChildrenCount] = useState('');
  const [staffUnmarriedDaughters, setStaffUnmarriedDaughters] = useState('');
  const [staffUnder18Sons, setStaffUnder18Sons] = useState('');
  const [staffEducationDegree, setStaffEducationDegree] = useState('');
  const [staffEducationField, setStaffEducationField] = useState('');
  const [staffExperienceYears, setStaffExperienceYears] = useState('');
  const [staffHireYear, setStaffHireYear] = useState('');
  const [staffSeniorityMonthlyAmount, setStaffSeniorityMonthlyAmount] = useState('');
  const [staffWeeklyHours, setStaffWeeklyHours] = useState('');
  const [staffTeachingGrade, setStaffTeachingGrade] = useState('');
  const [staffStudentCount, setStaffStudentCount] = useState('');
  const [staffPrivateTeaching, setStaffPrivateTeaching] = useState('');

  // Form states - Contact & Address
  const [staffHomePhone, setStaffHomePhone] = useState('');
  const [staffEitaaPhone, setStaffEitaaPhone] = useState('');
  const [staffShadPhone, setStaffShadPhone] = useState('');
  const [staffAddress, setStaffAddress] = useState('');

  // Form states - Banking, Insurance & Payroll
  const [staffBankCard, setStaffBankCard] = useState('');
  const [staffBankAccount, setStaffBankAccount] = useState('');
  const [staffShebaNumber, setStaffShebaNumber] = useState('');
  const [staffTotalInsYears, setStaffTotalInsYears] = useState('');
  const [staffQuranInsYears, setStaffQuranInsYears] = useState('');
  const [staffInsuranceCode, setStaffInsuranceCode] = useState('');
  const [staffHourlyRate, setStaffHourlyRate] = useState('');
  const [staffBaseSalary, setStaffBaseSalary] = useState('');
  const [staffEmployerIns, setStaffEmployerIns] = useState('');
  const [staffEmployeeIns, setStaffEmployeeIns] = useState('');
  const [staffKolCode, setStaffKolCode] = useState('');
  const [staffMoeenCode, setStaffMoeenCode] = useState('');
  const [staffTafsiliCode, setStaffTafsiliCode] = useState('');

  // Work Log Modal
  const [isWorkLogModalOpen, setIsWorkLogModalOpen] = useState(false);
  useBackClose(isWorkLogModalOpen, () => setIsWorkLogModalOpen(false));
  const [workLogStaffId, setWorkLogStaffId] = useState<number>(staffMembers[0]?.id || 1);
  const [workLogSchoolId, setWorkLogSchoolId] = useState<number>(managerSchoolIds[0] || schools[0]?.id || 1);
  const [workLogWeeklyHours, setWorkLogWeeklyHours] = useState('');
  const [workLogHours, setWorkLogHours] = useState('');
  const [workLogOvertime, setWorkLogOvertime] = useState('');
  const [workLogSessions, setWorkLogSessions] = useState('');
  const [workLogAbsent, setWorkLogAbsent] = useState('');
  const [workLogLeaveHours, setWorkLogLeaveHours] = useState('');
  const [workLogLeaveType, setWorkLogLeaveType] = useState<'paid' | 'unpaid'>('paid');
  const [workLogNotes, setWorkLogNotes] = useState('');
  const [workLogError, setWorkLogError] = useState('');
  const [isBulkWorkLogModalOpen, setIsBulkWorkLogModalOpen] = useState(false);
  useBackClose(isBulkWorkLogModalOpen, () => setIsBulkWorkLogModalOpen(false));
  const [bulkWorkLogSchoolId, setBulkWorkLogSchoolId] = useState<number>(0);
  const [bulkWorkLogDrafts, setBulkWorkLogDrafts] = useState<Record<number, BulkWorkLogDraft>>({});
  const [bulkWorkLogError, setBulkWorkLogError] = useState('');
  const [staffSmsModal, setStaffSmsModal] = useState<{
    open: boolean;
    templateId?: string;
    staffIds?: number[];
    audience?: AudienceFilter;
  }>({ open: false });

  // Payment Modal (Salary / Insurance)
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  useBackClose(isPaymentModalOpen, () => setIsPaymentModalOpen(false));
  const [payStaffId, setPayStaffId] = useState<number>(staffMembers[0]?.id || 1);
  const [paySchoolId, setPaySchoolId] = useState<number>(schools[0]?.id || 1);
  const [payType, setPayType] = useState<'salary' | 'insurance' | 'bonus'>('salary');
  const [payMonth, setPayMonth] = useState(MONTH_NAMES[0]);
  const [payGrossAmount, setPayGrossAmount] = useState('');
  const [payInsuranceDeduction, setPayInsuranceDeduction] = useState('');
  const [payNetAmount, setPayNetAmount] = useState('');
  const [payDate, setPayDate] = useState(todayJalali());
  const [payTrackingCode, setPayTrackingCode] = useState('');
  const [paySource, setPaySource] = useState<'bank' | 'own'>('bank');
  const [payAttachment, setPayAttachment] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paymentError, setPaymentError] = useState('');

  // Pay Slip Print Modal
  const [printSlipData, setPrintSlipData] = useState<{
    staff: StaffMember;
    payroll: ReturnType<typeof calculateStaffPayroll>;
    monthName: string;
    payment?: PayrollPayment;
  } | null>(null);
  useBackClose(!!printSlipData, () => setPrintSlipData(null));

  const accessibleSchools = useMemo(
    () => (isSenior ? activeSchools : activeSchools.filter((sc) => managerSchoolIds.includes(sc.id))),
    [isSenior, activeSchools, managerSchoolIds]
  );

  // Filter staff list respecting multi-school access & search
  const filteredStaff = useMemo(() => {
    return staffMembers.filter((s) => {
      if (!s.active) return false;
      if (!canUserAccessStaff(currentUser, s, schools)) return false;
      if (selectedSchoolId !== 0 && !staffWorksAtSchool(s, selectedSchoolId)) return false;
      if (deferredQuery.trim()) {
        const schoolLabel = getStaffSchoolNames(s, schools).join(' ');
        const combined = [
          s.name,
          s.father_name,
          s.role_title,
          s.phone,
          s.national_id,
          s.personnel_code,
          s.teaching_grade,
          s.education_field,
          schoolLabel,
        ]
          .filter(Boolean)
          .join(' ');
        if (!matchTokens(combined, deferredQuery)) return false;
      }
      return true;
    });
  }, [staffMembers, currentUser, schools, selectedSchoolId, deferredQuery]);

  const upcomingStaffBirthdays = useMemo(
    () => getUpcomingStaffBirthdays(staffMembers, currentUser, schools, 7),
    [staffMembers, currentUser, schools]
  );

  const handleOpenStaffSms = (opts?: {
    templateId?: string;
    staffIds?: number[];
    audience?: AudienceFilter;
  }) => {
    setStaffSmsModal({ open: true, ...opts });
  };

  const handleOpenBirthdaySms = (staffIds?: number[]) => {
    const validIds =
      staffIds ||
      upcomingStaffBirthdays.filter((b) => b.hasValidPhone).map((b) => b.staff.id);
    handleOpenStaffSms({
      templateId: 'birthday_warm',
      staffIds: validIds,
      audience: 'birthdays_week',
    });
  };

  // Filter work logs
  const filteredWorkLogs = useMemo(
    () =>
      staffWorkLogs.filter((l) => {
        if (!isSenior && !managerSchoolIds.includes(Number(l.school_id))) return false;
        if (selectedSchoolId !== 0 && Number(l.school_id) !== selectedSchoolId) return false;
        if (selectedMonth && l.month_name !== selectedMonth) return false;
        return true;
      }),
    [staffWorkLogs, isSenior, managerSchoolIds, selectedSchoolId, selectedMonth]
  );

  // Filter payments
  const filteredPayments = useMemo(
    () =>
      payrollPayments.filter((p) => {
        if (!isSenior && !managerSchoolIds.includes(Number(p.school_id))) return false;
        if (selectedSchoolId !== 0 && Number(p.school_id) !== selectedSchoolId) return false;
        if (selectedMonth && p.month_name !== selectedMonth) return false;
        return true;
      }),
    [payrollPayments, isSenior, managerSchoolIds, selectedSchoolId, selectedMonth]
  );

  // Per-school insurance summary for the active period
  const schoolInsuranceSummary = useMemo(() => {
    const map = new Map<number, { school_id: number; school_name: string; amount: number; count: number }>();
    for (const p of filteredPayments) {
      if (p.payment_type !== 'insurance') continue;
      const sid = Number(p.school_id || 0);
      if (!sid) continue;
      const existing = map.get(sid) || {
        school_id: sid,
        school_name: p.school_name || schools.find((s) => s.id === sid)?.name || `مدرسه ${sid}`,
        amount: 0,
        count: 0,
      };
      existing.amount += Number(p.net_paid_amount || 0);
      existing.count += 1;
      map.set(sid, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filteredPayments, schools]);

  const handleImportStaff = (imported: Omit<StaffMember, 'id'>[]) => {
    let addedCount = 0;
    let updatedCount = 0;
    imported.forEach((st) => {
      // Enforce manager school boundary when importing
      let finalPayload = st;
      if (!isSenior) {
        const allowedSet = new Set(managerSchoolIds);
        const filteredIds = getStaffSchoolIds(st).filter((id) => allowedSet.has(id));
        const targetIds = filteredIds.length > 0 ? filteredIds : [managerSchoolIds[0] || schools[0]?.id || 1];
        finalPayload = {
          ...st,
          is_all_schools: false,
          school_id: targetIds[0],
          school_ids: targetIds,
        };
      }
      const existingByNid = finalPayload.national_id
        ? staffMembers.find((item) => item.national_id === finalPayload.national_id)
        : undefined;
      if (existingByNid) {
        if (canUserManageStaff(currentUser, existingByNid, schools)) {
          updateStaffMember(existingByNid.id, finalPayload);
          updatedCount++;
        }
      } else {
        addStaffMember(finalPayload);
        addedCount++;
      }
    });
    setNotice({
      type: 'success',
      text: `${addedCount} نفر جدید ثبت و ${updatedCount} نفر از فایل اکسل به‌روزرسانی شدند.`,
    });
  };

  const handlePushMissingToSheet = async () => {
    if (!pushMissingStaffToSheet || isPushingSheet) return;
    setIsPushingSheet(true);
    try {
      const pushedCount = await pushMissingStaffToSheet();
      setNotice({
        type: 'success',
        text:
          pushedCount > 0
            ? `${pushedCount} نفر از پرسنل جهت همگام‌سازی دسته‌ای به صف ارسال اضافه شدند.`
            : 'همه پرسنل فعلی قبلاً در صف یا شیت همگام‌سازی شده‌اند.',
      });
    } catch {
      setNotice({ type: 'error', text: 'خطا در آماده‌سازی همگام‌سازی پرسنل' });
    } finally {
      setIsPushingSheet(false);
    }
  };

  // Open add staff modal
  const handleOpenAddStaff = () => {
    setEditingStaff(null);
    setFormTab('basic');
    setStaffName('');
    setStaffFatherName('');
    setStaffNationalId('');
    setStaffPhone('');
    setStaffRole(ROLE_OPTIONS[0]);
    const defaultSchool =
      selectedSchoolId !== 0
        ? selectedSchoolId
        : isSenior
        ? activeSchools[0]?.id || 1
        : managerSchoolIds[0] || 1;
    setStaffSchoolIds([defaultSchool]);
    setStaffIsAllSchools(false);
    setStaffPhotoUrl('');
    setStaffContractType('hourly');

    setStaffBirthDate('');
    setStaffIdNumber('');
    setStaffPersonnelCode('');
    setStaffMaritalStatus('متاهل');
    setStaffSpouseAlive('بله');
    setStaffChildrenCount('0');
    setStaffUnmarriedDaughters('0');
    setStaffUnder18Sons('0');
    setStaffEducationDegree('لیسانس');
    setStaffEducationField('');
    setStaffExperienceYears('');
    setStaffHireYear('');
    setStaffSeniorityMonthlyAmount('');
    setStaffWeeklyHours('');
    setStaffTeachingGrade('');
    setStaffStudentCount('');
    setStaffPrivateTeaching('');

    setStaffHomePhone('');
    setStaffEitaaPhone('');
    setStaffShadPhone('');
    setStaffAddress('');

    setStaffBankCard('');
    setStaffBankAccount('');
    setStaffShebaNumber('');
    setStaffTotalInsYears('');
    setStaffQuranInsYears('');
    setStaffInsuranceCode('');
    setStaffHourlyRate('1,500,000');
    setStaffBaseSalary('0');
    setStaffEmployerIns('0');
    setStaffEmployeeIns('0');
    setStaffKolCode('');
    setStaffMoeenCode('');
    setStaffTafsiliCode('');
    setStaffError('');
    setIsStaffModalOpen(true);
  };

  // Open edit staff modal
  const handleOpenEditStaff = (st: StaffMember) => {
    setEditingStaff(st);
    setFormTab('basic');
    setStaffName(st.name);
    setStaffFatherName(st.father_name || '');
    setStaffNationalId(st.national_id || '');
    setStaffPhone(st.phone || '');
    setStaffRole(st.role_title || ROLE_OPTIONS[0]);
    setStaffSchoolIds(getStaffSchoolIds(st));
    setStaffIsAllSchools(Boolean(st.is_all_schools));
    setStaffPhotoUrl(st.photo_url || '');
    setStaffContractType(st.contract_type || 'hourly');

    setStaffBirthDate(st.birth_date || '');
    setStaffIdNumber(st.id_number || '');
    setStaffPersonnelCode(st.personnel_code || '');
    setStaffMaritalStatus(st.marital_status || '');
    setStaffSpouseAlive(st.spouse_alive || '');
    setStaffChildrenCount(st.children_count !== undefined ? String(st.children_count) : '');
    setStaffUnmarriedDaughters(st.unmarried_daughters !== undefined ? String(st.unmarried_daughters) : '');
    setStaffUnder18Sons(st.under18_sons !== undefined ? String(st.under18_sons) : '');
    setStaffEducationDegree(st.education_degree || '');
    setStaffEducationField(st.education_field || '');
    setStaffExperienceYears(st.experience_years || '');
    setStaffHireYear(st.hire_year ? String(st.hire_year) : '');
    setStaffSeniorityMonthlyAmount(st.seniority_monthly_amount ? Number(st.seniority_monthly_amount).toLocaleString('en-US') : '');
    setStaffWeeklyHours(st.weekly_hours || '');
    setStaffTeachingGrade(st.teaching_grade || '');
    setStaffStudentCount(st.student_count || '');
    setStaffPrivateTeaching(st.private_teaching || '');

    setStaffHomePhone(st.home_phone || '');
    setStaffEitaaPhone(st.eitaa_phone || '');
    setStaffShadPhone(st.shad_phone || '');
    setStaffAddress(st.address || '');

    setStaffBankCard(st.bank_card_or_sheba || '');
    setStaffBankAccount(st.bank_account_number || '');
    setStaffShebaNumber(st.sheba_number || '');
    setStaffTotalInsYears(st.total_insurance_years || '');
    setStaffQuranInsYears(st.quran_school_insurance_years || '');
    setStaffInsuranceCode(st.insurance_code || '');
    setStaffHourlyRate(st.hourly_rate ? Number(st.hourly_rate).toLocaleString('en-US') : '');
    setStaffBaseSalary(st.base_salary ? Number(st.base_salary).toLocaleString('en-US') : '');
    setStaffEmployerIns(st.insurance_employer_share ? Number(st.insurance_employer_share).toLocaleString('en-US') : '');
    setStaffEmployeeIns(st.insurance_employee_share ? Number(st.insurance_employee_share).toLocaleString('en-US') : '');
    setStaffKolCode(st.kol_code || '');
    setStaffMoeenCode(st.moeen_code || '');
    setStaffTafsiliCode(st.tafsili_code || '');
    setStaffError('');
    setIsStaffModalOpen(true);
  };

  const toggleSchoolSelection = (schoolId: number) => {
    setStaffIsAllSchools(false);
    setStaffSchoolIds((prev) =>
      prev.includes(schoolId) ? prev.filter((id) => id !== schoolId) : [...prev, schoolId]
    );
  };

  // Save staff member
  const handleSaveStaff = (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    const cleanPhone = latinDigits(staffPhone).replace(/\D/g, '');
    const normalizedPhone = /^9\d{9}$/.test(cleanPhone) ? '0' + cleanPhone : cleanPhone;

    if (!staffName.trim()) {
      setFormTab('basic');
      setStaffError('نام و نام خانوادگی پرسنل را وارد کنید.');
      return;
    }
    if (!normalizedPhone || !/^0\d{10}$/.test(normalizedPhone)) {
      setFormTab('basic');
      setStaffError('شماره تلفن همراه باید ۱۱ رقمی و با ۰ شروع شود.');
      return;
    }
    const cleanedHireYear = latinDigits(staffHireYear).replace(/\D/g, '');
    const hireYear = cleanedHireYear ? Number(cleanedHireYear) : undefined;
    if (hireYear !== undefined && (!Number.isInteger(hireYear) || hireYear < 1382 || hireYear > 1410)) {
      setFormTab('basic');
      setStaffError('سال استخدام در مدرسه باید بین ۱۳۸۲ تا ۱۴۱۰ باشد.');
      return;
    }

    let finalSchoolIds = staffSchoolIds;
    if (!isSenior && editingStaff) {
      // Preserve external schools assigned to other managers
      const foreignSchools = getStaffSchoolIds(editingStaff).filter(
        (sid) => !managerSchoolIds.includes(sid)
      );
      const localSelection = staffSchoolIds.filter((sid) => managerSchoolIds.includes(sid));
      finalSchoolIds = Array.from(new Set([...localSelection, ...foreignSchools]));
    }
    if (!staffIsAllSchools && finalSchoolIds.length === 0) {
      setFormTab('basic');
      setStaffError('حداقل یک مدرسه یا مرکز فعالیت را انتخاب کنید.');
      return;
    }

    const toIntOrUndef = (v: string) => {
      const cleaned = latinDigits(v).replace(/\D/g, '');
      return cleaned === '' ? undefined : Number(cleaned);
    };

    const primarySchoolId = staffIsAllSchools
      ? (editingStaff?.school_id || finalSchoolIds[0] || activeSchools[0]?.id || 1)
      : finalSchoolIds[0];

    const payloadBase: Omit<StaffMember, 'id'> = {
      name: staffName.trim(),
      father_name: staffFatherName.trim() || undefined,
      national_id: latinDigits(staffNationalId).replace(/\D/g, ''),
      phone: normalizedPhone,
      role_title: staffRole.trim() || ROLE_OPTIONS[0],
      school_id: primarySchoolId,
      school_ids: staffIsAllSchools
        ? activeSchools.map((s) => s.id)
        : finalSchoolIds,
      is_all_schools: isSenior ? staffIsAllSchools : Boolean(editingStaff?.is_all_schools),
      photo_url: staffPhotoUrl.trim() || undefined,
      contract_type: staffContractType,
      birth_date: latinDigits(staffBirthDate).trim() || undefined,
      id_number: latinDigits(staffIdNumber).trim() || undefined,
      personnel_code: latinDigits(staffPersonnelCode).trim() || undefined,
      marital_status: staffMaritalStatus.trim() || undefined,
      spouse_alive: staffSpouseAlive.trim() || undefined,
      children_count: toIntOrUndef(staffChildrenCount),
      unmarried_daughters: toIntOrUndef(staffUnmarriedDaughters),
      under18_sons: toIntOrUndef(staffUnder18Sons),
      education_degree: staffEducationDegree.trim() || undefined,
      education_field: staffEducationField.trim() || undefined,
      experience_years: staffExperienceYears.trim() || undefined,
      hire_year: hireYear,
      seniority_monthly_amount: isSenior
        ? Number(latinDigits(staffSeniorityMonthlyAmount).replace(/\D/g, '')) || 0
        : (editingStaff?.seniority_monthly_amount ?? 0),
      weekly_hours: staffWeeklyHours.trim() || undefined,
      teaching_grade: staffTeachingGrade.trim() || undefined,
      student_count: staffStudentCount.trim() || undefined,
      private_teaching: staffPrivateTeaching.trim() || undefined,
      home_phone: latinDigits(staffHomePhone).trim() || undefined,
      eitaa_phone: latinDigits(staffEitaaPhone).trim() || undefined,
      shad_phone: latinDigits(staffShadPhone).trim() || undefined,
      address: staffAddress.trim() || undefined,
      bank_card_or_sheba: latinDigits(staffBankCard).trim() || undefined,
      bank_account_number: latinDigits(staffBankAccount).trim() || undefined,
      sheba_number: staffShebaNumber.trim() || undefined,
      total_insurance_years: staffTotalInsYears.trim() || undefined,
      quran_school_insurance_years: staffQuranInsYears.trim() || undefined,
      insurance_code: latinDigits(staffInsuranceCode).trim() || undefined,
      hourly_rate: isSenior
        ? Number(latinDigits(staffHourlyRate).replace(/\D/g, '')) || 0
        : (editingStaff?.hourly_rate ?? 0),
      base_salary: isSenior
        ? Number(latinDigits(staffBaseSalary).replace(/\D/g, '')) || 0
        : (editingStaff?.base_salary ?? 0),
      insurance_employer_share: isSenior
        ? Number(latinDigits(staffEmployerIns).replace(/\D/g, '')) || 0
        : (editingStaff?.insurance_employer_share ?? 0),
      insurance_employee_share: isSenior
        ? Number(latinDigits(staffEmployeeIns).replace(/\D/g, '')) || 0
        : (editingStaff?.insurance_employee_share ?? 0),
      kol_code: staffKolCode.trim() || undefined,
      moeen_code: staffMoeenCode.trim() || undefined,
      tafsili_code: staffTafsiliCode.trim() || undefined,
      active: true,
      created_at: editingStaff?.created_at || todayJalali(),
    };

    if (editingStaff) {
      updateStaffMember(editingStaff.id, payloadBase);
      if (viewingStaff?.id === editingStaff.id) {
        setViewingStaff({ ...editingStaff, ...payloadBase });
      }
      setNotice({ type: 'success', text: `مشخصات «${payloadBase.name}» با موفقیت به‌روزرسانی شد.` });
    } else {
      addStaffMember(payloadBase);
      setNotice({ type: 'success', text: `«${payloadBase.name}» به فهرست کارکنان اضافه شد.` });
    }

    setIsStaffModalOpen(false);
  };

  const handleConfirmDelete = () => {
    if (!confirmDeleteTarget) return;
    const targetName = confirmDeleteTarget.name;
    const result = deleteStaffMember(confirmDeleteTarget.id);
    setConfirmDeleteTarget(null);
    if (viewingStaff?.id === confirmDeleteTarget.id) setViewingStaff(null);
    if (result === 'detached') {
      setNotice({
        type: 'success',
        text: `«${targetName}» از مدرسه شما حذف شد و در سایر مدارس خود همچنان فعال است.`,
      });
    } else {
      setNotice({
        type: 'success',
        text: `پرونده «${targetName}» با موفقیت حذف شد.`,
      });
    }
  };

  // Resolve valid worklog / payroll school choices for a given staff member
  const getTargetSchoolChoicesForStaff = (staff?: StaffMember) => {
    if (!staff) return accessibleSchools;
    if (staff.is_all_schools) return accessibleSchools;
    const ids = getStaffSchoolIds(staff);
    const matching = accessibleSchools.filter((sc) => ids.includes(sc.id));
    return matching.length > 0 ? matching : accessibleSchools;
  };

  const parseDecimalInput = (raw: string): number => {
    const clean = latinDigits(raw).replace(/[^0-9.]/g, '');
    const parts = clean.split('.');
    const normalized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
    if (!normalized || normalized === '.') return 0;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  };

  const populateSingleWorkLogFields = (chosenStaffId: number, chosenSchoolId: number) => {
    const st = staffMembers.find((s) => s.id === chosenStaffId);
    const existingLog = staffWorkLogs.find((log) =>
      log.staff_id === chosenStaffId && Number(log.school_id) === Number(chosenSchoolId) && log.month_name === selectedMonth
    );
    const defaultWeekly = Number.parseFloat(latinDigits(st?.weekly_hours || '').replace(/[^0-9.]/g, '')) || 0;
    const monthlyHours = existingLog ? Number(existingLog.work_hours || 0) : roundHours(defaultWeekly * 4);
    const weeklyHours = existingLog ? roundHours((Number(existingLog.work_hours) || 0) / 4) : defaultWeekly;

    setWorkLogWeeklyHours(weeklyHours > 0 ? String(weeklyHours) : '');
    setWorkLogHours(monthlyHours > 0 ? String(monthlyHours) : '');
    setWorkLogOvertime(existingLog?.overtime_hours ? String(existingLog.overtime_hours) : '');
    setWorkLogSessions(existingLog?.sessions_count ? String(existingLog.sessions_count) : '');
    setWorkLogAbsent(existingLog?.absent_hours ? String(existingLog.absent_hours) : '');
    const paid = Number(existingLog?.leave_paid_hours) || 0;
    const unpaid = Number(existingLog?.leave_unpaid_hours) || 0;
    if (unpaid > 0 && paid === 0) {
      setWorkLogLeaveType('unpaid');
      setWorkLogLeaveHours(String(unpaid));
    } else if (paid > 0) {
      setWorkLogLeaveType('paid');
      setWorkLogLeaveHours(String(paid));
    } else {
      setWorkLogLeaveType('paid');
      setWorkLogLeaveHours('');
    }
    setWorkLogNotes(existingLog?.notes || '');
  };

  // Open Work Log Modal
  const handleOpenWorkLog = (staffId?: number) => {
    const chosenId = staffId || filteredStaff[0]?.id || 1;
    const st = staffMembers.find((s) => s.id === chosenId);
    const choices = getTargetSchoolChoicesForStaff(st);
    const defaultSc =
      selectedSchoolId !== 0 && choices.some((c) => c.id === selectedSchoolId)
        ? selectedSchoolId
        : choices[0]?.id || st?.school_id || 1;
    setWorkLogStaffId(chosenId);
    setWorkLogSchoolId(defaultSc);
    populateSingleWorkLogFields(chosenId, defaultSc);
    setWorkLogError('');
    setIsWorkLogModalOpen(true);
  };

  // Save Work Log
  const handleSaveWorkLog = (e: React.FormEvent) => {
    e.preventDefault();
    setWorkLogError('');
    const weekly = parseDecimalInput(workLogWeeklyHours);
    const hours = workLogHours.trim() !== '' ? parseDecimalInput(workLogHours) : roundHours(weekly * 4);
    const overtime = parseDecimalInput(workLogOvertime);
    const sessions = parseDecimalInput(workLogSessions);
    const absent = parseDecimalInput(workLogAbsent);
    const leaveHours = parseDecimalInput(workLogLeaveHours);

    if (hours === 0 && sessions === 0 && overtime === 0) {
      setWorkLogError('حداقل میزان ساعت کار در هفته / ماه یا تعداد جلسات را وارد نمایید.');
      return;
    }
    if ([hours, overtime, sessions, absent, leaveHours].some((v) => !Number.isFinite(v) || v < 0)) {
      setWorkLogError('مقادیر عددی نامعتبر است.');
      return;
    }
    if (hours > 0 && absent + leaveHours > hours) {
      setWorkLogError('مجموع ساعات غیبت و مرخصی نمی‌تواند بیشتر از ساعات کارکرد ماهانه باشد.');
      return;
    }

    const st = staffMembers.find((s) => s.id === workLogStaffId);
    if (!st) {
      setWorkLogError('پرسنل انتخاب شده معتبر نیست.');
      return;
    }
    const targetSchool = schools.find((sc) => sc.id === workLogSchoolId);
    const existingLog = staffWorkLogs.find((log) =>
      log.staff_id === st.id && Number(log.school_id) === Number(workLogSchoolId || st.school_id) && log.month_name === selectedMonth
    );

    addStaffWorkLog({
      staff_id: st.id,
      staff_name: st.name,
      school_id: workLogSchoolId || st.school_id,
      school_name: targetSchool?.name || st.school_name,
      month_name: selectedMonth,
      work_hours: hours,
      overtime_hours: overtime,
      sessions_count: sessions,
      absent_hours: absent,
      leave_paid_hours: workLogLeaveType === 'paid' ? leaveHours : 0,
      leave_unpaid_hours: workLogLeaveType === 'unpaid' ? leaveHours : 0,
      seniority_monthly_amount: existingLog?.seniority_monthly_amount ?? (Number(st.seniority_monthly_amount) || 0),
      notes: workLogNotes.trim(),
      recorded_by: currentUser?.name || 'مدیر مدرسه',
      date: todayJalali(),
    });

    setIsWorkLogModalOpen(false);
  };


  const buildBulkWorkLogDrafts = (schoolId: number): Record<number, BulkWorkLogDraft> => {
    const rows: Record<number, BulkWorkLogDraft> = {};
    staffMembers.filter((person) =>
      person.active && canUserAccessStaff(currentUser, person, schools) &&
      (person.is_all_schools || getStaffSchoolIds(person).includes(schoolId) || Number(person.school_id) === schoolId)
    ).forEach((person) => {
      const existing = staffWorkLogs.find((log) =>
        log.staff_id === person.id && Number(log.school_id) === schoolId && log.month_name === selectedMonth
      );
      const defaultWeekly = Number.parseFloat(latinDigits(person.weekly_hours || '').replace(/[^0-9.]/g, '')) || 0;
      const monthlyHours = existing ? Number(existing.work_hours || 0) : roundHours(defaultWeekly * 4);
      const weeklyHours = existing ? roundHours((Number(existing.work_hours) || 0) / 4) : defaultWeekly;
      rows[person.id] = {
        enabled: true,
        weekly: String(weeklyHours),
        hours: String(monthlyHours),
        overtime: String(existing?.overtime_hours ?? 0),
        sessions: String(existing?.sessions_count ?? 0),
        absent: String(existing?.absent_hours ?? 0),
        paidLeave: String(existing?.leave_paid_hours ?? 0),
        unpaidLeave: String(existing?.leave_unpaid_hours ?? 0),
        notes: existing?.notes || '',
      };
    });
    return rows;
  };

  const handleOpenBulkWorkLog = () => {
    const defaultSchool = selectedSchoolId !== 0
      ? selectedSchoolId
      : accessibleSchools[0]?.id || managerSchoolIds[0] || schools[0]?.id || 1;
    setBulkWorkLogSchoolId(defaultSchool);
    setBulkWorkLogDrafts(buildBulkWorkLogDrafts(defaultSchool));
    setBulkWorkLogError('');
    setIsBulkWorkLogModalOpen(true);
  };

  const handleEditWorkLog = (log: StaffWorkLog) => {
    const schoolId = Number(log.school_id);
    const drafts = buildBulkWorkLogDrafts(schoolId);
    Object.keys(drafts).forEach((id) => {
      drafts[Number(id)].enabled = Number(id) === log.staff_id;
    });
    setBulkWorkLogSchoolId(schoolId);
    setBulkWorkLogDrafts(drafts);
    setBulkWorkLogError('');
    setIsBulkWorkLogModalOpen(true);
  };

  const handleSaveBulkWorkLogs = (e: React.FormEvent) => {
    e.preventDefault();
    setBulkWorkLogError('');
    const selectedRows = Object.entries(bulkWorkLogDrafts).filter(([, draft]) => draft.enabled);
    if (!selectedRows.length) {
      setBulkWorkLogError('حداقل یک نفر را برای ثبت کارکرد انتخاب کنید.');
      return;
    }
    const toNumber = (value: string) => { const clean = latinDigits(value).replace(/,/g, '').trim(); return clean === '' ? 0 : Number(clean); };
    const invalid = selectedRows.find(([, draft]) => {
      const hours = toNumber(draft.hours);
      const absent = toNumber(draft.absent);
      const paid = toNumber(draft.paidLeave);
      const unpaid = toNumber(draft.unpaidLeave);
      const values = [toNumber(draft.weekly), hours, toNumber(draft.overtime), toNumber(draft.sessions), absent, paid, unpaid];
      return values.some((value) => !Number.isFinite(value) || value < 0) || absent + paid + unpaid > hours;
    });
    if (invalid) {
      setBulkWorkLogError('مقادیر نامعتبر است؛ مجموع غیبت و انواع مرخصی نباید از ساعات ماه بیشتر باشد.');
      return;
    }
    const school = schools.find((item) => item.id === bulkWorkLogSchoolId);
    selectedRows.forEach(([staffId, draft]) => {
      const person = staffMembers.find((item) => item.id === Number(staffId));
      if (!person) return;
      addStaffWorkLog({
        staff_id: person.id,
        staff_name: person.name,
        school_id: bulkWorkLogSchoolId,
        school_name: school?.name || person.school_name,
        month_name: selectedMonth,
        work_hours: toNumber(draft.hours),
        overtime_hours: toNumber(draft.overtime),
        sessions_count: toNumber(draft.sessions),
        absent_hours: toNumber(draft.absent),
        leave_paid_hours: toNumber(draft.paidLeave),
        leave_unpaid_hours: toNumber(draft.unpaidLeave),
        seniority_monthly_amount: Number(person.seniority_monthly_amount) || 0,
        notes: draft.notes.trim(),
        recorded_by: currentUser?.name || 'مدیر مدرسه',
        date: todayJalali(),
      });
    });
    setIsBulkWorkLogModalOpen(false);
    setNotice({ type: 'success', text: 'کارکرد ' + selectedRows.length + ' نفر برای ' + selectedMonth + ' ثبت و برای همگام‌سازی آماده شد.' });
  };

  // Open Payment Modal
  const handleOpenPayment = (staffId?: number, type: 'salary' | 'insurance' = 'salary') => {
    const targetId = staffId || filteredStaff[0]?.id || 1;
    const targetStaff = staffMembers.find((s) => s.id === targetId);
    const choices = getTargetSchoolChoicesForStaff(targetStaff);
    const defaultSc =
      selectedSchoolId !== 0 && choices.some((c) => c.id === selectedSchoolId)
        ? selectedSchoolId
        : choices[0]?.id || targetStaff?.school_id || 1;
    setPayStaffId(targetId);
    setPaySchoolId(defaultSc);
    setPayType(type);
    setPayMonth(selectedMonth);
    setPayDate(todayJalali());
    setPayTrackingCode('');
    setPaySource('bank');
    setPayAttachment('');
    setPayNotes('');
    setPaymentError('');

    const calc = calculateStaffPayroll(targetId, selectedMonth);

    if (type === 'salary') {
      setPayGrossAmount(calc.grossAmount.toLocaleString('en-US'));
      setPayInsuranceDeduction(calc.insuranceEmployee.toLocaleString('en-US'));
      setPayNetAmount(calc.netPayable.toLocaleString('en-US'));
      setPayNotes(`واریز حقوق ${selectedMonth} به شماره حساب/کارت ${targetStaff?.bank_card_or_sheba || targetStaff?.bank_account_number || 'بانکی'}`);
    } else {
      const totalIns = calc.insuranceEmployer + calc.insuranceEmployee;
      setPayGrossAmount(totalIns.toLocaleString('en-US'));
      setPayInsuranceDeduction('0');
      setPayNetAmount(totalIns.toLocaleString('en-US'));
      setPayNotes(`پرداخت حق بیمه تامین اجتماعی ماه ${selectedMonth} شعبه شهرضا`);
    }

    setIsPaymentModalOpen(true);
  };

  // Save Payment
  const handleSavePayment = (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError('');

    const net = Number(latinDigits(payNetAmount).replace(/\D/g, '')) || 0;
    const gross = Number(latinDigits(payGrossAmount).replace(/\D/g, '')) || 0;
    const ins = Number(latinDigits(payInsuranceDeduction).replace(/\D/g, '')) || 0;

    if (net <= 0) {
      setPaymentError('مبلغ خالص پرداختی باید بزرگتر از صفر باشد.');
      return;
    }
    if (!payTrackingCode.trim()) {
      setPaymentError('شماره پیگیری واریز بانکی الزامی است.');
      return;
    }
    if (!payAttachment || !payAttachment.trim()) {
      setPaymentError('ارسال عکس فیش واریز یا رسید پرداخت الزامی است. لطفاً تصویر رسید را با دوربین یا گالری الصاق نمایید.');
      return;
    }

    const st = staffMembers.find((s) => s.id === payStaffId);
    if (!st) {
      setPaymentError('پرسنل انتخاب شده معتبر نیست.');
      return;
    }
    const targetSchool = schools.find((sc) => sc.id === paySchoolId);

    addPayrollPayment({
      staff_id: st.id,
      staff_name: st.name,
      school_id: paySchoolId || st.school_id,
      school_name: targetSchool?.name || st.school_name,
      month_name: payMonth,
      payment_type: payType,
      gross_amount: gross,
      insurance_deduction: ins,
      net_paid_amount: net,
      payment_date: jalaliToIso(payDate),
      tracking_code: payTrackingCode.trim(),
      source: paySource,
      attachment_url: payAttachment,
      notes: payNotes.trim(),
    });

    setIsPaymentModalOpen(false);
  };

  // Open Pay Slip
  const handleOpenPaySlip = (st: StaffMember) => {
    const calc = calculateStaffPayroll(st.id, selectedMonth);
    const existingPayment = payrollPayments.find(
      (p) => p.staff_id === st.id && p.month_name === selectedMonth && p.payment_type === 'salary'
    );
    setPrintSlipData({
      staff: st,
      payroll: calc,
      monthName: selectedMonth,
      payment: existingPayment,
    });
  };

  const workLogStaffObj = staffMembers.find((s) => s.id === workLogStaffId);
  const workLogSchoolChoices = getTargetSchoolChoicesForStaff(workLogStaffObj);
  const payStaffObj = staffMembers.find((s) => s.id === payStaffId);
  const paySchoolChoices = getTargetSchoolChoicesForStaff(payStaffObj);

  const foreignSchoolsForEditing = useMemo(() => {
    if (!editingStaff || isSenior) return [];
    const foreignIds = getStaffSchoolIds(editingStaff).filter((sid) => !managerSchoolIds.includes(sid));
    return foreignIds.map((sid) => schools.find((sc) => sc.id === sid)?.name || `مدرسه ${sid}`);
  }, [editingStaff, isSenior, managerSchoolIds, schools]);

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-16">
      <Header title="مدیریت کارکنان، معلمان و پرداخت حقوق" />

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-5">
        {/* Banner */}
        <div
          className="rounded-3xl p-5 sm:p-6 text-white shadow-xl relative overflow-hidden"
          style={{
            background: `linear-gradient(135deg, ${accentColor} 0%, #2c0f38 100%)`,
          }}
        >
          <div className="relative z-10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <span className="text-[11px] font-bold text-[#f5dff2]/90 tracking-wide">
                مدرسه القرآن الکریم شهرضا • امور اداری و منابع انسانی
              </span>
              <h2 className="text-xl sm:text-2xl font-black font-neyrizi tracking-wide mt-1">
                مدیریت جامع پرسنل، معلمان و حقوق دستمزد
              </h2>
              <p className="text-xs text-[#f5dff2]/85 mt-1 max-w-2xl leading-relaxed">
                پرونده کامل پرسنل چندمدرسه‌ای، تصویر پرسنلی، ثبت کارکرد ساعتی و صدور فیش حقوقی
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
              {isSenior && pushMissingStaffToSheet && (
                <button
                  type="button"
                  disabled={isPushingSheet}
                  onClick={() => void handlePushMissingToSheet()}
                  className="w-full sm:w-auto px-3.5 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-1.5 border border-white/25 disabled:opacity-50"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>{isPushingSheet ? 'در حال افزودن...' : 'ارسال پرسنل به شیت'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleOpenStaffSms({ templateId: 'eid_nowruz', audience: 'all' })}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-1.5 border border-white/25"
              >
                <MessageSquare className="w-4 h-4" />
                <span>پیامک مناسبتی پرسنل</span>
              </button>

              <button
                type="button"
                onClick={() => setIsExcelModalOpen(true)}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-2xl bg-white/95 hover:bg-white text-[#341648] font-bold text-xs shadow-sm transition-all active:scale-95 flex items-center justify-center gap-1.5 border border-amber-300/60"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>ورود از اکسل</span>
              </button>

              <button
                type="button"
                onClick={handleOpenAddStaff}
                className="w-full sm:w-auto px-4 py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-[#341648] font-bold text-xs shadow-sm transition-all active:scale-95 flex items-center justify-center gap-1.5"
              >
                <PlusCircle className="w-4 h-4" />
                <span>افزودن پرسنل جدید</span>
              </button>
            </div>
          </div>
        </div>

        {/* Inline Status Notice */}
        {notice && (
          <div
            className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-1 rounded-lg hover:bg-black/5"
              aria-label="بستن اعلان"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Global Filter Bar: Month & School */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#e5dde8] shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <span className="text-xs font-bold text-[#341648] whitespace-nowrap">دوره کارکرد:</span>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-2 bg-[#fcfaff] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#341648] focus:outline-hidden"
            >
              {MONTH_NAMES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {isSenior ? (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs font-bold text-[#341648] whitespace-nowrap">مدرسه:</span>
                <SchoolSelect
                  schools={schools}
                  value={selectedSchoolId}
                  onChange={(value) => setSelectedSchoolId(Number(value))}
                  className="px-3 py-2 bg-[#fcfaff] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#341648] focus:outline-hidden w-full sm:w-auto"
                  includeAll
                  allValue={0}
                  allLabel="همه مدارس و مراکز قرآنی شهرضا"
                />
              </div>
            ) : accessibleSchools.length > 1 ? (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <span className="text-xs font-bold text-[#341648] whitespace-nowrap">مدرسه:</span>
                <select
                  value={selectedSchoolId}
                  onChange={(e) => setSelectedSchoolId(Number(e.target.value))}
                  className="px-3 py-2 bg-[#fcfaff] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#341648] focus:outline-hidden w-full sm:w-auto"
                >
                  <option value={0}>همه مدارس من ({accessibleSchools.length})</option>
                  {accessibleSchools.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span className="text-xs font-bold text-gray-700 bg-gray-100 px-3 py-1.5 rounded-xl border border-gray-200">
                {accessibleSchools[0]?.name || currentUser?.school_name || 'مدرسه شما'}
              </span>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-[#e5dde8] shadow-xs overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('staff')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeTab === 'staff'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
            style={activeTab === 'staff' ? { backgroundColor: accentColor } : {}}
          >
            <Users className="w-4 h-4" />
            <span className="tabular-nums">معلمان و پرسنل ({filteredStaff.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('work_logs')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeTab === 'work_logs'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
            style={activeTab === 'work_logs' ? { backgroundColor: accentColor } : {}}
          >
            <Clock className="w-4 h-4" />
            <span className="tabular-nums">کارکرد ساعتی ({filteredWorkLogs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payroll')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeTab === 'payroll'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
            style={activeTab === 'payroll' ? { backgroundColor: accentColor } : {}}
          >
            <CreditCard className="w-4 h-4" />
            <span className="tabular-nums">پرداخت حقوق و بیمه ({filteredPayments.length})</span>
          </button>
        </div>

        {/* Tab 1: Staff Directory */}
        {activeTab === 'staff' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#e5dde8] p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 border border-amber-200/70 flex items-center justify-center shrink-0">
                    <Cake className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-[#341648]">
                      یادآوری تولد همکاران (۷ روز آینده) و پیامک مناسبتی
                    </div>
                    <div className="text-[11px] text-gray-500 mt-0.5">
                      {upcomingStaffBirthdays.length > 0
                        ? `${toPersianDigits(upcomingStaffBirthdays.length)} همکار در یک هفته آینده سالروز تولد دارند.`
                        : 'در ۷ روز آینده تولدی ثبت نشده است؛ برای ارسال تبریک اعیاد یا پیامک به پرسنل از دکمه روبه‌رو استفاده کنید.'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {upcomingStaffBirthdays.some((b) => b.hasValidPhone) && (
                    <button
                      type="button"
                      onClick={() => handleOpenBirthdaySms()}
                      className="px-3.5 py-2 rounded-xl bg-[#62205f] hover:opacity-95 text-white text-xs font-bold whitespace-nowrap"
                      style={{ backgroundColor: accentColor }}
                    >
                      ارسال تبریک تولدها
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenStaffSms({ templateId: 'eid_nowruz', audience: 'all' })}
                    className="px-3.5 py-2 rounded-xl border border-[#e5dde8] bg-[#fcfaff] hover:bg-purple-50 text-[#341648] text-xs font-bold whitespace-nowrap flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-purple-700" />
                    <span>پیامک اعیاد و مناسبت‌ها</span>
                  </button>
                </div>
              </div>

              {upcomingStaffBirthdays.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-gray-100">
                  {upcomingStaffBirthdays.map((item) => {
                    const greeted = wasStaffGreetedRecently(item.staff, smsLogs, 10);
                    return (
                      <div
                        key={item.staff.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#fcfaff] border border-[#ede5ef] text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#341648] truncate">{item.staff.name}</div>
                          <div className="text-[11px] text-gray-500 mt-0.5 truncate">
                            {formatBirthdayCountdownLabel(item.daysUntil)} · {item.jalaliDateLabel}
                            {greeted ? ' · تبریک ارسال شد' : !item.hasValidPhone ? ' · بدون موبایل معتبر' : ''}
                          </div>
                        </div>
                        {item.hasValidPhone && (
                          <button
                            type="button"
                            onClick={() => handleOpenBirthdaySms([item.staff.id])}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-purple-200 hover:bg-purple-50 text-[#62205f] text-[11px] font-bold shrink-0 whitespace-nowrap"
                          >
                            {greeted ? 'ارسال مجدد' : 'ارسال تبریک'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="bg-white rounded-3xl p-4 border border-[#e5dde8] shadow-xs">
              <PersianSearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="جست‌وجوی نام، سمت، کدملی، شماره همراه یا نام مدرسه..."
                buttonLabel="جستجو"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredStaff.length === 0 ? (
                <div className="col-span-full bg-white rounded-3xl p-12 text-center text-gray-400 space-y-2 border border-[#e5dde8]">
                  <GraduationCap className="w-10 h-10 mx-auto text-gray-300" />
                  <p className="text-sm font-bold text-gray-600">پرسنل یا معلمی یافت نشد.</p>
                  <button
                    type="button"
                    onClick={handleOpenAddStaff}
                    className="mt-2 px-4 py-2 bg-purple-700 text-white rounded-xl text-xs font-bold"
                  >
                    افزودن اولین معلم / پرسنل
                  </button>
                </div>
              ) : (
                filteredStaff.map((st) => {
                  const calc = calculateStaffPayroll(st.id, selectedMonth);
                  const staffSchoolsList = getStaffSchoolNames(st, schools);
                  const canManage = canUserManageStaff(currentUser, st, schools);
                  const accountDisplay = st.bank_card_or_sheba || st.bank_account_number || st.sheba_number;

                  return (
                    <div
                      key={st.id}
                      className="bg-white rounded-3xl p-5 border border-[#e5dde8] hover:border-purple-300 shadow-xs transition-all space-y-3.5 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            {st.photo_url ? (
                              <button
                                type="button"
                                onClick={() => setViewingPhoto({ url: st.photo_url!, title: `تصویر پرسنلی - ${st.name}` })}
                                className="w-12 h-12 rounded-2xl overflow-hidden border border-[#e5dde8] shrink-0 bg-[#f5f2f7] hover:ring-2 hover:ring-purple-400 transition-all"
                                title="بزرگ‌نمایی تصویر پرسنلی"
                              >
                                <AttachmentImg src={st.photo_url} alt={st.name} className="w-full h-full object-cover" />
                              </button>
                            ) : (
                              <div className="w-12 h-12 rounded-2xl bg-[#f5f2f7] text-[#62205f] flex items-center justify-center font-bold border border-[#e5dde8] shrink-0">
                                <UserIcon className="w-5 h-5" />
                              </div>
                            )}

                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setViewingStaff(st)}
                                className="text-right text-sm font-bold text-[#341648] hover:text-[#62205f] transition-colors truncate block max-w-full"
                              >
                                {st.name}
                              </button>
                              <div className="text-[11px] text-gray-500 mt-0.5 truncate">
                                {st.role_title}
                                {st.father_name ? ` • فرزند ${st.father_name}` : ''}
                                {st.hire_year ? ` • استخدام ${st.hire_year}` : ''}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 mt-1.5">
                                {staffSchoolsList.slice(0, 2).map((sname, idx) => (
                                  <span
                                    key={idx}
                                    className="text-[10px] bg-[#f5f2f7] text-[#341648] font-semibold px-2 py-0.5 rounded-md border border-[#e5dde8]"
                                  >
                                    {sname}
                                  </span>
                                ))}
                                {staffSchoolsList.length > 2 && (
                                  <span className="text-[10px] text-gray-500 font-semibold px-1.5">
                                    +{staffSchoolsList.length - 2} مدرسه
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/60 shrink-0">
                            {st.contract_type === 'hourly'
                              ? 'ساعتی'
                              : st.contract_type === 'session'
                              ? 'جلسه‌ای'
                              : 'ماهانه'}
                          </span>
                        </div>

                        {/* Concise Scannable Info Grid */}
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-gray-600 pt-3 border-t border-gray-100">
                          <div>
                            <span className="text-gray-400">تلفن همراه:</span>{' '}
                            <span className="font-mono tabular-nums font-bold text-gray-800" dir="ltr">
                              {st.phone}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-400">کد ملی:</span>{' '}
                            <span className="font-mono tabular-nums text-gray-800" dir="ltr">
                              {st.national_id || '---'}
                            </span>
                          </div>
                          <div className="truncate">
                            <span className="text-gray-400">تحصیلات:</span>{' '}
                            <span className="text-gray-800 font-semibold">
                              {[st.education_degree, st.education_field].filter(Boolean).join(' - ') || '---'}
                            </span>
                          </div>
                          <div className="truncate">
                            <span className="text-gray-400">پایه / سابقه:</span>{' '}
                            <span className="text-gray-800">
                              {st.teaching_grade || (st.experience_years ? `${st.experience_years} سال` : '---')}
                            </span>
                          </div>
                          {accountDisplay && (
                            <div className="col-span-2 truncate text-[11px]">
                              <span className="text-gray-400">کارت/حساب:</span>{' '}
                              <span className="font-mono tabular-nums text-gray-700" dir="ltr">
                                {accountDisplay}
                              </span>
                            </div>
                          )}
                          {(st.kol_code || st.moeen_code || st.tafsili_code) && (
                            <div className="col-span-2 bg-amber-50/70 px-2 py-1 rounded-lg border border-amber-200 flex items-center justify-between text-[11px]">
                              <span className="text-amber-900 font-bold">پارسیان:</span>
                              <span className="font-mono tabular-nums font-bold text-amber-950" dir="ltr">
                                {st.kol_code || '-'}/{st.moeen_code || '-'}/{st.tafsili_code || '-'}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Month Work Log Bar */}
                        <div className="bg-[#fcfaff] px-3 py-2 rounded-xl border border-[#ede5ef] flex items-center justify-between text-xs">
                          <span className="text-[#341648] font-bold">کارکرد {selectedMonth}:</span>
                          <span className="font-bold text-[#62205f] tabular-nums">
                            {calc.workHours} ساعت + {calc.overtimeHours} اضافه
                            {calc.sessionsCount > 0 ? ` + ${calc.sessionsCount} جلسه` : ''}
                          </span>
                        </div>
                      </div>

                      {/* Actions Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingStaff(st)}
                            className="px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold flex items-center gap-1 text-[11px]"
                            title="مشاهده پرونده کامل پرسنل"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>پرونده</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenWorkLog(st.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-purple-100/80 hover:bg-purple-200 text-purple-900 font-bold flex items-center gap-1 text-[11px]"
                            title="ثبت ساعت کارکرد ماهانه"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>کارکرد</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenPaySlip(st)}
                            className="px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold flex items-center gap-1 text-[11px]"
                            title="مشاهده و چاپ فیش حقوقی"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>فیش</span>
                          </button>
                          {isValidStaffSmsPhone(st.phone) && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenStaffSms({
                                  templateId: 'appreciation',
                                  staffIds: [st.id],
                                  audience: 'all',
                                })
                              }
                              className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/70 font-bold flex items-center gap-1 text-[11px]"
                              title="ارسال پیامک به این همکار"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>پیامک</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          {isSenior && (
                            <button
                              type="button"
                              onClick={() => handleOpenPayment(st.id, 'salary')}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1 text-[11px]"
                              title="پرداخت حقوق ماهانه"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>پرداخت</span>
                            </button>
                          )}
                          {canManage ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEditStaff(st)}
                                className="p-1.5 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-600"
                                title="ویرایش مشخصات"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTarget(st)}
                                className="p-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                                title={
                                  !isSenior && getStaffSchoolIds(st).some((sid) => !managerSchoolIds.includes(sid))
                                    ? 'حذف از مدرسه شما'
                                    : 'حذف پرسنل'
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="text-[10px] text-gray-400 font-semibold px-2">کل مجموعه</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Work Logs */}
        {activeTab === 'work_logs' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#341648]">
                  گزارش کارکرد معلمان و مربیان در دوره {selectedMonth}
                </h3>
                <p className="text-xs text-gray-500">
                  ثبت ساعات کارکرد عادی، اضافه‌کار، جلسات تدریس قرآن و غیبت
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={handleOpenBulkWorkLog}
                  className="px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تأیید کارکرد ماهانه همه پرسنل</span>
                </button>
                <button type="button" onClick={() => handleOpenWorkLog()}
                  className="px-3 py-2.5 rounded-xl border border-purple-200 text-purple-800 font-bold text-xs flex items-center gap-1.5">
                  <PlusCircle className="w-4 h-4" />
                  <span>ثبت تکی</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-[#e5dde8] shadow-xs overflow-hidden">
              {filteredWorkLogs.length === 0 ? (
                <div className="p-12 text-center text-gray-400 space-y-2">
                  <Clock className="w-10 h-10 mx-auto text-gray-300" />
                  <p className="text-sm font-bold text-gray-600">هنوز کارکردی برای دوره {selectedMonth} ثبت نشده است.</p>
                  <p className="text-xs">مدیران مدارس می‌توانند با زدن دکمه «ثبت کارکرد جدید» ساعات معلمان خود را وارد نمایند.</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {filteredWorkLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-4 hover:bg-[#fcfaff] transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#341648]">{log.staff_name}</span>
                          <span className="text-[10px] bg-purple-100 text-purple-900 font-semibold px-2 py-0.5 rounded-md">
                            {log.school_name}
                          </span>
                          <span className="text-[10px] bg-gray-100 text-gray-700 px-2 py-0.5 rounded-md">
                            {log.month_name}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
                          <span>ساعات ماه: <strong className="font-mono text-purple-900">{log.work_hours} ساعت</strong> <span className="text-[11px] text-gray-400">({roundHours(log.work_hours / 4)} هفتگی × ۴)</span></span>
                          <span>•</span>
                          <span>اضافه‌کار: <strong className="font-mono text-amber-700">{log.overtime_hours} ساعت</strong></span>
                          <span>غیبت: <strong className="font-mono text-rose-700">{log.absent_hours || 0} ساعت</strong></span>
                          <span>مرخصی با حقوق: <strong className="font-mono text-emerald-700">{log.leave_paid_hours || 0} ساعت</strong></span>
                          <span>مرخصی بدون حقوق: <strong className="font-mono text-rose-700">{log.leave_unpaid_hours || 0} ساعت</strong></span>
                          {(log.seniority_monthly_amount || 0) > 0 && (
                            <span>پایه سنوات: <strong className="font-mono text-indigo-700">{formatRial(log.seniority_monthly_amount || 0)} ریال</strong></span>
                          )}
                          {log.sessions_count ? (
                            <>
                              <span>•</span>
                              <span>جلسات: <strong className="font-mono text-emerald-700">{log.sessions_count} جلسه</strong></span>
                            </>
                          ) : null}
                          {log.notes && (
                            <>
                              <span>•</span>
                              <span className="text-gray-500">{log.notes}</span>
                            </>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          ثبت‌شده توسط: {log.recorded_by} در تاریخ {log.date}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button type="button" onClick={() => handleEditWorkLog(log)}
                          className="p-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs" title="ویرایش کارکرد ماهانه">
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteStaffWorkLog(log.id)}
                          className="p-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs"
                          title="حذف رکورد"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Payroll & Insurance Payments */}
        {activeTab === 'payroll' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#341648]">
                  مدیریت پرداخت حقوق و پرداخت بیمه تامین اجتماعی ({selectedMonth})
                </h3>
                <p className="text-xs text-gray-500">
                  پرداخت‌های ثبت‌شده مستقیماً در هزینه‌ها و تراز مالی مدرسه محاسبه می‌گردند
                </p>
              </div>

              {isSenior && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenPayment(undefined, 'salary')}
                    className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>ثبت پرداخت حقوق</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenPayment(undefined, 'insurance')}
                    className="px-3.5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>ثبت پرداخت بیمه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsInsurancePdfOpen(true)}
                    className="px-3.5 py-2.5 rounded-xl bg-[#62205f] hover:brightness-110 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
                  >
                    <FileUp className="w-4 h-4" />
                    <span>آپلود PDF بیمه و سرشکن</span>
                  </button>
                </div>
              )}
            </div>

            {schoolInsuranceSummary.length > 0 && (
              <div className="bg-white rounded-3xl p-4 border border-[#e5dde8] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-black text-[#341648] flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-indigo-700" />
                    <span>سرشکن بیمه ثبت‌شده به تفکیک مدارس ({selectedMonth})</span>
                  </h4>
                  <span className="text-xs font-black text-indigo-900 tabular-nums">
                    جمع کل: {formatRial(schoolInsuranceSummary.reduce((s, x) => s + x.amount, 0))} ریال
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {schoolInsuranceSummary.map((sc) => (
                    <div
                      key={sc.school_id}
                      className="rounded-xl border border-indigo-100 bg-indigo-50/40 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#341648] truncate">{sc.school_name}</div>
                        <div className="text-[10.5px] text-gray-500 tabular-nums">{toPersianDigits(sc.count)} نفر</div>
                      </div>
                      <span className="font-black text-indigo-900 tabular-nums shrink-0">
                        {formatRial(sc.amount)} ریال
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white rounded-3xl border border-[#e5dde8] shadow-xs overflow-hidden">
              {filteredPayments.length === 0 ? (
                <div className="p-12 text-center text-gray-400 space-y-2">
                  <CreditCard className="w-10 h-10 mx-auto text-gray-300" />
                  <p className="text-sm font-bold text-gray-600">هنوز پرداختی در دوره {selectedMonth} ثبت نشده است.</p>
                  {isSenior ? (
                    <p className="text-xs">جهت ثبت واریز حقوق معلمان یا بیمه تأمین اجتماعی، از دکمه‌های بالا استفاده فرمایید.</p>
                  ) : (
                    <p className="text-xs">پرداخت حقوق توسط کاربر ارشد سامانه ثبت می‌گردد.</p>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {filteredPayments.map((p) => (
                    <div
                      key={p.id}
                      className="p-4 hover:bg-[#fcfaff] transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#341648]">{p.staff_name}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              p.payment_type === 'salary'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {p.payment_type === 'salary' ? 'پرداخت حقوق' : 'پرداخت بیمه تامین اجتماعی'}
                          </span>
                          <span className="text-[10px] bg-purple-100 text-purple-900 font-semibold px-2 py-0.5 rounded-md">
                            {p.school_name}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
                          <span>
                            خالص پرداختی:{' '}
                            <strong className="font-mono font-bold text-emerald-700">
                              {formatRial(p.net_paid_amount)} ریال
                            </strong>
                          </span>
                          <span>•</span>
                          <span>پیگیری: <strong className="font-mono text-gray-700">{p.tracking_code}</strong></span>
                          <span>•</span>
                          <span>تاریخ: <span className="font-mono text-gray-700">{jalaliFromGregorian(p.payment_date)}</span></span>
                          {p.notes && (
                            <>
                              <span>•</span>
                              <span className="text-gray-500">{p.notes}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        {p.attachment_url && (
                          <button
                            type="button"
                            onClick={() => void openAttachment(p.attachment_url!)}
                            className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-purple-700 text-xs font-bold flex items-center gap-1 shadow-2xs"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>رسید</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const st = staffMembers.find((s) => s.id === p.staff_id);
                            if (st) {
                              const calc = calculateStaffPayroll(st.id, p.month_name);
                              setPrintSlipData({
                                staff: st,
                                payroll: calc,
                                monthName: p.month_name,
                                payment: p,
                              });
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-purple-100 hover:bg-purple-200 text-purple-900 text-xs font-bold flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>چاپ فیش</span>
                        </button>

                        {isSenior && (
                          <button
                            type="button"
                            onClick={() => deletePayrollPayment(p.id)}
                            className="p-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs"
                            title="حذف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <InsurancePdfModal
        open={isInsurancePdfOpen}
        onClose={() => setIsInsurancePdfOpen(false)}
        defaultMonth={selectedMonth}
        monthOptions={MONTH_NAMES}
        onSaved={(summaryText) => setNotice({ type: 'success', text: summaryText })}
      />

      {/* Staff Profile Detail Modal */}
      {viewingStaff && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setViewingStaff(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 space-y-5 shadow-2xl border border-[#e5dde8] max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4">
              <div className="flex items-center gap-3.5">
                {viewingStaff.photo_url ? (
                  <button
                    type="button"
                    onClick={() =>
                      setViewingPhoto({ url: viewingStaff.photo_url!, title: `تصویر پرسنلی - ${viewingStaff.name}` })
                    }
                    className="w-16 h-16 rounded-2xl overflow-hidden border-2 border-purple-200 shrink-0 bg-[#f5f2f7] hover:ring-2 hover:ring-purple-500 transition-all"
                  >
                    <AttachmentImg src={viewingStaff.photo_url} alt={viewingStaff.name} className="w-full h-full object-cover" />
                  </button>
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-[#f5f2f7] text-[#62205f] flex items-center justify-center border border-[#e5dde8] shrink-0">
                    <UserIcon className="w-7 h-7" />
                  </div>
                )}
                <div>
                  <h4 className="text-base sm:text-lg font-black text-[#341648]">{viewingStaff.name}</h4>
                  <div className="text-xs text-gray-600 mt-0.5">
                    {viewingStaff.role_title}
                    {viewingStaff.father_name ? ` • فرزند ${viewingStaff.father_name}` : ''}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {getStaffSchoolNames(viewingStaff, schools).map((scName, idx) => (
                      <span
                        key={idx}
                        className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-900 border border-purple-200"
                      >
                        {scName}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {canUserManageStaff(currentUser, viewingStaff, schools) && (
                  <button
                    type="button"
                    onClick={() => {
                      const st = viewingStaff;
                      setViewingStaff(null);
                      handleOpenEditStaff(st);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>ویرایش</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewingStaff(null)}
                  className="p-2 rounded-xl hover:bg-gray-100 text-gray-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Section 1: Identity & Family */}
            <div className="bg-[#fcfaff] rounded-2xl p-4 border border-[#ede5ef] space-y-2.5">
              <div className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5 text-[#62205f]" />
                <span>اطلاعات هویتی و خانوادگی</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div><span className="text-gray-400">کد ملی:</span> <strong className="font-mono tabular-nums">{viewingStaff.national_id || '---'}</strong></div>
                <div><span className="text-gray-400">تاریخ تولد:</span> <strong className="font-mono tabular-nums">{viewingStaff.birth_date || '---'}</strong></div>
                <div><span className="text-gray-400">شماره شناسنامه:</span> <strong className="font-mono tabular-nums">{viewingStaff.id_number || '---'}</strong></div>
                <div><span className="text-gray-400">کد پرسنلی:</span> <strong className="font-mono tabular-nums">{viewingStaff.personnel_code || '---'}</strong></div>
                <div><span className="text-gray-400">وضعیت تاهل:</span> <strong>{viewingStaff.marital_status || '---'}</strong></div>
                <div><span className="text-gray-400">همسر در قید حیات:</span> <strong>{viewingStaff.spouse_alive || '---'}</strong></div>
                <div><span className="text-gray-400">تعداد فرزند:</span> <strong className="tabular-nums">{viewingStaff.children_count ?? '---'}</strong></div>
                <div><span className="text-gray-400">دختر مجرد:</span> <strong className="tabular-nums">{viewingStaff.unmarried_daughters ?? '---'}</strong></div>
                <div><span className="text-gray-400">پسر زیر ۱۸ سال:</span> <strong className="tabular-nums">{viewingStaff.under18_sons ?? '---'}</strong></div>
              </div>
            </div>

            {/* Section 2: Education & Teaching */}
            <div className="bg-[#fcfaff] rounded-2xl p-4 border border-[#ede5ef] space-y-2.5">
              <div className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#62205f]" />
                <span>تحصیلات، سوابق و تدریس</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div><span className="text-gray-400">سال استخدام در مدرسه:</span> <strong className="font-mono tabular-nums">{viewingStaff.hire_year || 'ثبت‌نشده'}</strong></div>
                <div><span className="text-gray-400">مدرک تحصیلی:</span> <strong>{viewingStaff.education_degree || '---'}</strong></div>
                <div><span className="text-gray-400">رشته تحصیلی:</span> <strong>{viewingStaff.education_field || '---'}</strong></div>
                <div><span className="text-gray-400">سابقه تا ۱۴۰۵/۶:</span> <strong>{viewingStaff.experience_years || '---'}</strong></div>
                <div><span className="text-gray-400">تدریس هفتگی:</span> <strong>{viewingStaff.weekly_hours || '---'}</strong></div>
                <div><span className="text-gray-400">پایه تدریس:</span> <strong>{viewingStaff.teaching_grade || '---'}</strong></div>
                <div><span className="text-gray-400">تعداد دانش‌آموز:</span> <strong>{viewingStaff.student_count || '---'}</strong></div>
                <div className="sm:col-span-2"><span className="text-gray-400">چند کلاس / خصوصی:</span> <strong>{viewingStaff.private_teaching || '---'}</strong></div>
              </div>
            </div>

            {/* Section 3: Contact & Address */}
            <div className="bg-[#fcfaff] rounded-2xl p-4 border border-[#ede5ef] space-y-2.5">
              <div className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#62205f]" />
                <span>اطلاعات تماس و محل سکونت</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div><span className="text-gray-400">همراه:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.phone || '---'}</strong></div>
                <div><span className="text-gray-400">تلفن منزل:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.home_phone || '---'}</strong></div>
                <div><span className="text-gray-400">ایتا:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.eitaa_phone || '---'}</strong></div>
                <div><span className="text-gray-400">شاد:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.shad_phone || '---'}</strong></div>
                <div className="col-span-2 flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
                  <span><span className="text-gray-400">آدرس:</span> <strong>{viewingStaff.address || '---'}</strong></span>
                </div>
              </div>
            </div>

            {/* Section 4: Banking & Insurance */}
            <div className="bg-[#fcfaff] rounded-2xl p-4 border border-[#ede5ef] space-y-2.5">
              <div className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#62205f]" />
                <span>اطلاعات بانکی، بیمه و حقوق</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div><span className="text-gray-400">شماره کارت:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.bank_card_or_sheba || '---'}</strong></div>
                <div><span className="text-gray-400">شماره حساب ملی:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.bank_account_number || '---'}</strong></div>
                <div className="sm:col-span-2"><span className="text-gray-400">شماره شبا:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.sheba_number || '---'}</strong></div>
                <div><span className="text-gray-400">کل سابقه بیمه:</span> <strong>{viewingStaff.total_insurance_years || '---'}</strong></div>
                <div><span className="text-gray-400">بیمه مدرسه القرآن:</span> <strong>{viewingStaff.quran_school_insurance_years || '---'}</strong></div>
                <div><span className="text-gray-400">کد بیمه:</span> <strong className="font-mono tabular-nums" dir="ltr">{viewingStaff.insurance_code || '---'}</strong></div>
                <div>
                  <span className="text-gray-400">نرخ / حقوق پایه:</span>{' '}
                  <strong className="font-mono tabular-nums">
                    {viewingStaff.hourly_rate
                      ? `${formatRial(viewingStaff.hourly_rate)} ساعتی`
                      : viewingStaff.base_salary
                      ? `${formatRial(viewingStaff.base_salary)} پایه`
                      : 'تعیین‌نشده'}
                  </strong>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-gray-400">پایه سنوات ماهانه مصوب سال جاری:</span>{' '}
                  <strong className="font-mono tabular-nums text-purple-900">
                    {viewingStaff.seniority_monthly_amount
                      ? `${formatRial(viewingStaff.seniority_monthly_amount)} ریال`
                      : 'تعیین‌نشده'}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete / Detach Confirm Modal */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteTarget(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-[#e5dde8]"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-bold text-[#341648]">تایید حذف پرسنل</h4>
            {!isSenior && getStaffSchoolIds(confirmDeleteTarget).some((sid) => !managerSchoolIds.includes(sid)) ? (
              <p className="text-xs text-gray-600 leading-relaxed">
                «<strong>{confirmDeleteTarget.name}</strong>» علاوه بر مدرسه شما، در سایر مدارس مجموعه نیز فعال است. با تایید حذف، این نیرو فقط از فهرست مدرسه شما جدا شده و پرونده او در سایر مدارس حفظ می‌شود.
              </p>
            ) : (
              <p className="text-xs text-gray-600 leading-relaxed">
                آیا از حذف کامل پرونده «<strong>{confirmDeleteTarget.name}</strong>» اطمینان دارید؟
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                تایید حذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Staff Add / Edit Modal (Multi-Section Tabs) */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 space-y-4 shadow-2xl border border-[#e5dde8] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 shrink-0">
              <h4 className="text-base font-bold text-[#341648]">
                {editingStaff ? `ویرایش پرونده ${editingStaff.name}` : 'ثبت پرونده پرسنل / معلم جدید'}
              </h4>
              <button
                type="button"
                onClick={() => setIsStaffModalOpen(false)}
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Section Tabs */}
            <div className="flex items-center gap-1.5 bg-[#fcfaff] p-1.5 rounded-2xl border border-[#ede5ef] overflow-x-auto shrink-0">
              {(
                [
                  { id: 'basic', label: 'پایه، تصویر و مدارس' },
                  { id: 'personal', label: 'هویتی و تحصیلات' },
                  { id: 'contact', label: 'تماس و آدرس' },
                  { id: 'finance', label: 'بانکی، بیمه و حقوق' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFormTab(tab.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    formTab === tab.id
                      ? 'bg-[#62205f] text-white shadow-xs'
                      : 'text-gray-600 hover:text-[#341648] hover:bg-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {staffError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold shrink-0 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{staffError}</span>
              </div>
            )}

            <form onSubmit={handleSaveStaff} className="flex flex-col min-h-0 flex-1">
              <div className="overflow-y-auto flex-1 space-y-4 pl-1">
                {formTab === 'basic' && (
                  <>
                    <ReceiptImageUploader
                      value={staffPhotoUrl}
                      onChange={setStaffPhotoUrl}
                      required={false}
                      label="تصویر پرسنلی (اختیاری)"
                      emptyTitle="انتخاب یا ثبت عکس پرسنلی"
                      helperText="عکس پرسنلی برای کارت کارکنان و پرونده ذخیره می‌شود."
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">
                          نام و نام خانوادگی <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={staffName}
                          onChange={(e) => setStaffName(e.target.value)}
                          placeholder="مثال: سیده مرضیه قریشی"
                          className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold focus:outline-hidden"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">نام پدر</label>
                        <input
                          type="text"
                          value={staffFatherName}
                          onChange={(e) => setStaffFatherName(e.target.value)}
                          placeholder="نام پدر"
                          className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold focus:outline-hidden"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">
                          شماره همراه <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="tel"
                          value={staffPhone}
                          onChange={(e) => setStaffPhone(e.target.value)}
                          placeholder="09131234567"
                          className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono focus:outline-hidden"
                          dir="ltr"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">کد ملی</label>
                        <input
                          type="tel"
                          value={staffNationalId}
                          onChange={(e) => setStaffNationalId(e.target.value)}
                          placeholder="۱۰ رقم کد ملی"
                          className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono focus:outline-hidden"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">سمت / عنوان شغلی</label>
                        <input
                          type="text"
                          list="staff-role-options-list"
                          value={staffRole}
                          onChange={(e) => setStaffRole(e.target.value)}
                          placeholder="انتخاب یا تایپ سمت شغلی"
                          className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#302735]"
                        />
                        <datalist id="staff-role-options-list">
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">شیوه قرارداد</label>
                        <select
                          value={staffContractType}
                          onChange={(e) => setStaffContractType(e.target.value as 'hourly' | 'monthly' | 'session')}
                          className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#302735]"
                        >
                          <option value="hourly">ساعتی (کارکرد بر مبنای ساعت)</option>
                          <option value="monthly">ماهانه ثابت</option>
                          <option value="session">جلسه‌ای</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">
                          سال استخدام در مدرسه <span className="text-gray-400 font-normal">(اختیاری)</span>
                        </label>
                        <select
                          value={staffHireYear}
                          onChange={(e) => setStaffHireYear(e.target.value)}
                          className={`w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border text-xs font-bold ${
                            !staffHireYear && staffError.includes('استخدام') ? 'border-rose-400 bg-rose-50/40' : 'border-[#e5dde8]'
                          }`}
                        >
                          <option value="">انتخاب سال (اختیاری)</option>
                          {Array.from({ length: 29 }, (_, index) => 1382 + index).map((year) => (
                            <option key={year} value={year}>
                              {year.toLocaleString('fa-IR', { useGrouping: false })}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Multi-school checkboxes */}
                    <div className="bg-[#fcfaff] p-4 rounded-2xl border border-[#ede5ef] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-[#62205f]" />
                          <span>مدارس و مراکز محل فعالیت (امکان انتخاب چند مدرسه)</span>
                        </span>
                        {isSenior && (
                          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#62205f] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={staffIsAllSchools}
                              onChange={(e) => setStaffIsAllSchools(e.target.checked)}
                              className="rounded border-gray-300 text-purple-700"
                            />
                            <span>در کل مجموعه</span>
                          </label>
                        )}
                      </div>

                      {staffIsAllSchools ? (
                        <div className="text-xs font-semibold text-purple-900 bg-purple-50 border border-purple-200 px-3 py-2 rounded-xl">
                          این پرسنل در تمام مدارس و مراکز مجموعه القرآن فعال است.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(isSenior ? activeSchools : accessibleSchools).map((sc) => {
                            const checked = staffSchoolIds.includes(sc.id);
                            return (
                              <label
                                key={sc.id}
                                className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-all ${
                                  checked
                                    ? 'bg-purple-50 border-purple-300 text-[#341648] font-bold'
                                    : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSchoolSelection(sc.id)}
                                  className="rounded border-gray-300 text-purple-700"
                                />
                                <span className="truncate">{sc.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {foreignSchoolsForEditing.length > 0 && (
                        <div className="text-[11px] text-gray-600 pt-1">
                          سایر مدارس متصل (غیرقابل تغییر توسط این حساب):{' '}
                          <span className="font-bold text-[#341648]">{foreignSchoolsForEditing.join('، ')}</span>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {formTab === 'personal' && (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">تاریخ تولد (۸ رقمی)</label>
                        <input
                          type="text"
                          value={staffBirthDate}
                          onChange={(e) => setStaffBirthDate(e.target.value)}
                          placeholder="13631001"
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">شماره شناسنامه</label>
                        <input
                          type="text"
                          value={staffIdNumber}
                          onChange={(e) => setStaffIdNumber(e.target.value)}
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">کد پرسنلی آموزش و پرورش</label>
                        <input
                          type="text"
                          value={staffPersonnelCode}
                          onChange={(e) => setStaffPersonnelCode(e.target.value)}
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">وضعیت تاهل</label>
                        <select
                          value={staffMaritalStatus}
                          onChange={(e) => setStaffMaritalStatus(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        >
                          <option value="">نامشخص</option>
                          <option value="متاهل">متاهل</option>
                          <option value="مجرد">مجرد</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">همسر در قید حیات</label>
                        <select
                          value={staffSpouseAlive}
                          onChange={(e) => setStaffSpouseAlive(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        >
                          <option value="">نامشخص</option>
                          <option value="بله">بله</option>
                          <option value="خیر">خیر</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">تعداد فرزند</label>
                        <input
                          type="number"
                          min={0}
                          value={staffChildrenCount}
                          onChange={(e) => setStaffChildrenCount(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">دختر مجرد</label>
                        <input
                          type="number"
                          min={0}
                          value={staffUnmarriedDaughters}
                          onChange={(e) => setStaffUnmarriedDaughters(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">پسر زیر ۱۸</label>
                        <input
                          type="number"
                          min={0}
                          value={staffUnder18Sons}
                          onChange={(e) => setStaffUnder18Sons(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">مدرک تحصیلی</label>
                        <select
                          value={staffEducationDegree}
                          onChange={(e) => setStaffEducationDegree(e.target.value)}
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        >
                          {EDUCATION_DEGREE_OPTIONS.map((deg) => (
                            <option key={deg || 'empty'} value={deg}>
                              {deg || 'انتخاب مدرک'}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">رشته تحصیلی</label>
                        <input
                          type="text"
                          value={staffEducationField}
                          onChange={(e) => setStaffEducationField(e.target.value)}
                          placeholder="مثال: آموزش ابتدایی"
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">سابقه تا ۱۴۰۵/۶</label>
                        <input
                          type="text"
                          value={staffExperienceYears}
                          onChange={(e) => setStaffExperienceYears(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">ساعت کار هفتگی</label>
                        <input
                          type="text"
                          value={staffWeeklyHours}
                          onChange={(e) => setStaffWeeklyHours(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">پایه تدریس</label>
                        <input
                          type="text"
                          value={staffTeachingGrade}
                          onChange={(e) => setStaffTeachingGrade(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">تعداد دانش‌آموز</label>
                        <input
                          type="text"
                          value={staffStudentCount}
                          onChange={(e) => setStaffStudentCount(e.target.value)}
                          className="w-full px-2.5 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#341648] mb-1">تدریس چند کلاس / خصوصی</label>
                      <input
                        type="text"
                        value={staffPrivateTeaching}
                        onChange={(e) => setStaffPrivateTeaching(e.target.value)}
                        placeholder="مثال: بله / خیر"
                        className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                      />
                    </div>
                  </div>
                )}

                {formTab === 'contact' && (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">تلفن منزل</label>
                        <input
                          type="tel"
                          value={staffHomePhone}
                          onChange={(e) => setStaffHomePhone(e.target.value)}
                          placeholder="03153501234"
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">شماره ایتا</label>
                        <input
                          type="tel"
                          value={staffEitaaPhone}
                          onChange={(e) => setStaffEitaaPhone(e.target.value)}
                          placeholder="0913..."
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">شماره شاد</label>
                        <input
                          type="tel"
                          value={staffShadPhone}
                          onChange={(e) => setStaffShadPhone(e.target.value)}
                          placeholder="0913..."
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#341648] mb-1">آدرس کامل منزل</label>
                      <textarea
                        rows={3}
                        value={staffAddress}
                        onChange={(e) => setStaffAddress(e.target.value)}
                        placeholder="نشانی دقیق محل سکونت..."
                        className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs leading-relaxed focus:outline-hidden"
                      />
                    </div>
                  </div>
                )}

                {formTab === 'finance' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">شماره کارت بانک ملی</label>
                        <input
                          type="text"
                          value={staffBankCard}
                          onChange={(e) => setStaffBankCard(e.target.value)}
                          placeholder="603799..."
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">شماره حساب بانک ملی</label>
                        <input
                          type="text"
                          value={staffBankAccount}
                          onChange={(e) => setStaffBankAccount(e.target.value)}
                          placeholder="010..."
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#341648] mb-1">شماره شبا (IR...)</label>
                      <input
                        type="text"
                        value={staffShebaNumber}
                        onChange={(e) => setStaffShebaNumber(e.target.value)}
                        placeholder="IR..."
                        className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                        dir="ltr"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">کل سابقه بیمه (سال)</label>
                        <input
                          type="text"
                          value={staffTotalInsYears}
                          onChange={(e) => setStaffTotalInsYears(e.target.value)}
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">بیمه در مدرسه القرآن</label>
                        <input
                          type="text"
                          value={staffQuranInsYears}
                          onChange={(e) => setStaffQuranInsYears(e.target.value)}
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#341648] mb-1">کد بیمه</label>
                        <input
                          type="text"
                          value={staffInsuranceCode}
                          onChange={(e) => setStaffInsuranceCode(e.target.value)}
                          className="w-full px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    {/* Financial Terms (editable by Senior) */}
                    <div className="bg-purple-50/60 p-4 rounded-2xl border border-purple-200 space-y-3">
                      <span className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-purple-700" />
                        <span>نرخ دستمزد و بیمه {isSenior ? '(قابل ویرایش مدیر ارشد)' : '(فقط مشاهده)'}</span>
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">نرخ هر ساعت کارکرد (ریال)</label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            disabled={!isSenior}
                            value={staffHourlyRate}
                            onChange={(e) => {
                              const raw = latinDigits(e.target.value).replace(/\D/g, '');
                              setStaffHourlyRate(raw ? Number(raw).toLocaleString('en-US') : '');
                            }}
                            placeholder="1,500,000"
                            className="w-full px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono text-left disabled:bg-gray-100"
                            dir="ltr"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">حقوق پایه ماهانه (ریال)</label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            disabled={!isSenior}
                            value={staffBaseSalary}
                            onChange={(e) => {
                              const raw = latinDigits(e.target.value).replace(/\D/g, '');
                              setStaffBaseSalary(raw ? Number(raw).toLocaleString('en-US') : '');
                            }}
                            placeholder="120,000,000"
                            className="w-full px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono text-left disabled:bg-gray-100"
                            dir="ltr"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">پایه سنوات ماهانه مصوب سال جاری (ریال)</label>
                          <input type="tel" inputMode="numeric" disabled={!isSenior} value={staffSeniorityMonthlyAmount}
                            onChange={(e) => { const raw = latinDigits(e.target.value).replace(/\D/g, ''); setStaffSeniorityMonthlyAmount(raw ? Number(raw).toLocaleString('en-US') : ''); }}
                            placeholder="مبلغ طبق مصوبه همان سال" className="w-full px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono text-left disabled:bg-gray-100" dir="ltr" />
                          <p className="text-[10px] text-gray-500 mt-1">مبلغ را هر سال مطابق مصوبه رسمی همان سال به‌روزرسانی کنید؛ درصد ثابت استفاده نمی‌شود.</p>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">سهم بیمه کارفرما (ریال)</label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            disabled={!isSenior}
                            value={staffEmployerIns}
                            onChange={(e) => {
                              const raw = latinDigits(e.target.value).replace(/\D/g, '');
                              setStaffEmployerIns(raw ? Number(raw).toLocaleString('en-US') : '');
                            }}
                            className="w-full px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono text-left disabled:bg-gray-100"
                            dir="ltr"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 mb-1">کسورات بیمه کارمند (ریال)</label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            disabled={!isSenior}
                            value={staffEmployeeIns}
                            onChange={(e) => {
                              const raw = latinDigits(e.target.value).replace(/\D/g, '');
                              setStaffEmployeeIns(raw ? Number(raw).toLocaleString('en-US') : '');
                            }}
                            className="w-full px-3 py-2 bg-white rounded-xl border border-gray-300 text-xs font-mono text-left disabled:bg-gray-100"
                            dir="ltr"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Parsian Codes */}
                    <div className="bg-amber-50/50 p-3.5 rounded-2xl border border-amber-200/80 space-y-2.5">
                      <div className="text-xs font-bold text-amber-950 flex items-center justify-between">
                        <span>کدهای حسابداری پارسیان</span>
                        <span className="text-[10px] text-amber-800 font-normal">کل • معین • تفصیلی</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={staffKolCode}
                          onChange={(e) => setStaffKolCode(e.target.value)}
                          placeholder="کل"
                          className="w-full px-2.5 py-2 bg-white rounded-xl border border-amber-200 text-xs font-mono text-center"
                          dir="ltr"
                        />
                        <input
                          type="text"
                          value={staffMoeenCode}
                          onChange={(e) => setStaffMoeenCode(e.target.value)}
                          placeholder="معین"
                          className="w-full px-2.5 py-2 bg-white rounded-xl border border-amber-200 text-xs font-mono text-center"
                          dir="ltr"
                        />
                        <input
                          type="text"
                          value={staffTafsiliCode}
                          onChange={(e) => setStaffTafsiliCode(e.target.value)}
                          placeholder="تفصیلی"
                          className="w-full px-2.5 py-2 bg-white rounded-xl border border-amber-200 text-xs font-mono text-center"
                          dir="ltr"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 mt-3 border-t border-gray-100 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsStaffModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs shadow-md active:scale-95"
                >
                  {editingStaff ? 'ذخیره تغییرات پرونده' : 'ثبت پرسنل جدید'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


      <StaffOccasionSmsModal
        isOpen={staffSmsModal.open}
        onClose={() => setStaffSmsModal({ open: false })}
        initialTemplateId={staffSmsModal.templateId}
        initialSelectedStaffIds={staffSmsModal.staffIds}
        initialSchoolId={selectedSchoolId}
        initialAudienceFilter={staffSmsModal.audience}
      />

      {/* Bulk Monthly Work Log Modal */}
      {isBulkWorkLogModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-3xl max-w-5xl w-full p-4 sm:p-6 space-y-4 shadow-2xl border border-[#e5dde8] max-h-[94vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 gap-3">
              <div>
                <h4 className="text-base font-bold text-[#341648]">تأیید گروهی کارکرد ماه {selectedMonth}</h4>
                <p className="text-[11px] text-gray-500 mt-1">با وارد کردن ساعت کار در هفته، ساعات ماه به‌صورت خودکار (× ۴) محاسبه می‌شود؛ غیبت و مرخصی بدون حقوق از پرداخت کسر می‌گردند.</p>
              </div>
              <button type="button" onClick={() => setIsBulkWorkLogModalOpen(false)} className="text-gray-400 text-lg font-bold">✕</button>
            </div>
            {bulkWorkLogError && <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold">{bulkWorkLogError}</div>}
            <form onSubmit={handleSaveBulkWorkLogs} className="space-y-4">
              <div className="max-w-sm">
                <label className="block text-xs font-bold text-[#341648] mb-1">مدرسه محل کارکرد</label>
                <select value={bulkWorkLogSchoolId} onChange={(e) => {
                  const id = Number(e.target.value);
                  setBulkWorkLogSchoolId(id);
                  setBulkWorkLogDrafts(buildBulkWorkLogDrafts(id));
                }} className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold">
                  {accessibleSchools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                {Object.keys(bulkWorkLogDrafts).length === 0 ? (
                  <div className="p-8 text-center text-sm text-gray-500">برای این مدرسه پرسنل فعالی پیدا نشد.</div>
                ) : Object.entries(bulkWorkLogDrafts).map(([id, draft]) => {
                  const person = staffMembers.find((item) => item.id === Number(id));
                  if (!person) return null;
                  const fields = [
                    ['weekly', 'ساعت در هفته'],
                    ['hours', 'ساعات ماه (×۴)'],
                    ['overtime', 'اضافه‌کار'],
                    ['sessions', 'جلسات'],
                    ['absent', 'غیبت (ساعت)'],
                    ['paidLeave', 'مرخصی با حقوق'],
                    ['unpaidLeave', 'مرخصی بدون حقوق'],
                  ] as const;
                  return (
                    <div key={id} className="rounded-2xl border border-[#e8e0eb] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-bold text-[#341648]">
                          <input type="checkbox" checked={draft.enabled} onChange={(e) => setBulkWorkLogDrafts((prev) => ({ ...prev, [Number(id)]: { ...prev[Number(id)], enabled: e.target.checked } }))} />
                          {person.name}
                        </label>
                        <span className="text-[10px] text-gray-500">{person.role_title}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                        {fields.map(([key, label]) => (
                          <div key={key}>
                            <label className="block text-[10px] font-semibold text-gray-600 mb-1">{label}</label>
                            <input type="number" min="0" step="0.5" inputMode="decimal" value={draft[key]}
                              onChange={(e) => {
                                const val = e.target.value;
                                setBulkWorkLogDrafts((prev) => {
                                  const cur = prev[Number(id)];
                                  const next: BulkWorkLogDraft = { ...cur, [key]: val };
                                  if (key === 'weekly') {
                                    next.hours = val.trim() === '' ? '0' : String(roundHours(parseDecimalInput(val) * 4));
                                  } else if (key === 'hours') {
                                    next.weekly = val.trim() === '' ? '0' : String(roundHours(parseDecimalInput(val) / 4));
                                  }
                                  return { ...prev, [Number(id)]: next };
                                });
                              }}
                              disabled={!draft.enabled}
                              className="w-full px-2 py-2 bg-[#fdfcfd] rounded-lg border border-[#e5dde8] text-xs font-mono text-left disabled:opacity-50" dir="ltr" />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-3">
                <button type="button" onClick={() => setIsBulkWorkLogModalOpen(false)} className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600">انصراف</button>
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs shadow-md">تأیید و ثبت کارکرد انتخاب‌شده‌ها</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Work Log Modal */}
      {isWorkLogModalOpen && (() => {
        const previewMonthly = workLogHours.trim() !== ''
          ? parseDecimalInput(workLogHours)
          : roundHours(parseDecimalInput(workLogWeeklyHours) * 4);
        const previewAbsent = parseDecimalInput(workLogAbsent);
        const previewLeave = parseDecimalInput(workLogLeaveHours);
        const previewPayable = Math.max(
          0,
          roundHours(previewMonthly - previewAbsent - (workLogLeaveType === 'unpaid' ? previewLeave : 0))
        );
        return (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-[#e5dde8] max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <h4 className="text-base font-bold text-[#341648]">ثبت کارکرد ماهانه ({selectedMonth})</h4>
                <button
                  type="button"
                  onClick={() => setIsWorkLogModalOpen(false)}
                  className="text-gray-400 hover:text-gray-600 text-sm font-bold"
                >
                  ✕
                </button>
              </div>

              {workLogError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold">
                  {workLogError}
                </div>
              )}

              <form onSubmit={handleSaveWorkLog} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">انتخاب معلم یا پرسنل</label>
                  <select
                    value={workLogStaffId}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      setWorkLogStaffId(nextId);
                      const nextStaff = staffMembers.find((s) => s.id === nextId);
                      const nextChoices = getTargetSchoolChoicesForStaff(nextStaff);
                      const nextSc = nextChoices[0]?.id || nextStaff?.school_id || 1;
                      setWorkLogSchoolId(nextSc);
                      populateSingleWorkLogFields(nextId, nextSc);
                    }}
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                  >
                    {filteredStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.role_title})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">ثبت کارکرد برای مدرسه</label>
                  <select
                    value={workLogSchoolId}
                    onChange={(e) => {
                      const nextSc = Number(e.target.value);
                      setWorkLogSchoolId(nextSc);
                      populateSingleWorkLogFields(workLogStaffId, nextSc);
                    }}
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                  >
                    {workLogSchoolChoices.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1">ساعت کار در هفته</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      inputMode="decimal"
                      value={workLogWeeklyHours}
                      onChange={(e) => {
                        const val = e.target.value;
                        setWorkLogWeeklyHours(val);
                        setWorkLogHours(val.trim() === '' ? '' : String(roundHours(parseDecimalInput(val) * 4)));
                      }}
                      placeholder="مثال: 16"
                      className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-left focus:outline-hidden"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1">ساعات ماه (هفتگی × ۴)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      inputMode="decimal"
                      value={workLogHours}
                      onChange={(e) => {
                        const val = e.target.value;
                        setWorkLogHours(val);
                        setWorkLogWeeklyHours(val.trim() === '' ? '' : String(roundHours(parseDecimalInput(val) / 4)));
                      }}
                      placeholder="مثال: 64"
                      className="w-full px-3 py-2.5 bg-purple-50/70 rounded-xl border border-purple-200 text-xs font-mono font-bold text-purple-950 text-left focus:outline-hidden"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1">ساعات اضافه‌کار (۱.۴)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      inputMode="decimal"
                      value={workLogOvertime}
                      onChange={(e) => setWorkLogOvertime(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-left focus:outline-hidden"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1">تعداد جلسات</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={workLogSessions}
                      onChange={(e) => setWorkLogSessions(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-left focus:outline-hidden"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1">غیبت (ساعت - کسرکار)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      inputMode="decimal"
                      value={workLogAbsent}
                      onChange={(e) => setWorkLogAbsent(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-left focus:outline-hidden"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#341648] mb-1">مدت مرخصی (ساعت)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      inputMode="decimal"
                      value={workLogLeaveHours}
                      onChange={(e) => setWorkLogLeaveHours(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-left focus:outline-hidden"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">نوع مرخصی</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setWorkLogLeaveType('paid')}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                        workLogLeaveType === 'paid'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                          : 'bg-[#fdfcfd] border-[#e5dde8] text-gray-600'
                      }`}
                    >
                      مرخصی با حقوق (بدون کسر)
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkLogLeaveType('unpaid')}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                        workLogLeaveType === 'unpaid'
                          ? 'bg-rose-50 border-rose-400 text-rose-900'
                          : 'bg-[#fdfcfd] border-[#e5dde8] text-gray-600'
                      }`}
                    >
                      مرخصی بدون حقوق (کسر شود)
                    </button>
                  </div>
                </div>

                <div className="bg-[#fcfaff] border border-[#ede5ef] rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <span className="text-gray-600">ساعات ماه: <strong className="font-mono text-[#341648]">{previewMonthly}</strong></span>
                  <span className="text-purple-900 font-bold">ساعات قابل پرداخت: <strong className="font-mono">{previewPayable} ساعت</strong></span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">توضیحات</label>
                  <input
                    type="text"
                    value={workLogNotes}
                    onChange={(e) => setWorkLogNotes(e.target.value)}
                    placeholder="توضیحات کارکرد..."
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs focus:outline-hidden"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setIsWorkLogModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs shadow-md active:scale-95"
                  >
                    ثبت کارکرد
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Payment Modal (Salary & Insurance) */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-[#e5dde8] max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h4 className="text-base font-bold text-[#341648]">
                {payType === 'salary' ? 'ثبت پرداخت حقوق معلم / پرسنل' : 'ثبت پرداخت حق بیمه تأمین اجتماعی'}
              </h4>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {paymentError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold">
                {paymentError}
              </div>
            )}

            <form onSubmit={handleSavePayment} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">نوع پرداخت</label>
                  <select
                    value={payType}
                    onChange={(e) => {
                      const t = e.target.value as 'salary' | 'insurance' | 'bonus';
                      setPayType(t);
                      const st = staffMembers.find((s) => s.id === payStaffId);
                      if (t === 'salary') {
                        setPayNotes(`واریز حقوق ${payMonth} به حساب ${st?.bank_card_or_sheba || st?.bank_account_number || 'بانکی'}`);
                      } else {
                        setPayNotes(`پرداخت حق بیمه تامین اجتماعی دوره ${payMonth} شعبه شهرضا`);
                      }
                    }}
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                  >
                    <option value="salary">پرداخت حقوق و دستمزد</option>
                    <option value="insurance">پرداخت حق بیمه تأمین اجتماعی</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">معلم / پرسنل</label>
                  <select
                    value={payStaffId}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setPayStaffId(id);
                      const nextStaff = staffMembers.find((s) => s.id === id);
                      const nextChoices = getTargetSchoolChoicesForStaff(nextStaff);
                      setPaySchoolId(nextChoices[0]?.id || nextStaff?.school_id || 1);
                      const calc = calculateStaffPayroll(id, payMonth);
                      if (payType === 'salary') {
                        setPayGrossAmount(calc.grossAmount.toLocaleString('en-US'));
                        setPayInsuranceDeduction(calc.insuranceEmployee.toLocaleString('en-US'));
                        setPayNetAmount(calc.netPayable.toLocaleString('en-US'));
                      }
                    }}
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                  >
                    {filteredStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1">پرداخت از محل مدرسه</label>
                <select
                  value={paySchoolId}
                  onChange={(e) => setPaySchoolId(Number(e.target.value))}
                  className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                >
                  {paySchoolChoices.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">مبلغ ناخالص (ریال)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    value={payGrossAmount}
                    onChange={(e) => {
                      const raw = latinDigits(e.target.value).replace(/\D/g, '');
                      setPayGrossAmount(raw ? Number(raw).toLocaleString('en-US') : '');
                    }}
                    className="w-full px-3 py-2 bg-gray-50 rounded-xl border border-gray-300 text-xs font-mono text-left"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">کسر بیمه (ریال)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    value={payInsuranceDeduction}
                    onChange={(e) => {
                      const raw = latinDigits(e.target.value).replace(/\D/g, '');
                      setPayInsuranceDeduction(raw ? Number(raw).toLocaleString('en-US') : '');
                    }}
                    className="w-full px-3 py-2 bg-gray-50 rounded-xl border border-gray-300 text-xs font-mono text-left"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-emerald-800 mb-1">خالص پرداختی (ریال) *</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    value={payNetAmount}
                    onChange={(e) => {
                      const raw = latinDigits(e.target.value).replace(/\D/g, '');
                      setPayNetAmount(raw ? Number(raw).toLocaleString('en-US') : '');
                    }}
                    className="w-full px-3 py-2 bg-emerald-50 rounded-xl border border-emerald-300 text-xs font-mono font-bold text-emerald-900 text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <JalaliDatePicker
                  label="تاریخ واریز"
                  value={payDate}
                  onChange={setPayDate}
                  required
                />

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">
                    شماره پیگیری واریز بانکی <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={payTrackingCode}
                    onChange={(e) => setPayTrackingCode(e.target.value)}
                    placeholder="مثال: BNK-7789410"
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-mono text-left focus:outline-hidden"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">منبع پرداخت</label>
                  <select
                    value={paySource}
                    onChange={(e) => setPaySource(e.target.value as 'bank' | 'own')}
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]"
                  >
                    <option value="bank">حساب بانکی مدرسه القرآن</option>
                    <option value="own">پرداخت شخصی مدیر (طلب از مدرسه)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1">توضیحات</label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="شرح واریزی..."
                    className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs focus:outline-hidden"
                  />
                </div>
              </div>

              <ReceiptImageUploader
                value={payAttachment}
                onChange={setPayAttachment}
                required={true}
                label="تصویر فیش واریز / رسید بانکی پرداخت حقوق"
                helperText="ارسال عکس فیش پرداختی الزامی است و برای بایگانی اسناد مالی مدرسه ذخیره می‌شود."
              />

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md active:scale-95"
                >
                  ثبت قطعی پرداخت
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Pay Slip Print Modal */}
      {printSlipData && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-5 shadow-2xl border border-gray-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-200 pb-3 no-print">
              <h4 className="text-base font-bold text-[#341648]">فیش حقوق و دستمزد رسمی</h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSignatureModal(true)}
                  className="px-3 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#62205f] border border-purple-200 text-xs font-bold flex items-center gap-1.5 transition-all"
                >
                  <PenTool className="w-3.5 h-3.5 text-[#62205f]" />
                  <span>{managerSignature ? 'ویرایش امضای فیش' : 'افزودن امضای مدیر'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintSlipData(null)}
                  className="p-2 rounded-xl border border-gray-200 text-gray-600 text-xs font-bold"
                >
                  بستن
                </button>
              </div>
            </div>

            <div className="p-6 bg-white border-2 border-purple-900/40 rounded-2xl space-y-5 print:border-none print:p-0">
              <div className="text-center pb-4 border-b-2 border-dashed border-gray-300 space-y-1">
                <div className="text-xs font-bold text-gray-500">بسم الله الرحمن الرحیم</div>
                <h3 className="text-xl font-black font-neyrizi text-purple-950">
                  سیستم جامع امور مالی مدرسه القرآن الکریم شهرضا
                </h3>
                <h4 className="text-sm font-bold text-gray-800">
                  فیش رسمی پرداخت حقوق و دستمزد ماهانه • دوره {printSlipData.monthName}
                </h4>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-gray-50 p-3.5 rounded-xl text-xs border border-gray-200">
                <div>
                  <span className="text-gray-400">نام و نام خانوادگی:</span>
                  <div className="font-bold text-gray-900 mt-0.5">{printSlipData.staff.name}</div>
                </div>
                <div>
                  <span className="text-gray-400">عنوان شغلی:</span>
                  <div className="font-bold text-gray-900 mt-0.5">{printSlipData.staff.role_title}</div>
                </div>
                <div>
                  <span className="text-gray-400">مدرسه / مرکز:</span>
                  <div className="font-bold text-gray-900 mt-0.5">
                    {getStaffSchoolNames(printSlipData.staff, schools).join('، ')}
                  </div>
                </div>
                <div>
                  <span className="text-gray-400">کد ملی:</span>
                  <div className="font-mono font-bold text-gray-900 mt-0.5">{printSlipData.staff.national_id || '---'}</div>
                </div>
                <div>
                  <span className="text-gray-400">سال استخدام:</span>
                  <div className="font-mono font-bold text-gray-900 mt-0.5">{printSlipData.staff.hire_year || '---'}</div>
                </div>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden text-xs">
                <table className="w-full divide-y divide-gray-200 text-right">
                  <thead className="bg-purple-50 text-purple-950 font-bold">
                    <tr>
                      <th className="p-2.5">شرح کارکرد و مزایا</th>
                      <th className="p-2.5 text-center">مقدار</th>
                      <th className="p-2.5 text-left">مبلغ (ریال)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {printSlipData.staff.contract_type !== 'monthly' && (
                      <tr>
                        <td className="p-2.5">
                          <div>ساعات کارکرد قابل پرداخت</div>
                          {(printSlipData.payroll.absentHours > 0 || printSlipData.payroll.unpaidLeaveHours > 0) && (
                            <div className="text-[10px] text-gray-500 mt-0.5">
                              از {printSlipData.payroll.workHours} ساعت کارکرد ماهانه پس از کسر غیبت و مرخصی بدون حقوق
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-center font-mono">
                          {printSlipData.payroll.payableHours} ساعت
                        </td>
                        <td className="p-2.5 text-left font-mono font-bold">
                          {formatRial(printSlipData.payroll.hourlyWorkPay)}
                        </td>
                      </tr>
                    )}
                    {printSlipData.payroll.overtimeHours > 0 && (
                      <tr>
                        <td className="p-2.5">ساعات اضافه‌کار (ضریب ۱.۴)</td>
                        <td className="p-2.5 text-center font-mono">{printSlipData.payroll.overtimeHours} ساعت</td>
                        <td className="p-2.5 text-left font-mono font-bold">
                          {formatRial(printSlipData.payroll.overtimePay)}
                        </td>
                      </tr>
                    )}
                    {printSlipData.payroll.baseSalary > 0 && (
                      <tr>
                        <td className="p-2.5">
                          <div>حقوق پایه ماهانه</div>
                          {printSlipData.payroll.baseSalaryPay < printSlipData.payroll.baseSalary && (
                            <div className="text-[10px] text-rose-700 mt-0.5">با کسر غیبت و مرخصی بدون حقوق</div>
                          )}
                        </td>
                        <td className="p-2.5 text-center font-mono">
                          {printSlipData.payroll.baseSalaryPay < printSlipData.payroll.baseSalary ? 'کسردار' : 'ثابت'}
                        </td>
                        <td className="p-2.5 text-left font-mono font-bold">
                          {formatRial(printSlipData.payroll.baseSalaryPay)}
                        </td>
                      </tr>
                    )}
                    {(printSlipData.payroll.seniorityAmount > 0 || printSlipData.payroll.seniorityPay > 0) && (
                      <tr>
                        <td className="p-2.5">
                          <div>پایه سنوات ماهانه</div>
                          {printSlipData.payroll.seniorityPay < printSlipData.payroll.seniorityAmount && (
                            <div className="text-[10px] text-rose-700 mt-0.5">
                              نرخ پایه: {formatRial(printSlipData.payroll.seniorityAmount)} ریال (پس از کسر غیبت/مرخصی بدون حقوق)
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-center font-mono">
                          {printSlipData.payroll.seniorityPay < printSlipData.payroll.seniorityAmount ? 'متناسب' : 'ماهانه'}
                        </td>
                        <td className="p-2.5 text-left font-mono font-bold">
                          {formatRial(printSlipData.payroll.seniorityPay)}
                        </td>
                      </tr>
                    )}
                    {printSlipData.payroll.sessionsCount > 0 && (
                      <tr>
                        <td className="p-2.5">تعداد جلسات تدریس قرآن</td>
                        <td className="p-2.5 text-center font-mono">{printSlipData.payroll.sessionsCount} جلسه</td>
                        <td className="p-2.5 text-left font-mono font-bold">
                          {formatRial(printSlipData.payroll.sessionsPay)}
                        </td>
                      </tr>
                    )}
                    {printSlipData.payroll.paidLeaveHours > 0 && (
                      <tr className="text-emerald-800 bg-emerald-50/30">
                        <td className="p-2.5">مرخصی با حقوق (بدون کسر از دستمزد)</td>
                        <td className="p-2.5 text-center font-mono">{printSlipData.payroll.paidLeaveHours} ساعت</td>
                        <td className="p-2.5 text-left font-mono">بدون کسر</td>
                      </tr>
                    )}
                    {printSlipData.payroll.absentHours > 0 && (
                      <tr className="text-rose-700 bg-rose-50/30">
                        <td className="p-2.5">غیبت ثبت‌شده</td>
                        <td className="p-2.5 text-center font-mono">{printSlipData.payroll.absentHours} ساعت</td>
                        <td className="p-2.5 text-left font-mono">کسر از کارکرد</td>
                      </tr>
                    )}
                    {printSlipData.payroll.unpaidLeaveHours > 0 && (
                      <tr className="text-rose-700 bg-rose-50/30">
                        <td className="p-2.5">مرخصی بدون حقوق</td>
                        <td className="p-2.5 text-center font-mono">{printSlipData.payroll.unpaidLeaveHours} ساعت</td>
                        <td className="p-2.5 text-left font-mono">کسر از حقوق</td>
                      </tr>
                    )}
                    <tr className="bg-gray-50/60 font-bold">
                      <td colSpan={2} className="p-2.5 text-gray-800">مجموع ناخالص حقوق و مزایا:</td>
                      <td className="p-2.5 text-left font-mono text-purple-900">
                        {formatRial(printSlipData.payroll.grossAmount)} ریال
                      </td>
                    </tr>
                    <tr className="text-rose-700">
                      <td colSpan={2} className="p-2.5">کسورات سهم بیمه کارمند (تأمین اجتماعی):</td>
                      <td className="p-2.5 text-left font-mono font-bold">
                        - {formatRial(printSlipData.payroll.insuranceEmployee)} ریال
                      </td>
                    </tr>
                    <tr className="bg-emerald-50 text-emerald-950 font-black text-sm">
                      <td colSpan={2} className="p-3">خالص پرداختی به پرسنل:</td>
                      <td className="p-3 text-left font-mono text-emerald-900">
                        {formatRial(printSlipData.payroll.netPayable)} ریال
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="pt-3 border-t border-gray-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 text-xs">
                <div>
                  <span className="text-gray-400">وضعیت پرداخت:</span>{' '}
                  {printSlipData.payment ? (
                    <span className="font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md">
                      واریز شد (پیگیری: {printSlipData.payment.tracking_code})
                    </span>
                  ) : (
                    <span className="font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-md">
                      محاسبه‌شده - در انتظار واریز مدیر ارشد
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-12 text-center text-gray-700 pt-6">
                  <div>
                    <div className="text-[11px] text-gray-400">امضای امور مالی:</div>
                    {managerSignature ? (
                      <div className="h-16 flex items-center justify-center">
                        <img
                          src={managerSignature}
                          alt="امضای رسمی امور مالی"
                          className="max-h-16 max-w-[170px] object-contain drop-shadow-xs"
                        />
                      </div>
                    ) : (
                      <div className="font-bold mt-3 text-purple-950">سیدمهدی گلزاری</div>
                    )}
                    <div className="text-[10px] text-gray-500 font-bold mt-1">سیدمهدی گلزاری</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-gray-400">مهر و امضای مدرسه:</div>
                    <div className="font-bold mt-3 text-purple-950">مدرسه القرآن الکریم شهرضا</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Smart Staff Excel Importer Modal */}
      <StaffExcelModal
        isOpen={isExcelModalOpen}
        onClose={() => setIsExcelModalOpen(false)}
        schools={schools}
        defaultSchoolId={selectedSchoolId !== 0 ? selectedSchoolId : accessibleSchools[0]?.id || schools[0]?.id || 1}
        onImport={handleImportStaff}
        accentColor={accentColor}
      />

      {/* Signature Uploader Modal */}
      {showSignatureModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="max-w-md w-full relative">
            <button
              type="button"
              onClick={() => setShowSignatureModal(false)}
              className="absolute -top-3 -right-3 z-10 p-2 rounded-full bg-white text-gray-700 shadow-lg border border-gray-200 hover:bg-gray-100"
            >
              <X className="w-4 h-4" />
            </button>
            <SignatureUploader
              currentSignature={managerSignature}
              onSave={(sig) => {
                setManagerSignature(sig);
                setShowSignatureModal(false);
              }}
              title="امضای رسمی امور مالی (سیدمهدی گلزاری)"
              accentColor={accentColor}
            />
          </div>
        </div>
      )}

      {/* Full Zoomable Photo Viewer */}
      <AttachmentViewer
        attachment={viewingPhoto}
        onClose={() => setViewingPhoto(null)}
      />
    </div>
  );
};
