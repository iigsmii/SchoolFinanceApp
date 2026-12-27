import React, { useState, useMemo, useEffect, useRef } from 'react';
import SchoolSelect from '../SchoolSelect';
import { useBackClose } from '../../hooks/useBackClose';
import { useApp } from '../../context/AppContext';
import { useOnChange, useScreenMemory } from '../../utils/screenMemory';
import { duplicateReferenceMessage, findDuplicateReference } from '../../utils/duplicateReference';
import { planReceiptFill, type ReceiptScan } from '../../utils/receiptScan';

import { Header } from '../Header';
import { BankTransaction, Transaction } from '../../types';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { QuickAmountPad } from '../QuickAmountPad';
import { PersianVoiceTypingButton } from '../PersianVoiceTypingButton';
import { jalaliToIso, jalaliFromGregorian, todayJalali, formatRial, latinDigits } from '../../utils/jalali';
import { handleAmountInputChange } from '../../utils/persianInput';
import { getSchoolMoeen } from '../../utils/parsian';
import {
  Receipt,
  PlusCircle,
  Settings2,
  Trash2,
  Edit2,
  X,
  Check,
  Image as ImageIcon,
  Landmark,
  CreditCard,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  AlertTriangle,
  Filter,
  Building2,
  BarChart3,
  Info,
  Lock,
  Landmark as BankLinkIcon,
  Mic,
} from 'lucide-react';
import { ReceiptImageUploader } from '../ReceiptImageUploader';
import { AttachmentViewer } from '../AttachmentViewer';
import { FormAlertDialog } from '../FormAlertDialog';
import { MatchedBankModal } from '../MatchedBankModal';
import { VoiceTransactionModal } from '../VoiceTransactionModal';
import { postToAppsScript } from '../../services/googleSheets';
import { takeNavHint } from '../../utils/alerts';
import { paginate } from '../../utils/pagination';
import { buildReconciledBankLookup, getTransactionReconcileLock } from '../../utils/bankReconcile';

const EXPENSE_PAGE_SIZE = 50;

