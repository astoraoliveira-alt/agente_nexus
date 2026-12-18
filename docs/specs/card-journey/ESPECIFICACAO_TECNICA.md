# Especificação Técnica & Arquitetura — Motor de Jornadas Config-Driven, Isolamento Multi-Tenant e Porteiro Multi-Provider

**Versão:** 1.0  
**Data:** 18/12/2026  
**Plataforma:** Davos AI Workspace (React/Vite + Supabase/Postgres/Edge Functions + Porteiro Gateway)  
**Referência Funcional:** [ESPECIFICACAO_FUNCIONAL.md](./ESPECIFICACAO_FUNCIONAL.md)

---

## 1. Princípios Arquiteturais e Contrato de Não-Regressão

A incorporação do produto de **Cartão no Caixa (Afinz)** e futuros clientes com jornadas próprias **obedece rigorosamente** aos seguintes invariantes:

1. **Zero Regressão em Operações Ativas (Edenred / Ticket / Fiserv):**
   - Nenhuma tabela, RPC, trigger, fluxo n8n ou rota do Porteiro utilizada pela Edenred/Ticket será alterada de forma destrutiva.
   - `get_credit_campaign_funnel_stats`, `get_sales_cockpit_leads`, `get_next_leads_secure`, `Poller Fiserv Credito` e a rota `POST /webhook/zenvia` permanecem **100% intactos**.
2. **Zero Regra de Negócio no Frontend:**
   - Validações (CPF, nome+sobrenome), máquina de estados, transições condicionais (benefício do mercado), controle de opt-in LGPD e persistência de leads rodam **exclusivamente no backend**.
   - O frontend (Protótipo e Telas Operacionais) apenas renderiza o contrato retornado pelo backend.
3. **Jornada Orientada a Dados (*Config-Driven*, Sem Redeploy):**
   - Etapas, textos, botões, formulários, validações e transições ficam armazenados em JSONB versionado no Postgres.
   - Alterar de 12 para 2 ou 20 etapas, trocar textos ou atualizar o termo LGPD **não exige deploy de código**.
4. **Reuso Estrutural sem Duplicação de Telas:**
   - Telas base (`Conversations`, `Dashboard`, `HandoffHub`) permanecem únicas com separação de dados por `tenant_id` (RLS) e **isolamento de comportamento/UI por *Capabilities & Slots***.

---

## 2. Arquitetura Geral de Camadas

```mermaid
flowchart TB
    subgraph Channels["Canais de Entrada (Multi-Provider)"]
        ZNV["Zenvia (Edenred/Ticket)"]
        META["Meta Cloud API (Número Davos ou Cliente)"]
        BSP["Outros BSPs (360dialog / Twilio / Blip / Sinch)"]
        PROTO["Protótipo Web (Passo 1 QR -> Passo 2 Simulador)"]
    end

    subgraph Porteiro["Porteiro Gateway (VPS Netcup - api.davosconsulting.com.br)"]
        ADAPT["Channel Adapters (Inbound/Outbound)\nzenvia | meta | custom_bsp"]
        ROUTER["Tenant & Engine Router\nResolve agent por phone_number_id / channel_id"]
    end

    subgraph Engines["Motores Isolados por Tenant"]
        N8N["Fluxo Atual Edenred\ninbound_queue -> n8n -> Fiserv"]
        JE["Backend Journey Engine\n(Supabase Edge Function / Microserviço TS)\nInterpretador Config-Driven"]
    end

    subgraph DB["Supabase Postgres (RLS por tenant_id)"]
        CORE["Núcleo Compartilhado\ncompanies, agents, conversations, messages, handoff_requests, audit_logs"]
        CARD["Domínio Cartão (Isolado)\njourney_definitions, journey_sessions,\ncard_merchants, card_stores, card_journey_leads"]
    end

    ZNV --> ADAPT
    META --> ADAPT
    BSP --> ADAPT
    ADAPT --> ROUTER

    ROUTER -->|"engine_mode = n8n_legacy (Edenred)"| N8N
    ROUTER -->|"engine_mode = journey_engine (Afinz / Novos)"| JE
    PROTO -->|"POST /functions/v1/journey-engine"| JE

    N8N --> CORE
    JE --> CORE
    JE --> CARD
```

