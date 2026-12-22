import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Store, CreditCard, ShieldCheck, Layers, UserCheck } from 'lucide-react';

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
  card_promoters?: { full_name: string; qr_code_slug: string } | null;
}

const STEP_LABELS_PT: Record<string, string> = {
  welcome: 'Boas-vindas',
  product_faq: 'Dúvidas e Benefícios',
  closing_declined: 'Encerrado (Agora não)',
  registration_form: 'Cadastro (Nome e CPF)',
  not_found_intro: 'Análise Complementar',
  not_found_income: 'Faixa de Renda',
  not_found_has_card: 'Cartão Atual',
  not_found_lgpd_consult: 'Autorização LGPD',
  not_found_credit_check: 'Análise de Crédito',
  eligibility_approved_after_analysis: 'Aprovado na Análise',
  eligibility_pre_approved: 'Oferta Pré-Aprovada',
  eligibility_not_pre_approved: 'Não Aprovado (Clube)',
  explain_offer: 'Explicação da Oferta',
  objection_menu: 'Dúvidas / Objeções',
  objection_menu_2: 'Outras Dúvidas',
  objection_has_card: 'Objeção: Já tem cartão',
  objection_fee: 'Objeção: Anuidade',
  objection_debt: 'Objeção: Endividamento',
  objection_security: 'Objeção: Segurança',
  objection_think: 'Objeção: Vou pensar',
  closing_reminder: 'Lembrete Agendado',
  formal_opt_in: 'Aceite Formal (LGPD)',
  closing_lgpd_declined: 'Sem Autorização LGPD',
  choose_issuance_path: 'Escolha de Emissão',
  transfer_consultant_11b: 'Consultor Afinz',
  result_issued_12: 'Cartão Emitido',
  journey_c_credit_engine_15: 'Motor de Crédito',
  journey_a_pre_approved_5: 'Pré-Aprovação',
  journey_a_complementary_6: 'Complementação Cadastral',
  journey_a_document_7: 'Foto do RG/CNH',
  journey_a_register_8_10: 'Cadastro Concluído (App)',
  journey_b_denied_14: 'Recusado (30 dias)',
  pre_approved_offer: 'Oferta Pré-Aprovada',
  pre_approved_discounts: 'Descontos do Mercado',
  pre_approved_card_info: 'Detalhes do Cartão',
  pre_approved_lgpd: 'Aceite LGPD',
  result_pre_approved: 'Pré-Aprovado Ativado',
  explain_benefit: 'Explicação dos Benefícios',
  choose_product: 'Escolha do Cartão',
  confirm_data: 'Confirmação de Dados',
  income_bracket: 'Faixa de Renda',
  has_credit_card: 'Cartão Atual',
  lgpd_consent: 'Consentimento LGPD',
  credit_analysis: 'Análise de Crédito',
  result_approved: 'Aprovado',
  result_denied: 'Recusado',
  handoff: 'Atendimento Humano',
};

const STATUS_LABELS_PT: Record<string, { label: string; cls: string }> = {
  approved: { label: 'Aprovado', cls: 'bg-emerald-50 text-emerald-700 border-emerald-300' },
  pre_approved: { label: 'Pré-Aprovado', cls: 'bg-[#00B5B8]/15 text-[#044A52] border-[#00B5B8]/40' },
  denied: { label: 'Recusado', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  pending: { label: 'Em análise', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  handoff: { label: 'Atendimento Humano', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  abandoned: { label: 'Abandonado (24h)', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  declined_lgpd: { label: 'Sem LGPD', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  in_progress: { label: 'Em andamento', cls: 'bg-slate-50 text-slate-700 border-slate-200' },
};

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
          'id, full_name, cpf, selected_product, lgpd_accepted, lgpd_version, decision_status, approved_limit, last_step_reached, card_merchants(name), card_stores(name, qr_code_slug), card_promoters(full_name, qr_code_slug)'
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

  const stepLabel =
    (lead.last_step_reached && STEP_LABELS_PT[lead.last_step_reached]) ||
    'Em atendimento';

  const statusMeta = STATUS_LABELS_PT[lead.decision_status] || {
    label: 'Em andamento',
    cls: 'bg-slate-50 text-slate-700 border-slate-200',
  };

  return (
    <div className="px-4 py-2 bg-[#044A52]/10 dark:bg-[#044A52]/30 border-b border-[#00B5B8]/30 flex items-center justify-between gap-3 flex-wrap text-xs">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#044A52] dark:text-[#00B5B8]">
          <Store className="h-3.5 w-3.5" />
          {lead.card_merchants?.name || 'Mercado Parceiro'}
          {(lead.card_promoters?.qr_code_slug || lead.card_stores?.qr_code_slug) && (
            <span className="font-mono text-[10px] opacity-75">
              [{lead.card_promoters?.qr_code_slug || lead.card_stores?.qr_code_slug}]
            </span>
          )}
        </span>

        {lead.card_promoters?.full_name && (
          <span className="inline-flex items-center gap-1 text-foreground">
            <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
            {lead.card_promoters.full_name}
          </span>
        )}

        <span className="inline-flex items-center gap-1 text-foreground">
          <CreditCard className="h-3.5 w-3.5 text-[#00B5B8]" />
          {productLabel}
        </span>

        <span className="text-muted-foreground font-mono text-[11px]">
          CPF: {maskCpf(lead.cpf)}
        </span>

        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Layers className="h-3.5 w-3.5" />
          Etapa: <strong className="text-foreground text-[11px]">{stepLabel}</strong>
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
          {lead.lgpd_accepted ? 'LGPD Autorizada' : 'LGPD Pendente'}
        </Badge>

        {lead.approved_limit && Number(lead.approved_limit) > 0 && (
          <Badge className="bg-[#044A52] text-[#D4ED00] hover:bg-[#044A52] text-[10px] font-bold">
            Limite: R$ {Number(lead.approved_limit).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </Badge>
        )}

        <Badge variant="outline" className={`text-[10px] font-semibold ${statusMeta.cls}`}>
          {statusMeta.label}
        </Badge>
      </div>
    </div>
  );
}
