import { supabase, supabaseReader } from '@/lib/supabase';
import { Agent, Company, ConversationalFlow, User, Conversation, PlanCatalog, Contact, KnowledgeItem } from '@/lib/types';
import { getSetPasswordUrl } from '@/lib/app-url';
import { sanitizeEmail } from '@/lib/utils';

export const usersService = {
async getFunctionAuthHeaders(): Promise<Record<string, string>> {
        const { data, error } = await supabase.auth.getSession();
        if (error) {
            console.error('Error getting Supabase session for function call:', error);
            throw error;
        }

        let accessToken = data.session?.access_token;
        const expiresAt = data.session?.expires_at ? data.session.expires_at * 1000 : 0;
        const shouldRefresh = !accessToken || (expiresAt > 0 && expiresAt <= Date.now() + 60_000);

        if (shouldRefresh) {
            const refreshed = await supabase.auth.refreshSession();
            if (refreshed.error) {
                console.error('Error refreshing Supabase session for function call:', refreshed.error);
                throw refreshed.error;
            }
            accessToken = refreshed.data.session?.access_token ?? null;
        }

        if (!accessToken) {
            throw new Error('Sessão Supabase não encontrada. Faça login novamente antes de enviar convites.');
        }

        return {
            apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${accessToken}`,
        };
    },

async invokeInviteUser(payload: Record<string, unknown>): Promise<any> {
        const headers = await this.getFunctionAuthHeaders();
        const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/invite-user`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...headers,
            },
            body: JSON.stringify(payload),
        });

        const responseText = await response.text();
        let parsedBody: any = null;
        try {
            parsedBody = responseText ? JSON.parse(responseText) : null;
        } catch {
            parsedBody = { error: responseText };
        }

        if (!response.ok) {
            console.error('EDGE FUNCTION RAW RESPONSE:', responseText);
            let errorMessage = "Unknown error";
            if (typeof parsedBody?.error === 'string') {
              errorMessage = parsedBody.error;
            } else if (parsedBody?.error?.message) {
              errorMessage = parsedBody.error.message;
            } else if (parsedBody?.error) {
              errorMessage = JSON.stringify(parsedBody.error);
            } else {
              errorMessage = `Edge Function invite-user retornou ${response.status}: ${responseText}`;
            }

            if (errorMessage.includes('Unable to validate email address: invalid format')) {
              errorMessage = 'O formato do email corporativo é inválido ou contém caracteres invisíveis/especiais. Verifique o email digitado.';
            }
            
            const error = new Error(errorMessage) as Error & { status?: number; payload?: any };
            error.status = response.status;
            error.payload = parsedBody;
            throw error;
        }

        return parsedBody;
    },

async getUserById(userId: string): Promise<User | null> {
        const { data, error } = await supabase
            .from('users')
            .select('*')
            .eq('id', userId)
            .single();

        if (error) return null;

        return {
            ...data,
            name: data.full_name,
            tenantId: data.tenant_id,
            profileId: data.profile_id,
        } as unknown as User;
    },

async getUsers(tenantId: string): Promise<User[]> {
        const { data, error } = await supabase
            .from('users')
            .select('*')
            .eq('tenant_id', tenantId);

        if (error) throw error;

        return data.map((u: any) => ({
            ...u,
            name: u.full_name,
            tenantId: u.tenant_id,
            isActive: u.is_active,
            profileId: u.profile_id,
        })) as User[];
    },

async getUserByEmail(email: string): Promise<User | null> {
        const { data, error } = await supabase
            .from('users')
            .select('*')
            .eq('email', email)
            .single();

        if (error) return null;

        return {
            ...data,
            name: data.full_name,
            tenantId: data.tenant_id,
            profileId: data.profile_id,
        } as unknown as User;
    },

async createUser(user: Partial<User>): Promise<User> {
        const redirectTo = getSetPasswordUrl();
        const cleanEmail = sanitizeEmail(user.email);
        const data = await this.invokeInviteUser({
            email: cleanEmail,
            fullName: user.name?.trim(),
            tenantId: user.tenantId,
            role: user.role,
            profileId: user.profileId,
            redirectTo,
        });

        const invitedUser = data?.data;
        if (!invitedUser) {
            throw new Error('Invalid invite-user response');
        }

        return {
            id: invitedUser.id,
            name: invitedUser.name,
            email: invitedUser.email,
            role: invitedUser.role,
            profileId: invitedUser.profile_id ?? null,
            tenantId: invitedUser.tenantId,
            isActive: invitedUser.isActive,
            provider_id: invitedUser.provider_id,
            provider: invitedUser.provider,
            status: invitedUser.status,
            owner_id: invitedUser.owner_id,
        } as User;
    },

