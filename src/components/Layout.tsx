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
  KeyRound,
  LayoutDashboard,
  LogIn,
  Menu,
  Package,
  PlusCircle,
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
  tenantAllowed?: boolean;
  ownerAllowed?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'resident-home', label: 'ملخصي', group: 'عام', icon: Home, tenantAllowed: true, ownerAllowed: true },
  { id: 'dashboard', label: 'لوحة التحكم', group: 'عام', icon: LayoutDashboard, ownerAllowed: true },
  { id: 'building-switcher', label: 'اختيار وتبديل العقار', group: 'عام', icon: ArrowLeftRight, tenantAllowed: true, ownerAllowed: true },
  { id: 'onboarding-wizard', label: 'إنشاء عمارة جديدة', group: 'عام', icon: PlusCircle, ownerAllowed: true },
  { id: 'join-building', label: 'الانضمام بكود أو QR', group: 'عام', icon: KeyRound, tenantAllowed: true, ownerAllowed: true },
  { id: 'buildings', label: 'بيانات العقار', group: 'عام', icon: Building2, tenantAllowed: true, ownerAllowed: true },
  { id: 'login', label: 'شاشة الدخول وتبديل الدور', group: 'عام', icon: LogIn, tenantAllowed: true, ownerAllowed: true },

  { id: 'units', label: 'إدارة الوحدات', group: 'العقار والأعضاء', icon: Home },
  { id: 'owners', label: 'الملاك والمستأجرون', group: 'العقار والأعضاء', icon: Users },
  { id: 'invitations', label: 'الدعوات ومعاينة QR', group: 'العقار والأعضاء', icon: QrCode },
  { id: 'settings', label: 'الإعدادات والعضوية', group: 'العقار والأعضاء', icon: Settings },

  { id: 'accounts', label: 'الحسابات المالية', group: 'المالية والمحاسبة', icon: Wallet, ownerAllowed: true },
  { id: 'owner-statement', label: 'كشف حساب مالك مجمّع', group: 'المالية والمحاسبة', icon: FileSpreadsheet, ownerAllowed: true },
  { id: 'unit-statement', label: 'كشف حساب وحدة', group: 'المالية والمحاسبة', icon: Receipt, tenantAllowed: true, ownerAllowed: true },
  { id: 'assessments', label: 'المطالبات وتوزيع المصروفات', group: 'المالية والمحاسبة', icon: Calculator },
  { id: 'income-expenses', label: 'الإيرادات والمصروفات', group: 'المالية والمحاسبة', icon: CreditCard, ownerAllowed: true },
  { id: 'payments', label: 'الإيصالات وطلبات السداد', group: 'المالية والمحاسبة', icon: ClipboardCheck, tenantAllowed: true, ownerAllowed: true },

  { id: 'maintenance', label: 'الصيانة والشكاوى', group: 'التشغيل والحوكمة', icon: Wrench, tenantAllowed: true, ownerAllowed: true },
  { id: 'suppliers', label: 'الموردون والمخزون', group: 'التشغيل والحوكمة', icon: Package },
  { id: 'meetings', label: 'الجمعية العمومية والتصويت', group: 'التشغيل والحوكمة', icon: Vote, tenantAllowed: true, ownerAllowed: true },
  { id: 'reports', label: 'التقارير ومركز المستندات', group: 'التشغيل والحوكمة', icon: FileText, ownerAllowed: true },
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
  isLiveMode?: boolean;
  hubUserName?: string;
  onSignOutLive?: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeScreen,
  onNavigate,
  activeBuilding,
  activeRole,
  isLiveMode = false,
  hubUserName,
  onSignOutLive,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isTenant = activeRole === 'مستأجر';
  const isOwnerOnly = activeRole === 'مالك وحدة';

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (isTenant) return Boolean(item.tenantAllowed);
    if (isOwnerOnly) return Boolean(item.ownerAllowed);
    return true;
  });

  const currentNav = NAV_ITEMS.find((n) => n.id === activeScreen);

  const handleSelect = (id: ScreenId) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  const mobileBottomItems: Array<{
    id: ScreenId | 'menu';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: isTenant || isOwnerOnly ? 'resident-home' : 'dashboard',
      label: isTenant || isOwnerOnly ? 'ملخصي' : 'الرئيسية',
      icon: isTenant || isOwnerOnly ? Home : LayoutDashboard,
    },
    { id: 'unit-statement', label: 'كشف الحساب', icon: Receipt },
    { id: 'payments', label: 'الإيصالات', icon: ClipboardCheck },
    { id: 'maintenance', label: 'الصيانة', icon: Wrench },
    { id: 'menu', label: 'المزيد', icon: Menu },
  ];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-l border-slate-200">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
        <div>
          <div className="font-display font-bold text-slate-900 text-base">
            MK Building Manager
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            إدارة اتحاد الملاك · MK-teck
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
        {GROUPS.map((group) => {
          const items = visibleNavItems.filter((item) => item.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group}>
              <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-400">
                {group}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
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
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Persistent Non-Production Demo Banner (hidden in real Live Sovereign Mode) */}
      {!isLiveMode && (
        <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold">DEMO / NON-PRODUCTION</span>
            <span aria-hidden="true">·</span>
            <span>
              وضع المعاينة التفاعلية ببيانات تجريبية محلية — جاهز للربط بقاعدة Firebase المستقلة لكل عمارة عند النشر
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleSelect('onboarding-wizard')}
            className="text-amber-900 underline underline-offset-2 hover:text-amber-700 font-medium whitespace-nowrap shrink-0"
          >
            معالج ربط عمارة جديدة
          </button>
        </div>
      )}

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
              {hubUserName ? `${hubUserName} · ${activeRole}` : activeRole}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />
              {isLiveMode && onSignOutLive ? (
                <button
                  type="button"
                  onClick={onSignOutLive}
                  className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-md hover:bg-rose-50 transition-colors whitespace-nowrap shrink-0"
                >
                  خروج آمن
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelect('building-switcher')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  تبديل العقار
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 pb-20 lg:pb-6 max-w-7xl w-full mx-auto">
            {children}
          </main>
        </div>
      </div>

      {/* Crisp Banking-Style Mobile Bottom Navigation (<= 15% viewport height) */}
      <nav
        aria-label="التنقل السريع"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white border-t border-slate-200 grid grid-cols-5"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id !== 'menu' && activeScreen === item.id;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                if (item.id === 'menu') {
                  setMobileMenuOpen(true);
                } else {
                  handleSelect(item.id);
                }
              }}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                isActive ? 'text-teal-700 font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator />
    </div>
  );
};
