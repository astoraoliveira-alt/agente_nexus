import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/contexts/AppContext';
import { QRCodeSVG } from 'qrcode.react';
import {
  Store,
  Plus,
  QrCode,
  Sparkles,
  Download,
  Printer,
  Edit3,
  Loader2,
  MapPin,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';

interface MerchantRow {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  cnpj?: string | null;
  partnership_tier: string;
  has_extra_benefit: boolean;
  extra_benefit_text: string | null;
  discount_rule: string;
  is_active: boolean;
}

interface StoreRow {
  id: string;
  tenant_id: string;
  merchant_id: string;
  name: string;
  cnpj?: string | null;
  qr_code_slug: string;
  whatsapp_number: string | null;
  whatsapp_prefill_text: string;
  is_active: boolean;
}

function formatCnpjDisplay(raw?: string | null) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length !== 14) return raw || '';
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function maskCnpjInput(raw: string) {
  const d = raw.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

interface CardMerchantsManagerProps {
  onChanged?: () => void;
}

export function CardMerchantsManager({ onChanged }: CardMerchantsManagerProps) {
  const { currentTenant } = useApp();
  const [loading, setLoading] = useState(true);
  const [merchants, setMerchants] = useState<MerchantRow[]>([]);
  const [stores, setStores] = useState<StoreRow[]>([]);

  // Merchant modal
  const [merchantModalOpen, setMerchantModalOpen] = useState(false);
  const [editingMerchant, setEditingMerchant] = useState<MerchantRow | null>(null);
  const [mName, setMName] = useState('');
  const [mCnpj, setMCnpj] = useState('');
  const [mCode, setMCode] = useState('');
  const [mDiscount, setMDiscount] = useState('10% de desconto na sua próxima compra (até R$ 50,00)');
  const [mHasExtra, setMHasExtra] = useState(false);
  const [mExtraText, setMExtraText] = useState('');
  const [savingMerchant, setSavingMerchant] = useState(false);

  // Store modal
  const [storeModalMerchant, setStoreModalMerchant] = useState<MerchantRow | null>(null);
  const [sName, setSName] = useState('');
  const [sCnpj, setSCnpj] = useState('');
  const [sSlug, setSSlug] = useState('');
  const [sWhatsapp, setSWhatsapp] = useState('5511999990001');
  const [savingStore, setSavingStore] = useState(false);

  // QR preview modal
  const [qrPreview, setQrPreview] = useState<{ store: StoreRow; merchant: MerchantRow } | null>(null);

  const loadData = async () => {
    if (!currentTenant?.id) return;
    setLoading(true);
    try {
      const [mRes, sRes] = await Promise.all([
        supabase
          .from('card_merchants')
          .select('*')
          .eq('tenant_id', currentTenant.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('card_stores')
          .select('*')
          .eq('tenant_id', currentTenant.id)
          .order('created_at', { ascending: true }),
      ]);
      setMerchants((mRes.data || []) as MerchantRow[]);
      setStores((sRes.data || []) as StoreRow[]);
    } catch {
      toast.error('Erro ao carregar supermercados e lojas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [currentTenant?.id]);

  const openMerchantModal = (m?: MerchantRow) => {
    if (m) {
      setEditingMerchant(m);
      setMName(m.name);
      setMCnpj(m.cnpj ? formatCnpjDisplay(m.cnpj) : '');
      setMCode(m.code);
      setMDiscount(m.discount_rule);
      setMHasExtra(m.has_extra_benefit);
      setMExtraText(m.extra_benefit_text || '');
    } else {
      setEditingMerchant(null);
      setMName('');
      setMCnpj('');
      setMCode('');
      setMDiscount('10% de desconto na sua próxima compra (até R$ 50,00)');
      setMHasExtra(false);
      setMExtraText('');
    }
    setMerchantModalOpen(true);
  };

  const handleSaveMerchant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTenant?.id) return;
    const cleanName = mName.trim();
    const cleanCnpj = mCnpj.replace(/\D/g, '');
    const cleanCode = (mCode.trim() || cleanName.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 18));
    if (!cleanName) {
      toast.error('Informe o nome do supermercado.');
      return;
    }
    if (cleanCnpj && cleanCnpj.length !== 14) {
      toast.error('O CNPJ do supermercado deve ter 14 dígitos.');
      return;
    }

    setSavingMerchant(true);
    try {
      if (editingMerchant) {
        const { error } = await supabase
          .from('card_merchants')
          .update({
            name: cleanName,
            cnpj: cleanCnpj || null,
            code: cleanCode,
            partnership_tier: mHasExtra ? 'profit' : 'standard',
            has_extra_benefit: mHasExtra,
            extra_benefit_text: mHasExtra ? mExtraText.trim() || null : null,
            discount_rule: mDiscount.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingMerchant.id);
        if (error) throw error;
        toast.success('Supermercado atualizado com sucesso!');
      } else {
        const { error } = await supabase.from('card_merchants').insert({
          tenant_id: currentTenant.id,
          name: cleanName,
          cnpj: cleanCnpj || null,
          code: cleanCode,
          partnership_tier: mHasExtra ? 'profit' : 'standard',
          has_extra_benefit: mHasExtra,
          extra_benefit_text: mHasExtra ? mExtraText.trim() || null : null,
          discount_rule: mDiscount.trim(),
          is_active: true,
        });
        if (error) throw error;
        toast.success('Supermercado cadastrado!');
      }
      setMerchantModalOpen(false);
      await loadData();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar supermercado.');
    } finally {
      setSavingMerchant(false);
    }
  };

  const openStoreModal = (merchant: MerchantRow) => {
    const existingCount = stores.filter((s) => s.merchant_id === merchant.id).length;
    const nextNum = String(existingCount + 1).padStart(3, '0');
    const prefix = merchant.code.replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase() || 'LOJA';
    setStoreModalMerchant(merchant);
    setSName(`Loja ${String(existingCount + 1).padStart(2, '0')}`);
    setSCnpj(merchant.cnpj ? formatCnpjDisplay(merchant.cnpj) : '');
    setSSlug(`AFZ-${prefix}-${nextNum}`);
    setSWhatsapp('5511999990001');
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTenant?.id || !storeModalMerchant) return;
    const cleanName = sName.trim();
    const cleanCnpj = sCnpj.replace(/\D/g, '');
    const cleanSlug = sSlug.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanName || !cleanSlug) {
      toast.error('Informe o nome e o código da loja.');
      return;
    }
    if (cleanCnpj && cleanCnpj.length !== 14) {
      toast.error('O CNPJ da loja deve ter 14 dígitos.');
      return;
    }

    setSavingStore(true);
    try {
      const prefill = `Olá! Quero o desconto da minha próxima compra no ${storeModalMerchant.name} [${cleanSlug}]`;
      const { error } = await supabase.from('card_stores').insert({
        tenant_id: currentTenant.id,
        merchant_id: storeModalMerchant.id,
        name: cleanName,
        cnpj: cleanCnpj || storeModalMerchant.cnpj || null,
        qr_code_slug: cleanSlug,
        whatsapp_number: sWhatsapp.replace(/\D/g, '') || '5511999990001',
        whatsapp_prefill_text: prefill,
        is_active: true,
      });
      if (error) throw error;
      toast.success('Loja e QR Code criados!');
      setStoreModalMerchant(null);
      await loadData();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao cadastrar loja.');
    } finally {
      setSavingStore(false);
    }
  };

  const handleDownloadQrSvg = (slug: string) => {
    const svgEl = document.getElementById('afinz-printable-qr-svg');
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgEl);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR-${slug}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center text-sm text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#00B5B8]" />
        Carregando supermercados e lojas...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Supermercados Parceiros, Lojas e QR Codes</h2>
          <p className="text-xs text-slate-500">
            Configure os benefícios de cada rede e gere o QR Code exclusivo para exibir nos caixas.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => openMerchantModal()}
          className="bg-[#00B5B8] hover:bg-[#009b9e] text-white font-semibold gap-1.5"
        >
          <Plus className="h-4 w-4" />
          Novo Supermercado
        </Button>
      </div>

      {merchants.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center space-y-2">
          <Store className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">Nenhum supermercado cadastrado ainda</p>
          <p className="text-xs text-slate-500">Cadastre a primeira rede parceira para gerar QR Codes de caixa.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {merchants.map((merchant) => {
            const merchantStores = stores.filter((s) => s.merchant_id === merchant.id);
            return (
              <div
                key={merchant.id}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <Store className="h-4 w-4 text-[#00B5B8]" />
                          {merchant.name}
                        </h3>
                        {merchant.has_extra_benefit ? (
                          <Badge className="bg-[#D4ED00] text-[#044A52] hover:bg-[#D4ED00] text-[10px] font-bold border-0 gap-1">
                            <Sparkles className="h-3 w-3" />
                            Com Benefício Extra
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-slate-600">
                            Parceria Padrão
                          </Badge>
                        )}
                      </div>
                      {merchant.cnpj && (
                        <p className="text-[11px] text-slate-500 font-mono">
                          CNPJ Matriz: {formatCnpjDisplay(merchant.cnpj)}
                        </p>
                      )}
                      <p className="text-xs text-slate-600">
                        <strong>Desconto no caixa:</strong> {merchant.discount_rule}
                      </p>
                      {merchant.has_extra_benefit && merchant.extra_benefit_text && (
                        <p className="text-xs text-[#044A52] bg-[#00B5B8]/10 border border-[#00B5B8]/25 rounded-lg p-2">
                          {merchant.extra_benefit_text}
                        </p>
                      )}
                    </div>

                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openMerchantModal(merchant)}
                      className="h-8 w-8 text-slate-500 hover:text-slate-900"
                      title="Editar supermercado"
                    >
                      <Edit3 className="h-4 w-4" />
                    </Button>
                  </div>

                  {/* Lojas */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Lojas ({merchantStores.length})
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openStoreModal(merchant)}
                        className="h-7 text-[11px] gap-1"
                      >
                        <Plus className="h-3 w-3" />
                        Adicionar Loja
                      </Button>
                    </div>

                    {merchantStores.length === 0 ? (
                      <p className="text-xs text-slate-400 italic py-2">Nenhuma loja cadastrada.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {merchantStores.map((st) => (
                          <div
                            key={st.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5 truncate">
                                <MapPin className="h-3.5 w-3.5 text-[#00B5B8] shrink-0" />
                                {st.name}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono">
                                QR: {st.qr_code_slug}
                                {st.cnpj ? ` · CNPJ: ${formatCnpjDisplay(st.cnpj)}` : ''}
                              </p>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setQrPreview({ store: st, merchant })}
                              className="h-7 text-[11px] gap-1.5 border-[#00B5B8]/50 text-[#044A52] hover:bg-[#00B5B8]/10 shrink-0"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              Ver QR Code
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Criar/Editar Supermercado */}
      {merchantModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMerchant}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {editingMerchant ? 'Editar Supermercado' : 'Novo Supermercado Parceiro'}
              </h3>
              <button type="button" onClick={() => setMerchantModalOpen(false)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Nome do Supermercado</Label>
                <Input
                  value={mName}
                  onChange={(e) => setMName(e.target.value)}
                  placeholder="Ex: Supermercado Bom Preço"
                  className="h-9 text-xs"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-xs">CNPJ (Matriz)</Label>
                  <Input
                    value={mCnpj}
                    onChange={(e) => setMCnpj(maskCnpjInput(e.target.value))}
                    placeholder="00.000.000/0001-00"
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Sigla / Código Curto</Label>
                  <Input
                    value={mCode}
                    onChange={(e) => setMCode(e.target.value.toUpperCase())}
                    placeholder="Ex: BOM-PRECO"
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Regra de Desconto na Próxima Compra</Label>
                <Input
                  value={mDiscount}
                  onChange={(e) => setMDiscount(e.target.value)}
                  className="h-9 text-xs"
                  required
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={mHasExtra}
                  onChange={(e) => setMHasExtra(e.target.checked)}
                  className="accent-[#00B5B8]"
                />
                Este mercado possui benefício extra (ex.: Clube / Profit)
              </label>
              {mHasExtra && (
                <div className="space-y-1">
                  <Label className="text-xs">Texto do Benefício Extra (exibido no WhatsApp)</Label>
                  <Input
                    value={mExtraText}
                    onChange={(e) => setMExtraText(e.target.value)}
                    placeholder="Ex: Clientes do Clube ganham 5% extra toda quarta-feira!"
                    className="h-9 text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setMerchantModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingMerchant}
                className="bg-[#00B5B8] hover:bg-[#009b9e] text-white font-semibold"
              >
                {savingMerchant ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Salvar'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Adicionar Loja */}
      {storeModalMerchant && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveStore}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Nova Loja — {storeModalMerchant.name}
              </h3>
              <button type="button" onClick={() => setStoreModalMerchant(null)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Nome da Loja / Unidade</Label>
                <Input
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  placeholder="Ex: Loja 02 — Zona Sul"
                  className="h-9 text-xs"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-xs">CNPJ da Filial</Label>
                  <Input
                    value={sCnpj}
                    onChange={(e) => setSCnpj(maskCnpjInput(e.target.value))}
                    placeholder="00.000.000/0002-00"
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Código Curto do QR Code</Label>
                  <Input
                    value={sSlug}
                    onChange={(e) => setSSlug(e.target.value.toUpperCase())}
                    className="h-9 text-xs font-mono"
                    required
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Número WhatsApp Oficial (DDI + DDD + Número)</Label>
                <Input
                  value={sWhatsapp}
                  onChange={(e) => setSWhatsapp(e.target.value)}
                  placeholder="5511999990001"
                  className="h-9 text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setStoreModalMerchant(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingStore}
                className="bg-[#00B5B8] hover:bg-[#009b9e] text-white font-semibold"
              >
                {savingStore ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Criar Loja & QR'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Visualizar / Baixar / Imprimir QR Code do Caixa */}
      {qrPreview && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <Badge className="bg-[#044A52] text-[#D4ED00] text-[10px] font-bold border-0">
                PLACA DE CAIXA
              </Badge>
              <button type="button" onClick={() => setQrPreview(null)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#044A52]">{qrPreview.merchant.name}</h3>
              <p className="text-xs text-slate-500">{qrPreview.store.name}</p>
            </div>

            <div className="p-4 rounded-2xl border-2 border-[#00B5B8] bg-white inline-block">
              <QRCodeSVG
                id="afinz-printable-qr-svg"
                value={`https://wa.me/${qrPreview.store.whatsapp_number || '5511999990001'}?text=${encodeURIComponent(
                  qrPreview.store.whatsapp_prefill_text
                )}`}
                size={210}
                level="M"
                fgColor="#044A52"
              />
            </div>

            <p className="text-xs font-medium text-slate-700">
              Aponte a câmera do celular e garanta:<br />
              <strong className="text-[#044A52]">{qrPreview.merchant.discount_rule}</strong>
            </p>
            <p className="text-[11px] font-mono text-slate-400">Código: {qrPreview.store.qr_code_slug}</p>

            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1 gap-1.5 text-xs"
                onClick={() => handleDownloadQrSvg(qrPreview.store.qr_code_slug)}
              >
                <Download className="h-3.5 w-3.5" />
                Baixar SVG
              </Button>
              <Button
                size="sm"
                className="flex-1 gap-1.5 text-xs bg-[#044A52] hover:bg-[#053b42] text-white"
                onClick={() => window.print()}
              >
                <Printer className="h-3.5 w-3.5" />
                Imprimir
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
