import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '@/contexts/AppContext';
import { api } from '@/services/api';
import { supabase } from '@/lib/supabase';
import { SalesCockpitLead, PipelineStage, formatPhoneBR, formatCNPJ, salesCockpitService } from '@/services/salesCockpit.service';
import { MainLayout } from '@/components/layout/MainLayout';
import { ChatArea } from '@/components/conversations/ChatArea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Textarea } from '@/components/ui/textarea';
import { 
  Search, 
  ChevronDown,
  CheckCircle2, 
  Clock, 
  ShieldCheck, 
  User, 
  Zap,
  Layers,
  AlertTriangle,
  Flame,
  Info,
  CreditCard,
  Percent,
  Calendar,
  Building2,
  Phone,
  UserCheck,
  UserMinus,
  XCircle,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen
} from 'lucide-react';
import { formatDistanceToNow, differenceInHours } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

// Cores com alto contraste em fundo claro (sem tons desbotados)
const STAGE_CONFIG: Record<PipelineStage, { label: string; textClass: string; bgClass: string; borderClass: string }> = {
  pending_contact: {
    label: 'Pendente de Contato',
    textClass: 'text-amber-800 dark:text-amber-300 font-semibold',
    bgClass: 'bg-amber-100 dark:bg-amber-950/40',
    borderClass: 'border-amber-300 dark:border-amber-700/60'
  },
  in_contact: {
    label: 'Em Contato',
    textClass: 'text-blue-800 dark:text-blue-300 font-semibold',
    bgClass: 'bg-blue-100 dark:bg-blue-950/40',
    borderClass: 'border-blue-300 dark:border-blue-700/60'
  },
  contract_sent: {
    label: 'Contrato Enviado',
    textClass: 'text-purple-800 dark:text-purple-300 font-semibold',
    bgClass: 'bg-purple-100 dark:bg-purple-950/40',
    borderClass: 'border-purple-300 dark:border-purple-700/60'
  },
  contract_signed: {
    label: 'Contrato Assinado',
    textClass: 'text-emerald-800 dark:text-emerald-300 font-semibold',
    bgClass: 'bg-emerald-100 dark:bg-emerald-950/40',
    borderClass: 'border-emerald-300 dark:border-emerald-700/60'
  },
  declined: {
    label: 'Cliente Desistiu',
    textClass: 'text-rose-800 dark:text-rose-300 font-semibold',
    bgClass: 'bg-rose-100 dark:bg-rose-950/40',
    borderClass: 'border-rose-300 dark:border-rose-700/60'
  }
};

const DECLINE_REASONS = [
  'Taxa de juros / CET considerada alta',
  'Valor da parcela incompatível com o orçamento',
  'Prazo de pagamento inadequado',
  'Já contratou / fechou com outra instituição',
  'Desistiu do investimento / não precisa mais do recurso',
  'Divergência entre sócios / decisão interna',
  'Outro motivo'
];

/**
 * SLA Fiserv 48h:
 * - Verde: Contato recente (últimas 12 horas)
 * - Laranja: Contato entre 12 horas e 36 horas
 * - Vermelho: Contato acima de 36 horas sem atendimento (prestes a estourar 48h)
 */
function getSlaAlertInfo(lastDate: Date, stage: PipelineStage) {
  // Se já foi contatado ou assinado, não tem SLA de urgência
  if (stage !== 'pending_contact') {
    return {
      borderClass: 'border-l-4 border-l-slate-300 dark:border-l-slate-700',
      badgeClass: 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      icon: <Clock className="h-3 w-3 text-slate-500" />,
      tooltip: 'Em andamento'
    };
  }

  const hours = differenceInHours(new Date(), new Date(lastDate));

  if (hours < 12) {
    return {
      borderClass: 'border-l-4 border-l-emerald-500 shadow-sm',
      badgeClass: 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/40 border-emerald-300',
      icon: <Clock className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />,
      tooltip: 'Contato Recente (< 12h)'
    };
  }

  if (hours >= 12 && hours < 36) {
    return {
      borderClass: 'border-l-4 border-l-amber-500 shadow-sm',
      badgeClass: 'text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/40 border-amber-300',
      icon: <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400" />,
      tooltip: 'Atenção: 12h a 36h sem contato'
    };
  }

  return {
    borderClass: 'border-l-4 border-l-rose-500 shadow-sm',
    badgeClass: 'text-rose-800 dark:text-rose-300 bg-rose-100 dark:bg-rose-950/50 border-rose-300 font-bold',
    icon: <AlertTriangle className="h-3 w-3 text-rose-600 dark:text-rose-400" />,
    tooltip: 'Urgente: Acima de 36h sem contato (SLA 48h)'
  };
}

