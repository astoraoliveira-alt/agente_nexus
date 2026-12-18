import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

interface CanonicalInbound {
  provider: string;
  channelIdentifier: string;
  fromPhone: string;
  externalMessageId: string;
  inputType: "text" | "button" | "form";
  text?: string;
  buttonId?: string;
  formPayload?: Record<string, string>;
}

interface CanonicalOutboundAction {
  type: "text" | "buttons" | "flow";
  text: string;
  buttons?: Array<{ id: string; title: string }>;
  cta_label?: string | null;
}

// ─── Adapter 1: Meta Cloud API (Official WhatsApp Business Platform) ───
function parseMetaPayload(body: any): CanonicalInbound[] {
  const results: CanonicalInbound[] = [];
  const entries = Array.isArray(body?.entry) ? body.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      const phoneNumberId = String(value?.metadata?.phone_number_id || "");
      const messages = Array.isArray(value?.messages) ? value.messages : [];

      for (const msg of messages) {
        const fromPhone = String(msg?.from || "").replace(/\D/g, "");
        const externalMessageId = String(msg?.id || crypto.randomUUID());
        if (!fromPhone || !phoneNumberId) continue;

        if (msg.type === "text" && msg.text?.body) {
          results.push({
            provider: "meta",
            channelIdentifier: phoneNumberId,
            fromPhone,
            externalMessageId,
            inputType: "text",
            text: String(msg.text.body).trim(),
          });
        } else if (msg.type === "interactive") {
          const inter = msg.interactive || {};
          if (inter.type === "button_reply" && inter.button_reply) {
            results.push({
              provider: "meta",
              channelIdentifier: phoneNumberId,
              fromPhone,
              externalMessageId,
              inputType: "button",
              buttonId: String(inter.button_reply.id || ""),
              text: String(inter.button_reply.title || ""),
            });
          } else if (inter.type === "list_reply" && inter.list_reply) {
            results.push({
              provider: "meta",
              channelIdentifier: phoneNumberId,
              fromPhone,
              externalMessageId,
              inputType: "button",
              buttonId: String(inter.list_reply.id || ""),
              text: String(inter.list_reply.title || ""),
            });
          } else if (inter.type === "nfm_reply" && inter.nfm_reply?.response_json) {
            let parsedForm: Record<string, string> = {};
            try {
              parsedForm = JSON.parse(inter.nfm_reply.response_json);
            } catch {
              parsedForm = {};
            }
            results.push({
              provider: "meta",
              channelIdentifier: phoneNumberId,
              fromPhone,
              externalMessageId,
              inputType: "form",
              formPayload: parsedForm,
            });
          }
        }
      }
    }
  }
  return results;
}

// ─── Adapter 2: Generic Canonical BSP (Porteiro / 360dialog / Twilio / Blip / Sinch) ───
function parseCanonicalBspPayload(body: any, providerSlug: string): CanonicalInbound[] {
  if (!body?.fromPhone || !body?.channelIdentifier) return [];
  return [
    {
      provider: providerSlug || "custom_bsp",
      channelIdentifier: String(body.channelIdentifier),
      fromPhone: String(body.fromPhone).replace(/\D/g, ""),
      externalMessageId: String(body.externalMessageId || crypto.randomUUID()),
      inputType: body.inputType || "text",
      text: body.text ? String(body.text) : undefined,
      buttonId: body.buttonId ? String(body.buttonId) : undefined,
      formPayload: body.formPayload || undefined,
    },
  ];
}

// ─── Outbound Dispatcher for Meta Cloud API v21.0 ───
async function sendMetaOutbound(
  agent: any,
  toPhone: string,
  action: CanonicalOutboundAction
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const token = agent.meta_api_token;
  const phoneNumberId = agent.meta_phone_number_id;
  if (!token || !phoneNumberId) {
    return { ok: false, error: "meta_api_token ou meta_phone_number_id não configurado no agente" };
  }

  const endpoint = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
  let payload: Record<string, unknown>;

  const flowId = agent.integration_config?.meta_flow_id_registration || "";

  if (action.type === "flow" && flowId) {
    payload = {
      messaging_product: "whatsapp",
      to: toPhone,
      type: "interactive",
      interactive: {
        type: "flow",
        body: { text: action.text },
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_id: flowId,
            flow_cta: (action.cta_label || "Preencher dados").slice(0, 20),
            flow_action: "navigate",
            flow_action_payload: { screen: "CADASTRO" },
          },
        },
      },
    };
  } else if (action.type === "buttons" && action.buttons && action.buttons.length > 0) {
    payload = {
      messaging_product: "whatsapp",
      to: toPhone,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: action.text },
        action: {
          buttons: action.buttons.slice(0, 3).map((b) => ({
            type: "reply",
            reply: {
              id: b.id,
              title: b.title.slice(0, 20),
            },
          })),
        },
      },
    };
  } else {
    // Graceful text fallback (also used when WhatsApp Flow ID is not configured yet)
    const fallbackText =
      action.type === "flow"
        ? `${action.text}\n\n_(Envie seu Nome completo e CPF na mesma mensagem, ex: Maria da Silva, 123.456.789-00)_`
        : action.text;

    payload = {
      messaging_product: "whatsapp",
      to: toPhone,
      type: "text",
      text: { body: fallbackText },
    };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, error: errText };
  }
  return { ok: true, status: res.status };
}

