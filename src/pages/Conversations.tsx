import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ConversationList } from '@/components/conversations/ConversationList';
import { ChatArea } from '@/components/conversations/ChatArea';
import { CardJourneyLeadBanner } from '@/components/conversations/CardJourneyLeadBanner';
import { useApp } from '@/contexts/AppContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';

export default function Conversations() {
  const { currentTenant, conversations, selectedConversation, setSelectedConversation, setConversations, fetchMessages, pinnedConversationIds, markConversationAsRead } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isListCollapsed, setIsListCollapsed] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const handledParamRef = useRef<string | null>(null);

  const handleSelect = (conv: any) => {
    const cached = conversations.find(c => c.id === conv.id);
    const existingMessages = (cached?.messages && cached.messages.length > 0)
      ? cached.messages
      : (selectedConversation?.id === conv.id && selectedConversation.messages?.length)
        ? selectedConversation.messages
        : conv.messages || [];

    const fullConv = { ...conv, messages: existingMessages };

    setConversations(prev => {
      if (prev.some(c => c.id === conv.id)) {
        return prev.map(c => c.id === conv.id ? { ...c, ...fullConv, messages: existingMessages } : c);
      }
      return [fullConv, ...prev];
    });

    setSelectedConversation(fullConv);
    markConversationAsRead(conv.id);
    fetchMessages(conv.id, true);
  };

  // Suporte a abertura direta de conversa via URL params (?id=... ou ?phone=...)
  useEffect(() => {
    const targetId = searchParams.get('id') || searchParams.get('conversationId');
    const targetPhone = searchParams.get('phone');
    const paramKey = `${targetId || ''}:${targetPhone || ''}`;

    if ((targetId || targetPhone) && handledParamRef.current !== paramKey) {
      handledParamRef.current = paramKey;

      const resolveAndSelect = async () => {
        // 1. Procurar nas conversas já carregadas na lista
        let found = conversations.find(c => {
          if (targetId && c.id === targetId) return true;
          if (targetPhone) {
            const cleanTarget = targetPhone.replace(/\D/g, '');
            const cleanUser = String(c.userId || '').replace(/\D/g, '');
            return cleanUser.includes(cleanTarget) || cleanTarget.includes(cleanUser);
          }
          return false;
        });

        // 2. Se não estiver na lista em memória, buscar do banco de dados pelo ID
        if (!found && targetId) {
          try {
            const conv = await api.getConversationById(targetId);
            if (conv) {
              found = conv;
            }
          } catch (e) {
            console.warn('Erro ao carregar conversa por ID via param:', e);
          }
        }

        if (found) {
          handleSelect(found);
        } else if (targetPhone) {
          // Se não encontrou a conversa mas veio o telefone, pré-popula a busca para o operador
          setSearchTerm(targetPhone);
        }
      };

      resolveAndSelect();
    }
  }, [searchParams, conversations]);

  // Fallback leve de polling (4s) apenas para conversas assumidas / em atendimento humano ou fixadas (pin) abertas na tela
  useEffect(() => {
    const convId = selectedConversation?.id;
    const isPinned = Boolean(convId && pinnedConversationIds.includes(convId));
    const isHumanChat = Boolean(
      selectedConversation &&
      (selectedConversation.status === 'human_active' || selectedConversation.assigned_operator_id || isPinned)
    );
    if (!convId || !isHumanChat) return;

    const timer = setInterval(() => {
      fetchMessages(convId, true);
    }, 4000);

    return () => clearInterval(timer);
  }, [selectedConversation?.id, selectedConversation?.status, selectedConversation?.assigned_operator_id, pinnedConversationIds, fetchMessages]);

  // Prioridade de refresh (10s) para conversas fixadas com Pin na lateral
  useEffect(() => {
    if (!pinnedConversationIds || pinnedConversationIds.length === 0) return;

    const refreshPinned = async () => {
      const targetIds = pinnedConversationIds.slice(0, 10);
      const updatedList = await Promise.all(
        targetIds.map(id => api.getConversationById(id).catch(() => null))
      );
      const valid = updatedList.filter((c): c is NonNullable<typeof c> => Boolean(c && c.id));
      if (valid.length === 0) return;

      setConversations(prev => {
        const byId = new Map(prev.map(c => [c.id, c]));
        for (const fresh of valid) {
          const existing = byId.get(fresh.id);
          byId.set(fresh.id, existing ? { ...fresh, messages: existing.messages?.length ? existing.messages : fresh.messages } : fresh);
        }
        return Array.from(byId.values());
      });
    };

    refreshPinned();
    const timer = setInterval(refreshPinned, 10000);
    return () => clearInterval(timer);
  }, [pinnedConversationIds, setConversations]);

  return (
    <MainLayout>
      <div className="h-full flex relative">
        {/* Conversation List */}
        <div className={cn(
          "flex-shrink-0 transition-all duration-300 ease-in-out",
          isListCollapsed ? "w-0 overflow-hidden" : "w-[22rem]"
        )}>
          <ConversationList
            conversations={conversations}
            selectedId={selectedConversation?.id || null}
            onSelect={handleSelect}
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
          />
        </div>

        {/* Collapse Toggle Button */}
        <Button
          variant="ghost"
          size="icon"
          className="absolute left-0 top-1/2 -translate-y-1/2 z-10 h-12 w-6 bg-muted hover:bg-muted/80 border border-border"
          style={{ left: isListCollapsed ? 0 : '21rem' }}
          onClick={() => setIsListCollapsed(!isListCollapsed)}
        >
          {isListCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </Button>

        {/* Chat Area (with isolated tenant-profile slot for retail_card / Afinz) */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {((currentTenant as any)?.planDetails?.product_profile === 'retail_card' ||
            (currentTenant as any)?.plan_details?.product_profile === 'retail_card' ||
            currentTenant?.slug === 'afinz-cartao') &&
            currentTenant?.id &&
            selectedConversation?.userId && (
              <CardJourneyLeadBanner
                tenantId={currentTenant.id}
                phone={selectedConversation.userId}
              />
            )}
          <ChatArea
            conversation={selectedConversation}
            highlightTerm={searchTerm}
          />
        </div>
      </div>
    </MainLayout>
  );
}
