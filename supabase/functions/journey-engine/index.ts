import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const DAVOS_DEMO_TENANT_ID = "ad7ca404-ee2e-468e-9eb9-40d69d7c8122";

interface StepButton {
  id: string;
  title: string;
  value?: unknown;
  save_as?: string;
  next: string;
}

interface StepField {
  key: string;
  label: string;
  placeholder?: string;
  validators?: string[];
}

interface JourneyStep {
  id: string;
  label: string;
  type: "message" | "buttons" | "form" | "lgpd_consent" | "api_call" | "terminal";
  text: string;
  cta_label?: string;
  save_as?: string;
  buttons?: StepButton[];
  fields?: StepField[];
  next?: string;
  pre_approved_next?: string;
  transitions?: Record<string, string>;
}

interface CanonicalOutboundAction {
  type: "text" | "buttons" | "flow";
  text: string;
  buttons?: Array<{ id: string; title: string }>;
  cta_label?: string | null;
  fields?: StepField[];
}

// ─── Server-side Validators (RN-03 — Zero business rules in frontend) ───
function isValidCPF(raw: string): boolean {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(digits[i], 10) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== parseInt(digits[9], 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(digits[i], 10) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === parseInt(digits[10], 10);
}

function isValidFullName(raw: string): boolean {
  const parts = String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .filter((p) => p.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "").length >= 2);
  return parts.length >= 2;
}

function formatCPF(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length !== 11) return raw || "";
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function maskCPF(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length !== 11) return raw || "";
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function interpolateTemplate(
  template: string,
  merchant: any,
  leadCtx: Record<string, any>,
  def: any
): string {
  const firstName = String(leadCtx.full_name || "Cliente").trim().split(/\s+/)[0] || "Cliente";
  const productLabel =
    leadCtx.selected_product === "private_label"
      ? `Cartão da Loja (${merchant.name})`
      : leadCtx.selected_product === "open_credit"
      ? "Cartão de Crédito"
      : "Não selecionado";

  const extraBenefitBlock =
    merchant.has_extra_benefit && merchant.extra_benefit_text
      ? `\n\n⭐ ${merchant.extra_benefit_text}`
      : "";

  const approvedDiscountInstruction = merchant.has_extra_benefit
    ? `\n🏷️ *Desconto no caixa:* informe seu CPF na próxima compra no *${merchant.name}* para ativar seu desconto e o benefício do clube!`
    : `\n🏷️ *Desconto no caixa:* informe seu CPF na próxima compra no *${merchant.name}* para ativar seu desconto!`;

  const limitNum = Number(leadCtx.approved_limit || 0);
  const limitFmt = limitNum.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const vars: Record<string, string> = {
    "merchant.name": merchant.name || "Supermercado Parceiro",
    "merchant.discount_rule": merchant.discount_rule || "desconto na próxima compra",
    "merchant.extra_benefit_block": extraBenefitBlock,
    "merchant.approved_discount_instruction": approvedDiscountInstruction,
    "lead.full_name": leadCtx.full_name || "",
    "lead.first_name": firstName,
    "lead.cpf_masked": formatCPF(leadCtx.cpf || ""),
    "lead.product_label": productLabel,
    "lead.protocol": leadCtx.protocol_number || "",
    "lead.temp_password": leadCtx.temp_password || "",
    "lead.due_day": leadCtx.due_day || "",
    "lead.preferred_contact_time": leadCtx.preferred_contact_time || "o horário combinado",
    "lgpd.version": def.lgpd_version || "LGPD-V1",
    "lgpd.text": def.lgpd_text || "",
    "lgpd.accepted_at": leadCtx.lgpd_accepted_at_fmt || "",
    "decision.limit_fmt": limitFmt,
  };

  return template.replace(/\{\{([^}]+)\}\}/g, (_, key) => {
    const k = String(key).trim();
    return vars[k] !== undefined ? vars[k] : "";
  });
}

function getEnabledCardTypes(def: any): string[] {
  const raw = Array.isArray(def?.card_types) ? def.card_types.filter(Boolean) : [];
  return raw.length > 0 ? raw : ["open_credit"];
}

function adaptStepForCardTypes(step: JourneyStep, def: any, merchant: any): JourneyStep {
  const cardTypes = getEnabledCardTypes(def);
  if (cardTypes.length !== 1) return step;

  const singleType = cardTypes[0];
  const singleLabel =
    singleType === "private_label"
      ? `Cartão da Loja (${merchant?.name || "Supermercado"})`
      : "Cartão de Crédito";

  // Se apenas 1 tipo de cartão estiver habilitado, simplifica a etapa sem pedir escolha entre 2 produtos
  if (step.id === "pre_approved_offer") {
    const simplifiedText =
      `🎉 *Ótima notícia, {{lead.first_name}}! Você já tem crédito PRÉ-APROVADO!*\n\n` +
      `Veja tudo o que está liberado para você:\n\n` +
      `💰 *Sua oferta:* limite pré-aprovado de até *R$ {{decision.limit_fmt}}*, com liberação rápida e sem burocracia.\n` +
      `🏷️ *Seus descontos:* *{{merchant.discount_rule}}* no *{{merchant.name}}*.{{merchant.extra_benefit_block}}\n` +
      `💳 *Sobre o cartão:* *${singleLabel}* com pagamento prático por Pix, boleto ou app e ativação digital rápida.\n\n` +
      `Quer ativar agora ou prefere entender melhor os descontos e o cartão?`;

    return {
      ...step,
      text: simplifiedText,
      buttons: [
        {
          id: singleType === "private_label" ? "pre_choose_store" : "pre_choose_open",
          title: `Ativar ${singleType === "private_label" ? "Cartão da Loja" : "Cartão de Crédito"}`,
          value: singleType,
          save_as: "selected_product",
          next: "pre_approved_lgpd",
        },
        {
          id: "pre_see_discounts",
          title: "Entender os Descontos",
          next: "pre_approved_discounts",
        },
        {
          id: "pre_see_card",
          title: "Entender o Cartão",
          next: "pre_approved_card_info",
        },
      ],
    };
  }

  if (step.id === "explain_benefit") {
    const simplifiedText =
      `Obrigado, *{{lead.first_name}}*! ✅\n\n` +
      `Veja como funciona sua oferta no *{{merchant.name}}*:\n\n` +
      `🏷️ *Seus descontos:* *{{merchant.discount_rule}}*.{{merchant.extra_benefit_block}}\n` +
      `💳 *Sobre o cartão:* *${singleLabel}*, aceito no dia a dia com pagamento prático via Pix, boleto ou app.\n` +
      `✨ *A oferta:* fazemos uma análise rápida aqui mesmo pelo WhatsApp, sem fila e sem papelada.\n\n` +
      `Podemos conferir seus dados para seguir?`;

    return {
      ...step,
      text: simplifiedText,
      buttons: [
        {
          id: "continue_confirm",
          title: "Continuar",
          next: "confirm_data",
        },
      ],
    };
  }

  return step;
}

