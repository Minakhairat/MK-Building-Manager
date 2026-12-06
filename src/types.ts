export type ScreenId =
  | 'login'
  | 'building-switcher'
  | 'resident-home'
  | 'onboarding-wizard'
  | 'join-building'
  | 'dashboard'
  | 'buildings'
  | 'units'
  | 'owners'
  | 'accounts'
  | 'owner-statement'
  | 'unit-statement'
  | 'assessments'
  | 'income-expenses'
  | 'payments'
  | 'maintenance'
  | 'suppliers'
  | 'meetings'
  | 'invitations'
  | 'reports'
  | 'settings';

export type DemoRole =
  | 'رئيس اتحاد الملاك'
  | 'أمين الصندوق'
  | 'عضو مجلس إدارة'
  | 'مالك وحدة'
  | 'مستأجر';

export const PRESET_UNIT_TYPES = [
  'سكني',
  'إداري',
  'تجاري',
  'جراج',
  'محل',
  'مخزن',
] as const;

export type UnitType = (typeof PRESET_UNIT_TYPES)[number] | (string & {});
export type UnitStatus = 'مشغولة بالمالك' | 'مؤجرة' | 'شاغرة';
export type AllocationMethod = 'equal' | 'area' | 'ownership' | 'actual' | 'custom';
export type FinancialAccountId = 'cash' | 'bank' | 'reserve';
export type BankOverdraftPolicy = 'block' | 'warn_with_authorization';

export interface OverdraftPolicyConfig {
  cash: 'block';
  bank: BankOverdraftPolicy;
  reserve: 'block';
}

export interface ExpenseApprovalPolicyConfig {
  enabled: boolean;
  /** Expenses strictly above this threshold (in piasters) require dual-control approval */
  dualControlThresholdMinor: number;
}

export interface BudgetLine {
  id: string;
  fiscalYear: string; // e.g. '2026'
  category: string;
  plannedMinor: number;
  plannedEgp: number;
  notes?: string;
}

export interface PaymentAllocationRecord {
  id: string;
  source: 'receipt' | 'advance_credit';
  receiptId?: string;
  chargeId: string;
  unitId: string;
  amountMinor: number;
  amountEgp: number;
  allocatedAt: string;
  reversed?: boolean;
  reversedAt?: string;
}

export interface Person {
  id: string;
  name: string;
  role: 'مالك' | 'مستأجر' | 'مالك ومقيم';
  phone: string;
  email: string;
  nationalIdMasked: string;
  notes?: string;
}

export interface Unit {
  id: string;
  code: string;
  floor: string;
  type: UnitType;
  areaSqm: number;
  ownershipSharePct: number;
  ownerId: string;
  tenantId?: string;
  status: UnitStatus;
  monthlyBaseDuesEgp: number;
}

export interface ChargeItem {
  id: string;
  assessmentRunId?: string;
  unitId: string;
  period: string; // canonical 'YYYY-MM'
  title: string;
  category: 'اشتراك شهري' | 'صيانة مصاعد' | 'حراسة ونظافة' | 'تسوية خاصة';
  method: AllocationMethod;
  amountEgp: number;
  amountMinor?: number; // exact integer piasters
  dueDate: string;
  createdAt: string;
}

export interface AssessmentRunRecord {
  assessmentRunId: string;
  title: string;
  category: ChargeItem['category'];
  period: string;
  method: AllocationMethod;
  totalAmountMinor: number;
  chargeIds: string[];
  createdAt: string;
  actorRole: string;
  demoOnly: true;
}

export interface CustomAllocationDraft {
  id: string;
  title: string;
  category: ChargeItem['category'];
  period: string;
  targetAmountMinor: number;
  amountsMinorByUnit: Record<string, number>;
  updatedAt: string;
}

