import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/contexts/AppContext';
import {
  Search,
  Download,
  RefreshCw,
  ShieldCheck,
  Store,
  CreditCard,
  Loader2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface CardLeadRow {
  id: string;
  mode: string;
  phone: string | null;
  full_name: string | null;
  cpf: string | null;
  selected_product: string | null;
  income_bracket: string | null;
  has_credit_card: boolean | null;
  lgpd_accepted: boolean;
  lgpd_accepted_at: string | null;
  lgpd_version: string | null;
  decision_status: string;
  approved_limit: number | null;
  last_step_reached: string | null;
  created_at: string;
  merchant_id: string;
  promoter_id?: string | null;
  card_merchants?: { name: string } | null;
  card_stores?: { name: string; qr_code_slug: string } | null;
  card_promoters?: { full_name: string; cpf: string; qr_code_slug: string } | null;
}

function formatCpf(raw?: string | null, masked = true) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length !== 11) return '—';
  if (masked) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function formatStatus(status: string) {
  switch (status) {
    case 'approved':
      return { label: 'Aprovado', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'pre_approved':
      return { label: 'Pré-Aprovado', cls: 'bg-[#00B5B8]/15 text-[#044A52] border-[#00B5B8]/40' };
    case 'pending':
      return { label: 'Em análise', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    case 'denied':
      return { label: 'Não aprovado', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'handoff':
      return { label: 'Atendente', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'abandoned':
      return { label: 'Abandono 24h', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'declined_lgpd':
      return { label: 'Sem LGPD', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    default:
      return { label: 'Em andamento', cls: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
}

function formatProduct(p?: string | null) {
  if (p === 'private_label') return 'Cartão da Loja';
  if (p === 'open_credit') return 'Cartão de Crédito';
  return '—';
}

function formatIncome(b?: string | null) {
  if (b === 'ate_1500') return 'Até R$ 1.500';
  if (b === '1501_3000') return 'R$ 1.501 a R$ 3.000';
  if (b === 'acima_3000') return 'Acima de R$ 3.000';
  return b || '—';
}

export function CardJourneyContactsView() {
  const { currentTenant, maskingEnabled } = useApp();
  const [leads, setLeads] = useState<CardLeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [merchantFilter, setMerchantFilter] = useState('all');

  const loadLeads = async () => {
    if (!currentTenant?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('card_journey_leads')
        .select(
          'id, mode, phone, full_name, cpf, selected_product, income_bracket, has_credit_card, lgpd_accepted, lgpd_accepted_at, lgpd_version, decision_status, approved_limit, last_step_reached, created_at, merchant_id, promoter_id, card_merchants(name), card_stores(name, qr_code_slug), card_promoters(full_name, cpf, qr_code_slug)'
        )
        .eq('tenant_id', currentTenant.id)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      setLeads((data as unknown as CardLeadRow[]) || []);
    } catch (err) {
      console.error('Erro ao carregar leads de cartão:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLeads();
  }, [currentTenant?.id]);

  const merchantOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of leads) {
      if (l.merchant_id && l.card_merchants?.name) {
        map.set(l.merchant_id, l.card_merchants.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== 'all' && l.decision_status !== statusFilter) return false;
      if (productFilter !== 'all' && l.selected_product !== productFilter) return false;
      if (merchantFilter !== 'all' && l.merchant_id !== merchantFilter) return false;
      if (!q) return true;
      return (
        (l.full_name || '').toLowerCase().includes(q) ||
        (l.cpf || '').includes(q.replace(/\D/g, '') || q) ||
        (l.phone || '').includes(q) ||
        (l.card_merchants?.name || '').toLowerCase().includes(q) ||
        (l.card_stores?.qr_code_slug || '').toLowerCase().includes(q) ||
        (l.card_promoters?.full_name || '').toLowerCase().includes(q) ||
        (l.card_promoters?.cpf || '').includes(q.replace(/\D/g, '') || q) ||
        (l.card_promoters?.qr_code_slug || '').toLowerCase().includes(q)
      );
    });
  }, [leads, search, statusFilter, productFilter, merchantFilter]);

  const handleExportCsv = () => {
    const headers = [
      'Data',
      'Nome',
      'CPF',
      'Telefone',
      'Supermercado',
      'Loja',
      'Promotor',
      'CPF Promotor',
      'Código QR',
      'Cartão',
      'Renda',
      'LGPD Aceito',
      'Versão LGPD',
      'Status',
      'Limite Aprovado',
      'Origem',
    ];
    const rows = filteredLeads.map((l) => [
      new Date(l.created_at).toLocaleString('pt-BR'),
      l.full_name || '',
      formatCpf(l.cpf, maskingEnabled),
      l.phone || '',
      l.card_merchants?.name || '',
      l.card_stores?.name || '',
      l.card_promoters?.full_name || '',
      l.card_promoters?.cpf ? formatCpf(l.card_promoters.cpf, maskingEnabled) : '',
      l.card_promoters?.qr_code_slug || l.card_stores?.qr_code_slug || '',
      formatProduct(l.selected_product),
      formatIncome(l.income_bracket),
      l.lgpd_accepted ? 'Sim' : 'Não',
      l.lgpd_version || '',
      formatStatus(l.decision_status).label,
      l.approved_limit ? String(l.approved_limit) : '',
      l.mode === 'production' ? 'WhatsApp' : 'Simulação',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clientes-cartao-afinz-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 lg:p-8 max-w-[1600px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-[#044A52] via-[#055861] to-[#007D82] text-white rounded-2xl p-5 shadow-sm">
        <div>
          <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <Users className="h-5 w-5 text-[#D4ED00]" />
            Base de Clientes — Cartão no Caixa
          </h1>
          <p className="text-xs text-white/80 mt-0.5">
            Consulte todos os leads captados via QR Code por CPF, supermercado, produto escolhido e consentimento LGPD.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={loadLeads}
            className="bg-white/10 hover:bg-white/20 text-white border-white/25 gap-1.5 text-xs"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            Atualizar
          </Button>
          <Button
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredLeads.length === 0}
            className="bg-[#D4ED00] hover:bg-[#c2d900] text-[#044A52] font-bold gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar CSV ({filteredLeads.length})
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-2.5 shadow-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, CPF, telefone ou código da loja..."
            className="pl-9 h-9 text-xs"
          />
        </div>

        <select
          value={merchantFilter}
          onChange={(e) => setMerchantFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
        >
          <option value="all">Todos os supermercados</option>
          {merchantOptions.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>

        <select
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
        >
          <option value="all">Todos os cartões</option>
          <option value="private_label">Cartão da Loja</option>
          <option value="open_credit">Cartão de Crédito</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
        >
          <option value="all">Todos os status</option>
          <option value="approved">Aprovado</option>
          <option value="pending">Em análise</option>
          <option value="denied">Não aprovado</option>
          <option value="in_progress">Em andamento</option>
          <option value="abandoned">Abandono 24h</option>
          <option value="handoff">Atendente</option>
          <option value="declined_lgpd">Sem LGPD</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 flex items-center justify-center text-xs text-slate-500 gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-[#00B5B8]" />
            Carregando base de clientes...
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-400">
            Nenhum cliente encontrado para os filtros aplicados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3">Data</th>
                  <th className="text-left px-4 py-3">Cliente</th>
                  <th className="text-left px-3 py-3">CPF</th>
                  <th className="text-left px-3 py-3">Supermercado / Loja</th>
                  <th className="text-left px-3 py-3">Promotor (Comissão)</th>
                  <th className="text-left px-3 py-3">Cartão</th>
                  <th className="text-left px-3 py-3">Renda</th>
                  <th className="text-left px-3 py-3">LGPD</th>
                  <th className="text-right px-3 py-3">Limite</th>
                  <th className="text-right px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeads.map((l) => {
                  const st = formatStatus(l.decision_status);
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                        {new Date(l.created_at).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{l.full_name || 'Sem cadastro ainda'}</p>
                        <p className="text-[11px] text-slate-500">{l.phone || '—'}</p>
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-slate-700">
                        {formatCpf(l.cpf, maskingEnabled)}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-800 flex items-center gap-1">
                          <Store className="h-3.5 w-3.5 text-[#00B5B8] shrink-0" />
                          {l.card_merchants?.name || '—'}
                        </p>
                        <p className="text-[10px] text-slate-500">{l.card_stores?.name || '—'}</p>
                      </td>
                      <td className="px-3 py-3">
                        {l.card_promoters ? (
                          <div>
                            <p className="font-semibold text-[#044A52]">{l.card_promoters.full_name}</p>
                            <p className="text-[10px] font-mono text-slate-400">
                              {formatCpf(l.card_promoters.cpf, maskingEnabled)} · {l.card_promoters.qr_code_slug}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <CreditCard className="h-3.5 w-3.5 text-[#044A52]" />
                          {formatProduct(l.selected_product)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{formatIncome(l.income_bracket)}</td>
                      <td className="px-3 py-3">
                        {l.lgpd_accepted ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] gap-1">
                            <ShieldCheck className="h-3 w-3" />
                            Aceito
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-slate-500">
                            Pendente
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-[#044A52] whitespace-nowrap">
                        {l.approved_limit && Number(l.approved_limit) > 0
                          ? `R$ ${Number(l.approved_limit).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Badge variant="outline" className={cn('text-[10px] font-semibold', st.cls)}>
                          {st.label}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
