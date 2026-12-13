import { School, StaffMember, StaffWorkLog, User } from '../types';
import { latinDigits } from './jalali';

export function parseSchoolIdList(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => Number(String(item || '').trim()))
          .filter((n) => Number.isFinite(n) && n > 0)
      )
    );
  }
  const text = String(raw ?? '').trim();
  if (!text || text.toLowerCase() === 'all') return [];
  return Array.from(
    new Set(
      text
        .split(/[;,،；\s]+/)
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  );
}

export function getStaffSchoolIds(staff: Pick<StaffMember, 'school_id' | 'school_ids'>): number[] {
  const fromArray = Array.isArray(staff.school_ids) ? parseSchoolIdList(staff.school_ids) : [];
  const fromPrimary = Number(staff.school_id) > 0 ? [Number(staff.school_id)] : [];
  return Array.from(new Set([...fromArray, ...fromPrimary]));
}

export function isStaffAllSchools(staff: Pick<StaffMember, 'is_all_schools' | 'school_id' | 'school_ids'>, totalActiveSchools?: number): boolean {
  if (staff.is_all_schools) return true;
  if (typeof totalActiveSchools === 'number' && totalActiveSchools > 1) {
    const ids = getStaffSchoolIds(staff);
    if (ids.length >= totalActiveSchools) return true;
  }
  return false;
}

export function staffWorksAtSchool(
  staff: Pick<StaffMember, 'school_id' | 'school_ids' | 'is_all_schools'>,
  schoolId: number
): boolean {
  if (staff.is_all_schools) return true;
  return getStaffSchoolIds(staff).includes(Number(schoolId));
}

export function userAssignedSchoolIds(user: Pick<User, 'role' | 'school_id' | 'school_ids'> | null | undefined, schools: School[] = []): number[] {
  if (!user) return [];
  if (user.role === 'senior' || user.role === 'admin') {
    return schools.filter((s) => s.active !== false).map((s) => Number(s.id));
  }
  const ids = Array.isArray(user.school_ids) && user.school_ids.length
    ? parseSchoolIdList(user.school_ids)
    : parseSchoolIdList(user.school_id);
  return ids;
}

export function canUserAccessStaff(
  user: Pick<User, 'role' | 'school_id' | 'school_ids'> | null | undefined,
  staff: Pick<StaffMember, 'school_id' | 'school_ids' | 'is_all_schools'>,
  schools: School[] = []
): boolean {
  if (!user) return false;
  if (user.role === 'senior' || user.role === 'admin') return true;
  if (staff.is_all_schools) return true;
  const allowed = userAssignedSchoolIds(user, schools);
  if (!allowed.length) return false;
  const staffSchools = getStaffSchoolIds(staff);
  return staffSchools.some((id) => allowed.includes(id));
}

export function canUserManageStaff(
  user: Pick<User, 'role' | 'school_id' | 'school_ids'> | null | undefined,
  staff: Pick<StaffMember, 'school_id' | 'school_ids' | 'is_all_schools'>,
  schools: School[] = []
): boolean {
  if (!user) return false;
  if (user.role === 'senior' || user.role === 'admin') return true;
  if (staff.is_all_schools) return false;
  const allowed = userAssignedSchoolIds(user, schools);
  if (!allowed.length) return false;
  return getStaffSchoolIds(staff).some((id) => allowed.includes(id));
}

export function getStaffSchoolNames(
  staff: Pick<StaffMember, 'school_id' | 'school_ids' | 'school_name' | 'school_names' | 'is_all_schools'>,
  schools: School[]
): string[] {
  if (staff.is_all_schools) return ['در کل مجموعه'];
  const map = new Map<number, string>();
  schools.forEach((s) => map.set(Number(s.id), s.name));
  const ids = getStaffSchoolIds(staff);
  const resolved = ids
    .map((id) => map.get(id) || (id === Number(staff.school_id) ? staff.school_name : '') || '')
    .filter(Boolean);
  if (resolved.length) return Array.from(new Set(resolved));
  if (Array.isArray(staff.school_names) && staff.school_names.length) return staff.school_names;
  return staff.school_name ? [staff.school_name] : ['نامشخص'];
}

