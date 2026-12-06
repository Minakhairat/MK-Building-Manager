import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { INITIAL_BUILDINGS } from './data/mockBuildings';
import type {
  AllocationMethod,
  BankOverdraftPolicy,
  BuildingData,
  BuildingMembership,
  ChargeItem,
  CurrencyCode,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  InventoryItem,
  Invitation,
  MaintenanceTicket,
  MeetingAgendaItem,
  Person,
  ScreenId,
  Supplier,
  Unit,
} from './types';
import {
  addUnitToBuilding,
  appendOversightRecord,
  applyAssessmentRun,
  approvePaymentSubmission,
  approvePendingExpense,
  createOversightRecord,
  deleteBudgetLine,
  postIncomeExpenseEntry,
  presidentDeleteCharge,
  presidentDeleteIncomeExpense,
  presidentDeletePaymentSubmission,
  presidentDeletePerson,
  presidentDeleteReceipt,
  presidentDeleteUnit,
  presidentEditCharge,
  presidentEditIncomeExpense,
  presidentUpdateAccount,
  rejectPendingExpense,
  reverseIncomeExpenseEntry,
  reverseReceipt,
  reviewOversightChange,
  saveCustomAllocationDraft,
  updateAutoApplyAdvanceCredits,
  updateBankOverdraftPolicy,
  updateExpenseApprovalPolicy,
  updateUnitInBuilding,
  upsertBudgetLine,
} from './utils/accountingEngine';
import { getTodayIsoDate, setActiveDisplayCurrency } from './utils/calculations';
import { Layout, isScreenAllowedForRole } from './components/Layout';
import { AuthEntryScreen } from './screens/AuthEntryScreen';
import { isHubConfiguredSync, resolveHubConfig } from './config/hubConfig';
import {
  getHubPlatformIdToken,
  signOutHub,
  subscribeHubAuth,
  type HubUserProfile,
} from './services/hubAuthService';
import { translateFirebaseError } from './services/hubFirestoreError';
import {
  getHubBuildingDetails,
  listUserHubBuildings,
  subscribeUserHubBuildings,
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
  clearRegisteredSovereignConfigs,
  getBuildingSovereignConfig,
  persistSparkBuildingChanges,
  registerBuildingSovereignConfig,
  sparkArchiveWorkspaceLink,
  sparkCreateInvite,
  sparkCreateTicket,
  sparkDeleteInvite,
  sparkDeleteSubmission,
  sparkDeleteTicket,
  sparkRenameWorkspace,
  sparkSubmitPaymentProof,
  sparkUpdateMember,
  sparkUpdateSubmissionStatus,
  sparkUpdateTicket,
  sparkUpdateTicketStatus,
  subscribeSparkWorkspace,
  type LedgerSectionId,
} from './services/sparkWorkspaceService';
import {
  disposeAllSovereignApps,
  encodeSovereignDeliveryCode,
  readInitialSovereignConfigResult,
  type SovereignDeliveryPayload,
} from './services/sovereignConfigService';

// E2: Lazy-load screens to keep initial bundle lean and fast on mobile
const BuildingInfoScreen = lazy(() =>
  import('./screens/EntryAndBuildingsScreens').then((m) => ({ default: m.BuildingInfoScreen }))
);
const BuildingSwitcherScreen = lazy(() =>
  import('./screens/EntryAndBuildingsScreens').then((m) => ({ default: m.BuildingSwitcherScreen }))
);
const DashboardScreen = lazy(() =>
  import('./screens/DashboardScreen').then((m) => ({ default: m.DashboardScreen }))
);
const OwnersScreen = lazy(() =>
  import('./screens/UnitsAndOwnersScreens').then((m) => ({ default: m.OwnersScreen }))
);
const UnitsScreen = lazy(() =>
  import('./screens/UnitsAndOwnersScreens').then((m) => ({ default: m.UnitsScreen }))
);
const FinancialAccountsScreen = lazy(() =>
  import('./screens/FinancialAccountsAndStatementsScreens').then((m) => ({
    default: m.FinancialAccountsScreen,
  }))
);
const OwnerStatementScreen = lazy(() =>
  import('./screens/FinancialAccountsAndStatementsScreens').then((m) => ({
    default: m.OwnerStatementScreen,
  }))
);
const UnitStatementScreen = lazy(() =>
  import('./screens/FinancialAccountsAndStatementsScreens').then((m) => ({
    default: m.UnitStatementScreen,
  }))
);
const AssessmentsScreen = lazy(() =>
  import('./screens/AssessmentsAndTransactionsScreens').then((m) => ({
    default: m.AssessmentsScreen,
  }))
);
const IncomeExpensesScreen = lazy(() =>
  import('./screens/AssessmentsAndTransactionsScreens').then((m) => ({
    default: m.IncomeExpensesScreen,
  }))
);
const PaymentsScreen = lazy(() =>
  import('./screens/AssessmentsAndTransactionsScreens').then((m) => ({
    default: m.PaymentsScreen,
  }))
);
const InvitationsQrScreen = lazy(() =>
  import('./screens/OperationsAndGovernanceScreens').then((m) => ({
    default: m.InvitationsQrScreen,
  }))
);
const MaintenanceScreen = lazy(() =>
  import('./screens/OperationsAndGovernanceScreens').then((m) => ({
    default: m.MaintenanceScreen,
  }))
);
const MeetingsVotingScreen = lazy(() =>
  import('./screens/OperationsAndGovernanceScreens').then((m) => ({
    default: m.MeetingsVotingScreen,
  }))
);
const ReportsCenterScreen = lazy(() =>
  import('./screens/OperationsAndGovernanceScreens').then((m) => ({
    default: m.ReportsCenterScreen,
  }))
);
const SettingsMembershipScreen = lazy(() =>
  import('./screens/OperationsAndGovernanceScreens').then((m) => ({
    default: m.SettingsMembershipScreen,
  }))
);
const SuppliersInventoryScreen = lazy(() =>
  import('./screens/OperationsAndGovernanceScreens').then((m) => ({
    default: m.SuppliersInventoryScreen,
  }))
);
const ResidentHomeScreen = lazy(() =>
  import('./screens/ResidentHomeScreen').then((m) => ({ default: m.ResidentHomeScreen }))
);
const BuildingOnboardingWizardScreen = lazy(() =>
  import('./screens/OnboardingAndJoinScreens').then((m) => ({
    default: m.BuildingOnboardingWizardScreen,
  }))
);
const JoinBuildingScreen = lazy(() =>
  import('./screens/OnboardingAndJoinScreens').then((m) => ({ default: m.JoinBuildingScreen }))
);

export interface ActionOutcome {
  ok: boolean;
  code?: string;
  error?: string;
  stage?: 'first_approved' | 'final_approved';
  message?: string;
}

const LAST_LIVE_BUILDING_KEY = 'mk_bm_last_live_building_id';
const PENDING_JOIN_STORAGE_KEY = 'mk_bm_pending_join_params';

function readInitialQrJoinParams(): { code: string; buildingId: string; isJoin: boolean } {
  if (typeof window === 'undefined') return { code: '', buildingId: '', isJoin: false };
  const params = new URLSearchParams(window.location.search);
  const urlCode = params.get('c')?.trim() ?? '';
  const urlBuildingId = params.get('b')?.trim() ?? '';
  const urlIsJoin = window.location.pathname.includes('/join') || Boolean(urlCode) || Boolean(urlBuildingId);
  if (urlIsJoin) {
    try {
      sessionStorage.setItem(
        PENDING_JOIN_STORAGE_KEY,
        JSON.stringify({ code: urlCode, buildingId: urlBuildingId })
      );
    } catch {
      // Ignore restricted sessionStorage
    }
    return { code: urlCode, buildingId: urlBuildingId, isJoin: true };
  }
  try {
    const raw = sessionStorage.getItem(PENDING_JOIN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { code?: string; buildingId?: string };
      if (parsed.code || parsed.buildingId) {
        return {
          code: String(parsed.code ?? '').trim(),
          buildingId: String(parsed.buildingId ?? '').trim(),
          isJoin: true,
        };
      }
    }
  } catch {
    // Ignore parse error
  }
  return { code: '', buildingId: '', isJoin: false };
}

function clearPendingJoinPersistence(): void {
  try {
    sessionStorage.removeItem(PENDING_JOIN_STORAGE_KEY);
  } catch {
    // Ignore
  }
  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('b') || url.searchParams.has('c') || url.searchParams.has('cfg') || url.pathname.includes('/join')) {
        const cleanPath = url.pathname.replace(/\/join\/?$/, '/') || '/';
        window.history.replaceState({}, document.title, cleanPath);
      }
    } catch {
      // Ignore in restricted iframe histories
    }
  }
}

function hydrateInitialDemoBuildings(): BuildingData[] {
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mk_bm_consumed_demo_invites') : null;
    if (!raw) return INITIAL_BUILDINGS;
    const consumed = JSON.parse(raw) as unknown;
    if (!Array.isArray(consumed) || consumed.length === 0) return INITIAL_BUILDINGS;
    const consumedSet = new Set(consumed.map((c) => String(c).trim().toUpperCase()));
    return INITIAL_BUILDINGS.map((b) => ({
      ...b,
      invitations: b.invitations.map((inv) =>
        consumedSet.has(inv.code.trim().toUpperCase())
          ? { ...inv, status: 'مستخدمة' as const }
          : inv
      ),
    }));
  } catch {
    return INITIAL_BUILDINGS;
  }
}

