import React, { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import type { BuildingData, Person, Unit, UnitStatus, UnitType } from '../types';
import type { ActionOutcome } from '../App';
import {
  computeOwnerConsolidated,
  computeUnitFinancials,
  formatEgp,
} from '../utils/calculations';

export const UnitsScreen: React.FC<{
  building: BuildingData;
  onAddUnit: (unit: Omit<Unit, 'id'>) => ActionOutcome;
  onUpdateUnit: (unit: Unit) => ActionOutcome;
  onOpenUnitStatement: (unitId: string) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
}> = ({
  building,
  onAddUnit,
  onUpdateUnit,
  onOpenUnitStatement,
  onOpenOwnerStatement,
}) => {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'الكل' | UnitType>('الكل');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    building.units[0]?.id ?? ''
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);

  const [code, setCode] = useState('');
  const [floor, setFloor] = useState('الأول');
  const [type, setType] = useState<UnitType>('سكني');
  const [areaSqm, setAreaSqm] = useState('150');
  const [ownershipSharePct, setOwnershipSharePct] = useState('10');
  const [ownerId, setOwnerId] = useState(building.people[0]?.id ?? '');
  const [status, setStatus] = useState<UnitStatus>('مشغولة بالمالك');
  const [monthlyBaseDuesEgp, setMonthlyBaseDuesEgp] = useState('1500');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedUnitId(building.units[0]?.id ?? '');
    setOwnerId(building.people[0]?.id ?? '');
    setFormError(null);
  }, [building.id]);

  const openAddModal = () => {
    setEditingUnit(null);
    setCode('');
    setFloor('الرابع');
    setType('سكني');
    setAreaSqm('160');
    setOwnershipSharePct('8.5');
    setOwnerId(building.people[0]?.id ?? '');
    setStatus('مشغولة بالمالك');
    setMonthlyBaseDuesEgp('1600');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (u: Unit) => {
    setEditingUnit(u);
    setCode(u.code);
    setFloor(u.floor);
    setType(u.type);
    setAreaSqm(String(u.areaSqm));
    setOwnershipSharePct(String(u.ownershipSharePct));
    setOwnerId(u.ownerId);
    setStatus(u.status);
    setMonthlyBaseDuesEgp(String(u.monthlyBaseDuesEgp));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: Omit<Unit, 'id'> = {
      code: code.trim(),
      floor: floor.trim() || 'الأول',
      type,
      areaSqm: Number(areaSqm),
      ownershipSharePct: Number(ownershipSharePct),
      ownerId: ownerId || building.people[0]?.id || '',
      status,
      monthlyBaseDuesEgp: Number(monthlyBaseDuesEgp),
    };
    const outcome = editingUnit
      ? onUpdateUnit({ ...editingUnit, ...payload })
      : onAddUnit(payload);
    if (!outcome.ok) {
      setFormError(outcome.error ?? 'تعذر حفظ بيانات الوحدة.');
      return;
    }
    setModalOpen(false);
  };

  const filtered = building.units.filter((u) => {
    if (typeFilter !== 'الكل' && u.type !== typeFilter) return false;
    const owner = building.people.find((p) => p.id === u.ownerId);
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      u.code.toLowerCase().includes(q) ||
      u.floor.toLowerCase().includes(q) ||
      (owner?.name ?? '').toLowerCase().includes(q)
    );
  });

  const detail = computeUnitFinancials(
    building,
    selectedUnitId || building.units[0]?.id || ''
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            إدارة الوحدات
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            انقر على أي وحدة لمعاينة تفاصيلها المالية والانتقال لكشف حسابها المستقل.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة وحدة</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث برمز الوحدة أو الدور أو اسم المالك..."
            className="w-full pr-9 pl-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['الكل', 'سكني', 'إداري', 'تجاري'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === t
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Units Table */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">الوحدة</th>
                  <th className="py-3 px-4 font-semibold">النوع / المساحة</th>
                  <th className="py-3 px-4 font-semibold">المالك</th>
                  <th className="py-3 px-4 font-semibold">الحالة</th>
                  <th className="py-3 px-4 font-semibold">الرصيد المستحق</th>
                  <th className="py-3 px-4 font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((u) => {
                  const fin = computeUnitFinancials(building, u.id);
                  const isSelected = detail?.unit.id === u.id;
                  return (
                    <tr
                      key={u.id}
                      onClick={() => setSelectedUnitId(u.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono-num font-semibold text-slate-900">
                          {u.code}
                        </div>
                        <div className="text-xs text-slate-500">الدور {u.floor}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{u.type}</div>
                        <div className="text-xs text-slate-500 font-mono-num">
                          {u.areaSqm} م² · {u.ownershipSharePct}%
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-800">
                        {fin?.owner?.name ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{u.status}</td>
                      <td className="py-3 px-4 font-mono-num font-semibold">
                        <span
                          className={
                            (fin?.balanceDueEgp ?? 0) > 0
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }
                        >
                          {formatEgp(fin?.balanceDueEgp ?? 0)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditModal(u);
                          }}
                          className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
                        >
                          تعديل
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      لا توجد وحدات مطابقة لبحثك الحالي.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Unit Detail Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {detail ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <div className="text-xs text-slate-500">
                    تفاصيل الوحدة المختارة
                  </div>
                  <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                    وحدة {detail.unit.code} — {detail.unit.type}
                  </h2>
                </div>
                <span className="text-xs font-medium text-slate-600">
                  {detail.unit.status}
                </span>
              </div>

              <dl className="divide-y divide-slate-100 text-sm">
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">المالك</dt>
                  <dd>
                    {detail.owner ? (
                      <button
                        type="button"
                        onClick={() => onOpenOwnerStatement(detail.owner!.id)}
                        className="font-semibold text-teal-700 hover:underline"
                      >
                        {detail.owner.name}
                      </button>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                {detail.tenant && (
                  <div className="py-2 flex items-center justify-between">
                    <dt className="text-slate-500">المستأجر</dt>
                    <dd className="text-slate-800">{detail.tenant.name}</dd>
                  </div>
                )}
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">المساحة ونسبة الملكية</dt>
                  <dd className="font-mono-num text-slate-900">
                    {detail.unit.areaSqm} م² ({detail.unit.ownershipSharePct}%)
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">الاشتراك الشهري الأساسي</dt>
                  <dd className="font-mono-num text-slate-900">
                    {formatEgp(detail.unit.monthlyBaseDuesEgp)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">إجمالي المطالبات</dt>
                  <dd className="font-mono-num text-slate-900">
                    {formatEgp(detail.totalBilledEgp)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <dt className="text-slate-500">إجمالي المدفوعات</dt>
                  <dd className="font-mono-num text-emerald-700">
                    {formatEgp(detail.totalPaidEgp)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between font-semibold">
                  <dt className="text-slate-700">المتبقي المستحق</dt>
                  <dd
                    className={`font-mono-num ${
                      detail.balanceDueEgp > 0
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatEgp(detail.balanceDueEgp)}
                  </dd>
                </div>
              </dl>

              <button
                type="button"
                onClick={() => onOpenUnitStatement(detail.unit.id)}
                className="w-full py-2.5 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors"
              >
                فتح كشف حساب الوحدة الكامل
              </button>
            </>
          ) : (
            <div className="text-sm text-slate-500">اختر وحدة لعرض تفاصيلها.</div>
          )}
        </div>
      </div>

      {/* Add/Edit Unit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editingUnit ? `تعديل الوحدة ${editingUnit.code}` : 'إضافة وحدة جديدة'}
            </h2>
            {formError && (
              <div className="px-3 py-2 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600">رمز الوحدة</span>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="مثال: A-401"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الدور</span>
                <input
                  type="text"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">النوع</span>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as UnitType)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="سكني">سكني</option>
                  <option value="إداري">إداري</option>
                  <option value="تجاري">تجاري</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الحالة</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as UnitStatus)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="مشغولة بالمالك">مشغولة بالمالك</option>
                  <option value="مؤجرة">مؤجرة</option>
                  <option value="شاغرة">شاغرة</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">المساحة (م²)</span>
                <input
                  type="number"
                  step="0.01"
                  value={areaSqm}
                  onChange={(e) => setAreaSqm(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">نسبة الملكية (%)</span>
                <input
                  type="number"
                  step="0.01"
                  value={ownershipSharePct}
                  onChange={(e) => setOwnershipSharePct(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">المالك</span>
                <select
                  value={ownerId}
                  onChange={(e) => setOwnerId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  {building.people
                    .filter((p) => p.role !== 'مستأجر')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">الاشتراك الشهري (ج.م)</span>
                <input
                  type="number"
                  step="0.01"
                  value={monthlyBaseDuesEgp}
                  onChange={(e) => setMonthlyBaseDuesEgp(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-sm text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                حفظ في الذاكرة
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const OwnersScreen: React.FC<{
  building: BuildingData;
  onAddPerson: (person: Omit<Person, 'id'>) => void;
  onUpdatePerson: (person: Person) => void;
  onOpenOwnerStatement: (ownerId: string) => void;
  onOpenUnitStatement: (unitId: string) => void;
}> = ({
  building,
  onAddPerson,
  onUpdatePerson,
  onOpenOwnerStatement,
  onOpenUnitStatement,
}) => {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'الكل' | Person['role']>('الكل');
  const [selectedPersonId, setSelectedPersonId] = useState<string>(
    building.people[0]?.id ?? ''
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Person['role']>('مالك');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const filtered = building.people.filter((p) => {
    if (roleFilter !== 'الكل' && p.role !== roleFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.phone.includes(q) ||
      p.email.toLowerCase().includes(q)
    );
  });

  const activePerson =
    building.people.find((p) => p.id === selectedPersonId) ?? building.people[0];
  const consolidated = activePerson
    ? computeOwnerConsolidated(building, activePerson.id)
    : null;
  const rentedUnits = activePerson
    ? building.units.filter((u) => u.tenantId === activePerson.id)
    : [];

  const openModal = (person?: Person) => {
    if (person) {
      setEditing(person);
      setName(person.name);
      setRole(person.role);
      setPhone(person.phone);
      setEmail(person.email);
    } else {
      setEditing(null);
      setName('');
      setRole('مالك');
      setPhone('');
      setEmail('');
    }
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      onUpdatePerson({ ...editing, name: name.trim(), role, phone, email });
    } else {
      onAddPerson({
        name: name.trim(),
        role,
        phone: phone.trim() || '0100-000-0000',
        email: email.trim() || 'demo@mk-teck.local',
        nationalIdMasked: '2850101•••••00',
      });
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            الملاك والمستأجرون
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            عرض ملف كل مالك أو مستأجر والوحدات المرتبطة به وتجميع مستحقاته.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openModal()}
          className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة مالك / مستأجر</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم أو الهاتف..."
            className="w-full pr-9 pl-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['الكل', 'مالك', 'مالك ومقيم', 'مستأجر'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                roleFilter === r
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-100">
            {filtered.map((p) => {
              const owned = building.units.filter((u) => u.ownerId === p.id);
              const rented = building.units.filter((u) => u.tenantId === p.id);
              const summary = computeOwnerConsolidated(building, p.id);
              const selected = activePerson?.id === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPersonId(p.id)}
                  className={`p-4 cursor-pointer flex items-center justify-between gap-4 transition-colors ${
                    selected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 text-sm">
                      {p.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {p.role} · <span className="font-mono-num">{p.phone}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      {owned.length > 0
                        ? `يمتلك ${owned.length} ${owned.length > 1 ? 'وحدات' : 'وحدة'}: ${owned.map((u) => u.code).join('، ')}`
                        : rented.length > 0
                          ? `مستأجر للوحدة: ${rented.map((u) => u.code).join('، ')}`
                          : 'لا توجد وحدات مربوطة'}
                    </div>
                  </div>
                  <div className="text-left shrink-0 space-y-1">
                    {summary && summary.units.length > 0 && (
                      <div
                        className={`font-mono-num text-sm font-semibold ${
                          summary.totalBalanceDueEgp > 0
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatEgp(summary.totalBalanceDueEgp)}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openModal(p);
                      }}
                      className="text-xs font-medium text-teal-700 hover:underline"
                    >
                      تعديل البيانات
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Profile Detail */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {activePerson ? (
            <>
              <div className="border-b border-slate-100 pb-3">
                <div className="text-xs text-slate-500">{activePerson.role}</div>
                <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                  {activePerson.name}
                </h2>
                <div className="text-xs text-slate-600 mt-1 font-mono-num">
                  {activePerson.phone} · {activePerson.email}
                </div>
                {activePerson.notes && (
                  <p className="text-xs text-slate-500 mt-2">{activePerson.notes}</p>
                )}
              </div>

              {consolidated && consolidated.units.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-600">إجمالي المستحق المجمّع</span>
                    <span className="font-mono-num font-semibold text-amber-700">
                      {formatEgp(consolidated.totalBalanceDueEgp)}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-500">
                    الوحدات المملوكة ({consolidated.units.length})
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {consolidated.units.map((u) => (
                      <button
                        key={u.unit.id}
                        type="button"
                        onClick={() => onOpenUnitStatement(u.unit.id)}
                        className="w-full px-3 py-2.5 flex items-center justify-between text-right hover:bg-slate-50 text-xs"
                      >
                        <span>
                          <span className="font-mono-num font-semibold text-slate-900">
                            {u.unit.code}
                          </span>{' '}
                          · {u.unit.type} ({u.unit.areaSqm} م²)
                        </span>
                        <span className="font-mono-num font-semibold text-slate-800">
                          {formatEgp(u.balanceDueEgp)}
                        </span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenOwnerStatement(activePerson.id)}
                    className="w-full py-2.5 px-4 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800"
                  >
                    عرض كشف الحساب المجمّع للمالك
                  </button>
                </div>
              )}

              {rentedUnits.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500">
                    الوحدات المستأجرة
                  </div>
                  {rentedUnits.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => onOpenUnitStatement(u.id)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg flex items-center justify-between text-xs hover:bg-slate-50"
                    >
                      <span className="font-mono-num font-semibold">{u.code}</span>
                      <span className="text-slate-600">{u.type} · الدور {u.floor}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              {editing ? 'تعديل بيانات العضو' : 'إضافة مالك أو مستأجر'}
            </h2>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600">الاسم الكامل</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">الصفة</span>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Person['role'])}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="مالك">مالك</option>
                  <option value="مالك ومقيم">مالك ومقيم</option>
                  <option value="مستأجر">مستأجر</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">رقم الهاتف</span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0100-xxx-xxxx"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono-num"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-600">البريد الإلكتروني</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-sm text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