export function resolveSchoolIdFromSheetSchool(
  schoolText: string,
  roleTitle: string,
  personName: string,
  schools: School[]
): { schoolIds: number[]; isAllSchools: boolean } {
  const txt = String(schoolText || '').trim();
  const role = String(roleTitle || '').trim();
  const name = String(personName || '').trim();
  const activeSchools = schools.filter((s) => s.active !== false);

  const findByMatch = (pred: (s: School) => boolean, fallbackId: number) => {
    const hit = activeSchools.find(pred) || schools.find(pred);
    return hit ? Number(hit.id) : fallbackId;
  };

  if (txt.includes('کل مجموعه')) {
    const primary = name.includes('صدری')
      ? findByMatch((s) => s.name.includes('مرکزی صبح') || s.code === 'MAHD_S', 5)
      : findByMatch((s) => s.name.includes('نور ۱') || s.code === 'NOOR1', 1);
    return { schoolIds: [primary], isAllSchools: true };
  }

  if (txt.includes('امام هادی') || (txt.includes('تبیان') && txt.includes('مهد'))) {
    return {
      schoolIds: [findByMatch((s) => (s.name.includes('مهد') && s.name.includes('تبیان ۲')) || s.code === 'MAHD_T2', 10)],
      isAllSchools: false,
    };
  }
  if (txt.includes('ابراهیم خلیل')) {
    return {
      schoolIds: [findByMatch((s) => s.name.includes('ابراهیم خلیل') || s.code === 'MAHD_IK', 7)],
      isAllSchools: false,
    };
  }
  if (txt.includes('منظریه')) {
    return {
      schoolIds: [findByMatch((s) => s.name.includes('منظریه') || s.code === 'MAHD_MN', 8)],
      isAllSchools: false,
    };
  }
  if (txt.includes('سروستان')) {
    return {
      schoolIds: [findByMatch((s) => s.name.includes('سروستان') || s.code === 'MAHD_SR', 9)],
      isAllSchools: false,
    };
  }
  if (txt.includes('برهان')) {
    return {
      schoolIds: [findByMatch((s) => s.name.includes('برهان') || s.code === 'MAHD6', 11)],
      isAllSchools: false,
    };
  }

  const isMahdRole = role.includes('مهد');
  if (txt.includes('تبیان2') || txt.includes('تبیان ۲')) {
    if (isMahdRole) {
      return {
        schoolIds: [findByMatch((s) => (s.name.includes('مهد') && s.name.includes('تبیان ۲')) || s.code === 'MAHD_T2', 10)],
        isAllSchools: false,
      };
    }
    return {
      schoolIds: [findByMatch((s) => (s.name.includes('دبستان') && s.name.includes('تبیان ۲')) || s.code === 'TEBYAN2', 4)],
      isAllSchools: false,
    };
  }
  if (txt.includes('تبیان1') || txt.includes('تبیان ۱')) {
    return {
      schoolIds: [findByMatch((s) => (s.name.includes('دبستان') && s.name.includes('تبیان ۱')) || s.code === 'TEBYAN1', 3)],
      isAllSchools: false,
    };
  }
  if (txt.includes('نور2') || txt.includes('نور ۲')) {
    return {
      schoolIds: [findByMatch((s) => (s.name.includes('دبستان') && s.name.includes('نور ۲')) || s.code === 'NOOR2', 2)],
      isAllSchools: false,
    };
  }
  if (txt.includes('نور1') || txt.includes('نور ۱') || txt.includes('نور 1')) {
    if (isMahdRole) {
      if (name.includes('سروری')) {
        return {
          schoolIds: [findByMatch((s) => s.name.includes('مرکزی عصر') || s.code === 'MAHD_E', 6)],
          isAllSchools: false,
        };
      }
      const morning = findByMatch((s) => s.name.includes('مرکزی صبح') || s.code === 'MAHD_S', 5);
      const afternoon = findByMatch((s) => s.name.includes('مرکزی عصر') || s.code === 'MAHD_E', 6);
      return { schoolIds: Array.from(new Set([morning, afternoon])), isAllSchools: false };
    }
    return {
      schoolIds: [findByMatch((s) => (s.name.includes('دبستان') && s.name.includes('نور ۱')) || s.code === 'NOOR1', 1)],
      isAllSchools: false,
    };
  }

  return { schoolIds: [1], isAllSchools: false };
}

