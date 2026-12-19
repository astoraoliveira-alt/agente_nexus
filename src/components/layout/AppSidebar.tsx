import {
  LayoutDashboard,
  MessageSquare,
  BarChart3,
  Bot,
  Settings,
  Bell,
  Users,
  Shield,
  Moon,
  Sun,
  Megaphone,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Building2,
  ShieldCheck,
  Workflow,
  Brain,
  CreditCard,
  LayoutGrid,
  PieChart,
  Activity,
  Gauge,
  Zap,
  Database,
  QrCode
} from 'lucide-react';
import { NavLink } from '@/components/NavLink';
import { useApp } from '@/contexts/AppContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { mockAlerts } from '@/lib/mock-data';
import { useTenantPresence } from '@/hooks/useTenantPresence';
import { TenantOnlineUsers } from '@/components/layout/TenantOnlineUsers';
import { isToday } from 'date-fns';
import { isExpressHumanRequest } from '@/pages/HandoffHub';

// Navigation items are now handled dynamically inside the component to support real-time badges

const adminNavItems = [
  { title: 'Status do Sistema', url: '/admin/status', icon: Activity, permission: 'system_status.view' },
  { title: 'Usuários', url: '/users', icon: Users, permission: 'users.view' },
  { title: 'Perfis', url: '/profiles', icon: Shield, permission: 'profiles.view' },
  { title: 'Configurações', url: '/settings', icon: Settings, permission: 'settings.view' },
];

const governanceNavItems = [
  { title: 'CRM (Kanban)',        url: '/lead-crm',       icon: LayoutGrid, permission: 'crm.view' },
  { title: 'Observatório',        url: '/observatory',    icon: Zap, permission: 'observatory.view' },
  { title: 'Qualidade',           url: '/quality',         icon: ShieldCheck, permission: 'quality.view' },
  { title: 'Governança IA',       url: '/governance',      icon: ShieldCheck, permission: 'governance.view' },
  { title: 'Performance & IA',    url: '/ai-performance',  icon: Gauge, permission: 'ai_performance.view' },
  { title: 'Schema Explorer',     url: '/schema-explorer', icon: Database, permission: 'schema_explorer.view' },
  // { title: 'Logs de Decisão', url: '/decision-logs', icon: Brain },
  // { title: 'Fluxos', url: '/flows', icon: Workflow },
];

const platformNavItems = [
  { title: 'Empresas', url: '/companies', icon: Building2, permission: 'companies.view' },
  { title: 'Planos de Serviço', url: '/plans', icon: CreditCard, permission: 'plans.view' },
  { title: 'Resumo Financeiro', url: '/financials', icon: PieChart, permission: 'financials.view' },
];