---

## 3. Porteiro Gateway Multi-Provider (Zenvia × Meta Direta × BSP de Terceiros)

Hoje o **Porteiro** (`api.davosconsulting.com.br`) recebe webhooks da Zenvia (Edenred) e encaminha para `inbound_queue` / n8n. Para suportar simultaneamente:
- **Cenário A (Atual — Edenred):** Zenvia → Porteiro → `inbound_queue` / n8n *(intocado)*.
- **Cenário B (Número Próprio Davos ou Cliente na Meta Cloud API):** Meta Cloud API → Porteiro → `journey-engine`.
- **Cenário C (Número do Cliente em Outro BSP — 360dialog, Twilio, Gupshup, Sinch, Take Blip):** BSP Externo → Porteiro → `journey-engine`.

### 3.1. Contrato Canônico no Porteiro (*Adapter Pattern*)

A tabela `public.agents` **já possui** `whatsapp_provider`, `meta_api_token`, `meta_phone_number_id`, `meta_waba_id`, `meta_verify_token`, `zenvia_channel_id`, `zenvia_api_token` e `integration_config (jsonb)`.

No Porteiro, cada provedor implementa uma interface única:

```typescript
export interface CanonicalInboundMessage {
  provider: 'zenvia' | 'meta' | '360dialog' | 'twilio' | 'custom_bsp';
  externalMessageId: string;
  channelIdentifier: string; // meta_phone_number_id, zenvia_channel_id, etc.
  fromPhone: string;         // E.164 normalizado (ex: 5511999999999)
  inputType: 'text' | 'button_reply' | 'list_reply' | 'flow_response';
  text?: string;
  buttonId?: string;
  formPayload?: Record<string, unknown>; // ex: { full_name, cpf }
  timestamp: string;
  rawPayload: unknown;
}

export interface CanonicalOutboundAction {
  type: 'text' | 'buttons' | 'list' | 'flow';
  text: string;
  buttons?: Array<{ id: string; title: string }>;
  listSections?: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }>;
  flow?: {
    flowId: string;
    ctaLabel: string;
    screenId?: string;
    fallbackPrompt: string; // Usado automaticamente se o BSP/aparelho não suportar Flows
  };
}
```

### 3.2. Rotas no Porteiro (Zero Quebra na Zenvia)
- `POST /webhook/zenvia` → **Mantido exatamente como está hoje** para Edenred/Ticket.
- `GET /webhook/meta` → Validação de challenge da Meta usando `agents.meta_verify_token`.
- `POST /webhook/meta` → Validação HMAC (`X-Hub-Signature-256`), normalização de `text`, `interactive.button_reply`, `interactive.list_reply` e `interactive.nfm_reply` (WhatsApp Flows) para `CanonicalInboundMessage`.
- `POST /webhook/provider/:providerSlug` → Rota extensível para qualquer BSP futuro do cliente (ex.: `/webhook/provider/360dialog`), resolvendo o adapter correspondente e buscando o agente via `agents.integration_config->>'provider_channel_id'`.

### 3.3. Roteamento Seguro por Agente (`engine_mode`)
Ao resolver o registro em `public.agents` pelo identificador do canal:
- Se `agent.integration_config->>'engine_mode' === 'journey_engine'` → Porteiro chama `POST /functions/v1/journey-engine` (passando o `CanonicalInboundMessage`) e despacha as `CanonicalOutboundAction[]` retornadas usando o `OutboundAdapter` daquele provedor (`meta`, `zenvia`, `custom_bsp`).
- Caso contrário (`null` ou `'n8n_legacy'`) → **Segue 100% o fluxo atual da Edenred/Ticket**, sem nenhuma mudança de comportamento.

---

## 4. Motor de Jornada *Config-Driven* no Backend (`journey-engine`)

