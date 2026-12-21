import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/contexts/AppContext';
import {
  Save,
  Plus,
  Trash2,
  ShieldCheck,
  Loader2,
  Sliders,
  CheckCircle2,
  ClipboardList,
  MousePointerClick,
  GitBranch,
  Bot,
  Eye,
  EyeOff,
  Upload,
  FileText,
} from 'lucide-react';
import mammoth from 'mammoth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';

interface EditableButton {
  id: string;
  title: string;
  value?: unknown;
  save_as?: string;
  next: string;
}

interface EditableField {
  key: string;
  label: string;
  placeholder?: string;
  validators?: string[];
}

interface EditableStep {
  id: string;
  label: string;
  type: 'message' | 'buttons' | 'form' | 'lgpd_consent' | 'api_call' | 'terminal';
  text: string;
  cta_label?: string;
  save_as?: string;
  buttons?: EditableButton[];
  fields?: EditableField[];
  next?: string;
  pre_approved_next?: string;
  transitions?: Record<string, string>;
}

interface JourneyAIConfig {
  enabled?: boolean;
  routing_strategy?: 'auto' | 'openai' | 'gemini';
  openai_api_key?: string;
  openai_model?: string;
  gemini_api_key?: string;
  gemini_model?: string;
  knowledge_base?: string;
}

interface JourneyDefinitionRow {
  id: string;
  tenant_id: string;
  journey_key: string;
  version: number;
  name: string;
  entry_step: string;
  lgpd_version: string;
  lgpd_text: string;
  card_types?: string[];
  steps: EditableStep[];
  ai_config?: JourneyAIConfig;
}

const LEAD_SAVE_FIELDS = [
  { value: '', label: 'Não salvar em campo específico' },
  { value: 'selected_product', label: 'Cartão escolhido (selected_product)' },
  { value: 'income_bracket', label: 'Faixa de renda (income_bracket)' },
  { value: 'has_credit_card', label: 'Já possui cartão (has_credit_card)' },
];

const FIELD_VALIDATORS = [
  { value: '', label: 'Texto livre (sem validação especial)' },
  { value: 'full_name', label: 'Nome e sobrenome obrigatórios' },
  { value: 'cpf', label: 'CPF válido (11 dígitos)' },
];

