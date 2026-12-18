import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Store, CreditCard, ShieldCheck, Layers } from 'lucide-react';

interface CardJourneyLeadBannerProps {
  tenantId: string;
  phone: string;
}

interface CardLeadSummary {
  id: string;
  full_name: string | null;
  cpf: string | null;
  selected_product: string | null;
  lgpd_accepted: boolean;
  lgpd_version: string | null;
  decision_status: string;
  approved_limit: number | null;
  last_step_reached: string | null;
  card_merchants?: { name: string } | null;
  card_stores?: { name: string; qr_code_slug: string } | null;
}

function maskCpf(raw?: string | null) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length !== 11) return '—';
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

export function CardJourneyLeadBanner({ tenantId, phone }: CardJourneyLeadBannerProps) {
  const [lead, setLead] = useState<CardLeadSummary | null>(null);

  useEffect(() => {
    let active = true;
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    if (!tenantId || !cleanPhone) {
      setLead(null);
      return;
    }

    async function fetchLead() {
      const { data } = await supabase
        .from('card_journey_leads')
        .select(
          'id, full_name, cpf, selected_product, lgpd_accepted, lgpd_version, decision_status, approved_limit, last_step_reached, card_merchants(name), card_stores(name, qr_code_slug)'
        )
        .eq('tenant_id', tenantId)
        .eq('phone', cleanPhone)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (active) {
        setLead((data as unknown as CardLeadSummary) || null);
      }
    }

    fetchLead();
    return () => {
      active = false;
    };
  }, [tenantId, phone]);

  if (!lead) return null;

  const productLabel =
    lead.selected_product === 'private_label'
      ? 'Cartão da Loja'
      : lead.selected_product === 'open_credit'
      ? 'Cartão de Crédito'
      : 'Em escolha';

  return (
    <div className="px-4 py-2 bg-[#044A52]/10 dark:bg-[#044A52]/30 border-b border-[#00B5B8]/30 flex items-center justify-between gap-3 flex-wrap text-xs">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#044A52] dark:text-[#00B5B8]">
          <Store className="h-3.5 w-3.5" />
          {lead.card_merchants?.name || 'Mercado Parceiro'}
          {lead.card_stores?.qr_code_slug && (
            <span className="font-mono text-[10px] opacity-75">[{lead.card_stores.qr_code_slug}]</span>
          )}
        </span>

        <span className="inline-flex items-center gap-1 text-foreground">
          <CreditCard className="h-3.5 w-3.5 text-[#00B5B8]" />
          {productLabel}
        </span>

        <span className="text-muted-foreground font-mono text-[11px]">
          CPF: {maskCpf(lead.cpf)}
        </span>

        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Layers className="h-3.5 w-3.5" />
          Etapa: <strong className="text-foreground font-mono text-[11px]">{lead.last_step_reached || '—'}</strong>
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Badge
          variant="outline"
          className={
            lead.lgpd_accepted
              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px] gap-1'
              : 'bg-amber-50 text-amber-700 border-amber-300 text-[10px] gap-1'
          }
        >
          <ShieldCheck className="h-3 w-3" />
          {lead.lgpd_accepted ? `LGPD OK (${lead.lgpd_version || 'v1'})` : 'LGPD Pendente'}
        </Badge>

        {lead.approved_limit && Number(lead.approved_limit) > 0 && (
          <Badge className="bg-[#044A52] text-[#D4ED00] hover:bg-[#044A52] text-[10px] font-bold">
            Limite: R$ {Number(lead.approved_limit).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </Badge>
        )}

        <Badge variant="outline" className="text-[10px] capitalize">
          {lead.decision_status}
        </Badge>
      </div>
    </div>
  );
}