### 4.1. Como funciona sem deploy para mudar de 12 para 2 ou 20 etapas
O backend (`supabase/functions/journey-engine/index.ts`) é um **interpretador determinístico genérico**. Ele **não conhece** "Afinz" nem "Cartão de Crédito" em código: ele carrega do banco a definição da jornada (`journey_definitions`) vinculada ao tenant/agente e executa o nó correspondente ao `current_step` da sessão (`journey_sessions`).

#### Tipos de Blocos Suportados pelo Interpretador
| Tipo de Bloco | Responsabilidade |
| :--- | :--- |
| `message` | Renderiza texto com interpolação segura (`{{merchant.name}}`, `{{lead.full_name}}`) e avança. |
| `buttons` | Exibe texto + botões; valida se a resposta bate com um `buttonId`/título esperado; se vier fora de ordem, repete a pergunta atual sem perder estado (**RN-05**). |
| `form` | Solicita campos estruturados (ex.: `full_name` + `cpf`). No WhatsApp envia WhatsApp Flow (com fallback guiado); no Protótipo envia `form_schema` para o simulador renderizar o modal. Executa validadores nativos (`cpf_valid`, `full_name_2_words`). |
| `condition` | Desvio silencioso baseado em variáveis do contexto (ex.: `merchant.has_extra_benefit === true` → vai para `step_extra_benefit`, senão `step_choose_product`) (**RN-04**). |
| `lgpd_consent` | Exibe termo versionado (`lgpd_version`). Só permite avançar com aceite explícito e grava carimbo imutável (`accepted_at`, `version`, `text_hash`, `phone`) em `card_journey_leads` e `audit_logs` (**RN-02**). |
| `api_call` | Invoca conector configurável do promotor (ex.: `afinz_credit_check` ou `mock_decision` no modo protótipo) e roteia conforme o retorno (`approved` / `pending` / `denied`). |
| `handoff` | Cria `handoff_requests` (`status = 'pending'`) no tenant correto e informa transferência para atendente humano (**RN-08**). |

### 4.2. Abandono em 24h (**RN-06**)
Um job agendado (via n8n Schedule Trigger ou cron dedicado, chamando RPC `expire_abandoned_journey_sessions()`) encerra sessões com `status = 'active'` e `last_interaction_at < now() - interval '24 hours'`, gravando:
- `journey_sessions.status = 'abandoned'`
- `card_journey_leads.status = 'abandoned'`
- `card_journey_leads.abandoned_at_step = session.current_step`

---

## 5. Modelo de Dados (Tabelas Novas & Isoladas)

Todas as migrations seguirão `database/MIGRATION_RULES.md` (sequenciadas em `database/migrations/`, aditivas, com RLS obrigatório por `tenant_id`).

| Tabela | Propósito | Chaves / Isolamento |
| :--- | :--- | :--- |
| `public.card_merchants` | Cadastro de supermercados parceiros (nome, nível de parceria, `has_extra_benefit`, `extra_benefit_text`, `discount_rule`, `active`). | `tenant_id` (Promotor/Afinz) + RLS. |
| `public.card_stores` | Lojas físicas de cada supermercado + `qr_code_slug` único (ex.: `LOJA-042`) e mensagem padrão pré-preenchida do QR. | `tenant_id`, `merchant_id`. |
| `public.journey_definitions` | Definição JSONB versionada (`version`, `is_active`, `steps`, `lgpd_version`, `lgpd_text`) da jornada. Permite editar etapas sem deploy. | `tenant_id`, `journey_key`, `version`. |
| `public.journey_sessions` | Estado em andamento de cada conversa (`mode: 'production' \| 'prototype'`, `current_step`, `context_data`, `last_interaction_at`, `status`). | `tenant_id`, `conversation_id` (opcional no protótipo). |
| `public.card_journey_leads` | Lead consolidado da jornada de cartão (Nome, CPF, Mercado, Loja, Produto, Renda, Cartão Atual, carimbo LGPD, decisão `approved/pending/denied`, `approved_limit`, `abandoned_at_step`). | Chave lógica `(tenant_id, merchant_id, cpf)` — garante **RN-07** (mesmo CPF em mercados diferentes gera leads independentes). |
| `public.user_merchant_scopes` | Vínculo opcional `user_id` ↔ `merchant_id` para usuários de supermercado verem **apenas** seus próprios dados no Painel de Captação. | `tenant_id`, `user_id`, `merchant_id`. |