export interface PaymentSubmission {
  id: string;
  unitId: string;
  ownerId: string;
  period: string;
  amountEgp: number;
  amountMinor?: number;
  method: 'تحويل بنكي' | 'إنستاباي' | 'نقدي للصندوق';
  referenceNumber: string;
  submittedAt: string;
  status: 'قيد المراجعة' | 'بانتظار الاعتماد الثاني' | 'معتمد' | 'مرفوض';
  accountId: FinancialAccountId;
  notes?: string;
  rejectionReason?: string;
  submittedByUid?: string;
  submittedByRole?: string;
  submittedByName?: string;
  firstApprovedByUid?: string;
  firstApprovedByRole?: string;
  firstApprovedByName?: string;
  firstApprovedAt?: string;
  secondApprovedByUid?: string;
  secondApprovedByRole?: string;
  secondApprovedByName?: string;
  secondApprovedAt?: string;
  reopenedFromReversalId?: string;
  proofPreviewDataUrl?: string;
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  fiscalYear?: string;
  sequenceNumber?: number;
  submissionId?: string;
  unitId: string;
  ownerId: string;
  period: string; // billing period reference (may span multiple months)
  amountEgp: number;
  amountMinor?: number;
  accountId: FinancialAccountId;
  method: 'تحويل بنكي' | 'إنستاباي' | 'نقدي للصندوق';
  issuedAt: string; // cash transaction date YYYY-MM-DD
  issuedBy: string;
  isReversal?: boolean;
  reversesReceiptId?: string;
  reversedByReceiptId?: string;
  reversalReason?: string;
  reversedAt?: string;
  allocationManaged?: boolean;
}

export interface ExpenseIncomeEntry {
  id: string;
  type: 'مصروف' | 'إيراد متنوع';
  category: string;
  description: string;
  amountEgp: number;
  amountMinor?: number;
  date: string;
  accountId: FinancialAccountId;
  supplierName?: string;
  reference: string;
  status?: 'posted' | 'posted_paid' | 'pending_approval' | 'rejected' | 'reversed';
  isReversal?: boolean;
  reversesEntryId?: string;
  reversedByEntryId?: string;
  reversalReason?: string;
  actorRole?: string;
  createdByRole?: string;
  approvedByRole?: string;
  approvedAt?: string;
  rejectedByRole?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  createdAtIso?: string;
  overdraftAuthorizedBy?: string;
  overdraftReason?: string;
}

export interface DemoAuditEvent {
  id: string;
  timestamp: string;
  actorRole: string;
  action:
    | 'ASSESSMENT_POSTED'
    | 'CUSTOM_DRAFT_SAVED'
    | 'INCOME_EXPENSE_POSTED'
    | 'INCOME_EXPENSE_REVERSED'
    | 'EXPENSE_SUBMITTED_FOR_APPROVAL'
    | 'EXPENSE_APPROVED'
    | 'EXPENSE_REJECTED'
    | 'BANK_OVERDRAFT_AUTHORIZED'
    | 'PAYMENT_FIRST_APPROVED'
    | 'RECEIPT_ISSUED'
    | 'RECEIPT_REVERSED'
    | 'PAYMENT_ALLOCATED'
    | 'ADVANCE_CREDIT_APPLIED'
    | 'BUDGET_LINE_SAVED'
    | 'BUDGET_LINE_DELETED'
    | 'OVERDRAFT_POLICY_UPDATED'
    | 'APPROVAL_POLICY_UPDATED'
    | 'AUTO_APPLY_CREDIT_UPDATED'
    | 'PRESIDENT_OVERSIGHT_EDIT'
    | 'PRESIDENT_OVERSIGHT_DELETE'
    | 'OVERSIGHT_REVIEWED'
    | 'OVERSIGHT_ROLLED_BACK';
  targetEntityId: string;
  reason?: string;
  details: string;
  demoOnly: true;
}

export type OversightEntityType =
  | 'building'
  | 'unit'
  | 'person'
  | 'charge'
  | 'assessment_run'
  | 'income_expense'
  | 'payment_submission'
  | 'receipt'
  | 'account'
  | 'budget'
  | 'ticket'
  | 'supplier'
  | 'inventory'
  | 'meeting'
  | 'invitation'
  | 'membership';

export type OversightReviewStatus = 'pending' | 'approved' | 'objected';