export default function SalesCockpit() {
  const { currentTenant, currentUser, conversations, selectedConversation, setSelectedConversation, takeOverConversation, returnToAI, hasPermission, fetchMessages, unreadCounts, markConversationAsRead } = useApp();
  const [leads, setLeads] = useState<SalesCockpitLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Filtro de status com múltipla escolha (inicia com 'pending_contact' selecionado)
  const [selectedStages, setSelectedStages] = useState<PipelineStage[]>(['pending_contact']);
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(60);
  const [isRaioXOpen, setIsRaioXOpen] = useState(true);

  // Estados do Modal de Desistência do Cliente
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState<string>(DECLINE_REASONS[0]);
  const [otherDeclineReason, setOtherDeclineReason] = useState('');
  const [isSubmittingDecline, setIsSubmittingDecline] = useState(false);

  const toggleStage = (stage: PipelineStage) => {
    setSelectedStages(prev => 
      prev.includes(stage) ? prev.filter(s => s !== stage) : [...prev, stage]
    );
  };

  // Carregar Leads do Cockpit
  const loadLeads = async () => {
    if (!currentTenant) return;
    setIsLoading(true);
    try {
      const data = await api.getSalesCockpitLeads(
        currentTenant.id,
        currentUser?.id ?? null,
        currentUser?.role ?? currentUser?.profileName ?? null
      );
      setLeads(data);
    } catch (error) {
      console.error('Erro ao carregar leads do Cockpit:', error);
      toast.error('Não foi possível carregar a fila do Cockpit.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setActiveLeadId(null);
    setSelectedConversation(null);
    loadLeads();
  }, [currentTenant?.id]);

  // Reset pagination on filter or search change
  useEffect(() => {
    setVisibleCount(60);
  }, [selectedStages, searchTerm]);

  // Regra de Permissão e Visibilidade:
  // Administradores e Super Admins veem a lista completa de todos os operadores.
  // Operadores veem apenas leads pendentes de contato (sem operador atendendo) e os que ele próprio assumiu.
  const canViewAllLeads = useMemo(() => {
    const role = (currentUser?.role || '').toLowerCase().trim();
    const profileName = (currentUser?.profileName || '').toLowerCase().trim();
    const profileId = currentUser?.profileId || '';

    // 1. Super Admin ou Admin por Role
    const isAdminRole = role === 'super_admin' || 
                        role === 'tenant_admin' || 
                        role === 'admin' || 
                        role === 'administrador';

    // 2. Administrador ou Super Admin por Perfil de Acesso (Nome ou ID salvo)
    const isAdminProfile = profileName === 'administrador' || 
                           profileName === 'super admin' || 
                           profileName.includes('admin') ||
                           profileId === 'd0362dee-a388-4228-b91f-7a807135f665' || // ID do perfil Administrador
                           profileId === '10b8fe94-f436-4034-a79d-fe06c00c70fb';   // ID do perfil Super Admin

    // 3. Permissões de governança administrativa
    const hasAdminPermissions = hasPermission('all') || 
                                hasPermission('users.view') || 
                                hasPermission('users.edit') || 
                                hasPermission('companies.edit');

    return isAdminRole || isAdminProfile || hasAdminPermissions;
  }, [currentUser?.role, currentUser?.profileName, currentUser?.profileId, hasPermission]);

  const visibleLeads = useMemo(() => {
    if (canViewAllLeads) return leads;
    
    const myId = currentUser?.id;
    const myName = currentUser?.name?.toLowerCase().trim();

    return leads.filter(lead => {
      // 1. Leads pendentes de contato (ninguém ainda está atendendo)
      const isPendingUnassigned = lead.pipelineStage === 'pending_contact' && !lead.assignedOperatorId && !lead.assignedOperator;
      
      // 2. Leads que o operador assumiu para si mesmo (correspondência por ID ou nome)
      const opNameClean = (lead.assignedOperator || '').toLowerCase().trim();
      const isNameMatch = Boolean(myName && opNameClean && (
        myName === opNameClean || 
        myName.startsWith(opNameClean) || 
        opNameClean.startsWith(myName)
      ));
      const isAssignedToMe = (myId && lead.assignedOperatorId === myId) || isNameMatch;

      return isPendingUnassigned || isAssignedToMe;
    });
  }, [leads, canViewAllLeads, currentUser?.id, currentUser?.name]);

  // Filtragem (Pesquisa + Etapas) aplicada sobre a visão permitida do usuário
  const filteredLeads = useMemo(() => {
    const termClean = searchTerm.trim().toLowerCase();
    const termDigits = searchTerm.replace(/\D/g, '');

    return visibleLeads.filter(lead => {
      const phoneDigits = (lead.phone || '').replace(/\D/g, '');
      const cnpjDigits = (lead.cnpj || '').replace(/\D/g, '');
      const formattedPhone = formatPhoneBR(lead.phone).toLowerCase();
      const formattedCnpj = formatCNPJ(lead.cnpj).toLowerCase();

      const matchesSearch = !termClean ||
        lead.name.toLowerCase().includes(termClean) ||
        (lead.campaignName && lead.campaignName.toLowerCase().includes(termClean)) ||
        (termDigits.length > 0 && cnpjDigits.includes(termDigits)) ||
        (termDigits.length > 0 && phoneDigits.includes(termDigits)) ||
        formattedPhone.includes(termClean) ||
        formattedCnpj.includes(termClean);

      const matchesStage = selectedStages.length === 0 || selectedStages.includes(lead.pipelineStage);

      return matchesSearch && matchesStage;
    });
  }, [visibleLeads, searchTerm, selectedStages]);

  // Lead Ativo Atual baseado estritamente nos leads filtrados exibidos para o usuário
  const activeLead = useMemo(() => {
    if (filteredLeads.length === 0) return null;
    return filteredLeads.find(l => l.id === activeLeadId) || filteredLeads[0] || null;
  }, [filteredLeads, activeLeadId]);

  // Sincronizar o activeLeadId quando a lista de leads filtrados mudar (busca ou filtros de etapa)
  useEffect(() => {
    if (filteredLeads.length === 0) {
      if (activeLeadId !== null) {
        setActiveLeadId(null);
      }
      return;
    }

    // Se o activeLeadId atual não estiver dentro do filtro ativo, seleciona o primeiro filtrado
    const isCurrentActiveInFilter = filteredLeads.some(l => l.id === activeLeadId);
    if (!isCurrentActiveInFilter) {
      setActiveLeadId(filteredLeads[0].id);
    }
  }, [filteredLeads, activeLeadId]);

  // Sincronizar conversa aberta com o activeLead atual
  useEffect(() => {
    if (!activeLead) {
      if (selectedConversation) {
        setSelectedConversation(null);
      }
      return;
    }

    // 1. Se o lead já possui o objeto de conversa em memória, exibe e sempre busca mensagens novas em background
    if (activeLead.conversation) {
      setSelectedConversation(activeLead.conversation);
      fetchMessages(activeLead.conversation.id, true);
      return;
    }

    // 2. Se já existe na lista global de conversas
    if (activeLead.conversationId) {
      const existingConv = conversations?.find(c => c.id === activeLead.conversationId);
      if (existingConv) {
        setSelectedConversation(existingConv);
        fetchMessages(existingConv.id, true);
        return;
      }
    }

    // 3. Caso contrário, resolver via api
    if (currentTenant) {
      api.getOrCreateConversationForLead(activeLead, currentTenant.id).then(conv => {
        if (conv && conv.id) {
          setLeads(prev => prev.map(l => l.id === activeLead.id ? { ...l, conversationId: conv.id, conversation: conv } : l));
          setSelectedConversation(conv);
          fetchMessages(conv.id, true);
        }
      }).catch(console.error);
    }
  }, [activeLead?.id, currentTenant?.id]);

  // Refs para acesso atualizado dentro dos listeners Realtime / Polling
  const activeConvIdRef = useRef<string | null>(null);
  const leadsRef = useRef<SalesCockpitLead[]>([]);
  useEffect(() => {
    activeConvIdRef.current = selectedConversation?.id || activeLead?.conversationId || null;
  }, [selectedConversation?.id, activeLead?.conversationId]);
  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);

  // 🔥 Realtime instantâneo + Fallback leve (4s) para mensagens do Cockpit de Vendas
  useEffect(() => {
    if (!currentTenant?.id) return;

    const cockpitMsgChannel = supabase
      .channel(`sales-cockpit-msgs-${currentTenant.id}`)
      .on(
        'postgres_changes' as any,
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `tenant_id=eq.${currentTenant.id}`
        },
        (payload: any) => {
          const newMsg = payload.new;
          if (!newMsg?.conversation_id) return;

          // 1. Se for da conversa atualmente aberta, atualiza imediatamente
          if (activeConvIdRef.current === newMsg.conversation_id) {
            fetchMessages(newMsg.conversation_id, true);
          }

          // 2. Atualiza prévia (última mensagem/horário) na fila lateral do Cockpit
          if (payload.eventType === 'INSERT') {
            setLeads(prev => {
              let changed = false;
              const next = prev.map(l => {
                if (l.conversationId !== newMsg.conversation_id) return l;
                changed = true;
                const msgTime = newMsg.created_at ? new Date(newMsg.created_at) : new Date();
                return {
                  ...l,
                  lastMessage: newMsg.content ?? l.lastMessage,
                  lastMessageTime: msgTime,
                  totalMessages: (l.totalMessages || 0) + 1
                };
              });
              return changed ? next : prev;
            });
          }
        }
      )
      .subscribe();

    const cockpitConvChannel = supabase
      .channel(`sales-cockpit-convs-${currentTenant.id}`)
      .on(
        'postgres_changes' as any,
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversations',
          filter: `tenant_id=eq.${currentTenant.id}`
        },
        (payload: any) => {
          const updated = payload.new;
          if (!updated?.id) return;
          setLeads(prev => {
            let changed = false;
            const next = prev.map(l => {
              if (l.conversationId !== updated.id) return l;
              changed = true;
              return {
                ...l,
                conversationStatus: updated.status || l.conversationStatus,
                assignedOperatorId: updated.assigned_operator_id ?? l.assignedOperatorId,
                conversation: l.conversation
                  ? {
                      ...l.conversation,
                      status: updated.status || l.conversation.status,
                      assigned_operator_id: updated.assigned_operator_id ?? l.conversation.assigned_operator_id
                    }
                  : l.conversation
              };
            });
            return changed ? next : prev;
          });
        }
      )
      .subscribe();

    // Fallback leve de polling a cada 4s apenas para a conversa aberta (protege contra queda silenciosa de WebSocket)
    const fallbackPoll = setInterval(() => {
      if (activeConvIdRef.current) {
        fetchMessages(activeConvIdRef.current, true);
      }
    }, 4000);

    return () => {
      clearInterval(fallbackPoll);
      supabase.removeChannel(cockpitMsgChannel);
      supabase.removeChannel(cockpitConvChannel);
    };
  }, [currentTenant?.id, fetchMessages]);

  // Ao selecionar um lead da lista
  const handleSelectLead = async (lead: SalesCockpitLead) => {
    setActiveLeadId(lead.id);

    // 1. Se já possui conversa válida mapeada em memória, exibe e sempre sincroniza mensagens recentes
    if (lead.conversation) {
      setSelectedConversation(lead.conversation);
      markConversationAsRead(lead.conversation.id);
      fetchMessages(lead.conversation.id, true);
      return;
    }

    // 2. Se possui conversationId válido na lista geral de conversas
    if (lead.conversationId) {
      const existingConv = conversations?.find(c => c.id === lead.conversationId);
      if (existingConv) {
        setSelectedConversation(existingConv);
        markConversationAsRead(existingConv.id);
        fetchMessages(existingConv.id, true);
        return;
      }
    }

    // 3. Buscar ou resolver a conversa real no banco de dados via variações de telefone
    try {
      if (currentTenant) {
        const conv = await api.getOrCreateConversationForLead(lead, currentTenant.id);
        if (conv && conv.id) {
          setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, conversationId: conv.id, conversation: conv } : l));
          setSelectedConversation(conv);
          if (!conv.messages || conv.messages.length === 0) {
            fetchMessages(conv.id);
          }
        }
      }
    } catch (err) {
      console.error('Erro ao resolver conversa para lead selecionado:', err);
    }
  };

  // Atualizar Etapa do Pipeline
  const handleUpdateStage = async (newStage: PipelineStage) => {
    if (!activeLead) return;
    if (!hasPermission('sales_cockpit.change_stage')) {
      toast.error('Você não tem permissão para alterar a etapa da pipeline.');
      return;
    }

    const opName = currentUser?.name || 'Carlos Silva';
    const opId = currentUser?.id;
    try {
      const success = await salesCockpitService.updatePipelineStage(
        activeLead.id, 
        newStage, 
        activeLead.conversationId, 
        opName,
        opId,
        activeLead.phone,
        activeLead.cnpj
      );
      if (success) {
        setLeads(prev => prev.map(l => l.id === activeLead.id ? { 
          ...l, 
          pipelineStage: newStage,
          assignedOperator: opName,
          assignedOperatorId: opId
        } : l));
        toast.success(`Status atualizado para: ${STAGE_CONFIG[newStage].label}`);
      } else {
        toast.error('Erro ao atualizar status no banco.');
      }
    } catch (e) {
      toast.error('Falha na comunicação com o servidor.');
    }
  };

  // Assumir Atendimento (Handoff HITL)
  const handleTakeover = async () => {
    if (!activeLead?.conversationId) return;
    if (!hasPermission('sales_cockpit.takeover')) {
      toast.error('Você não tem permissão para assumir este atendimento.');
      return;
    }
    try {
      await takeOverConversation(activeLead.conversationId);
      // Atualizar localmente a atribuição imediata para o operador logado
      const opName = currentUser?.name || 'Carlos Silva';
      const opId = currentUser?.id;
      setLeads(prev => prev.map(l => l.id === activeLead.id ? {
        ...l,
        assignedOperator: opName,
        assignedOperatorId: opId,
        pipelineStage: l.pipelineStage === 'pending_contact' ? 'in_contact' : l.pipelineStage
      } : l));

      if (activeLead.pipelineStage === 'pending_contact') {
        handleUpdateStage('in_contact');
      }
      toast.success('Você assumiu o atendimento. A Sofia (IA) foi pausada.');
    } catch (e) {
      toast.error('Erro ao assumir atendimento.');
    }
  };

  // Avanço automático de status quando o operador envia qualquer mensagem ou anexo
  const handleOperatorMessageSent = async () => {
    const opName = currentUser?.name || 'Carlos Silva';
    const opId = currentUser?.id;

    if (selectedConversation && selectedConversation.status !== 'human_active') {
      setSelectedConversation(prev => prev ? {
        ...prev,
        status: 'human_active',
        assignedOperator: opName,
        assigned_operator_id: opId
      } : null);
    }

    if (activeLead && activeLead.pipelineStage === 'pending_contact') {
      setLeads(prev => prev.map(l => l.id === activeLead.id ? {
        ...l,
        assignedOperator: opName,
        assignedOperatorId: opId,
        pipelineStage: 'in_contact'
      } : l));
      try {
        await handleUpdateStage('in_contact');
      } catch (e) {
        console.error('Erro ao atualizar etapa do pipeline após envio de mensagem:', e);
      }
    }
  };

  // Devolver Atendimento para a IA
  const handleReturnToAI = async () => {
    if (!activeLead?.conversationId) return;
    try {
      await returnToAI(activeLead.conversationId);
      toast.success('Atendimento devolvido para a Sofia (IA).');
    } catch (e) {
      toast.error('Erro ao devolver para a IA.');
    }
  };

  // Finalizar Formalização (Contrato Assinado)
  const handleFinalizeFormalization = async () => {
    if (!activeLead) return;
    try {
      await handleUpdateStage('contract_signed');
      toast.success('🎉 Formalização finalizada com sucesso! Contrato marcado como assinado.');
    } catch (e) {
      toast.error('Erro ao finalizar formalização.');
    }
  };

  // Liberar Atendimento para a Fila Geral (Volta para Pendente de Contato, Sofia continua pausada)
  const handleReleaseToQueue = async () => {
    if (!activeLead) return;
    try {
      const success = await salesCockpitService.releaseLeadToQueue(
        activeLead.id,
        activeLead.conversationId
      );
      if (success) {
        setLeads(prev => prev.map(l => l.id === activeLead.id ? {
          ...l,
          assignedOperator: undefined,
          assignedOperatorId: undefined,
          pipelineStage: 'pending_contact'
        } : l));

        if (selectedConversation) {
          setSelectedConversation({
            ...selectedConversation,
            assigned_operator_id: null,
            assignedOperator: undefined
          });
        }
        toast.success('Atendimento liberado e retornado para a fila de Pendentes.');
      } else {
        toast.error('Erro ao liberar atendimento.');
      }
    } catch (e) {
      console.error('Erro ao liberar atendimento:', e);
      toast.error('Erro ao liberar atendimento.');
    }
  };

  // Abrir Modal de Registro de Desistência do Cliente
  const handleOpenDeclineModal = () => {
    setDeclineReason(DECLINE_REASONS[0]);
    setOtherDeclineReason('');
    setIsDeclineModalOpen(true);
  };

  // Confirmar Desistência da Contratação pelo Cliente
  const handleConfirmDecline = async () => {
    if (!activeLead) return;
    if (declineReason === 'Outro motivo' && !otherDeclineReason.trim()) {
      toast.error('Por favor, digite o motivo da desistência.');
      return;
    }

    const finalReason = declineReason === 'Outro motivo'
      ? `Outro motivo: ${otherDeclineReason.trim()}`
      : declineReason;

    setIsSubmittingDecline(true);
    try {
      const opName = currentUser?.name || 'Operador Humano';
      const opId = currentUser?.id;
      const success = await salesCockpitService.declineLead(
        activeLead.id,
        activeLead.conversationId,
        finalReason,
        opName,
        opId
      );

      if (success) {
        setLeads(prev => prev.map(l => l.id === activeLead.id ? {
          ...l,
          pipelineStage: 'declined'
        } : l));
        setIsDeclineModalOpen(false);
        toast.success('Desistência registrada com sucesso. Funil comercial atualizado.');
      } else {
        toast.error('Erro ao registrar desistência no banco.');
      }
    } catch (e) {
      console.error('Erro ao registrar desistência:', e);
      toast.error('Falha ao registrar desistência.');
    } finally {
      setIsSubmittingDecline(false);
    }
  };

  // Métricas do Topo:
  // Para operadores, reflete o que é permitido em sua visão (pendentes + o que ele atendeu/assinou).
  // Para administradores, reflete os números globais.
  const pendingCount = visibleLeads.filter(l => l.pipelineStage === 'pending_contact').length;
  const inContactCount = visibleLeads.filter(l => l.pipelineStage === 'in_contact').length;
  const sentCount = visibleLeads.filter(l => l.pipelineStage === 'contract_sent').length;
  const signedCount = visibleLeads.filter(l => l.pipelineStage === 'contract_signed').length;
  const declinedCount = visibleLeads.filter(l => l.pipelineStage === 'declined').length;

  return (
    <MainLayout>
      <div className="h-full max-h-screen flex flex-col bg-background text-foreground overflow-hidden w-full">
        {/* Header Superior do Cockpit */}
        <div className="flex-shrink-0 px-6 py-3.5 border-b border-border bg-card/70 backdrop-blur-md flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-sm">
              <Zap className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Cockpit de Vendas</h1>
                <Badge variant="outline" className="bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 text-xs font-semibold">
                  Funil Fiserv
                </Badge>
                {!canViewAllLeads && (
                  <Badge variant="secondary" className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 font-medium">
                    Meus Atendimentos & Fila
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 font-normal">
                Fechamento comercial humano para leads que completaram o funil de crédito
              </p>
            </div>
          </div>

          {/* Quick Metrics Badges com Alto Contraste */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs">
              <span className="text-slate-700 dark:text-slate-300 font-medium">Fila Total:</span>
              <span className="font-bold text-slate-950 dark:text-white">{visibleLeads.length}</span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs">
              <span className="text-amber-900 dark:text-amber-300 font-medium">Pendentes:</span>
              <span className="font-bold text-amber-900 dark:text-amber-200">
                {pendingCount}
              </span>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-xs">
              <span className="text-emerald-900 dark:text-emerald-300 font-medium">Assinados:</span>
              <span className="font-bold text-emerald-900 dark:text-emerald-200">
                {signedCount}
              </span>
            </div>
            {declinedCount > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-100 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs">
                <span className="text-rose-900 dark:text-rose-300 font-medium">Desistências:</span>
                <span className="font-bold text-rose-900 dark:text-rose-200">
                  {declinedCount}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Corpo em 3 Colunas com trava de proporções */}
        <div className="flex-1 flex min-h-0 w-full overflow-hidden">
          
          {/* ============================================================ */}
          {/* COLUNA 1: Lista de Leads do Funil (240px)                     */}
          {/* ============================================================ */}
          <div className="w-[240px] min-w-[240px] max-w-[240px] shrink-0 border-r border-border bg-slate-50/50 dark:bg-card/20 flex flex-col h-full overflow-hidden">
            {/* Filtros: Campo Select por padrão em 'Pendente de Contato' */}
            <div className="p-2 border-b border-border space-y-1.5 bg-card">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <Input
                  placeholder="Buscar empresa, CNPJ..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-7 text-xs h-7 bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800"
                />
              </div>

              {/* Botão de Filtro de Etapas com Popover Multiselect */}
              <div className="flex items-center gap-1.5">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="w-full justify-between text-[11px] h-7 px-2 border-slate-300 dark:border-slate-700 bg-background text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white focus:text-slate-900 dark:focus:text-white data-[state=open]:bg-slate-100 dark:data-[state=open]:bg-slate-800 data-[state=open]:text-slate-950 dark:data-[state=open]:text-white font-medium shadow-none transition-colors"
                    >
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {selectedStages.length === 0 
                          ? "Todos os status" 
                          : selectedStages.length === 1 
                            ? STAGE_CONFIG[selectedStages[0]].label 
                            : `${selectedStages.length} status`}
                      </span>
                      <ChevronDown className="h-3 w-3 opacity-60 ml-1 shrink-0 text-slate-700 dark:text-slate-300" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-56 p-2 bg-card border-border shadow-lg" align="start">
                    <div className="pb-1.5 mb-1.5 border-b border-border flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">Filtrar por Status</span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setSelectedStages(['pending_contact', 'in_contact', 'contract_sent', 'contract_signed', 'declined'])}
                          className="text-[10px] text-primary hover:underline"
                        >
                          Todos
                        </button>
                        <button
                          onClick={() => setSelectedStages([])}
                          className="text-[10px] text-muted-foreground hover:underline"
                        >
                          Limpar
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {(Object.keys(STAGE_CONFIG) as PipelineStage[]).map((stageKey) => {
                        const isChecked = selectedStages.includes(stageKey);
                        const count = visibleLeads.filter(l => l.pipelineStage === stageKey).length;
                        return (
                          <div
                            key={stageKey}
                            onClick={() => toggleStage(stageKey)}
                            className="flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              <Checkbox
                                checked={isChecked}
                                onCheckedChange={() => toggleStage(stageKey)}
                                id={`stage-${stageKey}`}
                              />
                              <label
                                htmlFor={`stage-${stageKey}`}
                                className="text-xs font-medium cursor-pointer text-slate-800 dark:text-slate-200"
                              >
                                {STAGE_CONFIG[stageKey].label}
                              </label>
                            </div>
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              ({count})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {/* Listagem de Cards */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {isLoading ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Carregando fila de fechamento...
                </div>
              ) : filteredLeads.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 bg-card rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                  Nenhum lead com {selectedStages.length === 0 ? "status selecionado" : "os filtros aplicados"}.
                </div>
              ) : (
                <>
                  {filteredLeads.slice(0, visibleCount).map((lead) => {
                    const isSelected = lead.id === activeLeadId;
                    const stageMeta = STAGE_CONFIG[lead.pipelineStage];
                    const slaAlert = getSlaAlertInfo(lead.lastMessageTime, lead.pipelineStage);
                    const shouldShowStageBadge = selectedStages.length !== 1;

                    return (
                      <div
                        key={lead.id}
                        onClick={() => handleSelectLead(lead)}
                        className={cn(
                          "p-2 rounded-lg border transition-all cursor-pointer text-left relative bg-card shadow-2xs",
                          slaAlert.borderClass,
                          isSelected 
                            ? "ring-2 ring-primary/40 border-primary bg-slate-50 dark:bg-card" 
                            : "hover:bg-slate-50 dark:hover:bg-card/70 border-slate-200 dark:border-slate-800"
                        )}
                      >
                        {/* Topo do Card: Razão Social + Contador Não Lidas */}
                        <div className="flex items-start justify-between gap-1 mb-0.5">
                          <span className="font-bold text-[11px] leading-tight text-slate-900 dark:text-slate-100 truncate block flex-1" title={lead.name}>
                            {lead.name}
                          </span>
                          {lead.conversationId && (unreadCounts[lead.conversationId] || 0) > 0 && (
                            <span
                              title={`${unreadCounts[lead.conversationId]} mensagem(ns) não lida(s)`}
                              className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0 shadow-sm"
                            >
                              {unreadCounts[lead.conversationId]}
                            </span>
                          )}
                        </div>

                        {/* Telefone sem 55 e com máscara + CNPJ formatado */}
                        <div className="flex items-center gap-1 text-[10px] text-slate-700 dark:text-slate-300 font-medium mb-1 truncate">
                          <span className="text-slate-900 dark:text-slate-100 font-semibold">{formatPhoneBR(lead.phone)}</span>
                          {lead.cnpj && (
                            <span className="text-slate-500 dark:text-slate-400 font-normal truncate">
                              ({formatCNPJ(lead.cnpj)})
                            </span>
                          )}
                        </div>

                        {/* Campanha vinculada */}
                        {lead.campaignName && (
                          <div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 mb-1 truncate" title={`Campanha: ${lead.campaignName}`}>
                            <span className="truncate max-w-full font-medium text-slate-600 dark:text-slate-400">🎯 {lead.campaignName}</span>
                          </div>
                        )}

                        {/* Valor Solicitado e Limite Pré-Aprovado */}
                        <div className="space-y-1 mb-1.5">
                          <div className="flex items-center justify-between text-[10px] px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
                            <span className="text-slate-600 dark:text-slate-400 text-[9px]">Solicitado:</span>
                            <span className="font-extrabold text-emerald-700 dark:text-emerald-400 text-[11px]">
                              R$ {Number(lead.requestedAmount || 20000).toLocaleString('pt-BR')} <span className="font-normal text-[9px] text-slate-600 dark:text-slate-400">({lead.requestedInstallments || 12}x)</span>
                            </span>
                          </div>
                          {Number(lead.approvedLimit || 0) > 0 && (
                            <div className={cn(
                              "flex items-center justify-between text-[10px] px-1.5 py-0.5 rounded border",
                              Number(lead.approvedLimit) < 10000
                                ? "bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60"
                                : "bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60"
                            )}>
                              <span className={cn(
                                "text-[9px] font-medium",
                                Number(lead.approvedLimit) < 10000
                                  ? "text-amber-700 dark:text-amber-400"
                                  : "text-emerald-700 dark:text-emerald-400"
                              )}>Pré-aprovado:</span>
                              <span className={cn(
                                "font-extrabold text-[11px]",
                                Number(lead.approvedLimit) < 10000
                                  ? "text-amber-700 dark:text-amber-300"
                                  : "text-emerald-700 dark:text-emerald-300"
                              )}>
                                R$ {Number(lead.approvedLimit).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Rodapé do Card: Status Discreto (quando mais de 1 status ou todos) + Tempo de Espera SLA */}
                        <div className={cn(
                          "flex items-center pt-1 border-t border-slate-200 dark:border-slate-800 text-[9px] gap-1",
                          shouldShowStageBadge ? "justify-between" : "justify-end"
                        )}>
                          {shouldShowStageBadge && (
                            <span className={cn(
                              "px-1 py-0.2 rounded text-[9px] font-semibold flex items-center gap-1 border shrink-0",
                              stageMeta.bgClass,
                              stageMeta.textClass,
                              stageMeta.borderClass
                            )} title={`Status: ${stageMeta.label}`}>
                              <span className={cn(
                                "h-1.5 w-1.5 rounded-full shrink-0",
                                lead.pipelineStage === 'pending_contact' ? "bg-amber-600 dark:bg-amber-400" :
                                lead.pipelineStage === 'in_contact' ? "bg-blue-600 dark:bg-blue-400" :
                                lead.pipelineStage === 'contract_sent' ? "bg-purple-600 dark:bg-purple-400" :
                                lead.pipelineStage === 'contract_signed' ? "bg-emerald-600 dark:bg-emerald-400" :
                                "bg-rose-600 dark:bg-rose-400"
                              )} />
                              <span className="truncate max-w-[100px]">{stageMeta.label}</span>
                            </span>
                          )}
                          {/* Ícone discreto de SLA/Tempo com Tooltip ao passar o mouse */}
                          <TooltipProvider delayDuration={150}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div 
                                  className={cn(
                                    "h-4 w-4 rounded flex items-center justify-center border transition-all cursor-help shrink-0 shadow-2xs hover:scale-105", 
                                    slaAlert.badgeClass
                                  )}
                                >
                                  {slaAlert.icon}
                                </div>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="text-xs p-2 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-md z-50">
                                <p className="font-semibold">Finalizou {formatDistanceToNow(lead.lastMessageTime, { addSuffix: true, locale: ptBR })}</p>
                                <p className="text-[11px] opacity-80 mt-0.5">{slaAlert.tooltip}</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>

                        {/* Identificação do Operador que está atendendo */}
                        {(lead.assignedOperator || lead.pipelineStage !== 'pending_contact') && (
                          <div className="mt-1 pt-0.5 border-t border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-between text-[9px] text-slate-500">
                            <span className="flex items-center gap-1">
                              <UserCheck className="h-2.5 w-2.5 text-emerald-600" />
                              Operador:
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[110px]">
                              {lead.assignedOperator || currentUser?.name || 'Carlos Silva'}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {filteredLeads.length > visibleCount && (
                    <div className="pt-2 pb-1 text-center">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setVisibleCount(prev => prev + 60)}
                        className="w-full text-xs text-slate-700 dark:text-slate-200 border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Carregar mais (+60 de {filteredLeads.length})
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* ============================================================ */}
          {/* ============================================================ */}
          {/* COLUNA 2: Chat com Atendimento Humano Exclusivo (Flex)        */}
          {/* ============================================================ */}
          <div className="flex-1 flex flex-col min-w-0 border-r border-border bg-background relative h-full overflow-hidden">
            {activeLead && selectedConversation ? (
              <>
                {/* Componente Oficial de Chat com Cabeçalho Unificado e Ações Integradas */}
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative w-full">
                  <ChatArea 
                    conversation={selectedConversation} 
                    highlightTerm={searchTerm}
                    alwaysAllowInput={true}
                    hideAiControls={true}
                    hideMessageCount={true}
                    hideViewModeToggle={true}
                    compactAttachmentsButton={true}
                    onMessageSent={handleOperatorMessageSent}
                    customActions={
                      activeLead.pipelineStage === 'contract_signed' ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {selectedConversation?.status === 'human_active' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleReturnToAI}
                              title="Retoma o atendimento automático pela Sofia"
                              className="h-8 text-xs font-medium border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-background hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                            >
                              Devolver para IA
                            </Button>
                          )}
                          <div className="h-8 px-3 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 flex items-center gap-1.5 shadow-xs select-none pointer-events-none">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            Contrato Assinado
                          </div>
                        </div>
                      ) : activeLead.pipelineStage === 'declined' ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <div className="h-8 px-3 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-700 flex items-center gap-1.5 shadow-xs select-none pointer-events-none">
                            <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            Cliente Desistiu
                          </div>
                        </div>
                      ) : selectedConversation?.status === 'human_active' ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleReturnToAI}
                            title="Retoma o atendimento automático pela Sofia"
                            className="h-8 text-xs font-medium border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-background hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                          >
                            Devolver para IA
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleReleaseToQueue}
                            title="Desvincula seu usuário e devolve o lead para a fila de Pendentes sem reativar a IA"
                            className="h-8 text-xs font-medium border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-background hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-slate-800 dark:hover:text-white flex items-center gap-1.5 transition-colors"
                          >
                            <UserMinus className="h-3.5 w-3.5 text-slate-500" />
                            Liberar p/ Fila
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleOpenDeclineModal}
                            title="Registra a desistência da contratação pelo cliente"
                            className="h-8 text-xs font-semibold border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 bg-rose-50/50 dark:bg-rose-950/20 hover:bg-rose-100 dark:hover:bg-rose-950/50 hover:text-rose-900 transition-colors flex items-center gap-1.5"
                          >
                            <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            Cliente Desistiu
                          </Button>
                          <Button
                            size="sm"
                            onClick={handleFinalizeFormalization}
                            className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-sm transition-colors"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Finalizar Formalização
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          {hasPermission('sales_cockpit.takeover') && (
                            <Button
                              size="sm"
                              onClick={handleTakeover}
                              className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 shadow-sm transition-colors"
                            >
                              <User className="h-3.5 w-3.5" />
                              Assumir Atendimento
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleOpenDeclineModal}
                            title="Registra a desistência da contratação pelo cliente"
                            className="h-8 text-xs font-semibold border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 bg-rose-50/50 dark:bg-rose-950/20 hover:bg-rose-100 dark:hover:bg-rose-950/50 hover:text-rose-900 transition-colors flex items-center gap-1.5"
                          >
                            <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            Cliente Desistiu
                          </Button>
                        </div>
                      )
                    }
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                <MessageSquare className="h-12 w-12 stroke-[1.5] mb-3 text-slate-300 dark:text-slate-700" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Nenhum lead selecionado</p>
                <p className="text-xs text-slate-400 mt-1 max-w-sm">
                  {filteredLeads.length === 0 
                    ? "Não há nenhum lead correspondente aos filtros selecionados. Ajuste os filtros à esquerda para visualizar um atendimento."
                    : "Selecione um lead da fila à esquerda para visualizar a conversa e o raio-x da proposta de crédito."}
                </p>
              </div>
            )}
          </div>

          {/* ============================================================ */}
          {/* COLUNA 3: Raio-X da Proposta Fiserv & Pipeline               */}
          {/* ============================================================ */}
          {isRaioXOpen ? (
            <div className="w-[300px] min-w-[300px] max-w-[300px] shrink-0 bg-slate-50/50 dark:bg-card/20 flex flex-col h-full overflow-y-auto p-3 space-y-3 border-l border-border transition-all">
              <div>
                {/* Topo do Raio-X: Título à esquerda, Badge LGPD e Botão de Recolher à direita */}
                <div className="flex items-center justify-between mb-2 pb-1 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5 truncate">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">Raio-X da Proposta Fiserv</span>
                  </h2>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Badge da LGPD com Hint no topo à direita */}
                    <TooltipProvider delayDuration={100}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-300 dark:border-emerald-800 cursor-help shadow-2xs hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors">
                            <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            LGPD
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="text-xs p-2.5 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-md z-50 max-w-[240px]">
                          <p className="font-bold text-emerald-400 flex items-center gap-1">
                            Termo LGPD: Assinado digitalmente ✅
                          </p>
                          <p className="text-[11px] opacity-90 mt-1">Consentimento registrado no WhatsApp</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>

                    {/* Botão de Recolher Painel do Raio-X */}
                    <TooltipProvider delayDuration={100}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setIsRaioXOpen(false)}
                            className="h-6 w-6 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                          >
                            <PanelRightClose className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="text-xs">
                          Recolher painel do Raio-X
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>

                {activeLead ? (
                  <div className="space-y-2.5">
                    {/* Dados Mastigados da Empresa */}
                    <div className="p-3 rounded-xl bg-card border border-slate-200 dark:border-slate-800 space-y-2 text-xs shadow-xs">
                      <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                        <span className="text-[10px] text-slate-600 dark:text-slate-400 uppercase font-bold flex items-center gap-1">
                          <Building2 className="h-3 w-3 text-primary" />
                          CNPJ / Razão Social
                        </span>
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700" title="ID Requisição Fiserv">
                          {activeLead.loanRequestId || '#FSV-894102'}
                        </span>
                      </div>

                      <p className="font-bold text-slate-950 dark:text-white text-xs leading-snug line-clamp-2" title={activeLead.name}>
                        {activeLead.name}
                      </p>
                      
                      <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px]">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block text-[10px]">CNPJ:</span>
                          <strong className="text-slate-900 dark:text-slate-100 block text-[11px] truncate" title={formatCNPJ(activeLead.cnpj)}>
                            {formatCNPJ(activeLead.cnpj) || 'Não informado'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Telefone:</span>
                          <strong className="text-slate-900 dark:text-slate-100 block text-[11px] truncate">
                            {formatPhoneBR(activeLead.phone)}
                          </strong>
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-[11px]">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">Faturamento:</span>
                        <strong className="text-slate-950 dark:text-white">
                          R$ {Number(activeLead.revenue || 0).toLocaleString('pt-BR')}
                        </strong>
                      </div>

                      <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-[11px]">
                        <span className="text-slate-600 dark:text-slate-400 font-medium flex items-center gap-1">
                          <UserCheck className="h-3 w-3 text-primary" />
                          Operador:
                        </span>
                        <strong 
                          className="text-slate-950 dark:text-white truncate max-w-[130px]" 
                          title={activeLead.assignedOperator || selectedConversation?.assignedOperator || (activeLead.pipelineStage !== 'pending_contact' ? (currentUser?.name || 'Carlos Silva') : 'Aguardando Operador')}
                        >
                          {activeLead.assignedOperator || 
                            ((selectedConversation?.assignedOperator && !selectedConversation.assignedOperator.toLowerCase().includes('operador') && !selectedConversation.assignedOperator.toLowerCase().includes('operator')) 
                              ? selectedConversation.assignedOperator 
                              : (activeLead.pipelineStage !== 'pending_contact' ? (currentUser?.name || 'Carlos Silva') : 'Aguardando Operador'))}
                        </strong>
                      </div>

                      {activeLead.campaignName && (
                        <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-[11px]">
                          <span className="text-slate-600 dark:text-slate-400 font-medium flex items-center gap-1">
                            🎯 Campanha:
                          </span>
                          <strong 
                            className="text-slate-950 dark:text-white truncate max-w-[140px]" 
                            title={activeLead.campaignName}
                          >
                            {activeLead.campaignName}
                          </strong>
                        </div>
                      )}
                    </div>

                    {/* Card Unificado: Pré-Aprovado Fiserv, Valor Simulado e Parcelas */}
                    <div className="p-2.5 rounded-xl bg-card border border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5">
                      {Number(activeLead.approvedLimit || 0) > 0 && (
                        <div className="pb-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs gap-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-tight truncate">Pré-Aprovado:</span>
                            {Number(activeLead.approvedLimit) < 10000 && (
                              <Badge variant="outline" className="text-[8px] px-1 py-0 h-3.5 bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 shrink-0">
                                &lt; R$ 10k
                              </Badge>
                            )}
                          </div>
                          <span className={cn(
                            "text-sm font-extrabold shrink-0",
                            Number(activeLead.approvedLimit) < 10000
                              ? "text-amber-700 dark:text-amber-400"
                              : "text-emerald-700 dark:text-emerald-400"
                          )}>
                            R$ {Number(activeLead.approvedLimit).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-tight">Valor Solicitado:</span>
                        <span className="text-sm font-extrabold text-slate-950 dark:text-white">
                          R$ {Number(activeLead.requestedAmount || 20000).toLocaleString('pt-BR')}
                        </span>
                      </div>
                      <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-tight">Parcelas:</span>
                        {Number(activeLead.monthlyPayment || 0) > 0 ? (
                          <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                            {activeLead.requestedInstallments || 12}x de R$ {Number(activeLead.monthlyPayment).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            Sem simulação
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Detalhes Financeiros, CET e Garantia */}
                    <div className="p-2.5 rounded-xl bg-card border border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px] shadow-xs">
                      <div className="flex justify-between items-center py-0.5 border-b border-slate-200 dark:border-slate-800">
                        <span className="text-slate-600 dark:text-slate-400 font-medium flex items-center gap-1">
                          <Percent className="h-3 w-3 text-emerald-600" />
                          Taxa &amp; CET:
                        </span>
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-slate-950 dark:text-white">{activeLead.interestRate || 2.75}% a.m.</span>
                          {activeLead.pipelineStage === 'declined' ? (
                            <Badge variant="outline" className="text-[8px] px-1 py-0 h-3.5 bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-300">
                              Desistência / Recusa
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[8px] px-1 py-0 h-3.5 bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300">
                              Aprovado Fiserv
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex justify-between items-center py-0.5 border-b border-slate-200 dark:border-slate-800">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">Total Contrato:</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          R$ {Number(activeLead.totalContractAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-0.5 border-b border-slate-200 dark:border-slate-800">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">Forma Pagto:</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">Boleto Bancário</span>
                      </div>
                      <div className="flex justify-between items-center py-0.5">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">Garantia:</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">Recebíveis Ticket</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-card flex flex-col items-center justify-center my-4">
                    <ShieldCheck className="h-8 w-8 stroke-[1.5] mb-2 text-slate-300 dark:text-slate-700" />
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nenhuma proposta selecionada</p>
                    <p className="text-[11px] text-slate-400 mt-1 max-w-[200px]">
                      Selecione um lead na fila para ver os detalhes da proposta e o pipeline de formalização.
                    </p>
                  </div>
                )}
              </div>

              {/* Pipeline de Status de Fechamento */}
              {activeLead && (
                <div className="pt-2 border-t border-border">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-primary" />
                      Pipeline de Formalização
                    </h3>
                    {activeLead.pipelineStage !== 'declined' && activeLead.pipelineStage !== 'contract_signed' && (
                      <button
                        onClick={handleOpenDeclineModal}
                        className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1 transition-colors"
                        title="Registrar recusa ou desistência do cliente"
                      >
                        <XCircle className="h-3 w-3" />
                        Desistência
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {(['pending_contact', 'in_contact', 'contract_sent', 'contract_signed'] as PipelineStage[]).map((stageKey, idx) => {
                      const isCurrent = activeLead.pipelineStage === stageKey;
                      const stageMeta = STAGE_CONFIG[stageKey];

                      return (
                        <button
                          key={stageKey}
                          disabled={!hasPermission('sales_cockpit.change_stage')}
                          onClick={() => handleUpdateStage(stageKey)}
                          className={cn(
                            "w-full p-2 rounded-xl border text-left transition-all flex items-center justify-between text-[11px] font-medium",
                            !hasPermission('sales_cockpit.change_stage') && "cursor-not-allowed opacity-75",
                            isCurrent 
                              ? cn("font-bold shadow-xs border-l-4", stageMeta.bgClass, stageMeta.textClass, stageMeta.borderClass)
                              : "bg-card hover:bg-slate-100 dark:hover:bg-card/80 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <span className={cn(
                              "h-4 w-4 rounded-full flex items-center justify-center text-[9px] font-bold",
                              isCurrent ? "bg-white/80 dark:bg-black/40" : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                            )}>
                              {idx + 1}
                            </span>
                            <span>{stageMeta.label}</span>
                          </div>
                          {isCurrent && <CheckCircle2 className="h-3.5 w-3.5" />}
                        </button>
                      );
                    })}

                    {/* Card exibido quando o cliente desiste */}
                    {activeLead.pipelineStage === 'declined' && (
                      <div className="p-2.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 flex items-center justify-between text-[11px] font-bold shadow-xs">
                        <div className="flex items-center gap-1.5">
                          <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                          <span>Cliente Desistiu (Recusa Registrada)</span>
                        </div>
                        <Badge variant="outline" className="border-rose-300 text-rose-700 dark:text-rose-400 text-[9px] bg-rose-100 dark:bg-rose-900/50">
                          Perdido
                        </Badge>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Barra Lateral Compacta quando Recolhida */
            <div className="w-10 min-w-10 max-w-10 shrink-0 border-l border-border bg-slate-50/50 dark:bg-card/20 flex flex-col items-center py-3 justify-between h-full select-none transition-all">
              <TooltipProvider delayDuration={100}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsRaioXOpen(true)}
                      className="h-8 w-8 text-slate-600 dark:text-slate-300 hover:text-primary hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                    >
                      <PanelRightOpen className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="left" className="text-xs">
                    Expandir Raio-X da Proposta Fiserv
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>

              <div 
                onClick={() => setIsRaioXOpen(true)}
                className="flex-1 flex items-center justify-center cursor-pointer py-4 group"
                title="Clique para expandir o Raio-X"
              >
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 group-hover:text-primary rotate-90 whitespace-nowrap flex items-center gap-1.5 transition-colors">
                  <ShieldCheck className="h-3.5 w-3.5 -rotate-90 text-emerald-600" />
                  Raio-X Fiserv
                </span>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Modal de Registro de Desistência do Cliente */}
      <Dialog open={isDeclineModalOpen} onOpenChange={setIsDeclineModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700 dark:text-rose-400 text-base">
              <XCircle className="h-5 w-5" />
              Registrar Desistência do Cliente
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
              Informe o motivo pelo qual o cliente não deseja seguir com a contratação de crédito. O lead será movido para o status de desistência e o funil comercial será atualizado.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">Empresa / Razão Social:</span>
              <strong className="text-slate-900 dark:text-slate-100 font-bold block mt-0.5">{activeLead?.name}</strong>
              {activeLead?.cnpj && (
                <span className="text-slate-600 dark:text-slate-400 block text-[11px] mt-0.5">
                  CNPJ: {formatCNPJ(activeLead.cnpj)}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Motivo da Desistência <span className="text-rose-500">*</span>
              </label>
              <Select value={declineReason} onValueChange={setDeclineReason}>
                <SelectTrigger className="w-full text-xs">
                  <SelectValue placeholder="Selecione um motivo..." />
                </SelectTrigger>
                <SelectContent>
                  {DECLINE_REASONS.map(reason => (
                    <SelectItem key={reason} value={reason} className="text-xs">
                      {reason}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {declineReason === 'Outro motivo' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Especifique a Justificativa <span className="text-rose-500">*</span>
                </label>
                <Textarea
                  placeholder="Descreva o motivo informado pelo cliente..."
                  value={otherDeclineReason}
                  onChange={(e) => setOtherDeclineReason(e.target.value)}
                  className="text-xs resize-none h-20"
                />
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsDeclineModalOpen(false)}
              disabled={isSubmittingDecline}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmDecline}
              disabled={isSubmittingDecline}
              className="text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white"
            >
              {isSubmittingDecline ? 'Salvando...' : 'Confirmar Desistência'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainLayout>
  );
}
