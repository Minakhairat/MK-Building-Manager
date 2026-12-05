import React, { useEffect, useState } from 'react';
import { INITIAL_BUILDINGS } from './data/mockBuildings';
import type {
  AllocationMethod,
  BankOverdraftPolicy,
  BuildingData,
  BuildingMembership,
  ChargeItem,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  Invitation,
  MaintenanceTicket,
  Person,
  ScreenId,
  Unit,
} from './types';
import {
  addUnitToBuilding,
  applyAssessmentRun,
  approvePaymentSubmission,
  approvePendingExpense,
  deleteBudgetLine,
  postIncomeExpenseEntry,
  rejectPendingExpense,
  reverseIncomeExpenseEntry,
  reverseReceipt,
  saveCustomAllocationDraft,
  updateAutoApplyAdvanceCredits,
  updateBankOverdraftPolicy,
  updateExpenseApprovalPolicy,
  updateUnitInBuilding,
  upsertBudgetLine,
} from './utils/accountingEngine';
import { getTodayIsoDate } from './utils/calculations';
import { Layout } from './components/Layout';
import {
  BuildingInfoScreen,
  BuildingSwitcherScreen,
} from './screens/EntryAndBuildingsScreens';
import { AuthEntryScreen } from './screens/AuthEntryScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { OwnersScreen, UnitsScreen } from './screens/UnitsAndOwnersScreens';
import {
  FinancialAccountsScreen,
  OwnerStatementScreen,
  UnitStatementScreen,
} from './screens/FinancialAccountsAndStatementsScreens';
import {
  AssessmentsScreen,
  IncomeExpensesScreen,
  PaymentsScreen,
} from './screens/AssessmentsAndTransactionsScreens';
import {
  InvitationsQrScreen,
  MaintenanceScreen,
  MeetingsVotingScreen,
  ReportsCenterScreen,
  SettingsMembershipScreen,
  SuppliersInventoryScreen,
} from './screens/OperationsAndGovernanceScreens';
import { ResidentHomeScreen } from './screens/ResidentHomeScreen';
import {
  BuildingOnboardingWizardScreen,
  JoinBuildingScreen,
} from './screens/OnboardingAndJoinScreens';
import { resolveHubConfig } from './config/hubConfig';
import {
  getHubPlatformIdToken,
  signOutHub,
  subscribeHubAuth,
  type HubUserProfile,
} from './services/hubAuthService';
import {
  getHubBuildingDetails,
  listUserHubBuildings,
  type HubBuildingLink,
} from './services/hubDirectoryService';
import {
  connectToSovereignTenant,
  disconnectAllSovereignTenants,
} from './services/tenantFirebaseClient';
import {
  callLiveTenantFunction,
  createIdempotencyKey,
  liveCreateMaintenanceTicket,
  liveSubmitPaymentProof,
  subscribeLiveTenantBuilding,
} from './services/tenantLiveRepository';
import {
  persistSparkBuildingChanges,
  sparkCreateInvite,
  sparkCreateTicket,
  sparkSubmitPaymentProof,
  sparkUpdateMember,
  sparkUpdateSubmissionStatus,
  sparkUpdateTicketStatus,
  subscribeSparkWorkspace,
  type LedgerSectionId,
} from './services/sparkWorkspaceService';

export interface ActionOutcome {
  ok: boolean;
  code?: string;
  error?: string;
}