export function roundHours(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export interface StaffPayrollSummary {
  workHours: number;
  overtimeHours: number;
  sessionsCount: number;
  absentHours: number;
  paidLeaveHours: number;
  unpaidLeaveHours: number;
  payableHours: number;
  seniorityAmount: number;
  seniorityPay: number;
  hourlyRate: number;
  baseSalary: number;
  baseSalaryPay: number;
  hourlyWorkPay: number;
  sessionsPay: number;
  overtimePay: number;
  grossAmount: number;
  insuranceEmployer: number;
  insuranceEmployee: number;
  netPayable: number;
}

export const EMPTY_PAYROLL_SUMMARY: StaffPayrollSummary = {
  workHours: 0,
  overtimeHours: 0,
  sessionsCount: 0,
  absentHours: 0,
  paidLeaveHours: 0,
  unpaidLeaveHours: 0,
  payableHours: 0,
  seniorityAmount: 0,
  seniorityPay: 0,
  hourlyRate: 0,
  baseSalary: 0,
  baseSalaryPay: 0,
  hourlyWorkPay: 0,
  sessionsPay: 0,
  overtimePay: 0,
  grossAmount: 0,
  insuranceEmployer: 0,
  insuranceEmployee: 0,
  netPayable: 0,
};

export function computeStaffPayroll(
  staff: StaffMember | undefined,
  staffWorkLogs: StaffWorkLog[],
  monthName: string
): StaffPayrollSummary {
  if (!staff) return { ...EMPTY_PAYROLL_SUMMARY };

  const logs = staffWorkLogs.filter((l) => l.staff_id === staff.id && l.month_name === monthName);
  const totalHours = roundHours(logs.reduce((sum, l) => sum + (Number(l.work_hours) || 0), 0));
  const totalOvertime = roundHours(logs.reduce((sum, l) => sum + (Number(l.overtime_hours) || 0), 0));
  const totalSessions = roundHours(logs.reduce((sum, l) => sum + (Number(l.sessions_count) || 0), 0));
  const totalAbsent = roundHours(logs.reduce((sum, l) => sum + (Number(l.absent_hours) || 0), 0));
  const totalPaidLeave = roundHours(logs.reduce((sum, l) => sum + (Number(l.leave_paid_hours) || 0), 0));
  const totalUnpaidLeave = roundHours(logs.reduce((sum, l) => sum + (Number(l.leave_unpaid_hours) || 0), 0));

  const payableHours = Math.max(0, roundHours(totalHours - totalAbsent - totalUnpaidLeave));
  const weeklyHours = Number(latinDigits(String(staff.weekly_hours || '')).replace(/[^0-9.]/g, '')) || 0;
  const scheduledMonthlyHours =
    weeklyHours > 0 ? weeklyHours * 4 : staff.contract_type === 'monthly' ? 160 : Math.max(totalHours, 1);

  const logsMaxSeniority = logs.reduce((max, log) => Math.max(max, Number(log.seniority_monthly_amount) || 0), 0);
  const seniorityAmount =
    logsMaxSeniority > 0
      ? logsMaxSeniority
      : logs.length > 0 || staff.contract_type === 'monthly'
      ? Number(staff.seniority_monthly_amount) || 0
      : 0;

  const deductionRatio =
    scheduledMonthlyHours > 0 ? Math.min(1, Math.max(0, totalAbsent + totalUnpaidLeave) / scheduledMonthlyHours) : 0;
  const seniorityPay = Math.round(seniorityAmount * (1 - deductionRatio));
  const hourlyRate = Number(staff.hourly_rate) || 0;
  const baseSalary = Number(staff.base_salary) || 0;

  let baseSalaryPay = baseSalary;
  let hourlyWorkPay = 0;
  let sessionsPay = 0;
  let overtimePay = 0;

  if (staff.contract_type === 'hourly') {
    hourlyWorkPay = Math.round(payableHours * hourlyRate);
    overtimePay = Math.round(totalOvertime * hourlyRate * 1.4);
  } else if (staff.contract_type === 'session') {
    hourlyWorkPay = Math.round(payableHours * hourlyRate);
    sessionsPay = Math.round(totalSessions * hourlyRate);
    overtimePay = Math.round(totalOvertime * hourlyRate * 1.4);
  } else {
    baseSalaryPay = Math.round(baseSalary * (1 - deductionRatio));
    const effectiveHourly = hourlyRate || Math.round(baseSalary / Math.max(scheduledMonthlyHours, 1));
    overtimePay = Math.round(totalOvertime * effectiveHourly * 1.4);
  }

  const grossAmount = Math.max(0, baseSalaryPay + seniorityPay + hourlyWorkPay + sessionsPay + overtimePay);
  const insuranceEmployer = Number(staff.insurance_employer_share) || 0;
  const insuranceEmployee = Number(staff.insurance_employee_share) || 0;
  const netPayable = Math.max(0, grossAmount - insuranceEmployee);

  return {
    workHours: totalHours,
    overtimeHours: totalOvertime,
    sessionsCount: totalSessions,
    absentHours: totalAbsent,
    paidLeaveHours: totalPaidLeave,
    unpaidLeaveHours: totalUnpaidLeave,
    payableHours,
    seniorityAmount,
    seniorityPay,
    hourlyRate,
    baseSalary,
    baseSalaryPay,
    hourlyWorkPay,
    sessionsPay,
    overtimePay,
    grossAmount,
    insuranceEmployer,
    insuranceEmployee,
    netPayable,
  };
}

/** Server rows replace local rows with the same id; local-only rows stay (unsent adds). Local order is kept. */
export function mergeServerWins<T extends { id: string | number }>(remote: T[], local: T[]): T[] {
  const remoteById = new Map((remote || []).map((r) => [String(r.id), r] as const));
  const out: T[] = [];
  const used = new Set<string>();
  for (const l of local || []) {
    const id = String(l.id);
    const r = remoteById.get(id);
    if (r) { out.push(r); used.add(id); } else out.push(l);
  }
  for (const r of remote || []) if (!used.has(String(r.id))) out.push(r);
  return out;
}