export const App: React.FC = () => {
  const initialQr = React.useMemo(() => readInitialQrJoinParams(), []);
  const initialSovereignResult = React.useMemo(() => readInitialSovereignConfigResult(), []);
  const initialSovereign =
    initialSovereignResult.present && initialSovereignResult.ok
      ? initialSovereignResult.payload
      : null;
  const initialSovereignError =
    initialSovereignResult.present && !initialSovereignResult.ok
      ? initialSovereignResult.error
      : null;
  const initialSovereignRaw = initialSovereignResult.present ? initialSovereignResult.raw : '';
  const hasInitialCfgParam = initialSovereignResult.present;

  const [buildings, setBuildings] = useState<BuildingData[]>(() => hydrateInitialDemoBuildings());
  const [activeBuildingId, setActiveBuildingId] = useState<string>(() =>
    initialQr.buildingId && INITIAL_BUILDINGS.some((b) => b.id === initialQr.buildingId)
      ? initialQr.buildingId
      : INITIAL_BUILDINGS[0].id
  );
  const [activeRole, setActiveRole] = useState<DemoRole>('رئيس اتحاد الملاك');
  const [activeScreen, setActiveScreen] = useState<ScreenId>(() =>
    initialQr.isJoin
      ? 'join-building'
      : hasInitialCfgParam
        ? 'onboarding-wizard'
        : 'login'
  );
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(
    INITIAL_BUILDINGS[0].people[0].id
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    INITIAL_BUILDINGS[0].units[0].id
  );
  const [pendingJoinCode, setPendingJoinCode] = useState<string>(initialQr.code);
  const [pendingJoinBuildingId, setPendingJoinBuildingId] = useState<string>(initialQr.buildingId);
  const [pendingSovereignPayload, setPendingSovereignPayload] =
    useState<SovereignDeliveryPayload | null>(initialSovereign);
  const [pendingSovereignError, setPendingSovereignError] = useState<string | null>(
    initialSovereignError
  );
  const [pendingSovereignRaw, setPendingSovereignRaw] = useState<string>(initialSovereignRaw);
  const [wizardStandalone, setWizardStandalone] = useState<boolean>(hasInitialCfgParam);
  const [wizardDemoReadOnly, setWizardDemoReadOnly] = useState<boolean>(false);
  const [joinedDemoScope, setJoinedDemoScope] = useState<{
    buildingId: string;
    ownerId?: string;
    unitId?: string;
    fullName?: string;
  } | null>(null);

  // Live Mode state (supports Free Spark Live Workspaces, Per-Client Sovereign Projects, AND Blaze Independent Projects)
  const [hubConfigured, setHubConfigured] = useState<boolean>(() => isHubConfiguredSync());
  const [hubUser, setHubUser] = useState<HubUserProfile | null>(null);
  const [hubBuildings, setHubBuildings] = useState<HubBuildingLink[]>([]);
  const [hubBuildingsLoading, setHubBuildingsLoading] = useState<boolean>(false);
  const [hubBuildingsError, setHubBuildingsError] = useState<string | null>(null);
  const [isLiveMode, setIsLiveMode] = useState<boolean>(false);
  const [liveModeKind, setLiveModeKind] = useState<'none' | 'spark-live' | 'sovereign-blaze'>('none');
  const [liveBuilding, setLiveBuilding] = useState<BuildingData | null>(null);
  const [liveMemberUnitSummary, setLiveMemberUnitSummary] = useState<string>('');
  const [liveConnecting, setLiveConnecting] = useState<boolean>(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [revocationNotice, setRevocationNotice] = useState<string | null>(null);
  const sparkUnsubRef = React.useRef<(() => void) | null>(null);
  const hubBuildingsUnsubRef = React.useRef<(() => void) | null>(null);
  const signingOutRef = React.useRef<boolean>(false);
  const autoRestoredRef = React.useRef<boolean>(false);
  const activeScreenRef = React.useRef<ScreenId>(activeScreen);
  activeScreenRef.current = activeScreen;
  const hubUserRef = React.useRef<HubUserProfile | null>(hubUser);
  hubUserRef.current = hubUser;

  useEffect(() => {
    let active = true;
    void resolveHubConfig().then((cfg) => {
      if (active) setHubConfigured(Boolean(cfg));
    });
    const unsubAuth = subscribeHubAuth((u) => {
      hubBuildingsUnsubRef.current?.();
      hubBuildingsUnsubRef.current = null;
      setHubUser(u);
      hubUserRef.current = u;
      if (u) {
        setLiveError(null);
        setHubBuildingsLoading(true);
        setHubBuildingsError(null);
        hubBuildingsUnsubRef.current = subscribeUserHubBuildings(u.uid, {
          onData: (links) => {
            if (!active) return;
            setHubBuildings(links);
            setHubBuildingsLoading(false);
            setHubBuildingsError(null);
            // Auto-restore active Live workspace on page reload when not handling an invite or setup link
            if (
              !autoRestoredRef.current &&
              !initialQr.isJoin &&
              !hasInitialCfgParam &&
              activeScreenRef.current === 'login' &&
              links.length > 0
            ) {
              let savedId: string | null = null;
              try {
                savedId = localStorage.getItem(LAST_LIVE_BUILDING_KEY);
              } catch {
                savedId = null;
              }
              const targetLink =
                (savedId ? links.find((l) => l.buildingId === savedId) : undefined) ??
                (links.length === 1 ? links[0] : undefined);
              if (targetLink) {
                autoRestoredRef.current = true;
                void handleOpenLiveBuilding(targetLink, u);
              }
            }
          },
          onError: (msg) => {
            if (!active || signingOutRef.current) return;
            setHubBuildingsLoading(false);
            setHubBuildingsError(msg);
          },
        });
      } else {
        autoRestoredRef.current = false;
        setHubBuildings([]);
        setHubBuildingsLoading(false);
        setHubBuildingsError(null);
        setIsLiveMode(false);
        setLiveModeKind('none');
        setLiveBuilding(null);
        setLiveMemberUnitSummary('');
        setLiveError(null);
        sparkUnsubRef.current?.();
        sparkUnsubRef.current = null;
        clearRegisteredSovereignConfigs();
        void disconnectAllSovereignTenants();
        void disposeAllSovereignApps();
      }
    });
    return () => {
      active = false;
      unsubAuth();
      hubBuildingsUnsubRef.current?.();
      hubBuildingsUnsubRef.current = null;
      sparkUnsubRef.current?.();
      sparkUnsubRef.current = null;
    };
  }, [initialQr.isJoin, hasInitialCfgParam]);

  const refreshHubBuildings = async () => {
    const u = hubUserRef.current;
    if (!u) return;
    setHubBuildingsLoading(true);
    setHubBuildingsError(null);
    try {
      const links = await listUserHubBuildings(u.uid);
      setHubBuildings(links);
      setHubBuildingsError(null);
    } catch (err) {
      setHubBuildingsError(
        translateFirebaseError(err, 'تعذر تحميل قائمة العمارات المرتبطة بحسابك.')
      );
    } finally {
      setHubBuildingsLoading(false);
    }
  };

  const handleOpenLiveBuilding = async (
    link: HubBuildingLink,
    explicitUser?: HubUserProfile | null
  ): Promise<{ ok: boolean; error?: string }> => {
    const activeHubUser = explicitUser ?? hubUserRef.current;
    setLiveError(null);
    setRevocationNotice(null);
    setLiveConnecting(true);
    sparkUnsubRef.current?.();
    sparkUnsubRef.current = null;

    try {
      // Path A: Free Spark Live Workspace OR Per-Client Sovereign Firebase Project
      if (link.mode === 'spark-live') {
        if (!activeHubUser) {
          const msg = 'يجب تسجيل الدخول بحساب جوجل أولًا.';
          setLiveError(msg);
          return { ok: false, error: msg };
        }
        if (link.sovereignConfig) {
          registerBuildingSovereignConfig(link.buildingId, link.sovereignConfig);
        }
        let routedOnce = false;
        const unsub = await subscribeSparkWorkspace(
          link.buildingId,
          activeHubUser.uid,
          {
            onBuildingUpdate: (bldgData, mappedRole, memberUnitSummary) => {
              setLiveError(null);
              setLiveBuilding(bldgData);
              setActiveRole(mappedRole);
              if (memberUnitSummary !== undefined) {
                setLiveMemberUnitSummary(memberUnitSummary);
              }
              if (bldgData.units[0] && !bldgData.units.some((u) => u.id === selectedUnitId)) {
                setSelectedUnitId(bldgData.units[0].id);
              }
              if (bldgData.people[0] && !bldgData.people.some((p) => p.id === selectedOwnerId)) {
                setSelectedOwnerId(bldgData.people[0].id);
              }
              if (!routedOnce) {
                routedOnce = true;
                try {
                  localStorage.setItem(LAST_LIVE_BUILDING_KEY, link.buildingId);
                } catch {
                  // Ignore storage restrictions
                }
                clearPendingJoinPersistence();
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
              if (signingOutRef.current) return;
              try {
                localStorage.removeItem(LAST_LIVE_BUILDING_KEY);
              } catch {
                // Ignore
              }
              setIsLiveMode(false);
              setLiveModeKind('none');
              setLiveBuilding(null);
              setLiveMemberUnitSummary('');
              setActiveScreen('login');
              setRevocationNotice(reason);
            },
            onError: (msg) => {
              if (signingOutRef.current) return;
              setLiveError(msg);
            },
          },
          link.sovereignConfig
        );
        sparkUnsubRef.current = unsub;
        return { ok: true };
      }

      // Path B: Independent Sovereign Blaze Project per building (Cloud Functions)
      const details = await getHubBuildingDetails(link.buildingId);
      if (!details?.publicConfig) {
        const msg = 'إعدادات ربط العمارة غير مكتملة بعد.';
        setLiveError(msg);
        return { ok: false, error: msg };
      }
      const platformToken = await getHubPlatformIdToken(false);
      const client = await connectToSovereignTenant({
        buildingId: details.buildingId,
        publicConfig: details.publicConfig,
        hubPlatformIdToken: platformToken,
        onRevoked: () => {
          if (signingOutRef.current) return;
          try {
            localStorage.removeItem(LAST_LIVE_BUILDING_KEY);
          } catch {
            // Ignore
          }
          setIsLiveMode(false);
          setLiveModeKind('none');
          setLiveBuilding(null);
          setLiveMemberUnitSummary('');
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
            try {
              localStorage.setItem(LAST_LIVE_BUILDING_KEY, link.buildingId);
            } catch {
              // Ignore
            }
            clearPendingJoinPersistence();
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
      return { ok: true };
    } catch (err) {
      const msg = translateFirebaseError(err, 'تعذر الاتصال الآمن بقاعدة بيانات العمارة.');
      setLiveError(msg);
      return { ok: false, error: msg };
    } finally {
      setLiveConnecting(false);
    }
  };

  // Clean sign-out with zero spurious error banners
  const handleSignOutLive = async () => {
    signingOutRef.current = true;
    try {
      hubBuildingsUnsubRef.current?.();
      hubBuildingsUnsubRef.current = null;
      sparkUnsubRef.current?.();
      sparkUnsubRef.current = null;
      try {
        localStorage.removeItem(LAST_LIVE_BUILDING_KEY);
      } catch {
        // Ignore
      }
      setLiveError(null);
      setHubBuildingsError(null);
      setHubBuildingsLoading(false);
      setRevocationNotice(null);
      setIsLiveMode(false);
      setLiveModeKind('none');
      setLiveBuilding(null);
      setLiveMemberUnitSummary('');
      setJoinedDemoScope(null);
      clearRegisteredSovereignConfigs();
      await disconnectAllSovereignTenants().catch(() => {});
      await disposeAllSovereignApps().catch(() => {});
      await signOutHub().catch(() => {});
      setLiveError(null);
      setHubBuildingsError(null);
      setActiveScreen('login');
    } finally {
      signingOutRef.current = false;
    }
  };

  const activeBuilding =
    (isLiveMode && liveBuilding) ||
    buildings.find((b) => b.id === activeBuildingId) ||
    buildings[0];

  // Section 3.8: Sync active display currency globally for formatEgp across all screens
  setActiveDisplayCurrency(activeBuilding.currency);
  useEffect(() => {
    setActiveDisplayCurrency(activeBuilding.currency);
  }, [activeBuilding.currency]);

  const isSovereignLive = isLiveMode && liveModeKind === 'sovereign-blaze' && Boolean(liveBuilding);
  const isSparkLive = isLiveMode && liveModeKind === 'spark-live' && Boolean(liveBuilding);

  // Section 1: Encode delivery code for active sovereign building so QR invite links include ?cfg=MKC-...
  const activeSovereignDeliveryCode = useMemo(() => {
    if (!isLiveMode || !liveBuilding) return undefined;
    const cfg = getBuildingSovereignConfig(liveBuilding.id);
    if (!cfg) return undefined;
    return encodeSovereignDeliveryCode({
      v: 1,
      mode: liveModeKind === 'sovereign-blaze' ? 'sovereign-blaze' : 'spark-live',
      projectId: cfg.projectId,
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      appId: cfg.appId,
      storageBucket: cfg.storageBucket,
      firestoreDatabaseId: cfg.firestoreDatabaseId,
      buildingName: liveBuilding.name,
    });
  }, [isLiveMode, liveBuilding, liveModeKind]);

  // A1/A2/A3/A4: Derive strict actor UID, scoped owner, and allowed units per role
  const currentActorUid = hubUser?.uid ?? `demo-${activeRole}`;

  const { scopedOwnerId, allowedUnitIds } = useMemo<{
    scopedOwnerId: string | undefined;
    allowedUnitIds: string[] | undefined;
  }>(() => {
    const emailLower = hubUser?.email?.trim().toLowerCase() ?? '';
    const unitSummaryLower = liveMemberUnitSummary.trim().toLowerCase();
    const scopeMatchesBuilding =
      joinedDemoScope && joinedDemoScope.buildingId === activeBuilding.id
        ? joinedDemoScope
        : null;

    if (activeRole === 'مستأجر') {
      let tenantUnit: Unit | undefined;
      if (scopeMatchesBuilding?.unitId) {
        tenantUnit = activeBuilding.units.find((u) => u.id === scopeMatchesBuilding.unitId);
      }
      if (!tenantUnit && isLiveMode && unitSummaryLower) {
        tenantUnit = activeBuilding.units.find(
          (u) =>
            u.code.trim().toLowerCase() === unitSummaryLower ||
            u.id.trim().toLowerCase() === unitSummaryLower
        );
      }
      if (!tenantUnit && emailLower) {
        const personByEmail = activeBuilding.people.find(
          (p) => p.email?.trim().toLowerCase() === emailLower
        );
        if (personByEmail) {
          tenantUnit = activeBuilding.units.find((u) => u.tenantId === personByEmail.id);
        }
      }
      // Security: Never fall back to another resident's unit in Live Mode
      if (!tenantUnit && !isLiveMode) {
        tenantUnit =
          activeBuilding.units.find((u) => u.status === 'مؤجرة' || Boolean(u.tenantId)) ??
          activeBuilding.units[0];
      }
      return {
        scopedOwnerId: undefined,
        allowedUnitIds: tenantUnit ? [tenantUnit.id] : [],
      };
    }

    if (activeRole === 'مالك وحدة') {
      let ownerId: string | undefined = scopeMatchesBuilding?.ownerId;
      let directUnitId: string | undefined = scopeMatchesBuilding?.unitId;
      if (!directUnitId && isLiveMode && unitSummaryLower) {
        const matchedUnit = activeBuilding.units.find(
          (u) =>
            u.code.trim().toLowerCase() === unitSummaryLower ||
            u.id.trim().toLowerCase() === unitSummaryLower
        );
        if (matchedUnit) {
          directUnitId = matchedUnit.id;
          if (!ownerId && matchedUnit.ownerId) {
            ownerId = matchedUnit.ownerId;
          }
        }
      }
      if (!ownerId && directUnitId) {
        ownerId = activeBuilding.units.find((u) => u.id === directUnitId)?.ownerId;
      }
      if (!ownerId && emailLower) {
        const personByEmail = activeBuilding.people.find(
          (p) => p.email?.trim().toLowerCase() === emailLower
        );
        if (personByEmail) ownerId = personByEmail.id;
      }
      // Security: Never fall back to another owner's units in Live Mode
      if (!ownerId && !directUnitId && !isLiveMode) {
        ownerId =
          activeBuilding.units.find((u) => Boolean(u.ownerId))?.ownerId ??
          activeBuilding.people[0]?.id;
      }
      const ownedSet = new Set<string>();
      if (ownerId) {
        for (const u of activeBuilding.units) {
          if (u.ownerId === ownerId) ownedSet.add(u.id);
        }
      }
      if (directUnitId) {
        ownedSet.add(directUnitId);
      }
      return {
        scopedOwnerId: ownerId,
        allowedUnitIds: Array.from(ownedSet),
      };
    }

    return { scopedOwnerId: undefined, allowedUnitIds: undefined };
  }, [activeBuilding, activeRole, hubUser?.email, isLiveMode, joinedDemoScope, liveMemberUnitSummary]);

  // A1/A2/A3: Enforce screen-level RBAC route guard whenever screen or role changes
  useEffect(() => {
    if (activeScreen === 'login') return;
    if (!isScreenAllowedForRole(activeScreen, activeRole)) {
      setActiveScreen(
        activeRole === 'مالك وحدة' || activeRole === 'مستأجر'
          ? 'resident-home'
          : 'dashboard'
      );
    }
  }, [activeScreen, activeRole]);

  // Keep selectedOwnerId / selectedUnitId synced within resident scope
  useEffect(() => {
    if (scopedOwnerId && selectedOwnerId !== scopedOwnerId) {
      setSelectedOwnerId(scopedOwnerId);
    }
    if (allowedUnitIds && allowedUnitIds.length > 0 && !allowedUnitIds.includes(selectedUnitId)) {
      setSelectedUnitId(allowedUnitIds[0]);
    }
  }, [scopedOwnerId, allowedUnitIds, selectedOwnerId, selectedUnitId]);

  const existingBuildingNames = useMemo(
    () => [
      ...buildings.map((b) => b.name),
      ...hubBuildings.map((h) => h.buildingName),
    ],
    [buildings, hubBuildings]
  );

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
    setJoinedDemoScope(null);
    const target = buildings.find((b) => b.id === id);
    if (target) {
      setSelectedOwnerId(target.people[0]?.id ?? '');
      setSelectedUnitId(target.units[0]?.id ?? '');
    }
  };

  const actorName = joinedDemoScope?.fullName || hubUser?.displayName || activeRole;

  // Dual-control self-unit protection: resolve the actor's owned personId across ALL roles (including President & Treasurer)
  const actorOwnedPersonId = useMemo<string | undefined>(() => {
    if (scopedOwnerId) return scopedOwnerId;
    const emailLower = hubUser?.email?.trim().toLowerCase() ?? '';
    if (emailLower) {
      const byEmail = activeBuilding.people.find(
        (p) => p.email?.trim().toLowerCase() === emailLower
      );
      if (byEmail) return byEmail.id;
    }
    const unitSummaryLower = liveMemberUnitSummary.trim().toLowerCase();
    if (isLiveMode && unitSummaryLower) {
      const matchedUnit = activeBuilding.units.find(
        (u) =>
          u.code.trim().toLowerCase() === unitSummaryLower ||
          u.id.trim().toLowerCase() === unitSummaryLower
      );
      if (matchedUnit?.ownerId) return matchedUnit.ownerId;
    }
    const normalizedName = actorName.trim().toLowerCase();
    if (
      normalizedName &&
      normalizedName !== 'رئيس اتحاد الملاك' &&
      normalizedName !== 'أمين الصندوق' &&
      normalizedName !== 'عضو مجلس إدارة'
    ) {
      const byName = activeBuilding.people.find(
        (p) => p.name.trim().toLowerCase() === normalizedName
      );
      if (byName) return byName.id;
    }
    return undefined;
  }, [scopedOwnerId, hubUser?.email, activeBuilding, liveMemberUnitSummary, isLiveMode, actorName]);

  // B3: New buildings start completely clean with zero pre-seeded units, people, charges, or balances
  const handleAddBuildingDemo = (payload: {
    name: string;
    city: string;
    district: string;
    address: string;
    associationName: string;
    totalFloors: number;
    currency?: CurrencyCode;
  }) => {
    const today = getTodayIsoDate();
    const year = today.slice(0, 4);
    const newId = `bldg-demo-${Date.now()}`;
    const newBuilding: BuildingData = {
      id: newId,
      name: payload.name.trim(),
      district: payload.district.trim(),
      city: payload.city.trim(),
      address: payload.address.trim(),
      associationName: payload.associationName.trim(),
      totalFloors: payload.totalFloors,
      builtYear: Number(year) || 2026,
      currency: payload.currency ?? 'EGP',
      defaultAllocationMethod: 'equal',
      receiptPrefix: `B${buildings.length + 1}`,
      receiptSeqPad: 4,
      receiptSequences: { [year]: 0 },
      overdraftPolicy: { cash: 'block', bank: 'block', reserve: 'block' },
      expenseApprovalPolicy: { enabled: true, dualControlThresholdMinor: 500000 },
      autoApplyAdvanceCredits: true,
      openingBalances: { cash: 0, bank: 0, reserve: 0 },
      accountMeta: {
        cash: {
          label: 'الصندوق النقدي',
          subtitle: 'عهدة الإدارة اليومية',
          institution: 'خزينة العقار',
        },
        bank: {
          label: 'الحساب البنكي الجاري',
          subtitle: 'حساب التحصيل الرسمي',
          institution: 'حساب بنكي',
        },
        reserve: {
          label: 'حساب الاحتياطي الرأسمالي',
          subtitle: 'صندوق الطوارئ والعمرات',
          institution: 'حساب الاحتياطي',
        },
      },
      people: [],
      units: [],
      charges: [],
      assessmentRuns: [],
      assessmentDrafts: [],
      paymentSubmissions: [],
      receipts: [],
      paymentAllocations: [],
      incomeExpenses: [],
      budgetLines: [],
      auditLog: [],
      oversightLog: [],
      tickets: [],
      suppliers: [],
      inventory: [],
      meetings: [],
      invitations: [],
      memberships: [
        {
          id: `mem-${Date.now()}`,
          name: 'رئيس اتحاد الملاك (تجريبي)',
          role: 'رئيس اتحاد الملاك',
          unitSummary: 'رئيس الاتحاد',
          status: 'نشط',
        },
      ],
    };
    setBuildings((prev) => [...prev, newBuilding]);
    setActiveBuildingId(newId);
    setActiveRole('رئيس اتحاد الملاك');
    setJoinedDemoScope(null);
    setSelectedOwnerId('');
    setSelectedUnitId('');
  };

  // B4: Rename building (Spark Live or Demo)
  const handleRenameBuilding = (buildingId: string, newName: string) => {
    const clean = newName.trim();
    if (clean.length < 2) return;
    const isHubLink = hubBuildings.some((h) => h.buildingId === buildingId);
    if (isHubLink && hubUser) {
      void sparkRenameWorkspace(buildingId, hubUser.uid, clean).then(() => {
        void refreshHubBuildings();
      });
      if (liveBuilding && liveBuilding.id === buildingId) {
        setLiveBuilding({ ...liveBuilding, name: clean });
      }
      return;
    }
    setBuildings((prev) =>
      prev.map((b) => (b.id === buildingId ? { ...b, name: clean } : b))
    );
  };

  // B4: Archive/remove building (Spark Live link or Demo building)
  const handleArchiveBuilding = (buildingId: string) => {
    const isHubLink = hubBuildings.some((h) => h.buildingId === buildingId);
    if (isHubLink && hubUser) {
      void sparkArchiveWorkspaceLink(hubUser.uid, buildingId).then(() => {
        void refreshHubBuildings();
      });
      if (liveBuilding && liveBuilding.id === buildingId) {
        sparkUnsubRef.current?.();
        sparkUnsubRef.current = null;
        setIsLiveMode(false);
        setLiveModeKind('none');
        setLiveBuilding(null);
      }
      return;
    }
    setBuildings((prev) => {
      if (prev.length <= 1) return prev;
      const nextList = prev.filter((b) => b.id !== buildingId);
      if (activeBuildingId === buildingId && nextList[0]) {
        setActiveBuildingId(nextList[0].id);
        setSelectedOwnerId(nextList[0].people[0]?.id ?? '');
        setSelectedUnitId(nextList[0].units[0]?.id ?? '');
      }
      return nextList;
    });
  };

  // B2: Rebalance ownership shares across all units proportionally to area so sum === 100.00%
  const handleRebalanceOwnershipShares = (): ActionOutcome => {
    if (activeBuilding.units.length === 0) {
      return { ok: false, error: 'لا توجد وحدات مسجلة لإعادة توزيع نسب الملكية.' };
    }
    const weights = activeBuilding.units.map((u) => Math.max(1, Math.round((u.areaSqm || 1) * 100)));
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    const totalBps = 10000;
    const raw = weights.map((w, idx) => {
      const exact = (w * totalBps) / totalWeight;
      const floor = Math.floor(exact);
      return { idx, floor, rem: exact - floor };
    });
    let remainder = totalBps - raw.reduce((acc, r) => acc + r.floor, 0);
    const sorted = [...raw].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
    for (let i = 0; i < remainder; i += 1) {
      sorted[i % sorted.length].floor += 1;
    }
    const bpsByIdx = new Map<number, number>();
    for (const item of sorted) {
      bpsByIdx.set(item.idx, item.floor);
    }
    const updatedUnits = activeBuilding.units.map((u, idx) => ({
      ...u,
      ownershipSharePct: (bpsByIdx.get(idx) ?? 0) / 100,
    }));
    replaceActiveBuilding({ ...activeBuilding, units: updatedUnits }, ['units']);
    return { ok: true };
  };

  const handleOpenOwnerStatement = (ownerId: string) => {
    setSelectedOwnerId(ownerId);
    setActiveScreen('owner-statement');
  };

  const handleOpenUnitStatement = (unitId: string) => {
    setSelectedUnitId(unitId);
    setActiveScreen('unit-statement');
  };

  const handleUpdateBuildingInfo = (patch: Partial<BuildingData>, reason?: string) => {
    const cleanReason = (reason ?? '').trim();
    const prevSnapshot = {
      name: activeBuilding.name,
      associationName: activeBuilding.associationName,
      city: activeBuilding.city,
      district: activeBuilding.district,
      address: activeBuilding.address,
      totalFloors: activeBuilding.totalFloors,
      builtYear: activeBuilding.builtYear,
    };
    let next: BuildingData = { ...activeBuilding, ...patch };
    const sections: LedgerSectionId[] = [];
    if (activeRole === 'رئيس اتحاد الملاك' && cleanReason.length >= 3) {
      const record = createOversightRecord({
        actorName,
        actionType: 'edit',
        entityType: 'building',
        entityId: activeBuilding.id,
        entityLabel: activeBuilding.name,
        reason: cleanReason,
        summary: `تعديل البيانات الأساسية للعقار "${patch.name ?? activeBuilding.name}"`,
        beforeSnapshot: prevSnapshot,
        afterSnapshot: { ...prevSnapshot, ...patch },
      });
      next = appendOversightRecord(next, record);
      sections.push('governance', 'expenses');
    }
    replaceActiveBuilding(next, sections, true);
  };

  const handleAddUnit = (
    unit: Omit<Unit, 'id'>,
    options?: { autoRebalanceTo100?: boolean }
  ): ActionOutcome => {
    const res = addUnitToBuilding(activeBuilding, unit, options);
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['units']);
    return { ok: true };
  };

  const handleUpdateUnit = (
    unit: Unit,
    reason?: string,
    options?: { autoRebalanceTo100?: boolean }
  ): ActionOutcome => {
    const prevUnit = activeBuilding.units.find((u) => u.id === unit.id);
    const res = updateUnitInBuilding(activeBuilding, unit, options);
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    let nextBuilding = res.building;
    const sections: LedgerSectionId[] = ['units'];
    const cleanReason = (reason ?? '').trim();
    if (activeRole === 'رئيس اتحاد الملاك' && prevUnit) {
      if (cleanReason.length < 3) {
        return {
          ok: false,
          code: 'REASON_REQUIRED',
          error: 'يرجى كتابة سبب التعديل (3 أحرف على الأقل) لتوثيقه تحت رقابة المجلس.',
        };
      }
      const record = createOversightRecord({
        actorName,
        actionType: 'edit',
        entityType: 'unit',
        entityId: unit.id,
        entityLabel: `وحدة ${unit.code}`,
        reason: cleanReason,
        summary: `تعديل بيانات الوحدة ${prevUnit.code} -> ${unit.code} (${unit.floor})`,
        beforeSnapshot: prevUnit,
        afterSnapshot: res.data,
      });
      nextBuilding = appendOversightRecord(nextBuilding, record);
      sections.push('governance', 'expenses');
    }
    replaceActiveBuilding(nextBuilding, sections);
    return { ok: true };
  };

  const handleDeleteUnit = (unitId: string, reason: string): ActionOutcome => {
    const res = presidentDeleteUnit(activeBuilding, {
      unitId,
      actorRole: activeRole,
      actorName,
      reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['units', 'charges', 'payments', 'governance', 'expenses']);
    if (selectedUnitId === unitId) {
      setSelectedUnitId(res.building.units[0]?.id ?? '');
    }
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

  const handleUpdatePerson = (person: Person, reason?: string): ActionOutcome => {
    const prevPerson = activeBuilding.people.find((p) => p.id === person.id);
    if (!prevPerson) {
      return { ok: false, code: 'PERSON_NOT_FOUND', error: 'السجل غير موجود.' };
    }
    let nextBuilding: BuildingData = {
      ...activeBuilding,
      people: activeBuilding.people.map((p) => (p.id === person.id ? person : p)),
    };
    const sections: LedgerSectionId[] = ['people'];
    const cleanReason = (reason ?? '').trim();
    if (activeRole === 'رئيس اتحاد الملاك') {
      if (cleanReason.length < 3) {
        return {
          ok: false,
          code: 'REASON_REQUIRED',
          error: 'يرجى كتابة سبب التعديل (3 أحرف على الأقل) لتوثيقه تحت رقابة المجلس.',
        };
      }
      const record = createOversightRecord({
        actorName,
        actionType: 'edit',
        entityType: 'person',
        entityId: person.id,
        entityLabel: person.name,
        reason: cleanReason,
        summary: `تعديل بيانات السجل "${prevPerson.name}" (${person.role})`,
        beforeSnapshot: prevPerson,
        afterSnapshot: person,
      });
      nextBuilding = appendOversightRecord(nextBuilding, record);
      sections.push('governance', 'expenses');
    }
    replaceActiveBuilding(nextBuilding, sections);
    return { ok: true };
  };

  const handleDeletePerson = (personId: string, reason: string): ActionOutcome => {
    const res = presidentDeletePerson(activeBuilding, {
      personId,
      actorRole: activeRole,
      actorName,
      reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['people', 'units', 'governance', 'expenses']);
    if (selectedOwnerId === personId) {
      setSelectedOwnerId(res.building.people[0]?.id ?? '');
    }
    return { ok: true };
  };

  const handleUpdateAccount = (params: {
    accountId: FinancialAccountId;
    openingBalance: number;
    label: string;
    institution: string;
    subtitle: string;
    reason: string;
  }): ActionOutcome => {
    const res = presidentUpdateAccount(activeBuilding, {
      accountId: params.accountId,
      openingBalanceInput: params.openingBalance,
      label: params.label,
      institution: params.institution,
      subtitle: params.subtitle,
      actorRole: activeRole,
      actorName,
      reason: params.reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['governance', 'expenses'], true);
    return { ok: true };
  };

  const handlePresidentEditCharge = (params: {
    chargeId: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    amountInput: number | string;
    dueDate: string;
    reason: string;
  }): ActionOutcome => {
    const res = presidentEditCharge(activeBuilding, {
      ...params,
      actorRole: activeRole,
      actorName,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['charges', 'governance', 'expenses']);
    return { ok: true };
  };

  const handlePresidentDeleteCharge = (chargeId: string, reason: string): ActionOutcome => {
    const res = presidentDeleteCharge(activeBuilding, {
      chargeId,
      actorRole: activeRole,
      actorName,
      reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['charges', 'payments', 'governance', 'expenses']);
    return { ok: true };
  };

  const handlePresidentEditIncomeExpense = (payload: {
    entryId: string;
    category: string;
    description: string;
    amountInput: number | string;
    date: string;
    accountId: FinancialAccountId;
    supplierName?: string;
    reason: string;
  }): ActionOutcome => {
    const res = presidentEditIncomeExpense(activeBuilding, {
      ...payload,
      actorRole: activeRole,
      actorName,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses', 'governance']);
    return { ok: true };
  };

  const handlePresidentDeleteIncomeExpense = (
    entryId: string,
    reason: string
  ): ActionOutcome => {
    const res = presidentDeleteIncomeExpense(activeBuilding, {
      entryId,
      actorRole: activeRole,
      actorName,
      reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['expenses', 'governance']);
    return { ok: true };
  };

  const handlePresidentDeleteSubmission = (
    submissionId: string,
    reason: string
  ): ActionOutcome => {
    const res = presidentDeletePaymentSubmission(activeBuilding, {
      submissionId,
      actorRole: activeRole,
      actorName,
      reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['governance', 'expenses']);
    if (isSparkLive && liveBuilding) {
      void sparkDeleteSubmission(liveBuilding.id, submissionId);
    }
    return { ok: true };
  };

  const handlePresidentDeleteReceipt = (
    receiptId: string,
    reason: string
  ): ActionOutcome => {
    const res = presidentDeleteReceipt(activeBuilding, {
      receiptId,
      actorRole: activeRole,
      actorName,
      reason,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building, ['payments', 'governance', 'expenses']);
    return { ok: true };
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
      return { ok: true, stage: 'final_approved' };
    }
    const res = approvePaymentSubmission(activeBuilding, {
      submissionId,
      issuedAt: getTodayIsoDate(),
      issuedBy: isSparkLive ? `${hubUser?.displayName ?? activeRole}` : `${activeRole} (تجريبي)`,
      approverRole: activeRole,
      approverUid: currentActorUid,
      approverName: actorName,
      approverOwnerId: actorOwnedPersonId,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };

    const updatedSub = res.building.paymentSubmissions.find((s) => s.id === submissionId);
    const isFirstStepOnly = updatedSub?.status === 'بانتظار الاعتماد الثاني';

    replaceActiveBuilding(
      res.building,
      isFirstStepOnly ? ['expenses'] : ['payments', 'expenses'],
      !isFirstStepOnly
    );

    if (isSparkLive && liveBuilding && updatedSub) {
      if (isFirstStepOnly) {
        void sparkUpdateSubmissionStatus(
          liveBuilding.id,
          submissionId,
          'بانتظار الاعتماد الثاني',
          undefined,
          {
            firstApprovedByUid: updatedSub.firstApprovedByUid,
            firstApprovedByRole: updatedSub.firstApprovedByRole,
            firstApprovedByName: updatedSub.firstApprovedByName,
            firstApprovedAt: updatedSub.firstApprovedAt,
          }
        );
      } else {
        void sparkUpdateSubmissionStatus(
          liveBuilding.id,
          submissionId,
          'معتمد',
          undefined,
          {
            secondApprovedByUid: updatedSub.secondApprovedByUid,
            secondApprovedByRole: updatedSub.secondApprovedByRole,
            secondApprovedByName: updatedSub.secondApprovedByName,
            secondApprovedAt: updatedSub.secondApprovedAt,
          }
        );
      }
    }

    return isFirstStepOnly
      ? {
          ok: true,
          stage: 'first_approved',
          message:
            'تم تسجيل الاعتماد الأول (خطوة 1 من 2) وفق سياسة الرقابة المزدوجة. بانتظار الاعتماد النهائي من المسؤول المالي الآخر لإصدار الإيصال.',
        }
      : {
          ok: true,
          stage: 'final_approved',
          message: 'تم اعتماد طلب السداد وإصدار الإيصال المتسلسل بنجاح.',
        };
  };

  const handleRejectSubmissionDemo = (submissionId: string, reason: string) => {
    if (activeRole !== 'رئيس اتحاد الملاك' && activeRole !== 'أمين الصندوق') {
      return;
    }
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
          submittedByUid: currentActorUid,
          submittedByRole: activeRole,
          submittedByName: actorName,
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
    // C1: Sync reopened submission back to 'قيد المراجعة' on Spark Live
    if (isSparkLive && liveBuilding && res.data.originalReceipt.submissionId) {
      void sparkUpdateSubmissionStatus(
        liveBuilding.id,
        res.data.originalReceipt.submissionId,
        'قيد المراجعة'
      );
    }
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
        photoDataUrl: ticket.photoDataUrl,
        assignedTo: ticket.assignedTo,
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
    if (
      activeRole !== 'رئيس اتحاد الملاك' &&
      activeRole !== 'أمين الصندوق' &&
      activeRole !== 'عضو مجلس إدارة'
    ) {
      return;
    }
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
    const today = getTodayIsoDate();
    updateActiveBuilding((b) => ({
      ...b,
      tickets: b.tickets.map((t) => {
        if (t.id !== ticketId) return t;
        const nextStatus = nextMap[t.status];
        return {
          ...t,
          status: nextStatus,
          updatedAt: today,
          closedAt: nextStatus === 'مغلقة' ? today : undefined,
        };
      }),
    }));
  };

  const handleEditTicket = (ticket: MaintenanceTicket, reason: string): ActionOutcome => {
    if (activeRole !== 'رئيس اتحاد الملاك') {
      return { ok: false, error: 'التعديل المباشر متاح لرئيس اتحاد الملاك فقط.' };
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'يرجى كتابة سبب التعديل (3 أحرف على الأقل).' };
    }
    const prev = activeBuilding.tickets.find((t) => t.id === ticket.id);
    if (!prev) {
      return { ok: false, error: 'البلاغ غير موجود.' };
    }
    const today = getTodayIsoDate();
    const enrichedTicket: MaintenanceTicket = {
      ...ticket,
      updatedAt: today,
      closedAt: ticket.status === 'مغلقة' ? ticket.closedAt || today : undefined,
    };
    const record = createOversightRecord({
      actorName,
      actionType: 'edit',
      entityType: 'ticket',
      entityId: ticket.id,
      entityLabel: `${ticket.ticketCode} — ${prev.title}`,
      reason: cleanReason,
      summary: `تعديل بلاغ الصيانة ${ticket.ticketCode}: ${ticket.title}`,
      beforeSnapshot: prev,
      afterSnapshot: enrichedTicket,
    });
    const nextBuilding = appendOversightRecord(
      {
        ...activeBuilding,
        tickets: activeBuilding.tickets.map((t) => (t.id === ticket.id ? enrichedTicket : t)),
      },
      record
    );
    replaceActiveBuilding(nextBuilding, ['governance', 'expenses']);
    if (isSparkLive && liveBuilding) {
      void sparkUpdateTicket(liveBuilding.id, ticket.id, {
        title: enrichedTicket.title,
        area: enrichedTicket.area,
        priority: enrichedTicket.priority,
        status: enrichedTicket.status,
        estimatedCostEgp: enrichedTicket.estimatedCostEgp,
        assignedTo: enrichedTicket.assignedTo,
        photoDataUrl: enrichedTicket.photoDataUrl,
        closedAt: enrichedTicket.closedAt,
      });
    }
    return { ok: true };
  };

  const handleDeleteTicket = (ticketId: string, reason: string): ActionOutcome => {
    if (activeRole !== 'رئيس اتحاد الملاك') {
      return { ok: false, error: 'الحذف متاح لرئيس اتحاد الملاك فقط.' };
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'يرجى كتابة سبب الحذف (3 أحرف على الأقل).' };
    }
    const prev = activeBuilding.tickets.find((t) => t.id === ticketId);
    if (!prev) {
      return { ok: false, error: 'البلاغ غير موجود.' };
    }
    const record = createOversightRecord({
      actorName,
      actionType: 'delete',
      entityType: 'ticket',
      entityId: prev.id,
      entityLabel: `${prev.ticketCode} — ${prev.title}`,
      reason: cleanReason,
      summary: `حذف بلاغ الصيانة ${prev.ticketCode} (${prev.title})`,
      beforeSnapshot: prev,
    });
    const nextBuilding = appendOversightRecord(
      {
        ...activeBuilding,
        tickets: activeBuilding.tickets.filter((t) => t.id !== ticketId),
      },
      record
    );
    replaceActiveBuilding(nextBuilding, ['governance', 'expenses']);
    if (isSparkLive && liveBuilding) {
      void sparkDeleteTicket(liveBuilding.id, ticketId);
    }
    return { ok: true };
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

  const handleUpsertSupplier = (
    supplier: Omit<Supplier, 'id'> & { id?: string },
    reason?: string
  ): ActionOutcome => {
    if (supplier.id) {
      const prev = activeBuilding.suppliers.find((s) => s.id === supplier.id);
      if (!prev) return { ok: false, error: 'المورد غير موجود.' };
      const updated: Supplier = { ...prev, ...supplier, id: prev.id };
      let nextBuilding: BuildingData = {
        ...activeBuilding,
        suppliers: activeBuilding.suppliers.map((s) => (s.id === prev.id ? updated : s)),
      };
      const sections: LedgerSectionId[] = ['operations'];
      if (activeRole === 'رئيس اتحاد الملاك') {
        const cleanReason = (reason ?? '').trim();
        if (cleanReason.length < 3) {
          return { ok: false, error: 'يرجى كتابة سبب التعديل (3 أحرف على الأقل).' };
        }
        const record = createOversightRecord({
          actorName,
          actionType: 'edit',
          entityType: 'supplier',
          entityId: prev.id,
          entityLabel: prev.name,
          reason: cleanReason,
          summary: `تعديل بيانات المورد "${updated.name}" (${updated.service})`,
          beforeSnapshot: prev,
          afterSnapshot: updated,
        });
        nextBuilding = appendOversightRecord(nextBuilding, record);
        sections.push('governance', 'expenses');
      }
      replaceActiveBuilding(nextBuilding, sections);
      return { ok: true };
    }
    const created: Supplier = {
      ...supplier,
      id: `sup-${Date.now()}`,
    };
    updateActiveBuilding(
      (b) => ({
        ...b,
        suppliers: [...b.suppliers, created],
      }),
      ['operations']
    );
    return { ok: true };
  };

  const handleDeleteSupplier = (supplierId: string, reason: string): ActionOutcome => {
    if (activeRole !== 'رئيس اتحاد الملاك') {
      return { ok: false, error: 'الحذف متاح لرئيس اتحاد الملاك فقط.' };
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'يرجى كتابة سبب الحذف (3 أحرف على الأقل).' };
    }
    const prev = activeBuilding.suppliers.find((s) => s.id === supplierId);
    if (!prev) return { ok: false, error: 'المورد غير موجود.' };
    const record = createOversightRecord({
      actorName,
      actionType: 'delete',
      entityType: 'supplier',
      entityId: prev.id,
      entityLabel: prev.name,
      reason: cleanReason,
      summary: `حذف المورد "${prev.name}" (${prev.service})`,
      beforeSnapshot: prev,
    });
    const nextBuilding = appendOversightRecord(
      {
        ...activeBuilding,
        suppliers: activeBuilding.suppliers.filter((s) => s.id !== supplierId),
      },
      record
    );
    replaceActiveBuilding(nextBuilding, ['operations', 'governance', 'expenses']);
    return { ok: true };
  };

  const handleUpsertInventory = (
    item: Omit<InventoryItem, 'id'> & { id?: string },
    reason?: string
  ): ActionOutcome => {
    if (item.id) {
      const prev = activeBuilding.inventory.find((i) => i.id === item.id);
      if (!prev) return { ok: false, error: 'الصنف غير موجود.' };
      const updated: InventoryItem = { ...prev, ...item, id: prev.id };
      let nextBuilding: BuildingData = {
        ...activeBuilding,
        inventory: activeBuilding.inventory.map((i) => (i.id === prev.id ? updated : i)),
      };
      const sections: LedgerSectionId[] = ['operations'];
      if (activeRole === 'رئيس اتحاد الملاك') {
        const cleanReason = (reason ?? '').trim();
        if (cleanReason.length < 3) {
          return { ok: false, error: 'يرجى كتابة سبب التعديل (3 أحرف على الأقل).' };
        }
        const record = createOversightRecord({
          actorName,
          actionType: 'edit',
          entityType: 'inventory',
          entityId: prev.id,
          entityLabel: prev.name,
          reason: cleanReason,
          summary: `تعديل صنف المخزون "${updated.name}" (الكمية: ${updated.quantity})`,
          beforeSnapshot: prev,
          afterSnapshot: updated,
        });
        nextBuilding = appendOversightRecord(nextBuilding, record);
        sections.push('governance', 'expenses');
      }
      replaceActiveBuilding(nextBuilding, sections);
      return { ok: true };
    }
    const created: InventoryItem = {
      ...item,
      id: `inv-${Date.now()}`,
    };
    updateActiveBuilding(
      (b) => ({
        ...b,
        inventory: [...b.inventory, created],
      }),
      ['operations']
    );
    return { ok: true };
  };

  const handleDeleteInventory = (itemId: string, reason: string): ActionOutcome => {
    if (activeRole !== 'رئيس اتحاد الملاك') {
      return { ok: false, error: 'الحذف متاح لرئيس اتحاد الملاك فقط.' };
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'يرجى كتابة سبب الحذف (3 أحرف على الأقل).' };
    }
    const prev = activeBuilding.inventory.find((i) => i.id === itemId);
    if (!prev) return { ok: false, error: 'الصنف غير موجود.' };
    const record = createOversightRecord({
      actorName,
      actionType: 'delete',
      entityType: 'inventory',
      entityId: prev.id,
      entityLabel: prev.name,
      reason: cleanReason,
      summary: `حذف صنف المخزون "${prev.name}"`,
      beforeSnapshot: prev,
    });
    const nextBuilding = appendOversightRecord(
      {
        ...activeBuilding,
        inventory: activeBuilding.inventory.filter((i) => i.id !== itemId),
      },
      record
    );
    replaceActiveBuilding(nextBuilding, ['operations', 'governance', 'expenses']);
    return { ok: true };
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

  const handleUpsertMeeting = (
    meeting: Omit<MeetingAgendaItem, 'id' | 'votesYes' | 'votesNo' | 'votesAbstain'> & {
      id?: string;
    },
    reason?: string
  ): ActionOutcome => {
    if (meeting.id) {
      const prev = activeBuilding.meetings.find((m) => m.id === meeting.id);
      if (!prev) return { ok: false, error: 'البند غير موجود.' };
      const updated: MeetingAgendaItem = {
        ...prev,
        meetingTitle: meeting.meetingTitle,
        meetingDate: meeting.meetingDate,
        motionTitle: meeting.motionTitle,
        description: meeting.description,
        status: meeting.status,
      };
      let nextBuilding: BuildingData = {
        ...activeBuilding,
        meetings: activeBuilding.meetings.map((m) => (m.id === prev.id ? updated : m)),
      };
      const sections: LedgerSectionId[] = ['governance'];
      if (activeRole === 'رئيس اتحاد الملاك') {
        const cleanReason = (reason ?? '').trim();
        if (cleanReason.length < 3) {
          return { ok: false, error: 'يرجى كتابة سبب التعديل (3 أحرف على الأقل).' };
        }
        const record = createOversightRecord({
          actorName,
          actionType: 'edit',
          entityType: 'meeting',
          entityId: prev.id,
          entityLabel: prev.motionTitle,
          reason: cleanReason,
          summary: `تعديل بند تصويت "${updated.motionTitle}"`,
          beforeSnapshot: prev,
          afterSnapshot: updated,
        });
        nextBuilding = appendOversightRecord(nextBuilding, record);
        sections.push('expenses');
      }
      replaceActiveBuilding(nextBuilding, sections);
      return { ok: true };
    }
    const created: MeetingAgendaItem = {
      id: `mt-${Date.now()}`,
      meetingTitle: meeting.meetingTitle,
      meetingDate: meeting.meetingDate,
      motionTitle: meeting.motionTitle,
      description: meeting.description,
      status: meeting.status,
      votesYes: 0,
      votesNo: 0,
      votesAbstain: 0,
    };
    updateActiveBuilding(
      (b) => ({
        ...b,
        meetings: [created, ...b.meetings],
      }),
      ['governance']
    );
    return { ok: true };
  };

  const handleDeleteMeeting = (meetingId: string, reason: string): ActionOutcome => {
    if (activeRole !== 'رئيس اتحاد الملاك') {
      return { ok: false, error: 'الحذف متاح لرئيس اتحاد الملاك فقط.' };
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'يرجى كتابة سبب الحذف (3 أحرف على الأقل).' };
    }
    const prev = activeBuilding.meetings.find((m) => m.id === meetingId);
    if (!prev) return { ok: false, error: 'البند غير موجود.' };
    const record = createOversightRecord({
      actorName,
      actionType: 'delete',
      entityType: 'meeting',
      entityId: prev.id,
      entityLabel: prev.motionTitle,
      reason: cleanReason,
      summary: `حذف بند تصويت "${prev.motionTitle}"`,
      beforeSnapshot: prev,
    });
    const nextBuilding = appendOversightRecord(
      {
        ...activeBuilding,
        meetings: activeBuilding.meetings.filter((m) => m.id !== meetingId),
      },
      record
    );
    replaceActiveBuilding(nextBuilding, ['governance', 'expenses']);
    return { ok: true };
  };

  const handleAddInvitation = (
    inv: Omit<Invitation, 'id' | 'code' | 'status'>
  ) => {
    if (isSovereignLive && liveBuilding) {
      const roleMap: Record<string, string> = {
        'رئيس اتحاد الملاك': 'association_president',
        'أمين الصندوق': 'treasurer',
        'أمين الصندوق / المحاسب': 'treasurer',
        'عضو مجلس إدارة': 'manager',
        'عضو مجلس': 'manager',
        'مشرف / فني صيانة': 'maintenance_supervisor',
        'مالك شقة': 'owner',
        'مالك وحدة': 'owner',
        مالك: 'owner',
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

  const handleDeleteInvitation = (invitationId: string, reason: string): ActionOutcome => {
    if (activeRole !== 'رئيس اتحاد الملاك') {
      return { ok: false, error: 'الحذف متاح لرئيس اتحاد الملاك فقط.' };
    }
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      return { ok: false, error: 'يرجى كتابة سبب الحذف (3 أحرف على الأقل).' };
    }
    const prev = activeBuilding.invitations.find((i) => i.id === invitationId);
    if (!prev) return { ok: false, error: 'الدعوة غير موجودة.' };
    const record = createOversightRecord({
      actorName,
      actionType: 'delete',
      entityType: 'invitation',
      entityId: prev.id,
      entityLabel: `دعوة ${prev.code}`,
      reason: cleanReason,
      summary: `حذف دعوة الانضمام ${prev.code} (${prev.inviteeName || prev.unitCode})`,
      beforeSnapshot: prev,
    });
    const nextBuilding = appendOversightRecord(
      {
        ...activeBuilding,
        invitations: activeBuilding.invitations.filter((i) => i.id !== invitationId),
      },
      record
    );
    replaceActiveBuilding(nextBuilding, ['governance', 'expenses']);
    if (isSparkLive && liveBuilding) {
      void sparkDeleteInvite(liveBuilding.id, prev.code);
    }
    return { ok: true };
  };

  const handleReviewOversight = (params: {
    recordId: string;
    decision: 'approved' | 'objected';
    note?: string;
    rollback?: boolean;
  }): ActionOutcome => {
    const prevRecord = (activeBuilding.oversightLog ?? []).find((r) => r.id === params.recordId);
    const res = reviewOversightChange(activeBuilding, {
      ...params,
      reviewerRole: activeRole,
      reviewerName: actorName,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    const sections = Array.from(
      new Set<LedgerSectionId>([
        ...(res.data.affectedSections as LedgerSectionId[]),
        'governance',
        'expenses',
      ])
    );
    replaceActiveBuilding(res.building, sections, Boolean(res.data.restoredRoot));
    if (params.rollback && isSparkLive && liveBuilding && prevRecord?.beforeSnapshot) {
      if (prevRecord.entityType === 'ticket') {
        const snapTicket = prevRecord.beforeSnapshot as MaintenanceTicket;
        if (prevRecord.actionType === 'edit') {
          void sparkUpdateTicket(liveBuilding.id, snapTicket.id, {
            title: snapTicket.title,
            area: snapTicket.area,
            priority: snapTicket.priority,
            status: snapTicket.status,
            estimatedCostEgp: snapTicket.estimatedCostEgp,
          });
        } else if (prevRecord.actionType === 'delete') {
          void sparkCreateTicket({
            buildingId: liveBuilding.id,
            ticketCode: snapTicket.ticketCode,
            title: snapTicket.title,
            area: snapTicket.area,
            priority: snapTicket.priority,
            reportedBy: snapTicket.reportedBy,
            estimatedCostEgp: snapTicket.estimatedCostEgp,
          });
        }
      }
    }
    return { ok: true };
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
        mem.id === memberId ? { ...mem, role, updatedAt: getTodayIsoDate() } : mem
      ),
    }));
  };

  const handleJoinSuccess = async ({
    buildingId,
    role,
    unitCode,
    inviteCode,
    fullName,
    isLive,
    sparkLink,
  }: {
    buildingId: string;
    role: DemoRole;
    unitCode?: string;
    inviteCode?: string;
    fullName?: string;
    isLive?: boolean;
    sparkLink?: HubBuildingLink;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (isLive) {
      void refreshHubBuildings();
      if (sparkLink) {
        const openRes = await handleOpenLiveBuilding(sparkLink);
        if (openRes.ok) {
          setPendingJoinCode('');
          setPendingJoinBuildingId('');
          setPendingSovereignPayload(null);
          clearPendingJoinPersistence();
        }
        return openRes;
      }
      setPendingJoinCode('');
      setPendingJoinBuildingId('');
      setPendingSovereignPayload(null);
      clearPendingJoinPersistence();
      setActiveScreen('login');
      return { ok: true };
    }
    // A5: Mark demo invite as consumed (single-use in state + sessionStorage) and bind session to invited unit/owner
    const normalizedCode = inviteCode?.trim().toUpperCase();
    if (normalizedCode) {
      try {
        const raw = sessionStorage.getItem('mk_bm_consumed_demo_invites');
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        const nextList = Array.isArray(parsed)
          ? Array.from(new Set([...parsed.map(String), normalizedCode]))
          : [normalizedCode];
        sessionStorage.setItem('mk_bm_consumed_demo_invites', JSON.stringify(nextList));
      } catch {
        // Ignore storage restrictions
      }
      const usedAt = getTodayIsoDate();
      setBuildings((prev) =>
        prev.map((b) =>
          b.id === buildingId
            ? {
                ...b,
                invitations: b.invitations.map((inv) =>
                  inv.code.trim().toUpperCase() === normalizedCode
                    ? {
                        ...inv,
                        status: 'مستخدمة',
                        usedAt,
                        usedByName: fullName?.trim() || inv.inviteeName,
                      }
                    : inv
                ),
              }
            : b
        )
      );
    }
    const targetBldg = buildings.find((b) => b.id === buildingId);
    const targetUnit = targetBldg?.units.find((u) => u.code === unitCode);
    setActiveBuildingId(buildingId);
    setActiveRole(role);
    setJoinedDemoScope({
      buildingId,
      unitId: targetUnit?.id,
      ownerId: targetUnit?.ownerId || undefined,
      fullName: fullName?.trim() || undefined,
    });
    if (targetUnit) {
      setSelectedUnitId(targetUnit.id);
      if (targetUnit.ownerId) setSelectedOwnerId(targetUnit.ownerId);
    }
    setPendingJoinCode('');
    setPendingJoinBuildingId('');
    clearPendingJoinPersistence();
    setActiveScreen(
      role === 'مالك وحدة' || role === 'مستأجر' ? 'resident-home' : 'dashboard'
    );
    return { ok: true };
  };

  if (activeScreen === 'login') {
    return (
      <AuthEntryScreen
        hubConfigured={hubConfigured}
        hubUser={hubUser}
        hubBuildings={hubBuildings}
        hubBuildingsLoading={hubBuildingsLoading}
        hubBuildingsError={hubBuildingsError}
        onRetryHubBuildings={() => void refreshHubBuildings()}
        liveConnecting={liveConnecting}
        liveError={liveError}
        revocationNotice={revocationNotice}
        onDismissRevocation={() => setRevocationNotice(null)}
        onOpenLiveBuilding={(link) => void handleOpenLiveBuilding(link)}
        onSignOutLive={() => void handleSignOutLive()}
        demoBuildings={buildings}
        activeDemoBuildingId={activeBuilding.id}
        activeRole={activeRole}
        onSelectDemoBuilding={handleSwitchBuilding}
        onSelectRole={(role) => {
          setJoinedDemoScope(null);
          setActiveRole(role);
        }}
        onEnterDemo={() => {
          try {
            localStorage.removeItem(LAST_LIVE_BUILDING_KEY);
          } catch {
            // Ignore
          }
          setWizardStandalone(false);
          setWizardDemoReadOnly(true);
          setIsLiveMode(false);
          setActiveScreen(
            activeRole === 'مالك وحدة' || activeRole === 'مستأجر'
              ? 'resident-home'
              : 'dashboard'
          );
        }}
        onOpenWizard={(source) => {
          setJoinedDemoScope(null);
          setActiveRole('رئيس اتحاد الملاك');
          const fromDemo = source === 'demo';
          setWizardDemoReadOnly(fromDemo);
          setWizardStandalone(!hubUser && !fromDemo);
          setActiveScreen('onboarding-wizard');
        }}
        onOpenJoin={() => setActiveScreen('join-building')}
      />
    );
  }

  // Standalone Onboarding/Connector screen when opening a ?cfg= setup link (including malformed ?cfg=) or pre-login connector
  if (activeScreen === 'onboarding-wizard' && !isLiveMode && !hubUser && (hasInitialCfgParam || wizardStandalone)) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 sm:p-8 flex flex-col justify-center">
        <Suspense
          fallback={
            <div className="p-8 text-center text-sm text-slate-500">
              جارٍ تجهيز لوحة ربط المشروع...
            </div>
          }
        >
          <div className="max-w-3xl w-full mx-auto space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setPendingSovereignPayload(null);
                  setPendingSovereignError(null);
                  setPendingSovereignRaw('');
                  setWizardStandalone(false);
                  clearPendingJoinPersistence();
                  setActiveScreen('login');
                }}
                className="px-3.5 py-2 border border-slate-200 bg-white rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                العودة لشاشة الدخول
              </button>
            </div>
            <BuildingOnboardingWizardScreen
              liveHubUser={hubUser}
              isDemoReadOnly={wizardDemoReadOnly}
              existingBuildingNames={existingBuildingNames}
              initialSovereignPayload={pendingSovereignPayload}
              initialSovereignError={pendingSovereignError}
              initialSovereignRaw={pendingSovereignRaw}
              onCreateBuildingLocal={handleAddBuildingDemo}
              onLiveBuildingConfirmed={(createdLink) => {
                setPendingSovereignPayload(null);
                setPendingSovereignError(null);
                setPendingSovereignRaw('');
                clearPendingJoinPersistence();
                void refreshHubBuildings();
                if (createdLink) {
                  void handleOpenLiveBuilding(createdLink);
                }
              }}
              onNavigate={setActiveScreen}
            />
          </div>
        </Suspense>
      </div>
    );
  }

  // Direct standalone Join page (NO Demo chrome / "برج النيل" sidebar when opening an invite URL)
  if (activeScreen === 'join-building' && !isLiveMode) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 sm:p-8 flex flex-col justify-center">
        <Suspense
          fallback={
            <div className="p-8 text-center text-sm text-slate-500">
              جارٍ تجهيز شاشة الانضمام...
            </div>
          }
        >
          <JoinBuildingScreen
            buildings={buildings}
            liveHubUser={hubUser}
            initialBuildingId={pendingJoinBuildingId}
            initialInviteCode={pendingJoinCode}
            initialSovereignPayload={pendingSovereignPayload}
            initialSovereignError={pendingSovereignError}
            liveConnecting={liveConnecting}
            liveError={liveError}
            onJoinSuccess={handleJoinSuccess}
            onNavigate={(screen) => {
              if (screen === 'login') {
                setPendingJoinCode('');
                setPendingJoinBuildingId('');
                setPendingSovereignError(null);
                setPendingSovereignRaw('');
                clearPendingJoinPersistence();
              }
              setActiveScreen(screen);
            }}
          />
        </Suspense>
      </div>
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
      <Suspense
        fallback={
          <div className="p-8 text-center text-sm text-slate-500">
            جارٍ تحميل الشاشة...
          </div>
        }
      >
        {activeScreen === 'resident-home' && (
          <ResidentHomeScreen
            building={activeBuilding}
            activeRole={activeRole}
            allowedUnitIds={allowedUnitIds}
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
            isDemoReadOnly={!isLiveMode && (!hubUser || wizardDemoReadOnly)}
            existingBuildingNames={existingBuildingNames}
            initialSovereignPayload={pendingSovereignPayload}
            initialSovereignError={pendingSovereignError}
            initialSovereignRaw={pendingSovereignRaw}
            onCreateBuildingLocal={handleAddBuildingDemo}
            onLiveBuildingConfirmed={(createdLink) => {
              setPendingSovereignPayload(null);
              setPendingSovereignError(null);
              setPendingSovereignRaw('');
              clearPendingJoinPersistence();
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
            initialSovereignPayload={pendingSovereignPayload}
            initialSovereignError={pendingSovereignError}
            liveConnecting={liveConnecting}
            liveError={liveError}
            onJoinSuccess={handleJoinSuccess}
            onNavigate={(screen) => {
              if (screen === 'login') {
                setPendingJoinCode('');
                setPendingJoinBuildingId('');
                setPendingSovereignError(null);
                setPendingSovereignRaw('');
                clearPendingJoinPersistence();
              }
              setActiveScreen(screen);
            }}
          />
        )}

        {activeScreen === 'building-switcher' && (
          <BuildingSwitcherScreen
            buildings={buildings}
            activeBuildingId={activeBuilding.id}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            hubBuildings={hubBuildings}
            onOpenLiveBuilding={(link) => void handleOpenLiveBuilding(link)}
            onSwitchBuilding={handleSwitchBuilding}
            onNavigate={setActiveScreen}
            onAddBuildingDemo={handleAddBuildingDemo}
            onRenameBuilding={handleRenameBuilding}
            onArchiveBuilding={handleArchiveBuilding}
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
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onUpdateBuildingInfo={handleUpdateBuildingInfo}
          />
        )}

        {activeScreen === 'units' && (
          <UnitsScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onAddUnit={handleAddUnit}
            onUpdateUnit={handleUpdateUnit}
            onDeleteUnit={handleDeleteUnit}
            onRebalanceOwnershipShares={handleRebalanceOwnershipShares}
            onOpenUnitStatement={handleOpenUnitStatement}
            onOpenOwnerStatement={handleOpenOwnerStatement}
          />
        )}

        {activeScreen === 'owners' && (
          <OwnersScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onAddPerson={handleAddPerson}
            onUpdatePerson={handleUpdatePerson}
            onDeletePerson={handleDeletePerson}
            onOpenOwnerStatement={handleOpenOwnerStatement}
            onOpenUnitStatement={handleOpenUnitStatement}
          />
        )}

        {activeScreen === 'accounts' && (
          <FinancialAccountsScreen
            building={activeBuilding}
            activeRole={activeRole}
            onUpdateAccount={handleUpdateAccount}
          />
        )}

        {activeScreen === 'owner-statement' && (
          <OwnerStatementScreen
            building={activeBuilding}
            activeRole={activeRole}
            scopedOwnerId={scopedOwnerId}
            selectedOwnerId={selectedOwnerId}
            onSelectOwner={setSelectedOwnerId}
            onOpenUnitStatement={handleOpenUnitStatement}
          />
        )}

        {activeScreen === 'unit-statement' && (
          <UnitStatementScreen
            building={activeBuilding}
            activeRole={activeRole}
            allowedUnitIds={allowedUnitIds}
            selectedUnitId={selectedUnitId}
            onSelectUnit={setSelectedUnitId}
            onOpenOwnerStatement={handleOpenOwnerStatement}
          />
        )}

        {activeScreen === 'assessments' && (
          <AssessmentsScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onCreateAssessmentRun={handleCreateAssessmentRun}
            onSaveCustomDraft={handleSaveCustomDraft}
            onPresidentEditCharge={handlePresidentEditCharge}
            onPresidentDeleteCharge={handlePresidentDeleteCharge}
          />
        )}

        {activeScreen === 'income-expenses' && (
          <IncomeExpensesScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onAddEntry={handleAddIncomeExpense}
            onReverseEntry={handleReverseIncomeExpense}
            onPresidentEditEntry={handlePresidentEditIncomeExpense}
            onPresidentDeleteEntry={handlePresidentDeleteIncomeExpense}
            onApprovePendingExpense={handleApprovePendingExpense}
            onRejectPendingExpense={handleRejectPendingExpense}
            onUpsertBudgetLine={handleUpsertBudgetLine}
            onDeleteBudgetLine={handleDeleteBudgetLine}
          />
        )}

        {activeScreen === 'payments' && (
          <PaymentsScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            allowedUnitIds={allowedUnitIds}
            currentActorUid={currentActorUid}
            currentActorName={actorName}
            currentActorOwnerId={actorOwnedPersonId}
            onApproveSubmissionDemo={handleApproveSubmissionDemo}
            onRejectSubmissionDemo={handleRejectSubmissionDemo}
            onReverseReceipt={handleReverseReceipt}
            onPresidentDeleteSubmission={handlePresidentDeleteSubmission}
            onPresidentDeleteReceipt={handlePresidentDeleteReceipt}
          />
        )}

        {activeScreen === 'maintenance' && (
          <MaintenanceScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onAddTicket={handleAddTicket}
            onCycleTicketStatus={handleCycleTicketStatus}
            onEditTicket={handleEditTicket}
            onDeleteTicket={handleDeleteTicket}
          />
        )}

        {activeScreen === 'suppliers' && (
          <SuppliersInventoryScreen
            building={activeBuilding}
            activeRole={activeRole}
            onAdjustInventory={handleAdjustInventory}
            onUpsertSupplier={handleUpsertSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            onUpsertInventory={handleUpsertInventory}
            onDeleteInventory={handleDeleteInventory}
          />
        )}

        {activeScreen === 'meetings' && (
          <MeetingsVotingScreen
            building={activeBuilding}
            activeRole={activeRole}
            onCastVote={handleCastVote}
            onUpsertMeeting={handleUpsertMeeting}
            onDeleteMeeting={handleDeleteMeeting}
          />
        )}

        {activeScreen === 'invitations' && (
          <InvitationsQrScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            sovereignDeliveryCode={activeSovereignDeliveryCode}
            onAddInvitation={handleAddInvitation}
            onDeleteInvitation={handleDeleteInvitation}
          />
        )}

        {activeScreen === 'reports' && (
          <ReportsCenterScreen building={activeBuilding} isLiveMode={isLiveMode} />
        )}

        {activeScreen === 'settings' && (
          <SettingsMembershipScreen
            building={activeBuilding}
            activeRole={activeRole}
            isLiveMode={isLiveMode}
            onChangeDefaultMethod={handleChangeDefaultMethod}
            onChangeBankOverdraftPolicy={handleChangeBankOverdraftPolicy}
            onUpdateExpenseApprovalPolicy={handleUpdateExpenseApprovalPolicy}
            onChangeAutoApplyAdvanceCredits={handleChangeAutoApplyAdvanceCredits}
            onToggleMemberStatus={handleToggleMemberStatus}
            onChangeMemberRole={handleChangeMemberRole}
            onReviewOversight={handleReviewOversight}
          />
        )}
      </Suspense>
    </Layout>
  );
};

export default App;
