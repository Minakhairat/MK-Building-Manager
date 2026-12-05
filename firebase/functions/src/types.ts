export type TenantRole =
  | 'association_president'
  | 'treasurer'
  | 'manager'
  | 'auditor'
  | 'owner'
  | 'tenant';

export type MemberStatus = 'active' | 'pending_approval' | 'suspended' | 'revoked';

export interface TenantMemberDoc {
  schemaVersion: 1;
  globalUid: string;
  fullName: string;
  email?: string;
  role: TenantRole;
  status: MemberStatus;
  sessionEpoch: number;
  permissions: {
    canViewBuildingLedgerSummary: boolean;
    canViewReserveFund: boolean;
    canSubmitPaymentProof: boolean;
    canApprovePayments: boolean;
    canManageUnitsAndMembers: boolean;
    canManageExpenses: boolean;
    canManageMaintenance: boolean;
  };
  revokedAt?: string;
  revocationReason?: string;
  updatedAt: string;
}

export interface UnitAccessDoc {
  unitId: string;
  memberUid: string;
  accessType: 'owner' | 'tenant';
  shareBps: number;
  isActive: boolean;
  visibleLiabilityClasses: ('occupant_payable' | 'owner_only')[];
}

export interface TenantMetadataDoc {
  schemaVersion: 1;
  rulesVersion: string;
  functionsVersion: string;
  buildingId: string;
  currencyCode: string;
  currencyDecimals: number;
  receiptPrefix: string;
  receiptSeqPad: number;
  completedAssessmentCount: number;
  bankOverdraftPolicy: 'block' | 'warn_with_authorization';
  autoApplyAdvanceCredit: boolean;
  expenseApprovalPolicy: {
    enabled: boolean;
    dualControlThresholdMinor: number;
  };
  maintenanceMode: boolean;
  invitePepper: string;
  ownerBootstrapLocked?: boolean;
}

export interface UnitDoc {
  unitId: string;
  unitCode: string;
  areaMilliSqm: number;
  ownershipShareBps: number;
  occupancyStatus: 'occupied_by_owner' | 'leased' | 'vacant';
  isActive: boolean;
  unpaidChargesMinor: number;
  advanceCreditMinor: number;
}

export interface FinancialAccountDoc {
  accountId: string;
  code: string;
  category: 'cash' | 'bank' | 'reserve' | 'receivable' | 'liability' | 'revenue' | 'expense' | 'fund';
  balanceMinor: number;
  isActive: boolean;
}

export interface AssessmentDoc {
  assessmentId: string;
  assessmentRunId: string;
  title: string;
  billingPeriod: string;
  dueDate: string;
  liabilityClass: 'owner_only' | 'occupant_payable';
  allocationMethod: 'equal' | 'area_sqm' | 'ownership_weight' | 'custom_override';
  totalTargetMinor: number;
  expectedUnitCount: number;
  postedUnitCount: number;
  status: 'posting_in_progress' | 'posted';
  createdByUid: string;
  postedAt?: string;
}

export interface UnitChargeDoc {
  chargeId: string;
  assessmentId: string;
  unitId: string;
  unitCodeSnapshot: string;
  billingPeriod: string;
  dueDate: string;
  liabilityClass: 'owner_only' | 'occupant_payable';
  amountMinor: number;
  paidMinor: number;
  remainingMinor: number;
  status: 'unpaid' | 'partially_paid' | 'paid' | 'reversed';
  postingState: 'posting_in_progress' | 'posted';
  createdAt: string;
}

export interface PaymentSubmissionAlloc {
  unitId: string;
  claimedMinor: number;
  preferredChargeIds?: string[];
}

export interface PaymentSubmissionDoc {
  submissionId: string;
  submittedByUid: string;
  unitAllocations: PaymentSubmissionAlloc[];
  totalClaimedMinor: number;
  targetAccountId: 'cash' | 'bank';
  transferReference: string;
  transferDate: string;
  status: 'submitted' | 'under_review' | 'approved' | 'rejected';
  reviewedByUid?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  resultingPaymentIds?: string[];
  createdAt: string;
}

