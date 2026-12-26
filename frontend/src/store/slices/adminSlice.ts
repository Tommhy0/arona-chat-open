import type { StateCreator } from "zustand";
import {
  type Store,
  type AiProvider,
  type AiProviderProtocol,
  type AiModel,
  type ProviderTestResult,
  type AdminUser,
  type UsageSummary,
  type UserLimitsStatus,
  type UserProfile,
  ZERO_SESSION_USAGE,
  ensureToken,
  requestJson,
  getErrorMessage,
  getCurrentUtcDate,
} from "../useStore";

export interface AdminSliceState {
  aiProviders: AiProvider[];
  aiProvidersLoading: boolean;
  aiModels: AiModel[];
  aiModelsLoading: boolean;
  encryptionKeyReady: boolean;
  adminUsers: AdminUser[];
  adminUsersLoading: boolean;
  usage: UsageSummary | null;
  dailyUsage: UsageSummary | null;
  dailyUsageDate: string | null;
  userLimits: UserLimitsStatus | null;
  sessionUsage: { total_tokens: number; total_cost_usd: number };
}

export interface AdminSliceActions {
  refreshAiProviders: () => Promise<void>;
  createAiProvider: (payload: { name: string; endpoint: string; api_key: string; protocol?: AiProviderProtocol; visibility?: string }) => Promise<void>;
  updateAiProvider: (id: string, payload: Partial<{ name: string; endpoint: string; api_key: string; protocol: AiProviderProtocol; visibility: string }>) => Promise<void>;
  deleteAiProvider: (id: string) => Promise<void>;
  testAiProvider: (payload: { provider_id?: string; endpoint?: string; api_key?: string; protocol?: AiProviderProtocol }) => Promise<ProviderTestResult>;
  refreshAiModels: () => Promise<void>;
  createAiModel: (payload: { provider_id: string; model_id: string; name: string; input_usd_per_million?: number; output_usd_per_million?: number }) => Promise<void>;
  updateAiModel: (id: string, payload: Partial<{ provider_id: string; model_id: string; name: string; input_usd_per_million: number; output_usd_per_million: number; is_active: boolean }>) => Promise<void>;
  deleteAiModel: (id: string) => Promise<void>;
  fetchUpstreamModels: (providerId?: string) => Promise<{ data: { id: string; name: string; pricing?: { prompt?: number; input?: number; completion?: number; output?: number } }[] }>;
  refreshAdminUsers: () => Promise<void>;
  updateUserPermissions: (userId: string, payload: { is_admin?: boolean; can_manage_ai?: boolean; can_view_all_users?: boolean }) => Promise<void>;
  updateUserBudget: (userId: string, payload: { daily_budget_enabled?: boolean; daily_budget_usd?: number }) => Promise<void>;
  refreshUsage: () => Promise<void>;
  syncUsageAggregate: () => Promise<void>;
  refreshSessionUsage: (sessionId?: string | null) => Promise<void>;
}

export type AdminSlice = AdminSliceState & AdminSliceActions;