export const App: React.FC = () => {
  const [buildings, setBuildings] = useState<BuildingData[]>(INITIAL_BUILDINGS);
  const [activeBuildingId, setActiveBuildingId] = useState<string>(
    INITIAL_BUILDINGS[0].id
  );
  const [activeRole, setActiveRole] = useState<DemoRole>('رئيس اتحاد الملاك');
  const [activeScreen, setActiveScreen] = useState<ScreenId>('login');
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(
    INITIAL_BUILDINGS[0].people[0].id
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    INITIAL_BUILDINGS[0].units[0].id
  );
  const [pendingJoinCode, setPendingJoinCode] = useState<string>('');
  const [pendingJoinBuildingId, setPendingJoinBuildingId] = useState<string>('');

  // Live Mode state (supports Free Spark Live Workspaces AND Sovereign Blaze Independent Projects)
  const [hubConfigured, setHubConfigured] = useState<boolean>(false);
  const [hubUser, setHubUser] = useState<HubUserProfile | null>(null);
  const [hubBuildings, setHubBuildings] = useState<HubBuildingLink[]>([]);
  const [isLiveMode, setIsLiveMode] = useState<boolean>(false);
  const [liveModeKind, setLiveModeKind] = useState<'none' | 'spark-live' | 'sovereign-blaze'>('none');
  const [liveBuilding, setLiveBuilding] = useState<BuildingData | null>(null);
  const [liveConnecting, setLiveConnecting] = useState<boolean>(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [revocationNotice, setRevocationNotice] = useState<string | null>(null);
  const sparkUnsubRef = React.useRef<(() => void) | null>(null);

  useEffect(() => {
    let active = true;
    void resolveHubConfig().then((cfg) => {
      if (active) setHubConfigured(Boolean(cfg));
    });
    const unsubAuth = subscribeHubAuth((u) => {
      setHubUser(u);
      if (u) {
        void listUserHubBuildings(u.uid)
          .then((links) => {
            if (active) setHubBuildings(links);
          })
          .catch(() => {
            if (active) setHubBuildings([]);
          });
      } else {
        setHubBuildings([]);
        setIsLiveMode(false);
        setLiveModeKind('none');
        setLiveBuilding(null);
        sparkUnsubRef.current?.();
        sparkUnsubRef.current = null;
        void disconnectAllSovereignTenants();
      }
    });
    return () => {
      active = false;
      unsubAuth();
      sparkUnsubRef.current?.();
      sparkUnsubRef.current = null;
    };
  }, []);

  // Cleanly handle /join?b=...&c=... links and strip sensitive query codes from browser URL immediately
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('c')?.trim();
    const bId = params.get('b')?.trim();
    if (window.location.pathname.includes('/join') || code) {
      if (code) setPendingJoinCode(code);
      if (bId) {
        setPendingJoinBuildingId(bId);
        if (buildings.some((b) => b.id === bId)) {
          setActiveBuildingId(bId);
        }
      }
      setActiveScreen('join-building');
      try {
        window.history.replaceState({}, document.title, '/');
      } catch {
        // Ignore in restricted iframe histories
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshHubBuildings = async () => {
    if (!hubUser) return;
    try {
      const links = await listUserHubBuildings(hubUser.uid);
      setHubBuildings(links);
    } catch {
      // Ignore transient refresh failure
    }
  };

  const handleOpenLiveBuilding = async (link: HubBuildingLink) => {
    setLiveError(null);
    setLiveConnecting(true);
    sparkUnsubRef.current?.();
    sparkUnsubRef.current = null;

    try {
      // Path A: Free Spark Live Workspace (zero Cloud Functions / zero billing card)
      if (link.mode === 'spark-live') {
        if (!hubUser) {
          setLiveError('يجب تسجيل الدخول بحساب جوجل أولًا.');
          return;
        }
        let routedOnce = false;
        const unsub = await subscribeSparkWorkspace(link.buildingId, hubUser.uid, {
          onBuildingUpdate: (bldgData, mappedRole) => {
            setLiveBuilding(bldgData);
            setActiveRole(mappedRole);
            if (bldgData.units[0] && !bldgData.units.some((u) => u.id === selectedUnitId)) {
              setSelectedUnitId(bldgData.units[0].id);
            }
            if (bldgData.people[0] && !bldgData.people.some((p) => p.id === selectedOwnerId)) {
              setSelectedOwnerId(bldgData.people[0].id);
            }
            if (!routedOnce) {
              routedOnce = true;
              setIsLiveMode(true);
              setLiveModeKind('spark-live');
              setActiveScreen(
                mappedRole === 'مالك وحدة' || mappedRole === 'مستأجر'
                  ? 'resident-home'
                  : 'dashboard'
              );
            }
          },
          onRevoked: (reason) => {
            setIsLiveMode(false);
            setLiveModeKind('none');
            setLiveBuilding(null);
            setActiveScreen('login');
            setRevocationNotice(reason);
          },
          onError: (msg) => setLiveError(msg),
        });
        sparkUnsubRef.current = unsub;
        return;
      }

      // Path B: Independent Sovereign Blaze Project per building
      const details = await getHubBuildingDetails(link.buildingId);
      if (!details?.publicConfig) {
        setLiveError('إعدادات ربط العمارة غير مكتملة بعد.');
        return;
      }
      const platformToken = await getHubPlatformIdToken(false);
      const client = await connectToSovereignTenant({
        buildingId: details.buildingId,
        publicConfig: details.publicConfig,
        hubPlatformIdToken: platformToken,
        onRevoked: () => {
          setIsLiveMode(false);
          setLiveModeKind('none');
          setLiveBuilding(null);
          setActiveScreen('login');
          setRevocationNotice(
            'تم إيقاف عضويتك في هذه العمارة وتم مسح بيانات الجلسة من الذاكرة وإنهاء الاتصال فورًا.'
          );
        },
      });

      let routedOnce = false;
      await subscribeLiveTenantBuilding({
        client,
        fallbackName: details.buildingName,
        onUpdate: (bldgData, mappedRole) => {
          setLiveBuilding(bldgData);
          setActiveRole(mappedRole);
          if (bldgData.units[0] && !selectedUnitId) {
            setSelectedUnitId(bldgData.units[0].id);
          }
          if (!routedOnce) {
            routedOnce = true;
            setIsLiveMode(true);
            setLiveModeKind('sovereign-blaze');
            setActiveScreen(
              mappedRole === 'مالك وحدة' || mappedRole === 'مستأجر'
                ? 'resident-home'
                : 'dashboard'
            );
          }
        },
      });
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'تعذر الاتصال الآمن بقاعدة بيانات العمارة.');
    } finally {
      setLiveConnecting(false);
    }
  };

  const handleSignOutLive = async () => {
    sparkUnsubRef.current?.();
    sparkUnsubRef.current = null;
    await disconnectAllSovereignTenants();
    await signOutHub();
    setIsLiveMode(false);
    setLiveModeKind('none');
    setLiveBuilding(null);
    setActiveScreen('login');
  };

  const activeBuilding =
    (isLiveMode && liveBuilding) ||
    buildings.find((b) => b.id === activeBuildingId) ||
    buildings[0];

  const isSovereignLive = isLiveMode && liveModeKind === 'sovereign-blaze' && Boolean(liveBuilding);
  const isSparkLive = isLiveMode && liveModeKind === 'spark-live' && Boolean(liveBuilding);

  const updateActiveBuilding = (
    updater: (b: BuildingData) => BuildingData,
    sparkSections?: LedgerSectionId[],
    includeRootSettings = false
  ) => {
    if (isSparkLive && liveBuilding) {
      const next = updater(liveBuilding);
      setLiveBuilding(next);
      if (sparkSections && (sparkSections.length > 0 || includeRootSettings)) {
        void persistSparkBuildingChanges(next, sparkSections, includeRootSettings);
      }
      return;
    }
    setBuildings((prev) =>
      prev.map((b) => (b.id === activeBuilding.id ? updater(b) : b))
    );
  };

  const replaceActiveBuilding = (
    nextBuilding: BuildingData,
    sparkSections?: LedgerSectionId[],
    includeRootSettings = false
  ) => {
    if (isSparkLive) {
      setLiveBuilding(nextBuilding);
      if (sparkSections && (sparkSections.length > 0 || includeRootSettings)) {
        void persistSparkBuildingChanges(nextBuilding, sparkSections, includeRootSettings);
      }
      return;
    }
    setBuildings((prev) =>
      prev.map((b) => (b.id === nextBuilding.id ? nextBuilding : b))
    );
  };

  const handleSwitchBuilding = (id: string) => {
    setActiveBuildingId(id);
    const target = buildings.find((b) => b.id === id);
    if (target) {
      setSelectedOwnerId(target.people[0]?.id ?? '');
      setSelectedUnitId(target.units[0]?.id ?? '');
    }
  };

  const handleAddBuildingDemo = (payload: {
    name: string;
    city: string;
    district: string;
    address: string;
    associationName: string;
    totalFloors: number;
  }) => {
    const today = getTodayIsoDate();
    const period = today.slice(0, 7);
    const year = today.slice(0, 4);
    const newId = `bldg-demo-${Date.now()}`;
    const ownerId = `p-demo-${Date.now()}`;
    const unitId = `u-demo-${Date.now()}`;
    const newBuilding: BuildingData = {
      id: newId,
      name: payload.name,
      district: payload.district,
      city: payload.city,
      address: payload.address,
      associationName: payload.associationName,
      totalFloors: payload.totalFloors,
      builtYear: 2024,
      currency: 'EGP',
      defaultAllocationMethod: 'equal',
      receiptPrefix: `B${buildings.length + 1}`,
      receiptSeqPad: 4,
      receiptSequences: { [year]: 0 },
      overdraftPolicy: { cash: 'block', bank: 'block', reserve: 'block' },
      expenseApprovalPolicy: { enabled: true, dualControlThresholdMinor: 500000 },
      autoApplyAdvanceCredits: true,
      openingBalances: { cash: 5000, bank: 25000, reserve: 10000 },
      accountMeta: {
        cash: {
          label: 'الصندوق النقدي',
          subtitle: 'عهدة الإدارة اليومية',
          institution: 'خزينة العقار',
        },
        bank: {
          label: 'الحساب البنكي الجاري',
          subtitle: 'حساب التحصيل الرسمي',
          institution: 'حساب بنكي تجريبي',
        },
        reserve: {
          label: 'حساب الاحتياطي الرأسمالي',
          subtitle: 'صندوق الطوارئ والعمرات',
          institution: 'وديعة تجريبية',
        },
      },
      people: [
        {
          id: ownerId,
          name: 'م. أحمد سليمان (تجريبي)',
          role: 'مالك ومقيم',
          phone: '0100-111-2233',
          email: 'ahmed.demo@mk-teck.local',
          nationalIdMasked: '2850101•••••11',
        },
      ],
      units: [
        {
          id: unitId,
          code: '101',
          floor: 'الأول',
          type: 'سكني',
          areaSqm: 145,
          ownershipSharePct: 100,
          ownerId,
          status: 'مشغولة بالمالك',
          monthlyBaseDuesEgp: 1200,
        },
      ],
      charges: [
        {
          id: `ch-${Date.now()}`,
          unitId,
          period,
          title: 'اشتراك صيانة شهري',
          category: 'اشتراك شهري',
          method: 'equal',
          amountEgp: 1200,
          amountMinor: 120000,
          dueDate: today,
          createdAt: today,
        },
      ],
      assessmentRuns: [],
      assessmentDrafts: [],
      paymentSubmissions: [],
      receipts: [],
      paymentAllocations: [],
      incomeExpenses: [],
      budgetLines: [],
      auditLog: [],
      tickets: [],
      suppliers: [],
      inventory: [],
      meetings: [],
      invitations: [],
      memberships: [
        {
          id: `mem-${Date.now()}`,
          name: 'م. أحمد سليمان (تجريبي)',
          role: 'رئيس اتحاد الملاك',
          unitSummary: '101',
          status: 'نشط',
        },
      ],
    };
    setBuildings((prev) => [...prev, newBuilding]);
    setActiveBuildingId(newId);
    setSelectedOwnerId(ownerId);
    setSelectedUnitId(unitId);
  };

  const handleOpenOwnerStatement = (ownerId: string) => {
    setSelectedOwnerId(ownerId);
    setActiveScreen('owner-statement');
  };

  const handleOpenUnitStatement = (unitId: string) => {
    setSelectedUnitId(unitId);
    setActiveScreen('unit-statement');
  };

  const handleAddUnit = (unit: Omit<Unit, 'id'>): ActionOutcome => {
    const res = addUnitToBuilding(activeBuilding, unit);
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['units']);
    return { ok: true };
  };

  const handleUpdateUnit = (unit: Unit): ActionOutcome => {
    const res = updateUnitInBuilding(activeBuilding, unit);
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['units']);
    return { ok: true };
  };

  const handleAddPerson = (person: Omit<Person, 'id'>) => {
    updateActiveBuilding(
      (b) => ({
        ...b,
        people: [...b.people, { ...person, id: `p-${Date.now()}` }],
      }),
      ['people']
    );
  };

  const handleUpdatePerson = (person: Person) => {
    updateActiveBuilding(
      (b) => ({
        ...b,
        people: b.people.map((p) => (p.id === person.id ? person : p)),
      }),
      ['people']
    );
  };

  const handleCreateAssessmentRun = (payload: {
    assessmentRunId: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    method: AllocationMethod;
    totalAmountInput: number | string;
    customAmounts?: Record<string, number | string>;
    createdAt?: string;
    dueDate?: string;
  }): ActionOutcome => {
    if (isSovereignLive && liveBuilding) {
      const targetMinor = Math.round(Number(payload.totalAmountInput) * 100);
      if (!Number.isFinite(targetMinor) || targetMinor <= 0) {
        return { ok: false, error: 'أدخل مبلغًا صحيحًا أكبر من الصفر.' };
      }
      const methodMap: Record<AllocationMethod, 'equal' | 'area_sqm' | 'ownership_share' | 'custom_exact'> = {
        equal: 'equal',
        area: 'area_sqm',
        ownership: 'ownership_share',
        custom: 'custom_exact',
        actual: 'custom_exact',
      };
      const customMapMinor = payload.customAmounts
        ? Object.fromEntries(
            Object.entries(payload.customAmounts).map(([k, v]) => [k, Math.round(Number(v) * 100)])
          )
        : undefined;
      void callLiveTenantFunction(liveBuilding.id, 'applyAssessmentRun', {
        assessmentRunId: payload.assessmentRunId || createIdempotencyKey('asmt'),
        title: payload.title,
        billingPeriod: payload.period,
        dueDate: payload.dueDate || getTodayIsoDate(),
        liabilityClass: payload.category === 'تسوية خاصة' ? 'owner_only' : 'occupant_payable',
        allocationMethod: methodMap[payload.method],
        totalTargetMinor: targetMinor,
        customMapMinor,
      });
      return { ok: true };
    }
    const res = applyAssessmentRun(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['charges', 'payments', 'expenses']);
    return { ok: true };
  };

  const handleSaveCustomDraft = (payload: {
    draftId?: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    targetAmountInput: number | string;
    customAmounts: Record<string, number | string>;
  }): ActionOutcome => {
    const res = saveCustomAllocationDraft(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['charges']);
    return { ok: true };
  };

  const handleAddIncomeExpense = (payload: {
    type: ExpenseIncomeEntry['type'];
    category: string;
    description: string;
    amountInput: number | string;
    date?: string;
    accountId: FinancialAccountId;
    supplierName?: string;
    overdraftAuthorization?: {
      authorized: boolean;
      authorizedBy: DemoRole | string;
      reason: string;
    };
  }): ActionOutcome => {
    if (isSovereignLive && liveBuilding && payload.type === 'مصروف') {
      const amountMinor = Math.round(Number(payload.amountInput) * 100);
      if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
        return { ok: false, error: 'أدخل مبلغ مصروف صحيحًا أكبر من الصفر.' };
      }
      void callLiveTenantFunction(liveBuilding.id, 'postExpense', {
        category: payload.category,
        description: payload.description,
        amountMinor,
        paymentAccountId: payload.accountId,
        incurredDate: payload.date || getTodayIsoDate(),
        idempotencyKey: createIdempotencyKey('exp'),
        authorizeBankOverdraft: Boolean(payload.overdraftAuthorization?.authorized),
        overdraftReason: payload.overdraftAuthorization?.reason,
      });
      return { ok: true };
    }
    const res = postIncomeExpenseEntry(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses']);
    return { ok: true };
  };

  const handleReverseIncomeExpense = (payload: {
    originalEntryId: string;
    reason: string;
    date?: string;
    replacementAmountInput?: number | string;
    replacementDescription?: string;
  }): ActionOutcome => {
    const res = reverseIncomeExpenseEntry(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses']);
    return { ok: true };
  };

  const handleApproveSubmissionDemo = (submissionId: string): ActionOutcome => {
    if (isSovereignLive && liveBuilding) {
      void callLiveTenantFunction(liveBuilding.id, 'approvePaymentSubmission', {
        submissionId,
        idempotencyKey: createIdempotencyKey('pay_app'),
        postingDate: getTodayIsoDate(),
      });
      return { ok: true };
    }
    const res = approvePaymentSubmission(activeBuilding, {
      submissionId,
      issuedAt: getTodayIsoDate(),
      issuedBy: isSparkLive ? `${hubUser?.displayName ?? activeRole}` : `${activeRole} (تجريبي)`,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['payments', 'expenses'], true);
    if (isSparkLive && liveBuilding) {
      void sparkUpdateSubmissionStatus(liveBuilding.id, submissionId, 'معتمد');
    }
    return { ok: true };
  };

  const handleRejectSubmissionDemo = (submissionId: string, reason: string) => {
    if (isSparkLive && liveBuilding) {
      void sparkUpdateSubmissionStatus(liveBuilding.id, submissionId, 'مرفوض', reason);
      return;
    }
    updateActiveBuilding((b) => ({
      ...b,
      paymentSubmissions: b.paymentSubmissions.map((s) =>
        s.id === submissionId
          ? { ...s, status: 'مرفوض', rejectionReason: reason }
          : s
      ),
    }));
  };

  const handleSubmitResidentPaymentProof = (payload: {
    unitId: string;
    ownerId: string;
    amountEgp: number;
    method: 'تحويل بنكي' | 'إنستاباي' | 'نقدي للصندوق';
    referenceNumber: string;
    accountId: FinancialAccountId;
    notes?: string;
    proofFile?: File | null;
  }) => {
    const today = getTodayIsoDate();
    if (isSovereignLive && liveBuilding) {
      void liveSubmitPaymentProof({
        buildingId: liveBuilding.id,
        unitId: payload.unitId,
        amountEgp: payload.amountEgp,
        targetAccountId: payload.accountId === 'cash' ? 'cash' : 'bank',
        transferReference: payload.referenceNumber,
        transferDate: today,
        notes: payload.notes,
        proofFile: payload.proofFile,
      });
      return;
    }
    if (isSparkLive && liveBuilding) {
      void sparkSubmitPaymentProof({
        buildingId: liveBuilding.id,
        unitId: payload.unitId,
        ownerId: payload.ownerId,
        amountEgp: payload.amountEgp,
        method: payload.method,
        referenceNumber: payload.referenceNumber,
        accountId: payload.accountId,
        notes: payload.notes,
        proofFile: payload.proofFile,
      });
      return;
    }
    updateActiveBuilding((b) => ({
      ...b,
      paymentSubmissions: [
        {
          id: `sub-${Date.now()}`,
          unitId: payload.unitId,
          ownerId: payload.ownerId,
          period: today.slice(0, 7),
          amountEgp: payload.amountEgp,
          amountMinor: Math.round(payload.amountEgp * 100),
          method: payload.method,
          referenceNumber: payload.referenceNumber,
          submittedAt: today,
          status: 'قيد المراجعة',
          accountId: payload.accountId,
          notes: payload.notes,
        },
        ...b.paymentSubmissions,
      ],
    }));
  };

  const handleApprovePendingExpense = (entryId: string): ActionOutcome => {
    if (isSovereignLive && liveBuilding) {
      void callLiveTenantFunction(liveBuilding.id, 'approvePendingExpense', {
        expenseId: entryId,
        idempotencyKey: createIdempotencyKey('exp_app'),
      });
      return { ok: true };
    }
    const res = approvePendingExpense(activeBuilding, {
      entryId,
      approverRole: activeRole,
      approvedDate: getTodayIsoDate(),
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses']);
    return { ok: true };
  };

  const handleRejectPendingExpense = (
    entryId: string,
    reason: string
  ): ActionOutcome => {
    const res = rejectPendingExpense(activeBuilding, {
      entryId,
      approverRole: activeRole,
      reason,
      rejectedDate: getTodayIsoDate(),
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses']);
    return { ok: true };
  };

  const handleUpsertBudgetLine = (payload: {
    id?: string;
    fiscalYear: string;
    category: string;
    plannedAmountInput: number | string;
    notes?: string;
  }): ActionOutcome => {
    if (isSovereignLive && liveBuilding) {
      const plannedMinor = Math.round(Number(payload.plannedAmountInput) * 100);
      if (!Number.isFinite(plannedMinor) || plannedMinor < 0) {
        return { ok: false, error: 'أدخل مبلغ ميزانية صحيحًا.' };
      }
      void callLiveTenantFunction(liveBuilding.id, 'upsertBudgetLine', {
        fiscalYear: payload.fiscalYear,
        category: payload.category,
        plannedMinor,
      });
      return { ok: true };
    }
    const res = upsertBudgetLine(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses']);
    return { ok: true };
  };

  const handleDeleteBudgetLine = (budgetLineId: string): ActionOutcome => {
    const res = deleteBudgetLine(activeBuilding, {
      budgetLineId,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses']);
    return { ok: true };
  };

  const handleReverseReceipt = (payload: {
    receiptId: string;
    reason: string;
    date?: string;
  }): ActionOutcome => {
    if (isSovereignLive && liveBuilding) {
      void callLiveTenantFunction(liveBuilding.id, 'reversePayment', {
        paymentId: payload.receiptId,
        reason: payload.reason,
        postingDate: payload.date || getTodayIsoDate(),
        idempotencyKey: createIdempotencyKey('rev_pay'),
      });
      return { ok: true };
    }
    const res = reverseReceipt(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['payments', 'expenses']);
    return { ok: true };
  };

  const handleUpdateExpenseApprovalPolicy = (payload: {
    enabled: boolean;
    dualControlThresholdInput: number | string;
  }): ActionOutcome => {
    const res = updateExpenseApprovalPolicy(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses'], true);
    return { ok: true };
  };

  const handleChangeAutoApplyAdvanceCredits = (enabled: boolean) => {
    replaceActiveBuilding(
      updateAutoApplyAdvanceCredits(activeBuilding, enabled, activeRole),
      ['expenses'],
      true
    );
  };

  const handleAddTicket = (
    ticket: Omit<MaintenanceTicket, 'id' | 'ticketCode'>
  ) => {
    if (isSovereignLive && liveBuilding) {
      void liveCreateMaintenanceTicket({
        buildingId: liveBuilding.id,
        title: ticket.title,
        area: ticket.area,
        priority: ticket.priority,
        estimatedCostEgp: ticket.estimatedCostEgp,
        reportedBy: hubUser?.displayName ?? ticket.reportedBy,
      });
      return;
    }
    if (isSparkLive && liveBuilding) {
      void sparkCreateTicket({
        buildingId: liveBuilding.id,
        ticketCode: `MNT-${250 + liveBuilding.tickets.length}`,
        title: ticket.title,
        area: ticket.area,
        priority: ticket.priority,
        reportedBy: hubUser?.displayName ?? ticket.reportedBy,
        estimatedCostEgp: ticket.estimatedCostEgp,
      });
      return;
    }
    updateActiveBuilding((b) => ({
      ...b,
      tickets: [
        {
          ...ticket,
          id: `tk-${Date.now()}`,
          ticketCode: `MNT-${250 + b.tickets.length}`,
        },
        ...b.tickets,
      ],
    }));
  };

  const handleCycleTicketStatus = (ticketId: string) => {
    const nextMap: Record<
      MaintenanceTicket['status'],
      MaintenanceTicket['status']
    > = {
      مفتوحة: 'قيد التنفيذ',
      'قيد التنفيذ': 'مغلقة',
      مغلقة: 'مفتوحة',
    };
    if (isSparkLive && liveBuilding) {
      const current = liveBuilding.tickets.find((t) => t.id === ticketId);
      if (current) {
        void sparkUpdateTicketStatus(liveBuilding.id, ticketId, nextMap[current.status]);
      }
      return;
    }
    updateActiveBuilding((b) => ({
      ...b,
      tickets: b.tickets.map((t) =>
        t.id === ticketId ? { ...t, status: nextMap[t.status] } : t
      ),
    }));
  };

  const handleAdjustInventory = (itemId: string, delta: number) => {
    updateActiveBuilding(
      (b) => ({
        ...b,
        inventory: b.inventory.map((inv) =>
          inv.id === itemId
            ? { ...inv, quantity: Math.max(0, inv.quantity + delta) }
            : inv
        ),
      }),
      ['operations']
    );
  };

  const handleCastVote = (
    meetingId: string,
    vote: 'yes' | 'no' | 'abstain'
  ) => {
    updateActiveBuilding(
      (b) => ({
        ...b,
        meetings: b.meetings.map((m) => {
          if (m.id !== meetingId || m.userVote === vote) return m;
          let yes = m.votesYes;
          let no = m.votesNo;
          let abstain = m.votesAbstain;
          if (m.userVote === 'yes') yes -= 1;
          if (m.userVote === 'no') no -= 1;
          if (m.userVote === 'abstain') abstain -= 1;
          if (vote === 'yes') yes += 1;
          if (vote === 'no') no += 1;
          if (vote === 'abstain') abstain += 1;
          return {
            ...m,
            votesYes: yes,
            votesNo: no,
            votesAbstain: abstain,
            userVote: vote,
          };
        }),
      }),
      ['governance']
    );
  };

  const handleAddInvitation = (
    inv: Omit<Invitation, 'id' | 'code' | 'status'>
  ) => {
    if (isSovereignLive && liveBuilding) {
      const roleMap: Record<string, string> = {
        'رئيس اتحاد الملاك': 'association_president',
        'أمين الصندوق / المحاسب': 'treasurer',
        'مشرف / فني صيانة': 'maintenance_supervisor',
        'مالك شقة': 'owner',
        'مالك وحدة': 'owner',
        مستأجر: 'tenant',
        'ساكن / مستأجر': 'tenant',
      };
      const matchedUnit = liveBuilding.units.find(
        (u) => u.code === inv.unitCode || u.id === inv.unitCode
      );
      void callLiveTenantFunction(liveBuilding.id, 'createMemberInvite', {
        intendedRole: roleMap[inv.role] ?? 'owner',
        unitIds: matchedUnit ? [matchedUnit.id] : [],
        maxUses: 1,
        ttlHours: 72,
      });
      return;
    }
    if (isSparkLive && liveBuilding) {
      void sparkCreateInvite({
        buildingId: liveBuilding.id,
        buildingName: liveBuilding.name,
        role: inv.role,
        unitCode: inv.unitCode,
        expiresAt: inv.expiresAt,
        note: inv.inviteeName || '',
      });
      return;
    }
    const code = `MK-DEMO-${getTodayIsoDate().slice(0, 4)}-${Math.floor(1000 + Math.random() * 9000)}`;
    updateActiveBuilding((b) => ({
      ...b,
      invitations: [
        { ...inv, id: `invt-${Date.now()}`, code, status: 'نشطة' },
        ...b.invitations,
      ],
    }));
  };

  const handleChangeDefaultMethod = (method: AllocationMethod) => {
    updateActiveBuilding((b) => ({ ...b, defaultAllocationMethod: method }), [], true);
  };

  const handleChangeBankOverdraftPolicy = (policy: BankOverdraftPolicy) => {
    replaceActiveBuilding(
      updateBankOverdraftPolicy(activeBuilding, policy, activeRole),
      ['expenses'],
      true
    );
  };

  const handleToggleMemberStatus = (memberId: string) => {
    if (isSovereignLive && liveBuilding) {
      const target = liveBuilding.memberships.find((m) => m.id === memberId);
      if (target && target.status === 'نشط') {
        void callLiveTenantFunction(liveBuilding.id, 'revokeMemberAccess', {
          targetUid: memberId,
          reason: 'تم إيقاف العضوية بواسطة إدارة الاتحاد',
        });
      }
      return;
    }
    if (isSparkLive && liveBuilding) {
      const target = liveBuilding.memberships.find((m) => m.id === memberId);
      if (target) {
        void sparkUpdateMember({
          buildingId: liveBuilding.id,
          memberUid: memberId,
          status: target.status === 'نشط' ? 'revoked' : 'active',
        });
      }
      return;
    }
    updateActiveBuilding((b) => ({
      ...b,
      memberships: b.memberships.map((mem) =>
        mem.id === memberId
          ? { ...mem, status: mem.status === 'نشط' ? 'موقوف' : 'نشط' }
          : mem
      ),
    }));
  };

  const handleChangeMemberRole = (
    memberId: string,
    role: BuildingMembership['role']
  ) => {
    if (isSparkLive && liveBuilding) {
      void sparkUpdateMember({
        buildingId: liveBuilding.id,
        memberUid: memberId,
        role,
      });
      return;
    }
    updateActiveBuilding((b) => ({
      ...b,
      memberships: b.memberships.map((mem) =>
        mem.id === memberId ? { ...mem, role } : mem
      ),
    }));
  };

  if (activeScreen === 'login') {
    return (
      <AuthEntryScreen
        hubConfigured={hubConfigured}
        hubUser={hubUser}
        hubBuildings={hubBuildings}
        liveConnecting={liveConnecting}
        liveError={liveError}
        revocationNotice={revocationNotice}
        onDismissRevocation={() => setRevocationNotice(null)}
        onOpenLiveBuilding={(link) => void handleOpenLiveBuilding(link)}
        demoBuildings={buildings}
        activeDemoBuildingId={activeBuilding.id}
        activeRole={activeRole}
        onSelectDemoBuilding={handleSwitchBuilding}
        onSelectRole={setActiveRole}
        onEnterDemo={() => {
          setIsLiveMode(false);
          setActiveScreen(
            activeRole === 'مالك وحدة' || activeRole === 'مستأجر'
              ? 'resident-home'
              : 'dashboard'
          );
        }}
        onOpenWizard={() => setActiveScreen('onboarding-wizard')}
        onOpenJoin={() => setActiveScreen('join-building')}
      />
    );
  }

  return (
    <Layout
      activeScreen={activeScreen}
      onNavigate={setActiveScreen}
      activeBuilding={activeBuilding}
      activeRole={activeRole}
      isLiveMode={isLiveMode}
      hubUserName={hubUser?.displayName}
      onSignOutLive={() => void handleSignOutLive()}
    >
      {activeScreen === 'resident-home' && (
        <ResidentHomeScreen
          building={activeBuilding}
          activeRole={activeRole}
          selectedUnitId={selectedUnitId}
          onSelectUnit={setSelectedUnitId}
          onNavigate={setActiveScreen}
          onOpenUnitStatement={handleOpenUnitStatement}
          onOpenOwnerStatement={handleOpenOwnerStatement}
          onSubmitPaymentProof={handleSubmitResidentPaymentProof}
        />
      )}

      {activeScreen === 'onboarding-wizard' && (
        <BuildingOnboardingWizardScreen
          liveHubUser={hubUser}
          onCreateBuildingLocal={handleAddBuildingDemo}
          onLiveBuildingConfirmed={(createdLink) => {
            void refreshHubBuildings();
            if (createdLink) {
              void handleOpenLiveBuilding(createdLink);
            }
          }}
          onNavigate={setActiveScreen}
        />
      )}

      {activeScreen === 'join-building' && (
        <JoinBuildingScreen
          buildings={buildings}
          liveHubUser={hubUser}
          initialBuildingId={pendingJoinBuildingId}
          initialInviteCode={pendingJoinCode}
          onJoinSuccess={({ buildingId, role, unitCode, isLive, sparkLink }) => {
            if (isLive) {
              setPendingJoinCode('');
              setPendingJoinBuildingId('');
              void refreshHubBuildings();
              if (sparkLink) {
                void handleOpenLiveBuilding(sparkLink);
              } else {
                setActiveScreen('login');
              }
              return;
            }
            handleSwitchBuilding(buildingId);
            setActiveRole(role);
            const targetBldg = buildings.find((b) => b.id === buildingId);
            const targetUnit = targetBldg?.units.find((u) => u.code === unitCode);
            if (targetUnit) setSelectedUnitId(targetUnit.id);
            setPendingJoinCode('');
            setPendingJoinBuildingId('');
            setActiveScreen(
              role === 'مالك وحدة' || role === 'مستأجر' ? 'resident-home' : 'dashboard'
            );
          }}
          onNavigate={setActiveScreen}
        />
      )}

      {activeScreen === 'building-switcher' && (
        <BuildingSwitcherScreen
          buildings={buildings}
          activeBuildingId={activeBuilding.id}
          onSwitchBuilding={handleSwitchBuilding}
          onNavigate={setActiveScreen}
          onAddBuildingDemo={handleAddBuildingDemo}
        />
      )}

      {activeScreen === 'dashboard' && (
        <DashboardScreen
          building={activeBuilding}
          onNavigate={setActiveScreen}
          onOpenOwnerStatement={handleOpenOwnerStatement}
          onOpenUnitStatement={handleOpenUnitStatement}
        />
      )}

      {activeScreen === 'buildings' && (
        <BuildingInfoScreen
          building={activeBuilding}
          onUpdateBuildingInfo={(patch) =>
            updateActiveBuilding((b) => ({ ...b, ...patch }), [], true)
          }
        />
      )}

      {activeScreen === 'units' && (
        <UnitsScreen
          building={activeBuilding}
          onAddUnit={handleAddUnit}
          onUpdateUnit={handleUpdateUnit}
          onOpenUnitStatement={handleOpenUnitStatement}
          onOpenOwnerStatement={handleOpenOwnerStatement}
        />
      )}

      {activeScreen === 'owners' && (
        <OwnersScreen
          building={activeBuilding}
          onAddPerson={handleAddPerson}
          onUpdatePerson={handleUpdatePerson}
          onOpenOwnerStatement={handleOpenOwnerStatement}
          onOpenUnitStatement={handleOpenUnitStatement}
        />
      )}

      {activeScreen === 'accounts' && (
        <FinancialAccountsScreen building={activeBuilding} />
      )}

      {activeScreen === 'owner-statement' && (
        <OwnerStatementScreen
          building={activeBuilding}
          selectedOwnerId={selectedOwnerId}
          onSelectOwner={setSelectedOwnerId}
          onOpenUnitStatement={handleOpenUnitStatement}
        />
      )}

      {activeScreen === 'unit-statement' && (
        <UnitStatementScreen
          building={activeBuilding}
          selectedUnitId={selectedUnitId}
          onSelectUnit={setSelectedUnitId}
          onOpenOwnerStatement={handleOpenOwnerStatement}
        />
      )}

      {activeScreen === 'assessments' && (
        <AssessmentsScreen
          building={activeBuilding}
          onCreateAssessmentRun={handleCreateAssessmentRun}
          onSaveCustomDraft={handleSaveCustomDraft}
        />
      )}

      {activeScreen === 'income-expenses' && (
        <IncomeExpensesScreen
          building={activeBuilding}
          activeRole={activeRole}
          onAddEntry={handleAddIncomeExpense}
          onReverseEntry={handleReverseIncomeExpense}
          onApprovePendingExpense={handleApprovePendingExpense}
          onRejectPendingExpense={handleRejectPendingExpense}
          onUpsertBudgetLine={handleUpsertBudgetLine}
          onDeleteBudgetLine={handleDeleteBudgetLine}
        />
      )}

      {activeScreen === 'payments' && (
        <PaymentsScreen
          building={activeBuilding}
          onApproveSubmissionDemo={handleApproveSubmissionDemo}
          onRejectSubmissionDemo={handleRejectSubmissionDemo}
          onReverseReceipt={handleReverseReceipt}
        />
      )}

      {activeScreen === 'maintenance' && (
        <MaintenanceScreen
          building={activeBuilding}
          onAddTicket={handleAddTicket}
          onCycleTicketStatus={handleCycleTicketStatus}
        />
      )}

      {activeScreen === 'suppliers' && (
        <SuppliersInventoryScreen
          building={activeBuilding}
          onAdjustInventory={handleAdjustInventory}
        />
      )}

      {activeScreen === 'meetings' && (
        <MeetingsVotingScreen
          building={activeBuilding}
          onCastVote={handleCastVote}
        />
      )}

      {activeScreen === 'invitations' && (
        <InvitationsQrScreen
          building={activeBuilding}
          onAddInvitation={handleAddInvitation}
        />
      )}

      {activeScreen === 'reports' && (
        <ReportsCenterScreen building={activeBuilding} />
      )}

      {activeScreen === 'settings' && (
        <SettingsMembershipScreen
          building={activeBuilding}
          onChangeDefaultMethod={handleChangeDefaultMethod}
          onChangeBankOverdraftPolicy={handleChangeBankOverdraftPolicy}
          onUpdateExpenseApprovalPolicy={handleUpdateExpenseApprovalPolicy}
          onChangeAutoApplyAdvanceCredits={handleChangeAutoApplyAdvanceCredits}
          onToggleMemberStatus={handleToggleMemberStatus}
          onChangeMemberRole={handleChangeMemberRole}
        />
      )}
    </Layout>
  );
};

export default App;