function buildStepPrompt(step: JourneyStep, renderedText: string) {
  return {
    step_id: step.id,
    step_label: step.label,
    type: step.type,
    text: renderedText,
    buttons: step.buttons?.map((b) => ({ id: b.id, title: b.title })) || [],
    cta_label: step.cta_label || null,
    fields: step.fields || [],
  };
}

// ─── Hybrid AI Side-Question Answering (OpenAI + Gemini with Auto-Routing) ───
async function callOpenAI(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userQuestion: string
): Promise<string | null> {
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model || "gpt-4o-mini",
        temperature: 0.2,
        max_tokens: 180,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userQuestion },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const txt = data?.choices?.[0]?.message?.content?.trim();
    return txt || null;
  } catch {
    return null;
  }
}

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userQuestion: string
): Promise<string | null> {
  try {
    const m = model || "gemini-2.0-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userQuestion }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 180 },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return txt || null;
  } catch {
    return null;
  }
}

async function answerSideQuestionWithAI(
  supabase: any,
  userQuestion: string,
  currentStep: JourneyStep,
  merchant: any,
  def: any
): Promise<{ answer: string; provider: string } | null> {
  const aiCfg = def?.ai_config || {};
  if (aiCfg.enabled === false) return null;

  const openaiKey = String(aiCfg.openai_api_key || Deno.env.get("OPENAI_API_KEY") || "").trim();
  const geminiKey = String(aiCfg.gemini_api_key || Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!openaiKey && !geminiKey) return null;

  const strategy = String(aiCfg.routing_strategy || "auto");
  const openaiModel = String(aiCfg.openai_model || "gpt-4o-mini");
  const geminiModel = String(aiCfg.gemini_model || "gemini-2.0-flash");
  const kb = String(aiCfg.knowledge_base || "").trim();

  // Load uploaded FAQ / context documents from public.agent_knowledge for this tenant
  let docsContext = "";
  try {
    const { data: docs } = await supabase
      .from("agent_knowledge")
      .select("name, content")
      .eq("tenant_id", def.tenant_id)
      .order("created_at", { ascending: false })
      .limit(10);

    if (Array.isArray(docs) && docs.length > 0) {
      docsContext = docs
        .filter((d: any) => d?.content && String(d.content).trim().length > 0)
        .map((d: any) => `[Documento: ${d.name}]\n${String(d.content).trim()}`)
        .join("\n\n")
        .slice(0, 12000);
    }
  } catch (e) {
    console.error("Failed loading agent_knowledge:", e);
  }

  const benefitRule = merchant?.has_extra_benefit && merchant?.extra_benefit_text
    ? `Benefício extra ativo deste mercado: ${merchant.extra_benefit_text}`
    : "Este mercado NÃO possui benefício extra além do desconto padrão. NUNCA mencione benefício extra ou clube.";

  const systemPrompt = [
    `Você é o assistente virtual de cartão no caixa do supermercado "${merchant?.name || "Parceiro"}".`,
    `Regra de desconto do mercado: ${merchant?.discount_rule || "desconto na próxima compra"}.`,
    benefitRule,
    kb ? `FAQ configurada:\n${kb}` : "",
    docsContext ? `Documentos de contexto do cliente:\n${docsContext}` : "",
    `Etapa atual do atendimento: ${currentStep.label}.`,
    `REGRAS OBRIGATÓRIAS:`,
    `1. Responda à dúvida do cliente em NO MÁXIMO 2 frases curtas, simples e acolhedoras (linguagem fácil de entender).`,
    `2. Use prioritariamente a FAQ e os Documentos de Contexto acima. Para dúvidas gerais simples sobre uso de cartão ou pagamento de fatura, dê uma orientação clara e tranquila sem inventar taxas, valores exatos ou benefícios não listados.`,
    `3. NÃO ofereça nem sugira falar com atendente humano em perguntas simples; só mencione atendente humano se for uma questão específica de conta/contrato que realmente exija suporte humano.`,
    `4. NÃO reinicie o cadastro e NÃO peça CPF no texto.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  // Smart routing: nuanced/compliance/objection questions -> OpenAI; quick factual -> Gemini
  const isComplexOrCompliance =
    userQuestion.length >= 80 ||
    /\b(juros|taxa|parcela|fatura|negativado|spc|serasa|lgpd|seguro|golpe|confi[aá]vel|anuidade|contrato)\b/i.test(
      userQuestion
    );

  const order: Array<"openai" | "gemini"> =
    strategy === "openai"
      ? ["openai", "gemini"]
      : strategy === "gemini"
      ? ["gemini", "openai"]
      : isComplexOrCompliance
      ? ["openai", "gemini"]
      : ["gemini", "openai"];

  for (const prov of order) {
    if (prov === "openai" && openaiKey) {
      const ans = await callOpenAI(openaiKey, openaiModel, systemPrompt, userQuestion);
      if (ans) return { answer: ans, provider: "openai" };
    }
    if (prov === "gemini" && geminiKey) {
      const ans = await callGemini(geminiKey, geminiModel, systemPrompt, userQuestion);
      if (ans) return { answer: ans, provider: "gemini" };
    }
  }
  return null;
}

function promptToOutboundAction(prompt: ReturnType<typeof buildStepPrompt>): CanonicalOutboundAction {
  if (prompt.type === "form") {
    return {
      type: "flow",
      text: prompt.text,
      cta_label: prompt.cta_label || "Preencher dados",
      fields: prompt.fields,
    };
  }
  if ((prompt.type === "buttons" || prompt.type === "lgpd_consent") && prompt.buttons.length > 0) {
    return {
      type: "buttons",
      text: prompt.text,
      buttons: prompt.buttons,
    };
  }
  return { type: "text", text: prompt.text };
}

// ─── Conversation Persistence Helpers (conversations + messages + handoff_requests) ───
async function ensureConversation(
  supabase: any,
  tenantId: string,
  phone: string,
  agentId?: string | null,
  userName?: string | null,
  isSimulation = false
): Promise<string | null> {
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  if (!cleanPhone) return null;

  if (!isSimulation) {
    const { data: existing } = await supabase
      .from("conversations")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_identifier", cleanPhone)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    const nowIso = new Date().toISOString();

    if (existing?.id) {
      await supabase
        .from("conversations")
        .update({
          status: "ai_active",
          last_message_at: nowIso,
          updated_at: nowIso,
          ...(userName ? { user_name: userName } : {}),
        })
        .eq("id", existing.id);
      return existing.id;
    }
  }

  const nowIso = new Date().toISOString();
  let resolvedAgentId = agentId || null;
  if (!resolvedAgentId) {
    const { data: ag } = await supabase
      .from("agents")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    resolvedAgentId = ag?.id || null;
  }

  const { data: created, error } = await supabase
    .from("conversations")
    .insert({
      tenant_id: tenantId,
      agent_id: resolvedAgentId,
      user_identifier: cleanPhone,
      user_name: userName || (isSimulation ? `Simulação ${cleanPhone.slice(-4)}` : cleanPhone),
      channel: "whatsapp",
      status: "ai_active",
      is_simulation: isSimulation,
      last_message_at: nowIso,
    })
    .select("id")
    .single();

  if (error) {
    console.error("Failed to create conversation:", error.message);
    return null;
  }
  return created?.id || null;
}

async function persistProductionMessages(
  supabase: any,
  tenantId: string,
  conversationId: string | null,
  entries: Array<{ sender: "user" | "bot"; text: string }>
) {
  if (!conversationId || entries.length === 0) return;
  const baseMs = Date.now();
  const rows = entries.map((e, idx) => ({
    tenant_id: tenantId,
    conversation_id: conversationId,
    content: e.text,
    direction: e.sender === "user" ? "inbound" : "outbound",
    sender_type: e.sender === "user" ? "user" : "ai",
    sender_name: e.sender === "user" ? "Cliente" : "Bia",
    message_type: "text",
    status: "sent",
    created_at: new Date(baseMs + idx * 500).toISOString(),
  }));

  const lastIso = rows[rows.length - 1].created_at;
  const { error } = await supabase.from("messages").insert(rows);
  if (error) {
    console.error("Failed to persist production messages:", error.message);
  } else {
    const last = entries[entries.length - 1];
    await supabase
      .from("conversations")
      .update({
        last_message_at: lastIso,
        last_message_direction: last.sender === "user" ? "inbound" : "outbound",
        last_message_sender_type: last.sender === "user" ? "user" : "ai",
        updated_at: lastIso,
      })
      .eq("id", conversationId);
  }
}

async function createProductionHandoff(
  supabase: any,
  tenantId: string,
  conversationId: string | null,
  initialMessage: string,
  metadata: Record<string, unknown>
) {
  if (!conversationId) return;
  const { data: existing } = await supabase
    .from("handoff_requests")
    .select("id")
    .eq("conversation_id", conversationId)
    .in("status", ["pending", "active"])
    .limit(1)
    .maybeSingle();

  if (existing?.id) return;

  const { error } = await supabase.from("handoff_requests").insert({
    tenant_id: tenantId,
    conversation_id: conversationId,
    status: "pending",
    priority: "high",
    initial_message: initialMessage,
    metadata,
  });
  if (error) {
    console.error("Failed to create handoff_request:", error.message);
  }
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceKey);

    const body = req.method === "GET" ? { action: "catalog" } : await req.json();
    const action = body.action || "catalog";

    // ─── ACTION 0: EXPIRE ABANDONED 24H SESSIONS (RN-06) ───
    if (action === "expire_abandoned") {
      const { data: count, error } = await supabase.rpc("expire_abandoned_journey_sessions");
      if (error) return jsonResponse({ ok: false, error: error.message }, 500);
      return jsonResponse({ ok: true, abandoned_count: count || 0 });
    }

    // ─── ACTION 1: CATALOG (Merchants, Stores & Active Journey Metadata) ───
    if (action === "catalog") {
      const requestedTenant = body.tenant_id || DAVOS_DEMO_TENANT_ID;

      let tenantId = requestedTenant;
      let { data: merchants } = await supabase
        .from("card_merchants")
        .select("id, tenant_id, name, code, cnpj, is_default, default_journey_id, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: true });

      if (!merchants || merchants.length === 0) {
        tenantId = DAVOS_DEMO_TENANT_ID;
        const fallback = await supabase
          .from("card_merchants")
          .select("id, tenant_id, name, code, cnpj, is_default, default_journey_id, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule")
          .eq("tenant_id", tenantId)
          .eq("is_active", true)
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: true });
        merchants = fallback.data || [];
      }

      const { data: storesRaw } = await supabase
        .from("card_stores")
        .select("id, merchant_id, name, cnpj, qr_code_slug, whatsapp_number, whatsapp_prefill_text")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });

      // Sort stores following the merchant order (default merchant first, e.g., Hirota)
      const merchantOrder = new Map((merchants || []).map((m: any, idx: number) => [m.id, idx]));
      const stores = (storesRaw || []).sort(
        (a: any, b: any) =>
          (merchantOrder.get(a.merchant_id) ?? 999) - (merchantOrder.get(b.merchant_id) ?? 999)
      );

      const { data: promotersRaw } = await supabase
        .from("card_promoters")
        .select("id, merchant_id, store_id, full_name, cpf, qr_code_slug, whatsapp_prefill_text")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });

      const storeOrder = new Map((stores || []).map((s: any, idx: number) => [s.id, idx]));
      const promoters = (promotersRaw || []).sort(
        (a: any, b: any) =>
          (storeOrder.get(a.store_id) ?? 999) - (storeOrder.get(b.store_id) ?? 999)
      );

      const { data: defs } = await supabase
        .from("journey_definitions")
        .select("id, journey_key, version, name, lgpd_version, card_types, steps")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });

      const journeysList = (defs || []).map((d: any) => ({
        id: d.id,
        journey_key: d.journey_key,
        version: d.version,
        name: d.name,
        lgpd_version: d.lgpd_version,
        card_types: getEnabledCardTypes(d),
        total_steps: Array.isArray(d.steps) ? d.steps.length : 0,
      }));

      return jsonResponse({
        ok: true,
        tenant_id: tenantId,
        merchants: merchants || [],
        stores: stores || [],
        promoters: promoters || [],
        journeys: journeysList,
        journey: journeysList[0] || null,
      });
    }

    // ─── ACTION 2: START SESSION (QR Code Scanned / Clicked) ───
    if (action === "start") {
      const qrSlug = String(body.promoter_slug || body.qr_code_slug || body.store_slug || "").trim();
      const mode = body.mode === "production" ? "production" : "prototype";
      const randomSimPhone = `55119${String(Date.now()).slice(-8)}`;
      const phone = String(body.phone || (mode === "prototype" ? randomSimPhone : "5511999998888")).replace(/\D/g, "");
      const agentId = body.agent_id || null;
      const incomingText = String(body.initial_text || "").trim();
      const requestedJourneyKey = String(body.journey_key || "").trim();
      const mockDecision = ["approved", "pre_approved", "pending", "denied"].includes(body.mock_decision)
        ? body.mock_decision
        : "approved";
      const mockLimit = Number(body.mock_limit) > 0 ? Number(body.mock_limit) : 1850;

      if (!qrSlug) {
        return jsonResponse({ ok: false, error: "store_slug ou promoter_slug é obrigatório" }, 400);
      }

      // 1) Try resolving unique Promoter QR Code first (commission attribution)
      let promoter: any = null;
      let store: any = null;

      const { data: promoterHit } = await supabase
        .from("card_promoters")
        .select("*, card_stores(*, card_merchants(*))")
        .eq("qr_code_slug", qrSlug)
        .eq("is_active", true)
        .maybeSingle();

      if (promoterHit && promoterHit.card_stores && promoterHit.card_stores.card_merchants) {
        promoter = promoterHit;
        store = promoterHit.card_stores;
      } else {
        // 2) Fallback: legacy store-level QR Code
        const { data: storeHit } = await supabase
          .from("card_stores")
          .select("*, card_merchants(*)")
          .eq("qr_code_slug", qrSlug)
          .eq("is_active", true)
          .maybeSingle();
        store = storeHit;
      }

      if (!store || !store.card_merchants) {
        return jsonResponse({ ok: false, error: "Promotor / Loja / QR Code não encontrado" }, 404);
      }

      const merchant = store.card_merchants;
      const tenantId = store.tenant_id;

      let defQuery = supabase
        .from("journey_definitions")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("is_active", true);

      if (requestedJourneyKey) {
        defQuery = defQuery.eq("journey_key", requestedJourneyKey);
      } else if (merchant.default_journey_id) {
        defQuery = defQuery.eq("id", merchant.default_journey_id);
      }

      const { data: def, error: defErr } = await defQuery
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (defErr || !def) {
        return jsonResponse({ ok: false, error: "Nenhuma definição de jornada ativa encontrada" }, 404);
      }

      const steps: JourneyStep[] = Array.isArray(def.steps) ? def.steps : [];
      const entryStep = steps.find((s) => s.id === def.entry_step) || steps[0];
      if (!entryStep) {
        return jsonResponse({ ok: false, error: "Definição de jornada sem etapas" }, 500);
      }

      const enabledCardTypes = getEnabledCardTypes(def);
      const defaultSelectedProduct = enabledCardTypes.length === 1 ? enabledCardTypes[0] : null;

      const nowIso = new Date().toISOString();
      const contextData: Record<string, any> = {
        store_slug: store.qr_code_slug,
        store_name: store.name,
        store_cnpj: store.cnpj || merchant.cnpj || null,
        merchant_name: merchant.name,
        merchant_cnpj: merchant.cnpj || null,
        promoter_id: promoter?.id || null,
        promoter_name: promoter?.full_name || null,
        promoter_cpf: promoter?.cpf || null,
        promoter_qr_slug: promoter?.qr_code_slug || null,
        has_extra_benefit: merchant.has_extra_benefit,
        journey_key: def.journey_key,
        journey_name: def.name,
        card_types: enabledCardTypes,
        ...(defaultSelectedProduct ? { selected_product: defaultSelectedProduct } : {}),
        mock_decision: mockDecision,
        mock_limit: mockLimit,
        approved_limit: mockDecision === "pre_approved" ? mockLimit : null,
      };

      const userOpeningText = incomingText || promoter?.whatsapp_prefill_text || store.whatsapp_prefill_text;
      const welcomeText = interpolateTemplate(entryStep.text, merchant, contextData, def);
      const entryPrompt = buildStepPrompt(entryStep, welcomeText);

      const initialTranscript = [
        {
          id: crypto.randomUUID(),
          sender: "user",
          text: userOpeningText,
          timestamp: nowIso,
          step_id: "qr_open",
        },
        {
          id: crypto.randomUUID(),
          sender: "bot",
          text: welcomeText,
          timestamp: nowIso,
          step_id: entryStep.id,
          prompt: entryPrompt,
        },
      ];

      const conversationId = await ensureConversation(
        supabase,
        tenantId,
        phone,
        agentId,
        null,
        mode === "prototype"
      );
      await persistProductionMessages(supabase, tenantId, conversationId, [
        { sender: "user", text: userOpeningText },
        { sender: "bot", text: welcomeText },
      ]);

      const { data: session, error: sessErr } = await supabase
        .from("journey_sessions")
        .insert({
          tenant_id: tenantId,
          journey_definition_id: def.id,
          merchant_id: merchant.id,
          store_id: store.id,
          promoter_id: promoter?.id || null,
          conversation_id: conversationId,
          mode,
          phone,
          current_step: entryStep.id,
          status: "active",
          context_data: contextData,
          transcript: initialTranscript,
          last_interaction_at: nowIso,
        })
        .select("*")
        .single();

      if (sessErr || !session) {
        return jsonResponse({ ok: false, error: sessErr?.message || "Erro ao criar sessão" }, 500);
      }

      const { data: lead } = await supabase
        .from("card_journey_leads")
        .insert({
          tenant_id: tenantId,
          session_id: session.id,
          merchant_id: merchant.id,
          store_id: store.id,
          promoter_id: promoter?.id || null,
          mode,
          phone,
          ...(defaultSelectedProduct ? { selected_product: defaultSelectedProduct } : {}),
          decision_status: "in_progress",
          last_step_reached: entryStep.id,
          metadata: {
            qr_code_slug: store.qr_code_slug,
            store_name: store.name,
            store_cnpj: store.cnpj || merchant.cnpj || null,
            merchant_name: merchant.name,
            merchant_cnpj: merchant.cnpj || null,
            journey_version: def.version,
          },
        })
        .select("*")
        .single();

      return jsonResponse({
        ok: true,
        session_id: session.id,
        conversation_id: conversationId,
        status: session.status,
        current_step: entryStep.id,
        current_step_label: entryStep.label,
        journey_version: def.version,
        messages: initialTranscript,
        active_prompt: entryPrompt,
        outbound_actions: [promptToOutboundAction(entryPrompt)],
        lead_snapshot: lead || null,
      });
    }

    // ─── ACTION 3: PROCESS USER INPUT (Buttons / Form / Free Text / Handoff) ───
    if (action === "input") {
      const sessionId = String(body.session_id || "").trim();
      if (!sessionId) {
        return jsonResponse({ ok: false, error: "session_id é obrigatório" }, 400);
      }

      const { data: session, error: sessErr } = await supabase
        .from("journey_sessions")
        .select("*, journey_definitions(*), card_merchants(*), card_stores(*)")
        .eq("id", sessionId)
        .maybeSingle();

      if (sessErr || !session) {
        return jsonResponse({ ok: false, error: "Sessão não encontrada" }, 404);
      }

      const isProd = session.mode === "production";
      const def = session.journey_definitions;
      const merchant = session.card_merchants;
      const steps: JourneyStep[] = Array.isArray(def.steps) ? def.steps : [];
      const rawCurrentStep = steps.find((s) => s.id === session.current_step);
      const currentStep = rawCurrentStep ? adaptStepForCardTypes(rawCurrentStep, def, merchant) : undefined;
      const contextData: Record<string, any> = { ...(session.context_data || {}) };
      const transcript: any[] = Array.isArray(session.transcript) ? [...session.transcript] : [];
      const newPersistedEntries: Array<{ sender: "user" | "bot"; text: string }> = [];
      const outboundActions: CanonicalOutboundAction[] = [];
      const nowIso = new Date().toISOString();

      if (!isProd) {
        if (["approved", "pre_approved", "pending", "denied"].includes(body.mock_decision)) {
          contextData.mock_decision = body.mock_decision;
        }
        if (Number(body.mock_limit) > 0) {
          contextData.mock_limit = Number(body.mock_limit);
          if (contextData.mock_decision === "pre_approved") {
            contextData.approved_limit = Number(body.mock_limit);
          }
        }
      }

      const { data: existingLead } = await supabase
        .from("card_journey_leads")
        .select("*")
        .eq("session_id", session.id)
        .maybeSingle();

      const inputType = body.input_type || "text";
      const rawText = String(body.text || "").trim();
      const buttonId = String(body.button_id || "").trim();
      const formPayload = body.form_payload || {};

      if (session.status !== "active") {
        return jsonResponse({
          ok: true,
          session_id: session.id,
          status: session.status,
          current_step: session.current_step,
          current_step_label: currentStep?.label || session.current_step,
          journey_version: def.version,
          messages: transcript,
          active_prompt: null,
          outbound_actions: [],
          lead_snapshot: existingLead || null,
        });
      }

      // ─── RN-08: Atendimento humano a qualquer momento ───
      const wantsHuman =
        inputType === "handoff" ||
        /\b(atendente|humano|falar com algu[eé]m|suporte|ajuda humana)\b/i.test(rawText);

      if (wantsHuman) {
        const userTxt = rawText || "Falar com um atendente";
        const handoffMsg =
          "Claro! 👤 Já estou chamando um atendente da nossa equipe para falar com você aqui mesmo neste WhatsApp. Só um instante!";

        transcript.push(
          { id: crypto.randomUUID(), sender: "user", text: userTxt, timestamp: nowIso, step_id: session.current_step },
          { id: crypto.randomUUID(), sender: "bot", text: handoffMsg, timestamp: nowIso, step_id: "handoff" }
        );
        outboundActions.push({ type: "text", text: handoffMsg });

        if (session.conversation_id) {
          await persistProductionMessages(supabase, session.tenant_id, session.conversation_id, [
            { sender: "user", text: userTxt },
            { sender: "bot", text: handoffMsg },
          ]);
          await createProductionHandoff(
            supabase,
            session.tenant_id,
            session.conversation_id,
            `Cliente solicitou atendente humano na jornada de cartão (${merchant?.name || "Mercado"}, etapa: ${session.current_step}).`,
            {
              source: "journey_engine",
              mode: session.mode,
              merchant_name: merchant?.name,
              current_step: session.current_step,
              cpf: contextData.cpf || null,
              full_name: contextData.full_name || null,
            }
          );
        }

        await supabase
          .from("journey_sessions")
          .update({
            status: "handoff",
            context_data: contextData,
            transcript,
            last_interaction_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", session.id);

        const { data: updatedLead } = await supabase
          .from("card_journey_leads")
          .update({
            handoff_requested: true,
            decision_status: "handoff",
            last_step_reached: session.current_step,
            updated_at: nowIso,
          })
          .eq("session_id", session.id)
          .select("*")
          .single();

        return jsonResponse({
          ok: true,
          session_id: session.id,
          status: "handoff",
          current_step: "handoff",
          current_step_label: "Atendimento Humano",
          journey_version: def.version,
          messages: transcript,
          active_prompt: null,
          outbound_actions: outboundActions,
          lead_snapshot: updatedLead || existingLead,
        });
      }

      if (!currentStep) {
        return jsonResponse({ ok: false, error: "Etapa atual inválida na definição" }, 500);
      }

      let nextStepId: string | null = null;
      const leadPatch: Record<string, any> = { updated_at: nowIso };

      // ─── STEP TYPE: FORM (Nome Completo + CPF — RN-03) ───
      if (currentStep.type === "form") {
        // Fallback: if in production WhatsApp without Flow and user typed "Nome Completo, CPF" in free text
        let resolvedFormPayload = { ...formPayload };
        let resolvedAsForm = inputType === "form";

        if (!resolvedAsForm && rawText) {
          const cpfMatch = rawText.match(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/);
          if (cpfMatch) {
            const extractedCpf = cpfMatch[0].replace(/\D/g, "");
            const extractedName = rawText.replace(cpfMatch[0], "").replace(/[,;\-\n]+/g, " ").trim();
            if (extractedName.length >= 3) {
              resolvedFormPayload = { full_name: extractedName, cpf: extractedCpf };
              resolvedAsForm = true;
            }
          }
        }

        if (!resolvedAsForm) {
          const userTxt = rawText || "(mensagem recebida)";
          const aiSide = rawText ? await answerSideQuestionWithAI(supabase, rawText, currentStep, merchant, def) : null;
          const reminderText = aiSide
            ? `${aiSide.answer}\n\nPara continuarmos seu pedido, clique no botão abaixo para preencher seu *Nome completo* e *CPF*: 👇`
            : "Para seguirmos certinho, preciso que você clique no botão abaixo para preencher seu *Nome completo* e *CPF* (ou envie seu Nome completo e CPF aqui). 👇";
          const promptText = interpolateTemplate(currentStep.text, merchant, contextData, def);
          const promptObj = buildStepPrompt(currentStep, promptText);

          transcript.push(
            { id: crypto.randomUUID(), sender: "user", text: userTxt, timestamp: nowIso, step_id: currentStep.id },
            { id: crypto.randomUUID(), sender: "bot", text: reminderText, timestamp: nowIso, step_id: currentStep.id, prompt: promptObj }
          );
          outboundActions.push(promptToOutboundAction({ ...promptObj, text: reminderText }));

          if (session.conversation_id) {
            await persistProductionMessages(supabase, session.tenant_id, session.conversation_id, [
              { sender: "user", text: userTxt },
              { sender: "bot", text: reminderText },
            ]);
          }

          await supabase
            .from("journey_sessions")
            .update({ transcript, last_interaction_at: nowIso, updated_at: nowIso })
            .eq("id", session.id);

          return jsonResponse({
            ok: true,
            session_id: session.id,
            status: session.status,
            current_step: currentStep.id,
            current_step_label: currentStep.label,
            journey_version: def.version,
            messages: transcript,
            active_prompt: promptObj,
            outbound_actions: outboundActions,
            lead_snapshot: existingLead,
          });
        }

        const errors: Record<string, string> = {};
        for (const field of currentStep.fields || []) {
          const val = String(resolvedFormPayload[field.key] ?? "").trim();
          for (const validator of field.validators || []) {
            if (validator === "full_name" && !isValidFullName(val)) {
              errors[field.key] = "Informe seu nome e sobrenome completos.";
            }
            if (validator === "cpf" && !isValidCPF(val)) {
              errors[field.key] = "Informe um CPF válido com 11 dígitos.";
            }
            if (validator === "required" && !val) {
              errors[field.key] = `Campo obrigatório: ${field.label}.`;
            }
            if (validator === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
              errors[field.key] = "Informe um e-mail válido.";
            }
            if (validator === "required_checked" && val !== "true") {
              errors[field.key] = "É necessário aceitar este termo para prosseguir.";
            }
          }
        }

        if (Object.keys(errors).length > 0) {
          const errorSummary = Object.values(errors).join(" ");
          const promptObj = buildStepPrompt(
            currentStep,
            interpolateTemplate(currentStep.text, merchant, contextData, def)
          );
          if (isProd) {
            outboundActions.push(promptToOutboundAction({ ...promptObj, text: `⚠️ ${errorSummary}` }));
          }
          return jsonResponse({
            ok: false,
            validation_errors: errors,
            session_id: session.id,
            status: session.status,
            current_step: currentStep.id,
            current_step_label: currentStep.label,
            journey_version: def.version,
            messages: transcript,
            active_prompt: promptObj,
            outbound_actions: outboundActions,
            lead_snapshot: existingLead,
          });
        }

        const isIdentityForm = (currentStep.fields || []).some((f) => f.key === "full_name" || f.key === "cpf");
        let userSummary = "";

        if (isIdentityForm) {
          const cleanName = String(resolvedFormPayload.full_name || "").trim().replace(/\s+/g, " ");
          const cleanCpf = String(resolvedFormPayload.cpf || "").replace(/\D/g, "");
          contextData.full_name = cleanName;
          contextData.cpf = cleanCpf;
          leadPatch.full_name = cleanName;
          leadPatch.cpf = cleanCpf;
          userSummary = `📋 Cadastro enviado:\n• Nome: ${cleanName}\n• CPF: ${maskCPF(cleanCpf)}`;

          if (session.conversation_id) {
            await supabase
              .from("conversations")
              .update({ user_name: cleanName, updated_at: nowIso })
              .eq("id", session.conversation_id);
          }
        } else {
          // Complementary registration & consents form (e.g., Journey 2 Step 6)
          const summaryLines: string[] = ["📋 Complementação cadastral enviada:"];
          if (resolvedFormPayload.address) {
            const addr = String(resolvedFormPayload.address).trim();
            contextData.address = addr;
            leadPatch.address = addr;
            summaryLines.push(`• Endereço: ${addr}`);
          }
          if (resolvedFormPayload.email) {
            const em = String(resolvedFormPayload.email).trim().toLowerCase();
            contextData.email = em;
            leadPatch.email = em;
            summaryLines.push(`• E-mail: ${em}`);
          }
          if (resolvedFormPayload.due_day) {
            const dd = String(resolvedFormPayload.due_day).trim();
            contextData.due_day = dd;
            leadPatch.due_day = dd;
            summaryLines.push(`• Vencimento: ${dd}`);
          }
          if (resolvedFormPayload.lgpd_accepted === "true") {
            const hash = await sha256Hex(`${def.lgpd_version}|${def.lgpd_text}`);
            contextData.lgpd_accepted = true;
            contextData.lgpd_accepted_at = nowIso;
            contextData.lgpd_version = def.lgpd_version;
            leadPatch.lgpd_accepted = true;
            leadPatch.lgpd_accepted_at = nowIso;
            leadPatch.lgpd_version = def.lgpd_version;
            leadPatch.lgpd_text_hash = hash;
            summaryLines.push("• Aceites: LGPD, Anuidade e Contrato ✔️");
          }
          const insAccepted = resolvedFormPayload.insurance_accepted === "true";
          contextData.insurance_accepted = insAccepted;
          leadPatch.insurance_accepted = insAccepted;
          summaryLines.push(`• Seguro Prestamista: ${insAccepted ? "Sim (incluso)" : "Não (opcional)"}`);
          userSummary = summaryLines.join("\n");
        }

        transcript.push({
          id: crypto.randomUUID(),
          sender: "user",
          text: userSummary,
          timestamp: nowIso,
          step_id: currentStep.id,
        });
        newPersistedEntries.push({ sender: "user", text: userSummary });

        if ((currentStep as any).denied_next && contextData.mock_decision === "denied") {
          leadPatch.decision_status = "denied";
          contextData.decision_status = "denied";
          nextStepId = (currentStep as any).denied_next;
        } else if ((currentStep as any).unknown_next && contextData.mock_decision === "approved") {
          contextData.approved_limit = Number(contextData.mock_limit || 1850);
          nextStepId = (currentStep as any).unknown_next;
        } else if (currentStep.pre_approved_next && contextData.mock_decision === "pre_approved") {
          contextData.approved_limit = Number(contextData.mock_limit || 1850);
          nextStepId = currentStep.pre_approved_next;
        } else {
          if (currentStep.next === "eligibility_pre_approved" || currentStep.next === "journey_a_pre_approved_5") {
            contextData.approved_limit = Number(contextData.mock_limit || 1850);
          }
          nextStepId = currentStep.next || null;
        }
      }

      // ─── STEP TYPE: BUTTONS or LGPD_CONSENT ───
      else if (currentStep.type === "buttons" || currentStep.type === "lgpd_consent") {
        const normalizedRaw = rawText.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const matchedBtn = (currentStep.buttons || []).find((b) => {
          if (buttonId && b.id === buttonId) return true;
          if (!rawText) return false;
          if (b.title.toLowerCase() === rawText.toLowerCase()) return true;
          if (currentStep.type === "lgpd_consent" && b.id === "lgpd_accept" && ["aceito", "sim", "confirmo", "autorizo"].includes(normalizedRaw)) {
            return true;
          }
          if (currentStep.type === "lgpd_consent" && b.id === "lgpd_decline" && ["nao", "cancelar", "recuso"].includes(normalizedRaw)) {
            return true;
          }
          if (b.id === "resume_desconto" && normalizedRaw.includes("desconto")) {
            return true;
          }
          return false;
        });

        const userLabel = matchedBtn ? matchedBtn.title : rawText || buttonId || "(resposta)";
        transcript.push({
          id: crypto.randomUUID(),
          sender: "user",
          text: userLabel,
          timestamp: nowIso,
          step_id: currentStep.id,
        });
        newPersistedEntries.push({ sender: "user", text: userLabel });

        if (!matchedBtn) {
          // If step accepts free-text input (e.g., preferred contact day/time), save and advance!
          if ((currentStep as any).accept_free_text_next && rawText) {
            const freeKey = currentStep.save_as || "preferred_contact_time";
            contextData[freeKey] = rawText;
            nextStepId = (currentStep as any).accept_free_text_next;
          } else {
            const currentPromptText = interpolateTemplate(currentStep.text, merchant, contextData, def);
            const aiSide = rawText ? await answerSideQuestionWithAI(supabase, rawText, currentStep, merchant, def) : null;
            const repeatMsg = aiSide
              ? `${aiSide.answer}\n\nVoltando ao seu pedido:\n\n${currentPromptText}`
              : `Não entendi essa opção agora 😊 Vamos continuar da etapa atual:\n\n${currentPromptText}`;
            const promptObj = buildStepPrompt(currentStep, currentPromptText);

            transcript.push({
              id: crypto.randomUUID(),
              sender: "bot",
              text: repeatMsg,
              timestamp: nowIso,
              step_id: currentStep.id,
              prompt: promptObj,
            });
            newPersistedEntries.push({ sender: "bot", text: repeatMsg });
            outboundActions.push(promptToOutboundAction({ ...promptObj, text: repeatMsg }));

            if (session.conversation_id) {
              await persistProductionMessages(supabase, session.tenant_id, session.conversation_id, newPersistedEntries);
            }

            await supabase
              .from("journey_sessions")
              .update({ transcript, last_interaction_at: nowIso, updated_at: nowIso })
              .eq("id", session.id);

            return jsonResponse({
              ok: true,
              session_id: session.id,
              status: session.status,
              current_step: currentStep.id,
              current_step_label: currentStep.label,
              journey_version: def.version,
              messages: transcript,
              active_prompt: promptObj,
              outbound_actions: outboundActions,
              lead_snapshot: existingLead,
            });
          }
        } else {
          const saveKey = matchedBtn.save_as || currentStep.save_as;
          if (saveKey && matchedBtn.value !== undefined) {
            contextData[saveKey] = matchedBtn.value;
            if (["selected_product", "income_bracket", "has_credit_card", "document_received"].includes(saveKey)) {
              leadPatch[saveKey] = matchedBtn.value;
            }
          }

          // RN-02: LGPD Opt-in Audit Stamp + Protocol Generation
          if (currentStep.type === "lgpd_consent") {
            if (matchedBtn.id === "lgpd_accept") {
              const hash = await sha256Hex(`${def.lgpd_version}|${def.lgpd_text}`);
              const brtDate = new Date(nowIso).toLocaleString("pt-BR", {
                timeZone: "America/Sao_Paulo",
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              });
              const protoCode = `AFZ-${nowIso.slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
              contextData.lgpd_accepted = true;
              contextData.lgpd_accepted_at = nowIso;
              contextData.lgpd_accepted_at_fmt = brtDate;
              contextData.lgpd_version = def.lgpd_version;
              contextData.lgpd_text_hash = hash;
              contextData.protocol_number = protoCode;
              leadPatch.lgpd_accepted = true;
              leadPatch.lgpd_accepted_at = nowIso;
              leadPatch.lgpd_version = def.lgpd_version;
              leadPatch.lgpd_text_hash = hash;
              leadPatch.protocol_number = protoCode;
            } else {
              contextData.lgpd_accepted = false;
              leadPatch.lgpd_accepted = false;
              if (matchedBtn.next === "closing_lgpd_declined") {
                leadPatch.decision_status = "declined_lgpd";
              }
            }
          }

          nextStepId = matchedBtn.next;
        }
      }

      // ─── ADVANCE TO NEXT STEP (including auto-chaining api_call) ───
      let rawTargetStep = steps.find((s) => s.id === nextStepId) || null;
      let targetStep = rawTargetStep ? adaptStepForCardTypes(rawTargetStep, def, merchant) : null;
      let newSessionStatus = "active";
      let activePrompt: any = null;

      while (targetStep) {
        if ((targetStep as any).issue_temp_password && !contextData.temp_password) {
          contextData.temp_password = `AFZ#${Math.floor(1000 + Math.random() * 9000)}`;
          leadPatch.temp_password_issued = true;
        }

        const rendered = interpolateTemplate(targetStep.text, merchant, contextData, def);

        if (targetStep.type === "api_call") {
          if (!(targetStep as any).skip_lgpd_gate && (!contextData.lgpd_accepted || !contextData.lgpd_accepted_at)) {
            return jsonResponse(
              { ok: false, error: "RN-02: Consulta bloqueada sem opt-in LGPD aceito." },
              403
            );
          }

          transcript.push({
            id: crypto.randomUUID(),
            sender: "bot",
            text: rendered,
            timestamp: nowIso,
            step_id: targetStep.id,
          });
          newPersistedEntries.push({ sender: "bot", text: rendered });
          outboundActions.push({ type: "text", text: rendered });

          const decision: "approved" | "pre_approved" | "pending" | "denied" =
            contextData.mock_decision || "approved";
          const approvedLimit =
            decision === "approved" || decision === "pre_approved"
              ? Number(contextData.mock_limit || 1850)
              : null;

          contextData.decision_status = decision;
          contextData.approved_limit = approvedLimit;
          leadPatch.decision_status = decision;
          leadPatch.approved_limit = approvedLimit;

          const resultStepId =
            targetStep.transitions?.[decision] ||
            (decision === "pre_approved" ? "result_pre_approved" : "result_approved");
          rawTargetStep = steps.find((s) => s.id === resultStepId) || null;
          targetStep = rawTargetStep ? adaptStepForCardTypes(rawTargetStep, def, merchant) : null;
          continue;
        }

        if (targetStep.type === "terminal") {
          transcript.push({
            id: crypto.randomUUID(),
            sender: "bot",
            text: rendered,
            timestamp: nowIso,
            step_id: targetStep.id,
          });
          newPersistedEntries.push({ sender: "bot", text: rendered });
          outboundActions.push({ type: "text", text: rendered });

          if ((targetStep as any).handoff_on_enter) {
            newSessionStatus = "handoff";
            leadPatch.handoff_requested = true;
            leadPatch.decision_status = "handoff";
            if (session.conversation_id) {
              await createProductionHandoff(
                supabase,
                session.tenant_id,
                session.conversation_id,
                `Formalização 11b com Consultor Afinz (${merchant?.name || "Mercado"} · Protocolo ${contextData.protocol_number || "N/A"}).`,
                {
                  source: "journey_engine_11b",
                  mode: session.mode,
                  merchant_name: merchant?.name,
                  protocol_number: contextData.protocol_number || null,
                  cpf: contextData.cpf || null,
                  full_name: contextData.full_name || null,
                  approved_limit: contextData.approved_limit || contextData.mock_limit || null,
                }
              );
            }
          } else {
            newSessionStatus =
              targetStep.id === "closing_lgpd_declined" ? "declined_lgpd" : "completed";
            if ((targetStep as any).complete_status) {
              const rawSt = (targetStep as any).complete_status;
              const stVal =
                rawSt === "auto"
                  ? contextData.mock_decision === "pre_approved"
                    ? "pre_approved"
                    : "approved"
                  : rawSt;
              contextData.decision_status = stVal;
              leadPatch.decision_status = stVal;
              if (stVal === "approved" || stVal === "pre_approved") {
                const limitVal = Number(contextData.approved_limit || contextData.mock_limit || 1850);
                contextData.approved_limit = limitVal;
                leadPatch.approved_limit = limitVal;
              }
            }
          }
          leadPatch.last_step_reached = targetStep.id;
          activePrompt = null;
          break;
        }

        const promptObj = buildStepPrompt(targetStep, rendered);
        transcript.push({
          id: crypto.randomUUID(),
          sender: "bot",
          text: rendered,
          timestamp: nowIso,
          step_id: targetStep.id,
          prompt: promptObj,
        });
        newPersistedEntries.push({ sender: "bot", text: rendered });
        outboundActions.push(promptToOutboundAction(promptObj));
        leadPatch.last_step_reached = targetStep.id;
        activePrompt = promptObj;
        break;
      }

      if (session.conversation_id) {
        await persistProductionMessages(supabase, session.tenant_id, session.conversation_id, newPersistedEntries);
      }

      const finalStepId = targetStep?.id || session.current_step;

      await supabase
        .from("journey_sessions")
        .update({
          current_step: finalStepId,
          status: newSessionStatus,
          context_data: contextData,
          transcript,
          last_interaction_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", session.id);

      const { data: updatedLead } = await supabase
        .from("card_journey_leads")
        .update(leadPatch)
        .eq("session_id", session.id)
        .select("*")
        .single();

      return jsonResponse({
        ok: true,
        session_id: session.id,
        conversation_id: session.conversation_id,
        status: newSessionStatus,
        current_step: finalStepId,
        current_step_label: targetStep?.label || finalStepId,
        journey_version: def.version,
        messages: transcript,
        active_prompt: activePrompt,
        outbound_actions: outboundActions,
        lead_snapshot: updatedLead || existingLead,
      });
    }

    return jsonResponse({ ok: false, error: `Ação desconhecida: ${action}` }, 400);
  } catch (err: any) {
    console.error("journey-engine error:", err);
    return jsonResponse({ ok: false, error: err?.message || "Erro interno no journey-engine" }, 500);
  }
});