export const createAdminSlice: StateCreator<Store, [], [], AdminSlice> = (set, get) => ({
  aiProviders: [],
  aiProvidersLoading: false,
  aiModels: [],
  aiModelsLoading: false,
  encryptionKeyReady: false,
  adminUsers: [],
  adminUsersLoading: false,
  usage: null,
  dailyUsage: null,
  dailyUsageDate: null,
  userLimits: null,
  sessionUsage: ZERO_SESSION_USAGE,

  refreshAiProviders: async () => {
    if (get().previewMode) return;
    const token = ensureToken(get().token);
    set({ aiProvidersLoading: true });
    try {
      const data = await requestJson<{ providers: AiProvider[]; encryption_key_ready: boolean }>("/api/settings/ai-providers", { method: "GET", token });
      set({ aiProviders: data.providers, encryptionKeyReady: data.encryption_key_ready });
    } finally {
      set({ aiProvidersLoading: false });
    }
  },

  createAiProvider: async (payload) => {
    if (get().previewMode) {
      const cleanKey = payload.api_key.trim().replace(/^bearer\s+/i, "");
      const masked = cleanKey.length <= 12 ? "********" : `${cleanKey.slice(0, 6)}...${cleanKey.slice(-4)}`;
      const now = Date.now();
      const created: AiProvider = {
        id: crypto.randomUUID(),
        name: payload.name.trim(),
        endpoint: payload.endpoint.trim(),
        protocol: payload.protocol || "auto",
        api_key_masked: masked,
        is_built_in: false,
        owner_id: get().instanceId || "preview-user",
        owner_email: "Preview Sensei",
        visibility: payload.visibility === "global" ? "global" : "private",
        created_at: now,
        updated_at: now,
      };
      set((state) => ({ aiProviders: [...state.aiProviders, created] }));
      get().pushToast("已添加模型提供商（本地预览）。", "success");
      return;
    }
    const token = ensureToken(get().token);
    await requestJson("/api/settings/ai-providers", {
      method: "POST",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await get().refreshAiProviders();
    get().pushToast("已添加模型提供商。", "success");
  },

  updateAiProvider: async (id, payload) => {
    if (get().previewMode) {
      set((state) => ({
        aiProviders: state.aiProviders.map((item) => {
          if (item.id !== id) return item;
          const nextMasked = payload.api_key?.trim()
            ? (payload.api_key.trim().length <= 12 ? "********" : `${payload.api_key.trim().slice(0, 6)}...${payload.api_key.trim().slice(-4)}`)
            : item.api_key_masked;
          return {
            ...item,
            ...(payload.name ? { name: payload.name.trim() } : {}),
            ...(payload.endpoint ? { endpoint: payload.endpoint.trim() } : {}),
            ...(payload.protocol ? { protocol: payload.protocol } : {}),
            ...(payload.visibility ? { visibility: payload.visibility === "global" ? "global" : "private" } : {}),
            api_key_masked: nextMasked,
            updated_at: Date.now(),
          };
        }),
      }));
      get().pushToast("已更新模型提供商（本地预览）。", "success");
      return;
    }
    const token = ensureToken(get().token);
    await requestJson(`/api/settings/ai-providers/${encodeURIComponent(id)}`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await get().refreshAiProviders();
    get().pushToast("已更新模型提供商。", "success");
  },

  deleteAiProvider: async (id) => {
    if (get().previewMode) {
      const hasModels = get().aiModels.some((m) => m.provider_id === id);
      if (hasModels) {
        get().pushToast("请先删除该提供商下关联的模型。", "error");
        return;
      }
      set((state) => ({ aiProviders: state.aiProviders.filter((p) => p.id !== id) }));
      get().pushToast("已删除模型提供商（本地预览）。", "success");
      return;
    }
    const token = ensureToken(get().token);
    await requestJson(`/api/settings/ai-providers/${encodeURIComponent(id)}`, {
      method: "DELETE",
      token,
    });
    await get().refreshAiProviders();
    get().pushToast("已删除模型提供商。", "success");
  },

  testAiProvider: async (payload) => {
    if (get().previewMode) {
      const ep = payload.endpoint || get().aiProviders.find((p) => p.id === payload.provider_id)?.endpoint || "https://api.openai.com/v1";
      const detected =
        payload.protocol && payload.protocol !== "auto"
          ? payload.protocol
          : ep.includes("anthropic")
            ? "anthropic"
            : ep.includes("generativelanguage.googleapis.com") && !ep.includes("/openai")
              ? "gemini"
              : ep.includes(".openai.azure.com")
                ? "azure-openai"
                : ep.endsWith("/responses")
                  ? "openai-responses"
                  : "openai-chat";
      return {
        ok: true,
        protocol: detected,
        resolved_endpoint: ep,
        status: 200,
        latency_ms: 42,
        model_count: 3,
        models: [
          { id: "gpt-4.1", name: "GPT-4.1 (Preview)" },
          { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5 (Preview)" },
          { id: "deepseek-reasoner", name: "DeepSeek Reasoner (Preview)" },
        ],
      };
    }
    const token = ensureToken(get().token);
    return requestJson<ProviderTestResult>("/api/settings/ai-providers/test", {
      method: "POST",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  refreshAiModels: async () => {
    if (get().previewMode) return;
    const token = ensureToken(get().token);
    set({ aiModelsLoading: true });
    try {
      const data = await requestJson<{ models: AiModel[] }>("/api/settings/ai-models", { method: "GET", token });
      set({ aiModels: data.models });
    } finally {
      set({ aiModelsLoading: false });
    }
  },

  createAiModel: async (payload) => {
    if (get().previewMode) {
      const provider = get().aiProviders.find((p) => p.id === payload.provider_id);
      const now = Date.now();
      const id = crypto.randomUUID();
      const created: AiModel = {
        id,
        provider_id: payload.provider_id,
        model_id: payload.model_id.trim(),
        name: payload.name.trim(),
        input_usd_per_million: Number(payload.input_usd_per_million ?? 0),
        output_usd_per_million: Number(payload.output_usd_per_million ?? 0),
        is_active: true,
        created_at: now,
        updated_at: now,
        provider_name: provider?.name || "Custom",
      };
      set((state) => ({
        aiModels: [...state.aiModels, created],
        models: [
          ...state.models,
          {
            id: created.id,
            model_id: created.model_id,
            name: `[${created.provider_name}] ${created.name}`,
            pricing: {
              input_usd_per_million: created.input_usd_per_million,
              output_usd_per_million: created.output_usd_per_million,
            },
          },
        ],
      }));
      get().pushToast("已添加自定义模型（本地预览）。", "success");
      return;
    }
    const token = ensureToken(get().token);
    await requestJson("/api/settings/ai-models", {
      method: "POST",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await get().refreshAiModels();
    await get().refreshModels();
    get().pushToast("已添加自定义模型。", "success");
  },

  updateAiModel: async (id, payload) => {
    if (get().previewMode) {
      set((state) => ({
        aiModels: state.aiModels.map((m) => (m.id === id ? { ...m, ...payload, updated_at: Date.now() } : m)),
      }));
      get().pushToast("已更新模型状态（本地预览）。", "success");
      return;
    }
    const token = ensureToken(get().token);
    await requestJson(`/api/settings/ai-models/${encodeURIComponent(id)}`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await get().refreshAiModels();
    await get().refreshModels();
    get().pushToast("已更新模型配置。", "success");
  },

  deleteAiModel: async (id) => {
    if (get().previewMode) {
      set((state) => ({
        aiModels: state.aiModels.filter((m) => m.id !== id),
        models: state.models.filter((m) => m.id !== id),
      }));
      get().pushToast("已删除自定义模型（本地预览）。", "success");
      return;
    }
    const token = ensureToken(get().token);
    await requestJson(`/api/settings/ai-models/${encodeURIComponent(id)}`, {
      method: "DELETE",
      token,
    });
    await get().refreshAiModels();
    await get().refreshModels();
    get().pushToast("已删除自定义模型。", "success");
  },

  fetchUpstreamModels: async (providerId) => {
    if (get().previewMode) {
      return {
        data: [
          { id: "deepseek-chat", name: "DeepSeek V3", pricing: { prompt: 0.00000027, completion: 0.0000011 } },
          { id: "deepseek-reasoner", name: "DeepSeek R1", pricing: { prompt: 0.00000055, completion: 0.00000219 } },
          { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", pricing: { prompt: 0.000003, completion: 0.000015 } },
          { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", pricing: { prompt: 0.00000125, completion: 0.00001 } },
          { id: "gpt-4.1", name: "GPT-4.1", pricing: { prompt: 0.000002, completion: 0.000008 } },
        ],
      };
    }
    const token = ensureToken(get().token);
    const qs = providerId ? `?provider_id=${encodeURIComponent(providerId)}` : "";
    return requestJson(`/api/settings/ai-models/upstream${qs}`, { method: "GET", token });
  },

  refreshAdminUsers: async () => {
    if (get().previewMode) return;
    const token = ensureToken(get().token);
    set({ adminUsersLoading: true });
    try {
      const data = await requestJson<{ users: AdminUser[] }>("/api/admin/users", { method: "GET", token });
      set({ adminUsers: data.users });
    } finally {
      set({ adminUsersLoading: false });
    }
  },

  updateUserPermissions: async (userId, payload) => {
    const token = ensureToken(get().token);
    await requestJson(`/api/admin/users/${encodeURIComponent(userId)}/permissions`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await get().refreshAdminUsers();
    get().pushToast("User permissions updated.", "success");
  },

  updateUserBudget: async (userId, payload) => {
    const token = ensureToken(get().token);
    await requestJson(`/api/admin/users/${encodeURIComponent(userId)}/budget`, {
      method: "PUT",
      token,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await get().refreshAdminUsers();
    get().pushToast("User budget updated.", "success");
  },

  refreshUsage: async () => {
    if (get().previewMode) {
      return;
    }
    const token = ensureToken(get().token);
    const dateUtc = getCurrentUtcDate();
    const [allData, dailyData] = await Promise.allSettled([
      requestJson<{ summary: UsageSummary; limits?: UserLimitsStatus }>("/api/stats/usage", {
        method: "GET",
        token,
      }),
      requestJson<{ summary: UsageSummary; limits?: UserLimitsStatus }>(`/api/stats/usage?date_utc=${encodeURIComponent(dateUtc)}`, {
        method: "GET",
        token,
      }),
    ]);
    const next: {
      usage?: UsageSummary;
      dailyUsage?: UsageSummary | null;
      dailyUsageDate?: string | null;
      userLimits?: UserLimitsStatus | null;
    } = {};

    let hasSuccess = false;
    if (allData.status === "fulfilled") {
      next.usage = allData.value.summary;
      if (allData.value.limits) {
        next.userLimits = allData.value.limits;
      }
      hasSuccess = true;
    }
    if (dailyData.status === "fulfilled") {
      next.dailyUsage = dailyData.value.summary;
      next.dailyUsageDate = dateUtc;
      if (dailyData.value.limits) {
        next.userLimits = dailyData.value.limits;
      }
      hasSuccess = true;
    } else {
      next.dailyUsage = null;
      next.dailyUsageDate = dateUtc;
    }

    if (hasSuccess) {
      set(next);
      return;
    }

    console.error("Failed to refresh usage summaries", {
      all_error: allData.status === "rejected" ? allData.reason : null,
      daily_error: dailyData.status === "rejected" ? dailyData.reason : null,
    });
  },

  syncUsageAggregate: async () => {
    if (get().previewMode) {
      return;
    }
    const token = ensureToken(get().token);
    try {
      const data = await requestJson<{ profile: UserProfile }>("/api/settings/usage/sync", {
        method: "PUT",
        token,
      });
      set({ profile: data.profile });
      await get().refreshUsage();
      get().pushToast("Usage statistics recalculated and synchronized.", "success");
    } catch (error) {
      get().pushToast(`Sync failed: ${getErrorMessage(error)}`, "error");
    }
  },

  refreshSessionUsage: async (sessionId) => {
    if (get().previewMode) {
      return;
    }
    const activeSessionId = sessionId ?? get().sessionId;
    if (!activeSessionId) {
      set({ sessionUsage: ZERO_SESSION_USAGE });
      return;
    }

    const token = ensureToken(get().token);
    const data = await requestJson<{ summary: UsageSummary }>(
      `/api/stats/usage?session_id=${encodeURIComponent(activeSessionId)}`,
      {
        method: "GET",
        token,
      },
    );
    set({
      sessionUsage: {
        total_tokens: Number(data.summary?.total_tokens ?? 0),
        total_cost_usd: Number(data.summary?.total_cost_usd ?? 0),
      },
    });
  },
});