export function CardJourneyConfigEditor() {
  const { currentTenant } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creatingJourney, setCreatingJourney] = useState(false);
  const [allDefs, setAllDefs] = useState<JourneyDefinitionRow[]>([]);
  const [def, setDef] = useState<JourneyDefinitionRow | null>(null);
  const [journeyName, setJourneyName] = useState('');
  const [lgpdVersion, setLgpdVersion] = useState('');
  const [lgpdText, setLgpdText] = useState('');
  const [cardTypes, setCardTypes] = useState<string[]>(['open_credit']);
  const [steps, setSteps] = useState<EditableStep[]>([]);
  const [selectedStepIdx, setSelectedStepIdx] = useState(0);

  // AI FAQ Config state
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiRouting, setAiRouting] = useState<'auto' | 'openai' | 'gemini'>('auto');
  const [openaiKey, setOpenaiKey] = useState('');
  const [openaiModel, setOpenaiModel] = useState('gpt-4o-mini');
  const [geminiKey, setGeminiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-2.0-flash');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [showOpenaiKey, setShowOpenaiKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);

  // Uploaded FAQ / Context documents (public.agent_knowledge)
  const [knowledgeDocs, setKnowledgeDocs] = useState<Array<{ id: string; name: string; file_type?: string; file_size?: number; created_at: string }>>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const selectDefinition = (row: JourneyDefinitionRow) => {
    setDef(row);
    setJourneyName(row.name || '');
    setLgpdVersion(row.lgpd_version || '');
    setLgpdText(row.lgpd_text || '');
    const loadedTypes = Array.isArray(row.card_types) && row.card_types.length > 0 ? row.card_types : ['open_credit'];
    setCardTypes(loadedTypes);
    setSteps(Array.isArray(row.steps) ? row.steps : []);
    setSelectedStepIdx(0);
    const cfg = row.ai_config || {};
    setAiEnabled(cfg.enabled !== false);
    setAiRouting(cfg.routing_strategy || 'auto');
    setOpenaiKey(cfg.openai_api_key || '');
    setOpenaiModel(cfg.openai_model || 'gpt-4o-mini');
    setGeminiKey(cfg.gemini_api_key || '');
    setGeminiModel(cfg.gemini_model || 'gemini-2.0-flash');
    setKnowledgeBase(cfg.knowledge_base || '');
  };

  const loadDefinition = async (keepId?: string) => {
    if (!currentTenant?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('journey_definitions')
        .select('*')
        .eq('tenant_id', currentTenant.id)
        .eq('is_active', true)
        .order('created_at', { ascending: true });

      if (error) throw error;
      const rows = (data as unknown as JourneyDefinitionRow[]) || [];
      setAllDefs(rows);
      if (rows.length > 0) {
        const chosen = (keepId && rows.find((r) => r.id === keepId)) || rows[0];
        selectDefinition(chosen);
      }

      const { data: docs } = await supabase
        .from('agent_knowledge')
        .select('id, name, file_type, file_size, created_at')
        .eq('tenant_id', currentTenant.id)
        .order('created_at', { ascending: false });
      setKnowledgeDocs((docs as any[]) || []);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar configuração da jornada.');
    } finally {
      setLoading(false);
    }
  };

  const toggleCardType = (typeKey: 'open_credit' | 'private_label') => {
    setCardTypes((prev) => {
      if (prev.includes(typeKey)) {
        if (prev.length <= 1) {
          toast.error('A jornada precisa oferecer pelo menos 1 tipo de cartão.');
          return prev;
        }
        return prev.filter((t) => t !== typeKey);
      }
      return [...prev, typeKey];
    });
  };

  const handleCreateNewJourney = async () => {
    if (!currentTenant?.id || !def) return;
    const nextNumber = allDefs.length + 1;
    const newName = window.prompt(
      'Nome da nova jornada (ex.: Jornada 2 — Oferta Direta Clube):',
      `Jornada ${nextNumber} — Novo Formato`
    );
    if (!newName || !newName.trim()) return;

    setCreatingJourney(true);
    try {
      const newKey = `retail_card_journey_${nextNumber}_${Date.now().toString().slice(-4)}`;
      const { data: created, error } = await supabase
        .from('journey_definitions')
        .insert({
          tenant_id: currentTenant.id,
          journey_key: newKey,
          version: 1,
          name: newName.trim(),
          is_active: true,
          entry_step: def.entry_step || 'welcome',
          lgpd_version: lgpdVersion.trim() || def.lgpd_version,
          lgpd_text: lgpdText.trim() || def.lgpd_text,
          card_types: cardTypes,
          steps,
          ai_config: {
            enabled: aiEnabled,
            routing_strategy: aiRouting,
            openai_api_key: openaiKey.trim(),
            openai_model: openaiModel.trim() || 'gpt-4o-mini',
            gemini_api_key: geminiKey.trim(),
            gemini_model: geminiModel.trim() || 'gemini-2.0-flash',
            knowledge_base: knowledgeBase.trim(),
          },
        })
        .select('*')
        .single();

      if (error) throw error;
      toast.success(`"${newName.trim()}" criada! Agora você pode personalizar as etapas e simular no Protótipo.`);
      await loadDefinition(created?.id);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao criar nova jornada.');
    } finally {
      setCreatingJourney(false);
    }
  };

  useEffect(() => {
    loadDefinition();
  }, [currentTenant?.id]);

  const activeStep = steps[selectedStepIdx] || null;

  const updateStepField = (idx: number, patch: Partial<EditableStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const handleChangeStepType = (idx: number, newType: EditableStep['type']) => {
    const current = steps[idx];
    const fallbackNext = steps[Math.min(idx + 1, steps.length - 1)]?.id || current.id;
    const patch: Partial<EditableStep> = { type: newType };

    if ((newType === 'buttons' || newType === 'lgpd_consent') && (!current.buttons || current.buttons.length === 0)) {
      patch.buttons =
        newType === 'lgpd_consent'
          ? [
              { id: 'lgpd_accept', title: 'Aceito e autorizo', next: fallbackNext },
              { id: 'lgpd_decline', title: 'Não autorizo', next: 'closing_lgpd_declined' },
            ]
          : [{ id: `btn_${Date.now()}`, title: 'Continuar', next: fallbackNext }];
    }

    if (newType === 'form') {
      if (!current.cta_label) patch.cta_label = 'Preencher formulário';
      if (!current.next) patch.next = fallbackNext;
      if (!current.fields || current.fields.length === 0) {
        patch.fields = [
          { key: 'full_name', label: 'Nome completo', placeholder: 'Ex: Maria da Silva', validators: ['full_name'] },
        ];
      }
    }

    if (newType === 'api_call' && !current.transitions) {
      patch.transitions = {
        approved: 'result_approved',
        pending: 'result_pending',
        denied: 'result_denied',
      };
    }

    updateStepField(idx, patch);
  };

  // ─── Buttons CRUD ───
  const addButton = (stepIdx: number) => {
    const current = steps[stepIdx];
    const existing = current.buttons || [];
    const defaultNext = steps[Math.min(stepIdx + 1, steps.length - 1)]?.id || current.id;
    updateStepField(stepIdx, {
      buttons: [
        ...existing,
        {
          id: `btn_${Date.now()}`,
          title: `Opção ${existing.length + 1}`,
          next: defaultNext,
        },
      ],
    });
  };

  const updateButton = (stepIdx: number, btnIdx: number, patch: Partial<EditableButton>) => {
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIdx) return s;
        const btns = [...(s.buttons || [])];
        btns[btnIdx] = { ...btns[btnIdx], ...patch };
        return { ...s, buttons: btns };
      })
    );
  };

  const removeButton = (stepIdx: number, btnIdx: number) => {
    const current = steps[stepIdx];
    const btns = (current.buttons || []).filter((_, i) => i !== btnIdx);
    updateStepField(stepIdx, { buttons: btns });
  };

  // ─── Form Fields CRUD ───
  const addFormField = (stepIdx: number) => {
    const current = steps[stepIdx];
    const existing = current.fields || [];
    updateStepField(stepIdx, {
      fields: [
        ...existing,
        {
          key: `campo_${existing.length + 1}`,
          label: `Novo Campo ${existing.length + 1}`,
          placeholder: 'Digite aqui...',
          validators: [],
        },
      ],
    });
  };

  const updateFormField = (stepIdx: number, fieldIdx: number, patch: Partial<EditableField>) => {
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== stepIdx) return s;
        const fields = [...(s.fields || [])];
        fields[fieldIdx] = { ...fields[fieldIdx], ...patch };
        return { ...s, fields };
      })
    );
  };

  const removeFormField = (stepIdx: number, fieldIdx: number) => {
    const current = steps[stepIdx];
    const fields = (current.fields || []).filter((_, i) => i !== fieldIdx);
    updateStepField(stepIdx, { fields });
  };

  // ─── API Transitions ───
  const updateTransition = (stepIdx: number, outcomeKey: string, targetStepId: string) => {
    const current = steps[stepIdx];
    updateStepField(stepIdx, {
      transitions: {
        ...(current.transitions || {}),
        [outcomeKey]: targetStepId,
      },
    });
  };

  const addStep = () => {
    const newId = `etapa_custom_${steps.length + 1}`;
    const newStep: EditableStep = {
      id: newId,
      label: `Nova Etapa ${steps.length + 1}`,
      type: 'buttons',
      text: 'Escreva aqui a mensagem exibida ao cliente nesta etapa.',
      buttons: [{ id: `btn_${Date.now()}`, title: 'Continuar', next: steps[0]?.id || newId }],
    };
    setSteps((prev) => [...prev, newStep]);
    setSelectedStepIdx(steps.length);
  };

  const removeStep = (idx: number) => {
    if (steps.length <= 2) {
      toast.error('A jornada precisa ter pelo menos 2 etapas.');
      return;
    }
    setSteps((prev) => prev.filter((_, i) => i !== idx));
    setSelectedStepIdx((prev) => Math.max(0, prev - 1));
  };

  const handleUploadFaqFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentTenant?.id) return;

    setUploadingDoc(true);
    try {
      let extractedText = '';
      const lower = file.name.toLowerCase();

      if (lower.endsWith('.docx')) {
        const buf = await file.arrayBuffer();
        const res = await mammoth.extractRawText({ arrayBuffer: buf });
        extractedText = res.value || '';
      } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.csv') || lower.endsWith('.json')) {
        extractedText = await file.text();
      } else if (lower.endsWith('.pdf')) {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
        const buf = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
        const pages: string[] = [];
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          pages.push(content.items.map((it: any) => it.str || '').join(' '));
        }
        extractedText = pages.join('\n');
      } else {
        toast.error('Formato não suportado. Use .pdf, .docx, .txt ou .md.');
        return;
      }

      if (!extractedText.trim()) {
        toast.error('Não foi possível extrair texto deste arquivo.');
        return;
      }

      const { data: ag } = await supabase
        .from('agents')
        .select('id')
        .eq('tenant_id', currentTenant.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();

      const { data: inserted, error } = await supabase
        .from('agent_knowledge')
        .insert({
          tenant_id: currentTenant.id,
          agent_id: ag?.id || null,
          name: file.name,
          content: extractedText.trim(),
          file_type: file.type || lower.split('.').pop(),
          file_size: file.size,
        })
        .select('id, name, file_type, file_size, created_at')
        .single();

      if (error) throw error;
      if (inserted) {
        setKnowledgeDocs((prev) => [inserted as any, ...prev]);
      }
      toast.success(`Arquivo "${file.name}" anexado à base de conhecimento da IA!`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao processar arquivo de FAQ.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteFaqDoc = async (docId: string) => {
    const { error } = await supabase.from('agent_knowledge').delete().eq('id', docId);
    if (error) {
      toast.error('Erro ao remover documento.');
      return;
    }
    setKnowledgeDocs((prev) => prev.filter((d) => d.id !== docId));
    toast.success('Documento removido da base da IA.');
  };

  const handleSave = async () => {
    if (!def) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('journey_definitions')
        .update({
          name: journeyName.trim() || def.name,
          lgpd_version: lgpdVersion.trim() || def.lgpd_version,
          lgpd_text: lgpdText.trim() || def.lgpd_text,
          card_types: cardTypes,
          steps,
          ai_config: {
            enabled: aiEnabled,
            routing_strategy: aiRouting,
            openai_api_key: openaiKey.trim(),
            openai_model: openaiModel.trim() || 'gpt-4o-mini',
            gemini_api_key: geminiKey.trim(),
            gemini_model: geminiModel.trim() || 'gemini-2.0-flash',
            knowledge_base: knowledgeBase.trim(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', def.id);

      if (error) throw error;
      setAllDefs((prev) =>
        prev.map((d) =>
          d.id === def.id ? { ...d, name: journeyName.trim() || def.name, card_types: cardTypes, steps } : d
        )
      );
      toast.success('Jornada atualizada! As mudanças já valem imediatamente na Simulação e no WhatsApp.');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar configuração da jornada.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center text-sm text-slate-500 gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#00B5B8]" />
        Carregando etapas da jornada...
      </div>
    );
  }

  if (!def) {
    return (
      <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-xs text-slate-500">
        Nenhuma jornada configurada para esta empresa.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#00B5B8]" />
            Editor de Etapas, Botões e Formulários da Jornada
          </h2>
          <p className="text-xs text-slate-500">
            Configure textos, botões de escolha, campos de formulário, desvios e o termo LGPD em tempo real — sem deploy.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCreateNewJourney}
            disabled={creatingJourney}
            className="gap-1.5 text-xs border-[#044A52]/40 text-[#044A52]"
          >
            {creatingJourney ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Nova Jornada
          </Button>
          <Button variant="outline" size="sm" onClick={addStep} className="gap-1.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            Adicionar Etapa
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving}
            className="bg-[#00B5B8] hover:bg-[#009b9e] text-white font-semibold gap-1.5 text-xs"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar Alterações
          </Button>
        </div>
      </div>

      {/* Seletor Multi-Jornada (Jornada 1, Jornada 2, ...) + Tipos de Cartão */}
      <div className="bg-white border border-[#00B5B8]/40 rounded-xl p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-[#044A52]">Jornada Selecionada ({allDefs.length} configuradas)</Label>
            <select
              value={def.id}
              onChange={(e) => {
                const found = allDefs.find((d) => d.id === e.target.value);
                if (found) selectDefinition(found);
              }}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-semibold"
            >
              {allDefs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({Array.isArray(d.steps) ? d.steps.length : 0} etapas)
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold text-[#044A52]">Nome de Exibição desta Jornada</Label>
            <Input
              value={journeyName}
              onChange={(e) => setJourneyName(e.target.value)}
              placeholder="Ex: Jornada 1 — Cartão no Caixa"
              className="h-9 text-xs"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-[#044A52]">Tipos de Cartão Oferecidos nesta Jornada</p>
            <p className="text-[11px] text-slate-500">
              Por padrão apenas Cartão de Crédito. Se apenas 1 tipo estiver marcado, a jornada pula a pergunta de escolha do produto.
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={cardTypes.includes('open_credit')}
                onChange={() => toggleCardType('open_credit')}
                className="accent-[#00B5B8] h-4 w-4"
              />
              Cartão de Crédito
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={cardTypes.includes('private_label')}
                onChange={() => toggleCardType('private_label')}
                className="accent-[#00B5B8] h-4 w-4"
              />
              Cartão da Loja (Private Label)
            </label>
          </div>
        </div>
      </div>

      {/* Termo LGPD */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#044A52] flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Consentimento LGPD (Texto e Versão Auditada)
          </h3>
          <Badge variant="outline" className="text-[10px]">
            {steps.length} etapas ativas
          </Badge>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Versão do Termo</Label>
            <Input
              value={lgpdVersion}
              onChange={(e) => setLgpdVersion(e.target.value)}
              className="h-9 text-xs font-mono"
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <Label className="text-xs">Texto exibido ao cliente para autorização</Label>
            <Textarea
              value={lgpdText}
              onChange={(e) => setLgpdText(e.target.value)}
              rows={2}
              className="text-xs"
            />
          </div>
        </div>
      </div>

      {/* IA para Dúvidas Fora de Etapa (OpenAI + Gemini + FAQ) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#044A52] flex items-center gap-1.5">
              <Bot className="h-4 w-4 text-[#00B5B8]" />
              IA para Dúvidas Fora de Etapa (FAQ Inteligente)
            </h3>
            <p className="text-[11px] text-slate-500">
              Quando o cliente faz uma pergunta livre, a IA responde usando a base abaixo e reexibe os botões da etapa atual sem perder o cadastro.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
              className="accent-[#00B5B8] h-4 w-4"
            />
            Ativar IA para dúvidas
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Estratégia de Roteamento</Label>
            <select
              value={aiRouting}
              onChange={(e) => setAiRouting(e.target.value as 'auto' | 'openai' | 'gemini')}
              className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs"
            >
              <option value="auto">Automático (escolhe a melhor IA por pergunta)</option>
              <option value="openai">Preferir OpenAI (fallback Gemini)</option>
              <option value="gemini">Preferir Gemini (fallback OpenAI)</option>
            </select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">API Key OpenAI (GPT)</Label>
            <div className="relative">
              <Input
                type={showOpenaiKey ? 'text' : 'password'}
                value={openaiKey}
                onChange={(e) => setOpenaiKey(e.target.value)}
                placeholder="sk-..."
                className="h-9 text-xs font-mono pr-8"
              />
              <button
                type="button"
                onClick={() => setShowOpenaiKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showOpenaiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <Input
              value={openaiModel}
              onChange={(e) => setOpenaiModel(e.target.value)}
              placeholder="gpt-4o-mini"
              className="h-7 text-[11px] font-mono text-slate-500"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">API Key Google Gemini</Label>
            <div className="relative">
              <Input
                type={showGeminiKey ? 'text' : 'password'}
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza..."
                className="h-9 text-xs font-mono pr-8"
              />
              <button
                type="button"
                onClick={() => setShowGeminiKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showGeminiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <Input
              value={geminiModel}
              onChange={(e) => setGeminiModel(e.target.value)}
              placeholder="gemini-2.0-flash"
              className="h-7 text-[11px] font-mono text-slate-500"
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Base de Conhecimento / Dúvidas Frequentes (FAQ)</Label>
          <Textarea
            value={knowledgeBase}
            onChange={(e) => setKnowledgeBase(e.target.value)}
            rows={4}
            placeholder="Informe regras de anuidade, prazos, onde usar o cartão, dúvidas de segurança..."
            className="text-xs leading-relaxed"
          />
        </div>

        {/* Upload de Arquivos de Contexto / FAQ (PDF, DOCX, TXT, MD) */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <Label className="text-xs font-bold text-[#044A52] flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-[#00B5B8]" />
                Arquivos de Contexto / FAQ do Cliente ({knowledgeDocs.length})
              </Label>
              <p className="text-[11px] text-slate-500">
                Anexe documentos <strong>.pdf, .docx, .txt ou .md</strong> (ex.: manual do cartão, FAQ oficial da Afinz) para a IA usar automaticamente nas respostas.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#00B5B8]/60 bg-[#00B5B8]/10 hover:bg-[#00B5B8]/20 text-[#044A52] text-xs font-semibold cursor-pointer transition-colors">
              {uploadingDoc ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              {uploadingDoc ? 'Processando...' : 'Anexar Arquivo FAQ'}
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.csv"
                onChange={handleUploadFaqFile}
                disabled={uploadingDoc}
                className="hidden"
              />
            </label>
          </div>

          {knowledgeDocs.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {knowledgeDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 text-[#00B5B8] shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{doc.name}</p>
                      <p className="text-[10px] text-slate-400">
                        {doc.file_size ? `${Math.max(1, Math.round(doc.file_size / 1024))} KB` : 'Documento ativo'}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDeleteFaqDoc(doc.id)}
                    className="h-7 w-7 text-rose-500 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                    title="Remover arquivo"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Editor Master-Detail de Etapas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-3 shadow-xs space-y-1 max-h-[680px] overflow-y-auto">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 pb-1">
            Etapas da Jornada ({steps.length})
          </p>
          {steps.map((step, idx) => (
            <button
              key={step.id}
              type="button"
              onClick={() => setSelectedStepIdx(idx)}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 ${
                idx === selectedStepIdx
                  ? 'bg-[#044A52] text-white font-semibold'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <span className="truncate">
                {idx + 1}. {step.label}
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                  idx === selectedStepIdx ? 'bg-white/20 text-[#D4ED00]' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {step.type === 'buttons'
                  ? 'Botões'
                  : step.type === 'form'
                  ? 'Formulário'
                  : step.type === 'lgpd_consent'
                  ? 'LGPD'
                  : step.type === 'api_call'
                  ? 'Análise'
                  : 'Final'}
              </span>
            </button>
          ))}
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          {activeStep ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">{activeStep.label}</h3>
                  <p className="text-[11px] text-slate-400 font-mono">Identificador: {activeStep.id}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeStep(selectedStepIdx)}
                  className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 text-xs gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remover etapa
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Nome da Etapa</Label>
                  <Input
                    value={activeStep.label}
                    onChange={(e) => updateStepField(selectedStepIdx, { label: e.target.value })}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Tipo de Interação</Label>
                  <select
                    value={activeStep.type}
                    onChange={(e) =>
                      handleChangeStepType(selectedStepIdx, e.target.value as EditableStep['type'])
                    }
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                  >
                    <option value="buttons">Botões de Escolha</option>
                    <option value="form">Formulário (Campos Estruturados)</option>
                    <option value="lgpd_consent">Consentimento LGPD</option>
                    <option value="api_call">Consulta / Análise de Crédito</option>
                    <option value="terminal">Mensagem Final (Encerramento)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Mensagem enviada no WhatsApp</Label>
                <Textarea
                  value={activeStep.text}
                  onChange={(e) => updateStepField(selectedStepIdx, { text: e.target.value })}
                  rows={4}
                  className="text-xs leading-relaxed"
                />
                <p className="text-[10px] text-slate-400">
                  Variáveis disponíveis: <code>{'{{merchant.name}}'}</code>, <code>{'{{merchant.discount_rule}}'}</code>,{' '}
                  <code>{'{{merchant.extra_benefit_block}}'}</code>, <code>{'{{lead.first_name}}'}</code>,{' '}
                  <code>{'{{lead.product_label}}'}</code>
                </p>
              </div>

              {/* ─── CONFIGURAÇÃO: BOTÕES DE ESCOLHA / LGPD ─── */}
              {(activeStep.type === 'buttons' || activeStep.type === 'lgpd_consent') && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <Label className="text-xs font-bold flex items-center gap-1.5 text-[#044A52]">
                        <MousePointerClick className="h-3.5 w-3.5 text-[#00B5B8]" />
                        Botões e Ações ({(activeStep.buttons || []).length})
                      </Label>
                      <p className="text-[11px] text-slate-400">
                        No WhatsApp oficial, recomenda-se até 3 botões por mensagem.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => addButton(selectedStepIdx)}
                      className="h-7 text-[11px] gap-1 border-[#00B5B8]/50 text-[#044A52]"
                    >
                      <Plus className="h-3 w-3" />
                      Adicionar Botão
                    </Button>
                  </div>

                  {/* Campo global opcional onde salvar a escolha */}
                  {activeStep.type === 'buttons' && (
                    <div className="space-y-1">
                      <Label className="text-[11px] text-slate-600">
                        Salvar escolha do cliente no cadastro do lead (opcional)
                      </Label>
                      <select
                        value={activeStep.save_as || ''}
                        onChange={(e) =>
                          updateStepField(selectedStepIdx, { save_as: e.target.value || undefined })
                        }
                        className="w-full h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                      >
                        {LEAD_SAVE_FIELDS.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="space-y-2">
                    {(activeStep.buttons || []).map((btn, bIdx) => (
                      <div
                        key={btn.id}
                        className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-5">
                            <Label className="text-[10px] text-slate-500">Texto do botão</Label>
                            <Input
                              value={btn.title}
                              onChange={(e) => updateButton(selectedStepIdx, bIdx, { title: e.target.value })}
                              placeholder="Ex: Sim, quero começar"
                              className="h-8 text-xs bg-white"
                            />
                          </div>
                          <div className="sm:col-span-6">
                            <Label className="text-[10px] text-slate-500">Ao clicar, ir para etapa</Label>
                            <select
                              value={btn.next}
                              onChange={(e) => updateButton(selectedStepIdx, bIdx, { next: e.target.value })}
                              className="w-full h-8 rounded-md border border-input bg-white px-2 text-xs"
                            >
                              {steps.map((sOpt) => (
                                <option key={sOpt.id} value={sOpt.id}>
                                  {sOpt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-1 flex justify-end pt-3">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeButton(selectedStepIdx, bIdx)}
                              className="h-8 w-8 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                              title="Remover botão"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        {activeStep.save_as && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <Label className="text-[10px] text-slate-500">
                                Valor salvo em <code>{activeStep.save_as}</code>
                              </Label>
                              <Input
                                value={btn.value !== undefined ? String(btn.value) : ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const parsed =
                                    raw === 'true' ? true : raw === 'false' ? false : raw;
                                  updateButton(selectedStepIdx, bIdx, { value: parsed });
                                }}
                                placeholder="Ex: private_label, ate_1500, true"
                                className="h-7 text-[11px] font-mono bg-white"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ─── CONFIGURAÇÃO: FORMULÁRIO (CAMPOS + BOTÃO CTA + PRÓXIMA ETAPA) ─── */}
              {activeStep.type === 'form' && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <Label className="text-xs font-bold flex items-center gap-1.5 text-[#044A52]">
                      <ClipboardList className="h-3.5 w-3.5 text-[#00B5B8]" />
                      Configuração do Formulário ({(activeStep.fields || []).length} campos)
                    </Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => addFormField(selectedStepIdx)}
                      className="h-7 text-[11px] gap-1 border-[#00B5B8]/50 text-[#044A52]"
                    >
                      <Plus className="h-3 w-3" />
                      Adicionar Campo
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-[11px]">Texto do botão que abre o formulário</Label>
                      <Input
                        value={activeStep.cta_label || ''}
                        onChange={(e) => updateStepField(selectedStepIdx, { cta_label: e.target.value })}
                        placeholder="Ex: Preencher Nome e CPF"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">Próxima etapa (fluxo padrão)</Label>
                      <select
                        value={activeStep.next || ''}
                        onChange={(e) => updateStepField(selectedStepIdx, { next: e.target.value })}
                        className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {steps.map((sOpt) => (
                          <option key={sOpt.id} value={sOpt.id}>
                            {sOpt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-[#007D82] font-semibold">Se Pré-Aprovado, pular para</Label>
                      <select
                        value={activeStep.pre_approved_next || ''}
                        onChange={(e) =>
                          updateStepField(selectedStepIdx, { pre_approved_next: e.target.value || undefined })
                        }
                        className="w-full h-8 rounded-md border border-[#00B5B8]/50 bg-background px-2 text-xs"
                      >
                        <option value="">Seguir fluxo padrão</option>
                        {steps.map((sOpt) => (
                          <option key={sOpt.id} value={sOpt.id}>
                            {sOpt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {(activeStep.fields || []).map((field, fIdx) => (
                      <div
                        key={`${field.key}-${fIdx}`}
                        className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-4">
                            <Label className="text-[10px] text-slate-500">Rótulo exibido ao cliente</Label>
                            <Input
                              value={field.label}
                              onChange={(e) => updateFormField(selectedStepIdx, fIdx, { label: e.target.value })}
                              placeholder="Ex: Nome completo"
                              className="h-8 text-xs bg-white"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <Label className="text-[10px] text-slate-500">Chave do campo</Label>
                            <Input
                              value={field.key}
                              onChange={(e) =>
                                updateFormField(selectedStepIdx, fIdx, {
                                  key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                                })
                              }
                              placeholder="Ex: full_name"
                              className="h-8 text-xs font-mono bg-white"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <Label className="text-[10px] text-slate-500">Validação automática</Label>
                            <select
                              value={(field.validators && field.validators[0]) || ''}
                              onChange={(e) =>
                                updateFormField(selectedStepIdx, fIdx, {
                                  validators: e.target.value ? [e.target.value] : [],
                                })
                              }
                              className="w-full h-8 rounded-md border border-input bg-white px-2 text-xs"
                            >
                              {FIELD_VALIDATORS.map((v) => (
                                <option key={v.value} value={v.value}>
                                  {v.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-1 flex justify-end pt-3">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeFormField(selectedStepIdx, fIdx)}
                              className="h-8 w-8 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                              title="Remover campo"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        <div>
                          <Label className="text-[10px] text-slate-500">Texto de exemplo (placeholder)</Label>
                          <Input
                            value={field.placeholder || ''}
                            onChange={(e) =>
                              updateFormField(selectedStepIdx, fIdx, { placeholder: e.target.value })
                            }
                            placeholder="Ex: 000.000.000-00"
                            className="h-7 text-[11px] bg-white"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ─── CONFIGURAÇÃO: CONSULTA / ANÁLISE DE CRÉDITO (DESVIOS DE RESULTADO) ─── */}
              {activeStep.type === 'api_call' && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <Label className="text-xs font-bold flex items-center gap-1.5 text-[#044A52]">
                    <GitBranch className="h-3.5 w-3.5 text-[#00B5B8]" />
                    Direcionamento por Resultado da Análise
                  </Label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {([
                      { key: 'approved', label: 'Se Aprovado →' },
                      { key: 'pre_approved', label: 'Se Pré-Aprovado →' },
                      { key: 'denied', label: 'Se Recusado →' },
                    ] as const).map((item) => (
                      <div key={item.key} className="space-y-1">
                        <Label className="text-[11px] text-slate-600">{item.label}</Label>
                        <select
                          value={activeStep.transitions?.[item.key] || ''}
                          onChange={(e) => updateTransition(selectedStepIdx, item.key, e.target.value)}
                          className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          {steps.map((sOpt) => (
                            <option key={sOpt.id} value={sOpt.id}>
                              {sOpt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center gap-2 text-[11px] text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Clique em <strong>Salvar Alterações</strong> no topo para aplicar imediatamente.
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