const amountInTomanWords = (rawAmount: string): string => {
  const amount = Number(latinDigits(rawAmount).replace(/[^0-9]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const toman = Math.floor(amount / 10);
  if (toman <= 0) return 'کمتر از یک تومان';
  const ones = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
  const teens = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
  const tens = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
  const hundreds = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
  const scales = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];
  const underThousand = (n: number): string => {
    const parts: string[] = [];
    if (n >= 100) parts.push(hundreds[Math.floor(n / 100)]);
    n %= 100;
    if (n >= 10 && n < 20) parts.push(teens[n - 10]);
    else {
      if (n >= 20) parts.push(tens[Math.floor(n / 10)]);
      if (n % 10) parts.push(ones[n % 10]);
    }
    return parts.join(' و ');
  };
  const parts: string[] = [];
  let n = toman;
  let group = 0;
  while (n > 0) {
    const chunk = n % 1000;
    if (chunk) parts.unshift(underThousand(chunk) + (scales[group] ? ' ' + scales[group] : ''));
    n = Math.floor(n / 1000);
    group++;
  }
  return parts.join(' و ') + ' تومان';
};

export const ExpensesScreen: React.FC = () => {
  const {
    transactions,
    bankTransactions,
    categories,
    schools,
    currentUser,
    users,
    accentColor,
    addExpense,
    updateExpense,
    deleteExpense,
    unlinkAndDeleteTransaction,
    unlinkBankMatch,
    approveTransaction,
    rejectTransaction,
    addCategory,
    toggleCategory,
    goBack,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const reconcileLookup = useMemo(() => buildReconciledBankLookup(bankTransactions), [bankTransactions]);
  const [matchedBankModal, setMatchedBankModal] = useState<{ tx: Transaction; bankRow?: BankTransaction; linkedBankId: number } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const returnAfterEditRef = useRef(false);
  const [linkedBankExpense, setLinkedBankExpense] = useState<{
    bank_transaction_id: number;
    amount: number;
    date: string;
    description: string;
    tracking_code: string;
    payment_source: 'bank' | 'petty_cash';
    petty_cash_card?: string;
    school_id?: number;
    school_ids?: number[];
    bank_account?: string;
    return_to?: 'bank_todo';
  } | null>(null);
  useBackClose(isModalOpen, () => {
    setIsModalOpen(false);
    if (linkedBankExpense?.return_to === 'bank_todo') {
      setLinkedBankExpense(null);
      goBack();
    }
  });
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  useBackClose(isCatModalOpen, () => setIsCatModalOpen(false));
  const [editingExpense, setEditingExpense] = useState<Transaction | null>(null);

  // Status Filter
  const { saved, remember } = useScreenMemory<{
    filterStatus: 'all' | 'pending' | 'approved' | 'rejected'; activeView: 'vouchers' | 'school_breakdown';
    selectedSchoolFilter: number | 'all'; expensePage: number;
  }>('expenses');
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'approved' | 'rejected'>(saved.filterStatus ?? 'all');

  // Preview & Rejection Modals
  const [selectedAttachment, setSelectedAttachment] = useState<{ url: string; title: string } | null>(null);
  useBackClose(!!selectedAttachment, () => setSelectedAttachment(null));
  const [rejectModalTx, setRejectModalTx] = useState<Transaction | null>(null);
  useBackClose(!!rejectModalTx, () => setRejectModalTx(null));
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  // Form State
  const [formCategoryId, setFormCategoryId] = useState<string>('');
  const [formAmount, setFormAmount] = useState('');
  const [formJalaliDate, setFormJalaliDate] = useState('');
  const [formTracking, setFormTracking] = useState('');
  const [formSource, setFormSource] = useState<'petty_cash' | 'bank' | 'own'>('petty_cash');
  const [configuredPettyCards, setConfiguredPettyCards] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('school_finance_petty_cards');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? parsed.filter((card: any) => card && card.active !== false && String(card.active).toLowerCase() !== 'false')
        : [];
    } catch {
      return [];
    }
  });
  const [pettyCardsFromServerForCurrentUser, setPettyCardsFromServerForCurrentUser] = useState(false);
  const [pettyCardsLoaded, setPettyCardsLoaded] = useState(false);
  const [pettyCardsError, setPettyCardsError] = useState('');
  const [selectedPettyCard, setSelectedPettyCard] = useState('');

  const cleanCardDigits = (value: unknown): string =>
    latinDigits(String(value ?? '')).replace(/\D/g, '');

  const normalizeManager = (value: unknown) =>
    latinDigits(String(value || ''))
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[()（）ـ]/g, '')
      .replace(/[\s\u200c\u200f\-_.،,:;]+/g, '')
      .trim()
      .toLowerCase();

  const normalizeManagerBase = (value: unknown) =>
    normalizeManager(
      String(value || '')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/（[^）]*）/g, ' ')
        .replace(/^(آقای|خانم|جناب|سرکار|دکتر|مهندس|استاد)\s+/u, '')
    );

  const reloadMyPettyCashCards = async () => {
    setPettyCardsLoaded(false);
    setPettyCardsError('');
    try {
      const res: any = await postToAppsScript({ action: 'my_petty_cash_cards' });
      if (res?.success && Array.isArray(res.cards)) {
        let activeCards = res.cards.filter(
          (card: any) => card && card.active !== false && String(card.active).toLowerCase() !== 'false'
        );
        // Fallback to bank_rules_get for senior users if my_petty_cash_cards returned empty
        if (activeCards.length === 0 && isSenior) {
          try {
            const rulesRes: any = await postToAppsScript({ action: 'bank_rules_get' });
            if (rulesRes?.success && Array.isArray(rulesRes.rules?.pettyCashCards)) {
              activeCards = rulesRes.rules.pettyCashCards.filter(
                (card: any) => card && card.active !== false && String(card.active).toLowerCase() !== 'false'
              );
            }
          } catch {
            /* keep activeCards */
          }
        }
        setConfiguredPettyCards(activeCards);
        setPettyCardsFromServerForCurrentUser(true);
        return;
      }
      throw new Error(res?.error || 'سرور فهرست کارت‌های این مدیر را برنگرداند.');
    } catch (error: any) {
      setPettyCardsFromServerForCurrentUser(false);
      setPettyCardsError(error?.message || 'دریافت کارت تن‌خواه از سرور ناموفق بود.');
      try {
        const saved = localStorage.getItem('school_finance_petty_cards');
        const parsed = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setConfiguredPettyCards(
            parsed.filter((card: any) => card && card.active !== false && String(card.active).toLowerCase() !== 'false')
          );
          return;
        }
      } catch {
        /* ignore invalid cache */
      }
      const legacy = cleanCardDigits(currentUser?.petty_cash_card);
      if (legacy.length === 16) {
        setConfiguredPettyCards([
          {
            card: legacy,
            managerId: String(currentUser?.id || ''),
            managerName: currentUser?.name || '',
            schoolId: Number(currentUser?.school_id || 0),
            active: true,
            legacy: true,
          },
        ]);
      }
    } finally {
      setPettyCardsLoaded(true);
    }
  };

  useEffect(() => {
    if (!currentUser?.id) return;
    void reloadMyPettyCashCards();
  }, [currentUser?.id, currentUser?.name, currentUser?.role]);

  const userSchoolIds = useMemo(() => {
    if (!currentUser || isSenior) return schools.map((s) => Number(s.id));
    const ids = [
      ...(Array.isArray(currentUser.school_ids) ? currentUser.school_ids : []),
      ...(currentUser.school_id ? [currentUser.school_id] : []),
    ]
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0);
    return ids.length ? Array.from(new Set(ids)) : [1];
  }, [currentUser, isSenior, schools]);

  const accessibleSchools = useMemo(
    () => (isSenior ? schools : schools.filter((s) => userSchoolIds.includes(Number(s.id)))),
    [schools, isSenior, userSchoolIds]
  );

  const [formComment, setFormComment] = useState('');
  const [formSchoolId, setFormSchoolId] = useState<number>(
    isSenior ? schools[0]?.id || 1 : currentUser?.school_id || userSchoolIds[0] || 1
  );

  const managerMatchesCard = (card: any, manager: any): boolean => {
    if (!card || !manager) return false;
    const cardManagerId = card.managerId ?? card.manager_id ?? '';
    if (String(cardManagerId) !== '' && String(cardManagerId) === String(manager.id)) return true;

    const ownerFull = normalizeManager(card.managerName ?? card.manager_name);
    const ownerBase = normalizeManagerBase(card.managerName ?? card.manager_name);
    const mgrFull = normalizeManager(manager.name);
    const mgrBase = normalizeManagerBase(manager.name);
    const mgrUser = normalizeManager(manager.username);

    const matchStrings = (a: string, b: string) =>
      !!a &&
      !!b &&
      (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))));

    if (
      matchStrings(ownerFull, mgrFull) ||
      matchStrings(ownerBase, mgrBase) ||
      matchStrings(ownerFull, mgrBase) ||
      matchStrings(ownerBase, mgrFull) ||
      matchStrings(ownerFull, mgrUser) ||
      matchStrings(ownerBase, mgrUser)
    ) {
      return true;
    }

    const cardSchoolId = Number(card.schoolId ?? card.school_id ?? 0);
    const managerSchoolIds = [
      ...(Array.isArray(manager.school_ids) ? manager.school_ids : []),
      ...(manager.school_id ? [manager.school_id] : []),
    ].map(Number).filter((id) => id > 0);
    if (cardSchoolId > 0 && managerSchoolIds.includes(cardSchoolId)) {
      const managersForSchool = (users || []).filter(
        (u: any) =>
          u.role === 'manager' &&
          u.active !== false &&
          (Number(u.school_id) === cardSchoolId || (u.school_ids || []).map(Number).includes(cardSchoolId))
      );
      if (managersForSchool.length <= 1) return true;
    }
    return false;
  };

  type PettyCardOption = { card: string; label?: string };

  const pettyCardOptionsFor = (schoolId: number | string): PettyCardOption[] => {
    const sid = Number(schoolId);
    const result: PettyCardOption[] = [];
    const seen = new Set<string>();
    const pushCard = (rawCard: unknown, label?: string) => {
      const clean = cleanCardDigits(rawCard);
      if (clean.length !== 16 || seen.has(clean)) return;
      seen.add(clean);
      result.push({ card: clean, label });
    };

    const userMatchesSchool = (u: any) => {
      if (!u || u.active === false) return false;
      const rawIds = [
        ...(Array.isArray(u.school_ids) ? u.school_ids : []),
        ...(String(u.school_id ?? '').split(/[,;،；]/)),
      ];
      return rawIds.map((v: any) => Number(v)).some((id: number) => Number.isFinite(id) && id === sid);
    };

    if (!isSenior && currentUser) {
      // If my_petty_cash_cards succeeded on the server, every active card in res.cards is already scoped to currentUser.
      if (pettyCardsFromServerForCurrentUser) {
        configuredPettyCards.forEach((c) =>
          pushCard(c.card ?? c.card_number, c.managerName || c.manager_name || currentUser.name)
        );
      } else {
        configuredPettyCards.forEach((c) => {
          if (managerMatchesCard(c, currentUser) || Number(c.schoolId ?? c.school_id ?? 0) === sid) {
            pushCard(c.card ?? c.card_number, c.managerName || c.manager_name || currentUser.name);
          }
        });
      }

      // Profile fallback: check currentUser AND matching record in users (login API omits petty_cash_card).
      pushCard(currentUser.petty_cash_card, currentUser.name);
      const matchingUser = (users || []).find(
        (u) =>
          String(u.id) === String(currentUser.id) ||
          normalizeManager(u.username) === normalizeManager(currentUser.username) ||
          normalizeManagerBase(u.name) === normalizeManagerBase(currentUser.name)
      );
      if (matchingUser) {
        configuredPettyCards.forEach((c) => {
          if (managerMatchesCard(c, matchingUser)) {
            pushCard(c.card ?? c.card_number, c.managerName || c.manager_name || matchingUser.name);
          }
        });
        pushCard(matchingUser.petty_cash_card, matchingUser.name);
      }
      // School-level petty cash card fallback when no manager card was resolved.
      if (result.length === 0) {
        const sc = schools.find((s) => Number(s.id) === sid);
        if (sc?.petty_cash_card) pushCard(sc.petty_cash_card, sc.name);
      }
    } else {
      // Senior / Admin: include ordinary managers for this school AND the current account
      // when it also has manager responsibilities across multiple schools.
      const schoolManagers = (users || []).filter((u: any) => u.role === 'manager' && userMatchesSchool(u));
      const currentUserManagesSchool = !!currentUser && userMatchesSchool(currentUser);
      const schoolOwners = currentUserManagesSchool
        ? [...schoolManagers, currentUser]
        : schoolManagers;

      configuredPettyCards.forEach((c) => {
        const cardSid = Number(c.schoolId ?? c.school_id ?? 0);
        if (
          cardSid === sid ||
          schoolOwners.some((m) => managerMatchesCard(c, m))
        ) {
          pushCard(c.card ?? c.card_number, c.managerName || c.manager_name || '');
        }
      });
      schoolManagers.forEach((m) => {
        pushCard(m.petty_cash_card, m.name);
      });
      // The senior account may itself own a petty-cash card while also managing this school.
      if (currentUserManagesSchool && currentUser) {
        pushCard(currentUser.petty_cash_card, currentUser.name);
      }
      const sc = schools.find((s) => Number(s.id) === sid);
      if (result.length === 0 && sc?.petty_cash_card) {
        pushCard(sc.petty_cash_card, sc.name);
      }
      // Do not fall back to cards from unrelated managers/schools.
      // An empty result should remain empty rather than exposing the entire organization's card list.
    }

    // Preserve card on an existing expense when editing or from linked bank row.
    if (editingExpense?.petty_cash_card && result.length === 0) {
      pushCard(editingExpense.petty_cash_card, 'کارت ثبت‌شده روی سند');
    }
    if (selectedPettyCard && result.length === 0) {
      pushCard(selectedPettyCard, 'کارت ردیف بانکی');
    }

    return result;
  };

  const pettyCardsFor = (schoolId: number | string): string[] =>
    pettyCardOptionsFor(schoolId).map((o) => o.card);

  const pettyCardFor = (schoolId: number | string): string => {
    const cards = pettyCardsFor(schoolId);
    if (selectedPettyCard && cards.includes(selectedPettyCard)) return selectedPettyCard;
    return cards[0] || '';
  };
  const formPettyCardOptions = useMemo(
    () => (isModalOpen ? pettyCardOptionsFor(formSchoolId) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isModalOpen, formSchoolId, configuredPettyCards, pettyCardsFromServerForCurrentUser, currentUser, users, schools, editingExpense, selectedPettyCard, isSenior]
  );
  const formPettyCards = useMemo(() => formPettyCardOptions.map((o) => o.card), [formPettyCardOptions]);
  const formPettyCard = useMemo(
    () => (selectedPettyCard && formPettyCards.includes(selectedPettyCard) ? selectedPettyCard : formPettyCards[0] || ''),
    [selectedPettyCard, formPettyCards]
  );
  const formatCard = (c: string) => cleanCardDigits(c).replace(/(.{4})(?=.)/g, '$1-');
  const [formAttachment, setFormAttachment] = useState<string>('');
  const [formError, setFormError] = useState('');

  // New Category State
  const [newCatName, setNewCatName] = useState('');

  // View Mode: 'vouchers' (فهرست اسناد) | 'school_breakdown' (محاسبه به تفکیک مدارس و کد تفصیلی)
  const [activeView, setActiveView] = useState<'vouchers' | 'school_breakdown'>(saved.activeView ?? 'vouchers');
  const [selectedSchoolFilter, setSelectedSchoolFilter] = useState<number | 'all'>(saved.selectedSchoolFilter ?? 'all');
  const [expensePage, setExpensePage] = useState(saved.expensePage ?? 0);
  remember({ filterStatus, activeView, selectedSchoolFilter, expensePage });

  const schoolExpenses = useMemo(() => {
    return transactions.filter((t) => {
      if (t.kind !== 'هزینه') return false;
      if (!isSenior && !userSchoolIds.includes(Number(t.school_id))) return false;
      return true;
    });
  }, [transactions, isSenior, userSchoolIds]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    schoolExpenses.forEach((t) => {
      const st = t.review_status || 'approved';
      if (st === 'pending') pending++;
      else if (st === 'approved') approved++;
      else if (st === 'rejected') rejected++;
    });
    return { pending, approved, rejected, total: schoolExpenses.length };
  }, [schoolExpenses]);

  // Separate expenses calculation per school (Standard Categories calculated independently for each school)
  const schoolBreakdowns = useMemo(() => {
    const targetSchools = isSenior
      ? schools
      : schools.filter((s) => userSchoolIds.includes(Number(s.id)));

    // Single pass over the expenses: group by school once instead of re-filtering the whole
    // list for every school/category (was O(schools x categories x expenses)).
    const txsBySchool = new Map<number, Transaction[]>();
    for (const t of schoolExpenses) {
      if (t.review_status === 'rejected') continue;
      const key = Number(t.school_id);
      const bucket = txsBySchool.get(key);
      if (bucket) bucket.push(t);
      else txsBySchool.set(key, [t]);
    }
    const catIndexesById = new Map<string, number[]>();
    const catIndexesByName = new Map<string, number[]>();
    categories.forEach((cat, idx) => {
      const idKey = String(cat.id);
      catIndexesById.set(idKey, [...(catIndexesById.get(idKey) || []), idx]);
      catIndexesByName.set(cat.name, [...(catIndexesByName.get(cat.name) || []), idx]);
    });

    return targetSchools.map((sc) => {
      const activeTxs = txsBySchool.get(Number(sc.id)) || [];
      let totalAmount = 0;
      let approvedAmount = 0;
      let pendingAmount = 0;
      const catSums = categories.map(() => ({ amount: 0, count: 0 }));
      for (const t of activeTxs) {
        const amt = t.amount || t.debit || 0;
        totalAmount += amt;
        const st = t.review_status || 'approved';
        if (st === 'approved') approvedAmount += amt;
        else if (st === 'pending') pendingAmount += amt;

        // A transaction matches a category by id or by name (counted once per matching category).
        const matched = new Set<number>([
          ...(catIndexesById.get(String(t.expense_category_id)) || []),
          ...(t.expense_category_name ? catIndexesByName.get(t.expense_category_name) || [] : []),
        ]);
        matched.forEach((idx) => {
          catSums[idx].amount += amt;
          catSums[idx].count += 1;
        });
      }

      // Separate breakdown of uniform categories for this specific school
      const categoryRows = categories
        .map((cat, idx) => ({
          category: cat,
          amount: catSums[idx].amount,
          count: catSums[idx].count,
          percent: totalAmount > 0 ? Math.round((catSums[idx].amount / totalAmount) * 100) : 0,
        }))
        .filter((r) => r.amount > 0 || r.category.active);

      return {
        school: sc,
        tafsili_code: sc.tafsili_code || String(sc.id),
        moeen_code: getSchoolMoeen(sc.id),
        totalAmount,
        approvedAmount,
        pendingAmount,
        txCount: activeTxs.length,
        categoryRows,
      };
    });
  }, [schools, schoolExpenses, categories, isSenior, currentUser]);

  const totalAllSchoolsExpense = useMemo(() => {
    return schoolBreakdowns.reduce((sum, b) => sum + b.totalAmount, 0);
  }, [schoolBreakdowns]);

  const filteredExpenses = useMemo(() => {
    return schoolExpenses.filter((t) => {
      const st = t.review_status || 'approved';
      if (filterStatus !== 'all' && st !== filterStatus) return false;
      if (selectedSchoolFilter !== 'all' && t.school_id !== selectedSchoolFilter) return false;
      return true;
    });
  }, [schoolExpenses, filterStatus, selectedSchoolFilter]);

  const schoolsById = useMemo(() => {
    const map = new Map<number, (typeof schools)[number]>();
    for (const s of schools) map.set(s.id, s);
    return map;
  }, [schools]);

  // Only the current page is rendered; totals/counts above keep using the full filtered set.
  const expensePageData = useMemo(
    () => paginate(filteredExpenses, expensePage, EXPENSE_PAGE_SIZE),
    [filteredExpenses, expensePage]
  );
  const visibleExpenses = expensePageData.items;
  const expensePageCount = expensePageData.pageCount;

  // Back to the first page whenever the filters change.
  useOnChange([filterStatus, selectedSchoolFilter], () => setExpensePage(0));

  // Clamp when the list shrinks (delete / reject / sync) so we never sit on an empty page.
  useEffect(() => {
    if (expensePage !== expensePageData.page) setExpensePage(expensePageData.page);
  }, [expensePage, expensePageData.page]);

  const openAddModal = () => {
    setLinkedBankExpense(null);
    setEditingExpense(null);
    setFormCategoryId('');
    setFormAmount('');
    setFormJalaliDate('');
    setFormTracking('');
    setFormSource('petty_cash');
    setSelectedPettyCard('');
    setFormComment('');
    setFormAttachment('');
    setFormSchoolId(isSenior ? schools[0]?.id || 1 : currentUser?.school_id || userSchoolIds[0] || 1);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleQuickBankFee = () => {
    setLinkedBankExpense(null);
    setEditingExpense(null);
    const bankFeeCat = categories.find((c) => c.name === 'کارمزد بانک');
    if (bankFeeCat) setFormCategoryId(bankFeeCat.id);
    setFormAmount('7,200');
    setFormJalaliDate('');
    setFormTracking('کارمزد بانکی');
    setFormSource('bank');
    setSelectedPettyCard('');
    setFormComment('کارمزد انتقال وجه بانکی (پایا)');
    setFormAttachment('bank_fee_auto_receipt');
    setFormSchoolId(isSenior ? schools[0]?.id || 1 : currentUser?.school_id || userSchoolIds[0] || 1);
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (t: Transaction) => {
    setLinkedBankExpense(null);
    const status = t.review_status || 'approved';
    if (status === 'delete_pending') {
      setActionNotice('درخواست حذف این هزینه در انتظار تصمیم مدیر ارشد است.');
      return;
    }
    setEditingExpense(t);
    setFormCategoryId(String(t.expense_category_id || ''));
    setFormAmount(Number(t.amount).toLocaleString('en-US'));
    setFormJalaliDate(jalaliFromGregorian(t.date));
    setFormTracking(latinDigits(String(t.tracking_code || '')));
    setFormSource(t.payment_source === 'own' || t.payment_source === 'bank' ? (t.payment_source as any) : 'petty_cash');
    setSelectedPettyCard(cleanCardDigits(t.petty_cash_card));
    setFormComment(t.description || t.comment || '');
    setFormAttachment(t.attachment_url || '');
    setFormSchoolId(t.school_id);
    setFormError('');
    setIsModalOpen(true);
  };

  // Open the complete expense-entry form when navigation comes from the transactions ledger or bank_todo queue.
  useEffect(() => {
    const hint = takeNavHint('expenses');
    if (!hint) return;
    if (hint.startsWith('bank-expense:')) {
      try {
        const prefill = JSON.parse(hint.slice('bank-expense:'.length));
        if (prefill && Number(prefill.bank_transaction_id) > 0) {
          setLinkedBankExpense(prefill);
          setEditingExpense(null);
          const activeCats = categories.filter((c) => c.active !== false);
          const feeCat = activeCats.find((c) => c.id === '10' || c.name.includes('کارمزد'));
          const isFee = /کارمزد|ابونمان|آبونمان/i.test(String(prefill.description || ''));
          setFormCategoryId(isFee && feeCat ? feeCat.id : '');
          setFormAmount(Number(prefill.amount || 0).toLocaleString('en-US'));
          setFormJalaliDate(prefill.date ? jalaliFromGregorian(String(prefill.date).slice(0, 10)) : '');
          setFormTracking(latinDigits(String(prefill.tracking_code || '')).trim());
          setFormSource(prefill.payment_source === 'petty_cash' ? 'petty_cash' : 'bank');
          setSelectedPettyCard(cleanCardDigits(prefill.petty_cash_card));
          setFormComment(String(prefill.description || '').trim());
          setFormAttachment('');
          setFormSchoolId(Number(prefill.school_id) || (isSenior ? schools[0]?.id || 1 : currentUser?.school_id || userSchoolIds[0] || 1));
          setFormError('');
          setIsModalOpen(true);
        }
      } catch {
        /* ignore malformed hint */
      }
      return;
    }
    if (!hint.startsWith('edit-expense:')) return;
    const id = Number(hint.slice('edit-expense:'.length));
    const tx = transactions.find((item) => Number(item.id) === id && item.kind === 'هزینه');
    if (tx) {
      returnAfterEditRef.current = true;
      openEditModal(tx);
    }
  }, []);

  const previousModalOpenRef = useRef(false);
  useEffect(() => {
    const wasOpen = previousModalOpenRef.current;
    previousModalOpenRef.current = isModalOpen;
    if (wasOpen && !isModalOpen && returnAfterEditRef.current) {
      returnAfterEditRef.current = false;
      goBack();
    }
  }, [isModalOpen]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!formJalaliDate) {
      setFormError('تاریخ انتخاب نشده است. ابتدا تاریخ را انتخاب کنید.');
      return;
    }

    if (!formCategoryId) {
      setFormError('لطفاً نوع هزینه (سرفصل) را انتخاب کنید.');
      return;
    }

    const amt = Number(latinDigits(formAmount).replace(/[,٬]/g, '').trim());
    if (isNaN(amt) || amt <= 0) {
      setFormError('مبلغ هزینه را به ریال وارد کنید.');
      return;
    }
    if (!formTracking.trim() && !linkedBankExpense) {
      setFormError('شماره پیگیری فاکتور یا واریز الزامی است.');
      return;
    }

    if (formSource === 'petty_cash' && !pettyCardFor(formSchoolId)) {
      setFormError(pettyCardsLoaded
        ? 'برای این مدیر کارتی در تنظیمات تن‌خواه ثبت نشده است. از بخش «مدیریت مدیران» کارت تن‌خواه را ثبت کنید یا از «از حساب خودم» استفاده نمایید.'
        : 'در حال دریافت اطلاعات کارت تن‌خواه هستیم؛ چند لحظه دیگر دوباره ثبت کنید.');
      return;
    }

    if (!formAttachment || !formAttachment.trim()) {
      setFormError('ارسال عکس فاکتور یا رسید هزینه الزامی است. لطفاً با دوربین یا گالری تصویر فاکتور را الصاق فرمایید.');
      return;
    }

    try {
      const isoDate = jalaliToIso(formJalaliDate);
      const duplicateOf = findDuplicateReference(
        transactions,
        { kind: 'هزینه', amount: amt, date: isoDate, tracking_code: formTracking },
        editingExpense?.id,
      );
      if (duplicateOf) {
        setFormError(duplicateReferenceMessage(duplicateOf));
        return;
      }
      const targetSchoolObj = schools.find((s) => s.id === formSchoolId);
      const schoolTafsili = targetSchoolObj?.tafsili_code || String(formSchoolId);
      const shouldReturnToTodo = !editingExpense && linkedBankExpense?.return_to === 'bank_todo';

      if (editingExpense) {
        const cat = categories.find((c) => c.id === formCategoryId);
        updateExpense(editingExpense.id, {
          amount: amt,
          debit: amt,
          date: isoDate,
          expense_category_id: formCategoryId,
          expense_category_name: cat?.name || 'هزینه',
          tracking_code: latinDigits(formTracking).trim(),
          payment_source: formSource,
          payment_method: formSource,
          petty_cash_card: formSource === 'petty_cash' ? pettyCardFor(formSchoolId) : '',
          description: formComment.trim(),
          comment: formComment.trim(),
          school_id: formSchoolId,
          tafsili_code: schoolTafsili,
          attachment_url: formAttachment,
        });
      } else {
        addExpense({
          category_id: formCategoryId,
          amount: amt,
          date: isoDate,
          tracking_code: latinDigits(formTracking).trim() || (linkedBankExpense ? 'بانکی' : ''),
          payment_source: formSource,
          petty_cash_card: formSource === 'petty_cash' ? pettyCardFor(formSchoolId) : undefined,
          linked_account_name: linkedBankExpense?.bank_account || undefined,
          bank_transaction_id: linkedBankExpense?.bank_transaction_id,
          comment: formComment.trim(),
          school_id: formSchoolId,
          attachment_url: formAttachment,
        });
      }
      setLinkedBankExpense(null);
      setIsModalOpen(false);
      if (shouldReturnToTodo) {
        goBack();
      }
    } catch (err) {
      setFormError(String(err));
    }
  };

  const handleDelete = (t: Transaction) => {
    const status = t.review_status || 'approved';
    if (status === 'delete_pending') {
      setActionNotice('درخواست حذف این هزینه قبلاً ثبت شده و در انتظار تصمیم مدیر ارشد است.');
      return;
    }
    const { effectivelyReconciled, linkedBankId } = getTransactionReconcileLock(t, reconcileLookup);
    if (effectivelyReconciled && !isSenior) {
      setActionNotice('این هزینه با صورتحساب بانک تطبیق شده است؛ برای حذف ابتدا باید مدیر ارشد تطبیق بانکی را لغو کند.');
      return;
    }
    if (effectivelyReconciled && isSenior) {
      if (linkedBankId > 0) {
        if (window.confirm('این هزینه با صورتحساب بانک تطبیق شده است. با حذف، تطبیق هم خودکار لغو می‌شود. حذف شود؟')) {
          unlinkAndDeleteTransaction(t.id, linkedBankId);
          setIsModalOpen(false);
        }
      } else if (window.confirm('آیا از حذف این هزینه اطمینان دارید؟')) {
        deleteExpense(t.id);
        setIsModalOpen(false);
      }
      return;
    }
    const needsRequest = status === 'approved' && !isSenior;
    const msg = needsRequest
      ? 'این هزینه تأیید شده است. درخواست حذف برای بررسی مدیر ارشد ارسال شود؟'
      : 'آیا از حذف این هزینه اطمینان دارید؟';
    if (window.confirm(msg)) {
      deleteExpense(t.id);
      setIsModalOpen(false);
    }
  };

  const handleApprove = (id: number) => {
    void approveTransaction(id);
  };

  const handleOpenReject = (tx: Transaction) => {
    setRejectModalTx(tx);
    setRejectionReasonInput(tx.rejection_reason || '');
  };

  const handleConfirmReject = async () => {
    if (!rejectModalTx) return;
    setIsSubmittingReview(true);
    try {
      await rejectTransaction(rejectModalTx.id, rejectionReasonInput.trim() || 'عدم تأیید هزینه توسط مدیر ارشد');
      setRejectModalTx(null);
      setRejectionReasonInput('');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    addCategory(newCatName.trim());
    setNewCatName('');
  };

  return (
    <div className="min-h-screen bg-[#f8f5f9] pb-16">
      <Header title="هزینه‌های مدرسه" />

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
        {actionNotice && (
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950 shadow-xs">
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{actionNotice}</span>
            </div>
            <button type="button" onClick={() => setActionNotice(null)} className="text-amber-700 hover:text-amber-950 shrink-0" aria-label="بستن">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            onClick={openAddModal}
            className="flex-1 py-3.5 px-4 rounded-2xl text-white font-bold text-sm shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
            style={{ backgroundColor: accentColor }}
          >
            <PlusCircle className="w-5 h-5" />
            ثبت هزینه جدید
          </button>

          <button
            type="button"
            onClick={() => setIsVoiceModalOpen(true)}
            className="py-3.5 px-4 rounded-2xl bg-purple-50 hover:bg-purple-100 text-[#62205f] border border-purple-200 font-bold text-sm shadow-xs active:scale-95 transition-all flex items-center justify-center gap-2"
          >
            <Mic className="w-5 h-5" />
            <span>ثبت صوتی هزینه</span>
          </button>

          <button
            onClick={handleQuickBankFee}
            className="py-3.5 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
          >
            <Landmark className="w-5 h-5" />
            <span>ثبت سریع کارمزد بانک</span>
          </button>

          {isSenior && (
            <button
              onClick={() => setIsCatModalOpen(true)}
              className="py-3.5 px-5 rounded-2xl bg-white border border-[#e5dde8] hover:border-[#62205f] text-[#341648] font-bold text-sm shadow-xs active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <Settings2 className="w-5 h-5 text-gray-500" />
              سرفصل‌های هزینه‌
            </button>
          )}
        </div>

        {/* View Switcher: Vouchers List vs School Breakdown */}
        <div className="bg-white rounded-3xl p-1.5 border border-[#e5dde8] shadow-xs flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveView('vouchers')}
            className={`flex-1 py-2.5 px-3 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 ${
              activeView === 'vouchers'
                ? 'bg-[#341648] text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>فهرست اسناد هزینه ({filteredExpenses.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('school_breakdown')}
            className={`flex-1 py-2.5 px-3 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 ${
              activeView === 'school_breakdown'
                ? 'bg-[#62205f] text-white shadow-xs'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>محاسبه به تفکیک مدارس (کد تفصیلی)</span>
          </button>
        </div>

        {/* School Filter Selector (Available for Senior) */}
        {isSenior && (
          <div className="bg-white rounded-2xl p-3 border border-[#e5dde8] shadow-2xs flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#341648] flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-purple-700" />
              <span>فیلتر مدرسه / واحد آموزشی:</span>
            </span>
            <SchoolSelect schools={schools} value={selectedSchoolFilter} onChange={(value) => setSelectedSchoolFilter(value === 'all' ? 'all' : Number(value))} className="px-3 py-1.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735] focus:outline-hidden" includeAll allValue={"all"} allLabel={`همه واحدهای آموزشی (${schools.length} مرکز)`} optionLabel={(school) => `${school.name} (کد تفصیلی: ${school.tafsili_code || school.id})`} />
          </div>
        )}

        {/* VIEW 1: SEPARATE SCHOOL EXPENSES BREAKDOWN */}
        {activeView === 'school_breakdown' && (
          <div className="space-y-4">
            {/* Top Aggregate Summary Banner */}
            <div className="bg-gradient-to-l from-purple-900 via-[#4a1550] to-[#2a0b33] text-white rounded-3xl p-4 sm:p-5 shadow-md flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-xs text-purple-200 font-semibold block">مجموع هزینه‌های کل شعب و مدارس</span>
                <div className="text-xl sm:text-2xl font-black font-mono text-amber-300 mt-1">
                  {formatRial(totalAllSchoolsExpense)} ریال
                </div>
                <div className="text-xs text-purple-200 mt-1">
                  محاسبه جداگانه هر مدرسه با سرفصل‌های مشترک و کد تفصیلی حسابداری
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-white/15 border border-white/20 text-xs font-bold text-amber-100 flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4" />
                  <span>تفکیک دقیق حسابداری پارسیان</span>
                </span>
              </div>
            </div>

            {/* Individual School Cards */}
            <div className="space-y-4">
              {schoolBreakdowns
                .filter((b) => selectedSchoolFilter === 'all' || b.school.id === selectedSchoolFilter)
                .map((b) => (
                  <div
                    key={b.school.id}
                    className="bg-white rounded-3xl p-5 border-2 border-[#e5dde8] hover:border-purple-300 transition-all shadow-xs space-y-4"
                  >
                    {/* School Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-black text-base text-[#341648]">{b.school.name}</h3>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-200 font-mono">
                            کد تفصیلی: {b.tafsili_code}
                          </span>
                          <span className="text-[11px] text-gray-500 font-mono bg-gray-100 px-2 py-0.5 rounded-md">
                            کد معین: {b.moeen_code}
                          </span>
                        </div>
                        <div className="text-xs text-gray-500 mt-1">
                          نوع مرکز: {b.school.type || 'آموزشی'} | کد سیستم: <span className="font-mono font-bold">{b.school.code}</span>
                        </div>
                      </div>

                      <div className="text-left sm:text-right">
                        <div className="text-xs text-gray-500">کل هزینه این مدرسه:</div>
                        <div className="text-lg font-black font-mono text-purple-950 mt-0.5">
                          {formatRial(b.totalAmount)} ریال
                        </div>
                      </div>
                    </div>

                    {/* Breakdown by standard uniform categories for this specific school */}
                    <div>
                      <div className="text-xs font-bold text-[#341648] mb-2 flex items-center justify-between">
                        <span>محاسبه هزینه‌ها به تفکیک سرفصل ({b.categoryRows.length} سرفصل هزینه):</span>
                        <span className="text-[11px] text-gray-400 font-normal">کل اسناد: {b.txCount} مورد</span>
                      </div>

                      {b.categoryRows.length === 0 ? (
                        <div className="p-4 rounded-2xl bg-gray-50 text-center text-xs text-gray-400 border border-dashed border-gray-200">
                          هنوز سندی برای این مرکز ثبت نشده است.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-2xl border border-gray-100">
                          <table className="w-full text-right text-xs">
                            <thead className="bg-[#fcfaff] text-gray-600 border-b border-gray-100">
                              <tr>
                                <th className="p-2.5 font-bold">سرفصل هزینه</th>
                                <th className="p-2.5 font-bold">مبلغ (ریال)</th>
                                <th className="p-2.5 font-bold text-center">سهم از کل هزینه مدرسه</th>
                                <th className="p-2.5 font-bold text-center">تعداد اسناد</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {b.categoryRows.map((catRow) => (
                                <tr key={catRow.category.id} className="hover:bg-purple-50/30 transition-colors">
                                  <td className="p-2.5 font-bold text-[#341648] flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-600 shrink-0" />
                                    <span>{catRow.category.name}</span>
                                  </td>
                                  <td className="p-2.5 font-mono font-bold text-gray-800">
                                    {formatRial(catRow.amount)}
                                  </td>
                                  <td className="p-2.5 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                      <div className="w-14 bg-gray-100 rounded-full h-2 overflow-hidden">
                                        <div
                                          className="bg-purple-600 h-2 rounded-full"
                                          style={{ width: `${Math.min(100, catRow.percent)}%` }}
                                        />
                                      </div>
                                      <span className="font-mono text-[10px] text-gray-500">%{catRow.percent}</span>
                                    </div>
                                  </td>
                                  <td className="p-2.5 text-center font-mono text-gray-600">
                                    {catRow.count}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Bottom Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md">
                          تأییدشده: {formatRial(b.approvedAmount)}
                        </span>
                        {b.pendingAmount > 0 && (
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
                            در انتظار تأیید: {formatRial(b.pendingAmount)}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSchoolFilter(b.school.id);
                          setActiveView('vouchers');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#62205f] font-bold text-xs transition-colors flex items-center gap-1"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>مشاهده اسناد این مرکز</span>
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* VIEW 2: VOUCHERS LIST */}
        {activeView === 'vouchers' && (
          <div className="space-y-4">
            {/* Approval Status Tabs */}
            <div className="bg-white rounded-3xl p-3.5 border border-[#e5dde8] shadow-xs space-y-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-gray-100">
                <span className="text-xs font-bold text-[#341648] flex items-center gap-1.5">
                  <Filter className="w-4 h-4 text-purple-700" />
                  وضعیت تأیید هزینه‌ها:
                </span>
                {isSenior && counts.pending > 0 && (
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                    {counts.pending} هزینه جدید در انتظار بررسی شما
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'all', label: 'همه هزینه‌ها', count: counts.total },
                  { id: 'pending', label: 'در انتظار تأیید', count: counts.pending },
                  { id: 'approved', label: 'تأیید شده (سبز)', count: counts.approved },
                  { id: 'rejected', label: 'رد شده (قرمز)', count: counts.rejected },
                ].map((st) => {
                  const active = filterStatus === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setFilterStatus(st.id as typeof filterStatus)}
                      className={`py-2 px-3 rounded-2xl text-xs font-bold flex items-center justify-between gap-1.5 transition-all ${
                        active
                          ? st.id === 'approved'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : st.id === 'rejected'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : st.id === 'pending'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'bg-[#341648] text-white shadow-xs'
                          : 'bg-[#fcfaff] text-gray-700 border border-[#e5dde8] hover:bg-gray-50'
                      }`}
                    >
                      <span>{st.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                          active ? 'bg-white/25 text-white' : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {st.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Expenses List */}
            <div className="space-y-3">
              <div className="text-xs text-gray-500 font-semibold flex items-center justify-between">
                <span>فهرست هزینه‌های ثبت‌شده ({filteredExpenses.length} مورد):</span>
                {filteredExpenses.length > 0 && (
                  <span>نمایش {(expensePageData.startIndex + 1).toLocaleString('fa-IR')} تا {expensePageData.endIndex.toLocaleString('fa-IR')} از {filteredExpenses.length.toLocaleString('fa-IR')} هزینه</span>
                )}
              </div>

              {filteredExpenses.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-400 border border-[#e5dde8]">
                  هزینه‌ای با این وضعیت پیدا نشد.
                </div>
              ) : (
                visibleExpenses.map((t) => {
                  const status = t.review_status || 'approved';
                  const isApproved = status === 'approved';
                  const isRejected = status === 'rejected';
                  const isPending = status === 'pending';
                  const isDeletePending = status === 'delete_pending';
                  const { effectivelyReconciled, matchedBank, linkedBankId } = getTransactionReconcileLock(t, reconcileLookup);

                  const cardBorderClass = isApproved
                    ? 'border-emerald-300 bg-emerald-50/15'
                    : isRejected
                    ? 'border-rose-300 bg-rose-50/25'
                    : 'border-amber-300 bg-amber-50/20';

                  const schoolObj = schoolsById.get(t.school_id);
                  const tafsiliCode = t.tafsili_code || schoolObj?.tafsili_code || '—';

                  return (
                    <div
                      key={t.id}
                      className={`bg-white rounded-3xl p-5 border-2 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 transition-all ${cardBorderClass}`}
                    >
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm sm:text-base text-[#341648]">
                            {t.expense_category_name || t.description || 'هزینه جاری'}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                              t.payment_source === 'own'
                                ? 'bg-rose-100 text-rose-800'
                                : t.payment_source === 'own_settled'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {t.payment_source === 'own'
                              ? 'از حساب خودم (طلب مدیر)'
                              : t.payment_source === 'own_settled'
                              ? 'از حساب مدیر — تسویه شده'
                              : t.payment_source === 'bank'
                              ? 'حساب بانکی مدرسه'
                              : 'کارت تن‌خواه'}
                          </span>

                          {/* Approval Status Badge */}
                          {isApproved && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                              تأیید شده
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              <XCircle className="w-3.5 h-3.5 text-rose-700" />
                              رد شده توسط ارشد
                            </span>
                          )}
                          {isPending && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              <Clock className="w-3.5 h-3.5 text-amber-700" />
                              در انتظار تأیید مدیر ارشد
                            </span>
                          )}
                          {isDeletePending && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-orange-100 text-orange-900 border border-orange-300">
                              <Clock className="w-3.5 h-3.5 text-orange-700" />
                              درخواست حذف در انتظار بررسی
                            </span>
                          )}
                          {effectivelyReconciled && (
                            <button
                              type="button"
                              onClick={() => setMatchedBankModal({ tx: t, bankRow: matchedBank, linkedBankId })}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-teal-100 text-teal-900 border border-teal-300 hover:bg-teal-200 active:scale-95 transition-all cursor-pointer"
                              title="مشاهده تراکنش بانکی تطبیق‌یافته"
                            >
                              <BankLinkIcon className="w-3 h-3 text-teal-700" />
                              تطبیق یافته با بانک
                            </button>
                          )}
                        </div>

                        <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span>تاریخ: {jalaliFromGregorian(t.date)}</span>
                          <span>مدرسه: <b>{t.school_name || 'مدرسه'}</b></span>
                          <span className="font-mono text-purple-900 font-bold bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200">
                            کد تفصیلی: {tafsiliCode}
                          </span>
                          <span>
                            شماره پیگیری: <span className="font-mono font-bold text-gray-700">{t.tracking_code || '—'}</span>
                          </span>
                        </div>

                        {t.description && (
                          <div className="text-xs text-gray-600 bg-white/70 p-2 rounded-xl border border-[#ede5ef]">
                            شرح: {t.description}
                          </div>
                        )}

                        {isRejected && t.rejection_reason && (
                          <div className="p-2 bg-rose-50 rounded-xl border border-rose-200 text-xs text-rose-900 flex items-start gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold">علت رد هزینه: </span>
                              <span>{t.rejection_reason}</span>
                            </div>
                          </div>
                        )}

                        {/* Receipt Attachment Thumbnail */}
                        {t.attachment_url && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedAttachment({
                                  url: t.attachment_url!,
                                  title: `فاکتور هزینه: ${t.expense_category_name || t.description || ''}`,
                                })
                              }
                              className="px-2.5 py-1 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[#62205f] text-xs font-bold flex items-center gap-1.5 transition-all"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              <span>مشاهده عکس فاکتور / رسید</span>
                              <Eye className="w-3 h-3 text-purple-700" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex sm:flex-col items-end justify-between w-full sm:w-auto gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-100">
                        <div className="text-base sm:text-lg font-black font-mono text-purple-900">
                          {formatRial(t.amount)} ریال
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Senior Approval Actions */}
                          {isSenior && (
                            <div className="flex items-center gap-1">
                              {!isApproved && (
                                <button
                                  type="button"
                                  onClick={() => handleApprove(t.id)}
                                  disabled={isSubmittingReview}
                                  className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-all disabled:opacity-50"
                                  title="تأیید هزینه توسط مدیر ارشد"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>تأیید</span>
                                </button>
                              )}

                              {!isRejected && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReject(t)}
                                  disabled={isSubmittingReview}
                                  className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-all disabled:opacity-50"
                                  title="رد هزینه و ثبت علت"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>رد</span>
                                </button>
                              )}
                            </div>
                          )}

                          {isDeletePending ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              className="p-2 text-gray-400 hover:bg-gray-50 rounded-xl transition-colors"
                              title="درخواست حذف این هزینه در انتظار تصمیم مدیر ارشد است"
                            >
                              <Lock className="w-4 h-4" />
                            </button>
                          ) : (
                            <button
                              onClick={() => openEditModal(t)}
                              className="p-2 text-[#62205f] hover:bg-purple-50 rounded-xl transition-colors"
                              title="ویرایش هزینه"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {!isDeletePending && (
                            <button
                              onClick={() => handleDelete(t)}
                              className={`p-2 rounded-xl transition-colors ${
                                effectivelyReconciled && !isSenior
                                  ? 'text-gray-300 hover:bg-gray-100 cursor-not-allowed'
                                  : 'text-rose-500 hover:bg-rose-50'
                              }`}
                              title={
                                effectivelyReconciled && !isSenior
                                  ? 'با بانک تطبیق شده؛ برای حذف ابتدا تطبیق باید لغو شود'
                                  : effectivelyReconciled && isSenior
                                  ? 'لغو تطبیق بانکی و حذف هزینه'
                                  : isApproved && !isSenior
                                  ? 'درخواست حذف'
                                  : 'حذف هزینه'
                              }
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {filteredExpenses.length > EXPENSE_PAGE_SIZE && (
                <div className="flex items-center justify-center gap-3 rounded-2xl border border-[#e5dde8] bg-white p-3">
                  <button type="button" onClick={() => setExpensePage((page) => Math.max(0, page - 1))} disabled={expensePageData.page === 0} className="rounded-xl border border-[#e5dde8] px-4 py-2 text-xs font-bold text-[#341648] disabled:cursor-not-allowed disabled:opacity-40">صفحه قبل</button>
                  <span className="text-xs font-semibold text-gray-600">صفحه {(expensePageData.page + 1).toLocaleString('fa-IR')} از {expensePageCount.toLocaleString('fa-IR')}</span>
                  <button type="button" onClick={() => setExpensePage((page) => Math.min(expensePageCount - 1, page + 1))} disabled={expensePageData.page >= expensePageCount - 1} className="rounded-xl border border-[#e5dde8] px-4 py-2 text-xs font-bold text-[#341648] disabled:cursor-not-allowed disabled:opacity-40">صفحه بعد</button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <FormAlertDialog message={isModalOpen ? formError : ''} onClose={() => setFormError('')} />

      {/* Add / Edit Expense Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-[#e5dde8] max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#e5dde8] mb-4">
              <h3 className="text-base font-bold text-[#341648]">
                {editingExpense ? 'ویرایش هزینه' : 'ثبت هزینه جدید'}
              </h3>
              <button
                onClick={() => {
                  setIsModalOpen(false);
                  if (linkedBankExpense?.return_to === 'bank_todo') {
                    setLinkedBankExpense(null);
                    goBack();
                  }
                }}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {linkedBankExpense && !editingExpense && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <Landmark className="w-4 h-4 text-emerald-700 shrink-0" />
                  متصل به ردیف بانکی شماره {linkedBankExpense.bank_transaction_id.toLocaleString('fa-IR')} (تطبیق خودکار پس از ثبت)
                </span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              {/* Photo Upload Section — FIRST option for instant AI auto-fill */}
              <ReceiptImageUploader
                value={formAttachment}
                onChange={setFormAttachment}
                required={true}
                label="تصویر فاکتور / رسید خرید"
                recheckScan={(scan) =>
                  planReceiptFill({ amount: formAmount, date: formJalaliDate, tracking: formTracking }, scan, todayJalali(), { fillDate: false }).warnings
                }
                onScanResult={(scan) => {
                  const plan = planReceiptFill({ amount: formAmount, date: formJalaliDate, tracking: formTracking }, scan, todayJalali(), { fillDate: false });
                  if (plan.fill.amount) setFormAmount(plan.fill.amount);
                  if (plan.fill.tracking) setFormTracking(plan.fill.tracking);
                  return { filled: plan.filled, warnings: plan.warnings };
                }}
                helperText="ابتدا عکس فاکتور یا رسید را ارسال کنید تا مبلغ و شماره پیگیری به‌صورت خودکار پر شوند؛ تاریخ را خودتان انتخاب کنید."
              />

              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1.5">
                  نوع هزینه (سرفصل) <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formCategoryId}
                  onChange={(e) => setFormCategoryId(e.target.value)}
                  className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-semibold text-[#302735] focus:outline-hidden focus:border-[#62205f]"
                >
                  <option value="">— انتخاب سرفصل هزینه —</option>
                  {categories
                    .filter((c) => c.active || c.id === formCategoryId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1.5">
                  مبلغ هزینه (ریال) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formAmount}
                  onChange={(e) => handleAmountInputChange(e, setFormAmount)}
                  placeholder="مثال: ۱۴,۵۰۰,۰۰۰"
                  className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-mono text-left focus:outline-hidden"
                  dir="ltr"
                />
                <QuickAmountPad
                  value={formAmount}
                  onChange={setFormAmount}
                  accentColor={accentColor}
                />
                {formAmount && (
                  <div
                    className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
                    aria-live="polite"
                  >
                    معادل به حروف (تومان): {amountInTomanWords(formAmount)}
                  </div>
                )}
              </div>

              <JalaliDatePicker
                label="تاریخ انجام هزینه"
                value={formJalaliDate}
                onChange={setFormJalaliDate}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">
                    منبع پرداخت هزینه <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formSource}
                    onChange={(e) => setFormSource(e.target.value as any)}
                    className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-bold text-[#302735] focus:outline-hidden"
                  >
                    <option value="petty_cash">کارت تن‌خواه</option>
                    <option value="own">از حساب خودم (شخصی)</option>
                    <option value="bank">حساب بانکی مدرسه (کارمزد / برداشت مستقیم)</option>
                  </select>

                  {formSource === 'petty_cash' &&
                    (formPettyCard ? (
                      <div className="mt-1.5 p-2 bg-purple-50 rounded-lg border border-purple-200 text-[11px] font-bold text-[#62205f] space-y-2">
                        {formPettyCards.length > 1 && (
                          <label className="block space-y-1">
                            <span>انتخاب کارت تن‌خواه</span>
                            <select value={formPettyCard} onChange={(e) => setSelectedPettyCard(e.target.value)} className="w-full rounded-lg border border-purple-200 bg-white px-2 py-2 font-mono text-xs" dir="ltr">
                              {formPettyCardOptions.map((opt) => (
                                <option key={opt.card} value={opt.card}>
                                  {formatCard(opt.card)}{opt.label ? ` — ${opt.label}` : ''}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <div className="flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-purple-700 shrink-0" />
                          <span>کارت تن‌خواه: <span className="font-mono" dir="ltr">{formatCard(formPettyCard)}</span></span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 p-2 bg-amber-50 rounded-lg border border-amber-300 text-[11px] font-bold text-amber-800">
                        {!pettyCardsLoaded ? 'در حال دریافت کارت‌های تن‌خواه...' : pettyCardsError ? ('خطا در دریافت کارت‌ها: ' + pettyCardsError) : 'برای این مدیر کارت تن‌خواه ثبت نشده است.'}
                        {pettyCardsLoaded && <button type="button" onClick={() => void reloadMyPettyCashCards()} className="mr-2 underline">تلاش مجدد</button>}
                      </div>
                    ))}
                  {formSource === 'own' && (
                    <div className="mt-1.5 p-2 bg-rose-50 rounded-lg border border-rose-200 text-[11px] font-bold text-rose-800">
                      این مبلغ مستقیم در هزینه‌ها و طلب مدیر ثبت می‌شود و وارد صف تطبیق بانکی نمی‌شود؛ تنها سند تسویه حساب با بانک تطبیق می‌خورد.
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#341648] mb-1.5">
                    شماره پیگیری فاکتور <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    value={formTracking}
                    onChange={(e) => setFormTracking(latinDigits(e.target.value))}
                    placeholder="شماره پیگیری یا مرجع بانکی"
                    className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm font-mono text-left focus:outline-hidden"
                    dir="ltr"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#341648] mb-1.5">مدرسه و واحد آموزشی</label>
                {isSenior || accessibleSchools.length > 1 ? (
                  <SchoolSelect schools={accessibleSchools} value={formSchoolId} onChange={(value) => setFormSchoolId(Number(value))} className="w-full px-3 py-2.5 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-bold text-[#302735]" optionLabel={(school) => `${school.name} (کد تفصیلی: ${school.tafsili_code || school.id})`} />
                ) : (
                  <div className="text-xs font-bold text-gray-700 bg-gray-50 px-3 py-2.5 rounded-xl border border-gray-200">
                    {schools.find((s) => s.id === formSchoolId)?.name || currentUser?.school_name}
                  </div>
                )}
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#62205f] bg-purple-50/70 px-3 py-1.5 rounded-xl border border-purple-200 font-semibold">
                  <span>کد تفصیلی حسابداری در پارسیان:</span>
                  <span className="font-mono font-black text-purple-900 bg-white px-2 py-0.5 rounded-md border border-purple-200">
                    {schools.find((s) => s.id === formSchoolId)?.tafsili_code || 'تعریف‌نشده'}
                  </span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-[#341648]">
                    شرح و توضیحات هزینه
                  </label>
                  <PersianVoiceTypingButton
                    onTranscript={(text) => {
                      const val = formComment ? `${formComment} ${text}` : text;
                      setFormComment(val);
                      if (val.includes('کارمزد') || val.includes('پایا') || val.includes('ساتنا')) {
                        const feeCat = categories.find((c) => c.name === 'کارمزد بانک');
                        if (feeCat) setFormCategoryId(feeCat.id);
                      }
                    }}
                  />
                </div>
                <input
                  type="text"
                  value={formComment}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFormComment(val);
                    if (val.includes('کارمزد') || val.includes('پایا') || val.includes('ساتنا')) {
                      const feeCat = categories.find((c) => c.name === 'کارمزد بانک');
                      if (feeCat) setFormCategoryId(feeCat.id);
                    }
                  }}
                  placeholder="مثال: خرید ماژیک وایت‌برد یا کارمزد انتقال بانکی"
                  className="w-full px-4 py-3 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-sm text-[#302735] focus:outline-hidden"
                />
                <span className="text-[11px] text-gray-400 mt-1 block">
                  💡 با نوشتن کلمه «کارمزد» یا «پایا»، سرفصل «کارمزد بانک» به‌صورت خودکار انتخاب می‌شود.
                </span>
              </div>

              <div className="flex items-center gap-3 pt-3">
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl text-white font-bold text-sm shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
                  style={{ backgroundColor: accentColor }}
                >
                  <Check className="w-4 h-4" />
                  {editingExpense ? 'ذخیره ویرایش' : 'ثبت قطعی هزینه'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    if (linkedBankExpense?.return_to === 'bank_todo') {
                      setLinkedBankExpense(null);
                      goBack();
                    }
                  }}
                  className="py-3 px-4 rounded-xl text-gray-700 bg-gray-100 hover:bg-gray-200 active:scale-95 transition-all text-sm font-semibold"
                >
                  انصراف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rejection Modal for Senior */}
      {rejectModalTx && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-rose-200 space-y-4 animate-in fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                <XCircle className="w-5 h-5 text-rose-600" />
                <span>رد هزینه شناسه {rejectModalTx.id}</span>
              </div>
              <button
                type="button"
                onClick={() => setRejectModalTx(null)}
                className="p-1 rounded-xl text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-gray-600 leading-relaxed">
              علت رد این هزینه را وارد نمایید تا برای مدیر شعبه نمایش داده شود:
            </p>

            <textarea
              value={rejectionReasonInput}
              onChange={(e) => setRejectionReasonInput(e.target.value)}
              placeholder="مثال: فاکتور مخدوش است، پیوست ندارد یا خارج از سرفصل تن‌خواه می‌باشد..."
              rows={3}
              className="w-full p-3 text-xs bg-[#fdfcfd] rounded-2xl border border-gray-300 focus:outline-hidden focus:border-rose-500"
            />

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleConfirmReject}
                disabled={isSubmittingReview}
                className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md active:scale-95 transition-all"
              >
                تأیید رد هزینه (قرمز)
              </button>
              <button
                type="button"
                onClick={() => setRejectModalTx(null)}
                className="py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedAttachment && <AttachmentViewer attachment={selectedAttachment} onClose={() => setSelectedAttachment(null)} />}

      {/* Expense Categories Management Modal */}
      {isCatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#e5dde8] max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#e5dde8] mb-4">
              <h3 className="text-base font-bold text-[#341648]">مدیریت سرفصل هزینه‌ها</h3>
              <button onClick={() => setIsCatModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddCategorySubmit} className="flex gap-2 mb-4">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="عنوان هزینه جدید..."
                className="flex-1 px-3 py-2 bg-[#fdfcfd] rounded-xl border border-[#e5dde8] text-xs font-semibold text-[#302735]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center gap-1"
                style={{ backgroundColor: accentColor }}
              >
                <PlusCircle className="w-4 h-4" />
                افزودن
              </button>
            </form>

            <div className="overflow-y-auto flex-1 space-y-2">
              {categories.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between p-3 rounded-2xl bg-[#fcfaff] border border-[#e5dde8]"
                >
                  <span className="text-xs font-bold text-[#341648]">{c.name}</span>
                  <label className="flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.active}
                      onChange={(e) => toggleCategory(c.id, e.target.checked)}
                      className="sr-only"
                    />
                    <div
                      className={`w-9 h-5 rounded-full transition-colors relative ${
                        c.active ? 'bg-purple-600' : 'bg-gray-200'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white absolute top-0.5 transition-transform ${
                          c.active ? 'right-4.5' : 'right-0.5'
                        }`}
                      />
                    </div>
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {matchedBankModal && (
        <MatchedBankModal
          transaction={matchedBankModal.tx}
          bankRow={matchedBankModal.bankRow}
          linkedBankId={matchedBankModal.linkedBankId}
          schoolName={matchedBankModal.bankRow?.school_name || schoolsById.get(matchedBankModal.bankRow?.school_id || matchedBankModal.tx.school_id)?.name || ''}
          canUnlink={isSenior}
          onUnlink={(bankId) => unlinkBankMatch(bankId)}
          onClose={() => setMatchedBankModal(null)}
        />
      )}

      <VoiceTransactionModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        defaultKind="expense"
      />
    </div>
  );
};
