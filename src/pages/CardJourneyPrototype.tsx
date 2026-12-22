import React, { useEffect, useRef, useState } from 'react';
import { MainLayout } from '@/components/layout/MainLayout';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/contexts/AppContext';
import { QRCodeSVG } from 'qrcode.react';
import {
  QrCode,
  Smartphone,
  SlidersHorizontal,
  Database,
  RotateCcw,
  Send,
  Headset,
  CheckCircle2,
  ShieldCheck,
  Store,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Loader2,
  X,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface MerchantItem {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  default_journey_id?: string | null;
  partnership_tier: string;
  has_extra_benefit: boolean;
  extra_benefit_text: string | null;
  discount_rule: string;
}

interface StoreItem {
  id: string;
  merchant_id: string;
  name: string;
  qr_code_slug: string;
  whatsapp_number: string | null;
  whatsapp_prefill_text: string;
}

interface PromoterItem {
  id: string;
  merchant_id: string;
  store_id: string;
  full_name: string;
  cpf: string;
  qr_code_slug: string;
  whatsapp_prefill_text: string;
}

interface JourneyMeta {
  id: string;
  journey_key: string;
  version: number;
  name: string;
  lgpd_version: string;
  total_steps: number;
}

interface PromptButton {
  id: string;
  title: string;
}

interface PromptField {
  key: string;
  label: string;
  placeholder?: string;
  input_type?: 'text' | 'email' | 'select' | 'checkbox';
  options?: string[];
  optional?: boolean;
}

interface ActivePrompt {
  step_id: string;
  step_label: string;
  type: 'message' | 'buttons' | 'form' | 'lgpd_consent' | 'api_call' | 'terminal';
  text: string;
  buttons: PromptButton[];
  cta_label?: string | null;
  fields: PromptField[];
}

interface TranscriptMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
  step_id?: string;
}