function extractStoreSlug(text?: string): string | null {
  if (!text) return null;
  const match = text.match(/\[([A-Z0-9_-]{4,32})\]/i);
  return match ? match[1].toUpperCase() : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceKey);
  const url = new URL(req.url);

  // ─── GET: Meta Webhook Challenge Verification ───
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && token && challenge) {
      const { data: matchedAgent } = await supabase
        .from("agents")
        .select("id")
        .eq("meta_verify_token", token)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      if (matchedAgent) {
        return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
      }
      return new Response("Forbidden: invalid verify_token", { status: 403 });
    }
    return new Response("Davos Multi-Provider WhatsApp Gateway OK", { status: 200 });
  }

  // ─── POST: Inbound Webhook Processing ───
  try {
    const body = await req.json();
    const providerParam = url.searchParams.get("provider") || "";
    const dryRun = body?.dry_run === true;

    const inboundMessages: CanonicalInbound[] =
      body?.object === "whatsapp_business_account" || providerParam === "meta"
        ? parseMetaPayload(body)
        : parseCanonicalBspPayload(body, providerParam || "custom_bsp");

    if (inboundMessages.length === 0) {
      return new Response(JSON.stringify({ ok: true, ignored: true, reason: "no_user_messages" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const processed: any[] = [];

    for (const msg of inboundMessages) {
      // 1. Resolve owning agent by channelIdentifier (Meta phone_number_id OR custom BSP channel id)
      let { data: agent } = await supabase
        .from("agents")
        .select("*")
        .eq("meta_phone_number_id", msg.channelIdentifier)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();

      if (!agent) {
        const { data: byConfig } = await supabase
          .from("agents")
          .select("*")
          .eq("status", "active")
          .contains("integration_config", { provider_channel_id: msg.channelIdentifier })
          .limit(1)
          .maybeSingle();
        agent = byConfig;
      }

      // Fallback for dry_run smoke tests targeting a specific tenant_id
      if (!agent && dryRun && body?.tenant_id) {
        const { data: byTenant } = await supabase
          .from("agents")
          .select("*")
          .eq("tenant_id", body.tenant_id)
          .eq("status", "active")
          .contains("integration_config", { engine_mode: "journey_engine" })
          .limit(1)
          .maybeSingle();
        agent = byTenant;
      }

      if (!agent) {
        processed.push({ phone: msg.fromPhone, skipped: true, reason: "agent_not_found" });
        continue;
      }

      // 2. Strict Isolation Guard: Only route agents configured with engine_mode = 'journey_engine'
      // Edenred/Ticket (n8n_legacy) is NEVER touched by this gateway.
      if (agent.integration_config?.engine_mode !== "journey_engine") {
        processed.push({ phone: msg.fromPhone, skipped: true, reason: "not_journey_engine" });
        continue;
      }

      const tenantId = agent.tenant_id;
      const detectedSlug = extractStoreSlug(msg.text);

      // 3. Check if there is an active production session for this phone
      const { data: activeSession } = await supabase
        .from("journey_sessions")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("phone", msg.fromPhone)
        .eq("mode", "production")
        .eq("status", "active")
        .order("last_interaction_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const engineUrl = `${supabaseUrl}/functions/v1/journey-engine`;
      let enginePayload: Record<string, unknown>;

      if (!activeSession || detectedSlug) {
        const storeSlug = detectedSlug || agent.integration_config?.default_store_slug || "AFZ-BP-001";
        enginePayload = {
          action: "start",
          mode: "production",
          store_slug: storeSlug,
          phone: msg.fromPhone,
          agent_id: agent.id,
          initial_text: msg.text || undefined,
        };
      } else {
        enginePayload = {
          action: "input",
          session_id: activeSession.id,
          input_type: msg.inputType,
          text: msg.text,
          button_id: msg.buttonId,
          form_payload: msg.formPayload,
        };
      }

      const engineRes = await fetch(engineUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(enginePayload),
      });
      const engineData = await engineRes.json();

      // 4. Dispatch canonical outbound actions through the agent's provider adapter
      const actions: CanonicalOutboundAction[] = Array.isArray(engineData?.outbound_actions)
        ? engineData.outbound_actions
        : [];
      const dispatchResults: any[] = [];

      if (!dryRun && agent.whatsapp_provider === "meta") {
        for (const act of actions) {
          const sent = await sendMetaOutbound(agent, msg.fromPhone, act);
          dispatchResults.push(sent);
        }
      }

      processed.push({
        phone: msg.fromPhone,
        session_id: engineData?.session_id,
        conversation_id: engineData?.conversation_id,
        current_step: engineData?.current_step,
        status: engineData?.status,
        outbound_actions_count: actions.length,
        dry_run: dryRun,
        dispatch_results: dispatchResults,
      });
    }

    return new Response(JSON.stringify({ ok: true, processed }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("whatsapp-gateway error:", err);
    return new Response(JSON.stringify({ ok: false, error: err?.message || "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