export interface OversightReviewerDecision {
  status: OversightReviewStatus;
  reviewerRole: 'أمين الصندوق' | 'عضو مجلس إدارة';
  reviewerName?: string;
  note?: string;
  reviewedAt?: string;
}

export interface OversightChangeRecord {
  id: string;
  timestamp: string;
  actorRole: 'رئيس اتحاد الملاك';
  actorName: string;
  actionType: 'edit' | 'delete';
  entityType: OversightEntityType;
  entityId: string;
  entityLabel: string;
  reason: string;
  summary: string;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
  treasurerReview: OversightReviewerDecision;
  boardReview: OversightReviewerDecision;
  rolledBack?: boolean;
  rolledBackAt?: string;
  rolledBackByRole?: string;
  rollbackNote?: string;
}

export interface MaintenanceTicket {
  id: string;
  ticketCode: string;
  title: string;
  unitCode?: string;
  area: string;
  priority: 'عاجلة' | 'متوسطة' | 'عادية';
  status: 'مفتوحة' | 'قيد التنفيذ' | 'مغلقة';
  reportedBy: string;
  createdAt: string;
  estimatedCostEgp: number;
  photoDataUrl?: string;
  assignedTo?: string;
  closedAt?: string;
  updatedAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  service: string;
  phone: string;
  contractType: string;
  monthlyRetainerEgp: number;
  status: 'نشط' | 'مؤجل';
}

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unitLabel: string;
  minThreshold: number;
  location: string;
}

export interface MeetingAgendaItem {
  id: string;
  meetingTitle: string;
  meetingDate: string;
  motionTitle: string;
  description: string;
  votesYes: number;
  votesNo: number;
  votesAbstain: number;
  userVote?: 'yes' | 'no' | 'abstain';
  status: 'التصويت مفتوح' | 'مغلق';
}

export interface Invitation {
  id: string;
  code: string;
  inviteeName: string;
  phone: string;
  unitCode: string;
  role: DemoRole | 'مالك' | 'عضو مجلس';
  expiresAt: string;
  status: 'نشطة' | 'مستخدمة';
  usedAt?: string;
  usedByName?: string;
  usedByUid?: string;
}

export interface BuildingMembership {
  id: string;
  name: string;
  inviteeName?: string;
  email?: string;
  role: DemoRole;
  unitSummary: string;
  status: 'نشط' | 'موقوف';
  joinedAt?: string;
  updatedAt?: string;
}

export type CurrencyCode =
  | 'EGP'
  | 'SAR'
  | 'AED'
  | 'KWD'
  | 'QAR'
  | 'BHD'
  | 'OMR'
  | 'JOD'
  | 'USD'
  | 'EUR';

export interface BuildingData {
  id: string;
  name: string;
  district: string;
  city: string;
  address: string;
  associationName: string;
  archived?: boolean;
  totalFloors: number;
  builtYear: number;
  currency: CurrencyCode;
  defaultAllocationMethod: AllocationMethod;
  receiptPrefix: string;
  receiptSeqPad: number;
  receiptSequences: Record<string, number>;
  overdraftPolicy: OverdraftPolicyConfig;
  expenseApprovalPolicy: ExpenseApprovalPolicyConfig;
  autoApplyAdvanceCredits: boolean;
  openingBalances: Record<FinancialAccountId, number>;
  accountMeta: Record<
    FinancialAccountId,
    { label: string; subtitle: string; institution: string }
  >;
  people: Person[];
  units: Unit[];
  charges: ChargeItem[];
  assessmentRuns: AssessmentRunRecord[];
  assessmentDrafts: CustomAllocationDraft[];
  paymentSubmissions: PaymentSubmission[];
  receipts: Receipt[];
  paymentAllocations: PaymentAllocationRecord[];
  incomeExpenses: ExpenseIncomeEntry[];
  budgetLines: BudgetLine[];
  auditLog: DemoAuditEvent[];
  oversightLog?: OversightChangeRecord[];
  tickets: MaintenanceTicket[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  meetings: MeetingAgendaItem[];
  invitations: Invitation[];
  memberships: BuildingMembership[];
}
