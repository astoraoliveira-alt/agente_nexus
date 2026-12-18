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
  transitions?: Record<string, string>;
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
    "lgpd.version": def.lgpd_version || "LGPD-V1",
    "lgpd.text": def.lgpd_text || "",
    "decision.limit_fmt": limitFmt,
  };

  return template.replace(/\{\{([^}]+)\}\}/g, (_, key) => {
    const k = String(key).trim();
    return vars[k] !== undefined ? vars[k] : "";
  });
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

    // ─── ACTION 1: CATALOG (Merchants, Stores & Active Journey Metadata) ───
    if (action === "catalog") {
      const requestedTenant = body.tenant_id || DAVOS_DEMO_TENANT_ID;

      // Try requested tenant first; fallback to Davos demo tenant if none configured yet
      let tenantId = requestedTenant;
      let { data: merchants } = await supabase
        .from("card_merchants")
        .select("id, tenant_id, name, code, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });

      if (!merchants || merchants.length === 0) {
        tenantId = DAVOS_DEMO_TENANT_ID;
        const fallback = await supabase
          .from("card_merchants")
          .select("id, tenant_id, name, code, partnership_tier, has_extra_benefit, extra_benefit_text, discount_rule")
          .eq("tenant_id", tenantId)
          .eq("is_active", true)
          .order("created_at", { ascending: true });
        merchants = fallback.data || [];
      }

      const { data: stores } = await supabase
        .from("card_stores")
        .select("id, merchant_id, name, qr_code_slug, whatsapp_number, whatsapp_prefill_text")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("created_at", { ascending: true });

      const { data: def } = await supabase
        .from("journey_definitions")
        .select("id, journey_key, version, name, lgpd_version, steps")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();

      return jsonResponse({
        ok: true,
        tenant_id: tenantId,
        merchants: merchants || [],
        stores: stores || [],
        journey: def
          ? {
              id: def.id,
              journey_key: def.journey_key,
              version: def.version,
              name: def.name,
              lgpd_version: def.lgpd_version,
              total_steps: Array.isArray(def.steps) ? def.steps.length : 0,
            }
          : null,
      });
    }

    // ─── ACTION 2: START SESSION (QR Code Scanned / Clicked) ───
    if (action === "start") {
      const storeSlug = String(body.store_slug || "").trim();
      const mode = body.mode === "production" ? "production" : "prototype";
      const phone = String(body.phone || "5511999998888").replace(/\D/g, "");
      const mockDecision = ["approved", "pending", "denied"].includes(body.mock_decision)
        ? body.mock_decision
        : "approved";
      const mockLimit = Number(body.mock_limit) > 0 ? Number(body.mock_limit) : 1850;

      if (!storeSlug) {
        return jsonResponse({ ok: false, error: "store_slug é obrigatório" }, 400);
      }

      const { data: store, error: storeErr } = await supabase
        .from("card_stores")
        .select("*, card_merchants(*)")
        .eq("qr_code_slug", storeSlug)
        .eq("is_active", true)
        .maybeSingle();

      if (storeErr || !store || !store.card_merchants) {
        return jsonResponse({ ok: false, error: "Loja / QR Code não encontrado" }, 404);
      }

      const merchant = store.card_merchants;
      const tenantId = store.tenant_id;

      const { data: def, error: defErr } = await supabase
        .from("journey_definitions")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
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

      const nowIso = new Date().toISOString();
      const contextData: Record<string, any> = {
        store_slug: store.qr_code_slug,
        store_name: store.name,
        merchant_name: merchant.name,
        has_extra_benefit: merchant.has_extra_benefit,
        mock_decision: mockDecision,
        mock_limit: mockLimit,
      };

      const welcomeText = interpolateTemplate(entryStep.text, merchant, contextData, def);
      const initialTranscript = [
        {
          id: crypto.randomUUID(),
          sender: "user",
          text: store.whatsapp_prefill_text,
          timestamp: nowIso,
          step_id: "qr_open",
        },
        {
          id: crypto.randomUUID(),
          sender: "bot",
          text: welcomeText,
          timestamp: nowIso,
          step_id: entryStep.id,
          prompt: buildStepPrompt(entryStep, welcomeText),
        },
      ];

      const { data: session, error: sessErr } = await supabase
        .from("journey_sessions")
        .insert({
          tenant_id: tenantId,
          journey_definition_id: def.id,
          merchant_id: merchant.id,
          store_id: store.id,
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

      const { data: lead, error: leadErr } = await supabase
        .from("card_journey_leads")
        .insert({
          tenant_id: tenantId,
          session_id: session.id,
          merchant_id: merchant.id,
          store_id: store.id,
          mode,
          phone,
          decision_status: "in_progress",
          last_step_reached: entryStep.id,
          metadata: {
            qr_code_slug: store.qr_code_slug,
            store_name: store.name,
            merchant_name: merchant.name,
            journey_version: def.version,
          },
        })
        .select("*")
        .single();

      if (leadErr) {
        console.error("Failed to insert card_journey_leads:", leadErr.message);
      }

      return jsonResponse({
        ok: true,
        session_id: session.id,
        status: session.status,
        current_step: entryStep.id,
        current_step_label: entryStep.label,
        journey_version: def.version,
        messages: initialTranscript,
        active_prompt: buildStepPrompt(entryStep, welcomeText),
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

      const def = session.journey_definitions;
      const merchant = session.card_merchants;
      const steps: JourneyStep[] = Array.isArray(def.steps) ? def.steps : [];
      const currentStep = steps.find((s) => s.id === session.current_step);
      const contextData: Record<string, any> = { ...(session.context_data || {}) };
      const transcript: any[] = Array.isArray(session.transcript) ? [...session.transcript] : [];
      const nowIso = new Date().toISOString();

      // Allow changing prototype mock decision mid-session (demo controls)
      if (session.mode === "prototype") {
        if (["approved", "pending", "denied"].includes(body.mock_decision)) {
          contextData.mock_decision = body.mock_decision;
        }
        if (Number(body.mock_limit) > 0) {
          contextData.mock_limit = Number(body.mock_limit);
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

      // If session already finished, inform politely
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
          lead_snapshot: existingLead || null,
        });
      }

      // ─── RN-08: Atendimento humano a qualquer momento ───
      const wantsHuman =
        inputType === "handoff" ||
        /\b(atendente|humano|falar com algu[eé]m|suporte|ajuda humana)\b/i.test(rawText);

      if (wantsHuman) {
        transcript.push({
          id: crypto.randomUUID(),
          sender: "user",
          text: rawText || "Falar com um atendente",
          timestamp: nowIso,
          step_id: session.current_step,
        });

        const handoffMsg =
          "Claro! 👤 Já estou chamando um atendente da nossa equipe para falar com você aqui mesmo neste WhatsApp. Só um instante!";
        transcript.push({
          id: crypto.randomUUID(),
          sender: "bot",
          text: handoffMsg,
          timestamp: nowIso,
          step_id: "handoff",
        });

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
          lead_snapshot: updatedLead || existingLead,
        });
      }

      if (!currentStep) {
        return jsonResponse({ ok: false, error: "Etapa atual inválida na definição" }, 500);
      }

      let nextStepId: string | null = null;
      const leadPatch: Record<string, any> = { updated_at: nowIso };
      let validationErrors: Record<string, string> | null = null;

      // ─── STEP TYPE: FORM (Nome Completo + CPF — RN-03) ───
      if (currentStep.type === "form") {
        if (inputType !== "form") {
          // RN-05: Resposta fora de ordem — repete a etapa atual sem reiniciar cadastro
          transcript.push({
            id: crypto.randomUUID(),
            sender: "user",
            text: rawText || "(mensagem recebida)",
            timestamp: nowIso,
            step_id: currentStep.id,
          });
          const reminderText =
            "Para seguirmos certinho, preciso que você clique no botão abaixo para preencher seu *Nome completo* e *CPF* (não perdemos nada do seu atendimento). 👇";
          const promptText = interpolateTemplate(currentStep.text, merchant, contextData, def);
          transcript.push({
            id: crypto.randomUUID(),
            sender: "bot",
            text: reminderText,
            timestamp: nowIso,
            step_id: currentStep.id,
            prompt: buildStepPrompt(currentStep, promptText),
          });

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
            active_prompt: buildStepPrompt(currentStep, promptText),
            lead_snapshot: existingLead,
          });
        }

        const errors: Record<string, string> = {};
        for (const field of currentStep.fields || []) {
          const val = String(formPayload[field.key] || "").trim();
          for (const validator of field.validators || []) {
            if (validator === "full_name" && !isValidFullName(val)) {
              errors[field.key] = "Informe seu nome e sobrenome completos.";
            }
            if (validator === "cpf" && !isValidCPF(val)) {
              errors[field.key] = "Informe um CPF válido com 11 dígitos.";
            }
          }
        }

        if (Object.keys(errors).length > 0) {
          validationErrors = errors;
          return jsonResponse({
            ok: false,
            validation_errors: validationErrors,
            session_id: session.id,
            status: session.status,
            current_step: currentStep.id,
            current_step_label: currentStep.label,
            journey_version: def.version,
            messages: transcript,
            active_prompt: buildStepPrompt(
              currentStep,
              interpolateTemplate(currentStep.text, merchant, contextData, def)
            ),
            lead_snapshot: existingLead,
          });
        }

        const cleanName = String(formPayload.full_name || "").trim().replace(/\s+/g, " ");
        const cleanCpf = String(formPayload.cpf || "").replace(/\D/g, "");
        contextData.full_name = cleanName;
        contextData.cpf = cleanCpf;
        leadPatch.full_name = cleanName;
        leadPatch.cpf = cleanCpf;

        transcript.push({
          id: crypto.randomUUID(),
          sender: "user",
          text: `📋 Cadastro enviado:\n• Nome: ${cleanName}\n• CPF: ${maskCPF(cleanCpf)}`,
          timestamp: nowIso,
          step_id: currentStep.id,
        });

        nextStepId = currentStep.next || null;
      }

      // ─── STEP TYPE: BUTTONS or LGPD_CONSENT ───
      else if (currentStep.type === "buttons" || currentStep.type === "lgpd_consent") {
        const matchedBtn = (currentStep.buttons || []).find(
          (b) =>
            (buttonId && b.id === buttonId) ||
            (rawText && b.title.toLowerCase() === rawText.toLowerCase())
        );

        transcript.push({
          id: crypto.randomUUID(),
          sender: "user",
          text: matchedBtn ? matchedBtn.title : rawText || buttonId || "(resposta)",
          timestamp: nowIso,
          step_id: currentStep.id,
        });

        if (!matchedBtn) {
          // RN-05: Resposta fora de ordem — repete a pergunta atual sem perder o estado
          const currentPromptText = interpolateTemplate(currentStep.text, merchant, contextData, def);
          const repeatMsg = `Não entendi essa opção agora 😊 Vamos continuar da etapa atual:\n\n${currentPromptText}`;
          transcript.push({
            id: crypto.randomUUID(),
            sender: "bot",
            text: repeatMsg,
            timestamp: nowIso,
            step_id: currentStep.id,
            prompt: buildStepPrompt(currentStep, currentPromptText),
          });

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
            active_prompt: buildStepPrompt(currentStep, currentPromptText),
            lead_snapshot: existingLead,
          });
        }

        // Save button value if configured
        const saveKey = matchedBtn.save_as || currentStep.save_as;
        if (saveKey && matchedBtn.value !== undefined) {
          contextData[saveKey] = matchedBtn.value;
          leadPatch[saveKey] = matchedBtn.value;
        }

        // RN-02: LGPD Opt-in Audit Stamp
        if (currentStep.type === "lgpd_consent") {
          if (matchedBtn.id === "lgpd_accept") {
            const hash = await sha256Hex(`${def.lgpd_version}|${def.lgpd_text}`);
            contextData.lgpd_accepted = true;
            contextData.lgpd_accepted_at = nowIso;
            contextData.lgpd_version = def.lgpd_version;
            contextData.lgpd_text_hash = hash;
            leadPatch.lgpd_accepted = true;
            leadPatch.lgpd_accepted_at = nowIso;
            leadPatch.lgpd_version = def.lgpd_version;
            leadPatch.lgpd_text_hash = hash;
          } else {
            contextData.lgpd_accepted = false;
            leadPatch.lgpd_accepted = false;
            leadPatch.decision_status = "declined_lgpd";
          }
        }

        nextStepId = matchedBtn.next;
      }

      // ─── ADVANCE TO NEXT STEP (including auto-chaining api_call) ───
      let targetStep = steps.find((s) => s.id === nextStepId) || null;
      let newSessionStatus = "active";
      let activePrompt: any = null;

      while (targetStep) {
        const rendered = interpolateTemplate(targetStep.text, merchant, contextData, def);

        if (targetStep.type === "api_call") {
          // RN-02 Hard Guard: NEVER run credit analysis without accepted LGPD opt-in
          if (!contextData.lgpd_accepted || !contextData.lgpd_accepted_at) {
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

          // Prototype uses simulated decision; production will call promoter API adapter
          const decision: "approved" | "pending" | "denied" =
            contextData.mock_decision || "approved";
          const approvedLimit = decision === "approved" ? Number(contextData.mock_limit || 1850) : null;

          contextData.decision_status = decision;
          contextData.approved_limit = approvedLimit;
          leadPatch.decision_status = decision;
          leadPatch.approved_limit = approvedLimit;

          const resultStepId = targetStep.transitions?.[decision] || "result_pending";
          targetStep = steps.find((s) => s.id === resultStepId) || null;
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
          newSessionStatus =
            targetStep.id === "closing_lgpd_declined" ? "declined_lgpd" : "completed";
          leadPatch.last_step_reached = targetStep.id;
          activePrompt = null;
          break;
        }

        // Interactive step (buttons, form, lgpd_consent)
        const promptObj = buildStepPrompt(targetStep, rendered);
        transcript.push({
          id: crypto.randomUUID(),
          sender: "bot",
          text: rendered,
          timestamp: nowIso,
          step_id: targetStep.id,
          prompt: promptObj,
        });
        leadPatch.last_step_reached = targetStep.id;
        activePrompt = promptObj;
        break;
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
        status: newSessionStatus,
        current_step: finalStepId,
        current_step_label: targetStep?.label || finalStepId,
        journey_version: def.version,
        messages: transcript,
        active_prompt: activePrompt,
        lead_snapshot: updatedLead || existingLead,
      });
    }

    return jsonResponse({ ok: false, error: `Ação desconhecida: ${action}` }, 400);
  } catch (err: any) {
    console.error("journey-engine error:", err);
    return jsonResponse({ ok: false, error: err?.message || "Erro interno no journey-engine" }, 500);
  }
});
