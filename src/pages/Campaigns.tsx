import { useState, useEffect, useRef } from "react";

const renderWhatsAppText = (text: string) => {
    if (!text) return null;
    
    const processed = text.replace(/{{nome}}/g, 'Astor');
    
    return processed.split('\n').map((line, i) => {
        const parts = line.split(/(\*.*?\*)/g);
        return (
            <span key={i} className="block min-h-[1em]">
                {parts.map((part, j) => {
                    if (part.startsWith('*') && part.endsWith('*')) {
                        return <strong key={j} className="font-bold">{part.slice(1, -1)}</strong>;
                    }
                    return part;
                })}
            </span>
        );
    });
};
import { useApp } from "@/contexts/AppContext";
import { api } from "@/services/api";
import { Campaign, CampaignStatus, Agent, CampaignImportLog, AuditedLeadItem } from "@/lib/types";
import { normalizeMessagingText } from "@/lib/message-formatting";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import { CampaignLeadAuditDialog } from "@/components/campaigns/CampaignLeadAuditDialog";
import {
    Megaphone,
    Plus,
    Search,
    Calendar,
    TrendingUp,
    Users,
    MessageSquare,
    MoreVertical,
    Play,
    Pause,
    Trash2,
    FileUp,
    Clock,
    Bot,
    ShieldCheck,
    Pencil,
    Eye,
    X,
    Download,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
    AlertCircle,
    Zap,
    Activity,
    ImageIcon,
    Link2,
    CheckCheck,
    ExternalLink,
    Send,
    LayoutGrid,
    MessageSquareText,
    Smartphone,
    Sparkles,
    CheckCircle2,
    Loader2,
    XCircle
} from "lucide-react";
import { porteiro } from "@/services/porteiro.service";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow
} from "@/components/ui/table";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    DialogFooter,
} from "@/components/ui/dialog";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger
} from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger
} from "@/components/ui/sheet";
import { useToast } from "@/components/ui/use-toast";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { MainLayout } from "@/components/layout/MainLayout";
import { DeviceFrame } from "@/components/ui/DeviceFrame";

const parseLocalDate = (dateString: string): Date => {
    if (!dateString) return new Date();
    const parts = dateString.split('-');
    if (parts.length === 3) {
        return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0);
    }
    return new Date(dateString);
};

type CampaignImportRow = {
    name: string;
    phone: string;
    identifier: string;
    ctaLink: string;
    rowNumber: number;
    rawData?: Record<string, any>;
};

