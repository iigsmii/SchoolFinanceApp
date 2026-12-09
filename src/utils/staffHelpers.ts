import { School, StaffMember, User } from '../types';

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
