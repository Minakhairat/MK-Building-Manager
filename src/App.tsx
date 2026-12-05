import React, { useState } from 'react';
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
  LoginScreen,
} from './screens/EntryAndBuildingsScreens';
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

  const activeBuilding =
    buildings.find((b) => b.id === activeBuildingId) ?? buildings[0];

  const updateActiveBuilding = (updater: (b: BuildingData) => BuildingData) => {
    setBuildings((prev) =>
      prev.map((b) => (b.id === activeBuilding.id ? updater(b) : b))
    );
  };

  const replaceActiveBuilding = (nextBuilding: BuildingData) => {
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
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleUpdateUnit = (unit: Unit): ActionOutcome => {
    const res = updateUnitInBuilding(activeBuilding, unit);
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleAddPerson = (person: Omit<Person, 'id'>) => {
    updateActiveBuilding((b) => ({
      ...b,
      people: [...b.people, { ...person, id: `p-${Date.now()}` }],
    }));
  };

  const handleUpdatePerson = (person: Person) => {
    updateActiveBuilding((b) => ({
      ...b,
      people: b.people.map((p) => (p.id === person.id ? person : p)),
    }));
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
    const res = applyAssessmentRun(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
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
    replaceActiveBuilding(res.building);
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
    const res = postIncomeExpenseEntry(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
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
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleApproveSubmissionDemo = (submissionId: string): ActionOutcome => {
    const res = approvePaymentSubmission(activeBuilding, {
      submissionId,
      issuedAt: getTodayIsoDate(),
      issuedBy: `${activeRole} (تجريبي)`,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleRejectSubmissionDemo = (submissionId: string, reason: string) => {
    updateActiveBuilding((b) => ({
      ...b,
      paymentSubmissions: b.paymentSubmissions.map((s) =>
        s.id === submissionId
          ? { ...s, status: 'مرفوض', rejectionReason: reason }
          : s
      ),
    }));
  };

  const handleApprovePendingExpense = (entryId: string): ActionOutcome => {
    const res = approvePendingExpense(activeBuilding, {
      entryId,
      approverRole: activeRole,
      approvedDate: getTodayIsoDate(),
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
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
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleUpsertBudgetLine = (payload: {
    id?: string;
    fiscalYear: string;
    category: string;
    plannedAmountInput: number | string;
    notes?: string;
  }): ActionOutcome => {
    const res = upsertBudgetLine(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleDeleteBudgetLine = (budgetLineId: string): ActionOutcome => {
    const res = deleteBudgetLine(activeBuilding, {
      budgetLineId,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleReverseReceipt = (payload: {
    receiptId: string;
    reason: string;
    date?: string;
  }): ActionOutcome => {
    const res = reverseReceipt(activeBuilding, {
      ...payload,
      actorRole: activeRole,
    });
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    replaceActiveBuilding(res.building);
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
    replaceActiveBuilding(res.building);
    return { ok: true };
  };

  const handleChangeAutoApplyAdvanceCredits = (enabled: boolean) => {
    replaceActiveBuilding(
      updateAutoApplyAdvanceCredits(activeBuilding, enabled, activeRole)
    );
  };

  const handleAddTicket = (
    ticket: Omit<MaintenanceTicket, 'id' | 'ticketCode'>
  ) => {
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
    updateActiveBuilding((b) => ({
      ...b,
      tickets: b.tickets.map((t) =>
        t.id === ticketId ? { ...t, status: nextMap[t.status] } : t
      ),
    }));
  };

  const handleAdjustInventory = (itemId: string, delta: number) => {
    updateActiveBuilding((b) => ({
      ...b,
      inventory: b.inventory.map((inv) =>
        inv.id === itemId
          ? { ...inv, quantity: Math.max(0, inv.quantity + delta) }
          : inv
      ),
    }));
  };

  const handleCastVote = (
    meetingId: string,
    vote: 'yes' | 'no' | 'abstain'
  ) => {
    updateActiveBuilding((b) => ({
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
    }));
  };

  const handleAddInvitation = (
    inv: Omit<Invitation, 'id' | 'code' | 'status'>
  ) => {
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
    updateActiveBuilding((b) => ({ ...b, defaultAllocationMethod: method }));
  };

  const handleChangeBankOverdraftPolicy = (policy: BankOverdraftPolicy) => {
    replaceActiveBuilding(
      updateBankOverdraftPolicy(activeBuilding, policy, activeRole)
    );
  };

  const handleToggleMemberStatus = (memberId: string) => {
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
    updateActiveBuilding((b) => ({
      ...b,
      memberships: b.memberships.map((mem) =>
        mem.id === memberId ? { ...mem, role } : mem
      ),
    }));
  };

  if (activeScreen === 'login') {
    return (
      <LoginScreen
        buildings={buildings}
        activeBuildingId={activeBuilding.id}
        activeRole={activeRole}
        onSelectBuilding={handleSwitchBuilding}
        onSelectRole={setActiveRole}
        onEnterApp={() => setActiveScreen('dashboard')}
      />
    );
  }

  return (
    <Layout
      activeScreen={activeScreen}
      onNavigate={setActiveScreen}
      activeBuilding={activeBuilding}
      activeRole={activeRole}
    >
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
            updateActiveBuilding((b) => ({ ...b, ...patch }))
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
