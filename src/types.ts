export type ScreenId =
  | 'login'
  | 'building-switcher'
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
  | 'مالك وحدة';

export type UnitType = 'سكني' | 'إداري' | 'تجاري';
export type UnitStatus = 'مشغولة بالمالك' | 'مؤجرة' | 'شاغرة';
export type AllocationMethod = 'equal' | 'area' | 'ownership' | 'actual' | 'custom';
export type FinancialAccountId = 'cash' | 'bank' | 'reserve';
export type BankOverdraftPolicy = 'block' | 'warn_with_authorization';

export interface OverdraftPolicyConfig {
  cash: 'block';
  bank: BankOverdraftPolicy;
  reserve: 'block';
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
  status: 'قيد المراجعة' | 'معتمد' | 'مرفوض';
  accountId: FinancialAccountId;
  notes?: string;
  rejectionReason?: string;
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
  status?: 'posted' | 'reversed';
  isReversal?: boolean;
  reversesEntryId?: string;
  reversedByEntryId?: string;
  reversalReason?: string;
  actorRole?: string;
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
    | 'BANK_OVERDRAFT_AUTHORIZED'
    | 'RECEIPT_ISSUED'
    | 'OVERDRAFT_POLICY_UPDATED';
  targetEntityId: string;
  reason?: string;
  details: string;
  demoOnly: true;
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
  role: 'مالك' | 'مستأجر' | 'عضو مجلس';
  expiresAt: string;
  status: 'نشطة' | 'مستخدمة';
}

export interface BuildingMembership {
  id: string;
  name: string;
  role: DemoRole;
  unitSummary: string;
  status: 'نشط' | 'موقوف';
}

export interface BuildingData {
  id: string;
  name: string;
  district: string;
  city: string;
  address: string;
  associationName: string;
  totalFloors: number;
  builtYear: number;
  currency: 'EGP';
  defaultAllocationMethod: AllocationMethod;
  receiptPrefix: string;
  receiptSeqPad: number;
  receiptSequences: Record<string, number>;
  overdraftPolicy: OverdraftPolicyConfig;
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
  incomeExpenses: ExpenseIncomeEntry[];
  auditLog: DemoAuditEvent[];
  tickets: MaintenanceTicket[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  meetings: MeetingAgendaItem[];
  invitations: Invitation[];
  memberships: BuildingMembership[];
}