async resendInvite(user: Partial<User>): Promise<User> {
        const redirectTo = getSetPasswordUrl();
        const cleanEmail = sanitizeEmail(user.email);
        const data = await this.invokeInviteUser({
            userId: user.id,
            email: cleanEmail,
            fullName: user.name?.trim(),
            tenantId: user.tenantId,
            role: user.role,
            profileId: user.profileId,
            redirectTo,
        });

        const invitedUser = data?.data;
        if (!invitedUser) {
            throw new Error('Invalid invite-user response');
        }

        return {
            id: invitedUser.id,
            name: invitedUser.name,
            email: invitedUser.email,
            role: invitedUser.role,
            profileId: invitedUser.profile_id ?? null,
            tenantId: invitedUser.tenantId,
            isActive: invitedUser.isActive,
            provider_id: invitedUser.provider_id,
            provider: invitedUser.provider,
            status: invitedUser.status,
            owner_id: invitedUser.owner_id,
        } as User;
    },

async updateUser(userId: string, updates: Partial<User>): Promise<User> {
        const dbUpdates: any = {};
        if (updates.name) dbUpdates.full_name = updates.name;
        if (updates.email) dbUpdates.email = updates.email;
        if (updates.role) dbUpdates.role = updates.role;
        if (updates.avatar) dbUpdates.avatar_url = updates.avatar;
        if (Object.prototype.hasOwnProperty.call(updates, 'profileId')) dbUpdates.profile_id = updates.profileId;

        // Use the new RPC to bypass recursive RLS policies causing PGRST116 during user updates
        const { data, error } = await supabase
            .rpc('update_user_profile', {
                p_user_id: userId,
                p_full_name: dbUpdates.full_name,
                p_email: dbUpdates.email,
                p_avatar_url: dbUpdates.avatar_url
            });

        // Fallback to standard update if RPC doesn't exist yet (in case script wasn't run)
        let finalData = data;
        let finalError = error;

        if (error && error.message.includes('Could not find the function')) {
            const fallback = await supabase
                .from('users')
                .update(dbUpdates)
                .eq('id', userId)
                .select()
                .single();
            finalData = fallback.data;
            finalError = fallback.error;
        }

        if (finalError) {
            console.error('Error updating user:', finalError);
            throw finalError;
        }

        return {
            id: finalData.id,
            name: finalData.full_name,
            email: finalData.email,
            role: finalData.role,
            profileId: finalData.profile_id,
            tenantId: finalData.tenant_id,
            isActive: finalData.is_active
        } as User;
    },

async deleteUser(userId: string): Promise<void> {
        const { error } = await supabase
            .from('users')
            .delete()
            .eq('id', userId);

        if (error) {
            console.error('Error deleting user:', error);
            throw error;
        }
    },