export interface PaymentTransactionDoc {
  paymentId: string;
  paymentBatchId: string;
  receiptNumber: string;
  receiptSeq: number;
  fiscalYear: string;
  unitId: string;
  payerUid: string;
  submissionId?: string;
  destinationAccountId: 'cash' | 'bank';
  amountMinor: number;
  allocatedMinor: number;
  advanceCreditMinor: number;
  paymentDate: string;
  postedAt: string;
  postedByUid: string;
  idempotencyKey: string;
  reversalStatus: 'none' | 'reversed';
  reversedByTransactionId?: string;
  reversalReason?: string;
}

export interface PaymentAllocationDoc {
  allocationId: string;
  paymentId: string;
  unitId: string;
  chargeId: string;
  amountMinor: number;
  source: 'payment' | 'advance_credit';
  isReversed: boolean;
  createdAt: string;
}

export interface UnitCreditDoc {
  unitId: string;
  availableCreditMinor: number;
  updatedAt: string;
}

export interface ExpenseDoc {
  expenseId: string;
  category: string;
  description: string;
  amountMinor: number;
  paymentAccountId: 'cash' | 'bank' | 'reserve';
  incurredDate: string;
  status: 'pending_approval' | 'posted_paid' | 'rejected' | 'reversed';
  createdByUid: string;
  createdByRole: TenantRole;
  approvedByUid?: string;
  approvedAt?: string;
  rejectedByUid?: string;
  rejectionReason?: string;
  reversesExpenseId?: string;
  reversedByExpenseId?: string;
  reversalReason?: string;
  createdAt: string;
}

export interface BudgetLineDoc {
  budgetId: string;
  fiscalYear: string;
  category: string;
  plannedMinor: number;
  updatedByUid: string;
  updatedAt: string;
}

export interface FiscalPeriodDoc {
  periodId: string; // YYYY-MM
  status: 'open' | 'soft_closed' | 'closed';
  closedAt?: string;
  closedByUid?: string;
  trialBalanceHash?: string;
}

export interface LedgerLine {
  accountId: string;
  unitId?: string;
  debitMinor: number;
  creditMinor: number;
}

export interface LedgerEntryDoc {
  entryId: string;
  transactionType:
    | 'assessment'
    | 'payment'
    | 'credit_apply'
    | 'expense'
    | 'reversal'
    | 'adjustment'
    | 'period_close';
  postingDate: string;
  postedAt: string;
  actorUid: string;
  description: string;
  lines: LedgerLine[];
  reversesEntryId?: string;
  idempotencyKey: string;
}

export interface ReceiptCounterDoc {
  fiscalYear: string;
  prefix: string;
  padWidth: number;
  nextSeq: number;
  updatedAt: string;
}

export interface IdempotencyRecordDoc {
  key: string;
  operation: string;
  status: 'completed';
  response: Record<string, unknown>;
  createdAt: string;
}

export interface InviteDoc {
  inviteId: string;
  codeHash: string;
  intendedRole: TenantRole;
  unitIds: string[];
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  status: 'active' | 'exhausted' | 'revoked';
  requiresAdminApproval: boolean;
  createdByUid: string;
  createdAt: string;
}

export interface AuditLogDoc {
  auditId: string;
  action: string;
  actorUid: string;
  actorRoleSnapshot: TenantRole;
  timestamp: string;
  idempotencyKey?: string;
  targetCollection: string;
  targetDocId: string;
  reason?: string;
  metadata?: Record<string, unknown>;
}

export interface TxContext {
  get<T>(collection: string, docId: string): Promise<T | null>;
  list<T>(collection: string, predicate?: (doc: T) => boolean): Promise<T[]>;
  set<T>(collection: string, docId: string, data: T): void;
}

export interface TransactionalStore {
  runTransaction<R>(fn: (tx: TxContext) => Promise<R>): Promise<R>;
}

export interface LedgerActionResult<T = Record<string, unknown>> {
  ok: boolean;
  code?: string;
  error?: string;
  replayed?: boolean;
  data?: T;
}
