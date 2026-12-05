import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  Calculator,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Home,
  LayoutDashboard,
  LogIn,
  Menu,
  Package,
  QrCode,
  Receipt,
  Settings,
  Users,
  Vote,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { BuildingData, DemoRole, ScreenId } from '../types';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

export interface NavItem {
  id: ScreenId;
  label: string;
  group: 'عام' | 'العقار والأعضاء' | 'المالية والمحاسبة' | 'التشغيل والحوكمة';
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'لوحة التحكم', group: 'عام', icon: LayoutDashboard },
  { id: 'building-switcher', label: 'اختيار وتبديل العقار', group: 'عام', icon: ArrowLeftRight },
  { id: 'buildings', label: 'بيانات العقار', group: 'عام', icon: Building2 },
  { id: 'login', label: 'شاشة الدخول التجريبي', group: 'عام', icon: LogIn },

  { id: 'units', label: 'إدارة الوحدات', group: 'العقار والأعضاء', icon: Home },
  { id: 'owners', label: 'الملاك والمستأجرون', group: 'العقار والأعضاء', icon: Users },
  { id: 'invitations', label: 'الدعوات ومعاينة QR', group: 'العقار والأعضاء', icon: QrCode },
  { id: 'settings', label: 'الإعدادات والعضوية', group: 'العقار والأعضاء', icon: Settings },

  { id: 'accounts', label: 'الحسابات المالية', group: 'المالية والمحاسبة', icon: Wallet },
  { id: 'owner-statement', label: 'كشف حساب مالك مجمّع', group: 'المالية والمحاسبة', icon: FileSpreadsheet },
  { id: 'unit-statement', label: 'كشف حساب وحدة', group: 'المالية والمحاسبة', icon: Receipt },
  { id: 'assessments', label: 'المطالبات وتوزيع المصروفات', group: 'المالية والمحاسبة', icon: Calculator },
  { id: 'income-expenses', label: 'الإيرادات والمصروفات', group: 'المالية والمحاسبة', icon: CreditCard },
  { id: 'payments', label: 'الإيصالات وطلبات السداد', group: 'المالية والمحاسبة', icon: ClipboardCheck },

  { id: 'maintenance', label: 'الصيانة والشكاوى', group: 'التشغيل والحوكمة', icon: Wrench },
  { id: 'suppliers', label: 'الموردون والمخزون', group: 'التشغيل والحوكمة', icon: Package },
  { id: 'meetings', label: 'الجمعية العمومية والتصويت', group: 'التشغيل والحوكمة', icon: Vote },
  { id: 'reports', label: 'التقارير ومركز المستندات', group: 'التشغيل والحوكمة', icon: FileText },
];

const GROUPS: NavItem['group'][] = [
  'عام',
  'العقار والأعضاء',
  'المالية والمحاسبة',
  'التشغيل والحوكمة',
];

interface LayoutProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  activeBuilding: BuildingData;
  activeRole: DemoRole;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeScreen,
  onNavigate,
  activeBuilding,
  activeRole,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeScreen);

  const handleSelect = (id: ScreenId) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-l border-slate-200">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <div>
          <div className="font-display font-bold text-slate-900 text-base">
            MK Building Manager
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            MK-teck · واجهة عرض تجريبية
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-2 rounded-md text-slate-500 hover:bg-slate-100"
          aria-label="إغلاق القائمة"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
        <div className="text-[11px] text-slate-500">العقار النشط</div>
        <div className="text-sm font-semibold text-slate-900 truncate mt-0.5">
          {activeBuilding.name}
        </div>
        <div className="text-xs text-slate-500 mt-0.5">
          {activeRole} · {activeBuilding.units.length} وحدات
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {GROUPS.map((group) => (
          <div key={group}>
            <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-400">
              {group}
            </div>
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                const Icon = item.icon;
                const active = item.id === activeScreen;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors text-right ${
                      active
                        ? 'bg-teal-50 text-teal-800 font-semibold'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Persistent Non-Production Demo Banner */}
      <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold">DEMO / NON-PRODUCTION</span>
          <span aria-hidden="true">·</span>
          <span>
            نموذج عرض تفاعلي ببيانات تجريبية داخل الذاكرة المحلية فقط — لا يوجد اتصال سحابي أو مصادقة أو ترحيل مالي فعلي
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleSelect('building-switcher')}
          className="text-amber-900 underline underline-offset-2 hover:text-amber-700 font-medium whitespace-nowrap shrink-0"
        >
          تبديل العقار
        </button>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <aside className="no-print hidden lg:block w-64 shrink-0">
          <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="no-print fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 w-72 max-w-[85vw] h-full">
              {renderSidebarContent()}
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* 3-Zone Top Bar */}
          <header className="no-print bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
                aria-label="فتح القائمة"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="text-sm text-slate-500 truncate">
                <span className="text-slate-800 font-medium">
                  {activeBuilding.name}
                </span>
                <span className="mx-2 text-slate-300">/</span>
                <span className="text-slate-600">
                  {currentNav?.label ?? 'لوحة التحكم'}
                </span>
              </div>
            </div>

            <div className="hidden md:block text-xs text-slate-500 whitespace-nowrap shrink-0">
              {activeRole}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => handleSelect('building-switcher')}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                تبديل العقار
              </button>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
            {children}
          </main>
        </div>
      </div>
      <OfflineIndicator />
    </div>
  );
};