async getTenant(tenantId: string): Promise<Company | null> {
        // 1. Fetch Company
        const { data: company, error: companyError } = await supabase
            .from('companies')
            .select('*')
            .eq('id', tenantId)
            .maybeSingle();

        if (companyError || !company) {
            if (companyError) console.error('Error fetching tenant:', companyError);
            return null;
        }

        // 2. Fetch Plan Prices (Separate to be resilient to join issues)
        const { data: plan } = await supabase
            .from('plans')
            .select('*')
            .eq('id', company.plan_tier)
            .single();

        return {
            ...company,
            planId: company.plan_tier,
            createdAt: new Date(company.created_at),
            planDetails: {
                ...company.plan_details,
                type: plan?.type as 'fixed' | 'flex' | 'unlimited',
                monthlyFeeCoversUsage: plan?.monthly_fee_covers_usage || false,
                hardLimits: plan?.default_limits || {},
            },
            limits: plan?.default_limits || {},
            settings: company.privacy_settings || {},
            planName: plan?.name,
            planPrices: plan ? {
                basePrice: Number(company.plan_prices?.monthly_flat ?? plan.base_price),
                llmTokenPrice: Number(company.plan_prices?.tokens_per_1k ?? plan.llm_token_price),
                messagePrice: Number(company.plan_prices?.message_flat ?? plan.message_price),
                sttMinutePrice: Number(company.plan_prices?.stt_minute ?? plan.stt_minute_price),
                ttsMinutePrice: Number(company.plan_prices?.tts_minute ?? plan.tts_minute_price),
                whatsappOfficialBillingMode: company.plan_prices?.whatsappOfficialBillingMode ?? company.plan_prices?.whatsapp_official_billing_mode ?? plan.whatsapp_official_billing_mode,
                whatsappWindowPrice: Number(company.plan_prices?.whatsappWindowPrice ?? company.plan_prices?.whatsapp_window_price ?? plan.whatsapp_window_price ?? 0),
                whatsappOfficialProviders: company.plan_prices?.whatsappOfficialProviders ?? company.plan_prices?.whatsapp_official_providers ?? plan.whatsapp_official_providers ?? ['meta', 'zenvia']
            } : undefined
        } as unknown as Company;
    },

    async getUserCompanyIds(userId: string, primaryTenantId?: string | null): Promise<string[]> {
        const ids = new Set<string>();
        if (primaryTenantId) ids.add(primaryTenantId);

        const { data, error } = await supabase
            .from('user_company_memberships')
            .select('tenant_id')
            .eq('user_id', userId);

        if (!error && Array.isArray(data)) {
            for (const row of data) {
                if (row.tenant_id) ids.add(row.tenant_id);
            }
        }
        return Array.from(ids);
    },

    async getAccessibleCompanies(
        userId: string,
        role: string,
        primaryTenantId?: string | null
    ): Promise<Company[]> {
        const isSuper = role === 'super_admin';
        const { data: overview, error: overviewErr } = await supabase.rpc('get_companies_overview');

        let allowedSet: Set<string> | null = null;
        if (!isSuper) {
            const allowedIds = await this.getUserCompanyIds(userId, primaryTenantId);
            allowedSet = new Set(allowedIds);
            if (allowedSet.size === 0) return [];
        }

        if (!overviewErr && Array.isArray(overview)) {
            return overview
                .filter((c: any) => !allowedSet || allowedSet.has(c.id))
                .map((c: any) => ({
                    id: c.id,
                    name: c.name,
                    slug: c.slug,
                    status: c.status,
                    planId: c.plan_tier,
                    createdAt: new Date(c.created_at),
                    limits: c.plan_details?.limits || {},
                    settings: c.privacy_settings || {},
                    plan: c.plan_tier,
                    planName: c.plan_name || 'Free',
                    privacySettings: c.privacy_settings || {},
                    planPrices: c.plan_prices || {},
                    brand_color: c.brand_color,
                    logo_url: c.logo_url,
                    _count: {
                        agents: c.agents_count || 0,
                        users: c.users_count || 0,
                        tokens: c.total_tokens || 0,
                        messages: c.total_messages || 0
                    }
                })) as unknown as Company[];
        }

        // Direct fallback query
        let q = supabase.from('companies').select('*').order('name', { ascending: true });
        if (allowedSet) {
            q = q.in('id', Array.from(allowedSet));
        }
        const { data: rows } = await q;
        return (rows || []).map((c: any) => ({
            ...c,
            planId: c.plan_tier,
            createdAt: new Date(c.created_at),
            privacySettings: c.privacy_settings || {}
        })) as unknown as Company[];
    },

    async setUserCompanyMemberships(
        userId: string,
        tenantIds: string[],
        profileId?: string | null
    ): Promise<void> {
        const uniqueIds = Array.from(new Set(tenantIds.filter(Boolean)));
        if (uniqueIds.length === 0) return;

        // Remove memberships no longer selected
        await supabase
            .from('user_company_memberships')
            .delete()
            .eq('user_id', userId);

        const payload = uniqueIds.map((tenantId) => ({
            user_id: userId,
            tenant_id: tenantId,
            profile_id: profileId || null
        }));

        const { error } = await supabase
            .from('user_company_memberships')
            .upsert(payload, { onConflict: 'user_id,tenant_id' });

        if (error) {
            console.error('Error saving user company memberships:', error);
            throw error;
        }
    }
};
