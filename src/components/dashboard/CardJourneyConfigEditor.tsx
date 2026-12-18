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
} from 'lucide-react';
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

interface EditableStep {
  id: string;
  label: string;
  type: 'message' | 'buttons' | 'form' | 'lgpd_consent' | 'api_call' | 'terminal';
  text: string;
  cta_label?: string;
  save_as?: string;
  buttons?: EditableButton[];
  fields?: any[];
  next?: string;
  transitions?: Record<string, string>;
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
  steps: EditableStep[];
}

export function CardJourneyConfigEditor() {
  const { currentTenant } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [def, setDef] = useState<JourneyDefinitionRow | null>(null);
  const [lgpdVersion, setLgpdVersion] = useState('');
  const [lgpdText, setLgpdText] = useState('');
  const [steps, setSteps] = useState<EditableStep[]>([]);
  const [selectedStepIdx, setSelectedStepIdx] = useState(0);

  const loadDefinition = async () => {
    if (!currentTenant?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('journey_definitions')
        .select('*')
        .eq('tenant_id', currentTenant.id)
        .eq('is_active', true)
        .order('version', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      if (data) {
        const row = data as unknown as JourneyDefinitionRow;
        setDef(row);
        setLgpdVersion(row.lgpd_version || '');
        setLgpdText(row.lgpd_text || '');
        setSteps(Array.isArray(row.steps) ? row.steps : []);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar configuração da jornada.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDefinition();
  }, [currentTenant?.id]);

  const activeStep = steps[selectedStepIdx] || null;

  const updateStepField = (idx: number, patch: Partial<EditableStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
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

  const addStep = () => {
    const newId = `etapa_custom_${steps.length + 1}`;
    const newStep: EditableStep = {
      id: newId,
      label: `Nova Etapa ${steps.length + 1}`,
      type: 'buttons',
      text: 'Escreva aqui a mensagem exibida ao cliente nesta etapa.',
      buttons: [{ id: `btn_${Date.now()}`, title: 'Continuar', next: 'confirm_data' }],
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

  const handleSave = async () => {
    if (!def) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('journey_definitions')
        .update({
          lgpd_version: lgpdVersion.trim() || def.lgpd_version,
          lgpd_text: lgpdText.trim() || def.lgpd_text,
          steps,
          updated_at: new Date().toISOString(),
        })
        .eq('id', def.id);

      if (error) throw error;
      toast.success('Jornada atualizada! As mudanças já valem imediatamente no WhatsApp e na Simulação.');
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
            Editor de Etapas e Textos da Jornada
          </h2>
          <p className="text-xs text-slate-500">
            Ajuste textos, botões, ordem das etapas ou o termo LGPD em tempo real — sem precisar de publicação técnica.
          </p>
        </div>

        <div className="flex items-center gap-2">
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

      {/* Editor Master-Detail de Etapas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-3 shadow-xs space-y-1 max-h-[540px] overflow-y-auto">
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
                {step.type}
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
                  <p className="text-[11px] text-slate-400 font-mono">ID: {activeStep.id}</p>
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
                      updateStepField(selectedStepIdx, { type: e.target.value as EditableStep['type'] })
                    }
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                  >
                    <option value="buttons">Botões de Escolha</option>
                    <option value="form">Formulário (Nome + CPF)</option>
                    <option value="lgpd_consent">Consentimento LGPD</option>
                    <option value="api_call">Consulta / Análise</option>
                    <option value="terminal">Mensagem Final</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Mensagem enviada no WhatsApp</Label>
                <Textarea
                  value={activeStep.text}
                  onChange={(e) => updateStepField(selectedStepIdx, { text: e.target.value })}
                  rows={5}
                  className="text-xs leading-relaxed"
                />
                <p className="text-[10px] text-slate-400">
                  Variáveis disponíveis: <code>{'{{merchant.name}}'}</code>, <code>{'{{merchant.discount_rule}}'}</code>,{' '}
                  <code>{'{{merchant.extra_benefit_block}}'}</code>, <code>{'{{lead.first_name}}'}</code>,{' '}
                  <code>{'{{lead.product_label}}'}</code>
                </p>
              </div>

              {activeStep.buttons && activeStep.buttons.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <Label className="text-xs font-bold">Botões e Próxima Etapa</Label>
                  <div className="space-y-2">
                    {activeStep.buttons.map((btn, bIdx) => (
                      <div key={btn.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                        <Input
                          value={btn.title}
                          onChange={(e) => updateButton(selectedStepIdx, bIdx, { title: e.target.value })}
                          placeholder="Texto do botão"
                          className="h-8 text-xs"
                        />
                        <select
                          value={btn.next}
                          onChange={(e) => updateButton(selectedStepIdx, bIdx, { next: e.target.value })}
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          {steps.map((sOpt) => (
                            <option key={sOpt.id} value={sOpt.id}>
                              Ir para: {sOpt.label}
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