function renderWhatsAppFormatting(text: string) {
  const lines = String(text || '').split('\n');
  return lines.map((line, lineIdx) => {
    const tokens = line.split(/(\*[^*]+\*|_[^_]+_)/g);
    return (
      <React.Fragment key={lineIdx}>
        {tokens.map((tok, i) => {
          if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
            return (
              <strong key={i} className="font-semibold">
                {tok.slice(1, -1)}
              </strong>
            );
          }
          if (tok.startsWith('_') && tok.endsWith('_') && tok.length > 2) {
            return (
              <em key={i} className="italic opacity-80 text-[11px]">
                {tok.slice(1, -1)}
              </em>
            );
          }
          return <React.Fragment key={i}>{tok}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

function formatTimeBR(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDecisionStatus(status?: string) {
  switch (status) {
    case 'approved':
      return 'Aprovado';
    case 'pre_approved':
      return 'Pré-Aprovado';
    case 'pending':
      return 'Em análise';
    case 'denied':
      return 'Recusado';
    case 'handoff':
      return 'Atendimento humano';
    case 'declined_lgpd':
      return 'Sem autorização LGPD';
    case 'abandoned':
      return 'Abandonado (24h)';
    default:
      return 'Em andamento';
  }
}

function formatProductLabel(product?: string) {
  if (product === 'private_label') return 'Cartão da Loja';
  if (product === 'open_credit') return 'Cartão de Crédito';
  return '—';
}

function formatIncomeLabel(bracket?: string) {
  if (bracket === 'ate_1500') return 'Até R$ 1.500';
  if (bracket === '1501_3000') return 'R$ 1.501 a R$ 3.000';
  if (bracket === 'acima_3000') return 'Acima de R$ 3.000';
  return bracket || '—';
}

function formatSessionStatusLabel(status?: string) {
  if (status === 'completed') return 'Atendimento concluído';
  if (status === 'handoff') return 'Encaminhado para atendente';
  if (status === 'declined_lgpd') return 'Encerrado sem consulta';
  return 'Atendimento encerrado';
}

export default function CardJourneyPrototype() {
  const { currentTenant, canSwitchTenants } = useApp();

  const isRetailCardTenant = Boolean(
    (currentTenant as any)?.planDetails?.product_profile === 'retail_card' ||
    (currentTenant as any)?.plan_details?.product_profile === 'retail_card' ||
    currentTenant?.slug === 'afinz-cartao'
  );

  // Catalog loaded from backend (no hardcoded rules in frontend)
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [merchants, setMerchants] = useState<MerchantItem[]>([]);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [promoters, setPromoters] = useState<PromoterItem[]>([]);
  const [journeys, setJourneys] = useState<JourneyMeta[]>([]);
  const [selectedJourneyKey, setSelectedJourneyKey] = useState<string>('');
  const [journeyMeta, setJourneyMeta] = useState<JourneyMeta | null>(null);

  // Demo controls (collapsed by default per Spec Section 6)
  const [showDemoControls, setShowDemoControls] = useState(false);
  const [showLeadPanel, setShowLeadPanel] = useState(false);
  const [selectedStoreSlug, setSelectedStoreSlug] = useState<string>('');
  const [selectedPromoterSlug, setSelectedPromoterSlug] = useState<string>('');
  const [mockDecision, setMockDecision] = useState<'approved' | 'pre_approved' | 'denied'>('approved');
  const [mockLimit, setMockLimit] = useState<string>('1850');

  // Step 1 (Cashier) -> Step 2 (WhatsApp Simulator)
  const [qrVisible, setQrVisible] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionStatus, setSessionStatus] = useState<string>('idle');
  const [currentStepLabel, setCurrentStepLabel] = useState<string>('');
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [activePrompt, setActivePrompt] = useState<ActivePrompt | null>(null);
  const [leadSnapshot, setLeadSnapshot] = useState<Record<string, any> | null>(null);

  // Simulator input & WhatsApp Flow form modal
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [freeText, setFreeText] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activePrompt, busy]);

  useEffect(() => {
    let mounted = true;
    async function loadCatalog() {
      setLoadingCatalog(true);
      setErrorBanner(null);
      try {
        const { data, error } = await supabase.functions.invoke('journey-engine', {
          body: {
            action: 'catalog',
            tenant_id: currentTenant?.id || undefined,
          },
        });
        if (error) throw error;
        if (!mounted) return;
        const loadedMerchants: MerchantItem[] = data?.merchants || [];
        setMerchants(loadedMerchants);
        const loadedStores: StoreItem[] = data?.stores || [];
        const loadedPromoters: PromoterItem[] = data?.promoters || [];
        setStores(loadedStores);
        setPromoters(loadedPromoters);
        const jList: JourneyMeta[] = Array.isArray(data?.journeys)
          ? data.journeys
          : data?.journey
          ? [data.journey]
          : [];
        setJourneys(jList);

        const defaultMerchant = loadedMerchants[0] || null;
        const boundJourney =
          (defaultMerchant?.default_journey_id &&
            jList.find((j) => j.id === defaultMerchant.default_journey_id)) ||
          jList[0] ||
          null;

        setJourneyMeta(boundJourney);
        if (boundJourney) {
          setSelectedJourneyKey(boundJourney.journey_key);
          if (boundJourney.journey_key === 'retail_card_journey_hirota_organic') {
            setMockDecision('pre_approved');
          }
        }
        if (loadedStores.length > 0) {
          setSelectedStoreSlug(loadedStores[0].qr_code_slug);
          const firstStorePromoter = loadedPromoters.find((p) => p.store_id === loadedStores[0].id);
          setSelectedPromoterSlug(firstStorePromoter?.qr_code_slug || '');
        }
      } catch (err: any) {
        if (mounted) {
          setErrorBanner(err?.message || 'Erro ao carregar catálogo da jornada.');
        }
      } finally {
        if (mounted) setLoadingCatalog(false);
      }
    }
    loadCatalog();
    return () => {
      mounted = false;
    };
  }, [currentTenant?.id]);

  const selectedStore = stores.find((s) => s.qr_code_slug === selectedStoreSlug) || stores[0] || null;
  const selectedMerchant =
    merchants.find((m) => m.id === selectedStore?.merchant_id) || merchants[0] || null;
  const storePromoters = promoters.filter((p) => p.store_id === selectedStore?.id);
  const selectedPromoter =
    storePromoters.find((p) => p.qr_code_slug === selectedPromoterSlug) || storePromoters[0] || null;

  const activeQrSlug = selectedPromoter?.qr_code_slug || selectedStore?.qr_code_slug || '';
  const activePrefillText =
    selectedPromoter?.whatsapp_prefill_text || selectedStore?.whatsapp_prefill_text || '';

  const qrUrl = selectedStore
    ? `https://wa.me/${selectedStore.whatsapp_number || '5511999990001'}?text=${encodeURIComponent(
        activePrefillText
      )}`
    : '';

  const resetSimulation = () => {
    setQrVisible(false);
    setSessionId(null);
    setSessionStatus('idle');
    setCurrentStepLabel('');
    setMessages([]);
    setActivePrompt(null);
    setLeadSnapshot(null);
    setFormOpen(false);
    setFormValues({});
    setFormErrors({});
    setFreeText('');
    setErrorBanner(null);
  };

  // Passo 2: Clicar no QR Code inicia a sessão real no backend (journey-engine)
  const handleQrClickStart = async () => {
    if (!selectedStore || busy) return;
    setBusy(true);
    setErrorBanner(null);
    setFormOpen(false);
    setFormErrors({});
    try {
      const { data, error } = await supabase.functions.invoke('journey-engine', {
        body: {
          action: 'start',
          mode: 'prototype',
          store_slug: activeQrSlug || selectedStore.qr_code_slug,
          promoter_slug: selectedPromoter?.qr_code_slug || undefined,
          journey_key: selectedJourneyKey || undefined,
          mock_decision: mockDecision,
          mock_limit: Number(mockLimit) || 1850,
        },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || 'Falha ao iniciar jornada.');

      setSessionId(data.session_id);
      setSessionStatus(data.status);
      setCurrentStepLabel(data.current_step_label || data.current_step);
      setMessages(data.messages || []);
      setActivePrompt(data.active_prompt || null);
      setLeadSnapshot(data.lead_snapshot || null);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Não foi possível iniciar a simulação. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const sendInput = async (payload: {
    input_type: 'button' | 'form' | 'text' | 'handoff';
    button_id?: string;
    text?: string;
    form_payload?: Record<string, string>;
  }) => {
    if (!sessionId || busy) return;
    setBusy(true);
    setErrorBanner(null);
    try {
      const { data, error } = await supabase.functions.invoke('journey-engine', {
        body: {
          action: 'input',
          session_id: sessionId,
          mock_decision: mockDecision,
          mock_limit: Number(mockLimit) || 1850,
          ...payload,
        },
      });
      if (error) throw error;

      // Backend returned field validation errors (RN-03) — keep form open with server errors
      if (data?.validation_errors) {
        setFormErrors(data.validation_errors);
        return;
      }

      if (!data?.ok) {
        throw new Error(data?.error || 'Falha ao processar resposta.');
      }

      setFormOpen(false);
      setFormErrors({});
      setSessionStatus(data.status);
      setCurrentStepLabel(data.current_step_label || data.current_step);
      setMessages(data.messages || []);
      setActivePrompt(data.active_prompt || null);
      setLeadSnapshot(data.lead_snapshot || null);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Não foi possível processar sua resposta. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendFreeText = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = freeText.trim();
    if (!txt) return;
    setFreeText('');
    sendInput({ input_type: 'text', text: txt });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    sendInput({ input_type: 'form', form_payload: formValues });
  };

  if (currentTenant && !isRetailCardTenant) {
    return (
      <MainLayout>
        <div className="p-8 max-w-xl mx-auto mt-12 bg-card border border-border rounded-2xl text-center space-y-3 shadow-xs">
          <div className="h-12 w-12 rounded-xl bg-slate-100 dark:bg-slate-900 mx-auto flex items-center justify-center text-slate-600">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-foreground">Módulo exclusivo da operação Afinz</h2>
          <p className="text-xs text-muted-foreground">
            Você está conectado na empresa <strong>{currentTenant.name}</strong>. O Protótipo de Cartão no Caixa está habilitado exclusivamente no ambiente da empresa <strong>Afinz</strong>.
          </p>
          {canSwitchTenants && (
            <div className="pt-2">
              <Button asChild size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs">
                <a href="/select-tenant">Trocar para empresa Afinz</a>
              </Button>
            </div>
          )}
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-4">
        {/* Top Header — Identidade Visual Afinz (#044A52 + #00B5B8 + #D4ED00) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-gradient-to-r from-[#044A52] via-[#055861] to-[#007D82] text-white border border-[#00B5B8]/30 rounded-xl p-4 shadow-sm">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <img src="/afinz-logo-white.svg" alt="Afinz" className="h-6 object-contain" />
              <span className="h-4 w-px bg-white/25 hidden sm:inline-block" />
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white flex items-center gap-2">
                Jornada Cartão no Caixa
              </h1>
              <Badge className="bg-[#D4ED00] text-[#044A52] hover:bg-[#D4ED00] font-bold text-[11px] border-0">
                Simulação Interativa
              </Badge>
            </div>
            <p className="text-xs text-white/80 mt-1">
              Passo 1: o caixa apenas convida e exibe o QR Code. Passo 2: ao clicar no QR, o cliente inicia a contratação pelo WhatsApp.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDemoControls((v) => !v)}
              className="gap-1.5 text-xs bg-white/10 hover:bg-white/20 text-white border-white/25"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Cenário
              {showDemoControls ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowLeadPanel((v) => !v)}
              className={cn(
                'gap-1.5 text-xs bg-white/10 hover:bg-white/20 text-white border-white/25',
                showLeadPanel && 'bg-[#D4ED00] text-[#044A52] hover:bg-[#c5dc00] border-[#D4ED00] font-semibold'
              )}
            >
              <Database className="h-3.5 w-3.5" />
              Dados do Lead
              {leadSnapshot && (
                <span className="h-2 w-2 rounded-full bg-[#D4ED00]" />
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={resetSimulation}
              className="gap-1.5 text-xs text-white/85 hover:text-white hover:bg-white/15"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reiniciar
            </Button>
          </div>
        </div>

        {/* Collapsible Demo Controls (Recolhido por padrão — Spec Seção 6) */}
        {showDemoControls && (
          <div className="bg-slate-50 dark:bg-slate-900/60 border border-border rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Jornada para Simular</Label>
              <select
                value={selectedJourneyKey}
                onChange={(e) => {
                  const key = e.target.value;
                  setSelectedJourneyKey(key);
                  setJourneyMeta(journeys.find((j) => j.journey_key === key) || null);
                  resetSimulation();
                }}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
              >
                {journeys.map((j) => (
                  <option key={j.id} value={j.journey_key}>
                    {j.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground">
                Alterne entre Jornada 1, Jornada 2 e outros formatos configurados.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Supermercado / Loja (Perfil de Parceria)</Label>
              <select
                value={selectedStoreSlug}
                onChange={(e) => {
                  const newSlug = e.target.value;
                  setSelectedStoreSlug(newSlug);
                  const st = stores.find((s) => s.qr_code_slug === newSlug);
                  const firstPr = st ? promoters.find((p) => p.store_id === st.id) : null;
                  setSelectedPromoterSlug(firstPr?.qr_code_slug || '');
                  const merch = st ? merchants.find((m) => m.id === st.merchant_id) : null;
                  const boundJ =
                    merch?.default_journey_id
                      ? journeys.find((j) => j.id === merch.default_journey_id)
                      : null;
                  if (boundJ) {
                    setSelectedJourneyKey(boundJ.journey_key);
                    setJourneyMeta(boundJ);
                    if (boundJ.journey_key === 'retail_card_journey_hirota_organic') {
                      setMockDecision('pre_approved');
                    }
                  }
                  resetSimulation();
                }}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
              >
                {stores.map((st) => {
                  const m = merchants.find((item) => item.id === st.merchant_id);
                  return (
                    <option key={st.id} value={st.qr_code_slug}>
                      {m?.name} ({m?.has_extra_benefit ? 'Com Benefício Extra' : 'Sem Benefício Extra'}) — {st.name}
                    </option>
                  );
                })}
              </select>
              {selectedMerchant && (
                <p className="text-[11px] text-muted-foreground">
                  {selectedMerchant.has_extra_benefit
                    ? '✅ Benefício extra ativo na conversa'
                    : 'ℹ️ Sem benefício extra (conversa omite menção)'}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Perfil / Resultado da Análise</Label>
              <div className="flex gap-1.5">
                {(['approved', 'pre_approved', 'denied'] as const).map((dec) => (
                  <Button
                    key={dec}
                    type="button"
                    size="sm"
                    variant={mockDecision === dec ? 'default' : 'outline'}
                    onClick={() => {
                      setMockDecision(dec);
                      resetSimulation();
                    }}
                    className={cn(
                      'flex-1 text-[11px] h-9 px-2',
                      mockDecision === dec && dec === 'approved' && 'bg-emerald-600 hover:bg-emerald-700',
                      mockDecision === dec && dec === 'pre_approved' && 'bg-[#00B5B8] hover:bg-[#009b9e] text-white',
                      mockDecision === dec && dec === 'denied' && 'bg-slate-700 hover:bg-slate-800'
                    )}
                  >
                    {dec === 'approved'
                      ? selectedJourneyKey === 'retail_card_journey_2_fast'
                        ? 'Não Conhecido (C)'
                        : 'Aprovado'
                      : dec === 'pre_approved'
                      ? selectedJourneyKey === 'retail_card_journey_2_fast'
                        ? 'Pré-Aprovado (A)'
                        : 'Pré-Aprovado'
                      : selectedJourneyKey === 'retail_card_journey_2_fast'
                      ? 'Recusado (B)'
                      : 'Recusado'}
                  </Button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {mockDecision === 'pre_approved'
                  ? '⚡ Fluxo simplificado: pula renda e cartão atual e já apresenta a oferta.'
                  : 'Fluxo padrão completo com coleta de renda e cartão atual.'}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Limite Simulado (Aprovado / Pré-Aprovado)</Label>
              <Input
                type="number"
                value={mockLimit}
                onChange={(e) => setMockLimit(e.target.value)}
                disabled={mockDecision === 'denied'}
                className="h-9 text-xs"
                placeholder="1850"
              />
            </div>
          </div>
        )}

        {errorBanner && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Main Workspace: Step 1 (Cashier) + Step 2 (WhatsApp) + Collapsible Lead Drawer */}
        <div className={cn('grid gap-4', showLeadPanel ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1 lg:grid-cols-12')}>
          {/* PASSO 1 — TELA DO CAIXA */}
          <div className={cn(showLeadPanel ? 'lg:col-span-4' : 'lg:col-span-5', 'bg-card border border-border rounded-2xl p-5 flex flex-col justify-between shadow-xs')}>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Badge className="bg-[#044A52] text-[#D4ED00] text-[11px] font-bold border-0">
                  PASSO 1 · CAIXA DO SUPERMERCADO
                </Badge>
                {selectedMerchant && (
                  <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <Store className="h-3.5 w-3.5" />
                    {selectedMerchant.name}
                  </span>
                )}
              </div>

              {/* Seletor de Promotor (QR Code individual para comissionamento) */}
              {storePromoters.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground">
                    Promotor no Caixa (Comissionamento Individual)
                  </Label>
                  <select
                    value={selectedPromoter?.qr_code_slug || ''}
                    onChange={(e) => {
                      setSelectedPromoterSlug(e.target.value);
                      resetSimulation();
                    }}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
                  >
                    {storePromoters.map((pr) => (
                      <option key={pr.id} value={pr.qr_code_slug}>
                        {pr.full_name} — QR {pr.qr_code_slug}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Script do Operador */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-border p-4 space-y-2">
                <p className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground">
                  Fala do Operador de Caixa
                </p>
                <p className="text-base font-semibold text-foreground leading-snug">
                  “Quer ganhar desconto na sua próxima compra?”
                </p>
                <p className="text-xs text-muted-foreground">
                  O caixa <strong>não digita CPF nem nome</strong>. Se o cliente disser não, segue normalmente. Se disser sim, basta exibir o QR Code abaixo.
                </p>
              </div>

              {loadingCatalog ? (
                <div className="py-12 flex items-center justify-center text-muted-foreground text-xs gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando configuração da loja...
                </div>
              ) : !qrVisible ? (
                <div className="py-8 flex flex-col items-center justify-center text-center space-y-4 border-2 border-dashed border-border rounded-xl p-6">
                  <div className="h-14 w-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600">
                    <QrCode className="h-7 w-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Aguardando resposta do cliente</p>
                    <p className="text-xs text-muted-foreground max-w-xs">
                      Clique abaixo quando o cliente demonstrar interesse em ganhar o desconto.
                    </p>
                  </div>
                  <Button
                    size="lg"
                    onClick={() => setQrVisible(true)}
                    className="bg-[#00B5B8] hover:bg-[#009b9e] text-white font-bold gap-2 shadow-sm"
                  >
                    <QrCode className="h-4 w-4" />
                    Cliente disse sim: mostrar QR
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center text-center space-y-3">
                  <button
                    type="button"
                    onClick={handleQrClickStart}
                    disabled={busy}
                    className="group relative p-5 bg-white rounded-2xl border-2 border-[#00B5B8] shadow-md hover:shadow-lg hover:scale-[1.01] transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00B5B8]"
                    title="Clique no QR Code para iniciar a simulação no WhatsApp"
                  >
                    <QRCodeSVG
                      value={qrUrl || 'https://wa.me/5511999990001'}
                      size={196}
                      level="M"
                      includeMargin={false}
                      fgColor="#044A52"
                    />
                    <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-center gap-1.5 text-xs font-bold text-[#044A52] bg-[#D4ED00]/30 rounded-lg py-1.5 px-2">
                      {busy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Iniciando WhatsApp...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" />
                          Clique no QR para simular Passo 2 →
                        </>
                      )}
                    </div>
                  </button>

                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <p className="font-medium text-foreground">
                      {selectedMerchant?.name} · {selectedStore?.name}
                    </p>
                    {selectedPromoter && (
                      <p className="text-xs font-semibold text-[#007D82]">
                        Promotor: {selectedPromoter.full_name}
                      </p>
                    )}
                    <p className="text-[11px] font-mono">
                      Código Único: {activeQrSlug}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Sem digitação de dados no caixa
              </span>
              <span>Protegido pela LGPD</span>
            </div>
          </div>

          {/* PASSO 2 — CELULAR DO CLIENTE (SIMULADOR WHATSAPP) */}
          <div className={cn(showLeadPanel ? 'lg:col-span-5' : 'lg:col-span-7', 'flex flex-col items-center')}>
            <div className="w-full max-w-[440px] bg-[#efeae2] dark:bg-slate-950 rounded-[28px] border-[6px] border-slate-800 shadow-xl overflow-hidden flex flex-col h-[640px] relative">
              {/* WhatsApp Header */}
              <div className="bg-[#075e54] text-white px-4 py-3 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-9 w-9 rounded-full bg-emerald-500/20 border border-white/30 flex items-center justify-center shrink-0">
                    <Smartphone className="h-4 w-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold truncate">
                        {selectedMerchant?.name || 'Cartão Parceiro'}
                      </p>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                    </div>
                    <p className="text-[11px] text-emerald-100 truncate">
                      {sessionId
                        ? `Etapa: ${currentStepLabel}`
                        : 'Passo 2 · Aguardando leitura do QR Code'}
                    </p>
                  </div>
                </div>

                {sessionId && sessionStatus === 'active' && (
                  <button
                    type="button"
                    onClick={() => sendInput({ input_type: 'handoff', text: 'Quero falar com um atendente' })}
                    disabled={busy}
                    className="text-[11px] bg-white/15 hover:bg-white/25 px-2.5 py-1 rounded-full flex items-center gap-1 transition-colors shrink-0"
                    title="Falar com um atendente"
                  >
                    <Headset className="h-3 w-3" />
                    Atendente
                  </button>
                )}
              </div>

              {/* Chat Messages Area */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {!sessionId ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
                    <div className="h-12 w-12 rounded-full bg-white/80 dark:bg-slate-900 flex items-center justify-center shadow-xs">
                      <QrCode className="h-6 w-6 text-emerald-700" />
                    </div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 max-w-[260px]">
                      Exiba o QR Code no <strong>Passo 1</strong> e clique sobre ele para iniciar a jornada do cliente no WhatsApp.
                    </p>
                  </div>
                ) : (
                  <>
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={cn(
                          'flex flex-col max-w-[88%]',
                          msg.sender === 'user' ? 'ml-auto items-end' : 'mr-auto items-start'
                        )}
                      >
                        <div
                          className={cn(
                            'rounded-xl px-3 py-2 text-[13px] leading-relaxed shadow-xs',
                            msg.sender === 'user'
                              ? 'bg-[#d9fdd3] text-slate-900 rounded-tr-none'
                              : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-tl-none'
                          )}
                        >
                          <div>{renderWhatsAppFormatting(msg.text)}</div>
                          <div className="text-[10px] text-slate-500 text-right mt-1">
                            {formatTimeBR(msg.timestamp)}
                          </div>
                        </div>
                      </div>
                    ))}

                    {/* Interactive Prompt Controls (Buttons or WhatsApp Flow CTA) */}
                    {activePrompt && sessionStatus === 'active' && (
                      <div className="space-y-1.5 pt-1 max-w-[88%]">
                        {activePrompt.type === 'form' && (
                          <button
                            type="button"
                            onClick={() => {
                              setFormErrors({});
                              setFormOpen(true);
                            }}
                            disabled={busy}
                            className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/50 text-emerald-700 dark:text-emerald-400 font-semibold text-xs flex items-center justify-center gap-2 shadow-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
                          >
                            <ClipboardList className="h-4 w-4" />
                            {activePrompt.cta_label || 'Abrir formulário'}
                          </button>
                        )}

                        {(activePrompt.type === 'buttons' || activePrompt.type === 'lgpd_consent') &&
                          activePrompt.buttons.map((btn) => (
                            <button
                              key={btn.id}
                              type="button"
                              onClick={() =>
                                sendInput({ input_type: 'button', button_id: btn.id, text: btn.title })
                              }
                              disabled={busy}
                              className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[#008069] dark:text-emerald-400 font-semibold text-xs text-center shadow-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
                            >
                              {btn.title}
                            </button>
                          ))}
                      </div>
                    )}

                    {busy && (
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-600 bg-white/90 rounded-full px-3 py-1 w-fit shadow-xs">
                        <Loader2 className="h-3 w-3 animate-spin text-[#008069]" />
                        Digitando...
                      </div>
                    )}

                    {sessionStatus !== 'active' && (
                      <div className="pt-2 flex justify-center">
                        <Badge variant="outline" className="bg-white/90 text-slate-700 text-[11px] px-3 py-1">
                          {formatSessionStatusLabel(sessionStatus)}
                        </Badge>
                      </div>
                    )}

                    <div ref={chatEndRef} />
                  </>
                )}
              </div>

              {/* Free Text Input (tests RN-05 out-of-order & RN-08 human handoff) */}
              <form
                onSubmit={handleSendFreeText}
                className="bg-[#f0f2f5] dark:bg-slate-900 px-3 py-2 flex items-center gap-2 border-t border-slate-200 dark:border-slate-800 shrink-0"
              >
                <Input
                  value={freeText}
                  onChange={(e) => setFreeText(e.target.value)}
                  disabled={!sessionId || sessionStatus !== 'active' || busy}
                  placeholder={
                    sessionId
                      ? 'Digite uma mensagem...'
                      : 'Escaneie ou clique no QR Code no Passo 1'
                  }
                  className="bg-white dark:bg-slate-950 border-0 rounded-full text-xs h-9"
                />
                <Button
                  type="submit"
                  size="icon"
                  disabled={!sessionId || sessionStatus !== 'active' || busy || !freeText.trim()}
                  className="h-9 w-9 rounded-full bg-[#008069] hover:bg-[#006d59] text-white shrink-0"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </form>

              {/* WhatsApp Flow Native-Style Bottom Sheet Modal (Identificação ou Complementação) */}
              {formOpen && activePrompt?.type === 'form' && (
                <div className="absolute inset-0 bg-black/50 flex items-end z-20">
                  <form
                    onSubmit={handleSubmitForm}
                    className="w-full max-h-[85%] overflow-y-auto bg-white dark:bg-slate-900 rounded-t-2xl p-4 space-y-3 shadow-2xl animate-in slide-in-from-bottom duration-200"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-border sticky top-0 bg-white dark:bg-slate-900 z-10">
                      <div>
                        <p className="text-sm font-bold text-foreground">
                          {activePrompt.cta_label || 'Cadastro Rápido'}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Preencha os campos abaixo para continuar pelo WhatsApp
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormOpen(false)}
                        className="p-1 rounded-full hover:bg-muted"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    {activePrompt.fields.map((field) => {
                      if (field.input_type === 'checkbox') {
                        const checked = formValues[field.key] === 'true';
                        return (
                          <div key={field.key} className="space-y-1">
                            <label className="flex items-start gap-2.5 p-2 rounded-lg border border-slate-200 bg-slate-50/70 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setFormValues((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.checked ? 'true' : 'false',
                                  }))
                                }
                                className="mt-0.5 h-4 w-4 accent-[#008069] shrink-0"
                              />
                              <span className="text-xs text-slate-800 leading-snug">
                                {field.label}
                              </span>
                            </label>
                            {formErrors[field.key] && (
                              <p className="text-[11px] text-rose-600 font-medium">
                                {formErrors[field.key]}
                              </p>
                            )}
                          </div>
                        );
                      }

                      if (field.input_type === 'select' && Array.isArray(field.options)) {
                        return (
                          <div key={field.key} className="space-y-1">
                            <Label className="text-xs font-semibold">{field.label}</Label>
                            <select
                              value={formValues[field.key] || ''}
                              onChange={(e) =>
                                setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                              }
                              className={cn(
                                'w-full h-9 rounded-md border border-input bg-background px-3 text-xs',
                                formErrors[field.key] && 'border-rose-500'
                              )}
                            >
                              <option value="">Selecione...</option>
                              {field.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                            {formErrors[field.key] && (
                              <p className="text-[11px] text-rose-600 font-medium">
                                {formErrors[field.key]}
                              </p>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div key={field.key} className="space-y-1">
                          <Label className="text-xs font-semibold">{field.label}</Label>
                          <Input
                            type={field.input_type === 'email' ? 'email' : 'text'}
                            value={formValues[field.key] || ''}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            placeholder={field.placeholder}
                            className={cn(
                              'h-9 text-xs',
                              formErrors[field.key] && 'border-rose-500 focus-visible:ring-rose-500'
                            )}
                          />
                          {formErrors[field.key] && (
                            <p className="text-[11px] text-rose-600 font-medium">
                              {formErrors[field.key]}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    <Button
                      type="submit"
                      disabled={busy}
                      className="w-full bg-[#008069] hover:bg-[#006d59] text-white text-xs font-semibold h-10"
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        'Confirmar e enviar'
                      )}
                    </Button>
                  </form>
                </div>
              )}
            </div>
          </div>

          {/* PAINEL DE DADOS DO LEAD (Recolhido por padrão — Spec Seção 6) */}
          {showLeadPanel && (
            <div className="lg:col-span-3 bg-card border border-border rounded-2xl p-4 shadow-xs flex flex-col h-[640px]">
              <div className="flex items-center justify-between pb-2.5 border-b border-border">
                <div className="flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Lead Capturado
                  </h2>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  Tempo real
                </Badge>
              </div>

              {!leadSnapshot ? (
                <div className="flex-1 flex items-center justify-center text-center text-xs text-muted-foreground p-4">
                  Inicie a jornada clicando no QR Code para acompanhar os dados coletados do cliente em tempo real.
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto pt-3 space-y-3 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Status:</span>
                      <Badge variant="outline" className="text-[10px]">
                        {formatDecisionStatus(leadSnapshot.decision_status)}
                      </Badge>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Etapa atual:</span>
                      <span className="font-medium text-[11px]">{currentStepLabel || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Nome:</span>
                      <span className="font-medium text-right">{leadSnapshot.full_name || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">CPF:</span>
                      <span className="font-mono text-[11px]">{leadSnapshot.cpf || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Cartão escolhido:</span>
                      <span className="font-medium">{formatProductLabel(leadSnapshot.selected_product)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Faixa de renda:</span>
                      <span className="font-medium">{formatIncomeLabel(leadSnapshot.income_bracket)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Já possui cartão:</span>
                      <span className="font-medium">
                        {leadSnapshot.has_credit_card === true
                          ? 'Sim'
                          : leadSnapshot.has_credit_card === false
                          ? 'Não'
                          : '—'}
                      </span>
                    </div>
                    {leadSnapshot.approved_limit && (
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Limite aprovado:</span>
                        <span className="font-bold text-emerald-600">
                          R$ {Number(leadSnapshot.approved_limit).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Consentimento LGPD */}
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-border space-y-1">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                      <ShieldCheck className="h-3 w-3 text-emerald-600" />
                      Consentimento LGPD
                    </p>
                    <p className="text-[11px]">
                      Autorização:{' '}
                      <strong className={leadSnapshot.lgpd_accepted ? 'text-emerald-600' : 'text-amber-600'}>
                        {leadSnapshot.lgpd_accepted ? 'Autorizado' : 'Pendente'}
                      </strong>
                    </p>
                    {leadSnapshot.lgpd_version && (
                      <p className="text-[10px] text-muted-foreground">
                        Versão do termo: {leadSnapshot.lgpd_version}
                      </p>
                    )}
                    {leadSnapshot.lgpd_accepted_at && (
                      <p className="text-[10px] text-muted-foreground">
                        Registrado em: {new Date(leadSnapshot.lgpd_accepted_at).toLocaleString('pt-BR')}
                      </p>
                    )}
                  </div>

                  {/* Registro completo */}
                  <details className="pt-1">
                    <summary className="text-[11px] font-semibold text-muted-foreground cursor-pointer hover:text-foreground">
                      Ver registro completo
                    </summary>
                    <pre className="mt-2 p-2 rounded-lg bg-slate-950 text-emerald-300 text-[10px] overflow-x-auto max-h-48">
                      {JSON.stringify(leadSnapshot, null, 2)}
                    </pre>
                  </details>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </MainLayout>
  );
}