export function AppSidebar() {
  const { 
    isDarkMode, 
    toggleDarkMode, 
    currentUser, 
    currentTenant, 
    openSlideOver, 
    hasPermission, 
    conversations, 
    handoffRequests, 
    awaitingReplyCount,
    salesCockpitAwaitingCount,
    canSwitchTenants
  } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const { onlineUsers } = useTenantPresence(currentUser, currentTenant);
  const unreadAlerts = mockAlerts.filter(a => !a.read).length;

  // Contador Inteligente (Opção A): Total real de conversas onde a última mensagem foi do cliente e aguarda retorno
  const activeConversationsCount = (typeof awaitingReplyCount === 'number' && awaitingReplyCount > 0)
    ? awaitingReplyCount
    : conversations.filter(c => c.isAwaitingReply).length;

  // Atendimentos que solicitaram intervenção humana no dia de hoje (abertos ou atendidos hoje)
  const todayHumanHandoffCount = handoffRequests.filter(r => 
    isExpressHumanRequest(r.initial_message, r.metadata) && 
    (isToday(new Date(r.requested_at || r.created_at)) || isToday(new Date(r.handled_at || r.created_at)))
  ).length;

  const isRetailCardTenant = Boolean(
    (currentTenant as any)?.planDetails?.product_profile === 'retail_card' ||
    (currentTenant as any)?.plan_details?.product_profile === 'retail_card' ||
    currentTenant?.slug === 'afinz-cartao'
  );

  const dynamicMainNavItems = [
    ...(isRetailCardTenant
      ? [{ title: 'Protótipo Cartão', url: '/card-journey-prototype', icon: QrCode, permission: 'dashboard.view', badge: 'QR' }]
      : []),
    { title: 'Dashboard', url: '/', icon: LayoutDashboard, permission: 'dashboard.view' },
    { title: 'Consumo', url: '/consumption', icon: BarChart3, permission: 'consumption.view' },
    { title: 'Conversas', url: '/conversations', icon: MessageSquare, permission: 'conversations.view', badge: activeConversationsCount > 0 ? activeConversationsCount : undefined },
    ...(!isRetailCardTenant
      ? [
          {
            title: 'Cockpit de Vendas',
            url: '/sales-cockpit',
            icon: Zap,
            permission: 'sales_cockpit.view',
            badge: salesCockpitAwaitingCount > 0 ? salesCockpitAwaitingCount : undefined
          },
          { title: 'Campanhas', url: '/campaigns', icon: Megaphone, permission: 'campaigns.view' },
          { title: 'Central de Reengajamento', url: '/campaign-recovery', icon: Megaphone, permission: 'campaign_recovery.view', badge: 'Novo' },
        ]
      : []),
    { title: 'Contatos', url: '/contacts', icon: Users, permission: 'contacts.view' },
    { title: 'Agentes', url: '/agents', icon: Bot, permission: 'agents.view' },
    ...(!isRetailCardTenant
      ? [{ title: 'Comunicados', url: '/incidents', icon: Bell, permission: 'incidents.view' }]
      : []),
    { 
      title: 'Fila de Atendimento', 
      url: '/handoff-hub', 
      icon: Zap, 
      permission: 'handoff.view', 
      badge: todayHumanHandoffCount > 0 ? todayHumanHandoffCount : undefined 
    },
  ];

  const handleLogout = () => {
    localStorage.removeItem('davos_session');
    localStorage.removeItem('davos_active_tenant_id');
    window.location.href = '/login';
  };

  const isSuperAdmin = currentUser?.role === 'super_admin' || 
                       currentUser?.profileName === 'Super Admin' || 
                       currentUser?.profileId === '10b8fe94-f436-4034-a79d-fe06c00c70fb';

  const isAdmin = isSuperAdmin || 
                  currentUser?.role === 'tenant_admin' || 
                  currentUser?.role === 'admin' || 
                  currentUser?.role === 'administrador' || 
                  currentUser?.profileName === 'Administrador' ||
                  currentUser?.profileName?.toLowerCase().includes('admin') ||
                  currentUser?.profileId === 'd0362dee-a388-4228-b91f-7a807135f665';
  const filteredMainNavItems = dynamicMainNavItems.filter((item) => hasPermission(item.permission));
  const filteredGovernanceNavItems = isRetailCardTenant
    ? []
    : governanceNavItems.filter((item) => hasPermission(item.permission));
  const filteredAdminNavItems = adminNavItems.filter((item) => hasPermission(item.permission));
  const filteredPlatformNavItems = platformNavItems.filter((item) => hasPermission(item.permission));

  return (
    <aside
      className={cn(
        'h-screen flex flex-col border-r border-black/10 transition-all duration-300',
        collapsed ? 'w-16' : 'w-64'
      )}
      style={{ backgroundColor: currentTenant?.brand_color || 'hsl(var(--primary))' }}
    >
      {/* Header */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-sidebar-border">
        {collapsed ? (
          <div className="mx-auto flex items-center justify-center">
            <img src="/davos_nexus_appicon.svg" alt="Davos Nexus" className="w-8 h-8 rounded-md object-contain shadow-sm" />
          </div>
        ) : (
          <div className="flex items-center gap-2.5 truncate">
            {currentTenant?.logo_url ? (
              <img src={currentTenant.logo_url} alt="Logo" className="h-8 max-w-[120px] object-contain" />
            ) : (
              <>
                <img src="/davos_nexus_appicon.svg" alt="Davos Nexus" className="w-8 h-8 rounded-md object-contain shrink-0 shadow-sm" />
                <div className="flex flex-col overflow-hidden">
                  <span className="font-semibold text-white truncate leading-tight">Davos Nexus</span>
                  <span className="text-[10px] text-white/50 font-medium tracking-wide">
                    {import.meta.env.VITE_APP_VERSION || 'v59.0.2'}
                  </span>
                </div>
              </>
            )}
          </div>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setCollapsed(!collapsed)}
          className="text-sidebar-foreground hover:bg-black/10"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </Button>
      </div>

      {/* Tenant Info & Compliance Score */}
      {!collapsed && currentTenant && (
        <div className="px-4 py-4 mx-2 mt-2 space-y-3">
          <div className={cn(
            "p-3 rounded-md border transition-all duration-200",
            (isSuperAdmin && currentUser?.tenantId !== currentTenant.id)
              ? "bg-amber-100/10 border-amber-500/30" // Impersonation Mode
              : "bg-black/20 border-black/10" // Normal Mode
          )}>
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className={cn(
                  "text-[10px] uppercase tracking-wider mb-0.5",
                  (isSuperAdmin && currentUser?.tenantId !== currentTenant.id)
                    ? "text-amber-500 font-bold"
                    : "text-sidebar-foreground/60 font-bold"
                )}>
                  {(isSuperAdmin && currentUser?.tenantId !== currentTenant.id) ? "Operando como" : "Cliente Conectado"}
                </p>
                <p className={cn(
                  "text-sm font-bold truncate",
                  (isSuperAdmin && currentUser?.tenantId !== currentTenant.id)
                    ? "text-amber-400"
                    : "text-sidebar-foreground"
                )}>{currentTenant.name}</p>
              </div>
              {canSwitchTenants && (
                <NavLink
                  to="/select-tenant"
                  className="text-[10px] font-semibold px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-white transition-colors shrink-0"
                  title="Trocar de empresa"
                >
                  Trocar
                </NavLink>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Online Users Indicator (Tenant-scoped) */}
      {currentTenant && (
        <TenantOnlineUsers
          users={onlineUsers}
          currentUserId={currentUser?.id}
          collapsed={collapsed}
        />
      )}

      {/* Main Navigation */}
      <nav className="flex-1 py-4 overflow-y-auto">
        <div className="px-3 mb-2">
          {!collapsed && (
            <p className="text-xs text-sidebar-foreground/60 uppercase tracking-wider px-3 mb-2">Principal</p>
          )}
          <ul className="space-y-1">
            {filteredMainNavItems.map((item) => (
              <li key={item.url}>
                <NavLink
                  to={item.url}
                  end={item.url === '/'}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2 text-xs font-medium text-sidebar-foreground/80 hover:bg-black/10 hover:text-sidebar-foreground transition-colors',
                    collapsed && 'justify-center'
                  )}
                  activeClassName="bg-black/20 text-sidebar-foreground border-l-2 border-accent"
                >
                  <item.icon className="h-5 w-5 flex-shrink-0" />
                  {!collapsed && (
                    <>
                      <span className="flex-1">{item.title}</span>
                      {item.badge && (
                        <Badge variant="secondary" className="bg-accent text-accent-foreground text-xs px-1.5 py-0.5">
                          {item.badge}
                        </Badge>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>

        {/* Governance Section */}
        {filteredGovernanceNavItems.length > 0 && (
          <div className="px-3 mt-4">
            {!collapsed && (
              <p className="text-xs text-sidebar-foreground/60 uppercase tracking-wider px-3 mb-2">Governança</p>
            )}
            <ul className="space-y-1">
              {filteredGovernanceNavItems.map((item) => (
                <li key={item.url}>
                  <NavLink
                    to={item.url}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-xs font-medium text-sidebar-foreground/80 hover:bg-black/10 hover:text-sidebar-foreground transition-colors',
                      collapsed && 'justify-center'
                    )}
                    activeClassName="bg-black/20 text-sidebar-foreground border-l-2 border-accent"
                  >
                    <item.icon className="h-5 w-5 flex-shrink-0" />
                    {!collapsed && <span>{item.title}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Admin Section */}
        {isAdmin && filteredAdminNavItems.length > 0 && (
          <div className="px-3 mt-4">
            {!collapsed && (
              <p className="text-xs text-sidebar-foreground/60 uppercase tracking-wider px-3 mb-2">Admin</p>
            )}
            <ul className="space-y-1">
              {filteredAdminNavItems.map((item) => (
                <li key={item.url}>
                  <NavLink
                    to={item.url}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-xs font-medium text-sidebar-foreground/80 hover:bg-black/10 hover:text-sidebar-foreground transition-colors',
                      collapsed && 'justify-center'
                    )}
                    activeClassName="bg-black/20 text-sidebar-foreground border-l-2 border-accent"
                  >
                    <item.icon className="h-5 w-5 flex-shrink-0" />
                    {!collapsed && <span>{item.title}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Platform Admin Section (Super Admin Only) */}
        {isSuperAdmin && filteredPlatformNavItems.length > 0 && (
          <div className={cn(
            "mt-4 pt-4 border-t border-sidebar-border/60 bg-blue-500/5 pb-2 mx-2 rounded-xl transition-all duration-300",
            collapsed ? "px-1" : "px-1"
          )}>
            {!collapsed && (
              <p className="text-[10px] text-blue-500/80 font-black uppercase tracking-[0.2em] px-3 mb-2">Admin Davos</p>
            )}
            <ul className="space-y-1">
              {filteredPlatformNavItems.map((item) => (
                <li key={item.url}>
                  <NavLink
                    to={item.url}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-xs font-semibold text-sidebar-foreground/70 hover:bg-blue-500/10 hover:text-blue-600 transition-all rounded-lg',
                      collapsed && 'justify-center px-0'
                    )}
                    activeClassName="bg-blue-500/10 text-blue-600 border-l-2 border-blue-500"
                  >
                    <item.icon className={cn(
                      "h-5 w-5 flex-shrink-0 transition-colors",
                      "group-hover:text-blue-500"
                    )} />
                    {!collapsed && <span>{item.title}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>

      {/* Footer Actions - Compact Horizontal Layout  */}
      <div className={cn(
        "p-2 border-t border-sidebar-border flex items-center gap-1",
        collapsed ? "flex-col" : "justify-between"
      )}>
        {/* Theme Toggle */}
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleDarkMode}
          title={isDarkMode ? 'Modo Claro' : 'Modo Escuro'}
          className="h-9 w-9 text-sidebar-foreground/80 hover:bg-black/10 hover:text-sidebar-foreground shrink-0"
        >
          {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        {/* User Info / Profile - Expanded with Name */}
        <Button
          variant="ghost"
          onClick={() => openSlideOver('user-profile')}
          title={`Perfil: ${currentUser?.name}`}
          className={cn(
            "h-10 p-1 hover:bg-black/10 transition-all duration-200 overflow-hidden",
            collapsed ? "w-10 justify-center" : "flex-1 justify-start gap-2 px-2"
          )}
        >
          <div className="h-8 w-8 rounded-sm bg-accent flex items-center justify-center text-accent-foreground text-xs font-black shrink-0 shadow-sm">
            {currentUser?.avatar || (currentUser?.name ? currentUser.name.charAt(0).toUpperCase() : 'U')}
          </div>
          {!collapsed && (
            <div className="flex flex-col items-start min-w-0">
              <span className="text-xs font-bold text-sidebar-foreground truncate w-full">
                {currentUser?.name?.split(' ')[0]}
              </span>
              <span className="text-[9px] text-sidebar-foreground/50 truncate w-full lowercase">
                {currentUser?.email}
              </span>
            </div>
          )}
        </Button>

        {/* Logout Button */}
        <Button
          variant="ghost"
          size="icon"
          onClick={handleLogout}
          title="Sair do Sistema"
          className="h-9 w-9 text-sidebar-foreground/80 hover:bg-destructive hover:text-destructive-foreground shrink-0"
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    </aside>
  );
}
