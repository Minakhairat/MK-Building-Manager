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
  unitId: string;
  period: string; // e.g. '2026-12'
  title: string;
  category: 'اشتراك شهري' | 'صيانة مصاعد' | 'حراسة ونظافة' | 'تسوية خاصة';
  method: AllocationMethod;
  amountEgp: number;
  dueDate: string;
  createdAt: string;
}

export interface PaymentSubmission {
  id: string;
  unitId: string;
  ownerId: string;
  period: string;
  amountEgp: number;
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
  submissionId?: string;
  unitId: string;
  ownerId: string;
  period: string;
  amountEgp: number;
  accountId: FinancialAccountId;
  method: 'تحويل بنكي' | 'إنستاباي' | 'نقدي للصندوق';
  issuedAt: string;
  issuedBy: string;
}

export interface ExpenseIncomeEntry {
  id: string;
  type: 'مصروف' | 'إيراد متنوع';
  category: string;
  description: string;
  amountEgp: number;
  date: string;
  accountId: FinancialAccountId;
  supplierName?: string;
  reference: string;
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
  openingBalances: Record<FinancialAccountId, number>;
  accountMeta: Record<
    FinancialAccountId,
    { label: string; subtitle: string; institution: string }
  >;
  people: Person[];
  units: Unit[];
  charges: ChargeItem[];
  paymentSubmissions: PaymentSubmission[];
  receipts: Receipt[];
  incomeExpenses: ExpenseIncomeEntry[];
  tickets: MaintenanceTicket[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  meetings: MeetingAgendaItem[];
  invitations: Invitation[];
  memberships: BuildingMembership[];
}