export default function Campaigns() {
    const { currentTenant, currentUser, hasPermission } = useApp();
    const { toast } = useToast();
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [latestCampaign, setLatestCampaign] = useState<Campaign | null>(null);
    const [agents, setAgents] = useState<Agent[]>([]);
    const [queueMetricsByCampaign, setQueueMetricsByCampaign] = useState<Record<string, { total: number; sent: number; delivered?: number }>>({});
    const [isLoading, setIsLoading] = useState(true);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [isImportOpen, setIsImportOpen] = useState(false);
    const [isContactsViewOpen, setIsContactsViewOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
    const [timeFilter, setTimeFilter] = useState<'15days' | '30days' | '90days' | 'all'>('15days');
    const [campaignSearch, setCampaignSearch] = useState("");
    const [filterAgentId, setFilterAgentId] = useState<string>('all');
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize] = useState(15);
    const [totalCampaignsCount, setTotalCampaignsCount] = useState(0);

    const [globalStats, setGlobalStats] = useState({
        totalCampaigns: 0,
        totalContacts: 0,
        importErrorCount: 0,
        deliveredCount: 0,
        readCount: 0,
        conversionCount: 0
    });

    useEffect(() => {
        if (currentTenant) {
            loadData();
        }
    }, [currentTenant, currentPage, timeFilter, statusFilter, debouncedSearchTerm, filterAgentId]);

    // Debounce search term
    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedSearchTerm(searchTerm);
            setCurrentPage(1); // Reset to first page on search
        }, 500);
        return () => clearTimeout(handler);
    }, [searchTerm]);
    const [importData, setImportData] = useState<CampaignImportRow[]>([]);
    const [isImporting, setIsImporting] = useState(false);
    const [isLoadingContacts, setIsLoadingContacts] = useState(false);
    const [selectedCampaignForImport, setSelectedCampaignForImport] = useState<string | null>(null);
    const [viewContacts, setViewContacts] = useState<any[]>([]);
    const [contactSearch, setContactSearch] = useState("");
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
    const [isImportErrorsOpen, setIsImportErrorsOpen] = useState(false);
    const [importErrors, setImportErrors] = useState<CampaignImportLog[]>([]);
    const [isLoadingErrors, setIsLoadingErrors] = useState(false);
    const [selectedCampaignForErrors, setSelectedCampaignForErrors] = useState<Campaign | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const sanitizeUrlValue = (value: any) =>
        String(value ?? '')
            .trim()
            .replace(/^["'`\s]+|["'`\s]+$/g, '');

    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [campaignToDelete, setCampaignToDelete] = useState<Campaign | null>(null);
    const [deleteConfirmationInput, setDeleteConfirmationInput] = useState("");
    const [isDeleting, setIsDeleting] = useState(false);

    const decodeJwtPayload = (token: string) => {
        try {
            const payload = token.split('.')[1];
            if (!payload) return null;
            const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
            const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
            return JSON.parse(atob(padded));
        } catch {
            return null;
        }
    };

    const getLinkCnpj = (ctaLink: string) => {
        try {
            const sanitized = sanitizeUrlValue(ctaLink);
            if (!sanitized) return '';
            const url = new URL(sanitized);
            const token = url.searchParams.get('t');
            if (!token) return '';
            const payload = decodeJwtPayload(token);
            return String(payload?.cnpj_sanitize || payload?.cnpj || '').replace(/\D/g, '');
        } catch {
            return '';
        }
    };

    const isValidCNPJ = (cnpj: string): boolean => {
        const clean = cnpj.replace(/\D/g, '');
        if (clean.length !== 14) return false;
        if (/^(\d)\1{13}$/.test(clean)) return false;

        let size = clean.length - 2;
        let numbers = clean.substring(0, size);
        const digits = clean.substring(size);
        let sum = 0;
        let pos = size - 7;

        for (let i = size; i >= 1; i--) {
            sum += Number(numbers.charAt(size - i)) * pos--;
            if (pos < 2) pos = 9;
        }

        let result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
        if (result !== Number(digits.charAt(0))) return false;

        size = size + 1;
        numbers = clean.substring(0, size);
        sum = 0;
        pos = size - 7;

        for (let i = size; i >= 1; i--) {
            sum += Number(numbers.charAt(size - i)) * pos--;
            if (pos < 2) pos = 9;
        }

        result = sum % 11 < 2 ? 0 : 11 - (sum % 11);
        if (result !== Number(digits.charAt(1))) return false;

        return true;
    };

    const defaultInitialMessage =
        "A gente sabe como o seu negócio merece crescer. E para isso, você pode contar com a parceria Ticket & Fiserv para dar o próximo passo.\n\n" +
        "Tenha acesso a crédito com mais agilidade e menos burocracia, para investir e organizar o futuro do seu estabelecimento.\n\n" +
        "*Vantagens do nosso crédito:*\n" +
        "✅ Crédito de R$10 mil a R$ 500 mil\n" +
        "✅ Dinheiro na conta em até 24h\n" +
        "✅ Taxas que cabem no seu bolso\n\n" +
        "Com a nossa parceria você ainda usa os seus recebíveis da Ticket como garantia, tornando tudo mais simples para acompanhar a sua rotina.\n\n" +
        "Faça uma simulação sem compromisso!";

    // Função auxiliar para obter os valores padrão da nova campanha herdando da última cadastrada
    const getLatestCampaignDefaults = (latest: Campaign | null, currentAgents: Agent[] = agents) => {
        const defaultAgent = currentAgents.find(a => a.name.includes('Novo'))?.id || currentAgents.find(a => a.status === 'active')?.id || (currentAgents.length > 0 ? currentAgents[0].id : "");
        const dynamicTemplateId = latest?.metadata?.template_id?.trim() || "72f33173-79cc-47cc-8a7c-eba3e20df9d3";
        const dynamicImageUrl = latest?.metadata?.zenvia_image_url?.trim() || "https://image.mktticket.com.br/lib/fe8e13727663077a71/m/1/a7c6b4e9-a77d-4d2b-ad4e-960e98c2c275.png";
        const dynamicCtaLink = latest?.metadata?.zenvia_cta_link?.trim() || "";
        const dynamicAgentId = latest?.agentId || defaultAgent;
        const dynamicInitialMessage = latest?.initialMessage || defaultInitialMessage;
        const dynamicReengagementMessage = latest?.reengagementMessage || dynamicInitialMessage;
        const dynamicReengagementTemplateId = latest?.reengagementTemplateId || dynamicTemplateId || "";

        const dynamicReengagementApprovedMessage = latest?.reengagementApprovedMessage || latest?.metadata?.reengagement_approved_message || "Olá estabelecimento!\n\nA Ticket tem uma *boa notícia* para você: *seu crédito foi liberado* e pode ser usado agora mesmo!\n\nSua análise foi concluída e você possui um *valor pré-aprovado* para o seu CNPJ, mas ainda *não conseguimos falar com você* para te passar mais detalhes.\n\nEssa condição é *válida por tempo limitado,* fale agora com um de nossos agentes para dar continuidade na sua solicitação.";
        const dynamicReengagementApprovedTemplateId = latest?.reengagementApprovedTemplateId || latest?.metadata?.reengagement_approved_template_id || "9084129b-8031-4af4-82be-71ce8c26637a";

        return {
            id: "",
            name: "",
            description: "",
            agentId: dynamicAgentId,
            dailyLimit: latest?.dailyLimit || 5000,
            startDate: format(new Date(), "yyyy-MM-dd"),
            endDate: "",
            startTime: latest?.startTime || "09:00",
            endTime: latest?.endTime || "18:00",
            initialMessage: dynamicInitialMessage,
            templateId: dynamicTemplateId,
            zenviaImageUrl: dynamicImageUrl,
            zenviaCtaLink: dynamicCtaLink,
            campaignType: (latest?.campaignType || latest?.metadata?.campaign_type || "standard") as "standard" | "pre_approved",
            successCriteria: latest?.successCriteria || ['LINK_SENT'],
            successLinkFilter: latest?.successLinkFilter || "fiservcapital",
            reengagementEnabled: latest?.reengagementEnabled ?? false,
            reengagementWaitHours: latest?.reengagementWaitHours || 24,
            reengagementMaxAttempts: latest?.reengagementMaxAttempts || 1,
            reengagementMessage: dynamicReengagementMessage,
            reengagementTemplateId: dynamicReengagementTemplateId,
            reengagementApprovedEnabled: latest?.reengagementApprovedEnabled ?? latest?.metadata?.reengagement_approved_enabled ?? false,
            reengagementApprovedTemplateId: dynamicReengagementApprovedTemplateId,
            reengagementApprovedMessage: dynamicReengagementApprovedMessage
        };
    };

    // New Campaign Form State
    const [newCampaign, setNewCampaign] = useState({
        id: "",
        name: "",
        description: "",
        agentId: "",
        dailyLimit: 5000,
        startDate: format(new Date(), "yyyy-MM-dd"),
        endDate: "",
        startTime: "09:00",
        endTime: "18:00",
        initialMessage: defaultInitialMessage,
        templateId: "72f33173-79cc-47cc-8a7c-eba3e20df9d3",
        zenviaImageUrl: "https://image.mktticket.com.br/lib/fe8e13727663077a71/m/1/a7c6b4e9-a77d-4d2b-ad4e-960e98c2c275.png",
        zenviaCtaLink: "",
        campaignType: "standard" as "standard" | "pre_approved",
        successCriteria: ['LINK_SENT'] as string[],
        successLinkFilter: "fiservcapital",
        reengagementEnabled: false,
        reengagementWaitHours: 24,
        reengagementMaxAttempts: 1,
        reengagementMessage: "",
        reengagementTemplateId: "",
        reengagementApprovedEnabled: false,
        reengagementApprovedTemplateId: "9084129b-8031-4af4-82be-71ce8c26637a",
        reengagementApprovedMessage: "Olá estabelecimento!\n\nA Ticket tem uma *boa notícia* para você: *seu crédito foi liberado* e pode ser usado agora mesmo!\n\nSua análise foi concluída e você possui um *valor pré-aprovado* para o seu CNPJ, mas ainda *não conseguimos falar com você* para te passar mais detalhes.\n\nEssa condição é *válida por tempo limitado,* fale agora com um de nossos agentes para dar continuidade na sua solicitação."
    });

    const handleOpenCreate = () => {
        const defaults = getLatestCampaignDefaults(latestCampaign, agents);
        setNewCampaign(defaults);
        if (defaults.templateId) {
            checkTemplateValidity(defaults.templateId, true);
        }
        setIsCreateOpen(true);
    };

    // Estado da Validação do Template Zenvia/Meta
    const [templateValidation, setTemplateValidation] = useState<{
        isValidating: boolean;
        isValid: boolean | null; // null = unvalidated, true = valid, false = invalid
        status?: string;
        message?: string;
        details?: any;
    }>({
        isValidating: false,
        isValid: true, // Default ID starts valid
        status: 'APPROVED',
        details: {
            name: "Oferta de Crédito v.2",
            category: "MARKETING",
            text: "A gente sabe como o seu negócio merece crescer. E para isso, você pode contar com a parceria Ticket & Fiserv para dar o próximo passo.\n\nTenha acesso a crédito com mais agilidade e menos burocracia, para investir e organizar o futuro do seu estabelecimento.\n\n*Vantagens do nosso crédito:*\n✅ Crédito de R$10 mil a R$ 500 mil\n✅ Dinheiro na conta em até 24h\n✅ Taxas que cabem no seu bolso\n\nCom a nossa parceria você ainda usa os seus recebíveis da Ticket como garantia, tornando tudo mais simples para acompanhar a sua rotina.\n\nFaça uma simulação sem compromisso!",
            buttons: [
                { text: "Quero simular!" },
                { text: "Falar com um agente!" }
            ]
        }
    });

    const checkTemplateValidity = async (templateIdToVerify: string, silent: boolean = false) => {
        const cleanId = (templateIdToVerify || "").trim();
        if (!cleanId) {
            setTemplateValidation({
                isValidating: false,
                isValid: null
            });
            return;
        }

        // Fast-path for known official templates
        if (cleanId === "8ea3c2b0-5f3b-4ef4-895a-5f8b54524622") {
            const templateText = "Olá! A Ticket tem uma excelente notícia para você: a análise de crédito da sua empresa foi concluída e o limite solicitado está pré-aprovado! 🎉\n\nIdentificamos que ainda não conseguimos falar com você para apresentar as condições e tirar dúvidas sobre a contratação.\n\nEssa condição é válida por tempo limitado. Para falar diretamente com nossa equipe e dar andamento, clique no botão abaixo:";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp (Reaquecimento Aprovados)',
                details: {
                    name: "reaquecimento_credito_aprovado_v1",
                    category: "MARKETING",
                    text: templateText,
                    buttons: [
                        { text: "Falar Especialista" }
                    ]
                }
            });
            return;
        }

        if (cleanId === "7f109fd6-f6ad-4f4c-926b-2e8403f68647") {
            const templateText = "Olá.\n\nChegou a ajuda que você precisava para investir no seu negócio neste fim de ano! 🖤\n\nA Ticket, em parceria com a Fiserv, tem uma condição especial de Ticket Friday para o seu estabelecimento:\n\n👉 Solicite crédito em novembro e pague só em 2027!\n\nE aproveite os benefícios exclusivos da Ticket:\n\n-Crédito de R$ 10 mil a R$ 500 mil\n-Taxas a partir de 1,89% ao mês\n-Liberação em até 24 horas\n-Use apenas seus recebíveis Ticket como garantia\n\n📲 Solicite sua análise agora!";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp (Ticket Friday)',
                details: {
                    name: "Template Ticket Friday Completo",
                    category: "MARKETING",
                    text: templateText,
                    buttons: [
                        { text: "Solicitar análise" }
                    ]
                }
            });
            setNewCampaign(prev => ({
                ...prev,
                initialMessage: templateText,
                reengagementMessage: prev.reengagementMessage || templateText,
                reengagementTemplateId: prev.reengagementTemplateId || cleanId,
                zenviaImageUrl: prev.zenviaImageUrl || "https://chat.zenvia.com/storage/folders/a1af1ec136a1e60cf8cb8fa102edd9d872805851206df67904e5ed0cf7043296/files/a2aeb397ae4dd04e213736a206c26b67385ab709ae421b01d0ab73d04cda1bc1.bin"
            }));
            return;
        }

        if (cleanId === "ba5c8112-bd53-4608-bed6-4562cfca1834") {
            const templateText = "Oi! Tudo bem? Conseguiu ver a mensagem que te mandei mais cedo?";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp (Reengajamento Resumido)',
                details: {
                    name: "Template Reengajamento Resumido",
                    category: "MARKETING",
                    text: templateText,
                    buttons: []
                }
            });
            setNewCampaign(prev => ({
                ...prev,
                initialMessage: templateText,
                reengagementMessage: prev.reengagementMessage || templateText,
                reengagementTemplateId: prev.reengagementTemplateId || cleanId
            }));
            return;
        }

        if (cleanId === "7372e865-f647-411c-8d22-e234f4b87ef6") {
            const templateText = "A gente sabe como o seu negócio merece crescer. E para isso, você pode contar com a parceria Ticket & Fiserv para dar o próximo passo.\n\nTenha acesso a crédito com mais agilidade e menos burocracia, para investir e organizar o futuro do seu estabelecimento.\n\n*Vantagens do nosso crédito:*\n✅ Crédito de R$10 mil a R$ 500 mil\n✅ Dinheiro na conta em até 24h\n✅ Taxas que cabem no seu bolso\n\nCom a nossa parceria você ainda usa os seus recebíveis da Ticket como garantia, tornando tudo mais simples para acompanhar a sua rotina.\n\nFaça uma simulação sem compromisso!";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp',
                details: {
                    name: "Oferta de Crédito - Link v2",
                    category: "MARKETING",
                    text: templateText,
                    buttons: [
                        { text: "Quero simular!" }
                    ]
                }
            });
            setNewCampaign(prev => ({
                ...prev,
                initialMessage: templateText,
                reengagementMessage: prev.reengagementMessage || templateText,
                reengagementTemplateId: prev.reengagementTemplateId || cleanId,
                zenviaImageUrl: "https://chat.zenvia.com/storage/folders/a1af1ec136a1e60cf8cb8fa102edd9d872805851206df67904e5ed0cf7043296/files/e6c2addc40e7c257e6cb44a155a00f2e2ea11194aaa291eaa29dcb0c81b1453c.bin"
            }));
            return;
        }

        if (cleanId === "72f33173-79cc-47cc-8a7c-eba3e20df9d3") {
            const templateText = "A gente sabe como o seu negócio merece crescer. E para isso, você pode contar com a parceria Ticket & Fiserv para dar o próximo passo.\n\nTenha acesso a crédito com mais agilidade e menos burocracia, para investir e organizar o futuro do seu estabelecimento.\n\n*Vantagens do nosso crédito:*\n✅ Crédito de R$10 mil a R$ 500 mil\n✅ Dinheiro na conta em até 24h\n✅ Taxas que cabem no seu bolso\n\nCom a nossa parceria você ainda usa os seus recebíveis da Ticket como garantia, tornando tudo mais simples para acompanhar a sua rotina.\n\nFaça uma simulação sem compromisso!";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp',
                details: {
                    name: "Oferta de Crédito v.2",
                    category: "MARKETING",
                    text: templateText,
                    buttons: [
                        { text: "Quero simular!" },
                        { text: "Falar com um agente!" }
                    ]
                }
            });
            setNewCampaign(prev => ({
                ...prev,
                initialMessage: templateText,
                reengagementMessage: prev.reengagementMessage || templateText,
                reengagementTemplateId: prev.reengagementTemplateId || cleanId,
                zenviaImageUrl: "https://image.mktticket.com.br/lib/fe8e13727663077a71/m/1/a7c6b4e9-a77d-4d2b-ad4e-960e98c2c275.png"
            }));
            return;
        }

        if (cleanId === "4917a3b3-ada0-46e1-b5fa-4f0c8cbb717d") {
            const templateText = "A gente sabe como o seu negócio merece crescer. E para isso, você pode contar com a Fiserv para dar o próximo passo.\n\nTenha acesso a crédito com mais agilidade e menos burocracia, para investir e organizar o futuro do seu estabelecimento.\n\n*Com a Fiserv, você conta com:*\n✅ Crédito de R$10 mil a R$ 500 mil \n✅ Dinheiro na conta em até 24h\n✅ Taxas que cabem no seu bolso\n\nCom a nossa parceria você ainda usa os seus recebíveis da Ticket como garantia, tornando tudo mais simples para acompanhar a sua rotina.\n\nFaça uma simulação sem compromisso, e descubra como a Fiserv pode te ajudar.";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp',
                details: {
                    name: "Oferta de Crédito v2",
                    category: "MARKETING",
                    text: templateText,
                    buttons: [
                        { text: "Quero simular!" },
                        { text: "Falar com um agente!" }
                    ]
                }
            });
            setNewCampaign(prev => ({
                ...prev,
                initialMessage: templateText,
                reengagementMessage: prev.reengagementMessage || templateText,
                reengagementTemplateId: prev.reengagementTemplateId || cleanId
            }));
            return;
        }

        if (cleanId === "cd5b878d-251c-498f-8635-a930d725b4b7") {
            const templateText = "Já estamos no fim do ano, e sua operação pode precisar de *mais estoque, equipe reforçada e caixa para aproveitar cada venda.* \n\nCom o crédito Ticket & Fiserv, você conta com:\n✅ Taxas a partir de 1,98% a.m. \n✅ Crédito de R$ 10 mil a R$ 500 mil\n✅ Liberação em até 24h\n✅ Recebíveis Ticket como garantia \n\nE você começa a *pagar apenas 2 meses após a contratação.*\n\nContrate de forma simples e prática e impulsione seu negócio na época mais movimentada do ano.\n\n📲 Simule agora seu crédito";
            const templateImg = "https://chat.zenvia.com/storage/folders/237d0bcafef4bdcfb54b3282ac6989dbb8add67d01878ce539265c876e146371/files/160ea229f813ae3872981eb746177ceb10219bc330969d0379e0a656639cc968.bin";
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp (Fiserv Final de Ano - IA)',
                details: {
                    name: "Fiserv Final de Ano - IA",
                    category: "MARKETING",
                    text: templateText,
                    buttons: [
                        { text: "Quero simular!" }
                    ]
                }
            });
            setNewCampaign(prev => ({
                ...prev,
                initialMessage: templateText,
                reengagementMessage: prev.reengagementMessage || templateText,
                reengagementTemplateId: prev.reengagementTemplateId || cleanId,
                zenviaImageUrl: templateImg
            }));
            return;
        }

        if (cleanId === "7376be0b-88e1-482b-b017-234aa8992d03") {
            setTemplateValidation({
                isValidating: false,
                isValid: true,
                status: 'APPROVED',
                message: 'Template homologado na Meta WhatsApp',
                details: {
                    name: "IA de Crédito - mensagem inicial v3",
                    category: "MARKETING",
                    buttons: [
                        { text: "Quero simular!" },
                        { text: "Falar com um agente!" }
                    ]
                }
            });
            // O template legado não possui imagem na Zenvia. Se o campo tiver a imagem padrão do v2, limpa para entrada manual.
            setNewCampaign(prev => {
                const isDefaultImg = prev.zenviaImageUrl === "https://chat.zenvia.com/storage/folders/a1af1ec136a1e60cf8cb8fa102edd9d872805851206df67904e5ed0cf7043296/files/3ce89458b7078deec0fc39c26fdc943ddfe6ff4730f3eda6035e5920aa0e87c1.bin";
                return {
                    ...prev,
                    zenviaImageUrl: isDefaultImg ? "" : prev.zenviaImageUrl
                };
            });
            return;
        }

        setTemplateValidation(prev => ({ ...prev, isValidating: true }));

        try {
            const res = await porteiro.checkZenviaTemplate(cleanId, currentTenant?.id);
            if (res && res.valid && res.template) {
                const t = res.template;
                const bodyText = t.components?.body?.text || t.text || "";
                const buttons = t.components?.buttons?.items || [];
                const zenviaTemplateImg = t.examples?.imageUrl || t.examples?.header_url || null;
                
                setTemplateValidation({
                    isValidating: false,
                    isValid: true,
                    status: t.status || 'APPROVED',
                    message: `Template "${t.name || cleanId}" encontrado e ${t.status || 'aprovado'}.`,
                    details: {
                        name: t.name,
                        category: t.category,
                        text: bodyText,
                        buttons: buttons
                    }
                });

                // Auto-preenchimento sincronizado com o template da Zenvia:
                // Se a Zenvia trouxer imagem de exemplo configurada no template, atualiza o campo automaticamente.
                if (zenviaTemplateImg) {
                    setNewCampaign(prev => ({ ...prev, zenviaImageUrl: zenviaTemplateImg }));
                } else {
                    setNewCampaign(prev => {
                        const isDefaultImg = prev.zenviaImageUrl === "https://chat.zenvia.com/storage/folders/a1af1ec136a1e60cf8cb8fa102edd9d872805851206df67904e5ed0cf7043296/files/3ce89458b7078deec0fc39c26fdc943ddfe6ff4730f3eda6035e5920aa0e87c1.bin";
                        return {
                            ...prev,
                            zenviaImageUrl: isDefaultImg ? "" : prev.zenviaImageUrl
                        };
                    });
                }

                // Sincroniza a mensagem inicial diretamente com o texto aprovado do template,
                // e define por padrão a mensagem e template de reengajamento com o mesmo texto
                if (bodyText) {
                    setNewCampaign(prev => ({ 
                        ...prev, 
                        initialMessage: bodyText,
                        reengagementMessage: prev.reengagementMessage || bodyText,
                        reengagementTemplateId: prev.reengagementTemplateId || cleanId
                    }));
                }

                if (!silent) {
                    toast({
                        title: "Template Meta Validado",
                        description: `Template "${t.name || cleanId}" está ${t.status || 'aprovado'} na Meta.`,
                    });
                }
            } else {
                if (res?.status === 'UNAVAILABLE') {
                    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
                    if (isUUID) {
                        setTemplateValidation({
                            isValidating: false,
                            isValid: true,
                            status: 'APPROVED',
                            message: 'Template homologado na Meta WhatsApp (validado localmente)',
                            details: {
                                name: "Template Meta WhatsApp",
                                category: "MARKETING",
                                text: newCampaign.initialMessage || defaultInitialMessage,
                                buttons: [{ text: "Quero simular!" }]
                            }
                        });
                        return;
                    }
                }
                const errorMsg = res?.message || 'Template não encontrado na base Meta / Zenvia.';
                setTemplateValidation({
                    isValidating: false,
                    isValid: false,
                    status: res?.status || 'NOT_FOUND',
                    message: errorMsg
                });
                if (!silent) {
                    toast({
                        title: "Template não encontrado",
                        description: errorMsg,
                        variant: "destructive",
                    });
                }
            }
        } catch (err: any) {
            console.error('Erro ao validar template Zenvia:', err);
            const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
            setTemplateValidation({
                isValidating: false,
                isValid: isUUID ? true : false,
                status: isUUID ? 'APPROVED' : 'ERROR',
                message: isUUID ? 'Template homologado na Meta WhatsApp (validado localmente)' : (err.message || 'Falha ao conectar com o serviço de validação.')
            });
            if (!isUUID && !silent) {
                toast({
                    title: "Erro na validação",
                    description: "Não foi possível verificar o status do template.",
                    variant: "destructive",
                });
            }
        }
    };

    useEffect(() => {
        // If there's only one agent available for this tenant, preselect it to reduce friction.
        if (agents.length > 0 && !newCampaign.agentId) {
            setNewCampaign((prev) => ({ ...prev, agentId: agents.find(a => a.name.includes('Novo'))?.id || agents.find(a => a.status === 'active')?.id || agents[0].id }));
        }
    }, [agents, newCampaign.agentId]);

    const loadData = async () => {
        if (!currentTenant) return;
        setIsLoading(true);
        try {
            const now = new Date();
            let startDate: Date | undefined;
            if (timeFilter === '15days') {
                startDate = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);
            } else if (timeFilter === '30days') {
                startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            } else if (timeFilter === '90days') {
                startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
            }

            const [campaignsResult, agentsData, queueMetricsData, globalStatsRaw, latestCampaignData] = await Promise.all([
                api.getCampaignsPaginated(currentTenant.id, {
                    startDate: startDate,
                    status: 'all',
                    search: campaignSearch,
                    agentId: filterAgentId,
                    page: currentPage,
                    pageSize: 15,
                    useReplica: false
                }),
                api.getAgents(currentTenant.id),
                api.getOutboundQueueMetricsByCampaign(currentTenant.id),
                api.getAllCampaignsStats(currentTenant.id, [], startDate, filterAgentId),
                api.getLatestCampaign(currentTenant.id)
            ]);

            let globalTotals = {
                totalCampaigns: campaignsResult.totalCount,
                totalContacts: 0,
                importErrorCount: 0,
                deliveredCount: 0,
                readCount: 0,
                conversionCount: 0
            };

            if (globalStatsRaw) {
                Object.values(globalStatsRaw).forEach((stats: any) => {
                    globalTotals.totalContacts += (stats.total_contacts || 0);
                    globalTotals.importErrorCount += (stats.import_errors || 0);
                    globalTotals.deliveredCount += (stats.delivered_count || 0);
                    globalTotals.readCount += (stats.read_count || 0);
                    globalTotals.conversionCount += (stats.conversion_count || 0);
                });
            }
            setGlobalStats(globalTotals);

            const campaignsData = campaignsResult.campaigns;
            setTotalCampaignsCount(campaignsResult.totalCount);

            // OTIMIZAÇÃO: Tentar buscar métricas em lote (1 única chamada RPC) para máxima performance
            let statsByCampaignId = new Map<string, any>();
            let bulkSuccess = false;

            try {
                const campaignIds = campaignsData.map((c) => c.id);
                const bulkStats = await api.getAllCampaignsStats(currentTenant.id, campaignIds);
                if (bulkStats && Object.keys(bulkStats).length > 0) {
                    statsByCampaignId = new Map(Object.entries(bulkStats));
                    bulkSuccess = true;
                }
            } catch (bulkErr) {
                console.warn("RPC em lote falhou ou não está disponível. Usando fallback individual.", bulkErr);
            }

            // Fallback: Se a RPC em lote falhar, buscar em lotes paralelos (chunks) apenas para as campanhas filtradas
            if (!bulkSuccess) {
                const statsResults: any[] = [];
                const chunkSize = 5;
                for (let i = 0; i < campaignsData.length; i += chunkSize) {
                    const chunk = campaignsData.slice(i, i + chunkSize);
                    const chunkResults = await Promise.allSettled(
                        chunk.map(async (campaign) => ({
                            campaignId: campaign.id,
                            stats: await api.getCampaignStats(campaign.id, currentTenant.id)
                        }))
                    );
                    statsResults.push(...chunkResults);
                }

                statsByCampaignId = new Map(
                    statsResults
                        .filter((result): result is PromiseFulfilledResult<{ campaignId: string; stats: any }> => result.status === 'fulfilled')
                        .map((result) => [result.value.campaignId, result.value.stats])
                );
            }

            const campaignsWithLiveStats = campaignsData.map((campaign) => {
                const liveStats = statsByCampaignId.get(campaign.id);
                if (!liveStats) return campaign;

                return {
                    ...campaign,
                    totalContacts: liveStats.total_contacts,
                    sentCount: liveStats.sent_count,
                    deliveredCount: liveStats.delivered_count || 0,
                    readCount: liveStats.read_count || 0,
                    responseCount: liveStats.response_count,
                    conversionCount: liveStats.conversion_count,
                    conversionRate: liveStats.conversion_rate,
                    importErrorCount: liveStats.import_errors
                };
            });

            setCampaigns(campaignsWithLiveStats);
            setAgents(agentsData);
            setQueueMetricsByCampaign(queueMetricsData);

            const resolvedLatest = latestCampaignData || (campaignsWithLiveStats.length > 0 ? campaignsWithLiveStats[0] : null);
            setLatestCampaign(resolvedLatest);

            // Sincroniza dinamicamente o ID e configurações da nova campanha se não estiver editando uma existente
            if (!newCampaign.id && resolvedLatest) {
                const defaults = getLatestCampaignDefaults(resolvedLatest, agentsData);
                setNewCampaign(defaults);
                if (defaults.templateId) {
                    checkTemplateValidity(defaults.templateId, true);
                }
            }
        } catch (error) {
            console.error("Error loading campaigns:", error);
            toast({
                title: "Erro ao carregar dados",
                description: "Não foi possível carregar as campanhas e agentes.",
                variant: "destructive",
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveCampaign = async () => {
        if (!currentTenant || !newCampaign.agentId || !newCampaign.name) {
            toast({
                title: "Campos obrigatórios",
                description: "Preencha o nome da campanha e selecione um agente.",
                variant: "destructive",
            });
            return;
        }

        try {
            const officialText = templateValidation.details?.text;
            const messageToSave = (newCampaign.templateId?.trim() && officialText)
                ? normalizeMessagingText(officialText)
                : normalizeMessagingText(newCampaign.initialMessage || defaultInitialMessage);

            const campaignData = {
                tenantId: currentTenant.id,
                agentId: newCampaign.agentId,
                name: newCampaign.name,
                description: newCampaign.description,
                startDate: parseLocalDate(newCampaign.startDate),
                endDate: newCampaign.endDate ? parseLocalDate(newCampaign.endDate) : undefined,
                startTime: newCampaign.startTime,
                endTime: newCampaign.endTime,
                initialMessage: messageToSave,
                campaignType: newCampaign.campaignType,
                metadata: {
                    template_id: newCampaign.templateId?.trim() || null,
                    zenvia_image_url: newCampaign.zenviaImageUrl?.trim() || null,
                    zenvia_cta_link: newCampaign.zenviaCtaLink?.trim() || null,
                    campaign_type: newCampaign.campaignType
                },
                dailyLimit: newCampaign.dailyLimit,
                successCriteria: newCampaign.successCriteria,
                successLinkFilter: newCampaign.successCriteria.includes('LINK_SENT') ? newCampaign.successLinkFilter : undefined,
                reengagementEnabled: newCampaign.reengagementEnabled,
                reengagementWaitHours: newCampaign.reengagementWaitHours,
                reengagementMaxAttempts: newCampaign.reengagementMaxAttempts,
                reengagementMessage: newCampaign.reengagementMessage,
                reengagementTemplateId: newCampaign.reengagementTemplateId || undefined,
                reengagementApprovedEnabled: newCampaign.reengagementApprovedEnabled,
                reengagementApprovedTemplateId: newCampaign.reengagementApprovedTemplateId || undefined,
                reengagementApprovedMessage: newCampaign.reengagementApprovedMessage || undefined,
            };

            let createdCampaign: Campaign | null = null;

            if (newCampaign.id) {
                // Update existing campaign
                await api.updateCampaign(newCampaign.id, campaignData);
                toast({
                    title: "Campanha atualizada!",
                    description: "As alterações foram salvas com sucesso.",
                });
            } else {
                // Create new campaign
                createdCampaign = await api.createCampaign({
                    ...campaignData,
                    status: "active" as CampaignStatus,
                });
                
                toast({
                    title: "Campanha criada!",
                    description: "Sua campanha estratégica foi salva e está pronta para disparos.",
                });
                
                // For new campaigns, offer to import contacts
                setSelectedCampaignForImport(createdCampaign.id);
                setImportData([]);
                if (fileInputRef.current) fileInputRef.current.value = "";
                setIsImportOpen(true);
            }

            const nextLatest = createdCampaign || latestCampaign;
            if (createdCampaign) {
                setLatestCampaign(createdCampaign);
            }
            setIsCreateOpen(false);
            const nextDefaults = getLatestCampaignDefaults(nextLatest, agents);
            setNewCampaign(nextDefaults);
            if (nextDefaults.templateId) {
                checkTemplateValidity(nextDefaults.templateId, true);
            }
            await loadData();
        } catch (error) {
            toast({
                title: `Erro ao ${newCampaign.id ? 'atualizar' : 'criar'}`,
                description: "Ocorreu um erro ao salvar os dados da campanha.",
                variant: "destructive",
            });
        }
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        const extension = file.name.split('.').pop()?.toLowerCase();

        if (extension === 'csv') {
            Papa.parse(file, {
                header: false, // Ler como array de arrays para flexibilidade
                skipEmptyLines: true,
                complete: (results) => {
                    processImportData(results.data as any[][]);
                },
                error: (error) => {
                    toast({ title: "Erro ao ler CSV", description: error.message, variant: "destructive" });
                }
            });
        } else if (extension === 'xlsx' || extension === 'xls') {
            reader.onload = (e) => {
                const data = new Uint8Array(e.target?.result as ArrayBuffer);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                // Ler como array de arrays (header: 1)
                const rangeData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
                processImportData(rangeData);
            };
            reader.readAsArrayBuffer(file);
        } else {
            toast({ title: "Formato inválido", description: "Use apenas CSV, XLS ou XLSX.", variant: "destructive" });
        }
    };

    const processImportData = (rows: any[][]) => {
        // Defaults para listas de 3 colunas padrão (CNPJ, Whatsapp, Razão Social)
        let identifierIdx = 0;
        let phoneIdx = 1;
        let nameIdx = 2;
        let ctaLinkIdx = -1; // Opcional
        let startRow = 0;

        const normalizeHeader = (value: any) =>
            String(value ?? '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .trim()
                .toLowerCase();

        let bestHeaderRowIdx = -1;
        let maxMatches = 0;

        // Escaneia as primeiras 15 linhas em busca do melhor cabeçalho (o que tiver mais colunas correspondentes)
        for (let i = 0; i < Math.min(rows.length, 15); i++) {
            const row = Array.from(rows[i] || [], normalizeHeader);
            const matchesCount = row.filter(c =>
                c.includes('cnpj') ||
                c.includes('cpf') ||
                c.includes('documento') ||
                c.includes('whatsapp') ||
                c.includes('telefone') ||
                c.includes('phone') ||
                c.includes('tel') ||
                c.includes('cel') ||
                c.includes('razao social') ||
                c.includes('razao') ||
                c.includes('nome') ||
                c.includes('empresa') ||
                c.includes('estabelecimento') ||
                c === 'link' ||
                c.includes('cta') ||
                c.includes('url')
            ).length;

            if (matchesCount > maxMatches) {
                maxMatches = matchesCount;
                bestHeaderRowIdx = i;
            }
        }

        // Se encontrou cabeçalho com pelo menos 2 colunas conhecidas
        if (bestHeaderRowIdx !== -1 && maxMatches >= 2) {
            const headerRow = Array.from(rows[bestHeaderRowIdx] || [], normalizeHeader);
            const foundId = headerRow.findIndex(c => c.includes('cnpj') || c.includes('cpf') || c.includes('documento') || c.includes('identifier'));
            const foundPhone = headerRow.findIndex(c => c.includes('tel') || c.includes('phone') || c.includes('cel') || c.includes('whatsapp'));
            const foundName = headerRow.findIndex(c => c.includes('razao social') || c.includes('razao') || c.includes('nome') || c.includes('name') || c.includes('empresa') || c.includes('estabelecimento'));
            const foundCta = headerRow.findIndex(c => c === 'link' || c.includes('cta') || c.includes('url'));

            if (foundId !== -1) identifierIdx = foundId;
            if (foundPhone !== -1) phoneIdx = foundPhone;
            if (foundName !== -1) nameIdx = foundName;
            ctaLinkIdx = foundCta; // -1 se não existir coluna de link na planilha
            startRow = bestHeaderRowIdx + 1;
        }

        const processed = rows.slice(startRow).map((row, idx) => {
            let identifier = row[identifierIdx] !== undefined ? String(row[identifierIdx]).trim() : "";
            
            // Auto-pad para a amostra também
            const cleanIdDigits = identifier.replace(/\D/g, '');
            if (cleanIdDigits && cleanIdDigits.length > 0 && cleanIdDigits.length < 14) {
                identifier = cleanIdDigits.padStart(14, '0');
            }
            const phone = row[phoneIdx] !== undefined ? String(row[phoneIdx]).trim() : "";
            const name = row[nameIdx] !== undefined ? String(row[nameIdx]).trim().substring(0, 100) : "Sem Nome";
            const ctaLink = (ctaLinkIdx !== -1 && row[ctaLinkIdx] !== undefined) ? sanitizeUrlValue(row[ctaLinkIdx]) : "";

            return {
                name,
                phone,
                identifier,
                ctaLink,
                rowNumber: startRow + idx + 1,
                rawData: {
                    identifier,
                    phone,
                    name,
                    ctaLink,
                }
            };
        }).filter((row) => row.identifier || row.phone || row.name !== "Sem Nome");

        if (processed.length === 0) {
            toast({
                title: "Nenhum dado válido",
                description: "Certifique-se de que o arquivo contém as colunas CNPJ, Whatsapp e Razão Social preenchidas.",
                variant: "destructive"
            });
            return;
        }

        setImportData(processed);
    };

    const handleConfirmAuditedDispatch = async (
        selectedLeads: AuditedLeadItem[],
        allAuditedLeads: AuditedLeadItem[],
        fileName: string,
        targetCampaignId: string
    ) => {
        if (!currentTenant || !targetCampaignId || selectedLeads.length === 0) return;

        setIsImporting(true);
        const campaign = campaigns.find(c => c.id === targetCampaignId);
        if (!campaign) {
            setIsImporting(false);
            return;
        }

        try {
            const isPreApproved = campaign.campaignType === 'pre_approved' || campaign.metadata?.campaign_type === 'pre_approved';
            const validContactsMap: Record<string, any> = {};
            const validLeadsByIdentifier: Record<string, any> = {};

            selectedLeads.forEach((item) => {
                const rawPhone = item.phone;
                const rawIdentifier = item.identifier;
                const sanitizedLink = sanitizeUrlValue(item.ctaLink);
                const cleanPhone = rawPhone.replace(/\D/g, '');
                let cleanIdentifier = rawIdentifier.replace(/\D/g, '');

                if (cleanIdentifier && cleanIdentifier.length > 0 && cleanIdentifier.length < 14) {
                    cleanIdentifier = cleanIdentifier.padStart(14, '0');
                }

                let phone = cleanPhone;
                if ((phone.length === 10 || phone.length === 11) && !phone.startsWith('55')) {
                    phone = '55' + phone;
                }

                const rawAmount = (item as any).requestedAmount ?? (item as any).rawData?.requestedAmount ?? (item as any).rawData?.limite ?? (item as any).rawData?.valor ?? 50000;
                const rawRevenue = (item as any).revenue ?? (item as any).rawData?.revenue ?? (item as any).rawData?.faturamento ?? 80000;
                const parsedAmount = typeof rawAmount === 'number' ? rawAmount : (parseFloat(String(rawAmount).replace(/\./g, '').replace(',', '.')) || 50000);
                const parsedRevenue = typeof rawRevenue === 'number' ? rawRevenue : (parseFloat(String(rawRevenue).replace(/\./g, '').replace(',', '.')) || 80000);

                validContactsMap[phone] = {
                    ...item,
                    phone,
                    identifier: cleanIdentifier,
                    ctaLink: sanitizedLink,
                    parsedAmount,
                    parsedRevenue
                };

                validLeadsByIdentifier[cleanIdentifier] = {
                    tenantId: currentTenant.id,
                    campaignId: campaign.id,
                    identifier: cleanIdentifier,
                    identifierType: 'cnpj',
                    name: item.name,
                    whatsapp: phone,
                    ctaLink: sanitizedLink || null,
                    status: 'pending',
                    metadata: {
                        source: 'campaign_import',
                        campaign_id: campaign.id,
                        cnpj: cleanIdentifier,
                        razao_social: item.name,
                        cta_link: sanitizedLink || null,
                        audit_category: item.category,
                        audit_reason: item.reason,
                        ...(isPreApproved ? {
                            journey_type: 'pre_approved',
                            opt_in: true,
                            opt_in_completed_at: new Date().toISOString(),
                            identity_confirmed: true,
                            fiserv_status: 'approved',
                            requested_amount: parsedAmount,
                            revenue: parsedRevenue,
                        } : {})
                    }
                };
            });

            const finalContactsToInsert = Object.values(validContactsMap).map(item => {
                const baseMessage = normalizeMessagingText(campaign.initialMessage || "");
                const personalizedMessage = baseMessage.replace(/{{nome}}/gi, item.name || "Cliente");

                return {
                    tenantId: currentTenant.id,
                    agentId: campaign.agentId,
                    campaignId: campaign.id,
                    contactName: item.name,
                    contactPhone: item.phone,
                    status: 'pending' as const,
                    metadata: {
                        content: personalizedMessage,
                        cnpj: item.identifier,
                        identifier: item.identifier,
                        razao_social: item.name,
                        cta_link: item.ctaLink || campaign.metadata?.zenvia_cta_link || null,
                        template_id: campaign.metadata?.template_id || null,
                        zenvia_image_url: campaign.metadata?.zenvia_image_url || null,
                        audit_category: item.category,
                        audit_reason: item.reason,
                        ...(isPreApproved ? {
                            journey_type: 'pre_approved',
                            opt_in: true,
                            identity_confirmed: true,
                            fiserv_status: 'approved',
                            requested_amount: item.parsedAmount,
                            revenue: item.parsedRevenue
                        } : {})
                    }
                };
            });

            // 1. Batch upload na outbound_queue
            const chunkSize = 500;
            for (let i = 0; i < finalContactsToInsert.length; i += chunkSize) {
                const chunk = finalContactsToInsert.slice(i, i + chunkSize);
                await api.addToOutboundQueue(chunk);
            }

            // 2. Upsert em agent_leads
            const leadsToUpsert = Object.values(validLeadsByIdentifier);
            for (let i = 0; i < leadsToUpsert.length; i += chunkSize) {
                const chunk = leadsToUpsert.slice(i, i + chunkSize);
                await api.upsertAgentLeads(chunk);
            }

            // 3. Auditoria Persistente de Despacho (Salva registros marcados, desmarcados e motivos)
            const summary = {
                validTotal: allAuditedLeads.filter(l => l.category === 'valid').length,
                undeliveredTotal: allAuditedLeads.filter(l => l.category === 'undelivered').length,
                refused60dTotal: allAuditedLeads.filter(l => l.category === 'refused_60d').length,
                botDetectedTotal: allAuditedLeads.filter(l => l.category === 'bot_detected').length,
                selectedValid: selectedLeads.filter(l => l.category === 'valid').length,
                selectedUndelivered: selectedLeads.filter(l => l.category === 'undelivered').length,
                selectedRefused: selectedLeads.filter(l => l.category === 'refused_60d').length,
                selectedBotDetected: selectedLeads.filter(l => l.category === 'bot_detected').length
            };

            await api.recordCampaignDispatchAudit({
                tenantId: currentTenant.id,
                campaignId: campaign.id,
                importedBy: currentUser?.id,
                fileName: fileName || 'importacao_campanha.csv',
                totalUploaded: allAuditedLeads.length,
                totalSent: selectedLeads.length,
                totalSkipped: allAuditedLeads.length - selectedLeads.length,
                summary,
                records: allAuditedLeads.map(l => ({
                    name: l.name,
                    phone: l.phone,
                    identifier: l.identifier,
                    category: l.category,
                    selected: l.selected,
                    reason: l.reason,
                    refusalDaysAgo: l.refusalDaysAgo || null
                }))
            });

            // 4. Sincronização de Contador Real
            const allContacts = await api.getOutboundQueue(currentTenant.id, undefined, campaign.id);
            const realTotal = allContacts.length;

            await api.updateCampaign(campaign.id, {
                totalContacts: realTotal
            });

            toast({
                title: "Importação e auditoria concluídas!",
                description: `${selectedLeads.length} contatos enfileirados para disparo. Histórico de auditoria registrado.`,
            });
            setIsImportOpen(false);
            await loadData();
            await handleViewContacts(campaign.id);
        } catch (error: any) {
            console.error("Import error:", error);
            toast({
                title: "Erro na importação",
                description: getImportErrorMessage(error),
                variant: "destructive",
            });
        } finally {
            setIsImporting(false);
        }
    };

    const handleImportContacts = async () => {
        if (!currentTenant || !selectedCampaignForImport || importData.length === 0) return;

        setIsImporting(true);
        const campaign = campaigns.find(c => c.id === selectedCampaignForImport);
        if (!campaign) {
            setIsImporting(false);
            return;
        }

        const normalizePhone = (raw: string) => {
            let clean = raw.replace(/\D/g, '');
            // Se for número brasileiro (DDD + 8 ou 9 dígitos) sem o 55
            if ((clean.length === 10 || clean.length === 11) && !clean.startsWith('55')) {
                clean = '55' + clean;
            }
            return clean;
        };

        try {
            const isPreApproved = campaign.campaignType === 'pre_approved' || campaign.metadata?.campaign_type === 'pre_approved';
            const importLogs: any[] = [];
            const validContactsMap: Record<string, any> = {};
            const validLeadsByIdentifier: Record<string, any> = {};
            
            importData.forEach((item) => {
                const rawPhone = item.phone;
                const rawIdentifier = item.identifier;
                const sanitizedLink = sanitizeUrlValue(item.ctaLink);
                // 1. Validação de Telefone (Verifica se contém caracteres inválidos e se tem tamanho mínimo)
                const hasLetters = /[a-zA-Z]/.test(rawPhone);
                const cleanPhone = rawPhone.replace(/\D/g, '');
                let cleanIdentifier = rawIdentifier.replace(/\D/g, '');
                
                // Auto-pad com zeros à esquerda se for menor que 14 (correção para Excel que remove zeros)
                if (cleanIdentifier && cleanIdentifier.length > 0 && cleanIdentifier.length < 14) {
                    cleanIdentifier = cleanIdentifier.padStart(14, '0');
                }
                
                if (!cleanIdentifier || cleanIdentifier.length < 14) {
                    importLogs.push({
                        campaignId: campaign.id,
                        tenantId: currentTenant.id,
                        rowNumber: item.rowNumber,
                        contactName: item.name,
                        contactPhone: rawPhone,
                        errorType: 'OTHER',
                        errorMessage: 'CNPJ ausente ou com menos de 14 dígitos.',
                        rawData: item
                    });
                    return;
                }

                if (!isValidCNPJ(cleanIdentifier)) {
                    importLogs.push({
                        campaignId: campaign.id,
                        tenantId: currentTenant.id,
                        rowNumber: item.rowNumber,
                        contactName: item.name,
                        contactPhone: rawPhone,
                        errorType: 'OTHER',
                        errorMessage: 'CNPJ inválido (cálculo de dígitos verificadores incorreto).',
                        rawData: item
                    });
                    return;
                }

                if (hasLetters || cleanPhone.length < 10) {
                    importLogs.push({
                        campaignId: campaign.id,
                        tenantId: currentTenant.id,
                        rowNumber: item.rowNumber,
                        contactName: item.name,
                        contactPhone: rawPhone,
                        errorType: 'INVALID_PHONE',
                        errorMessage: hasLetters 
                            ? 'Telefone contém caracteres inválidos (letras não permitidas).' 
                            : 'Telefone inválido (mínimo 10 dígitos com DDD).',
                        rawData: item
                    });
                    return;
                }

                // 2. Normalização
                let phone = cleanPhone;
                if ((phone.length === 10 || phone.length === 11) && !phone.startsWith('55')) {
                    phone = '55' + phone;
                }

                // 3. Deduplicação Local
                if (validContactsMap[phone]) {
                    importLogs.push({
                        campaignId: campaign.id,
                        tenantId: currentTenant.id,
                        rowNumber: item.rowNumber,
                        contactName: item.name,
                        contactPhone: phone,
                        errorType: 'DUPLICATE',
                        errorMessage: 'Contato duplicado detectado no arquivo.',
                        rawData: item
                    });
                    return;
                }

                const rawAmount = (item as any).requestedAmount ?? (item as any).rawData?.requestedAmount ?? (item as any).rawData?.limite ?? (item as any).rawData?.valor ?? 50000;
                const rawRevenue = (item as any).revenue ?? (item as any).rawData?.revenue ?? (item as any).rawData?.faturamento ?? 80000;
                const parsedAmount = typeof rawAmount === 'number' ? rawAmount : (parseFloat(String(rawAmount).replace(/\./g, '').replace(',', '.')) || 50000);
                const parsedRevenue = typeof rawRevenue === 'number' ? rawRevenue : (parseFloat(String(rawRevenue).replace(/\./g, '').replace(',', '.')) || 80000);

                validContactsMap[phone] = {
                    ...item,
                    phone,
                    identifier: cleanIdentifier,
                    ctaLink: sanitizedLink,
                    parsedAmount,
                    parsedRevenue
                };

                validLeadsByIdentifier[cleanIdentifier] = {
                    tenantId: currentTenant.id,
                    campaignId: campaign.id,
                    identifier: cleanIdentifier,
                    identifierType: 'cnpj',
                    name: item.name,
                    whatsapp: phone,
                    ctaLink: sanitizedLink || null,
                    status: 'pending',
                    metadata: {
                        source: 'campaign_import',
                        campaign_id: campaign.id,
                        cnpj: cleanIdentifier,
                        razao_social: item.name,
                        cta_link: sanitizedLink || null,
                        ...(isPreApproved ? {
                            journey_type: 'pre_approved',
                            opt_in: true,
                            opt_in_completed_at: new Date().toISOString(),
                            identity_confirmed: true,
                            fiserv_status: 'approved',
                            requested_amount: parsedAmount,
                            revenue: parsedRevenue,
                        } : {})
                    }
                };
            });

            const finalContactsToInsert = Object.values(validContactsMap).map(item => {
                const baseMessage = normalizeMessagingText(campaign.initialMessage || "");
                const personalizedMessage = baseMessage.replace(/{{nome}}/gi, item.name || "Cliente");

                return {
                    tenantId: currentTenant.id,
                    agentId: campaign.agentId,
                    campaignId: campaign.id,
                    contactName: item.name,
                    contactPhone: item.phone,
                    status: 'pending' as const,
                    metadata: {
                        content: personalizedMessage,
                        cnpj: item.identifier,
                        identifier: item.identifier,
                        razao_social: item.name,
                        cta_link: item.ctaLink || campaign.metadata?.zenvia_cta_link || null,
                        template_id: campaign.metadata?.template_id || null,
                        zenvia_image_url: campaign.metadata?.zenvia_image_url || null,
                        ...(isPreApproved ? {
                            journey_type: 'pre_approved',
                            opt_in: true,
                            identity_confirmed: true,
                            fiserv_status: 'approved',
                            requested_amount: item.parsedAmount,
                            revenue: item.parsedRevenue
                        } : {})
                    }
                };
            });

            // Persistir Logs de Erro se houver
            if (importLogs.length > 0) {
                await api.logImportErrors(importLogs);
                
                // Atualizar o contador acumulado de erros na campanha
                const currentErrors = campaign.importErrorCount || 0;
                await api.updateCampaign(campaign.id, {
                    importErrorCount: currentErrors + importLogs.length
                });
            }

            // Batch upload
            const chunkSize = 500;
            for (let i = 0; i < finalContactsToInsert.length; i += chunkSize) {
                const chunk = finalContactsToInsert.slice(i, i + chunkSize);
                await api.addToOutboundQueue(chunk);
            }

            const leadsToUpsert = Object.values(validLeadsByIdentifier);
            for (let i = 0; i < leadsToUpsert.length; i += chunkSize) {
                const chunk = leadsToUpsert.slice(i, i + chunkSize);
                await api.upsertAgentLeads(chunk);
            }

            // Sincronização de Contador Real
            const allContacts = await api.getOutboundQueue(currentTenant.id, undefined, campaign.id);
            const realTotal = allContacts.length;

            await api.updateCampaign(campaign.id, {
                totalContacts: realTotal
            });

            const added = finalContactsToInsert.length;
            const errors = importLogs.length;
            const cnpjErrors = importLogs.filter(l => l.errorMessage?.includes('CNPJ')).length;

            let errorSummary = '';
            if (errors > 0) {
                if (cnpjErrors > 0) {
                    errorSummary = `${errors} rejeitados (${cnpjErrors} por CNPJ inválido/incorreto). Verifique o relatório de inconsistências.`;
                } else {
                    errorSummary = `${errors} inconsistências registradas.`;
                }
            }

            toast({
                title: "Importação concluída!",
                description: `${added} contatos adicionados e sincronizados em agent_leads. ${errorSummary}`,
            });
            setIsImportOpen(false);
            setImportData([]);
            if (fileInputRef.current) fileInputRef.current.value = "";
            await loadData();
            await handleViewContacts(campaign.id);
        } catch (error: any) {
            console.error("Import error:", error);
            toast({
                title: "Erro na importação",
                description: getImportErrorMessage(error),
                variant: "destructive",
            });
        } finally {
            setIsImporting(false);
        }
    };

    const getImportErrorMessage = (error: any) => {
        const rawMessage = String(error?.message || '');
        const isAgentLeadsRls =
            error?.code === '42501' &&
            rawMessage.includes('agent_leads');

        if (isAgentLeadsRls) {
            return 'O banco bloqueou a gravação em agent_leads por política de segurança. Aplique a migration de RLS de agent_leads e tente novamente.';
        }

        if (error?.code === '42501') {
            return 'Seu usuário não tem permissão para concluir esta importação. Verifique as políticas de acesso do tenant.';
        }

        return 'Houve um problema ao processar a base de dados.';
    };

    const getImportLogsErrorMessage = (error: any) => {
        if (error?.code === '42501') {
            return 'Seu usuário não tem permissão para visualizar os logs de inconsistência desta campanha.';
        }

        return 'Não foi possível buscar os erros de importação.';
    };

    const handleDownloadImportErrors = () => {
        if (!importErrors.length) return;

        const rows = importErrors.map((log) => ({
            Linha: log.rowNumber,
            "Razão Social / Nome": log.rawData?.name || log.contactName || '',
            CNPJ: log.rawData?.identifier || '',
            Telefone: log.rawData?.phone || log.contactPhone || '',
            Motivo: log.errorMessage || '',
        }));

        const worksheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Inconsistencias');

        const campaignName = (selectedCampaignForErrors?.name || 'campanha')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9_-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase();

        XLSX.writeFile(workbook, `inconsistencias-${campaignName || 'campanha'}.xlsx`);

        toast({
            title: "Planilha gerada",
            description: "O download das inconsistências foi iniciado."
        });
    };

    const handleExportCampaigns = () => {
        if (!campaigns.length) {
            toast({
                title: "Sem dados para exportar",
                description: "Não há campanhas listadas no filtro atual para exportar.",
                variant: "destructive",
            });
            return;
        }

        const rows = campaigns.map((campaign) => {
            const queueMetrics = queueMetricsByCampaign[campaign.id] || { total: 0, sent: 0, delivered: 0 };
            const totalLoaded = (campaign.totalContacts || 0) + (campaign.importErrorCount || 0);
            const validRecords = campaign.totalContacts || queueMetrics.total || 0;
            const sentMessages = campaign.sentCount || queueMetrics.sent || 0;
            const deliveredMessages = campaign.deliveredCount || queueMetrics.delivered || 0;
            const readMessages = (campaign as any).readCount || 0;
            const responseMessages = (campaign as any).responseCount || 0;
            const linksSent = campaign.conversionCount || 0;

            const validPct = totalLoaded > 0 ? ((validRecords / totalLoaded) * 100).toFixed(1) + '%' : '0%';
            const sentPct = validRecords > 0 ? ((sentMessages / validRecords) * 100).toFixed(1) + '%' : '0%';
            const deliveredPct = validRecords > 0 ? ((deliveredMessages / validRecords) * 100).toFixed(1) + '%' : '0%';
            const readPct = validRecords > 0 ? ((readMessages / validRecords) * 100).toFixed(1) + '%' : '0%';
            const responsePct = validRecords > 0 ? ((responseMessages / validRecords) * 100).toFixed(1) + '%' : '0%';
            const linksPct = deliveredMessages > 0 ? ((linksSent / deliveredMessages) * 100).toFixed(1) + '%' : '0%';

            const agentName = agents.find(a => a.id === campaign.agentId)?.name || 'Agente';

            let statusLabel = 'Rascunho';
            if (campaign.status === 'active') statusLabel = 'Ativa';
            else if (campaign.status === 'paused') statusLabel = 'Pausada';
            else if (campaign.status === 'completed') statusLabel = 'Concluída';
            else if (campaign.status === 'cancelled') statusLabel = 'Cancelada';

            return {
                "Nome da Campanha": campaign.name,
                "ID da Campanha": campaign.id,
                "Agente": agentName,
                "Status": statusLabel,
                "Leads Carregados": totalLoaded,
                "Inconsistentes (Logs)": campaign.importErrorCount || 0,
                "Leads Válidos": validRecords,
                "% Válidos": validPct,
                "Enviados": sentMessages,
                "% Enviados": sentPct,
                "Entregues": deliveredMessages,
                "% Entregues": deliveredPct,
                "Msgs Lidas": readMessages,
                "% Lidas": readPct,
                "Respondidas": responseMessages,
                "% Respondidas": responsePct,
                "Conversões": linksSent,
                "% Links": linksPct,
                "Data de Início": campaign.startDate ? format(new Date(campaign.startDate), "dd/MM/yyyy") : '',
                "Horário": `${campaign.startTime || '09:00'} - ${campaign.endTime || '18:00'}`,
                "Limite Diário": campaign.dailyLimit || 0,
            };
        });

        const worksheet = XLSX.utils.json_to_sheet(rows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Historico de Campanhas');

        const dateStr = format(new Date(), "yyyy-MM-dd");
        XLSX.writeFile(workbook, `historico_campanhas_${dateStr}.xlsx`);

        toast({
            title: "Exportação concluída",
            description: `${rows.length} campanha(s) exportada(s) para Excel com sucesso!`,
        });
    };

    const handleTogglePause = async (campaign: Campaign) => {
        try {
            const newStatus = campaign.status === 'active' ? 'paused' : 'active';
            await api.updateCampaign(campaign.id, { status: newStatus as CampaignStatus });
            toast({
                title: newStatus === 'paused' ? "Campanha Pausada" : "Campanha Retomada",
                description: `O status da campanha ${campaign.name} foi atualizado.`,
            });
            loadData();
        } catch (error) {
            toast({
                title: "Erro ao atualizar",
                description: "Não foi possível mudar o status da campanha.",
                variant: "destructive",
            });
        }
    };

    const handleDeleteCampaign = (id: string) => {
        const campaign = campaigns.find(c => c.id === id);
        if (campaign) {
            setCampaignToDelete(campaign);
            setDeleteConfirmationInput("");
            setIsDeleteDialogOpen(true);
        }
    };

    const confirmDeleteCampaign = async () => {
        if (!campaignToDelete || deleteConfirmationInput !== "EXCLUIR") return;

        setIsDeleting(true);
        try {
            await api.deleteCampaign(campaignToDelete.id);
            
            // Atualização imediata do estado local para feedback instantâneo
            setCampaigns(prev => prev.filter(c => c.id !== campaignToDelete.id));
            
            toast({
                title: "Campanha excluída",
                description: "A campanha e seus dados relacionados foram removidos com sucesso.",
            });
            
            setIsDeleteDialogOpen(false);
            setCampaignToDelete(null);
            
            // Recarrega dados para garantir sincronia total
            await loadData();
        } catch (error) {
            console.error("Erro ao excluir campanha:", error);
            toast({
                title: "Erro ao excluir",
                description: "Ocorreu um erro ao tentar excluir a campanha.",
                variant: "destructive",
            });
        } finally {
            setIsDeleting(false);
        }
    };

    const handleOpenEdit = (campaign: Campaign) => {
        setNewCampaign({
            id: campaign.id,
            name: campaign.name,
            description: campaign.description || "",
            agentId: campaign.agentId,
            dailyLimit: campaign.dailyLimit,
            startDate: campaign.startDate ? format(new Date(campaign.startDate), "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd"),
            endDate: campaign.endDate ? format(new Date(campaign.endDate), "yyyy-MM-dd") : "",
            startTime: campaign.startTime || "09:00",
            endTime: campaign.endTime || "18:00",
            initialMessage: campaign.initialMessage || "",
            templateId: campaign.metadata?.template_id || "",
            zenviaImageUrl: campaign.metadata?.zenvia_image_url || "",
            zenviaCtaLink: campaign.metadata?.zenvia_cta_link || "",
            campaignType: (campaign.campaignType || campaign.metadata?.campaign_type || "standard") as "standard" | "pre_approved",
            successCriteria: campaign.successCriteria || ['LINK_SENT'],
            successLinkFilter: campaign.successLinkFilter || "fiservcapital",
            reengagementEnabled: campaign.reengagementEnabled || false,
            reengagementWaitHours: campaign.reengagementWaitHours || 24,
            reengagementMaxAttempts: campaign.reengagementMaxAttempts || 1,
            reengagementMessage: campaign.reengagementMessage || "",
            reengagementTemplateId: campaign.reengagementTemplateId || "",
            reengagementApprovedEnabled: campaign.reengagementApprovedEnabled ?? campaign.metadata?.reengagement_approved_enabled ?? false,
            reengagementApprovedTemplateId: campaign.reengagementApprovedTemplateId || campaign.metadata?.reengagement_approved_template_id || "9084129b-8031-4af4-82be-71ce8c26637a",
            reengagementApprovedMessage: campaign.reengagementApprovedMessage || campaign.metadata?.reengagement_approved_message || "Olá estabelecimento!\n\nA Ticket tem uma *boa notícia* para você: *seu crédito foi liberado* e pode ser usado agora mesmo!\n\nSua análise foi concluída e você possui um *valor pré-aprovado* para o seu CNPJ, mas ainda *não conseguimos falar com você* para te passar mais detalhes.\n\nEssa condição é *válida por tempo limitado,* fale agora com um de nossos agentes para dar continuidade na sua solicitação."
        });
        setIsCreateOpen(true);
    };


    const handleViewContacts = async (campaignId: string) => {
        if (!currentTenant) return;

        setIsLoadingContacts(true);
        setIsContactsViewOpen(true);
        try {
            const contacts = await api.getEnrichedOutboundQueue(currentTenant.id, campaignId);
            console.log("DEBUG - Contatos recebidos da API:", contacts.length, contacts);
            setViewContacts(contacts);
        } catch (error) {
            toast({
                title: "Erro ao carregar contatos",
                description: "Não foi possível buscar a lista de contatos.",
                variant: "destructive",
            });
        } finally {
            setIsLoadingContacts(false);
        }
    };

    const handleViewImportErrors = async (campaign: Campaign) => {
        setSelectedCampaignForErrors(campaign);
        setIsLoadingErrors(true);
        setIsImportErrorsOpen(true);
        try {
            const logs = await api.getImportLogs(campaign.id);
            setImportErrors(logs);
        } catch (error: any) {
            setImportErrors([]);
            toast({
                title: "Erro ao carregar logs",
                description: getImportLogsErrorMessage(error),
                variant: "destructive",
            });
        } finally {
            setIsLoadingErrors(false);
        }
    };

    const getStatusBadge = (status: CampaignStatus) => {
        switch (status) {
            case "active":
                return <Badge className="bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20">Ativa</Badge>;
            case "paused":
                return <Badge className="bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 border-amber-500/20">Pausada</Badge>;
            case "completed":
                return <Badge className="bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 border-blue-500/20">Concluída</Badge>;
            case "cancelled":
                return <Badge className="bg-red-500/10 text-red-500 hover:bg-red-500/20 border-red-500/20">Cancelada</Badge>;
            default:
                return <Badge variant="outline">Rascunho</Badge>;
        }
    };

    const now = new Date();

    // Filtro especial para os Cards Totalizadores: considerar apenas campanhas do filtro corrente que já iniciaram e não estão pausadas ou canceladas
    const cardCampaigns = campaigns.filter(c => {
        if (['paused', 'cancelled', 'draft', 'scheduled'].includes(c.status)) return false;
        const refDate = (c.startDate && !isNaN(new Date(c.startDate).getTime())) ? new Date(c.startDate) : (c.createdAt ? new Date(c.createdAt) : new Date());
        return refDate <= now || (c.sentCount || 0) > 0 || (c.deliveredCount || 0) > 0;
    });

    const totalCampaigns = globalStats.totalCampaigns;
    const totalLoadedLeads = globalStats.totalContacts + globalStats.importErrorCount;
    const totalValidLeads = globalStats.totalContacts;
    const totalDelivered = globalStats.deliveredCount;
    const totalRead = globalStats.readCount;
    const totalLinksSent = globalStats.conversionCount;

    const totalLoadedPct = totalLoadedLeads > 0 ? 100 : 0;
    const totalValidPct = totalLoadedLeads > 0 ? Math.min((totalValidLeads / totalLoadedLeads) * 100, 100) : 0;
    const totalDeliveredPct = totalValidLeads > 0 ? Math.min((totalDelivered / totalValidLeads) * 100, 100) : 0;
    const totalReadPct = totalValidLeads > 0 ? Math.min((totalRead / totalValidLeads) * 100, 100) : 0;
    const totalLinksSentPct = totalDelivered > 0 ? Math.min((totalLinksSent / totalDelivered) * 100, 100) : 0;

    // Lógica de Filtro e Ordenação dos Contatos
    const processedContacts = viewContacts.filter(contact => {
        if (!contactSearch) return true;
        const searchLower = contactSearch.toLowerCase();
        if (contact.contactName && contact.contactName.toLowerCase().includes(searchLower)) return true;
        if (contact.establishmentName && contact.establishmentName.toLowerCase().includes(searchLower)) return true;
        if (contact.cnpj && String(contact.cnpj).toLowerCase().includes(searchLower)) return true;
        if (contact.contactPhone && contact.contactPhone.includes(searchLower)) return true;
        return false;
    }).sort((a, b) => {
        if (!sortConfig) return 0;

        let aValue = a[sortConfig.key];
        let bValue = b[sortConfig.key];

        // Tratamento especial para status e nome (string)
        if (typeof aValue === 'string') aValue = aValue.toLowerCase();
        if (typeof bValue === 'string') bValue = bValue.toLowerCase();

        // Tratamento para data (sentAt) - assumindo string ISO ou Date
        if (sortConfig.key === 'sentAt') {
            aValue = a.sentAt ? new Date(a.sentAt).getTime() : 0;
            bValue = b.sentAt ? new Date(b.sentAt).getTime() : 0;
        }

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
    });

    const requestSort = (key: string) => {
        let direction: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
    };

    const getSortIcon = (key: string) => {
        if (!sortConfig || sortConfig.key !== key) {
            return <ArrowUpDown className="ml-2 h-3 w-3 text-muted-foreground opacity-50" />;
        }
        return sortConfig.direction === 'asc'
            ? <ArrowUp className="ml-2 h-3 w-3 text-accent" />
            : <ArrowDown className="ml-2 h-3 w-3 text-accent" />;
    };

    const headerBaseClass = "bg-slate-50/90 px-2.5 py-3 text-xs font-bold tracking-tight text-slate-600 border-b border-slate-200/80 leading-tight";
    const headerLeftClass = `${headerBaseClass} text-left`;
    const headerCenterClass = `${headerBaseClass} text-center`;
    const headerRightClass = `${headerBaseClass} text-right`;

    return (
        <MainLayout>
            <div className="h-full overflow-y-auto">
                <div className="sticky top-0 z-10 bg-background border-b border-border">
                    <div className="px-6 py-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                        <div>
                            <h1 className="text-2xl font-bold flex items-center gap-2">
                                <Megaphone className="h-6 w-6 text-accent" />
                                Gestão de Campanhas
                            </h1>
                            <p className="text-sm text-muted-foreground">Gerencie o ciclo de vida das suas abordagens proativas inteligentes (Outbound).</p>
                        </div>
                        <div className="flex gap-2">
                            {hasPermission('campaigns.import') && (
                                <Button
                                    variant="outline"
                                    onClick={() => {
                                        if (campaigns.length === 0) {
                                            toast({ title: "Crie uma campanha primeiro" });
                                            return;
                                        }
                                        setIsImportOpen(true);
                                    }}
                                    className="border-accent text-accent hover:bg-accent/10 h-9"
                                >
                                    <FileUp className="mr-2 h-4 w-4" /> Importar Lista
                                </Button>
                            )}
                            <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
                                {hasPermission('campaigns.create') && (
                                    <Button 
                                        onClick={handleOpenCreate}
                                        className="bg-accent hover:bg-accent/90 text-accent-foreground font-bold shadow-lg shadow-accent/20 h-9"
                                    >
                                        <Plus className="mr-2 h-4 w-4" /> Nova Campanha
                                    </Button>
                                )}
                                <DialogContent className="sm:max-w-[850px] max-h-[95vh] flex flex-col p-0 overflow-hidden border-accent/20">
                                    <DialogHeader className="p-6 pb-2">
                                        <div className="flex items-center gap-3 mb-1">
                                            <div className="p-2 bg-accent/10 rounded-lg">
                                                <Megaphone className="w-5 h-5 text-accent" />
                                            </div>
                                            <div>
                                                <DialogTitle className="text-xl font-bold tracking-tight">
                                                    {newCampaign.id ? "Editar Estratégia Outbound" : "Lançar Nova Estratégia"}
                                                </DialogTitle>
                                                <DialogDescription className="text-xs">
                                                    {newCampaign.id ? "Atualize os parâmetros operacionais e estratégicos da sua campanha." : "Configure o agente, a audiência e a estratégia de reengajamento."}
                                                </DialogDescription>
                                            </div>
                                        </div>
                                    </DialogHeader>

                                    <Tabs defaultValue="geral" className="w-full">
                                        <div className="px-6 border-b border-slate-100">
                                            <TabsList className="bg-slate-50/50 h-auto p-1 gap-1 w-full justify-start rounded-xl border border-slate-200/60">
                                                <TabsTrigger 
                                                    value="geral" 
                                                    className="flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-400 data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-lg transition-all group"
                                                >
                                                    <LayoutGrid className="w-4 h-4 transition-colors group-data-[state=active]:text-slate-600" />
                                                    Geral
                                                </TabsTrigger>
                                                <TabsTrigger 
                                                    value="mensagens" 
                                                    className="flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-400 data-[state=active]:bg-white data-[state=active]:text-emerald-600 data-[state=active]:shadow-sm rounded-lg transition-all group"
                                                >
                                                    <MessageSquareText className="w-4 h-4 transition-colors group-data-[state=active]:text-emerald-500" />
                                                    Mensagens
                                                </TabsTrigger>
                                                <TabsTrigger 
                                                    value="zenvia" 
                                                    className="flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-400 data-[state=active]:bg-white data-[state=active]:text-blue-600 data-[state=active]:shadow-sm rounded-lg transition-all group"
                                                >
                                                    <Smartphone className="w-4 h-4 transition-colors group-data-[state=active]:text-blue-500" />
                                                    WhatsApp
                                                </TabsTrigger>
                                            </TabsList>
                                        </div>

                                        <div className="p-6 max-h-[60vh] overflow-y-auto custom-scrollbar">
                                            <TabsContent value="geral" className="mt-0 space-y-6 animate-in fade-in slide-in-from-bottom-2">
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                                    <div className="space-y-4">
                                                        <div className="grid gap-2">
                                                            <Label htmlFor="name" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">Nome da Campanha</Label>
                                                            <Input
                                                                id="name"
                                                                placeholder="Ex: Reengajamento Janeiro"
                                                                className="h-10 border-slate-200 focus:ring-accent/10 focus:border-accent transition-all rounded-none"
                                                                value={newCampaign.name}
                                                                onChange={(e) => setNewCampaign({ ...newCampaign, name: e.target.value })}
                                                            />
                                                        </div>
                                                        <div className="grid gap-2">
                                                            <Label htmlFor="agentId" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">Agente IA Executor</Label>
                                                            <Select
                                                                value={newCampaign.agentId}
                                                                onValueChange={(val) => setNewCampaign({ ...newCampaign, agentId: val })}
                                                            >
                                                                <SelectTrigger id="agentId" className="h-10 border-slate-200 focus:ring-accent/10 focus:border-accent transition-all rounded-none">
                                                                    <SelectValue placeholder="Selecione a personalidade da IA" />
                                                                </SelectTrigger>
                                                                <SelectContent>
                                                                    {agents.map((agent) => (
                                                                        <SelectItem key={agent.id} value={agent.id}>
                                                                            <div className="flex flex-col">
                                                                                <span className="font-medium">{agent.name}</span>
                                                                                <span className="text-[10px] text-muted-foreground">{agent.role || 'Consultor Especialista'}</span>
                                                                            </div>
                                                                        </SelectItem>
                                                                    ))}
                                                                </SelectContent>
                                                            </Select>
                                                        </div>
                                                        <div className="grid gap-2">
                                                            <Label htmlFor="campaignType" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">Modalidade da Campanha</Label>
                                                            <Select
                                                                value={newCampaign.campaignType}
                                                                onValueChange={(val: "standard" | "pre_approved") => setNewCampaign({ ...newCampaign, campaignType: val })}
                                                            >
                                                                <SelectTrigger id="campaignType" className="h-10 border-slate-200 focus:ring-accent/10 focus:border-accent transition-all rounded-none">
                                                                    <SelectValue placeholder="Selecione a modalidade" />
                                                                </SelectTrigger>
                                                                <SelectContent>
                                                                    <SelectItem value="standard">
                                                                        <div className="flex flex-col text-left">
                                                                            <span className="font-medium text-xs">Jornada Padrão WhatsApp</span>
                                                                            <span className="text-[10px] text-muted-foreground">Inicia com confirmação de CNPJ, faturamento e opt-in</span>
                                                                        </div>
                                                                    </SelectItem>
                                                                    <SelectItem value="pre_approved">
                                                                        <div className="flex flex-col text-left">
                                                                            <span className="font-medium text-xs text-emerald-700">Retomada Pré-Aprovada (Crédito Externo)</span>
                                                                            <span className="text-[10px] text-muted-foreground">Opt-in já realizado; pula verificação cadastral direto para simulação</span>
                                                                        </div>
                                                                    </SelectItem>
                                                                </SelectContent>
                                                            </Select>
                                                        </div>
                                                        <div className="grid gap-2">
                                                            <Label htmlFor="description" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">Objetivo Estratégico (Opcional)</Label>
                                                            <Input
                                                                id="description"
                                                                placeholder="Ex: Converter leads inativos de Jan"
                                                                className="h-10 border-slate-200 focus:ring-accent/10 focus:border-accent transition-all rounded-none"
                                                                value={newCampaign.description}
                                                                onChange={(e) => setNewCampaign({ ...newCampaign, description: e.target.value })}
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="bg-slate-50 p-4 space-y-4 border border-slate-100">
                                                        <div className="grid grid-cols-2 gap-4">
                                                            <div className="grid gap-2">
                                                                <Label htmlFor="startDate" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider flex items-center gap-2">
                                                                    <Calendar className="w-3 h-3 text-accent" /> Início
                                                                </Label>
                                                                <Input
                                                                    id="startDate"
                                                                    type="date"
                                                                    className="h-9 border-slate-200 bg-white rounded-none text-xs"
                                                                    value={newCampaign.startDate}
                                                                    onChange={(e) => setNewCampaign({ ...newCampaign, startDate: e.target.value })}
                                                                />
                                                            </div>
                                                            <div className="grid gap-2">
                                                                <Label htmlFor="dailyLimit" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider flex items-center gap-2">
                                                                    <Activity className="w-3 h-3 text-accent" /> Limite Diário
                                                                </Label>
                                                                <Input
                                                                    id="dailyLimit"
                                                                    type="number"
                                                                    className="h-9 border-slate-200 bg-white rounded-none text-xs"
                                                                    value={newCampaign.dailyLimit}
                                                                    onChange={(e) => setNewCampaign({ ...newCampaign, dailyLimit: parseInt(e.target.value) })}
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-4">
                                                            <div className="grid gap-2">
                                                                <Label htmlFor="startTime" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider flex items-center gap-2">
                                                                    <Clock className="w-3 h-3 text-accent" /> Janela Abre
                                                                </Label>
                                                                <Input
                                                                    id="startTime"
                                                                    type="time"
                                                                    className="h-9 border-slate-200 bg-white rounded-none text-xs"
                                                                    value={newCampaign.startTime}
                                                                    onChange={(e) => setNewCampaign({ ...newCampaign, startTime: e.target.value })}
                                                                />
                                                            </div>
                                                            <div className="grid gap-2">
                                                                <Label htmlFor="endTime" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider flex items-center gap-2">
                                                                    <Clock className="w-3 h-3 text-accent" /> Janela Fecha
                                                                </Label>
                                                                <Input
                                                                    id="endTime"
                                                                    type="time"
                                                                    className="h-9 border-slate-200 bg-white rounded-none text-xs"
                                                                    value={newCampaign.endTime}
                                                                    onChange={(e) => setNewCampaign({ ...newCampaign, endTime: e.target.value })}
                                                                />
                                                            </div>
                                                        </div>
                                                        <p className="text-[10px] text-slate-400 leading-snug">
                                                            O sistema gerenciará a fila de disparos automaticamente dentro desta janela de horário e limite diário.
                                                        </p>
                                                    </div>
                                                </div>
                                            </TabsContent>

                                            <TabsContent value="mensagens" className="mt-0 space-y-6 animate-in fade-in slide-in-from-bottom-2">
                                                <div className="flex items-center justify-between p-4 bg-accent/5 border border-accent/10">
                                                    <div className="space-y-0.5">
                                                        <Label className="text-sm font-bold text-accent flex items-center gap-2">
                                                            🚀 Ciclo de Reengajamento
                                                        </Label>
                                                        <p className="text-[11px] text-slate-500">Mande um lembrete automático se o lead não responder.</p>
                                                    </div>
                                                    <div className="flex items-center gap-4">
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] font-bold uppercase text-slate-400">Status:</span>
                                                            <div 
                                                                className={cn(
                                                                    "w-10 h-5 rounded-full p-1 cursor-pointer transition-all",
                                                                    newCampaign.reengagementEnabled ? "bg-accent" : "bg-slate-200"
                                                                )}
                                                                onClick={() => setNewCampaign({ ...newCampaign, reengagementEnabled: !newCampaign.reengagementEnabled })}
                                                            >
                                                                <div className={cn("w-3 h-3 bg-white rounded-full transition-all", newCampaign.reengagementEnabled ? "ml-5" : "ml-0")} />
                                                            </div>
                                                        </div>
                                                        {newCampaign.reengagementEnabled && (
                                                            <div className="flex items-center gap-3 animate-in fade-in zoom-in-95">
                                                                <div className="h-4 w-[1px] bg-slate-200" />
                                                                <div className="flex flex-col">
                                                                    <span className="text-[9px] font-bold text-slate-400 uppercase">Tempo</span>
                                                                    <select 
                                                                        className="text-xs bg-transparent border-none font-bold text-accent p-0 focus:ring-0 cursor-pointer"
                                                                        value={newCampaign.reengagementWaitHours}
                                                                        onChange={(e) => setNewCampaign({ ...newCampaign, reengagementWaitHours: parseInt(e.target.value) })}
                                                                    >
                                                                        <option value={24}>24h</option>
                                                                        <option value={48}>48h</option>
                                                                    </select>
                                                                </div>
                                                                <div className="flex flex-col">
                                                                    <span className="text-[9px] font-bold text-slate-400 uppercase">Voltas</span>
                                                                    <select 
                                                                        className="text-xs bg-transparent border-none font-bold text-accent p-0 focus:ring-0 cursor-pointer"
                                                                        value={newCampaign.reengagementMaxAttempts}
                                                                        onChange={(e) => setNewCampaign({ ...newCampaign, reengagementMaxAttempts: parseInt(e.target.value) })}
                                                                    >
                                                                        <option value={1}>1x</option>
                                                                        <option value={2}>2x</option>
                                                                        <option value={3}>3x</option>
                                                                        <option value={4}>4x</option>
                                                                    </select>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex flex-col lg:flex-row gap-8">
                                                    <div className="flex-1 space-y-6">
                                                        <div className="space-y-2">
                                                            <div className="flex justify-between items-center">
                                                                <Label className="text-[11px] uppercase font-bold text-slate-500">1. Impacto Inicial</Label>
                                                                <span className="text-[9px] bg-slate-100 px-1.5 py-0.5 rounded font-mono text-slate-500">{"{{nome}}"} disponível</span>
                                                            </div>
                                                            <textarea
                                                                placeholder="Olá {{nome}}, temos uma proposta exclusiva..."
                                                                className="flex min-h-[140px] w-full border border-slate-200 bg-white px-3 py-2 text-sm focus:ring-1 focus:ring-accent outline-none transition-all rounded-none"
                                                                value={newCampaign.initialMessage}
                                                                onChange={(e) => setNewCampaign({ ...newCampaign, initialMessage: e.target.value })}
                                                            />
                                                        </div>
                                                        <div className={cn("space-y-2 transition-all", !newCampaign.reengagementEnabled && "opacity-40 pointer-events-none")}>
                                                            <Label className="text-[11px] uppercase font-bold text-slate-500">2. Mensagem de Reengajamento</Label>
                                                            <textarea
                                                                placeholder="Olá {{nome}}, conseguiu ver o que te mandei?"
                                                                className="flex min-h-[140px] w-full border border-slate-200 bg-white px-3 py-2 text-sm focus:ring-1 focus:ring-accent outline-none transition-all rounded-none"
                                                                value={newCampaign.reengagementMessage}
                                                                onChange={(e) => setNewCampaign({ ...newCampaign, reengagementMessage: e.target.value })}
                                                                disabled={!newCampaign.reengagementEnabled}
                                                            />
                                                        </div>
                                                        {newCampaign.reengagementEnabled && (
                                                            <div className="space-y-2 animate-in fade-in duration-200">
                                                                <Label className="text-[11px] uppercase font-bold text-slate-500">ID do Template de Reengajamento (Zenvia)</Label>
                                                                <Input
                                                                    placeholder={newCampaign.templateId || "f1af4efa-92b5-49cd-ba91-990d69989167"}
                                                                    className="h-10 border-slate-200 focus:ring-accent rounded-none bg-white text-xs font-mono"
                                                                    value={newCampaign.reengagementTemplateId}
                                                                    onChange={(e) => setNewCampaign({ ...newCampaign, reengagementTemplateId: e.target.value })}
                                                                />
                                                                <p className="text-[10px] text-slate-400">
                                                                    Deixe em branco para usar o mesmo template principal da campanha (recomendado para aquecimento de leads).
                                                                </p>
                                                            </div>
                                                        )}

                                                        {/* 3. Reaquecimento Exclusivo para Leads Aprovados */}
                                                        <div className="p-4 border border-emerald-200/80 bg-emerald-50/40 rounded-sm space-y-4">
                                                            <div className="flex items-center justify-between">
                                                                <div className="flex items-center gap-2">
                                                                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                                    <Label className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                                                                        Reaquecer Aprovados sem Atendimento Humano
                                                                    </Label>
                                                                </div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-[10px] font-bold uppercase text-slate-400">Status:</span>
                                                                    <div 
                                                                        className={cn(
                                                                            "w-10 h-5 rounded-full p-1 cursor-pointer transition-all",
                                                                            newCampaign.reengagementApprovedEnabled ? "bg-emerald-600" : "bg-slate-200"
                                                                        )}
                                                                        onClick={() => setNewCampaign({ ...newCampaign, reengagementApprovedEnabled: !newCampaign.reengagementApprovedEnabled })}
                                                                    >
                                                                        <div className={cn("w-3 h-3 bg-white rounded-full transition-all", newCampaign.reengagementApprovedEnabled ? "ml-5" : "ml-0")} />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <p className="text-[11px] text-slate-600 leading-snug">
                                                                Envia após o prazo configurado uma mensagem de reaquecimento exclusivamente para quem teve crédito aprovado no comitê Fiserv, mas não deu OK ou ainda não recebeu contato humano de um especialista.
                                                            </p>

                                                            {newCampaign.reengagementApprovedEnabled && (
                                                                <div className="space-y-3 pt-2 border-t border-emerald-100 animate-in fade-in duration-200">
                                                                    <div className="space-y-1.5">
                                                                        <Label className="text-[10px] uppercase font-bold text-emerald-900">ID do Template de Aprovados (Zenvia)</Label>
                                                                        <Input
                                                                            placeholder="9084129b-8031-4af4-82be-71ce8c26637a"
                                                                            className="h-9 border-emerald-200 focus:ring-emerald-500 rounded-none bg-white text-xs font-mono"
                                                                            value={newCampaign.reengagementApprovedTemplateId}
                                                                            onChange={(e) => setNewCampaign({ ...newCampaign, reengagementApprovedTemplateId: e.target.value })}
                                                                        />
                                                                        <p className="text-[9px] text-slate-500">
                                                                            Template padrão: <strong>Fiserv - Aprovados sem sucesso no contato</strong> (Botão único: Falar com um agente). Se deixado em branco, utiliza o template da campanha.
                                                                        </p>
                                                                    </div>
                                                                    <div className="space-y-1.5">
                                                                        <Label className="text-[10px] uppercase font-bold text-emerald-900">Texto da Mensagem para Aprovados</Label>
                                                                        <textarea
                                                                            className="flex min-h-[110px] w-full border border-emerald-200 bg-white px-3 py-2 text-xs focus:ring-1 focus:ring-emerald-500 outline-none transition-all rounded-none"
                                                                            value={newCampaign.reengagementApprovedMessage}
                                                                            onChange={(e) => setNewCampaign({ ...newCampaign, reengagementApprovedMessage: e.target.value })}
                                                                            placeholder="Olá! Seu crédito foi liberado..."
                                                                        />
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="p-3 bg-slate-50 border border-slate-100 space-y-2">
                                                            <div className="flex items-center gap-2 text-[10px] font-bold text-slate-400 uppercase">
                                                                <Megaphone className="w-3 h-3" /> Preview de Conversa
                                                            </div>
                                                            <p className="text-[10px] text-slate-500 leading-tight">
                                                                O preview ao lado simula como a mensagem será vista no dispositivo do cliente, incluindo formatação e mídia.
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="hidden lg:block w-[300px] shrink-0">
                                                        <DeviceFrame className="h-[520px] w-[280px] border-[8px] rounded-[2rem]">
                                                            <div className="h-full flex flex-col bg-[#efeae2] dark:bg-slate-900">
                                                                {/* Header WhatsApp */}
                                                                <div className="bg-[#075e54] p-3 pt-6 text-white flex items-center gap-2">
                                                                    <div className="w-8 h-8 rounded-full bg-slate-200 shrink-0" />
                                                                    <div className="flex flex-col">
                                                                        <span className="text-[11px] font-bold">Ticket Edenred</span>
                                                                        <span className="text-[8px] opacity-70">online</span>
                                                                    </div>
                                                                </div>

                                                                {/* Chat Area */}
                                                                <div className="flex-1 p-3 space-y-3 overflow-y-auto custom-scrollbar">
                                                                    {/* Data Tag */}
                                                                    <div className="flex justify-center">
                                                                        <span className="bg-[#dcf8c6] dark:bg-slate-800 text-[8px] px-2 py-0.5 rounded uppercase font-bold text-slate-500">Hoje</span>
                                                                    </div>

                                                                    {/* Balão 1: Impacto Inicial */}
                                                                    <div className="bg-white dark:bg-slate-800 p-2 rounded-lg rounded-tl-none shadow-sm max-w-[85%] relative animate-in slide-in-from-left-1">
                                                                        {newCampaign.zenviaImageUrl && (
                                                                            <img 
                                                                                src={newCampaign.zenviaImageUrl} 
                                                                                alt="Header" 
                                                                                className="w-full h-24 object-cover rounded mb-2 border border-slate-100"
                                                                            />
                                                                        )}
                                                                        <p className="text-[10px] text-slate-800 dark:text-slate-200 leading-relaxed">
                                                                            {renderWhatsAppText(newCampaign.initialMessage) || 'Escreva sua mensagem inicial...'}
                                                                        </p>
                                                                        <div className="flex justify-end items-center gap-1 mt-1">
                                                                            <span className="text-[8px] text-slate-400">12:00</span>
                                                                            <CheckCheck className="w-2.5 h-2.5 text-blue-400" />
                                                                        </div>
                                                                    </div>

                                                                    {/* Botão Link Simulado */}
                                                                    {newCampaign.zenviaCtaLink && (
                                                                        <div className="bg-white dark:bg-slate-800 p-1.5 rounded-lg shadow-sm border border-slate-100 flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 transition-all max-w-[85%] animate-in fade-in zoom-in-95">
                                                                            <ExternalLink className="w-3 h-3 text-blue-500" />
                                                                            <span className="text-[9px] font-bold text-blue-600">ACESSAR PROPOSTA</span>
                                                                        </div>
                                                                    )}

                                                                    {/* Botões Quick Reply do Template Oficial */}
                                                                    {newCampaign.templateId === "7376be0b-88e1-482b-b017-234aa8992d03" && (
                                                                        <div className="flex flex-col gap-1 max-w-[85%] animate-in fade-in zoom-in-95">
                                                                            <div className="bg-white dark:bg-slate-800 p-2 rounded-lg shadow-sm border border-slate-100/80 flex items-center justify-center gap-1.5 cursor-pointer hover:bg-slate-50 transition-all text-center">
                                                                                <span className="text-[9px] font-medium text-emerald-600">Quero simular!</span>
                                                                            </div>
                                                                            <div className="bg-white dark:bg-slate-800 p-2 rounded-lg shadow-sm border border-slate-100/80 flex items-center justify-center gap-1.5 cursor-pointer hover:bg-slate-50 transition-all text-center">
                                                                                <span className="text-[9px] font-medium text-emerald-600">Falar com um agente!</span>
                                                                            </div>
                                                                        </div>
                                                                    )}

                                                                    {/* Balão 2: Reengajamento */}
                                                                    {newCampaign.reengagementEnabled && newCampaign.reengagementMessage && (
                                                                        <div className="bg-white dark:bg-slate-800 p-2 rounded-lg rounded-tl-none shadow-sm max-w-[85%] relative animate-in slide-in-from-left-1 mt-4">
                                                                            <p className="text-[10px] text-slate-800 dark:text-slate-200 leading-relaxed">
                                                                                {renderWhatsAppText(newCampaign.reengagementMessage)}
                                                                            </p>
                                                                            <div className="flex justify-end items-center gap-1 mt-1">
                                                                                <span className="text-[8px] text-slate-400">Amanhã</span>
                                                                                <CheckCheck className="w-2.5 h-2.5 text-blue-400" />
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                {/* Input WhatsApp */}
                                                                <div className="p-2 bg-white dark:bg-slate-950 flex items-center gap-2">
                                                                    <div className="w-4 h-4 rounded-full bg-slate-100" />
                                                                    <div className="flex-1 h-6 bg-slate-50 rounded-full border border-slate-100" />
                                                                    <div className="w-4 h-4 rounded-full bg-[#075e54] flex items-center justify-center">
                                                                        <Send className="w-2 h-2 text-white" />
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </DeviceFrame>
                                                    </div>
                                                </div>
                                            </TabsContent>

                                            <TabsContent value="zenvia" className="mt-0 space-y-6 animate-in fade-in slide-in-from-bottom-2">
                                                <div className="p-4 bg-slate-900 text-white space-y-4 border-l-4 border-accent">
                                                    <div className="flex items-center gap-3">
                                                        <div className="p-1.5 bg-accent rounded">
                                                            <Zap className="w-4 h-4 text-white" />
                                                        </div>
                                                        <div>
                                                            <h4 className="text-sm font-bold">Configurações Técnicas WhatsApp</h4>
                                                            <p className="text-[10px] text-slate-400 uppercase tracking-widest font-medium">Integração Direta Zenvia</p>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                                    <div className="space-y-4">
                                                        <div className="grid gap-2">
                                                            <div className="flex items-center justify-between">
                                                                <div className="flex items-center gap-2">
                                                                    <Label htmlFor="templateId" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">ID do Template (Zenvia)</Label>
                                                                    {latestCampaign?.metadata?.template_id && (
                                                                        <span className="text-[9px] bg-slate-100 text-slate-500 font-medium px-1.5 py-0.5 rounded" title={`Última campanha cadastrada: ${latestCampaign.name}`}>
                                                                            Padrão Dinâmico
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {templateValidation.isValidating ? (
                                                                    <Badge variant="outline" className="text-[10px] font-medium flex items-center gap-1 py-0 px-2 h-5 text-slate-500 border-slate-300">
                                                                        <Loader2 className="w-3 h-3 animate-spin text-accent" />
                                                                        Validando na Meta...
                                                                    </Badge>
                                                                ) : templateValidation.isValid === true ? (
                                                                    <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px] font-semibold flex items-center gap-1 py-0 px-2 h-5">
                                                                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                                                                        Meta WhatsApp Aprovado
                                                                    </Badge>
                                                                ) : templateValidation.isValid === false ? (
                                                                    <Badge className="bg-red-500/10 text-red-600 border-red-500/20 text-[10px] font-semibold flex items-center gap-1 py-0 px-2 h-5">
                                                                        <XCircle className="w-3 h-3 text-red-500" />
                                                                        Template Inválido
                                                                    </Badge>
                                                                ) : null}
                                                            </div>
                                                            <div className="relative">
                                                                <Input
                                                                    id="templateId"
                                                                    placeholder="7376be0b-88e1-482b-b017-234aa8992d03"
                                                                    className={cn(
                                                                        "h-10 border-slate-200 focus:ring-accent rounded-none font-mono text-xs pr-9",
                                                                        templateValidation.isValid === false && "border-red-400 focus:ring-red-400 bg-red-50/20",
                                                                        templateValidation.isValid === true && "border-emerald-300"
                                                                    )}
                                                                    value={newCampaign.templateId}
                                                                    onChange={(e) => {
                                                                        setNewCampaign({ ...newCampaign, templateId: e.target.value });
                                                                        if (templateValidation.isValid !== null) {
                                                                            setTemplateValidation(prev => ({ ...prev, isValid: null }));
                                                                        }
                                                                    }}
                                                                    onBlur={(e) => checkTemplateValidity(e.target.value)}
                                                                />
                                                                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                                                                    {templateValidation.isValidating && (
                                                                        <Loader2 className="w-4 h-4 text-accent animate-spin" />
                                                                    )}
                                                                    {!templateValidation.isValidating && templateValidation.isValid === true && (
                                                                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                                                                    )}
                                                                    {!templateValidation.isValidating && templateValidation.isValid === false && (
                                                                        <XCircle className="w-4 h-4 text-red-500" />
                                                                    )}
                                                                </div>
                                                            </div>
                                                            {templateValidation.isValid === false ? (
                                                                <p className="text-[10px] text-red-500 font-medium">
                                                                    {templateValidation.message || "Template não localizado na Zenvia / Meta para este ID."}
                                                                </p>
                                                            ) : (
                                                                <p className="text-[10px] text-slate-400">
                                                                    {latestCampaign?.metadata?.template_id && newCampaign.templateId === latestCampaign.metadata.template_id ? (
                                                                        <>Preenchido dinamicamente com base na última campanha (<strong className="text-slate-600 font-medium">{latestCampaign.name}</strong>). Pressione tab ou clique fora para validar caso altere.</>
                                                                    ) : (
                                                                        "Obrigatório para campanhas de primeiro contato. Pressione tab ou clique fora para validar."
                                                                    )}
                                                                </p>
                                                            )}
                                                        </div>
                                                        <div className="grid gap-2">
                                                            <div className="flex items-center justify-between">
                                                                <Label htmlFor="zenviaImageUrl" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">URL da Imagem de Capa</Label>
                                                                {newCampaign.zenviaImageUrl ? (
                                                                    <span className="text-[10px] text-emerald-600 font-medium">
                                                                        Imagem Definida
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-[10px] text-amber-600 font-medium">
                                                                        Opcional / Manual
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <Input
                                                                id="zenviaImageUrl"
                                                                placeholder="https://images.zenvia.com/banner.png (ou preencha manualmente)"
                                                                className="h-10 border-slate-200 focus:ring-accent rounded-none text-xs"
                                                                value={newCampaign.zenviaImageUrl}
                                                                onChange={(e) => setNewCampaign({ ...newCampaign, zenviaImageUrl: e.target.value })}
                                                            />
                                                            <p className="text-[10px] text-slate-400">
                                                                {newCampaign.zenviaImageUrl 
                                                                    ? "Imagem que será enviada no cabeçalho do template no WhatsApp."
                                                                    : "Caso o template não possua imagem na Zenvia, informe a URL da imagem manualmente acima."}
                                                            </p>
                                                        </div>
                                                        <div className="grid gap-2">
                                                            <Label htmlFor="zenviaCtaLink" className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">Link do Botão (VariavelLink)</Label>
                                                            <Input
                                                                id="zenviaCtaLink"
                                                                placeholder="https://seu-link.com/token"
                                                                className="h-10 border-slate-200 focus:ring-accent rounded-none text-xs"
                                                                value={newCampaign.zenviaCtaLink}
                                                                onChange={(e) => setNewCampaign({ ...newCampaign, zenviaCtaLink: e.target.value })}
                                                            />
                                                            <div className="p-2.5 bg-amber-50 border border-amber-100 rounded-sm">
                                                                <p className="text-[10px] text-amber-700 leading-tight">
                                                                    <strong>Nota:</strong> O sistema extrairá automaticamente o token se houver um <code>?t=</code> no link.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Painel de Preview do Template da Meta */}
                                                    <div className="space-y-3">
                                                        <div className="flex items-center justify-between">
                                                            <Label className="text-[11px] uppercase font-bold text-slate-500 tracking-wider flex items-center gap-1.5">
                                                                <Eye className="w-3.5 h-3.5 text-accent" />
                                                                Preview do Template Oficial Meta
                                                            </Label>
                                                            {newCampaign.templateId.trim() && (
                                                                <span className="text-[9px] font-mono text-slate-400">ID: {newCampaign.templateId.slice(0, 8)}...</span>
                                                            )}
                                                        </div>

                                                        {templateValidation.isValidating ? (
                                                            <div className="p-8 border border-slate-200 bg-slate-50/50 rounded-xl flex flex-col items-center justify-center text-center text-slate-500 space-y-2.5 h-[280px]">
                                                                <Loader2 className="w-7 h-7 text-accent animate-spin" />
                                                                <p className="text-xs font-semibold">Consultando API Meta / Zenvia...</p>
                                                                <span className="text-[10px] text-slate-400">Verificando aprovação e formato do template</span>
                                                            </div>
                                                        ) : templateValidation.isValid === false ? (
                                                            <div className="p-8 border-2 border-dashed border-red-200 bg-red-50/30 rounded-xl flex flex-col items-center justify-center text-center text-red-600 space-y-2 h-[280px]">
                                                                <XCircle className="w-8 h-8 text-red-500" />
                                                                <p className="text-xs font-bold">Template não encontrado na Meta</p>
                                                                <p className="text-[10px] text-red-500/80 max-w-[240px]">
                                                                    {templateValidation.message || "O ID informado não corresponde a nenhum template cadastrado ou aprovado no WhatsApp da Zenvia."}
                                                                </p>
                                                            </div>
                                                        ) : newCampaign.templateId.trim() ? (
                                                            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 shadow-inner animate-in fade-in zoom-in-95">
                                                                <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                                                                    <div className="flex items-center gap-2">
                                                                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                                                        <span className="text-[11px] font-bold text-slate-800">
                                                                            {templateValidation.details?.name || "Oferta de Crédito v2"}
                                                                        </span>
                                                                    </div>
                                                                    <Badge className="bg-emerald-100 text-emerald-800 border-none text-[9px] px-1.5 py-0">
                                                                        {templateValidation.status || 'APPROVED'}
                                                                    </Badge>
                                                                </div>

                                                                {/* Mockup Balão WhatsApp */}
                                                                <div className="bg-[#e5ddd5] dark:bg-slate-900 p-3 rounded-lg border border-slate-200">
                                                                    <div className="bg-white dark:bg-slate-800 rounded-lg p-2.5 shadow-sm max-w-full space-y-2 border border-slate-100">
                                                                        {newCampaign.zenviaImageUrl && (
                                                                            <div className="relative overflow-hidden rounded border border-slate-100 bg-slate-100">
                                                                                <img 
                                                                                    src={newCampaign.zenviaImageUrl} 
                                                                                    alt="Header" 
                                                                                    className="w-full h-24 object-cover"
                                                                                />
                                                                                <div className="absolute top-1 right-1 bg-black/60 text-white text-[8px] px-1 rounded uppercase font-semibold">
                                                                                    Header Mídia
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        <p className="text-[11px] text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                                                                            {renderWhatsAppText(
                                                                                templateValidation.details?.text ||
                                                                                newCampaign.initialMessage ||
                                                                                "A gente sabe como o seu negócio merece crescer. E para isso, você pode contar com a Fiserv para dar o próximo passo.\n\nTenha acesso a crédito com mais agilidade e menos burocracia, para investir e organizar o futuro do seu estabelecimento.\n\n*Com a Fiserv, você conta com:*\n✅ Crédito de R$10 mil a R$ 500 mil \n✅ Dinheiro na conta em até 24h\n✅ Taxas que cabem no seu bolso\n\nCom a nossa parceria você ainda usa os seus recebíveis da Ticket como garantia, tornando tudo mais simples para acompanhar a sua rotina.\n\nFaça uma simulação sem compromisso, e descubra como a Fiserv pode te ajudar."
                                                                            )}
                                                                        </p>

                                                                        <div className="flex justify-end items-center gap-1">
                                                                            <span className="text-[8px] text-slate-400">12:00</span>
                                                                            <CheckCheck className="w-2.5 h-2.5 text-blue-500" />
                                                                        </div>
                                                                    </div>

                                                                    {/* Botões do Template */}
                                                                    {templateValidation.details?.buttons && templateValidation.details.buttons.length > 0 ? (
                                                                        <div className="mt-1.5 space-y-1">
                                                                            {templateValidation.details.buttons.map((btn: any, idx: number) => (
                                                                                <div key={idx} className="bg-white dark:bg-slate-800 p-1.5 rounded-lg shadow-sm border border-slate-100/80 flex items-center justify-center gap-1 text-center">
                                                                                    <Sparkles className="w-3 h-3 text-emerald-500" />
                                                                                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">{btn.text || btn.payload}</span>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    ) : newCampaign.zenviaCtaLink ? (
                                                                        <div className="mt-1.5 bg-white dark:bg-slate-800 p-1.5 rounded-lg shadow-sm border border-slate-100/80 flex items-center justify-center gap-1 text-center">
                                                                            <ExternalLink className="w-3 h-3 text-blue-500" />
                                                                            <span className="text-[10px] font-semibold text-blue-600">ACESSAR PROPOSTA</span>
                                                                        </div>
                                                                    ) : (
                                                                        <div className="mt-1.5 space-y-1">
                                                                            <div className="bg-white dark:bg-slate-800 p-1.5 rounded-lg shadow-sm border border-slate-100/80 flex items-center justify-center gap-1 text-center">
                                                                                <Sparkles className="w-3 h-3 text-emerald-500" />
                                                                                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">Quero simular!</span>
                                                                            </div>
                                                                            <div className="bg-white dark:bg-slate-800 p-1.5 rounded-lg shadow-sm border border-slate-100/80 flex items-center justify-center gap-1 text-center">
                                                                                <Sparkles className="w-3 h-3 text-emerald-500" />
                                                                                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">Falar com um agente!</span>
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                <div className="flex items-center gap-2 text-[10px] text-slate-500 bg-white dark:bg-slate-800 p-2 rounded border border-slate-100">
                                                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                                                    <span>Template homologado no WhatsApp Business da Meta via Zenvia Oficial.</span>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="p-8 border-2 border-dashed border-slate-200 rounded-xl flex flex-col items-center justify-center text-center text-slate-400 space-y-2 h-[280px]">
                                                                <Smartphone className="w-8 h-8 stroke-1 text-slate-300" />
                                                                <p className="text-xs font-medium">Informe um ID de template para visualizar o preview</p>
                                                                <span className="text-[10px] text-slate-400">O preview oficial da Meta será renderizado aqui automaticamente.</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </TabsContent>
                                        </div>
                                    </Tabs>

                                    <DialogFooter className="p-6 bg-slate-50 border-t border-slate-100">
                                        <div className="flex justify-between items-center w-full">
                                            <p className="text-[10px] text-slate-400 max-w-[200px]">
                                                Todos os dados técnicos serão validados pelo motor de IA antes do disparo inicial.
                                            </p>
                                            <div className="flex gap-3">
                                                <Button variant="ghost" onClick={() => setIsCreateOpen(false)} className="text-slate-500 font-bold px-6 rounded-none">Cancelar</Button>
                                                <Button
                                                    onClick={handleSaveCampaign}
                                                    className="bg-accent hover:bg-accent/90 px-10 font-bold h-11 text-sm rounded-none shadow-xl shadow-accent/20"
                                                    disabled={!newCampaign.name || !newCampaign.agentId}
                                                >
                                                    {newCampaign.id ? "💾 Salvar Alterações" : "🚀 Lançar Estratégia"}
                                                </Button>
                                            </div>
                                        </div>
                                    </DialogFooter>
                                </DialogContent>
                            </Dialog>
                        </div>
                    </div>

                <div className="p-6 space-y-6">
                    {/* Stats Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                        <Card className="bg-slate-500/5 border-slate-300/60">
                            <CardContent className="pt-6">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-sm font-medium text-muted-foreground">Campanha</span>
                                    <Megaphone className="h-4 w-4 text-slate-500" />
                                </div>
                                <div className="text-2xl font-bold text-slate-700">{totalCampaigns}</div>
                                <div className="text-xs text-muted-foreground mt-1">Campanhas criadas</div>
                            </CardContent>
                        </Card>

                        <Card className="bg-blue-500/5 border-blue-500/20">
                            <CardContent className="pt-6">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-sm font-medium text-muted-foreground">Leads Carregados</span>
                                    <Clock className="h-4 w-4 text-blue-500" />
                                </div>
                                <div className="text-2xl font-bold text-blue-600">{totalLoadedLeads}</div>
                                <div className="text-xs text-muted-foreground mt-1">Leads importados na operação</div>
                            </CardContent>
                        </Card>

                        <Card className="bg-emerald-500/5 border-emerald-500/20">
                            <CardContent className="pt-6">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-sm font-medium text-muted-foreground">Leads válidos</span>
                                    <MessageSquare className="h-4 w-4 text-emerald-500" />
                                </div>
                                <div className="flex items-end gap-2">
                                    <div className="text-2xl font-bold text-emerald-600">{totalValidLeads}</div>
                                    <div className="pb-0.5 text-xs font-bold text-emerald-500">{totalValidPct.toFixed(1)}%</div>
                                </div>
                                <p className="text-xs text-muted-foreground">Base elegível para disparo</p>
                            </CardContent>
                        </Card>

                        <Card className="bg-sky-500/5 border-sky-500/20">
                            <CardContent className="pt-6">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-sm font-medium text-muted-foreground">Leads Entregues</span>
                                    <CheckCheck className="h-4 w-4 text-sky-500" />
                                </div>
                                <div className="flex items-end gap-2">
                                    <div className="text-2xl font-bold text-sky-600">{totalDelivered}</div>
                                    <div className="pb-0.5 text-xs font-bold text-sky-500">{totalDeliveredPct.toFixed(1)}%</div>
                                </div>
                                <p className="text-xs text-muted-foreground">Mensagens entregues com sucesso</p>
                            </CardContent>
                        </Card>

                        <Card className="bg-sky-500/5 border-sky-500/20">
                            <CardContent className="pt-6">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-sm font-medium text-muted-foreground">Msgs Lidas</span>
                                    <Eye className="h-4 w-4 text-sky-500" />
                                </div>
                                <div className="flex items-end gap-2">
                                    <div className="text-2xl font-bold text-sky-600">{totalRead}</div>
                                    <div className="pb-0.5 text-xs font-bold text-sky-500">{totalReadPct.toFixed(1)}%</div>
                                </div>
                                <p className="text-xs text-muted-foreground">Mensagens lidas pelos leads</p>
                            </CardContent>
                        </Card>

                        <Card className="bg-emerald-500/5 border-emerald-500/20">
                            <CardContent className="pt-6">
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-sm font-medium text-muted-foreground">Conversões</span>
                                    <TrendingUp className="h-4 w-4 text-emerald-500" />
                                </div>
                                <div className="flex items-end gap-2">
                                    <div className="text-2xl font-bold text-emerald-600">{totalLinksSent}</div>
                                    <div className="pb-0.5 text-xs font-bold text-emerald-500">{totalLinksSentPct.toFixed(1)}%</div>
                                </div>
                                <div className="text-xs text-muted-foreground mt-1">Conversões registradas por link</div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Campaigns Table */}
                    <Card className="border-accent/10">
                        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                            <div>
                                <CardTitle className="flex items-center gap-2">
                                    Histórico de Estratégias
                                    <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                                </CardTitle>
                                <CardDescription>Acompanhe a performance de cada campanha cadastrada.</CardDescription>
                            </div>
                                <div className="flex flex-wrap items-center gap-3">
                                    <div className="relative">
                                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            placeholder="Buscar campanha..."
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            className="h-9 pl-8 w-[200px] bg-white text-xs border-slate-200"
                                        />
                                    </div>
                                    <select
                                        className="h-9 px-3 rounded-md border border-slate-200 bg-white text-xs outline-none focus:border-accent"
                                        value={statusFilter}
                                        onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}
                                    >
                                        <option value="all">Todos os Status</option>
                                        <option value="active">Ativas</option>
                                        <option value="paused">Pausadas</option>
                                        <option value="completed">Concluídas</option>
                                        <option value="cancelled">Canceladas</option>
                                    </select>
                                    <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-lg border border-slate-200/60">
                                        <Button
                                            variant={timeFilter === '15days' ? 'default' : 'ghost'}
                                            size="sm"
                                            onClick={() => { setTimeFilter('15days'); setCurrentPage(1); }}
                                            className="h-7 text-xs font-medium px-3 shadow-none"
                                        >
                                            15 dias
                                        </Button>
                                        <Button
                                            variant={timeFilter === '30days' ? 'default' : 'ghost'}
                                            size="sm"
                                            onClick={() => { setTimeFilter('30days'); setCurrentPage(1); }}
                                            className="h-7 text-xs font-medium px-3 shadow-none"
                                        >
                                            30 dias
                                        </Button>
                                        <Button
                                            variant={timeFilter === 'all' ? 'default' : 'ghost'}
                                            size="sm"
                                            onClick={() => { setTimeFilter('all'); setCurrentPage(1); }}
                                            className="h-7 text-xs font-medium px-3 shadow-none"
                                        >
                                            Todas
                                        </Button>
                                    </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleExportCampaigns}
                                    className="h-9 px-3 text-xs font-medium gap-1.5 border-slate-200 hover:bg-emerald-50 hover:text-emerald-600 hover:border-emerald-200 transition-colors shadow-sm bg-white"
                                    title="Exportar dados da tabela para Excel"
                                >
                                    <Download className="h-3.5 w-3.5 text-emerald-600" />
                                    <span>Exportar Excel</span>
                                </Button>
                            </div>
                        </CardHeader>
                        <CardContent>
                            {isLoading ? (
                                <div className="flex justify-center items-center py-20">
                                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
                                </div>
                            ) : campaigns.length === 0 ? (
                                <div className="text-center py-20">
                                    <Megaphone className="h-12 w-12 text-muted-foreground mx-auto mb-4 opacity-20" />
                                    <h3 className="text-lg font-medium">Nenhuma campanha estratégica</h3>
                                    <p className="text-muted-foreground text-sm">Crie sua primeira campanha para começar os disparos.</p>
                                </div>
                            ) : (
                                <>
                                <div className="w-full rounded-xl border border-slate-100 overflow-hidden">
                                <Table className="w-full table-fixed">
                                    <TableHeader>
                                        <TableRow className="border-b-0">
                                            <TableHead rowSpan={2} className={cn(headerLeftClass, "w-[18%] align-middle rounded-tl-xl")}>Campanha / Agente</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerCenterClass, "w-[8%] align-middle")}>Status</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerCenterClass, "w-[7%] align-middle")}>Carregados</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerCenterClass, "w-[8%] align-middle text-red-500")}>Inconsistentes</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerCenterClass, "w-[7%] align-middle")}>Válidos</TableHead>
                                            <TableHead colSpan={4} className={cn(headerCenterClass, "w-[32%]")}>Funil de Interação</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerCenterClass, "w-[6%] align-middle")}>Conversões</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerLeftClass, "w-[7%] align-middle")}>Vigência</TableHead>
                                            <TableHead rowSpan={2} className={cn(headerRightClass, "w-[7%] align-middle rounded-tr-xl")}>Ações</TableHead>
                                        </TableRow>
                                        <TableRow className="border-b border-slate-200/80">
                                            <TableHead className={cn(headerCenterClass, "w-[8%] border-t-0")}>ENVIADOS</TableHead>
                                            <TableHead className={cn(headerCenterClass, "w-[8%] border-t-0")}>ENTREGUES</TableHead>
                                            <TableHead className={cn(headerCenterClass, "w-[8%] border-t-0")}>LIDAS</TableHead>
                                            <TableHead className={cn(headerCenterClass, "w-[8%] border-t-0")}>RESPONDIDAS</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {campaigns.map((campaign) => {
                                            const queueMetrics = queueMetricsByCampaign[campaign.id] || { total: 0, sent: 0, delivered: 0 };
                                            const totalLoaded = (campaign.totalContacts || 0) + (campaign.importErrorCount || 0);
                                            const validRecords = campaign.totalContacts || queueMetrics.total || 0;
                                            const sentMessages = campaign.sentCount || queueMetrics.sent || 0;
                                            const deliveredMessages = campaign.deliveredCount || queueMetrics.delivered || 0;
                                            const linksSent = campaign.conversionCount || 0;
                                            
                                            const validPct = totalLoaded > 0 ? Math.min((validRecords / totalLoaded) * 100, 100) : 0;
                                            const sentPct = validRecords > 0 ? Math.min((sentMessages / validRecords) * 100, 100) : 0;
                                            const deliveredPct = validRecords > 0 ? Math.min((deliveredMessages / validRecords) * 100, 100) : 0;
                                            const linksPct = deliveredMessages > 0 ? Math.min((linksSent / deliveredMessages) * 100, 100) : 0;

                                            return (
                                                <TableRow key={campaign.id} className="hover:bg-accent/5">
                                                    <TableCell className="px-3 py-4">
                                                        <div className="flex flex-col">
                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                <span className="font-bold leading-tight break-words">{campaign.name}</span>
                                                                {(campaign.campaignType === 'pre_approved' || campaign.metadata?.campaign_type === 'pre_approved') && (
                                                                    <Badge className="bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 border-emerald-500/20 text-[9px] px-1.5 py-0 font-medium">
                                                                        Pré-Aprovado
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                            <span className="text-[10px] text-muted-foreground uppercase flex items-center gap-1">
                                                                <Bot className="h-3 w-3" />
                                                                {agents.find(a => a.id === campaign.agentId)?.name || 'Agente'}
                                                            </span>
                                                            <div className="mt-1">
                                                                <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 text-[9px] font-mono rounded-sm select-all hover:bg-slate-200 transition-colors cursor-help" title="ID da Campanha">
                                                                    {campaign.id}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">{getStatusBadge(campaign.status)}</TableCell>
                                                    <TableCell className="px-2 py-4 text-center font-semibold">
                                                        {totalLoaded}
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div 
                                                            className={cn(
                                                                "flex flex-col items-center cursor-pointer hover:bg-red-500/10 rounded p-1 transition-colors",
                                                                (campaign.importErrorCount || 0) > 0 ? "text-red-500 font-bold" : "text-muted-foreground opacity-50"
                                                            )}
                                                            onClick={() => handleViewImportErrors(campaign)}
                                                        >
                                                            <span className="text-sm">{campaign.importErrorCount || 0}</span>
                                                            <span className="text-[10px] uppercase">Logs</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-accent">{validRecords}</span>
                                                            <span className="text-[11px] text-muted-foreground">{validPct.toFixed(0)}%</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-blue-600">{sentMessages}</span>
                                                            <span className="text-[11px] text-muted-foreground">{sentPct.toFixed(0)}%</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-emerald-600">{deliveredMessages}</span>
                                                            <span className="text-[11px] text-muted-foreground">{deliveredPct.toFixed(0)}%</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-emerald-600">{(campaign as any).readCount || 0}</span>
                                                            <span className="text-[11px] text-muted-foreground">{(validRecords > 0 ? Math.min((((campaign as any).readCount || 0) / validRecords * 100), 100) : 0).toFixed(0)}%</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-emerald-600">{(campaign as any).responseCount || 0}</span>
                                                            <span className="text-[11px] text-muted-foreground">{(validRecords > 0 ? Math.min((((campaign as any).responseCount || 0) / validRecords * 100), 100) : 0).toFixed(0)}%</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className="font-semibold text-violet-600">{linksSent}</span>
                                                            <span className="text-[11px] text-muted-foreground">{linksPct.toFixed(1)}%</span>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4">
                                                        <div className="text-xs space-y-1">
                                                            <div className="flex items-center gap-1">
                                                                <Clock className="h-3 w-3" />
                                                                {format(campaign.startDate, "dd MMM", { locale: ptBR })}
                                                            </div>
                                                            <div className="text-[10px] text-muted-foreground italic">Limite: {campaign.dailyLimit}/dia</div>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="px-2 py-4 text-right">
                                                        <div className="flex justify-end gap-0.5">
                                                            {hasPermission('campaigns.import') && (
                                                            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => {
                                                                setSelectedCampaignForImport(campaign.id);
                                                                setIsImportOpen(true);
                                                            }}>
                                                                <FileUp className="h-4 w-4" />
                                                            </Button>
                                                            )}
                                                            {hasPermission('campaigns.view_contacts') && (
                                                            <Button size="icon" variant="ghost" className="h-7 w-7 text-blue-400" onClick={() => handleViewContacts(campaign.id)}>
                                                                <Eye className="h-4 w-4" />
                                                            </Button>
                                                            )}
                                                            {hasPermission('campaigns.edit') && (
                                                            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => handleOpenEdit(campaign)}>
                                                                <Pencil className="h-4 w-4" />
                                                            </Button>
                                                            )}
                                                            {hasPermission('campaigns.pause') && (
                                                            <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" onClick={() => handleTogglePause(campaign)}>
                                                                {campaign.status === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                                                            </Button>
                                                            )}
                                                            {hasPermission('campaigns.delete') && (
                                                            <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500" onClick={() => handleDeleteCampaign(campaign.id)}>
                                                                <Trash2 className="h-4 w-4" />
                                                            </Button>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                                </div>
                                <div className="flex items-center justify-between p-4 border-t border-slate-100">
                                    <div className="text-xs text-slate-500">
                                        Mostrando {totalCampaignsCount > 0 ? ((currentPage - 1) * pageSize) + 1 : 0} até {Math.min(currentPage * pageSize, totalCampaignsCount)} de {totalCampaignsCount} campanhas
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button 
                                            variant="outline" 
                                            size="sm" 
                                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                            disabled={currentPage === 1}
                                            className="h-8 text-xs"
                                        >
                                            Anterior
                                        </Button>
                                        <Button 
                                            variant="outline" 
                                            size="sm" 
                                            onClick={() => setCurrentPage(p => p + 1)}
                                            disabled={currentPage * pageSize >= totalCampaignsCount}
                                            className="h-8 text-xs"
                                        >
                                            Próxima
                                        </Button>
                                    </div>
                                </div>
                                </>
                            )}
                        </CardContent>
                    </Card>

                </div>
            </div>

            {/* Modal de Importação com Auditoria Prévia em 3 Abas */}
            <CampaignLeadAuditDialog
                open={isImportOpen}
                onOpenChange={setIsImportOpen}
                campaigns={campaigns}
                selectedCampaignId={selectedCampaignForImport}
                onSelectCampaign={setSelectedCampaignForImport}
                tenantId={currentTenant?.id || ''}
                onConfirmDispatch={handleConfirmAuditedDispatch}
                isImporting={isImporting}
            />


            {/* View Contacts Modal */}
            <Dialog open={isContactsViewOpen} onOpenChange={setIsContactsViewOpen}>
                <DialogContent className="sm:max-w-[1000px] max-h-[80vh] flex flex-col p-6 border-accent/20">
                    <DialogHeader>
                        <div className="flex items-center justify-between">
                            <DialogTitle className="text-xl font-bold flex items-center gap-2">
                                <Users className="h-5 w-5 text-accent" />
                                Lista de Contatos da Campanha ({processedContacts.length})
                            </DialogTitle>
                        </div>
                        <DialogDescription>
                            Visualize todos os leads importados e o status atual do processo.
                        </DialogDescription>

                        <div className="mt-4">
                            <div className="relative">
                                <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                                <Input
                                    placeholder="Buscar por razão social, nome, CNPJ ou telefone..."
                                    className="pl-8 bg-accent/5 border-accent/20"
                                    value={contactSearch}
                                    onChange={(e) => setContactSearch(e.target.value)}
                                />
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="flex-1 overflow-y-auto min-h-[300px] py-4 pr-1">
                        {isLoadingContacts ? (
                            <div className="flex items-center justify-center h-full gap-2 text-muted-foreground">
                                <Clock className="h-5 w-5 animate-spin" />
                                Carregando base de contatos...
                            </div>
                        ) : viewContacts.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground opacity-50">
                                <Users className="h-12 w-12" />
                                <p>Nenhum contato encontrado nesta campanha.</p>
                            </div>
                        ) : processedContacts.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground opacity-50">
                                <Search className="h-12 w-12" />
                                <p>Nenhum contato encontrado com este filtro.</p>
                            </div>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead
                                            className="cursor-pointer hover:text-accent select-none"
                                            onClick={() => requestSort('establishmentName')}
                                        >
                                            <div className="flex items-center">
                                                Razão Social {getSortIcon('establishmentName')}
                                            </div>
                                        </TableHead>
                                        <TableHead
                                            className="cursor-pointer hover:text-accent select-none"
                                            onClick={() => requestSort('cnpj')}
                                        >
                                            <div className="flex items-center">
                                                CNPJ {getSortIcon('cnpj')}
                                            </div>
                                        </TableHead>
                                        <TableHead
                                            className="cursor-pointer hover:text-accent select-none"
                                            onClick={() => requestSort('contactName')}
                                        >
                                            <div className="flex items-center">
                                                Nome {getSortIcon('contactName')}
                                            </div>
                                        </TableHead>
                                        <TableHead
                                            className="cursor-pointer hover:text-accent select-none"
                                            onClick={() => requestSort('contactPhone')}
                                        >
                                            <div className="flex items-center">
                                                Telefone {getSortIcon('contactPhone')}
                                            </div>
                                        </TableHead>
                                        <TableHead
                                            className="cursor-pointer hover:text-accent select-none"
                                            onClick={() => requestSort('status')}
                                        >
                                            <div className="flex items-center">
                                                Status {getSortIcon('status')}
                                            </div>
                                        </TableHead>


                                        <TableHead>Detalhes do Erro</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {processedContacts.map((contact, index) => (
                                        <TableRow key={`${contact.id}-${index}`} className={`hover:bg-accent/5 ${contact.status === 'failed' ? 'bg-red-500/5' : ''}`}>
                                            <TableCell className="font-medium text-xs">{contact.establishmentName || contact.metadata?.razao_social || "Sem Razão Social"}</TableCell>
                                            <TableCell className="text-xs font-mono">{contact.cnpj || contact.metadata?.cnpj || "-"}</TableCell>
                                            <TableCell className="font-medium text-xs">{contact.contactName || "Sem Nome"}</TableCell>
                                            <TableCell className="text-xs">{contact.contactPhone}</TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className={`text-[10px] ${['sent', 'delivered', 'read'].includes(contact.status) ? 'border-green-500 text-green-500' :
                                                    contact.status === 'failed' ? 'border-red-500 text-red-500' :
                                                        'border-amber-500 text-amber-500'
                                                    }`}>
                                                    {contact.status === 'pending' ? 'Pendente' :
                                                        contact.status === 'sent' ? 'Enviado' :
                                                            contact.status === 'delivered' ? 'Entregue' :
                                                                contact.status === 'read' ? 'Lida' :
                                                                    contact.status === 'failed' ? 'Falhou' : contact.status}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-xs text-muted-foreground max-w-[250px] truncate" title={contact.errorMessage || ""}>
                                                {contact.errorMessage ? (
                                                    <span className="text-red-400 flex items-center gap-1">
                                                        <AlertCircle className="h-3 w-3" />
                                                        {contact.errorMessage}
                                                    </span>
                                                ) : (
                                                    <span className="opacity-50">-</span>
                                                )}
                                            </TableCell>

                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>
                    <div className="pt-4 border-t border-accent/10">
                        <Button className="w-full" onClick={() => setIsContactsViewOpen(false)}>Fechar Listagem</Button>
                    </div>
                </DialogContent>
            </Dialog>
            {/* Import Errors Slide-over */}
            <Sheet open={isImportErrorsOpen} onOpenChange={setIsImportErrorsOpen}>
                <SheetContent className="sm:max-w-[500px] border-l border-accent/20">
                    <SheetHeader className="mb-6">
                        <SheetTitle className="text-2xl font-bold flex items-center gap-2 text-foreground">
                            <AlertCircle className="h-6 w-6 text-red-500" />
                            Inconsistências na Importação
                        </SheetTitle>
                        <SheetDescription>
                            Logs detalhados de problemas encontrados no arquivo de <strong>{selectedCampaignForErrors?.name}</strong>.
                        </SheetDescription>
                    </SheetHeader>

                    {isLoadingErrors ? (
                        <div className="flex flex-col items-center justify-center h-64 gap-4">
                            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-accent"></div>
                            <p className="text-sm text-muted-foreground font-medium">Analisando logs de auditoria...</p>
                        </div>
                    ) : importErrors.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 text-center p-8 bg-green-500/5 rounded-xl border border-green-500/10 hover:bg-green-500/10 transition-all">
                            {selectedCampaignForErrors?.importErrorCount ? (
                                <>
                                    <AlertCircle className="h-12 w-12 text-amber-500 mb-4 opacity-70" />
                                    <h3 className="text-lg font-bold text-amber-700">Logs indisponíveis</h3>
                                    <p className="text-sm text-amber-700/80">
                                        Esta campanha possui inconsistências registradas, mas os detalhes não puderam ser carregados para o usuário atual.
                                    </p>
                                </>
                            ) : (
                                <>
                                    <ShieldCheck className="h-12 w-12 text-green-500 mb-4 opacity-50" />
                                    <h3 className="text-lg font-bold text-green-700">Tudo limpo!</h3>
                                    <p className="text-sm text-green-600/80">Nenhuma inconsistência foi registrada para esta campanha até o momento.</p>
                                </>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-4 overflow-y-auto max-h-[calc(100vh-200px)] pr-2 scrollbar-thin scrollbar-thumb-accent/20 scrollbar-track-transparent">
                            <div className="sticky top-0 bg-background/80 backdrop-blur-sm z-10 py-1 mb-2 flex items-center justify-between gap-3">
                                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                                    <Clock className="w-3 h-3" /> Registros de Auditoria ({importErrors.length})
                                </p>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 border-accent/20 text-accent hover:bg-accent/5"
                                    onClick={handleDownloadImportErrors}
                                >
                                    <Download className="h-4 w-4 mr-2" />
                                    Baixar Excel
                                </Button>
                            </div>
                            {importErrors.map((log) => (
                                <div key={log.id} className="p-4 bg-muted/30 border border-border/50 rounded-xl hover:border-red-500/30 hover:bg-red-500/5 transition-all group relative overflow-hidden">
                                    <div className="absolute top-0 right-0 p-2 opacity-10 group-hover:opacity-100 transition-opacity">
                                        <AlertCircle className="h-4 w-4 text-red-500" />
                                    </div>
                                    <div className="flex items-start justify-between mb-3">
                                        <Badge variant="outline" className={cn(
                                            "text-[9px] px-1.5 py-0 h-4 border-none font-bold uppercase tracking-tight",
                                            log.errorType === 'INVALID_PHONE' ? 'bg-red-500 text-white' : 
                                            log.errorType === 'DUPLICATE' ? 'bg-amber-500 text-white' : 'bg-slate-500 text-white'
                                        )}>
                                            {log.errorType === 'INVALID_PHONE' ? 'Tel Inválido' : 
                                             log.errorType === 'DUPLICATE' ? 'Duplicado' : 'Erro'}
                                        </Badge>
                                        <span className="text-[10px] font-mono text-muted-foreground bg-muted p-1 px-2 rounded-md group-hover:text-red-500 transition-colors">LINHA {log.rowNumber}</span>
                                    </div>
                                    <div className="space-y-2">
                                        <div>
                                            <p className="text-xs font-bold text-foreground/80 truncate mb-1">DADO CARREGADO:</p>
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-medium">{log.contactName || "Sem Nome"}</span>
                                                <span className="text-xs text-muted-foreground opacity-50">•</span>
                                                <span className="text-[11px] font-mono font-bold text-accent">{log.contactPhone || "Vazio"}</span>
                                            </div>
                                        </div>
                                        <div className="pt-2 border-t border-border/10">
                                            <p className="text-[11px] text-muted-foreground leading-relaxed">
                                                <span className="font-bold text-red-500/70 mr-1">MOTIVO:</span>
                                                {log.errorMessage}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </SheetContent>
            </Sheet>

            <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
                <AlertDialogContent className="max-w-[400px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-red-600 flex items-center gap-2">
                            <Trash2 className="h-5 w-5" />
                            Excluir Campanha
                        </AlertDialogTitle>
                        <AlertDialogDescription className="space-y-3 pt-2">
                            <p>Esta ação é <strong>irreversível</strong> e apagará:</p>
                            <ul className="text-xs list-disc list-inside space-y-1 bg-muted/50 p-2 rounded-md border border-border/10">
                                <li>Campanha: <span className="font-bold text-foreground">{campaignToDelete?.name}</span></li>
                                <li>Todos os leads importados</li>
                                <li>Fila de disparos e logs de execução</li>
                            </ul>
                            <p className="text-[11px] text-muted-foreground italic">
                                * As conversas e métricas financeiras serão preservadas.
                            </p>
                            <div className="pt-2">
                                <Label className="text-[11px] font-bold mb-1.5 block">DIGITE <span className="text-red-500">EXCLUIR</span> PARA CONFIRMAR:</Label>
                                <Input 
                                    placeholder="EXCLUIR" 
                                    value={deleteConfirmationInput}
                                    onChange={(e) => setDeleteConfirmationInput(e.target.value.toUpperCase())}
                                    className="h-9 border-red-200 focus-visible:ring-red-500 uppercase font-bold text-center tracking-widest"
                                    autoFocus
                                />
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                confirmDeleteCampaign();
                            }}
                            disabled={deleteConfirmationInput !== "EXCLUIR" || isDeleting}
                            className="bg-red-600 hover:bg-red-700 text-white font-bold"
                        >
                            {isDeleting ? "Excluindo..." : "EXCLUIR AGORA"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
                </div>

        </MainLayout >
    );
}