### RPC Analítica Dedicada (Painel de Captação)
- `public.get_card_acquisition_stats(p_tenant_id uuid, p_start_date date, p_end_date date, p_merchant_id uuid DEFAULT NULL)`
- Retorna, por dia e por mercado: QR escaneados, funil por etapa, abandono por etapa, taxa de opt-in LGPD, aprovados/pendentes/negados, limite médio aprovado e ranking comparativo entre mercados.
- Aplica automaticamente o escopo de `user_merchant_scopes` (se o usuário for de um mercado específico, retorna apenas aquele mercado; se for Promotor/Afinz ou Davos Admin, retorna todos os mercados do tenant).

---

## 6. Isolamento de UI em Telas Compartilhadas (*Capabilities & Slots*)

**Regra:** Nunca duplicar páginas inteiras por cliente (`Conversations.tsx`, `Index.tsx`, `HandoffHub.tsx`).

### 6.1. Registro de *Capabilities* por Tenant
Em `public.companies.plan_details` (coluna `jsonb` já existente), registramos o perfil operacional do tenant:
- **Edenred / Ticket (default atual):** `product_profile: 'fiserv_credit'`, `modules: ['dashboard', 'sales_cockpit', 'conversations', 'campaigns', 'campaign_recovery', ...]`
- **Afinz (novo tenant):** `product_profile: 'retail_card'`, `modules: ['dashboard', 'conversations', 'handoff', 'card_merchants', 'card_prototype', ...]`

### 6.2. Extensões Isoladas via Slots
Em vez de condicionais misturadas no código principal, cada tela compartilhada expõe pontos de extensão limpos:

- **`Conversations.tsx` (Inbox compartilhada):**
  - **Núcleo comum:** lista de conversas, histórico Cliente/IA/Humano, envio de mídia/texto, busca, takeover humano, alertas sonoros.
  - **Slot de Contexto do Lead (`<ConversationLeadPanel />`):**
    - `fiserv_credit` → renderiza `<FiservLeadContext />` (CNPJ, Limite Fiserv, Status Comitê — código atual preservado).
    - `retail_card` → renderiza `<CardJourneyLeadContext />` (Mercado/Loja de origem, CPF mascarado, Produto escolhido, Status LGPD, Etapa atual).
- **`Dashboard` (`Index.tsx`):**
  - `fiserv_credit` → abas atuais (*Funil Executivo de Crédito*, *Reengajamento*).
  - `retail_card` → aba *Painel de Captação (Cartão no Caixa)*.
- **`AppSidebar.tsx`:**
  - Renderiza menus filtrados por `permissions` + `company.product_profile`, garantindo que a Edenred nunca visualize telas da Afinz e vice-versa.

---

## 7. Especificação Técnica do Protótipo Clicável (Passo 1 → Passo 2)

- **Rota:** `/card-journey-prototype` (protegida por permissão/módulo `card_prototype`, visível para Davos Admin e tenant Afinz).
- **Fluxo Técnico:**
  1. **Passo 1 (Tela do Caixa):**
     - Botão **"Cliente disse sim: mostrar QR"** solicita ao backend o payload do QR da loja selecionada (incluindo o código da loja e a mensagem inicial pré-preenchida) e renderiza o QR Code em tela.
     - Controles de demonstração (seletor de Mercado com/sem benefício extra + seletor de desfecho simulado *Aprovado / Pendente / Negado*) ficam recolhidos em um painel discreto no topo.
  2. **Passo 2 (Clique no QR Code → Simulação WhatsApp):**
     - Clicar no QR Code chama `POST /functions/v1/journey-engine` com `{ action: 'start', mode: 'prototype', store_slug, mock_decision }` e abre a interface simulada do WhatsApp já com a mensagem inicial do cliente enviada.
     - Cada clique em botão, envio do formulário único Nome+CPF ou digitação livre chama o **mesmo endpoint** `journey-engine` no backend.
  3. **Painel de Dados do Lead (recolhido):**
     - Exibe o objeto `lead_snapshot` retornado pelo backend a cada turno (com destaque para validação de CPF, benefícios aplicados, carimbo LGPD e etapa atual).

