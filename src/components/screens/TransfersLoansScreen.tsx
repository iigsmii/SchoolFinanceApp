import React, { useEffect, useMemo, useState } from 'react';
import { Header } from '../Header';
import { JalaliDatePicker } from '../JalaliDatePicker';
import { PersianSearchInput } from '../PersianSearchInput';
import { useApp } from '../../context/AppContext';
import { useBackClose } from '../../hooks/useBackClose';
import { getThemePalette } from '../../utils/themeColors';
import {
  formatRial,
  jalaliFromGregorian,
  jalaliToIso,
  latinDigits,
  todayJalali,
  toPersianDigits,
} from '../../utils/jalali';
import { takeNavHint } from '../../utils/alerts';
import {
  fetchTreasuryMovements,
  loadLocalTreasuryMovements,
  persistTreasuryMovements,
} from '../../services/treasuryStore';
import type { BankTransaction, TreasuryMovement, TreasuryMovementType } from '../../types';
import {
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  HandCoins,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
  Landmark,
  AlertCircle,
  CloudCheck,
  CloudOff,
} from 'lucide-react';

const TYPE_META: Record<
  TreasuryMovementType,
  { label: string; badgeClass: string; direction: 'in' | 'out' | 'both' }
> = {
  transfer: {
    label: 'انتقال بین بانکی',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    direction: 'both',
  },
  loan_given: {
    label: 'قرض پرداخت‌شده (طلب)',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    direction: 'out',
  },
  loan_repaid: {
    label: 'بازپرداخت طلب',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    direction: 'in',
  },
  loan_received: {
    label: 'قرض دریافت‌شده (بدهی)',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    direction: 'in',
  },
  loan_debt_repaid: {
    label: 'تسویه بدهی قرض',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    direction: 'out',
  },
};

function parseAmountInput(val: string): number {
  return Number(latinDigits(val).replace(/\D/g, '')) || 0;
}

function formatMoneyInput(val: string): string {
  const num = parseAmountInput(val);
  return num > 0 ? num.toLocaleString('en-US') : '';
}

function toTomanHint(amountRial: number): string {
  if (!amountRial || amountRial <= 0) return '';
  return `${Math.round(amountRial / 10).toLocaleString('fa-IR')} تومان`;
}

