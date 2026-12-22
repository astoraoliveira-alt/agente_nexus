import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/contexts/AppContext';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CardMerchantsManager } from './CardMerchantsManager';
import { CardJourneyConfigEditor } from './CardJourneyConfigEditor';
import {
  QrCode,
  Users,
  ShieldCheck,
  CheckCircle2,
  Wallet,
  RefreshCw,
  Store,
  BarChart3,
  Clock,
  XCircle,
  AlertTriangle,
  CreditCard,
  Sparkles,
  Loader2,
  Sliders,
  Trophy,
  MapPin,
  UserCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { cn } from '@/lib/utils';

interface AcquisitionStats {
  summary: {
    qr_scans: number;
    registered_count: number;
    product_selected_count: number;
    income_answered_count: number;
    lgpd_accepted_count: number;
    lgpd_declined_count: number;
    approved_count: number;
    pending_count: number;
    denied_count: number;
    abandoned_count: number;
    handoff_count: number;
    avg_approved_limit: number;
    private_label_count: number;
    open_credit_count: number;
  };
  dropoffs_by_step: Array<{ step_id: string; qty: number }>;
  by_merchant: Array<{
    merchant_id: string;
    merchant_name: string;
    merchant_code: string;
    has_extra_benefit: boolean;
    partnership_tier: string;
    qr_scans: number;
    registered: number;
    lgpd_accepted: number;
    approved: number;
    pending: number;
    denied: number;
    abandoned: number;
    avg_approved_limit: number;
    conversion_rate_pct: number;
    approval_rate_pct: number;
  }>;
  by_store?: Array<{
    store_id: string;
    store_name: string;
    store_slug: string;
    merchant_id: string;
    merchant_name: string;
    promoters_count: number;
    qr_scans: number;
    registered: number;
    lgpd_accepted: number;
    approved: number;
    denied: number;
    abandoned: number;
    avg_approved_limit: number;
    conversion_rate_pct: number;
    approval_rate_pct: number;
  }>;
  by_promoter?: Array<{
    promoter_id: string;
    promoter_name: string;
    promoter_cpf: string;
    promoter_qr_slug: string;
    store_id: string;
    store_name: string;
    merchant_id: string;
    merchant_name: string;
    qr_scans: number;
    registered: number;
    lgpd_accepted: number;
    approved: number;
    denied: number;
    abandoned: number;
    avg_approved_limit: number;
    conversion_rate_pct: number;
    approval_rate_pct: number;
  }>;
  by_day: Array<{
    day: string;
    qr_scans: number;
    registered: number;
    product_selected: number;
    income_answered: number;
    lgpd_accepted: number;
    lgpd_declined: number;
    approved: number;
    pending: number;
    denied: number;
    abandoned: number;
    handoff: number;
    avg_approved_limit: number;
    conversion_rate_pct: number;
  }>;
  is_merchant_scoped: boolean;
}

const STEP_LABELS: Record<string, string> = {
  welcome: 'Boas-vindas',
  registration_form: 'Cadastro (Nome + CPF)',
  explain_benefit: 'Explicação do Benefício',
  choose_product: 'Escolha do Cartão',
  explain_difference: 'Dúvida sobre Cartões',
  confirm_data: 'Confirmação de Dados',
  income_bracket: 'Faixa de Renda',
  has_credit_card: 'Cartão Atual',
  lgpd_consent: 'Consentimento LGPD',
  closing_lgpd_declined: 'Recusou Consentimento LGPD',
  closing_declined: 'Não quis iniciar',
  handoff: 'Atendimento Humano',
};

function formatDateParam(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildMonthOptions() {
  const now = new Date();
  const opts: Array<{ value: string; label: string }> = [];
  const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  for (let i = 0; i < 12; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const label = `${monthNames[dt.getMonth()]}/${dt.getFullYear()}`;
    opts.push({ value: val, label });
  }
  return opts;
}

export function CardAcquisitionDashboard() {
  const { currentTenant, currentUser } = useApp();
  const monthOptions = useMemo(() => buildMonthOptions(), []);
  const [periodMode, setPeriodMode] = useState<'current_month' | 'specific_month' | '2m' | '3m' | '6m'>('current_month');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => monthOptions[0]?.value || '');
  const [modeFilter, setModeFilter] = useState<'all' | 'production' | 'prototype'>('all');
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>('all');
  const [selectedRankingStoreId, setSelectedRankingStoreId] = useState<string>('all');
  const [stats, setStats] = useState<AcquisitionStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  const dateRange = useMemo(() => {
    const now = new Date();
    if (periodMode === 'current_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { start: formatDateParam(start), end: formatDateParam(end) };
    }
    if (periodMode === 'specific_month' && selectedMonth) {
      const [yStr, mStr] = selectedMonth.split('-');
      const y = Number(yStr);
      const m = Number(mStr) - 1;
      const start = new Date(y, m, 1);
      const end = new Date(y, m + 1, 0);
      return { start: formatDateParam(start), end: formatDateParam(end) };
    }
    const monthsBack = periodMode === '2m' ? 1 : periodMode === '3m' ? 2 : 5;
    const start = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: formatDateParam(start), end: formatDateParam(end) };
  }, [periodMode, selectedMonth]);

  useEffect(() => {
    let active = true;
    async function loadStats() {
      if (!currentTenant?.id) return;
      setLoading(true);
      try {
        const { data, error } = await supabase.rpc('get_card_acquisition_stats', {
          p_tenant_id: currentTenant.id,
          p_start_date: dateRange.start,
          p_end_date: dateRange.end,
          p_merchant_id: selectedMerchantId === 'all' ? null : selectedMerchantId,
          p_mode: modeFilter,
          p_user_id: currentUser?.role === 'super_admin' ? null : currentUser?.id || null,
        });
        if (error) throw error;
        if (active && data) {
          setStats(data as unknown as AcquisitionStats);
        }
      } catch (err) {
        console.error('Erro ao carregar Painel de Captação:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadStats();
    return () => {
      active = false;
    };
  }, [currentTenant?.id, currentUser?.id, currentUser?.role, dateRange.start, dateRange.end, selectedMerchantId, modeFilter, refreshTick]);

  const s = stats?.summary;
  const qrScans = s?.qr_scans || 0;
  const regRate = qrScans > 0 ? Math.round(((s?.registered_count || 0) / qrScans) * 100) : 0;
  const lgpdRate = qrScans > 0 ? Math.round(((s?.lgpd_accepted_count || 0) / qrScans) * 100) : 0;
  const approvalRate =
    (s?.lgpd_accepted_count || 0) > 0
      ? Math.round(((s?.approved_count || 0) / (s?.lgpd_accepted_count || 1)) * 100)
      : 0;

  const funnelStages = [
    { label: '1. QR Escaneado', value: s?.qr_scans || 0, color: 'bg-[#044A52]' },
    { label: '2. Cadastro (Nome + CPF)', value: s?.registered_count || 0, color: 'bg-[#008C95]' },
    { label: '3. Produto Escolhido', value: s?.product_selected_count || 0, color: 'bg-[#00B5B8]' },
    { label: '4. Consentimento LGPD', value: s?.lgpd_accepted_count || 0, color: 'bg-emerald-600' },
    { label: '5. Cartão Aprovado', value: s?.approved_count || 0, color: 'bg-emerald-500' },
  ];

  const dailyChartData = [...(stats?.by_day || [])]
    .reverse()
    .map((d) => ({
      ...d,
      dayLabel: d.day.split('-').reverse().slice(0, 2).join('/'),
    }));

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      <div className="p-4 lg:p-8 max-w-[1600px] mx-auto space-y-6">
        {/* Banner Executivo Afinz */}
        <div className="bg-gradient-to-r from-[#044A52] via-[#055861] to-[#007D82] text-white rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <img src="/afinz-logo-white.svg" alt="Afinz" className="h-6 object-contain" />
              <span className="h-4 w-px bg-white/25 hidden sm:inline-block" />
              <h1 className="text-lg font-bold tracking-tight">Painel de Captação — Cartão no Caixa</h1>
              {stats?.is_merchant_scoped && (
                <Badge className="bg-[#D4ED00] text-[#044A52] text-[10px] font-bold border-0">
                  Visão Supermercado
                </Badge>
              )}
            </div>
            <p className="text-xs text-white/80">
              Acompanhamento de QR Codes escaneados, avanço por etapa, opt-in LGPD, aprovações e desempenho por supermercado.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="bg-white/10 hover:bg-white/20 text-white border-white/25 gap-1.5 text-xs"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Atualizar
            </Button>
          </div>
        </div>

        <Tabs defaultValue="overview" className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <TabsList className="bg-slate-200/70 p-1 rounded-xl w-fit">
              <TabsTrigger
                value="overview"
                className="gap-2 px-4 py-2 text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-[#044A52] data-[state=active]:shadow-sm rounded-lg"
              >
                <BarChart3 className="w-4 h-4 text-[#00B5B8]" />
                Painel de Captação
              </TabsTrigger>
              <TabsTrigger
                value="merchants"
                className="gap-2 px-4 py-2 text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-[#044A52] data-[state=active]:shadow-sm rounded-lg"
              >
                <Store className="w-4 h-4 text-[#044A52]" />
                Mercados, Lojas &amp; QR Codes
              </TabsTrigger>
              <TabsTrigger
                value="journey-config"
                className="gap-2 px-4 py-2 text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-[#044A52] data-[state=active]:shadow-sm rounded-lg"
              >
                <Sliders className="w-4 h-4 text-[#008C95]" />
                Configuração da Jornada
              </TabsTrigger>
            </TabsList>

            {/* Filtros do Painel */}
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={selectedMerchantId}
                onChange={(e) => setSelectedMerchantId(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
              >
                <option value="all">Todos os Supermercados</option>
                {(stats?.by_merchant || []).map((m) => (
                  <option key={m.merchant_id} value={m.merchant_id}>
                    {m.merchant_name}
                  </option>
                ))}
              </select>

              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value as any)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
              >
                <option value="all">Origem: Todas</option>
                <option value="production">Apenas Produção (WhatsApp)</option>
                <option value="prototype">Apenas Simulação</option>
              </select>

              <div className="flex bg-white border border-slate-200 rounded-lg p-0.5">
                {([
                  { key: 'current_month', label: 'Mês Atual' },
                  { key: '2m', label: '2 Meses' },
                  { key: '3m', label: '3 Meses' },
                  { key: '6m', label: '6 Meses' },
                ] as const).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPeriodMode(p.key)}
                    className={cn(
                      'px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors',
                      periodMode === p.key
                        ? 'bg-[#044A52] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <select
                value={periodMode === 'specific_month' ? selectedMonth : ''}
                onChange={(e) => {
                  if (!e.target.value) {
                    setPeriodMode('current_month');
                  } else {
                    setSelectedMonth(e.target.value);
                    setPeriodMode('specific_month');
                  }
                }}
                className={cn(
                  'h-8 rounded-lg border px-2.5 text-xs font-medium',
                  periodMode === 'specific_month'
                    ? 'border-[#00B5B8] bg-[#00B5B8]/10 text-[#044A52] font-bold'
                    : 'border-slate-200 bg-white text-slate-700'
                )}
              >
                <option value="">Mês específico...</option>
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <TabsContent value="overview" className="space-y-6 mt-0">
            {loading && !stats ? (
              <div className="py-20 flex items-center justify-center text-sm text-slate-500 gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-[#00B5B8]" />
                Carregando indicadores de captação...
              </div>
            ) : (
              <>
                {/* 5 KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                      <span>QR ESCANEADOS</span>
                      <QrCode className="h-4 w-4 text-[#00B5B8]" />
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900">{qrScans}</p>
                    <p className="text-[11px] text-slate-500">Inícios de jornada no WhatsApp</p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                      <span>CADASTROS VÁLIDOS</span>
                      <Users className="h-4 w-4 text-[#044A52]" />
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900">{s?.registered_count || 0}</p>
                    <p className="text-[11px] text-[#008C95] font-semibold">{regRate}% dos QR escaneados</p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                      <span>OPT-IN LGPD</span>
                      <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-extrabold text-slate-900">{s?.lgpd_accepted_count || 0}</p>
                    <p className="text-[11px] text-emerald-700 font-semibold">
                      {lgpdRate}% de aceite · {s?.lgpd_declined_count || 0} recusas
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                      <span>APROVADOS</span>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-extrabold text-emerald-700">{s?.approved_count || 0}</p>
                    <p className="text-[11px] text-slate-500">
                      <span className="font-semibold text-emerald-700">{approvalRate}%</span> s/ opt-in ·{' '}
                      {s?.pending_count || 0} pend. · {s?.denied_count || 0} neg.
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                      <span>LIMITE MÉDIO</span>
                      <Wallet className="h-4 w-4 text-[#00B5B8]" />
                    </div>
                    <p className="text-2xl font-extrabold text-[#044A52]">
                      R$ {Number(s?.avg_approved_limit || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                    </p>
                    <p className="text-[11px] text-slate-500">Média das propostas aprovadas</p>
                  </div>
                </div>

                {/* MATRIZ EXECUTIVA DIÁRIA DO FUNIL (Linhas = Dia do Mês · Colunas = Etapas do Funil) */}
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Matriz Diária do Funil de Captação (por Dia do Mês)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Cada linha representa um dia do período selecionado ({dateRange.start.split('-').reverse().join('/')} a {dateRange.end.split('-').reverse().join('/')}) e cada coluna mostra quantos leads atingiram cada etapa.
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[11px] font-semibold text-[#044A52] border-[#00B5B8]/40 bg-[#00B5B8]/10 w-fit">
                      {(stats?.by_day || []).length} {(stats?.by_day || []).length === 1 ? 'dia com movimento' : 'dias com movimento'}
                    </Badge>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-[10px] font-bold uppercase tracking-wider border-b border-slate-200">
                          <th colSpan={2} className="text-left px-4 py-2 bg-[#044A52]/10 text-[#044A52] border-r border-slate-200">
                            Captação no Caixa
                          </th>
                          <th colSpan={5} className="text-center px-3 py-2 bg-[#00B5B8]/10 text-[#007D82] border-r border-slate-200">
                            Funil de Jornada (WhatsApp)
                          </th>
                          <th colSpan={7} className="text-center px-3 py-2 bg-emerald-50 text-emerald-800">
                            Resultado &amp; Atendimento
                          </th>
                        </tr>
                        <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                          <th className="text-left px-4 py-2.5">Dia</th>
                          <th className="text-right px-3 py-2.5 border-r border-slate-200">QR Escaneados</th>
                          <th className="text-right px-3 py-2.5">Cadastro</th>
                          <th className="text-right px-3 py-2.5">Produto</th>
                          <th className="text-right px-3 py-2.5">Renda</th>
                          <th className="text-right px-3 py-2.5">Opt-in LGPD</th>
                          <th className="text-right px-3 py-2.5 border-r border-slate-200">Recusa LGPD</th>
                          <th className="text-right px-3 py-2.5">Aprovados</th>
                          <th className="text-right px-3 py-2.5">Pendentes</th>
                          <th className="text-right px-3 py-2.5">Negados</th>
                          <th className="text-right px-3 py-2.5">Abandono 24h</th>
                          <th className="text-right px-3 py-2.5">Atendente</th>
                          <th className="text-right px-3 py-2.5">Limite Médio</th>
                          <th className="text-right px-4 py-2.5">Conv.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {!stats?.by_day || stats.by_day.length === 0 ? (
                          <tr>
                            <td colSpan={14} className="px-4 py-10 text-center text-slate-400">
                              Nenhuma captação registrada no período selecionado.
                            </td>
                          </tr>
                        ) : (
                          <>
                            {stats.by_day.map((row) => (
                              <tr key={row.day} className="hover:bg-slate-50/80 transition-colors">
                                <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                                  {row.day.split('-').reverse().join('/')}
                                </td>
                                <td className="px-3 py-2.5 text-right font-bold text-[#044A52] border-r border-slate-100">
                                  {row.qr_scans}
                                </td>
                                <td className="px-3 py-2.5 text-right font-medium text-slate-800">{row.registered}</td>
                                <td className="px-3 py-2.5 text-right text-slate-700">{row.product_selected}</td>
                                <td className="px-3 py-2.5 text-right text-slate-700">{row.income_answered}</td>
                                <td className="px-3 py-2.5 text-right font-semibold text-[#007D82]">{row.lgpd_accepted}</td>
                                <td className="px-3 py-2.5 text-right text-amber-700 border-r border-slate-100">
                                  {row.lgpd_declined}
                                </td>
                                <td className="px-3 py-2.5 text-right font-bold text-emerald-700">{row.approved}</td>
                                <td className="px-3 py-2.5 text-right text-amber-700">{row.pending}</td>
                                <td className="px-3 py-2.5 text-right text-rose-600">{row.denied}</td>
                                <td className="px-3 py-2.5 text-right text-slate-500">{row.abandoned}</td>
                                <td className="px-3 py-2.5 text-right text-slate-700">{row.handoff}</td>
                                <td className="px-3 py-2.5 text-right font-semibold text-[#044A52] whitespace-nowrap">
                                  {Number(row.avg_approved_limit || 0) > 0
                                    ? `R$ ${Number(row.avg_approved_limit).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
                                    : '—'}
                                </td>
                                <td className="px-4 py-2.5 text-right font-bold text-emerald-700">
                                  {row.conversion_rate_pct}%
                                </td>
                              </tr>
                            ))}

                            {/* Linha de Total Consolidado */}
                            <tr className="bg-slate-100/80 font-bold text-slate-900 border-t-2 border-slate-300">
                              <td className="px-4 py-3 uppercase text-[11px]">Total do Período</td>
                              <td className="px-3 py-3 text-right text-[#044A52] border-r border-slate-200">{s?.qr_scans || 0}</td>
                              <td className="px-3 py-3 text-right">{s?.registered_count || 0}</td>
                              <td className="px-3 py-3 text-right">{s?.product_selected_count || 0}</td>
                              <td className="px-3 py-3 text-right">{s?.income_answered_count || 0}</td>
                              <td className="px-3 py-3 text-right text-[#007D82]">{s?.lgpd_accepted_count || 0}</td>
                              <td className="px-3 py-3 text-right text-amber-700 border-r border-slate-200">{s?.lgpd_declined_count || 0}</td>
                              <td className="px-3 py-3 text-right text-emerald-700">{s?.approved_count || 0}</td>
                              <td className="px-3 py-3 text-right text-amber-700">{s?.pending_count || 0}</td>
                              <td className="px-3 py-3 text-right text-rose-600">{s?.denied_count || 0}</td>
                              <td className="px-3 py-3 text-right text-slate-600">{s?.abandoned_count || 0}</td>
                              <td className="px-3 py-3 text-right">{s?.handoff_count || 0}</td>
                              <td className="px-3 py-3 text-right text-[#044A52] whitespace-nowrap">
                                {Number(s?.avg_approved_limit || 0) > 0
                                  ? `R$ ${Number(s?.avg_approved_limit).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
                                  : '—'}
                              </td>
                              <td className="px-4 py-3 text-right text-emerald-700">
                                {qrScans > 0 ? `${Math.round(((s?.approved_count || 0) / qrScans) * 1000) / 10}%` : '0%'}
                              </td>
                            </tr>
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Funil Etapa a Etapa + Abandono / Produto */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Funil da Jornada por Etapa</h3>
                        <p className="text-xs text-slate-500">Avanço dos clientes desde a leitura do QR no caixa até a aprovação</p>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {funnelStages.map((stage) => {
                        const pct = qrScans > 0 ? Math.round((stage.value / qrScans) * 100) : 0;
                        return (
                          <div key={stage.label} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-700">{stage.label}</span>
                              <span className="font-bold text-slate-900">
                                {stage.value}{' '}
                                <span className="text-slate-400 font-normal">({pct}%)</span>
                              </span>
                            </div>
                            <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={cn('h-full rounded-full transition-all duration-500', stage.color)}
                                style={{ width: `${Math.max(pct, stage.value > 0 ? 4 : 0)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Resumo de desfechos */}
                    <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-3 text-xs">
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200/70 flex items-center justify-between">
                        <span className="text-emerald-800 font-medium flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Aprovados
                        </span>
                        <strong className="text-emerald-900">{s?.approved_count || 0}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200/70 flex items-center justify-between">
                        <span className="text-amber-800 font-medium flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" /> Pendentes
                        </span>
                        <strong className="text-amber-900">{s?.pending_count || 0}</strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-between">
                        <span className="text-slate-700 font-medium flex items-center gap-1">
                          <XCircle className="h-3.5 w-3.5" /> Negados
                        </span>
                        <strong className="text-slate-900">{s?.denied_count || 0}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Abandono por Etapa + Mix de Produtos */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <CreditCard className="h-4 w-4 text-[#00B5B8]" />
                          Preferência de Produto
                        </h3>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-[#044A52]/5 border border-[#044A52]/15">
                          <p className="text-[11px] text-slate-500 font-medium">Cartão da Loja</p>
                          <p className="text-xl font-extrabold text-[#044A52] mt-0.5">
                            {s?.private_label_count || 0}
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-[#00B5B8]/10 border border-[#00B5B8]/25">
                          <p className="text-[11px] text-slate-500 font-medium">Cartão de Crédito</p>
                          <p className="text-xl font-extrabold text-[#007D82] mt-0.5">
                            {s?.open_credit_count || 0}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-amber-500" />
                          Onde os Clientes Pararam / Abandonaram
                        </h3>
                        <Badge variant="outline" className="text-[10px]">
                          {s?.abandoned_count || 0} abandonos 24h
                        </Badge>
                      </div>
                      {!stats?.dropoffs_by_step || stats.dropoffs_by_step.length === 0 ? (
                        <p className="text-xs text-slate-400 py-3">
                          Nenhum abandono registrado no período selecionado.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {stats.dropoffs_by_step.slice(0, 6).map((item) => (
                            <div
                              key={item.step_id}
                              className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0"
                            >
                              <span className="text-slate-700 font-medium">
                                {STEP_LABELS[item.step_id] || item.step_id}
                              </span>
                              <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[11px]">
                                {item.qty}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Evolução Diária */}
                {dailyChartData.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Evolução Diária de Captação</h3>
                      <p className="text-xs text-slate-500">QR Codes escaneados vs. Opt-in LGPD vs. Aprovados por dia</p>
                    </div>
                    <div className="h-[240px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dailyChartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="dayLabel" tick={{ fontSize: 11 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar dataKey="qr_scans" name="QR Escaneados" fill="#044A52" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="lgpd_accepted" name="Opt-in LGPD" fill="#00B5B8" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="approved" name="Aprovados" fill="#10b981" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Comparativo entre Redes (Supermercados) */}
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Ranking de Desempenho por Rede (Supermercado)</h3>
                      <p className="text-xs text-slate-500">
                        Compare o resultado consolidado de cada rede parceira
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                        <tr>
                          <th className="text-left px-4 py-3">Supermercado</th>
                          <th className="text-left px-4 py-3">Parceria</th>
                          <th className="text-right px-3 py-3">QR Escaneados</th>
                          <th className="text-right px-3 py-3">Cadastros</th>
                          <th className="text-right px-3 py-3">Opt-in LGPD</th>
                          <th className="text-right px-3 py-3">Aprovados</th>
                          <th className="text-right px-3 py-3">Pendentes</th>
                          <th className="text-right px-3 py-3">Negados</th>
                          <th className="text-right px-3 py-3">Limite Médio</th>
                          <th className="text-right px-4 py-3">Conversão (QR→Aprov.)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(stats?.by_merchant || []).map((m) => (
                          <tr key={m.merchant_id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 font-bold text-slate-900">{m.merchant_name}</td>
                            <td className="px-4 py-3">
                              {m.has_extra_benefit ? (
                                <Badge className="bg-[#D4ED00] text-[#044A52] hover:bg-[#D4ED00] text-[10px] font-bold border-0 gap-1">
                                  <Sparkles className="h-3 w-3" /> Benefício Extra
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">
                                  Padrão
                                </Badge>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold">{m.qr_scans}</td>
                            <td className="px-3 py-3 text-right">{m.registered}</td>
                            <td className="px-3 py-3 text-right">{m.lgpd_accepted}</td>
                            <td className="px-3 py-3 text-right font-bold text-emerald-700">{m.approved}</td>
                            <td className="px-3 py-3 text-right text-amber-700">{m.pending}</td>
                            <td className="px-3 py-3 text-right text-slate-500">{m.denied}</td>
                            <td className="px-3 py-3 text-right font-semibold text-[#044A52]">
                              R$ {Number(m.avg_approved_limit || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Badge
                                variant="outline"
                                className="bg-[#00B5B8]/10 text-[#044A52] border-[#00B5B8]/40 font-bold text-[11px]"
                              >
                                {m.conversion_rate_pct}%
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Ranking por Loja (Unidades da Rede) */}
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <div className="p-5 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <MapPin className="h-4 w-4 text-[#00B5B8]" />
                        Ranking por Loja / Unidade
                      </h3>
                      <p className="text-xs text-slate-500">
                        Desempenho individual de cada loja dentro da rede selecionada
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                        <tr>
                          <th className="text-left px-4 py-3 w-12">#</th>
                          <th className="text-left px-3 py-3">Loja / Unidade</th>
                          <th className="text-left px-3 py-3">Rede</th>
                          <th className="text-right px-3 py-3">Promotores</th>
                          <th className="text-right px-3 py-3">QR Escaneados</th>
                          <th className="text-right px-3 py-3">Cadastros</th>
                          <th className="text-right px-3 py-3">Aprovados</th>
                          <th className="text-right px-3 py-3">Limite Médio</th>
                          <th className="text-right px-4 py-3">Conversão</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(stats?.by_store || []).map((st, idx) => (
                          <tr key={st.store_id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 font-extrabold text-[#044A52]">#{idx + 1}</td>
                            <td className="px-3 py-3">
                              <p className="font-bold text-slate-900">{st.store_name}</p>
                              <p className="text-[10px] font-mono text-slate-400">{st.store_slug}</p>
                            </td>
                            <td className="px-3 py-3 font-medium text-slate-700">{st.merchant_name}</td>
                            <td className="px-3 py-3 text-right text-slate-600">{st.promoters_count}</td>
                            <td className="px-3 py-3 text-right font-semibold">{st.qr_scans}</td>
                            <td className="px-3 py-3 text-right">{st.registered}</td>
                            <td className="px-3 py-3 text-right font-bold text-emerald-700">{st.approved}</td>
                            <td className="px-3 py-3 text-right font-semibold text-[#044A52]">
                              R$ {Number(st.avg_approved_limit || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Badge
                                variant="outline"
                                className="bg-[#00B5B8]/10 text-[#044A52] border-[#00B5B8]/40 font-bold text-[11px]"
                              >
                                {st.conversion_rate_pct}%
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Ranking de Promotores (Comissionamento — Visão Rede e Visão Loja) */}
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Trophy className="h-4 w-4 text-amber-500" />
                        Ranking de Promotores (Comissionamento)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Alterne entre o ranking geral da rede ou filtre por uma loja específica
                      </p>
                    </div>
                    <select
                      value={selectedRankingStoreId}
                      onChange={(e) => setSelectedRankingStoreId(e.target.value)}
                      className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
                    >
                      <option value="all">Ranking Geral da Rede (Todas as Lojas)</option>
                      {(stats?.by_store || []).map((st) => (
                        <option key={st.store_id} value={st.store_id}>
                          Somente: {st.merchant_name} — {st.store_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                        <tr>
                          <th className="text-left px-4 py-3 w-12">#</th>
                          <th className="text-left px-3 py-3">Promotor</th>
                          <th className="text-left px-3 py-3">Rede / Loja</th>
                          <th className="text-right px-3 py-3">QR Escaneados</th>
                          <th className="text-right px-3 py-3">Cadastros</th>
                          <th className="text-right px-3 py-3">Opt-in LGPD</th>
                          <th className="text-right px-3 py-3">Aprovados</th>
                          <th className="text-right px-3 py-3">Limite Médio</th>
                          <th className="text-right px-4 py-3">Conversão</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(stats?.by_promoter || [])
                          .filter((p) => selectedRankingStoreId === 'all' || p.store_id === selectedRankingStoreId)
                          .map((p, idx) => (
                            <tr key={p.promoter_id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 font-extrabold text-[#044A52]">#{idx + 1}</td>
                              <td className="px-3 py-3">
                                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                                  <UserCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                  {p.promoter_name}
                                </p>
                                <p className="text-[10px] font-mono text-slate-400">
                                  CPF: ***.{p.promoter_cpf.slice(3, 6)}.{p.promoter_cpf.slice(6, 9)}-** · {p.promoter_qr_slug}
                                </p>
                              </td>
                              <td className="px-3 py-3">
                                <p className="font-semibold text-slate-800">{p.merchant_name}</p>
                                <p className="text-[10px] text-slate-500">{p.store_name}</p>
                              </td>
                              <td className="px-3 py-3 text-right font-semibold">{p.qr_scans}</td>
                              <td className="px-3 py-3 text-right">{p.registered}</td>
                              <td className="px-3 py-3 text-right">{p.lgpd_accepted}</td>
                              <td className="px-3 py-3 text-right font-bold text-emerald-700">{p.approved}</td>
                              <td className="px-3 py-3 text-right font-semibold text-[#044A52]">
                                R$ {Number(p.avg_approved_limit || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <Badge
                                  variant="outline"
                                  className="bg-[#00B5B8]/10 text-[#044A52] border-[#00B5B8]/40 font-bold text-[11px]"
                                >
                                  {p.conversion_rate_pct}%
                                </Badge>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="merchants" className="mt-0">
            <CardMerchantsManager onChanged={() => setRefreshTick((t) => t + 1)} />
          </TabsContent>

          <TabsContent value="journey-config" className="mt-0">
            <CardJourneyConfigEditor />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