---

## 8. Pré-Requisitos de Canal WhatsApp (Meta Cloud API vs. Evolution API)

### 8.1. Por que a Evolution API NÃO atende
- Baseada em protocolo não oficial (Baileys/WhatsApp Web).
- Botões interativos e listas foram bloqueados/depreciados pela Meta em clientes não oficiais.
- **WhatsApp Flows (formulário nativo Nome + CPF)** existe **exclusivamente** na WhatsApp Business Platform oficial.
- Risco crítico de banimento de número e não conformidade LGPD/financeira.

### 8.2. Checklist de Ativação — Meta Cloud API Direta
1. **CNPJ ativo + domínio próprio + número de telefone limpo** (sem conta WhatsApp ativa no aparelho).
2. **Meta Business Portfolio:** concluir verificação empresarial (1–3 dias úteis; durante o processo, já é possível testar com o número de sandbox da Meta).
3. **Meta for Developers:** criar App tipo *Business* e adicionar produto **WhatsApp**.
4. **WhatsApp Manager (WABA):** registrar o número oficial, aprovar *Display Name* e cadastrar método de cobrança *(conversas iniciadas pelo cliente via QR Code têm janela de atendimento de 24h gratuita na Meta)*.
5. **WhatsApp Flows:** criar e publicar o Flow `cadastro_nome_cpf` (campos `full_name` e `cpf`).
6. **Integração na Davos:** cadastrar `meta_phone_number_id`, `meta_waba_id`, `meta_api_token` (System User permanente) e `meta_verify_token` no registro do agente em `public.agents`, com `whatsapp_provider = 'meta'` e `integration_config = {"engine_mode": "journey_engine"}`, apontando o webhook da Meta para `https://api.davosconsulting.com.br/webhook/meta`.

---

## 9. Plano de Execução Faseado e Critérios de Aceite

| Fase | Entregáveis | Critério de Aceite |
| :--- | :--- | :--- |
| **Fase 1 — Fundação Config-Driven + Protótipo Clicável** | 1. Migration das tabelas isoladas (`card_merchants`, `card_stores`, `journey_definitions`, `journey_sessions`, `card_journey_leads`) + seed da Jornada v1.<br>2. Edge Function `journey-engine` (interpretador genérico + validadores + LGPD).<br>3. Tela do Protótipo (Passo 1 Caixa/QR → Passo 2 Simulador WhatsApp + Painel de Lead recolhido). | Protótipo roda 100% pelo backend; trocar texto/etapa no banco reflete sem deploy; validar cenários com/sem benefício extra, resposta fora de ordem, opt-in recusado e 3 resultados; zero alteração nas telas/dados da Edenred. |
| **Fase 2 — Porteiro Multi-Provider + WhatsApp Real + Isolamento UI** | 1. Adapter `meta` (e contrato `custom_bsp`) + roteamento `engine_mode` no Porteiro.<br>2. Conector API Afinz + job de abandono 24h.<br>3. Slots isolados em `Conversations.tsx` e `AppSidebar.tsx`. | Mensagens reais da Meta (botões + WhatsApp Flow) percorrem o mesmo `journey-engine`; handoff cai na fila do tenant Afinz; Edenred/Zenvia segue 100% inalterada. |
| **Fase 3 — Painel de Captação & Gestão de Mercados/Lojas** | 1. CRUD de Mercados/Lojas + Gerador de QR Code imprimível.<br>2. RPC `get_card_acquisition_stats` + tela do Painel de Captação com escopo Mercado vs. Promotor. | Comparativo entre mercados, funil por etapa, abandono e limite médio funcionando com isolamento de acesso por perfil. |