export const TransfersLoansScreen: React.FC = () => {
  const {
    currentUser,
    bankAccounts,
    bankTransactions,
    updateBankTransaction,
    accentColor,
    goBack,
  } = useApp();

  const isSenior = currentUser?.role === 'senior' || currentUser?.role === 'admin';
  const theme = useMemo(() => getThemePalette(accentColor), [accentColor]);
  const activeAccounts = useMemo(
    () => bankAccounts.filter((a) => a.is_active !== false),
    [bankAccounts]
  );

  const [items, setItems] = useState<TreasuryMovement[]>(() => loadLocalTreasuryMovements());
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'local'>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [tab, setTab] = useState<'transfer' | 'loan'>('transfer');
  const [loanFilter, setLoanFilter] = useState<'all' | 'open' | 'given' | 'received'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  useBackClose(modalOpen, () => setModalOpen(false));
  const [formType, setFormType] = useState<TreasuryMovementType>('transfer');
  const [formDate, setFormDate] = useState(todayJalali());
  const [formAmount, setFormAmount] = useState('');
  const [formTracking, setFormTracking] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formFromAccId, setFormFromAccId] = useState<number>(0);
  const [formToAccId, setFormToAccId] = useState<number>(0);
  const [formAccId, setFormAccId] = useState<number>(0);
  const [formCounterparty, setFormCounterparty] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formDueDate, setFormDueDate] = useState('');
  const [formFromBankTxId, setFormFromBankTxId] = useState<number>(0);
  const [formToBankTxId, setFormToBankTxId] = useState<number>(0);
  const [formBankTxId, setFormBankTxId] = useState<number>(0);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadFromCloud = async () => {
    setSyncState('syncing');
    const res = await fetchTreasuryMovements();
    setItems(res.items);
    if (res.synced) {
      setSyncState('synced');
      setSyncMessage('همگام با گوگل‌شیت');
    } else {
      setSyncState('local');
      setSyncMessage(
        res.cloudUnsupported
          ? 'ذخیره محلی فعال است (برای همگام‌سازی بین دستگاه‌ها، اسکریپت گوگل را به‌روزرسانی کنید).'
          : 'ذخیره محلی (آفلاین)'
      );
    }
  };

  useEffect(() => {
    if (!isSenior) return;
    void loadFromCloud();
  }, [isSenior]);

  // Support deep-link from BankScreen resolve modal
  useEffect(() => {
    if (!isSenior) return;
    const hint = takeNavHint('transfers_loans');
    if (!hint || !hint.startsWith('bank_tx:')) return;
    const txId = Number(hint.slice('bank_tx:'.length));
    const bt = bankTransactions.find((r) => r.id === txId);
    if (!bt) return;

    const matchedAcc = activeAccounts.find(
      (a) =>
        (bt.bank_account && (a.name.includes(bt.bank_account) || a.account_number.includes(bt.bank_account))) ||
        (bt.account_suffix && a.account_number.endsWith(bt.account_suffix))
    );
    const isIn = bt.direction === 'deposit' || bt.direction === 'pos_sale';
    setTab(isIn ? 'loan' : 'transfer');
    setFormType(isIn ? 'loan_repaid' : 'transfer');
    setFormDate(jalaliFromGregorian(bt.date));
    setFormAmount(Number(bt.amount || 0).toLocaleString('en-US'));
    setFormTracking(bt.tracking_code || bt.reference_number || '');
    setFormNote(bt.description || '');
    if (isIn) {
      setFormBankTxId(bt.id);
      setFormAccId(matchedAcc?.id || activeAccounts[0]?.id || 0);
      setFormFromBankTxId(0);
      setFormToBankTxId(0);
    } else {
      setFormFromBankTxId(bt.id);
      setFormBankTxId(bt.id);
      setFormFromAccId(matchedAcc?.id || activeAccounts[0]?.id || 0);
      setFormToAccId(activeAccounts.find((a) => a.id !== matchedAcc?.id)?.id || 0);
      setFormAccId(matchedAcc?.id || activeAccounts[0]?.id || 0);
    }
    setFormError('');
    setModalOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSenior]);

  const openNewModal = (
    type: TreasuryMovementType,
    prefill?: { counterparty?: string; phone?: string; amount?: number }
  ) => {
    setFormType(type);
    setFormDate(todayJalali());
    setFormAmount(prefill?.amount ? Math.round(prefill.amount).toLocaleString('en-US') : '');
    setFormTracking('');
    setFormNote('');
    setFormFromAccId(activeAccounts[0]?.id || 0);
    setFormToAccId(activeAccounts[1]?.id || activeAccounts[0]?.id || 0);
    setFormAccId(activeAccounts[0]?.id || 0);
    setFormCounterparty(prefill?.counterparty || '');
    setFormPhone(prefill?.phone || '');
    setFormDueDate('');
    setFormFromBankTxId(0);
    setFormToBankTxId(0);
    setFormBankTxId(0);
    setFormError('');
    setModalOpen(true);
  };

  const persistList = async (next: TreasuryMovement[], successText: string) => {
    setSaving(true);
    setItems(next);
    const res = await persistTreasuryMovements(next);
    setSaving(false);
    if (res.synced) {
      setSyncState('synced');
      setSyncMessage('همگام با گوگل‌شیت');
      setNotice({ type: 'success', text: successText });
    } else {
      setSyncState('local');
      setSyncMessage(
        res.cloudUnsupported
          ? 'ذخیره روی این دستگاه انجام شد (برای همگام‌سازی ابری، اسکریپت گوگل را به‌روزرسانی کنید).'
          : 'ذخیره روی این دستگاه انجام شد (در انتظار اتصال).'
      );
      setNotice({
        type: 'info',
        text: `${successText} (روی این دستگاه ذخیره شد).`,
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const amount = parseAmountInput(formAmount);
    if (amount <= 0) {
      setFormError('مبلغ باید بیشتر از صفر باشد.');
      return;
    }

    const isoDate = jalaliToIso(formDate);
    if (formType === 'transfer') {
      if (!formFromAccId || !formToAccId) {
        setFormError('حساب مبدأ و حساب مقصد را انتخاب کنید.');
        return;
      }
      if (formFromAccId === formToAccId) {
        setFormError('حساب مبدأ و حساب مقصد نباید یکسان باشند.');
        return;
      }
    } else if (!formCounterparty.trim()) {
      setFormError('نام شخص یا طرف حساب الزامی است.');
      return;
    }

    const fromAcc = activeAccounts.find((a) => a.id === formFromAccId);
    const toAcc = activeAccounts.find((a) => a.id === formToAccId);
    const singleAcc = activeAccounts.find((a) => a.id === formAccId);

    const record: TreasuryMovement = {
      id: `tm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: formType,
      date: isoDate,
      amount,
      tracking_code: formTracking.trim() || undefined,
      note: formNote.trim() || undefined,
      ...(formType === 'transfer'
        ? {
            from_bank_account_id: formFromAccId,
            from_bank_account_name: fromAcc?.name || `حساب ${formFromAccId}`,
            to_bank_account_id: formToAccId,
            to_bank_account_name: toAcc?.name || `حساب ${formToAccId}`,
            from_bank_tx_id: formFromBankTxId || undefined,
            to_bank_tx_id: formToBankTxId || undefined,
          }
        : {
            counterparty_name: formCounterparty.trim(),
            counterparty_phone: formPhone.trim() || undefined,
            bank_account_id: formAccId || undefined,
            bank_account_name: singleAcc?.name || 'نقدی / خارج از لیست',
            due_date: formDueDate ? jalaliToIso(formDueDate) : undefined,
            bank_tx_id: formBankTxId || undefined,
          }),
      created_by_name: currentUser?.name,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Label linked bank statement rows so reconciliation clearly shows them as transfers/loans
    if (formType === 'transfer') {
      const purpose = `انتقال بین بانکی: از ${record.from_bank_account_name} به ${record.to_bank_account_name}`;
      if (record.from_bank_tx_id) {
        updateBankTransaction(record.from_bank_tx_id, { assigned_purpose: purpose });
      }
      if (record.to_bank_tx_id) {
        updateBankTransaction(record.to_bank_tx_id, { assigned_purpose: purpose });
      }
    } else if (record.bank_tx_id) {
      const purposeMap: Record<Exclude<TreasuryMovementType, 'transfer'>, string> = {
        loan_given: `قرض پرداخت‌شده به: ${record.counterparty_name}`,
        loan_repaid: `بازپرداخت قرض از: ${record.counterparty_name}`,
        loan_received: `قرض دریافت‌شده از: ${record.counterparty_name}`,
        loan_debt_repaid: `تسویه بدهی قرض به: ${record.counterparty_name}`,
      };
      updateBankTransaction(record.bank_tx_id, {
        assigned_purpose: purposeMap[formType],
      });
    }

    const next = [record, ...items];
    setModalOpen(false);
    await persistList(next, `${TYPE_META[formType].label} با موفقیت ثبت شد.`);
  };

  const handleDelete = async (item: TreasuryMovement) => {
    const next = items.filter((x) => x.id !== item.id);
    await persistList(next, 'مورد انتخابی حذف شد.');
  };

  // Candidate bank rows for linking inside modal
  const candidateAmount = parseAmountInput(formAmount);
  const matchingWithdrawals = useMemo<BankTransaction[]>(() => {
    if (!modalOpen || candidateAmount <= 0) return [];
    return bankTransactions
      .filter(
        (b) =>
          !b.reconciled &&
          b.direction === 'withdrawal' &&
          Math.abs(Number(b.amount || 0) - candidateAmount) <= 10
      )
      .slice(0, 8);
  }, [modalOpen, bankTransactions, candidateAmount]);

  const matchingDeposits = useMemo<BankTransaction[]>(() => {
    if (!modalOpen || candidateAmount <= 0) return [];
    return bankTransactions
      .filter(
        (b) =>
          !b.reconciled &&
          (b.direction === 'deposit' || b.direction === 'pos_sale') &&
          Math.abs(Number(b.amount || 0) - candidateAmount) <= 10
      )
      .slice(0, 8);
  }, [modalOpen, bankTransactions, candidateAmount]);

  // Computed metrics & views
  const transfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((i) => i.type === 'transfer')
      .filter((i) => {
        if (!q) return true;
        return `${i.from_bank_account_name || ''} ${i.to_bank_account_name || ''} ${i.tracking_code || ''} ${i.note || ''}`
          .toLowerCase()
          .includes(q);
      });
  }, [items, searchQuery]);

  const loanSummaryByPerson = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        phone: string;
        given: number;
        repaid: number;
        received: number;
        debtRepaid: number;
        movements: TreasuryMovement[];
      }
    >();

    for (const item of items) {
      if (item.type === 'transfer') continue;
      const key = (item.counterparty_name || 'نامشخص').trim();
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          name: key,
          phone: item.counterparty_phone || '',
          given: 0,
          repaid: 0,
          received: 0,
          debtRepaid: 0,
          movements: [],
        };
        map.set(key, bucket);
      }
      if (!bucket.phone && item.counterparty_phone) bucket.phone = item.counterparty_phone;
      if (item.type === 'loan_given') bucket.given += item.amount;
      if (item.type === 'loan_repaid') bucket.repaid += item.amount;
      if (item.type === 'loan_received') bucket.received += item.amount;
      if (item.type === 'loan_debt_repaid') bucket.debtRepaid += item.amount;
      bucket.movements.push(item);
    }

    const q = searchQuery.trim().toLowerCase();
    return Array.from(map.values())
      .map((b) => ({
        ...b,
        receivableBalance: b.given - b.repaid, // طلب ما (مثبت یعنی هنوز بدهکار به ماست)
        payableBalance: b.received - b.debtRepaid, // بدهی ما (مثبت یعنی هنوز باید پس بدهیم)
      }))
      .filter((b) => {
        if (q && !`${b.name} ${b.phone} ${b.movements.map((m) => m.note || '').join(' ')}`.toLowerCase().includes(q)) {
          return false;
        }
        if (loanFilter === 'open') return b.receivableBalance > 0 || b.payableBalance > 0;
        if (loanFilter === 'given') return b.given > 0 || b.repaid > 0;
        if (loanFilter === 'received') return b.received > 0 || b.debtRepaid > 0;
        return true;
      })
      .sort((a, b) => (b.receivableBalance + b.payableBalance) - (a.receivableBalance + a.payableBalance));
  }, [items, searchQuery, loanFilter]);

  const totals = useMemo(() => {
    let transferTotal = 0;
    let transferCount = 0;
    let givenTotal = 0;
    let repaidTotal = 0;
    let receivedTotal = 0;
    let debtRepaidTotal = 0;
    for (const i of items) {
      if (i.type === 'transfer') {
        transferTotal += i.amount;
        transferCount += 1;
      } else if (i.type === 'loan_given') givenTotal += i.amount;
      else if (i.type === 'loan_repaid') repaidTotal += i.amount;
      else if (i.type === 'loan_received') receivedTotal += i.amount;
      else if (i.type === 'loan_debt_repaid') debtRepaidTotal += i.amount;
    }
    return {
      transferTotal,
      transferCount,
      openReceivable: Math.max(0, givenTotal - repaidTotal),
      openPayable: Math.max(0, receivedTotal - debtRepaidTotal),
    };
  }, [items]);

  if (!isSenior) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: theme.pageBg }}>
        <Header title="انتقال بین بانکی و قرض" onBack={goBack} />
        <main className="max-w-lg mx-auto p-6 mt-10">
          <div className="bg-white rounded-3xl p-6 border border-rose-200 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
            <h2 className="text-base font-black text-gray-900">دسترسی ویژه مدیر ارشد</h2>
            <p className="text-xs text-gray-600 leading-6">
              ثبت و مدیریت انتقال‌های بین بانکی و قرض‌ها فقط برای مدیر ارشد مجموعه فعال است.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-14" style={{ backgroundColor: theme.pageBg }}>
      <Header title="انتقال بین بانکی و قرض‌ها" onBack={goBack} />

      <main className="max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4">
        {/* Quiet Accounting Notice */}
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-[#e5dde8] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs text-gray-600 leading-6">
            <strong className="text-[#341648]">تفکیک دقیق مالی:</strong> جابه‌جایی‌های بین حساب‌های بانکی مجموعه و قرض‌های پرداختی/دریافتی در اینجا ثبت می‌شوند و <strong className="text-[#62205f]">روی گزارش درآمد شهریه، هزینه‌های مدارس و سود و زیان تأثیر نمی‌گذارند.</strong>
          </div>
          <button
            type="button"
            onClick={() => void loadFromCloud()}
            className="shrink-0 self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-[11px] font-bold text-gray-700 whitespace-nowrap"
          >
            {syncState === 'synced' ? (
              <CloudCheck className="w-3.5 h-3.5 text-emerald-600" />
            ) : syncState === 'syncing' ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-700" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-amber-600" />
            )}
            <span>{syncMessage || 'به‌روزرسانی'}</span>
          </button>
        </div>

        {/* Summary Metrics Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl p-4 border border-[#e5dde8]">
            <div className="flex items-center gap-2 text-xs text-gray-500 font-semibold">
              <ArrowLeftRight className="w-4 h-4 text-indigo-600" />
              <span>انتقال‌های بین بانکی</span>
            </div>
            <div className="mt-2 text-lg font-black text-gray-900 tabular-nums">
              {formatRial(totals.transferTotal)} <span className="text-xs font-bold text-gray-500">ریال</span>
            </div>
            <div className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
              {toPersianDigits(totals.transferCount)} انتقال ثبت‌شده
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-[#e5dde8]">
            <div className="flex items-center gap-2 text-xs text-gray-500 font-semibold">
              <ArrowUpRight className="w-4 h-4 text-amber-600" />
              <span>مانده طلب (قرض دادیم)</span>
            </div>
            <div className="mt-2 text-lg font-black text-amber-800 tabular-nums">
              {formatRial(totals.openReceivable)} <span className="text-xs font-bold text-gray-500">ریال</span>
            </div>
            <div className="text-[11px] text-gray-400 mt-0.5">
              {totals.openReceivable > 0 ? toTomanHint(totals.openReceivable) : 'همه طلب‌ها تسویه شده‌اند'}
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-[#e5dde8]">
            <div className="flex items-center gap-2 text-xs text-gray-500 font-semibold">
              <ArrowDownLeft className="w-4 h-4 text-rose-600" />
              <span>مانده بدهی (قرض گرفتیم)</span>
            </div>
            <div className="mt-2 text-lg font-black text-rose-800 tabular-nums">
              {formatRial(totals.openPayable)} <span className="text-xs font-bold text-gray-500">ریال</span>
            </div>
            <div className="text-[11px] text-gray-400 mt-0.5">
              {totals.openPayable > 0 ? toTomanHint(totals.openPayable) : 'بدهی بازی ثبت نشده است'}
            </div>
          </div>
        </div>

        {/* Notice */}
        {notice && (
          <div
            className={`p-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : notice.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="p-1 opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary Tab Switcher + Action Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white border border-[#e5dde8] sm:w-80">
            <button
              type="button"
              onClick={() => setTab('transfer')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'transfer'
                  ? 'text-white shadow-xs'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
              style={tab === 'transfer' ? { backgroundColor: accentColor } : undefined}
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>انتقال بین بانکی</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('loan')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'loan'
                  ? 'text-white shadow-xs'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
              style={tab === 'loan' ? { backgroundColor: accentColor } : undefined}
            >
              <HandCoins className="w-4 h-4" />
              <span>قرض و امانت</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'transfer' ? (
              <button
                type="button"
                onClick={() => openNewModal('transfer')}
                className="px-4 py-2.5 rounded-xl text-white font-bold text-xs flex items-center gap-1.5 shadow-xs hover:brightness-110"
                style={{ backgroundColor: accentColor }}
              >
                <Plus className="w-4 h-4" />
                <span>ثبت انتقال بین بانکی</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openNewModal('loan_given')}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>ثبت قرض پرداختی</span>
                </button>
                <button
                  type="button"
                  onClick={() => openNewModal('loan_received')}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>ثبت قرض دریافتی</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <PersianSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={
                tab === 'transfer'
                  ? 'جستجو در نام حساب، کد پیگیری یا توضیحات...'
                  : 'جستجو در نام طرف حساب، تلفن یا توضیحات...'
              }
            />
          </div>
          {tab === 'loan' && (
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-[#e5dde8] text-[11px] font-bold">
              {(
                [
                  { id: 'all', label: 'همه' },
                  { id: 'open', label: 'تسویه‌نشده' },
                  { id: 'given', label: 'طلب ما' },
                  { id: 'received', label: 'بدهی ما' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLoanFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg whitespace-nowrap ${
                    loanFilter === f.id ? 'bg-[#f4ecf7] text-[#341648]' : 'text-gray-500 hover:bg-gray-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* TAB 1: TRANSFERS */}
        {tab === 'transfer' && (
          <div className="bg-white rounded-3xl border border-[#e5dde8] overflow-hidden">
            {transfers.length === 0 ? (
              <div className="p-10 text-center text-gray-400 space-y-2">
                <Landmark className="w-10 h-10 mx-auto text-gray-300" />
                <p className="text-sm font-bold text-gray-600">هنوز انتقال بین بانکی ثبت نشده است.</p>
                <p className="text-xs">
                  با ثبت انتقال‌های بین حساب‌های خود مجموعه، دیگر در مغایرت‌گیری بانک با هزینه یا شهریه اشتباه گرفته نمی‌شوند.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {transfers.map((tr) => (
                  <div
                    key={tr.id}
                    className="p-4 hover:bg-[#fcfaff] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold px-2 py-0.5 rounded-md border bg-indigo-50 text-indigo-800 border-indigo-200">
                          انتقال بین بانکی
                        </span>
                        <span className="font-bold text-[#341648] truncate">
                          از «{tr.from_bank_account_name || 'نامشخص'}»
                        </span>
                        <span className="text-gray-400">←</span>
                        <span className="font-bold text-[#341648] truncate">
                          به «{tr.to_bank_account_name || 'نامشخص'}»
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 tabular-nums">
                        <span>
                          مبلغ: <strong className="text-indigo-900 font-black">{formatRial(tr.amount)} ریال</strong>
                        </span>
                        <span>تاریخ: {jalaliFromGregorian(tr.date)}</span>
                        {tr.tracking_code && <span>پیگیری: <strong className="font-mono">{tr.tracking_code}</strong></span>}
                        {(tr.from_bank_tx_id || tr.to_bank_tx_id) && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                            <Link2 className="w-3.5 h-3.5" />
                            متصل به صورتحساب بانک
                          </span>
                        )}
                      </div>
                      {tr.note && <p className="text-xs text-gray-500">{tr.note}</p>}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(tr)}
                      className="self-end sm:self-center p-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 shrink-0"
                      title="حذف انتقال"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LOANS */}
        {tab === 'loan' && (
          <div className="space-y-3">
            {loanSummaryByPerson.length === 0 ? (
              <div className="bg-white rounded-3xl border border-[#e5dde8] p-10 text-center text-gray-400 space-y-2">
                <HandCoins className="w-10 h-10 mx-auto text-gray-300" />
                <p className="text-sm font-bold text-gray-600">رکورد قرض یا امانتی ثبت نشده است.</p>
                <p className="text-xs">
                  قرض‌های پرداختی به افراد و بازپرداخت آن‌ها را اینجا ثبت کنید تا مانده طلب و بدهی همیشه شفاف باشد.
                </p>
              </div>
            ) : (
              loanSummaryByPerson.map((person) => {
                const isSettled = person.receivableBalance <= 0 && person.payableBalance <= 0;
                return (
                  <div
                    key={person.name}
                    className="bg-white rounded-3xl border border-[#e5dde8] overflow-hidden"
                  >
                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 bg-[#fcfaff]">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-black text-[#341648]">{person.name}</h3>
                          {person.phone && (
                            <span className="text-[11px] font-mono text-gray-500" dir="ltr">
                              {person.phone}
                            </span>
                          )}
                          {isSettled ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              تسویه‌شده
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                          {person.receivableBalance > 0 && (
                            <span className="text-amber-800 font-bold">
                              مانده طلب ما: {formatRial(person.receivableBalance)} ریال
                            </span>
                          )}
                          {person.payableBalance > 0 && (
                            <span className="text-rose-800 font-bold">
                              مانده بدهی ما: {formatRial(person.payableBalance)} ریال
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {person.receivableBalance > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              openNewModal('loan_repaid', {
                                counterparty: person.name,
                                phone: person.phone,
                                amount: person.receivableBalance,
                              })
                            }
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                          >
                            ثبت بازپرداخت طلب
                          </button>
                        )}
                        {person.payableBalance > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              openNewModal('loan_debt_repaid', {
                                counterparty: person.name,
                                phone: person.phone,
                                amount: person.payableBalance,
                              })
                            }
                            className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
                          >
                            ثبت تسویه بدهی
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-gray-100">
                      {person.movements.map((mv) => {
                        const meta = TYPE_META[mv.type];
                        return (
                          <div
                            key={mv.id}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.badgeClass}`}>
                                  {meta.label}
                                </span>
                                <span className="font-black text-gray-900 tabular-nums">
                                  {formatRial(mv.amount)} ریال
                                </span>
                                <span className="text-gray-400">·</span>
                                <span className="text-gray-600 tabular-nums">{jalaliFromGregorian(mv.date)}</span>
                                {mv.bank_account_name && (
                                  <>
                                    <span className="text-gray-400">·</span>
                                    <span className="text-gray-500">{mv.bank_account_name}</span>
                                  </>
                                )}
                                {mv.tracking_code && (
                                  <span className="font-mono text-gray-500">پیگیری: {mv.tracking_code}</span>
                                )}
                                {mv.bank_tx_id && (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                    <Link2 className="w-3 h-3" />
                                    متصل به بانک
                                  </span>
                                )}
                              </div>
                              {(mv.note || mv.due_date) && (
                                <div className="text-[11px] text-gray-500 flex flex-wrap gap-2">
                                  {mv.note && <span>{mv.note}</span>}
                                  {mv.due_date && (
                                    <span className="text-amber-700 font-semibold">
                                      سررسید: {jalaliFromGregorian(mv.due_date)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleDelete(mv)}
                              className="self-end sm:self-center p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              title="حذف رکورد"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Modal: Create Transfer / Loan / Repayment */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl border border-[#e5dde8]"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-4 text-white flex items-center justify-between shrink-0"
              style={{ backgroundColor: accentColor }}
            >
              <div>
                <h3 className="text-base font-black">{TYPE_META[formType].label}</h3>
                <p className="text-[11px] opacity-85 mt-0.5">بدون تأثیر روی درآمد شهریه و هزینه‌های مدارس</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="overflow-y-auto p-5 space-y-3.5 text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Type selector */}
              <div>
                <label className="block font-bold text-[#341648] mb-1">نوع عملیات</label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as TreasuryMovementType)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-bold"
                >
                  <option value="transfer">انتقال بین بانکی (بین حساب‌های مجموعه)</option>
                  <option value="loan_given">قرض پرداخت‌شده به شخص (طلب ما)</option>
                  <option value="loan_repaid">بازپرداخت قرض دریافت‌شده (کاهش طلب ما)</option>
                  <option value="loan_received">قرض دریافت‌شده از شخص (بدهی ما)</option>
                  <option value="loan_debt_repaid">تسویه قرض دریافتی (کاهش بدهی ما)</option>
                </select>
              </div>

              {formType === 'transfer' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-[#341648] mb-1">از حساب بانکی (مبدأ)</label>
                    <select
                      value={formFromAccId}
                      onChange={(e) => setFormFromAccId(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-semibold"
                    >
                      <option value={0}>انتخاب حساب...</option>
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-[#341648] mb-1">به حساب بانکی (مقصد)</label>
                    <select
                      value={formToAccId}
                      onChange={(e) => setFormToAccId(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-semibold"
                    >
                      <option value={0}>انتخاب حساب...</option>
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-[#341648] mb-1">
                        نام شخص / طرف حساب <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formCounterparty}
                        onChange={(e) => setFormCounterparty(e.target.value)}
                        placeholder="مثال: آقای احمدی"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-[#341648] mb-1">شماره تماس (اختیاری)</label>
                      <input
                        type="tel"
                        value={formPhone}
                        onChange={(e) => setFormPhone(e.target.value)}
                        placeholder="0913..."
                        dir="ltr"
                        className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold text-[#341648] mb-1">حساب بانکی مرتبط</label>
                    <select
                      value={formAccId}
                      onChange={(e) => setFormAccId(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-semibold"
                    >
                      <option value={0}>نقدی / خارج از لیست حساب‌ها</option>
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#341648] mb-1">
                    مبلغ (ریال) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={formAmount}
                    onChange={(e) => setFormAmount(formatMoneyInput(e.target.value))}
                    placeholder="مثال: 50,000,000"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-mono font-bold text-sm"
                  />
                  {candidateAmount > 0 && (
                    <div className="text-[10.5px] text-purple-800 font-semibold mt-1">
                      معادل {toTomanHint(candidateAmount)}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-[#341648] mb-1">تاریخ</label>
                  <JalaliDatePicker value={formDate} onChange={setFormDate} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-[#341648] mb-1">شماره پیگیری (اختیاری)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formTracking}
                    onChange={(e) => setFormTracking(e.target.value)}
                    placeholder="کد ارجاع یا پیگیری"
                    className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd] font-mono"
                  />
                </div>
                {(formType === 'loan_given' || formType === 'loan_received') && (
                  <div>
                    <label className="block font-bold text-[#341648] mb-1">سررسید بازپرداخت (اختیاری)</label>
                    <JalaliDatePicker value={formDueDate} onChange={setFormDueDate} />
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-[#341648] mb-1">توضیحات</label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="مثال: جابه‌جایی جهت پرداخت قبوض یا امانت موقت"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#e5dde8] bg-[#fcfafd]"
                />
              </div>

              {/* Smart Bank Row Linking */}
              {candidateAmount > 0 && formType === 'transfer' && (matchingWithdrawals.length > 0 || matchingDeposits.length > 0) && (
                <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                  <div className="font-bold text-indigo-900 flex items-center gap-1.5">
                    <Link2 className="w-4 h-4" />
                    <span>پیوند خودکار با ردیف‌های صورتحساب بانک (اختیاری)</span>
                  </div>
                  {matchingWithdrawals.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-indigo-800 mb-1">ردیف برداشت مبدأ:</label>
                      <select
                        value={formFromBankTxId}
                        onChange={(e) => setFormFromBankTxId(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg border border-indigo-200 bg-white text-[11px]"
                      >
                        <option value={0}>بدون پیوند</option>
                        {matchingWithdrawals.map((b) => (
                          <option key={b.id} value={b.id}>
                            {jalaliFromGregorian(b.date)} · {b.bank_account} · {b.tracking_code || b.description?.slice(0, 30)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {matchingDeposits.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-indigo-800 mb-1">ردیف واریز مقصد:</label>
                      <select
                        value={formToBankTxId}
                        onChange={(e) => setFormToBankTxId(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg border border-indigo-200 bg-white text-[11px]"
                      >
                        <option value={0}>بدون پیوند</option>
                        {matchingDeposits.map((b) => (
                          <option key={b.id} value={b.id}>
                            {jalaliFromGregorian(b.date)} · {b.bank_account} · {b.tracking_code || b.description?.slice(0, 30)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {candidateAmount > 0 && formType !== 'transfer' && (
                (() => {
                  const isOut = formType === 'loan_given' || formType === 'loan_debt_repaid';
                  const list = isOut ? matchingWithdrawals : matchingDeposits;
                  if (!list.length) return null;
                  return (
                    <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                      <label className="font-bold text-amber-900 flex items-center gap-1.5">
                        <Link2 className="w-4 h-4" />
                        <span>پیوند به ردیف هم‌مبلغ در صورتحساب بانک</span>
                      </label>
                      <select
                        value={formBankTxId}
                        onChange={(e) => setFormBankTxId(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg border border-amber-200 bg-white text-[11px]"
                      >
                        <option value={0}>بدون پیوند</option>
                        {list.map((b) => (
                          <option key={b.id} value={b.id}>
                            {jalaliFromGregorian(b.date)} · {b.bank_account} · {b.tracking_code || b.description?.slice(0, 32)}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })()
              )}

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 py-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-3 rounded-xl text-white font-bold shadow-xs hover:brightness-110 disabled:opacity-60"
                  style={{ backgroundColor: accentColor }}
                >
                  {saving ? 'در حال ثبت...' : 'ذخیره اطلاعات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
